import { appendFileSync, constants } from 'node:fs'
import { access, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import type {
  ApplyRequest,
  ApplyResult,
  BoardManifest,
  InitResult,
  RefreshResult,
} from '../shared/types.ts'
import { createManifest, normalizeManifest } from '../shared/manifest.ts'
import { safeRelativePath } from '../shared/paths.ts'
import { normalizeConfig } from './config.ts'
import { boardDirFor, canvasRootFor, createBoard, deleteBoard, ensureCanvasRoot, listBoards } from './boards.ts'
import { loadManifest, withLock, writeManifestAtomic } from './store.ts'
import { PainterError, assertInside, resolveWorkspace } from './workspace.ts'
import { scanImages } from './scan.ts'
import { applyBoardOp } from './ops.ts'

const CHANNEL = '/painter'

const DEBUG = process.env.DSH_PAINTER_DEBUG === '1'

function debug(message: string): void {
  if (!DEBUG) return
  try {
    appendFileSync('/tmp/painter-host.log', `${new Date().toISOString()} ${message}\n`)
  } catch {
    // debugging aid only
  }
}

function errorResult(error: unknown): ApplyResult {
  if (error instanceof PainterError) {
    return { status: 'error', error: { code: error.code, message: error.message, details: error.details } }
  }
  const message = error instanceof Error ? error.message : String(error)
  return { status: 'error', error: { code: 'painter/io-error', message } }
}

async function writableDir(dir: string): Promise<boolean> {
  return access(dir, constants.W_OK).then(() => true).catch(() => false)
}

type Endpoint = 'init' | 'refresh' | 'apply' | 'readFile'
const ENDPOINTS: readonly Endpoint[] = ['init', 'refresh', 'apply', 'readFile']

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

export function apply(ctx: any, rawConfig: unknown): void {
  const config = normalizeConfig(rawConfig)
  debug('apply')

  ctx.inject(['connection', 'sessions'], (scope: any) => {
    debug('inject resolved')
    for (const endpoint of ENDPOINTS) {
      const path = `/api/painter/${endpoint}`
      const dispose = scope.connection.fetch.register({
        path,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request: Request): Promise<Response> => {
          let body: any
          try {
            body = await request.json()
          } catch {
            return jsonResponse({ error: 'body is not JSON' }, 400)
          }
          const rpcId = typeof body?.rpcId === 'string' ? body.rpcId : ''
          if (body?.type !== 'client-request' || body?.method !== `painter/${endpoint}`) {
            return jsonResponse({ error: 'invalid RPC envelope' }, 400)
          }
          try {
            const signal = new AbortController().signal
            debug(`rpc ${endpoint}`)
            const value = await dispatch(scope, config, endpoint, body.payload, signal)
            return jsonResponse({ type: 'server-response', rpcId, result: { ok: true, value } })
          } catch (error) {
            const failure = error instanceof PainterError
              ? { code: error.code, message: error.message, details: error.details ?? {} }
              : { code: 'painter/io-error', message: error instanceof Error ? error.message : String(error), details: {} }
            debug(`rpc ${endpoint} failed: ${failure.code} ${failure.message}`)
            return jsonResponse({ type: 'server-response', rpcId, result: { ok: false, error: failure } })
          }
        },
      })
      ctx.effect(() => dispose, `painter: ${path}`)
    }
    debug(`registered ${ENDPOINTS.length} fetch routes`)
  })
}

async function dispatch(
  scope: any,
  config: ReturnType<typeof normalizeConfig>,
  endpoint: Endpoint,
  payload: unknown,
  signal: AbortSignal,
): Promise<unknown> {
  switch (endpoint) {
    case 'init':
      return handleInit(scope, config, payload as { sessionId?: string; defaultBoardTitle?: string })
    case 'refresh':
      return handleRefresh(scope, config, payload as { sessionId?: string; boardId?: string }, signal)
    case 'apply':
      return handleApply(scope, config, payload as ApplyRequest, signal)
    case 'readFile':
      return handleReadFile(scope, config, payload as { sessionId?: string; boardId?: string; src?: string })
  }
}

async function handleReadFile(
  scope: any,
  config: ReturnType<typeof normalizeConfig>,
  payload: { sessionId?: string; boardId?: string; src?: string },
): Promise<{ status: 'ok'; src: string; data: string; size: number; mtimeMs: number }> {
  const sessionId = String(payload?.sessionId ?? '')
  const boardId = String(payload?.boardId ?? '')
  if (sessionId === '' || boardId === '') throw new PainterError('painter/path-invalid', 'sessionId and boardId are required')
  const workspace = await resolveWorkspace(scope, sessionId)
  const canvasRoot = canvasRootFor(workspace.root, config)
  const boardDir = boardDirFor(canvasRoot, boardId)
  const src = safeRelativePath(String(payload?.src ?? ''))
  const target = path.join(boardDir, src)
  assertInside(boardDir, target)
  const info = await stat(target).catch(() => undefined)
  if (info === undefined || !info.isFile()) throw new PainterError('painter/file-missing', `file not found: ${src}`)
  const limit = Math.max(config.maxImageBytes, 4 * 1024 * 1024)
  if (info.size > limit) throw new PainterError('painter/too-large', `file exceeds ${limit} bytes`)
  const data = await readFile(target)
  return { status: 'ok', src, data: data.toString('base64'), size: info.size, mtimeMs: info.mtimeMs }
}

async function handleInit(scope: any, config: ReturnType<typeof normalizeConfig>, payload: {
  sessionId?: string
  defaultBoardTitle?: string
}): Promise<InitResult> {
  const sessionId = String(payload?.sessionId ?? '')
  if (sessionId === '') throw new PainterError('painter/session-not-found', 'sessionId is required')
  const workspace = await resolveWorkspace(scope, sessionId)
  const canvasRoot = canvasRootFor(workspace.root, config)
  return withLock(canvasRoot, async () => {
    const { created } = await ensureCanvasRoot(canvasRoot)
    let boards = await listBoards(canvasRoot)
    if (boards.length === 0) {
      const title = typeof payload.defaultBoardTitle === 'string' && payload.defaultBoardTitle.trim() !== ''
        ? payload.defaultBoardTitle.trim()
        : 'Board 1'
      await createBoard(canvasRoot, title)
      boards = await listBoards(canvasRoot)
    }
    const writable = workspace.writable && await writableDir(canvasRoot)
    return {
      status: 'ok',
      sessionId,
      workspace: { root: workspace.root, title: workspace.title, writable: workspace.writable },
      canvas: { rel: config.rootFolder, writable, created },
      boards,
      defaultBoardId: boards[0]?.id ?? 'board-1',
      warnings: [],
    }
  })
}

async function handleRefresh(
  scope: any,
  config: ReturnType<typeof normalizeConfig>,
  payload: { sessionId?: string; boardId?: string },
  signal: AbortSignal,
): Promise<RefreshResult> {
  const sessionId = String(payload?.sessionId ?? '')
  if (sessionId === '') throw new PainterError('painter/session-not-found', 'sessionId is required')
  const workspace = await resolveWorkspace(scope, sessionId)
  if (signal.aborted) throw new PainterError('painter/aborted', 'aborted')
  const canvasRoot = canvasRootFor(workspace.root, config)
  const boards = await listBoards(canvasRoot)
  const boardId = typeof payload.boardId === 'string' && payload.boardId !== ''
    ? payload.boardId
    : boards[0]?.id
  if (boardId === undefined) throw new PainterError('painter/board-not-found', 'workspace has no boards')
  const boardDir = boardDirFor(canvasRoot, boardId)
  const loaded = await loadManifest(boardDir, boardId)
  const files = await scanImages(boardDir, config.maxItemsPerBoard)
  return {
    status: 'ok',
    boards,
    board: {
      id: boardId,
      manifest: { rel: `canvas/${boardId}/canvas.json`, mtimeMs: loaded.mtimeMs, size: loaded.size },
      writable: workspace.writable && await writableDir(boardDir),
    },
    files,
    warnings: [],
  }
}

async function handleApply(
  scope: any,
  config: ReturnType<typeof normalizeConfig>,
  payload: ApplyRequest,
  signal: AbortSignal,
): Promise<ApplyResult> {
  const sessionId = String(payload?.sessionId ?? '')
  if (sessionId === '') throw new PainterError('painter/session-not-found', 'sessionId is required')
  const workspace = await resolveWorkspace(scope, sessionId)
  if (signal.aborted) throw new PainterError('painter/aborted', 'aborted')
  const canvasRoot = canvasRootFor(workspace.root, config)
  const op = payload.op

  if (op?.kind === 'createBoard') {
    return withLock(canvasRoot, async () => {
      const board = await createBoard(canvasRoot, String(op.title ?? '').trim() || 'Board')
      const boards = await listBoards(canvasRoot)
      return {
        status: 'ok',
        rev: 0,
        hash: '',
        manifest: createManifest(board.title),
        board,
        boardId: board.id,
        warnings: boards.length === 1 ? [] : [],
      } satisfies ApplyResult
    })
  }

  const boardId = typeof payload.boardId === 'string' ? payload.boardId : ''
  if (boardId === '') throw new PainterError('painter/board-not-found', 'boardId is required')
  const boardDir = boardDirFor(canvasRoot, boardId)

  if (op?.kind === 'deleteBoard') {
    return withLock(canvasRoot, async () => {
      await deleteBoard(canvasRoot, boardId)
      const boards = await listBoards(canvasRoot)
      return {
        status: 'ok',
        rev: 0,
        hash: '',
        manifest: createManifest('deleted'),
        boardId,
        warnings: boards.length === 0 ? ['workspace has no boards'] : [],
      } satisfies ApplyResult
    })
  }

  return withLock(boardDir, async () => {
    const loaded = await loadManifest(boardDir, boardId)
    if (payload.force !== true) {
      if (typeof payload.baseHash === 'string' && payload.baseHash !== '' && payload.baseHash !== loaded.hash) {
        return {
          status: 'conflict',
          rev: loaded.manifest.rev,
          hash: loaded.hash,
          manifest: loaded.manifest,
        } satisfies ApplyResult
      }
      if (typeof payload.baseRev === 'number' && payload.baseRev !== loaded.manifest.rev) {
        return {
          status: 'conflict',
          rev: loaded.manifest.rev,
          hash: loaded.hash,
          manifest: loaded.manifest,
        } satisfies ApplyResult
      }
    }

    const now = new Date().toISOString()
    const result = await applyBoardOp({
      boardDir,
      manifest: loaded.manifest,
      op,
      config,
      now,
    })

    const { manifest: normalized, issues } = normalizeManifest(result.manifest, {
      now,
      maxItems: config.maxItemsPerBoard,
      fallbackTitle: loaded.manifest.title,
    })
    normalized.createdAt = loaded.manifest.createdAt
    normalized.updatedAt = now
    normalized.rev = loaded.manifest.rev + 1
    const written = await writeManifestAtomic(boardDir, normalized, config.historyLimit)
    return {
      status: 'ok',
      rev: normalized.rev,
      hash: written.hash,
      manifest: normalized,
      item: result.item,
      file: result.file,
      boardId,
      warnings: issues,
    } satisfies ApplyResult
  })
}

import { access, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { constants } from 'node:fs'
import type { WorkspaceInfo } from '../shared/types.ts'

export class PainterError extends Error {
  readonly code: string
  readonly details?: unknown

  constructor(code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'PainterError'
    this.code = code
    this.details = details
  }
}

export async function resolveWorkspace(ctx: any, sessionId: string): Promise<WorkspaceInfo> {
  const live = ctx.sessions?.get?.(sessionId)?.header
  const stored = live === undefined
    ? await ctx.get('sessionPersistence')?.stat?.(sessionId)
    : undefined
  const header = live ?? stored?.header
  if (header === undefined || header === null) {
    throw new PainterError('painter/session-not-found', `session ${sessionId} has no header`)
  }
  const rootRaw = header.cwd ?? ctx.get('sandboxPolicy')?.workspaceRoot
  if (typeof rootRaw !== 'string' || !path.isAbsolute(rootRaw)) {
    throw new PainterError('painter/workspace-unresolved', 'session has no absolute workspace root')
  }
  const root = await realpath(rootRaw).catch(() => rootRaw)
  const info = await stat(root).catch(() => undefined)
  if (info === undefined || !info.isDirectory()) {
    throw new PainterError('painter/workspace-unresolved', `workspace root is not a directory: ${root}`)
  }
  const writable = await access(root, constants.W_OK).then(() => true).catch(() => false)
  return { root, title: workspaceTitle(ctx, sessionId, root), writable }
}

function workspaceTitle(ctx: any, sessionId: string, root: string): string {
  try {
    const workspaces = ctx.get('workspaceRegistry')?.list?.()
    if (Array.isArray(workspaces)) {
      const match = workspaces.find((workspace: any) =>
        Array.isArray(workspace?.sessionIds) && workspace.sessionIds.includes(sessionId))
      if (typeof match?.title === 'string' && match.title !== '') return match.title
    }
  } catch {
    // optional service; fall through
  }
  return path.basename(root) || root
}

export function assertInside(root: string, target: string): void {
  const rel = path.relative(root, target)
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return
  throw new PainterError('painter/path-invalid', `path escapes root: ${target}`)
}

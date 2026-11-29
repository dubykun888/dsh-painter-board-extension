import type { BoardItem, BoardManifest, BoardSummary, ImageFileEntry } from '../shared/types.ts'
import { newItemId, parseManifest, topZ } from '../shared/manifest.ts'

export interface PainterSnapshot {
  phase: 'idle' | 'loading' | 'ready' | 'error'
  boards: BoardSummary[]
  boardId?: string
  manifest?: BoardManifest
  files: ImageFileEntry[]
  images: Record<string, string>
  error?: string
  saving: boolean
  dirty: boolean
  conflict?: BoardManifest
}

export interface BoardControllerOptions {
  ctx: any
  sessionId: string
  t: (key: string, params?: Record<string, unknown>) => string
}

interface ImageCacheEntry {
  url: string
  key: string
}

const initPromises = new Map<string, Promise<void>>()

const EMPTY: PainterSnapshot = {
  phase: 'idle',
  boards: [],
  files: [],
  images: {},
  saving: false,
  dirty: false,
}

function fromBase64(data: string): Uint8Array {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export class BoardController {
  readonly sessionId: string
  private readonly ctx: any
  private readonly t: (key: string, params?: Record<string, unknown>) => string
  private state: PainterSnapshot = { ...EMPTY }
  private listeners = new Set<() => void>()
  private imageCache = new Map<string, ImageCacheEntry>()
  private loadingImages = new Set<string>()
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  private pollTimer: ReturnType<typeof setInterval> | undefined
  private disposed = false
  private visible = true
  private manifestMtime = 0
  private workspaceRoot = ''
  private baseHash = ''
  private changeSeq = 0

  constructor(options: BoardControllerOptions) {
    this.ctx = options.ctx
    this.sessionId = options.sessionId
    this.t = options.t
  }

  getSnapshot = (): PainterSnapshot => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private set(patch: Partial<PainterSnapshot>): void {
    if (this.disposed) return
    this.state = { ...this.state, ...patch }
    for (const listener of [...this.listeners]) listener()
  }

  private fail(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error)
    this.set({ phase: 'error', error: message, saving: false })
  }

  private async rpc(endpoint: string, payload: unknown): Promise<any> {
    const connection = this.ctx.get?.('connection') ?? this.ctx.connection
    const result = await connection.rpc.call('/api', `painter/${endpoint}`, payload)
    if (result === null || typeof result !== 'object' || result.ok !== true) {
      throw new Error(result?.error?.message ?? 'RPC failed')
    }
    return result.value
  }

  private async readText(src: string, boardId: string): Promise<{ text: string; bytes: Uint8Array }> {
    const value = await this.rpc('readFile', { sessionId: this.sessionId, boardId, src })
    const bytes = fromBase64(value.data)
    return { text: new TextDecoder().decode(bytes), bytes }
  }

  async init(): Promise<void> {
    const existing = initPromises.get(this.sessionId)
    if (existing !== undefined) return existing
    const promise = this.doInit().finally(() => initPromises.delete(this.sessionId))
    initPromises.set(this.sessionId, promise)
    return promise
  }

  private async doInit(): Promise<void> {
    this.set({ phase: 'loading', error: undefined })
    try {
      const result = await this.rpc('init', {
        sessionId: this.sessionId,
        defaultBoardTitle: this.t('board.default'),
      })
      this.workspaceRoot = result.workspace?.root ?? ''
      const boards: BoardSummary[] = Array.isArray(result.boards) ? result.boards : []
      const last = this.lastBoardId()
      const boardId = boards.find(board => board.id === last)?.id ?? result.defaultBoardId ?? boards[0]?.id
      this.set({ boards, boardId })
      if (boardId !== undefined) await this.loadBoard(boardId)
      this.startPolling()
    } catch (error) {
      this.fail(error)
    }
  }

  private lastBoardId(): string | undefined {
    try {
      const key = `dsh.painter.last.${encodeURIComponent(this.workspaceRoot || this.sessionId)}`
      return localStorage.getItem(key) ?? undefined
    } catch {
      return undefined
    }
  }

  private rememberBoard(boardId: string): void {
    try {
      const key = `dsh.painter.last.${encodeURIComponent(this.workspaceRoot || this.sessionId)}`
      localStorage.setItem(key, boardId)
    } catch {
      // storage may be unavailable
    }
  }

  async loadBoard(boardId: string): Promise<void> {
    this.set({ phase: 'loading', error: undefined, conflict: undefined })
    try {
      const refreshed = await this.rpc('refresh', { sessionId: this.sessionId, boardId })
      this.manifestMtime = refreshed.board?.manifest?.mtimeMs ?? 0
      this.set({ files: Array.isArray(refreshed.files) ? refreshed.files : [] })
      await this.loadManifest(boardId)
      this.rememberBoard(boardId)
      this.set({ phase: 'ready', boardId })
      this.adoptNewFiles()
      this.loadImages()
    } catch (error) {
      this.fail(error)
    }
  }

  private async loadManifest(boardId: string): Promise<void> {
    const { text, bytes } = await this.readText('canvas.json', boardId)
    const { manifest } = parseManifest(text, {
      fallbackTitle: this.state.boards.find(board => board.id === boardId)?.title ?? boardId,
    })
    this.baseHash = `sha256:${await sha256Hex(bytes)}`
    this.set({ manifest, dirty: false, conflict: undefined })
  }

  async refresh(): Promise<void> {
    if (this.disposed || !this.visible) return
    const boardId = this.state.boardId
    try {
      const refreshed = await this.rpc('refresh', { sessionId: this.sessionId, boardId })
      const boards: BoardSummary[] = Array.isArray(refreshed.boards) ? refreshed.boards : this.state.boards
      const nextBoardId = boards.some(board => board.id === this.state.boardId)
        ? this.state.boardId
        : boards[0]?.id
      this.set({ boards })
      if (nextBoardId === undefined) {
        this.set({ boardId: undefined, manifest: undefined, files: [], phase: 'ready' })
        return
      }
      if (nextBoardId !== this.state.boardId) {
        await this.loadBoard(nextBoardId)
        return
      }
      const mtime = refreshed.board?.manifest?.mtimeMs ?? 0
      const files: ImageFileEntry[] = Array.isArray(refreshed.files) ? refreshed.files : []
      if (mtime !== this.manifestMtime && mtime !== 0) {
        if (this.state.dirty) {
          this.set({ conflict: this.state.manifest })
        } else {
          this.manifestMtime = mtime
          await this.loadManifest(nextBoardId)
          this.loadImages()
        }
      }
      this.set({ files })
      if (!this.state.dirty) this.adoptNewFiles()
      this.loadImages()
    } catch (error) {
      if (this.state.phase === 'ready') this.set({ error: error instanceof Error ? error.message : String(error) })
    }
  }

  private startPolling(): void {
    if (this.pollTimer !== undefined) return
    this.pollTimer = setInterval(() => { void this.refresh() }, 3000)
  }

  setVisible(visible: boolean): void {
    this.visible = visible
    if (visible) void this.refresh()
  }

  /** Turn externally added images into items and persist the manifest. */
  private adoptNewFiles(): void {
    const manifest = this.state.manifest
    if (manifest === undefined) return
    const known = new Set(manifest.items.map(item => item.src))
    const added = this.state.files.filter(file => !known.has(file.src))
    if (added.length === 0) return
    let y = manifest.items.reduce((max, item) => Math.max(max, item.y + item.h), 0) + 80
    let x = 40
    const items = [...manifest.items]
    for (const file of added) {
      items.push({
        id: newItemId(),
        src: file.src,
        title: file.src.split('/').pop()?.replace(/\.[^.]+$/, '') ?? file.src,
        x,
        y,
        w: 320,
        h: 240,
        rotation: 0,
        z: topZ(items),
        locked: false,
        hidden: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      x += 360
      if (x > 1400) {
        x = 40
        y += 300
      }
    }
    this.changeSeq += 1
    this.set({ manifest: { ...manifest, items }, dirty: true })
    this.scheduleSave()
  }

  /** Fit an adopted item to the decoded image's aspect ratio, once. */
  measureItem(item: BoardItem, width: number, height: number): void {
    if (item.natural !== undefined || width <= 0 || height <= 0) return
    const scale = Math.min(1, 480 / width)
    this.updateItem(item.id, {
      natural: { width, height },
      w: Math.max(24, Math.round(width * scale)),
      h: Math.max(24, Math.round(height * scale)),
    })
    this.scheduleSave()
  }

  private imageKey(item: BoardItem): string {
    const file = this.state.files.find(entry => entry.src === item.src)
    return file === undefined ? 'missing' : `${file.size}:${file.mtimeMs}`
  }

  imageUrl(item: BoardItem): string | undefined {
    const cached = this.imageCache.get(item.src)
    if (cached !== undefined && cached.key === this.imageKey(item)) return cached.url
    return this.state.images[item.src]
  }

  private loadImages(): void {
    const manifest = this.state.manifest
    if (manifest === undefined) return
    for (const item of manifest.items) {
      const key = this.imageKey(item)
      if (key === 'missing') continue
      const cached = this.imageCache.get(item.src)
      if (cached?.key === key) {
        if (this.state.images[item.src] !== cached.url) {
          this.set({ images: { ...this.state.images, [item.src]: cached.url } })
        }
        continue
      }
      void this.loadImage(item, key)
    }
  }

  private async loadImage(item: BoardItem, key: string): Promise<void> {
    if (this.loadingImages.has(item.src)) return
    this.loadingImages.add(item.src)
    try {
      const boardId = this.state.boardId
      if (boardId === undefined) return
      const value = await this.rpc('readFile', { sessionId: this.sessionId, boardId, src: item.src })
      const bytes = fromBase64(value.data)
      const file = this.state.files.find(entry => entry.src === item.src)
      const mime = item.src.toLowerCase().endsWith('.png') ? 'image/png'
        : item.src.toLowerCase().endsWith('.webp') ? 'image/webp'
          : item.src.toLowerCase().endsWith('.gif') ? 'image/gif' : 'image/jpeg'
      const blob = new Blob([toArrayBuffer(bytes)], { type: mime })
      const url = URL.createObjectURL(blob)
      const old = this.imageCache.get(item.src)
      if (old !== undefined && old.url !== url) URL.revokeObjectURL(old.url)
      this.imageCache.set(item.src, { url, key })
      if (file !== undefined) {
        this.set({ images: { ...this.state.images, [item.src]: url } })
      }

    } catch {
      // missing/too-large images stay as placeholders
    } finally {
      this.loadingImages.delete(item.src)
    }
  }

  updateItem(itemId: string, patch: Partial<BoardItem>, commit = false): void {
    const manifest = this.state.manifest
    if (manifest === undefined) return
    const items = manifest.items.map(item => item.id === itemId ? { ...item, ...patch } : item)
    const next = { ...manifest, items }
    this.changeSeq += 1
    this.set({ manifest: next, dirty: true })
    if (commit) this.scheduleSave()
  }

  addItem(item: BoardItem): void {
    const manifest = this.state.manifest
    if (manifest === undefined) return
    this.changeSeq += 1
    this.set({ manifest: { ...manifest, items: [...manifest.items, item] }, dirty: true })
    this.scheduleSave()
  }

  removeItem(itemId: string): void {
    const manifest = this.state.manifest
    if (manifest === undefined) return
    this.changeSeq += 1
    this.set({ manifest: { ...manifest, items: manifest.items.filter(item => item.id !== itemId) }, dirty: true })
    this.scheduleSave()
  }

  scheduleSave(): void {
    if (this.saveTimer !== undefined) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => { void this.save() }, 600)
  }

  async save(force = false): Promise<void> {
    const manifest = this.state.manifest
    const boardId = this.state.boardId
    if (manifest === undefined || boardId === undefined || this.disposed) return
    if (!this.state.dirty && !force) return
    const seq = this.changeSeq
    this.set({ saving: true, error: undefined })
    try {
      const result = await this.rpc('apply', {
        sessionId: this.sessionId,
        boardId,
        baseRev: manifest.rev,
        baseHash: force ? undefined : this.baseHash,
        force,
        op: { kind: 'save', manifest },
      })
      if (result.status === 'conflict') {
        this.set({ saving: false, conflict: result.manifest })
        return
      }
      if (result.status === 'error') throw new Error(result.error?.message ?? 'save failed')
      this.baseHash = result.hash
      if (seq === this.changeSeq) {
        this.set({ manifest: result.manifest, saving: false, dirty: false, conflict: undefined })
      } else {
        const current = this.state.manifest
        if (current !== undefined) {
          this.set({
            manifest: { ...current, rev: result.rev, updatedAt: new Date().toISOString() },
            saving: false,
            dirty: true,
            conflict: undefined,
          })
          this.scheduleSave()
        } else {
          this.set({ manifest: result.manifest, saving: false, dirty: false, conflict: undefined })
        }
      }
    } catch (error) {
      this.set({ saving: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  async createBoard(title: string): Promise<void> {
    try {
      const result = await this.rpc('apply', {
        sessionId: this.sessionId,
        op: { kind: 'createBoard', title },
      })
      const boards = await this.rpc('init', { sessionId: this.sessionId })
      this.set({ boards: boards.boards ?? this.state.boards })
      const boardId = result.boardId ?? result.board?.id
      if (boardId !== undefined) await this.loadBoard(boardId)
    } catch (error) {
      this.fail(error)
    }
  }

  async renameBoard(title: string): Promise<void> {
    const boardId = this.state.boardId
    if (boardId === undefined) return
    try {
      const result = await this.rpc('apply', {
        sessionId: this.sessionId,
        boardId,
        baseRev: this.state.manifest?.rev,
        baseHash: this.baseHash,
        op: { kind: 'renameBoard', title },
      })
      if (result.status === 'ok') {
        this.set({ manifest: result.manifest, boards: this.state.boards.map(board => board.id === boardId ? { ...board, title } : board) })
      }
    } catch (error) {
      this.fail(error)
    }
  }

  async deleteBoard(boardId: string): Promise<void> {
    try {
      await this.rpc('apply', { sessionId: this.sessionId, boardId, op: { kind: 'deleteBoard' } })
      const boards = (await this.rpc('init', { sessionId: this.sessionId })).boards ?? []
      this.set({ boards })
      const next = boards[0]?.id
      if (next !== undefined) await this.loadBoard(next)
      else this.set({ boardId: undefined, manifest: undefined, files: [], phase: 'ready' })
    } catch (error) {
      this.fail(error)
    }
  }

  async importFiles(files: File[], x?: number, y?: number): Promise<void> {
    for (const file of files) {
      const buffer = new Uint8Array(await file.arrayBuffer())
      const result = await this.rpc('apply', {
        sessionId: this.sessionId,
        boardId: this.state.boardId,
        baseRev: this.state.manifest?.rev,
        baseHash: this.baseHash,
        op: {
          kind: 'importImage',
          filename: file.name,
          mime: file.type || 'image/png',
          dataBase64: toBase64(buffer),
          x,
          y,
        },
      })
      if (result.status === 'ok') {
        this.baseHash = result.hash
        this.set({ manifest: result.manifest, dirty: false })
        if (result.file !== undefined) {
          const item = result.manifest.items.find((candidate: BoardItem) => candidate.src === result.file.src)
          if (item !== undefined) void this.loadImage(item, this.imageKey(item))
        }
      }
    }
    this.set({ files: (await this.rpc('refresh', { sessionId: this.sessionId, boardId: this.state.boardId })).files ?? [] })
  }

  async trashItem(itemId: string): Promise<void> {
    try {
      const result = await this.rpc('apply', {
        sessionId: this.sessionId,
        boardId: this.state.boardId,
        baseRev: this.state.manifest?.rev,
        baseHash: this.baseHash,
        op: { kind: 'trashItem', itemId },
      })
      if (result.status === 'ok') {
        this.baseHash = result.hash
        const removed = this.state.manifest?.items.find(item => item.id === itemId)
        if (removed !== undefined) {
          const url = this.imageCache.get(removed.src)?.url
          if (url !== undefined) URL.revokeObjectURL(url)
          this.imageCache.delete(removed.src)
        }
        this.set({ manifest: result.manifest, dirty: false })
      }
    } catch (error) {
      this.fail(error)
    }
  }

  nextZ(): number {
    return this.state.manifest === undefined ? 0 : topZ(this.state.manifest.items)
  }

  dispose(): void {
    this.disposed = true
    if (this.saveTimer !== undefined) clearTimeout(this.saveTimer)
    if (this.pollTimer !== undefined) clearInterval(this.pollTimer)
    for (const entry of this.imageCache.values()) URL.revokeObjectURL(entry.url)
    this.imageCache.clear()
    this.listeners.clear()
  }
}

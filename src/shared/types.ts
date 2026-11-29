/** Shared types between the Host and the browser half. */

export const MANIFEST_VERSION = 1 as const

export interface BoardItem {
  id: string
  src: string
  title?: string
  x: number
  y: number
  w: number
  h: number
  rotation?: number
  z: number
  opacity?: number
  locked?: boolean
  hidden?: boolean
  note?: string
  natural?: { width: number; height: number }
  createdAt?: string
  updatedAt?: string
  [key: string]: unknown
}

export interface BoardManifest {
  version: number
  rev: number
  title: string
  createdAt: string
  updatedAt: string
  grid?: { size?: number; snap?: boolean; visible?: boolean }
  items: BoardItem[]
  [key: string]: unknown
}

export interface BoardSummary {
  id: string
  title: string
  rel: string
  createdAt: string
}

export interface ImageFileEntry {
  src: string
  size: number
  mtimeMs: number
}

export interface PainterConfig {
  rootFolder: string
  maxItemsPerBoard: number
  maxImageBytes: number
  maxEditPixels: number
  refreshIntervalMs: number
  historyLimit: number
}

export interface WorkspaceInfo {
  root: string
  title: string
  writable: boolean
}

export interface CanvasInfo {
  rel: string
  writable: boolean
  created: boolean
}

export interface InitResult {
  status: 'ok'
  sessionId: string
  workspace: WorkspaceInfo
  canvas: CanvasInfo
  boards: BoardSummary[]
  defaultBoardId: string
  warnings: string[]
}

export interface RefreshResult {
  status: 'ok'
  boards: BoardSummary[]
  board: {
    id: string
    manifest: { rel: string; mtimeMs: number; size: number }
    writable: boolean
  }
  files: ImageFileEntry[]
  warnings: string[]
}

export type ApplyOp =
  | { kind: 'save'; manifest: BoardManifest }
  | { kind: 'createBoard'; title: string }
  | { kind: 'renameBoard'; title: string }
  | { kind: 'deleteBoard' }
  | { kind: 'renameItem'; itemId: string; title: string }
  | { kind: 'renameItemFile'; itemId: string; newName: string }
  | { kind: 'trashItem'; itemId: string }
  | { kind: 'removeItem'; itemId: string }
  | { kind: 'copyItem'; itemId: string }
  | {
    kind: 'importImage'
    filename: string
    mime: string
    dataBase64: string
    x?: number
    y?: number
    w?: number
    h?: number
  }
  | {
    kind: 'writeImage'
    itemId?: string
    src?: string
    mode: 'overwrite' | 'copy'
    mime: string
    dataBase64: string
    expectedHash?: string
    natural?: { width: number; height: number }
    itemPatch?: { w?: number; h?: number }
    title?: string
  }

export interface ApplyRequest {
  sessionId: string
  boardId?: string
  baseRev?: number
  baseHash?: string
  force?: boolean
  op: ApplyOp
}

export interface ApplyOk {
  status: 'ok'
  rev: number
  hash: string
  manifest: BoardManifest
  board?: BoardSummary
  boardId?: string
  file?: ImageFileEntry
  item?: BoardItem
  warnings: string[]
}

export interface ApplyConflict {
  status: 'conflict'
  rev: number
  hash: string
  manifest: BoardManifest
  fileHash?: string
}

export interface ApplyError {
  status: 'error'
  error: { code: string; message: string; details?: unknown }
}

export type ApplyResult = ApplyOk | ApplyConflict | ApplyError

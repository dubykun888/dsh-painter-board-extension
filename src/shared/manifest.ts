import { MANIFEST_VERSION, type BoardItem, type BoardManifest } from './types.ts'
import { normalizeSrc } from './paths.ts'

export const MANIFEST_FILE = 'canvas.json'
export const MANIFEST_BACKUP = 'canvas.json.bak'

export interface NormalizeOptions {
  now?: string
  maxItems?: number
  fallbackTitle?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function isoOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback
}

export function newItemId(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined
  if (cryptoApi?.randomUUID) return `itm_${cryptoApi.randomUUID().replace(/-/g, '').slice(0, 12)}`
  return `itm_${Math.random().toString(16).slice(2, 10)}${Date.now().toString(16).slice(-4)}`
}

export function createManifest(title: string, now = new Date().toISOString()): BoardManifest {
  const clean = String(title ?? '').trim().slice(0, 80) || '画板'
  return {
    version: MANIFEST_VERSION,
    rev: 0,
    title: clean,
    createdAt: now,
    updatedAt: now,
    grid: { size: 8, snap: true, visible: true },
    items: [],
  }
}

/**
 * Tolerant normalization: unknown fields survive, invalid items are dropped with
 * an issue. The Host calls this before writing; the Client calls it after reading.
 */
export function normalizeManifest(raw: unknown, options: NormalizeOptions = {}): {
  manifest: BoardManifest
  issues: string[]
} {
  const now = options.now ?? new Date().toISOString()
  if (!isRecord(raw)) throw new Error('manifest must be an object')
  const version = raw.version === undefined ? MANIFEST_VERSION : Number(raw.version)
  if (version !== MANIFEST_VERSION) throw new Error(`unsupported manifest version: ${String(raw.version)}`)

  const issues: string[] = []
  const rev = Number.isInteger(raw.rev) && Number(raw.rev) >= 0 ? Number(raw.rev) : 0
  const title = typeof raw.title === 'string' && raw.title.trim() !== ''
    ? raw.title.trim().slice(0, 80)
    : (options.fallbackTitle ?? '画板')
  const createdAt = isoOr(raw.createdAt, now)
  const updatedAt = isoOr(raw.updatedAt, createdAt)
  const gridRaw = isRecord(raw.grid) ? raw.grid : {}
  const grid = {
    size: finiteNumber(gridRaw.size, 8, 1, 128),
    snap: gridRaw.snap !== false,
    visible: gridRaw.visible !== false,
  }

  const items: BoardItem[] = []
  const ids = new Set<string>()
  const srcs = new Set<string>()
  const rawItems = Array.isArray(raw.items) ? raw.items : []
  const maxItems = options.maxItems ?? 2000
  for (const [index, candidate] of rawItems.entries()) {
    if (items.length >= maxItems) {
      issues.push(`items truncated at ${maxItems}`)
      break
    }
    if (!isRecord(candidate)) {
      issues.push(`item ${index} is not an object`)
      continue
    }
    const id = typeof candidate.id === 'string' ? candidate.id : ''
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || ids.has(id)) {
      issues.push(`item ${index} has an invalid or duplicate id`)
      continue
    }
    let src: string
    try {
      src = normalizeSrc(String(candidate.src ?? ''))
    } catch (error) {
      issues.push(`item ${index} src rejected: ${(error as Error).message}`)
      continue
    }
    if (srcs.has(src)) {
      issues.push(`item ${index} duplicates src ${src}`)
      continue
    }
    ids.add(id)
    srcs.add(src)
    const natural = isRecord(candidate.natural)
      ? {
        width: Math.max(1, Math.round(finiteNumber(candidate.natural.width, 1, 1, 100000))),
        height: Math.max(1, Math.round(finiteNumber(candidate.natural.height, 1, 1, 100000))),
      }
      : undefined
    const item: BoardItem = {
      ...candidate,
      id,
      src,
      title: typeof candidate.title === 'string' && candidate.title !== '' ? candidate.title.slice(0, 200) : undefined,
      x: finiteNumber(candidate.x, 40, -1_000_000, 1_000_000),
      y: finiteNumber(candidate.y, 40, -1_000_000, 1_000_000),
      w: finiteNumber(candidate.w, 320, 24, 20_000),
      h: finiteNumber(candidate.h, 240, 24, 20_000),
      rotation: finiteNumber(candidate.rotation, 0, 0, 359.999),
      z: Number.isInteger(candidate.z) ? Number(candidate.z) : index,
      opacity: finiteNumber(candidate.opacity, 1, 0, 1),
      locked: candidate.locked === true,
      hidden: candidate.hidden === true,
      note: typeof candidate.note === 'string' && candidate.note.trim() !== ''
        ? candidate.note.trim().slice(0, 500)
        : undefined,
      natural,
      createdAt: typeof candidate.createdAt === 'string' ? candidate.createdAt : undefined,
      updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : undefined,
    }
    if (item.title === undefined) delete item.title
    if (item.note === undefined) delete item.note
    if (item.natural === undefined) delete item.natural
    if (item.createdAt === undefined) delete item.createdAt
    if (item.updatedAt === undefined) delete item.updatedAt
    items.push(item)
  }

  return {
    manifest: {
      ...raw,
      version: MANIFEST_VERSION,
      rev,
      title,
      createdAt,
      updatedAt,
      grid,
      items,
    },
    issues,
  }
}

export function parseManifest(text: string, options: NormalizeOptions = {}): {
  manifest: BoardManifest
  issues: string[]
} {
  const clean = text.replace(/^\uFEFF/, '')
  let raw: unknown
  try {
    raw = JSON.parse(clean)
  } catch (error) {
    throw new Error(`canvas.json is not valid JSON: ${(error as Error).message}`)
  }
  return normalizeManifest(raw, options)
}

export function nextPosition(items: BoardItem[], width = 360, height = 300): { x: number; y: number } {
  if (items.length === 0) return { x: 40, y: 40 }
  let bottom = 0
  for (const item of items) bottom = Math.max(bottom, item.y + item.h)
  return { x: 40, y: Math.round(bottom + 80) }
}

export function topZ(items: BoardItem[]): number {
  let z = -1
  for (const item of items) z = Math.max(z, item.z)
  return z + 1
}

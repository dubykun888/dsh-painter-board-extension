import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { BoardManifest } from '../shared/types.ts'
import { MANIFEST_BACKUP, MANIFEST_FILE, parseManifest } from '../shared/manifest.ts'
import { PainterError } from './workspace.ts'

const queues = new Map<string, Promise<void>>()

/** Serialize work per board directory (and per canvas root for board-level ops). */
export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve()
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const tail = prev.then(() => gate)
  queues.set(key, tail)
  return prev.then(fn).finally(() => {
    release()
    if (queues.get(key) === tail) queues.delete(key)
  })
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

export function formatHash(hex: string): string {
  return `sha256:${hex}`
}

export async function hashFile(file: string): Promise<string> {
  const data = await readFile(file)
  return formatHash(sha256Hex(data))
}

export async function fileInfo(file: string): Promise<{ mtimeMs: number; size: number } | undefined> {
  const info = await stat(file).catch(() => undefined)
  return info === undefined ? undefined : { mtimeMs: info.mtimeMs, size: info.size }
}

export interface LoadedManifest {
  manifest: BoardManifest
  hash: string
  text: string
  mtimeMs: number
  size: number
}

export async function loadManifest(boardDir: string, fallbackTitle: string): Promise<LoadedManifest> {
  const file = path.join(boardDir, MANIFEST_FILE)
  const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
  if (text === undefined) {
    throw new PainterError('painter/board-invalid', `missing ${MANIFEST_FILE}`)
  }
  const { manifest } = parseManifest(text, { fallbackTitle })
  const info = await stat(file)
  return { manifest, hash: formatHash(sha256Hex(text)), text, mtimeMs: info.mtimeMs, size: info.size }
}

export async function writeManifestAtomic(
  boardDir: string,
  manifest: BoardManifest,
  historyLimit = 0,
): Promise<{ hash: string; mtimeMs: number; size: number; text: string }> {
  await mkdir(boardDir, { recursive: true })
  const target = path.join(boardDir, MANIFEST_FILE)
  const text = `${JSON.stringify(manifest, null, 2)}\n`
  const previous = await readFile(target).catch(() => undefined)
  if (previous !== undefined) {
    await writeFile(path.join(boardDir, MANIFEST_BACKUP), previous).catch(() => undefined)
  }
  const tmp = path.join(boardDir, `.${MANIFEST_FILE}.tmp-${process.pid}-${Date.now()}`)
  await writeFile(tmp, text, 'utf8')
  await renameWithRetry(tmp, target)
  const info = await stat(target)
  if (historyLimit > 0) {
    // backup retention is handled by image history, not the manifest; keep one .bak
  }
  return { hash: formatHash(sha256Hex(text)), mtimeMs: info.mtimeMs, size: info.size, text }
}

export async function writeBytesAtomic(target: string, data: Uint8Array): Promise<void> {
  const dir = path.dirname(target)
  await mkdir(dir, { recursive: true })
  const tmp = path.join(dir, `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`)
  await writeFile(tmp, data)
  try {
    await renameWithRetry(tmp, target)
  } catch (error) {
    await unlink(tmp).catch(() => undefined)
    throw error
  }
}

export async function renameWithRetry(from: string, to: string, attempts = 3): Promise<void> {
  let last: unknown
  for (let i = 0; i < attempts; i += 1) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      last = error
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') break
      await new Promise(resolve => setTimeout(resolve, [50, 150, 400][i] ?? 400))
    }
  }
  throw last
}

export async function backupFile(boardDir: string, src: string, historyLimit: number): Promise<string | undefined> {
  if (historyLimit <= 0) return undefined
  const source = path.join(boardDir, src)
  const exists = await stat(source).then(info => info.isFile()).catch(() => false)
  if (!exists) return undefined
  const stamp = timestamp()
  const dest = path.join(boardDir, '.history', stamp, src)
  await mkdir(path.dirname(dest), { recursive: true })
  await copyFile(source, dest)
  return dest
}

export function timestamp(date = new Date()): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`
}

export async function pruneHistory(boardDir: string, limit: number): Promise<void> {
  if (limit <= 0) return
  const { readdir, rm } = await import('node:fs/promises')
  const root = path.join(boardDir, '.history')
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const dirs = entries.filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
  while (dirs.length > limit) {
    const name = dirs.shift()
    if (name !== undefined) await rm(path.join(root, name), { recursive: true, force: true }).catch(() => undefined)
  }
}

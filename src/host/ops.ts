import { copyFile, mkdir, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import type { ApplyOp, BoardItem, BoardManifest, ImageFileEntry, PainterConfig } from '../shared/types.ts'
import { normalizeManifest, newItemId, nextPosition, topZ } from '../shared/manifest.ts'
import { imageMime, normalizeSrc, sanitizeFileName, splitExt, uniqueName } from '../shared/paths.ts'
import { PainterError, assertInside } from './workspace.ts'
import { backupFile, hashFile, pruneHistory, timestamp, writeBytesAtomic } from './store.ts'

export interface OpResult {
  manifest: BoardManifest
  item?: BoardItem
  file?: ImageFileEntry
}

function findItem(manifest: BoardManifest, itemId: string): BoardItem {
  const item = manifest.items.find(candidate => candidate.id === itemId)
  if (item === undefined) throw new PainterError('painter/item-not-found', `item not found: ${itemId}`)
  return item
}

function resolveTarget(boardDir: string, src: string): string {
  const target = path.resolve(boardDir, src)
  assertInside(boardDir, target)
  return target
}

function decodeBase64(data: string): Buffer {
  if (typeof data !== 'string' || data.trim() === '') throw new PainterError('painter/path-invalid', 'empty image payload')
  const buf = Buffer.from(data, 'base64')
  if (buf.length === 0) throw new PainterError('painter/path-invalid', 'image payload is not base64')
  return buf
}

function detectMime(buf: Uint8Array): string | undefined {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png'
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.length >= 12
    && String.fromCharCode(buf[0], buf[1], buf[2], buf[3]) === 'RIFF'
    && String.fromCharCode(buf[8], buf[9], buf[10], buf[11]) === 'WEBP') return 'image/webp'
  if (buf.length >= 4 && String.fromCharCode(buf[0], buf[1], buf[2], buf[3]).startsWith('GIF8')) return 'image/gif'
  return undefined
}

function extForMime(mime: string): string {
  if (mime === 'image/png') return 'png'
  if (mime === 'image/jpeg') return 'jpg'
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/gif') return 'gif'
  throw new PainterError('painter/unsupported-format', `unsupported image mime: ${mime}`)
}

function validateImage(data: Buffer, mime: string, config: PainterConfig): void {
  if (data.length > config.maxImageBytes) {
    throw new PainterError('painter/too-large', `image exceeds ${config.maxImageBytes} bytes`)
  }
  const detected = detectMime(data)
  if (detected === undefined) throw new PainterError('painter/unsupported-format', 'unrecognized image bytes')
  if (detected !== mime) {
    throw new PainterError('painter/unsupported-format', `declared ${mime} but bytes look like ${detected}`)
  }
}

async function takenNames(dir: string): Promise<Set<string>> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  return new Set(entries.filter(entry => entry.isFile()).map(entry => entry.name.toLowerCase()))
}

async function uniqueImageName(dir: string, filename: string, mime: string): Promise<{ name: string; ext: string }> {
  const ext = extForMime(mime)
  const { base } = splitExt(sanitizeFileName(filename))
  const taken = await takenNames(dir)
  const name = uniqueName(base || 'image', ext, taken)
  return { name, ext }
}

async function fileEntryFor(boardDir: string, src: string): Promise<ImageFileEntry> {
  const info = await stat(path.join(boardDir, src))
  return { src, size: info.size, mtimeMs: info.mtimeMs }
}

function touch(item: BoardItem, now: string): void {
  item.updatedAt = now
}

export async function applyBoardOp(args: {
  boardDir: string
  manifest: BoardManifest
  op: ApplyOp
  config: PainterConfig
  now: string
}): Promise<OpResult> {
  const { boardDir, op, config, now } = args
  const manifest = args.manifest

  switch (op.kind) {
    case 'save': {
      const { manifest: next } = normalizeManifest(op.manifest, {
        now,
        maxItems: config.maxItemsPerBoard,
        fallbackTitle: manifest.title,
      })
      next.title = next.title || manifest.title
      next.createdAt = manifest.createdAt
      next.updatedAt = now
      return { manifest: next }
    }
    case 'renameBoard': {
      manifest.title = String(op.title ?? '').trim().slice(0, 80) || manifest.title
      manifest.updatedAt = now
      return { manifest }
    }
    case 'renameItem': {
      const item = findItem(manifest, op.itemId)
      item.title = String(op.title ?? '').slice(0, 200)
      touch(item, now)
      return { manifest, item }
    }
    case 'renameItemFile': {
      const item = findItem(manifest, op.itemId)
      const dir = path.dirname(path.resolve(boardDir, item.src))
      assertInside(boardDir, dir)
      const sanitized = sanitizeFileName(op.newName)
      const { base, ext } = splitExt(sanitized)
      if (!ext || imageMime(`x.${ext}`) === undefined) {
        throw new PainterError('painter/path-invalid', 'new name must keep an image extension')
      }
      const name = `${base}.${ext}`
      const target = path.join(dir, name)
      assertInside(boardDir, target)
      const exists = await stat(target).then(() => true).catch(() => false)
      if (exists) throw new PainterError('painter/path-exists', `target already exists: ${name}`)
      const sourceAbs = resolveTarget(boardDir, item.src)
      await import('node:fs/promises').then(fs => fs.rename(sourceAbs, target))
      const relDir = path.relative(boardDir, dir).split(path.sep).join('/')
      item.src = relDir === '' ? name : `${relDir}/${name}`
      touch(item, now)
      return { manifest, item, file: await fileEntryFor(boardDir, item.src) }
    }
    case 'removeItem': {
      manifest.items = manifest.items.filter(item => item.id !== op.itemId)
      manifest.updatedAt = now
      return { manifest }
    }
    case 'trashItem': {
      const item = findItem(manifest, op.itemId)
      const sourceAbs = resolveTarget(boardDir, item.src)
      const dest = path.join(boardDir, '.trash', timestamp(), item.src)
      await mkdir(path.dirname(dest), { recursive: true })
      await import('node:fs/promises').then(fs => fs.rename(sourceAbs, dest)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
      manifest.items = manifest.items.filter(candidate => candidate.id !== item.id)
      manifest.updatedAt = now
      return { manifest }
    }
    case 'copyItem': {
      const item = findItem(manifest, op.itemId)
      const dir = path.dirname(path.resolve(boardDir, item.src))
      assertInside(boardDir, dir)
      const { base, ext } = splitExt(path.basename(item.src))
      const taken = await takenNames(dir)
      const name = uniqueName(base, ext, taken)
      const sourceAbs = resolveTarget(boardDir, item.src)
      const target = path.join(dir, name)
      assertInside(boardDir, target)
      await copyFile(sourceAbs, target)
      const relDir = path.relative(boardDir, dir).split(path.sep).join('/')
      const src = relDir === '' ? name : `${relDir}/${name}`
      const position = nextPosition(manifest.items)
      const copy: BoardItem = {
        ...item,
        id: newItemId(),
        src,
        title: item.title === undefined ? undefined : `${item.title} 副本`,
        x: position.x,
        y: position.y,
        z: topZ(manifest.items),
        createdAt: now,
        updatedAt: now,
      }
      manifest.items.push(copy)
      manifest.updatedAt = now
      return { manifest, item: copy, file: await fileEntryFor(boardDir, src) }
    }
    case 'importImage': {
      const data = decodeBase64(op.dataBase64)
      validateImage(data, op.mime, config)
      const imagesDir = path.join(boardDir, 'images')
      await mkdir(imagesDir, { recursive: true })
      const { name } = await uniqueImageName(imagesDir, op.filename, op.mime)
      const src = `images/${name}`
      await writeBytesAtomic(path.join(imagesDir, name), data)
      const fallback = nextPosition(manifest.items)
      const item: BoardItem = {
        id: newItemId(),
        src,
        title: splitExt(name).base,
        x: Number.isFinite(op.x) ? Number(op.x) : fallback.x,
        y: Number.isFinite(op.y) ? Number(op.y) : fallback.y,
        w: Number.isFinite(op.w) ? Number(op.w) : 400,
        h: Number.isFinite(op.h) ? Number(op.h) : 300,
        rotation: 0,
        z: topZ(manifest.items),
        locked: false,
        hidden: false,
        createdAt: now,
        updatedAt: now,
      }
      manifest.items.push(item)
      manifest.updatedAt = now
      return { manifest, item, file: await fileEntryFor(boardDir, src) }
    }
    case 'writeImage': {
      const targetItem = op.itemId !== undefined ? findItem(manifest, op.itemId) : undefined
      const src = targetItem?.src ?? (op.src === undefined ? undefined : normalizeSrc(op.src))
      if (src === undefined) throw new PainterError('painter/path-invalid', 'writeImage needs itemId or src')
      const data = decodeBase64(op.dataBase64)
      validateImage(data, op.mime, config)
      const sourceAbs = resolveTarget(boardDir, src)
      if (op.mode === 'overwrite') {
        const exists = await stat(sourceAbs).then(info => info.isFile()).catch(() => false)
        if (!exists) throw new PainterError('painter/file-missing', `source image is missing: ${src}`)
        if (op.expectedHash !== undefined) {
          const current = await hashFile(sourceAbs)
          if (current !== op.expectedHash) {
            throw new PainterError('painter/file-changed', 'source image changed on disk', { current })
          }
        }
        await backupFile(boardDir, src, config.historyLimit)
        await writeBytesAtomic(sourceAbs, data)
        if (targetItem !== undefined) {
          if (op.natural !== undefined) targetItem.natural = op.natural
          if (op.itemPatch?.w !== undefined) targetItem.w = Number(op.itemPatch.w)
          if (op.itemPatch?.h !== undefined) targetItem.h = Number(op.itemPatch.h)
          touch(targetItem, now)
        }
        manifest.updatedAt = now
        await pruneHistory(boardDir, config.historyLimit)
        return { manifest, item: targetItem, file: await fileEntryFor(boardDir, src) }
      }
      const dir = path.dirname(path.resolve(boardDir, src))
      assertInside(boardDir, dir)
      const { base, ext } = splitExt(path.basename(src))
      const taken = await takenNames(dir)
      const name = uniqueName(`${base} (edited)`, ext, taken)
      const target = path.join(dir, name)
      assertInside(boardDir, target)
      await writeBytesAtomic(target, data)
      const relDir = path.relative(boardDir, dir).split(path.sep).join('/')
      const newSrc = relDir === '' ? name : `${relDir}/${name}`
      const sourceItem = targetItem ?? findItemBySrc(manifest, src)
      const fallback = nextPosition(manifest.items)
      const item: BoardItem = {
        id: newItemId(),
        src: newSrc,
        title: op.title ?? splitExt(name).base,
        x: fallback.x,
        y: fallback.y,
        w: op.itemPatch?.w ?? sourceItem?.w ?? 400,
        h: op.itemPatch?.h ?? sourceItem?.h ?? 300,
        rotation: sourceItem?.rotation ?? 0,
        z: topZ(manifest.items),
        locked: false,
        hidden: false,
        natural: op.natural,
        createdAt: now,
        updatedAt: now,
      }
      manifest.items.push(item)
      manifest.updatedAt = now
      await pruneHistory(boardDir, config.historyLimit)
      return { manifest, item, file: await fileEntryFor(boardDir, newSrc) }
    }
    default:
      throw new PainterError('painter/unknown-op', `unknown op: ${(op as { kind?: string }).kind ?? '?'}`)
  }
}

function findItemBySrc(manifest: BoardManifest, src: string): BoardItem | undefined {
  return manifest.items.find(item => item.src === src)
}

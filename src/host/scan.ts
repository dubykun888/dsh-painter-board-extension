import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import type { ImageFileEntry } from '../shared/types.ts'
import { isImagePath } from '../shared/paths.ts'

const MAX_DEPTH = 4

/** Recursively list supported image files inside one board folder. */
export async function scanImages(boardDir: string, maxItems: number): Promise<ImageFileEntry[]> {
  const out: ImageFileEntry[] = []
  const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || out.length >= maxItems) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (out.length >= maxItems) return
      const name = entry.name
      if (name.startsWith('.') || name === 'canvas.json.bak') continue
      const childRel = rel === '' ? name : `${rel}/${name}`
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        await walk(path.join(dir, name), childRel, depth + 1)
        continue
      }
      if (!entry.isFile() || !isImagePath(name)) continue
      const info = await stat(path.join(dir, name)).catch(() => undefined)
      if (info === undefined || !info.isFile()) continue
      out.push({ src: childRel, size: info.size, mtimeMs: info.mtimeMs })
    }
  }
  await walk(boardDir, '', 0)
  out.sort((a, b) => a.src.localeCompare(b.src))
  return out
}

import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { BoardSummary, PainterConfig } from '../shared/types.ts'
import { createManifest } from '../shared/manifest.ts'
import { isBoardId, slugifyBoardTitle } from '../shared/paths.ts'
import { PainterError, assertInside } from './workspace.ts'
import { timestamp, writeManifestAtomic } from './store.ts'

export const CANVAS_README = `# DSH Canvas

这个目录是 DSH 画板的根。每块画板是它的一个子文件夹：

    canvas/<board>/canvas.json     画板清单
    canvas/<board>/images/         默认图片目录
    canvas/<board>/<subdir>/       外部写入的子目录（可选）
    canvas/<board>/.history/       覆盖保存前的原图
    canvas/<board>/.trash/         删除的图片
    canvas/.trash/                 删除的画板

canvas.json 的 items[] 记录每张图片的 src（相对画板文件夹）、位置 x/y、显示尺寸 w/h、
旋转 rotation、层级 z、锁定/隐藏、原图尺寸 natural。修改清单后把 rev 加 1，并更新 updatedAt。

支持格式：PNG / JPEG / WebP / GIF；单文件不超过 20 MiB。
不要删除 canvas.json.bak、.history/、.trash/；不要在画板页面保存时并发写清单。

给 agent：先读 canvas/<board>/canvas.json，再按需用 read_image 查看 items[].src。
放入图片：把文件写进 canvas/<board>/，可选在清单里追加条目。
`

export function canvasRootFor(workspaceRoot: string, config: PainterConfig): string {
  return path.join(workspaceRoot, config.rootFolder)
}

export async function ensureCanvasRoot(canvasRoot: string): Promise<{ created: boolean }> {
  const existed = await stat(canvasRoot).then(info => info.isDirectory()).catch(() => false)
  await mkdir(canvasRoot, { recursive: true })
  const readme = path.join(canvasRoot, 'README.md')
  const hasReadme = await stat(readme).then(info => info.isFile()).catch(() => false)
  if (!hasReadme) await writeFile(readme, CANVAS_README, 'utf8')
  return { created: !existed }
}

export function boardDirFor(canvasRoot: string, boardId: string): string {
  if (!isBoardId(boardId)) throw new PainterError('painter/path-invalid', `invalid board id: ${boardId}`)
  const dir = path.join(canvasRoot, boardId)
  assertInside(canvasRoot, dir)
  return dir
}

export async function listBoards(canvasRoot: string): Promise<BoardSummary[]> {
  const entries = await readdir(canvasRoot, { withFileTypes: true }).catch(() => [])
  const boards: BoardSummary[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const dir = path.join(canvasRoot, entry.name)
    const manifestPath = path.join(dir, 'canvas.json')
    const hasManifest = await stat(manifestPath).then(info => info.isFile()).catch(() => false)
    if (!hasManifest) continue
    let title = entry.name
    let createdAt = ''
    try {
      const raw = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>
      if (typeof raw.title === 'string' && raw.title.trim() !== '') title = raw.title.trim()
      if (typeof raw.createdAt === 'string') createdAt = raw.createdAt
    } catch {
      // corrupted manifest still lists the board so the user can repair it
    }
    boards.push({ id: entry.name, title, rel: `canvas/${entry.name}`, createdAt })
  }
  boards.sort((a, b) => (a.createdAt || a.id).localeCompare(b.createdAt || b.id))
  return boards
}

export async function createBoard(canvasRoot: string, title: string): Promise<BoardSummary> {
  const existing = new Set((await readdir(canvasRoot, { withFileTypes: true }).catch(() => []))
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name.toLowerCase()))
  const base = slugifyBoardTitle(title)
  let id = base
  let n = 2
  while (existing.has(id.toLowerCase())) {
    id = `${base}-${n}`
    n += 1
  }
  const dir = boardDirFor(canvasRoot, id)
  await mkdir(path.join(dir, 'images'), { recursive: true })
  const manifest = createManifest(title)
  await writeManifestAtomic(dir, manifest)
  return { id, title: manifest.title, rel: `canvas/${id}`, createdAt: manifest.createdAt }
}

export async function deleteBoard(canvasRoot: string, boardId: string): Promise<string> {
  const dir = boardDirFor(canvasRoot, boardId)
  const exists = await stat(dir).then(info => info.isDirectory()).catch(() => false)
  if (!exists) throw new PainterError('painter/board-not-found', `board not found: ${boardId}`)
  const trash = path.join(canvasRoot, '.trash', timestamp(), boardId)
  await mkdir(path.dirname(trash), { recursive: true })
  await rename(dir, trash)
  return trash
}

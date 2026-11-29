import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createBoard, deleteBoard, ensureCanvasRoot, listBoards } from '../src/host/boards.ts'
import { hashFile, loadManifest, sha256Hex, formatHash, withLock, writeManifestAtomic } from '../src/host/store.ts'
import { scanImages } from '../src/host/scan.ts'
import { createManifest } from '../src/shared/manifest.ts'

test('host board, manifest and scan lifecycle', async t => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'dsh-painter-test-'))
  t.after(async () => { await rm(tmp, { recursive: true, force: true }) })
  const canvasRoot = path.join(tmp, 'canvas')
  const created = await ensureCanvasRoot(canvasRoot)
  assert.equal(created.created, true)
  assert.equal(await readFile(path.join(canvasRoot, 'README.md'), 'utf8').then(text => text.includes('canvas/<board>')), true)

  const board = await createBoard(canvasRoot, 'Board One')
  assert.equal(board.id, 'board-one')
  assert.equal(board.title, 'Board One')
  const boards = await listBoards(canvasRoot)
  assert.equal(boards.length, 1)
  assert.equal(boards[0].id, 'board-one')

  const boardDir = path.join(canvasRoot, board.id)
  const imagesDir = path.join(boardDir, 'images')
  await mkdir(imagesDir, { recursive: true })
  await writeFile(path.join(imagesDir, 'a.png'), new Uint8Array([137, 80, 78, 71]))
  await writeFile(path.join(imagesDir, 'note.txt'), 'not an image')
  await writeFile(path.join(boardDir, '.hidden.png'), new Uint8Array([1]))

  const files = await scanImages(boardDir, 100)
  assert.equal(files.length, 1)
  assert.equal(files[0].src, 'images/a.png')

  const loaded = await loadManifest(boardDir, board.title)
  assert.equal(loaded.manifest.title, 'Board One')
  assert.equal(loaded.manifest.items.length, 0)
  assert.equal(loaded.hash, formatHash(sha256Hex(loaded.text)))

  const next = { ...loaded.manifest, rev: 4, title: 'Renamed' }
  const written = await writeManifestAtomic(boardDir, next)
  assert.equal(written.hash, formatHash(sha256Hex(written.text)))
  const reloaded = await loadManifest(boardDir, 'fallback')
  assert.equal(reloaded.manifest.rev, 4)
  assert.equal(reloaded.manifest.title, 'Renamed')
  assert.equal(await hashFile(path.join(imagesDir, 'a.png')), formatHash(sha256Hex(new Uint8Array([137, 80, 78, 71]))))

  await deleteBoard(canvasRoot, board.id)
  assert.equal((await listBoards(canvasRoot)).length, 0)
  await assert.rejects(stat(boardDir))
  const trashEntries = await stat(path.join(canvasRoot, '.trash')).then(info => info.isDirectory())
  assert.equal(trashEntries, true)
})

test('withLock serializes concurrent work', async () => {
  let value = 0
  const work = async () => {
    const current = value
    await new Promise(resolve => setTimeout(resolve, 10))
    value = current + 1
  }
  await Promise.all([withLock('test', work), withLock('test', work), withLock('test', work)])
  assert.equal(value, 3)
})

test('createManifest output loads back unchanged', async t => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'dsh-painter-manifest-'))
  t.after(async () => { await rm(tmp, { recursive: true, force: true }) })
  await mkdir(tmp, { recursive: true })
  const manifest = createManifest('Manifest')
  const written = await writeManifestAtomic(tmp, manifest)
  assert.ok(written.text.includes('"version": 1'))
  const loaded = await loadManifest(tmp, 'Manifest')
  assert.deepEqual(loaded.manifest, manifest)
})

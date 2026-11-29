import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createManifest,
  nextPosition,
  normalizeManifest,
  parseManifest,
  topZ,
} from '../src/shared/manifest.ts'
import {
  imageMime,
  isBoardId,
  isImagePath,
  normalizeSrc,
  safeRelativePath,
  sanitizeFileName,
  slugifyBoardTitle,
  splitExt,
  uniqueName,
} from '../src/shared/paths.ts'

test('createManifest returns an empty v1 manifest', () => {
  const manifest = createManifest('  My Board  ')
  assert.equal(manifest.version, 1)
  assert.equal(manifest.title, 'My Board')
  assert.equal(manifest.rev, 0)
  assert.deepEqual(manifest.items, [])
})

test('safeRelativePath accepts nested images and rejects escapes', () => {
  assert.equal(safeRelativePath('images/a.png'), 'images/a.png')
  assert.equal(safeRelativePath('images\\a.png'), 'images/a.png')
  assert.throws(() => safeRelativePath('../a.png'))
  assert.throws(() => safeRelativePath('/etc/passwd'))
  assert.throws(() => safeRelativePath('images/.hidden/a.png'))
  assert.throws(() => safeRelativePath(''))
})

test('normalizeSrc only accepts image extensions', () => {
  assert.equal(normalizeSrc('images/a.PNG'), 'images/a.PNG')
  assert.equal(normalizeSrc('images/a.jpeg'), 'images/a.jpeg')
  assert.throws(() => normalizeSrc('notes.txt'))
  assert.throws(() => normalizeSrc('images/../a.png'))
})

test('path and filename helpers', () => {
  assert.equal(imageMime('a.JPG'), 'image/jpeg')
  assert.equal(imageMime('a.webp'), 'image/webp')
  assert.equal(imageMime('a.txt'), undefined)
  assert.equal(isImagePath('a.gif'), true)
  assert.equal(isImagePath('a.svg'), false)
  assert.equal(sanitizeFileName('bad/name?.png'), 'bad-name-.png')
  assert.deepEqual(splitExt('a.b.png'), { base: 'a.b', ext: 'png' })
  assert.equal(uniqueName('a', 'png', new Set(['a.png', 'a-2.png'])), 'a-3.png')
  assert.equal(slugifyBoardTitle('画板 1'), '1')
  assert.equal(slugifyBoardTitle('Hello World!'), 'hello-world')
  assert.equal(isBoardId('board-1'), true)
  assert.equal(isBoardId('../x'), false)
})

test('normalizeManifest filters invalid and duplicate items', () => {
  const { manifest, issues } = normalizeManifest({
    version: 1,
    title: 'T',
    rev: 3,
    items: [
      { id: 'a', src: 'images/a.png', x: 1, y: 2, w: 100, h: 50, z: 2 },
      { id: 'a', src: 'images/b.png' },
      { id: 'c', src: '../escape.png' },
      { id: 'd', src: 'images/d.png', w: 99999 },
    ],
  })
  assert.equal(manifest.rev, 3)
  assert.equal(manifest.items.length, 2)
  assert.equal(manifest.items[1].w, 20000)
  assert.ok(issues.length >= 2)
})

test('normalizeManifest preserves trimmed text notes', () => {
  const { manifest } = normalizeManifest({
    version: 1,
    items: [{ id: 'n', src: 'images/n.png', note: '  第一行\n第二行  ' }],
  })
  assert.equal(manifest.items[0].note, '第一行\n第二行')
})

test('parseManifest rejects invalid JSON and unsupported versions', () => {
  assert.throws(() => parseManifest('{'))
  assert.throws(() => parseManifest(JSON.stringify({ version: 2 })))
})

test('nextPosition stacks below existing items and topZ finds the maximum', () => {
  assert.deepEqual(nextPosition([]), { x: 40, y: 40 })
  const items = [
    { id: 'a', src: 'images/a.png', x: 0, y: 0, w: 10, h: 30, z: 2 },
    { id: 'b', src: 'images/b.png', x: 0, y: 10, w: 10, h: 50, z: 5 },
  ]
  assert.deepEqual(nextPosition(items), { x: 40, y: 140 })
  assert.equal(topZ(items), 6)
})

/** Path, id, and filename rules shared by Host and Client. */

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif'] as const
export const BOARD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export function isImagePath(path: string): boolean {
  const lower = path.toLowerCase()
  return IMAGE_EXTENSIONS.some(ext => lower.endsWith(`.${ext}`))
}

export function imageMime(path: string): string | undefined {
  const lower = path.toLowerCase()
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  return undefined
}

/** Normalize a manifest-relative path and refuse absolute, nested-escape, or dot segments. */
export function safeRelativePath(input: string, options: { allowEmpty?: boolean } = {}): string {
  const raw = String(input ?? '').replace(/\\/g, '/').trim()
  if (raw === '') {
    if (options.allowEmpty) return ''
    throw new Error('empty path')
  }
  if (raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) throw new Error('absolute path')
  if (raw.includes('\0')) throw new Error('NUL in path')
  const segments = raw.split('/')
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') throw new Error('invalid path segment')
    if (segment.startsWith('.')) throw new Error('dot path segment')
  }
  return segments.join('/')
}

export function sanitizeFileName(name: string): string {
  const base = String(name ?? '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .trim()
  return base === '' ? 'image' : base.slice(0, 120)
}

export function splitExt(name: string): { base: string; ext: string } {
  const index = name.lastIndexOf('.')
  if (index <= 0) return { base: name, ext: '' }
  return { base: name.slice(0, index), ext: name.slice(index + 1).toLowerCase() }
}

export function uniqueName(base: string, ext: string, taken: Set<string>): string {
  const suffix = ext === '' ? '' : `.${ext}`
  let candidate = `${base}${suffix}`
  let n = 2
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${base}-${n}${suffix}`
    n += 1
  }
  return candidate
}

export function slugifyBoardTitle(title: string): string {
  const slug = String(title ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug === '' ? 'board' : slug
}

export function isBoardId(value: string): boolean {
  return BOARD_ID_RE.test(value)
}

/** Validate a manifest image `src`: nested folders are allowed, dot segments are not. */
export function normalizeSrc(src: string): string {
  const path = safeRelativePath(src)
  if (!isImagePath(path)) throw new Error('unsupported image extension')
  return path
}

import type { PainterConfig } from '../shared/types.ts'

const DEFAULTS: PainterConfig = {
  rootFolder: 'canvas',
  maxItemsPerBoard: 2000,
  maxImageBytes: 20 * 1024 * 1024,
  maxEditPixels: 40_000_000,
  refreshIntervalMs: 3000,
  historyLimit: 20,
}

export function normalizeConfig(raw: unknown): PainterConfig {
  const input = (raw ?? {}) as Record<string, unknown>
  const number = (value: unknown, fallback: number, min: number, max: number): number => {
    const n = typeof value === 'number' ? value : Number(value)
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback
  }
  const folder = typeof input.rootFolder === 'string' && input.rootFolder.trim() !== ''
    ? input.rootFolder.trim().replace(/^\/+|\/+$/g, '')
    : DEFAULTS.rootFolder
  return {
    rootFolder: folder.replace(/\\/g, '/'),
    maxItemsPerBoard: number(input.maxItemsPerBoard, DEFAULTS.maxItemsPerBoard, 1, 10000),
    maxImageBytes: number(input.maxImageBytes, DEFAULTS.maxImageBytes, 1024, 32 * 1024 * 1024),
    maxEditPixels: number(input.maxEditPixels, DEFAULTS.maxEditPixels, 1, 100_000_000),
    refreshIntervalMs: number(input.refreshIntervalMs, DEFAULTS.refreshIntervalMs, 500, 60000),
    historyLimit: number(input.historyLimit, DEFAULTS.historyLimit, 0, 200),
  }
}

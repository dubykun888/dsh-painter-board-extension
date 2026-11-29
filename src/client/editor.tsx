import React from 'react'
import type { BoardItem } from '../shared/types.ts'
import { imageMime } from '../shared/paths.ts'
import { formatHash, fromBase64, sha256Hex, toArrayBuffer, toBase64 } from './bytes.ts'
import type { EditorApi, EditorOutcome, EditorRequest } from './editor-api.ts'

type Point = [number, number]
type Rect = { x: number; y: number; w: number; h: number }
type Tool = 'brush' | 'arrow' | 'rect' | 'ellipse' | 'crop' | 'pan'

type Annotation =
  | { kind: 'brush'; points: Point[]; color: string; width: number }
  | { kind: 'arrow'; from: Point; to: Point; color: string; width: number }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; color: string; width: number }
  | { kind: 'ellipse'; x: number; y: number; w: number; h: number; color: string; width: number }

interface HistoryEntry {
  annotations: Annotation[]
  crop: Rect
}

const COLORS = ['#e5484d', '#f5a524', '#30a46c', '#0091ff', '#111111', '#ffffff']
const WIDTH_FACTORS: Array<{ key: string; factor: number }> = [
  { key: 'S', factor: 0.002 },
  { key: 'M', factor: 0.005 },
  { key: 'L', factor: 0.01 },
]

function normalizeRect(a: Point, b: Point): Rect {
  const x = Math.min(a[0], b[0])
  const y = Math.min(a[1], b[1])
  return { x, y, w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) }
}

function drawAnnotation(ctx: CanvasRenderingContext2D, annotation: Annotation): void {
  ctx.save()
  ctx.strokeStyle = annotation.color
  ctx.fillStyle = annotation.color
  ctx.lineWidth = annotation.width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (annotation.kind === 'brush') {
    const points = annotation.points
    if (points.length === 1) {
      ctx.beginPath()
      ctx.arc(points[0][0], points[0][1], annotation.width / 2, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.beginPath()
      ctx.moveTo(points[0][0], points[0][1])
      for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i][0], points[i][1])
      ctx.stroke()
    }
  } else if (annotation.kind === 'arrow') {
    const [x1, y1] = annotation.from
    const [x2, y2] = annotation.to
    const angle = Math.atan2(y2 - y1, x2 - x1)
    const head = Math.max(8, annotation.width * 3.2)
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x2, y2)
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6))
    ctx.moveTo(x2, y2)
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6))
    ctx.stroke()
  } else if (annotation.kind === 'rect') {
    ctx.strokeRect(annotation.x, annotation.y, annotation.w, annotation.h)
  } else {
    ctx.beginPath()
    ctx.ellipse(annotation.x + annotation.w / 2, annotation.y + annotation.h / 2, Math.abs(annotation.w / 2), Math.abs(annotation.h / 2), 0, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

export function EditorHost({ editor, t }: { editor: EditorApi; t: (key: string, params?: Record<string, unknown>) => string }): React.ReactElement | null {
  const request = React.useSyncExternalStore(editor.subscribe, editor.getSnapshot, editor.getSnapshot)
  if (request === undefined) return null
  return (
    <EditorModal
      key={`${request.boardId}:${request.item.id}:${request.manifestRev}`}
      editor={editor}
      request={request}
      t={t}
    />
  )
}

function EditorModal({ editor, request, t }: {
  editor: EditorApi
  request: EditorRequest
  t: (key: string, params?: Record<string, unknown>) => string
}): React.ReactElement {
  const item: BoardItem = request.item
  const mime = imageMime(item.src) ?? 'image/png'
  const [image, setImage] = React.useState<HTMLImageElement | undefined>(undefined)
  const [sourceHash, setSourceHash] = React.useState('')
  const [error, setError] = React.useState<string | undefined>(undefined)
  const [annotations, setAnnotations] = React.useState<Annotation[]>([])
  const [crop, setCrop] = React.useState<Rect>({ x: 0, y: 0, w: 1, h: 1 })
  const [draft, setDraft] = React.useState<Annotation | undefined>(undefined)
  const [cropDraft, setCropDraft] = React.useState<Rect | undefined>(undefined)
  const [tool, setTool] = React.useState<Tool>('brush')
  const [color, setColor] = React.useState(COLORS[0])
  const [widthKey, setWidthKey] = React.useState('M')
  const [zoom, setZoom] = React.useState(1)
  const [pan, setPan] = React.useState({ x: 0, y: 0 })
  const [size, setSize] = React.useState({ w: 0, h: 0 })
  const [undoStack, setUndoStack] = React.useState<HistoryEntry[]>([])
  const [redoStack, setRedoStack] = React.useState<HistoryEntry[]>([])
  const [dirty, setDirty] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [confirmClose, setConfirmClose] = React.useState(false)
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const stageRef = React.useRef<HTMLDivElement | null>(null)
  const dragStart = React.useRef<Point | undefined>(undefined)
  const panStart = React.useRef<{ x: number; y: number; px: number; py: number } | undefined>(undefined)
  const cropStart = React.useRef<Point | undefined>(undefined)

  const factor = WIDTH_FACTORS.find(entry => entry.key === widthKey)?.factor ?? 0.005
  const strokeWidth = image === undefined
    ? 4
    : Math.max(2, Math.round(Math.min(image.naturalWidth, image.naturalHeight) * factor))

  React.useEffect(() => {
    let cancelled = false
    let url: string | undefined
    setError(undefined)
    setImage(undefined)
    setAnnotations([])
    setCropDraft(undefined)
    setDraft(undefined)
    setUndoStack([])
    setRedoStack([])
    setDirty(false)
    void (async () => {
      try {
        if (mime === 'image/gif') throw new Error(t('editor.gifUnsupported'))
        const value = await editor.rpc('readFile', { sessionId: request.sessionId, boardId: request.boardId, src: item.src })
        const bytes = fromBase64(value.data)
        setSourceHash(formatHash(await sha256Hex(bytes)))
        const blob = new Blob([toArrayBuffer(bytes)], { type: mime })
        url = URL.createObjectURL(blob)
        const img = new Image()
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve()
          img.onerror = () => reject(new Error(t('editor.loadError')))
          img.src = url as string
        })
        if (cancelled) return
        setImage(img)
        setCrop({ x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight })
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause))
      }
    })()
    return () => {
      cancelled = true
      if (url !== undefined) URL.revokeObjectURL(url)
    }
  }, [editor, item.src, mime, request.boardId, request.sessionId])

  React.useEffect(() => {
    const stage = stageRef.current
    if (stage === null) return
    const observer = new ResizeObserver(() => {
      setSize({ w: stage.clientWidth, h: stage.clientHeight })
    })
    observer.observe(stage)
    setSize({ w: stage.clientWidth, h: stage.clientHeight })
    return () => observer.disconnect()
  }, [])

  React.useEffect(() => {
    if (image === undefined || size.w === 0 || size.h === 0) return
    const scale = Math.min(1, (size.w - 48) / image.naturalWidth, (size.h - 48) / image.naturalHeight)
    setZoom(scale)
    setPan({
      x: (size.w - image.naturalWidth * scale) / 2,
      y: (size.h - image.naturalHeight * scale) / 2,
    })
  }, [image, size.w, size.h])

  const draw = React.useCallback(() => {
    const canvas = canvasRef.current
    if (canvas === null || image === undefined) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.round(size.w * dpr))
    canvas.height = Math.max(1, Math.round(size.h * dpr))
    const ctx = canvas.getContext('2d')
    if (ctx === null) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.w, size.h)
    ctx.save()
    ctx.translate(pan.x, pan.y)
    ctx.scale(zoom, zoom)
    ctx.drawImage(image, 0, 0)
    for (const annotation of annotations) drawAnnotation(ctx, annotation)
    if (draft !== undefined) drawAnnotation(ctx, draft)
    if (cropDraft !== undefined) {
      ctx.save()
      ctx.fillStyle = 'rgba(0,0,0,0.45)'
      ctx.beginPath()
      ctx.rect(0, 0, image.naturalWidth, image.naturalHeight)
      ctx.rect(cropDraft.x, cropDraft.y, cropDraft.w, cropDraft.h)
      ctx.fill('evenodd')
      ctx.strokeStyle = '#4f8cff'
      ctx.lineWidth = 1 / zoom
      ctx.strokeRect(cropDraft.x, cropDraft.y, cropDraft.w, cropDraft.h)
      ctx.restore()
    } else if (crop.w !== image.naturalWidth || crop.h !== image.naturalHeight || crop.x !== 0 || crop.y !== 0) {
      ctx.save()
      ctx.strokeStyle = 'rgba(79,140,255,0.8)'
      ctx.setLineDash([6 / zoom, 4 / zoom])
      ctx.lineWidth = 1 / zoom
      ctx.strokeRect(crop.x, crop.y, crop.w, crop.h)
      ctx.restore()
    }
    ctx.restore()
  }, [annotations, crop, cropDraft, draft, image, pan, size, zoom])

  React.useEffect(() => { draw() }, [draw])

  const imagePoint = (event: React.PointerEvent): Point => {
    const canvas = canvasRef.current
    if (canvas === null) return [0, 0]
    const rect = canvas.getBoundingClientRect()
    return [
      (event.clientX - rect.left - pan.x) / zoom,
      (event.clientY - rect.top - pan.y) / zoom,
    ]
  }

  const pushHistory = (): void => {
    setUndoStack(stack => [...stack.slice(-49), { annotations, crop }])
    setRedoStack([])
  }

  const commit = (annotation: Annotation): void => {
    pushHistory()
    setAnnotations(list => [...list, annotation])
    setDraft(undefined)
    setDirty(true)
  }

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    if (image === undefined) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = imagePoint(event)
    if (tool === 'pan') {
      panStart.current = { x: event.clientX, y: event.clientY, px: pan.x, py: pan.y }
      return
    }
    if (tool === 'crop') {
      cropStart.current = point
      setCropDraft({ x: point[0], y: point[1], w: 0, h: 0 })
      return
    }
    dragStart.current = point
    if (tool === 'brush') {
      setDraft({ kind: 'brush', points: [point], color, width: strokeWidth })
    } else if (tool === 'arrow') {
      setDraft({ kind: 'arrow', from: point, to: point, color, width: strokeWidth })
    } else if (tool === 'rect') {
      setDraft({ kind: 'rect', x: point[0], y: point[1], w: 0, h: 0, color, width: strokeWidth })
    } else if (tool === 'ellipse') {
      setDraft({ kind: 'ellipse', x: point[0], y: point[1], w: 0, h: 0, color, width: strokeWidth })
    }
  }

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    if (image === undefined) return
    if (panStart.current !== undefined) {
      const start = panStart.current
      setPan({ x: start.px + event.clientX - start.x, y: start.py + event.clientY - start.y })
      return
    }
    const point = imagePoint(event)
    if (cropStart.current !== undefined) {
      setCropDraft(normalizeRect(cropStart.current, point))
      return
    }
    const start = dragStart.current
    if (start === undefined) return
    if (tool === 'brush') {
      setDraft(current => {
        if (current === undefined || current.kind !== 'brush') return current
        const last = current.points[current.points.length - 1]
        if (Math.hypot(point[0] - last[0], point[1] - last[1]) < 1.5 / zoom) return current
        return { ...current, points: [...current.points, point] }
      })
    } else if (tool === 'arrow') {
      setDraft({ kind: 'arrow', from: start, to: point, color, width: strokeWidth })
    } else if (tool === 'rect') {
      const rect = normalizeRect(start, point)
      setDraft({ kind: 'rect', ...rect, color, width: strokeWidth })
    } else if (tool === 'ellipse') {
      const rect = normalizeRect(start, point)
      setDraft({ kind: 'ellipse', ...rect, color, width: strokeWidth })
    }
  }

  const onPointerUp = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    event.currentTarget.releasePointerCapture(event.pointerId)
    if (panStart.current !== undefined) {
      panStart.current = undefined
      return
    }
    if (cropStart.current !== undefined) {
      cropStart.current = undefined
      return
    }
    const current = draft
    dragStart.current = undefined
    setDraft(undefined)
    if (current === undefined) return
    if (current.kind === 'brush') {
      if (current.points.length > 1) commit(current)
    } else if (current.kind === 'arrow') {
      if (Math.hypot(current.to[0] - current.from[0], current.to[1] - current.from[1]) > 2) commit(current)
    } else if (current.w > 2 || current.h > 2) {
      commit(current)
    }
  }

  const onWheel = (event: React.WheelEvent<HTMLCanvasElement>): void => {
    if (image === undefined) return
    event.preventDefault()
    const canvas = canvasRef.current
    if (canvas === null) return
    const rect = canvas.getBoundingClientRect()
    const sx = event.clientX - rect.left
    const sy = event.clientY - rect.top
    const next = Math.min(8, Math.max(0.05, zoom * (event.deltaY < 0 ? 1.1 : 0.9)))
    const ix = (sx - pan.x) / zoom
    const iy = (sy - pan.y) / zoom
    setZoom(next)
    setPan({ x: sx - ix * next, y: sy - iy * next })
  }

  const undo = (): void => {
    const previous = undoStack[undoStack.length - 1]
    if (previous === undefined) return
    setRedoStack(stack => [...stack, { annotations, crop }])
    setUndoStack(stack => stack.slice(0, -1))
    setAnnotations(previous.annotations)
    setCrop(previous.crop)
    setDirty(true)
  }

  const redo = (): void => {
    const next = redoStack[redoStack.length - 1]
    if (next === undefined) return
    setUndoStack(stack => [...stack, { annotations, crop }])
    setRedoStack(stack => stack.slice(0, -1))
    setAnnotations(next.annotations)
    setCrop(next.crop)
    setDirty(true)
  }

  const applyCrop = (): void => {
    if (cropDraft === undefined || cropDraft.w < 4 || cropDraft.h < 4) return
    pushHistory()
    setCrop(cropDraft)
    setCropDraft(undefined)
    setDirty(true)
  }

  const resetCrop = (): void => {
    if (image === undefined) return
    pushHistory()
    setCrop({ x: 0, y: 0, w: image.naturalWidth, h: image.naturalHeight })
    setCropDraft(undefined)
    setDirty(true)
  }

  const resetAll = (): void => {
    if (image === undefined) return
    pushHistory()
    setAnnotations([])
    setCrop({ x: 0, y: 0, w: image.naturalWidth, h: image.naturalHeight })
    setCropDraft(undefined)
    setDirty(true)
  }

  const save = async (mode: 'overwrite' | 'copy', force = false): Promise<void> => {
    if (image === undefined) return
    setSaving(true)
    setError(undefined)
    try {
      const out = document.createElement('canvas')
      out.width = Math.max(1, Math.round(crop.w))
      out.height = Math.max(1, Math.round(crop.h))
      const ctx = out.getContext('2d')
      if (ctx === null) throw new Error('canvas 2d unavailable')
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, out.width, out.height)
      }
      ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, out.width, out.height)
      ctx.save()
      ctx.translate(-crop.x, -crop.y)
      for (const annotation of annotations) drawAnnotation(ctx, annotation)
      ctx.restore()
      const blob = await new Promise<Blob | null>(resolve => out.toBlob(resolve, mime, 0.92))
      if (blob === null) throw new Error('failed to encode image')
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const result = await editor.rpc('apply', {
        sessionId: request.sessionId,
        boardId: request.boardId,
        baseRev: request.manifestRev,
        baseHash: force ? undefined : request.manifestHash,
        force,
        op: {
          kind: 'writeImage',
          itemId: item.id,
          src: item.src,
          mode,
          mime,
          dataBase64: toBase64(bytes),
          expectedHash: sourceHash,
          natural: { width: out.width, height: out.height },
          itemPatch: mode === 'overwrite'
            ? { w: item.w, h: Math.max(24, Math.round(item.w * out.height / out.width)) }
            : { w: item.w, h: Math.max(24, Math.round(item.w * out.height / out.width)) },
          title: item.title,
        },
      })
      if (result.status === 'conflict') {
        if (window.confirm(t('editor.conflict'))) return save(mode, true)
        setSaving(false)
        return
      }
      if (result.status === 'error') {
        if (result.error?.code === 'painter/file-changed' && window.confirm(t('editor.changed'))) {
          return save(mode, true)
        }
        throw new Error(result.error?.message ?? 'save failed')
      }
      setDirty(false)
      const outcome: EditorOutcome = mode === 'copy'
        ? { status: 'copied', itemId: result.item?.id }
        : { status: 'saved', itemId: result.item?.id ?? item.id }
      editor.close(outcome)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  const requestClose = (): void => {
    if (dirty) setConfirmClose(true)
    else editor.close({ status: 'cancelled' })
  }

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') requestClose()
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const toolButton = (key: Tool, label: string): React.ReactElement => (
    <button
      type="button"
      className={`dp-editor-tool ${tool === key ? 'dp-editor-tool-active' : ''}`}
      onClick={() => {
        setTool(key)
        if (key !== 'crop') setCropDraft(undefined)
      }}
    >
      {label}
    </button>
  )

  return (
    <div className="dp-editor-backdrop" onPointerDown={requestClose}>
      <div className="dp-editor" onPointerDown={event => event.stopPropagation()}>
        <div className="dp-editor-toolbar">
          {toolButton('brush', t('editor.brush'))}
          {toolButton('arrow', t('editor.arrow'))}
          {toolButton('rect', t('editor.rect'))}
          {toolButton('ellipse', t('editor.ellipse'))}
          {toolButton('crop', t('editor.crop'))}
          {toolButton('pan', t('editor.pan'))}
          <span className="dp-editor-sep" />
          {COLORS.map(value => (
            <button
              key={value}
              type="button"
              className={`dp-swatch ${color === value ? 'dp-swatch-active' : ''}`}
              style={{ background: value }}
              aria-label={value}
              onClick={() => setColor(value)}
            />
          ))}
          <span className="dp-editor-sep" />
          {WIDTH_FACTORS.map(entry => (
            <button
              key={entry.key}
              type="button"
              className={`dp-editor-tool ${widthKey === entry.key ? 'dp-editor-tool-active' : ''}`}
              onClick={() => setWidthKey(entry.key)}
            >
              {entry.key}
            </button>
          ))}
          <span className="dp-editor-sep" />
          <button className="dp-editor-tool" onClick={undo} disabled={undoStack.length === 0}>{t('editor.undo')}</button>
          <button className="dp-editor-tool" onClick={redo} disabled={redoStack.length === 0}>{t('editor.redo')}</button>
          <button className="dp-editor-tool" onClick={resetAll}>{t('editor.reset')}</button>
          <span className="dp-editor-sep" />
          <button className="dp-editor-tool" onClick={() => {
            if (image === undefined || size.w === 0) return
            const scale = Math.min(1, (size.w - 48) / image.naturalWidth, (size.h - 48) / image.naturalHeight)
            setZoom(scale)
            setPan({ x: (size.w - image.naturalWidth * scale) / 2, y: (size.h - image.naturalHeight * scale) / 2 })
          }}>{t('editor.fit')}</button>
          <button className="dp-editor-tool" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }) }}>{t('editor.actual')}</button>
          <span className="dp-editor-spacer" />
          <button className="dp-editor-tool" onClick={requestClose}>{t('editor.close')}</button>
        </div>

        <div className="dp-editor-stage" ref={stageRef}>
          <canvas
            ref={canvasRef}
            className="dp-editor-canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onWheel={onWheel}
          />
          {image === undefined && error === undefined && <div className="dp-editor-loading">{t('editor.loading')}</div>}
          {error !== undefined && <div className="dp-editor-error">{error}</div>}
          {cropDraft !== undefined && (
            <div className="dp-editor-cropbar">
              <button className="dp-btn" onClick={applyCrop}>{t('editor.cropApply')}</button>
              <button className="dp-btn" onClick={() => setCropDraft(undefined)}>{t('editor.cropCancel')}</button>
              <button className="dp-btn" onClick={resetCrop}>{t('editor.cropReset')}</button>
            </div>
          )}
        </div>

        <div className="dp-editor-footer">
          <span className={dirty ? 'dp-warn' : 'dp-muted'}>{dirty ? t('editor.dirty') : t('editor.ready')}</span>
          <span className="dp-editor-spacer" />
          <button className="dp-btn" onClick={() => void save('overwrite')} disabled={saving || image === undefined}>{t('editor.save')}</button>
          <button className="dp-btn" onClick={() => void save('copy')} disabled={saving || image === undefined}>{t('editor.saveCopy')}</button>
          <button className="dp-btn" onClick={requestClose} disabled={saving}>{t('editor.cancel')}</button>
        </div>

        {confirmClose && (
          <div className="dp-editor-confirm">
            <div className="dp-editor-confirm-box">
              <div className="dp-editor-confirm-title">{t('editor.unsavedTitle')}</div>
              <div className="dp-muted">{t('editor.unsavedBody')}</div>
              <div className="dp-editor-confirm-actions">
                <button className="dp-btn" onClick={() => void save('overwrite')}>{t('editor.save')}</button>
                <button className="dp-btn" onClick={() => void save('copy')}>{t('editor.saveCopy')}</button>
                <button className="dp-btn" onClick={() => editor.close({ status: 'cancelled' })}>{t('editor.discard')}</button>
                <button className="dp-btn" onClick={() => setConfirmClose(false)}>{t('editor.stay')}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

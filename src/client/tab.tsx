import React from 'react'
import type { BoardItem } from '../shared/types.ts'
import { imageMime } from '../shared/paths.ts'
import { buildPainterSelectionPrompt, type ChatBridge } from './chat-bridge.ts'
import type { BoardController } from './controller.ts'
import type { EditorApi } from './editor-api.ts'

const MIN_ZOOM = 0.2
const MAX_ZOOM = 5

interface BoardDialogState {
  mode: 'create' | 'rename' | 'delete' | 'manage'
  boardId?: string
}

interface ItemMenuState {
  x: number
  y: number
  itemId: string
}

interface BlankMenuState {
  x: number
  y: number
  worldX: number
  worldY: number
}

interface ViewState {
  x: number
  y: number
  zoom: number
}

interface ScreenRect {
  x: number
  y: number
  w: number
  h: number
}

interface Guides {
  x?: number
  y?: number
}

function normalizeRect(a: { x: number; y: number }, b: { x: number; y: number }): ScreenRect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
}

function intersects(a: { x: number; y: number; w: number; h: number }, b: BoardItem): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

function snapAxis(anchors: number[], targets: number[], threshold: number): { delta: number; line?: number } {
  let best = { delta: 0, line: undefined as number | undefined }
  let bestDistance = threshold + 1
  for (const anchor of anchors) {
    for (const target of targets) {
      const delta = target - anchor
      const distance = Math.abs(delta)
      if (distance <= threshold && distance < bestDistance) {
        best = { delta, line: target }
        bestDistance = distance
      }
    }
  }
  return best
}

export function PainterTab(props: any): React.ReactElement {
  const { sessionId, createController, editor, chatBridge, t, useTabInfo } = props
  const editorApi: EditorApi = editor
  const bridge: ChatBridge | undefined = chatBridge
  const tabInfo = typeof useTabInfo === 'function' ? useTabInfo() : undefined
  const controller: BoardController = React.useMemo(() => createController(sessionId), [createController, sessionId])
  const snapshot = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)

  const [menuOpen, setMenuOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set())
  const [multiMode, setMultiMode] = React.useState(false)
  const [itemMenu, setItemMenu] = React.useState<ItemMenuState | undefined>(undefined)
  const [blankMenu, setBlankMenu] = React.useState<BlankMenuState | undefined>(undefined)
  const [organizeOpen, setOrganizeOpen] = React.useState(false)
  const [boardDialog, setBoardDialog] = React.useState<BoardDialogState | undefined>(undefined)
  const [dialogName, setDialogName] = React.useState('')
  const [noteDialog, setNoteDialog] = React.useState<{ itemId: string; text: string } | undefined>(undefined)
  const [importPoint, setImportPoint] = React.useState<{ x: number; y: number } | undefined>(undefined)
  const [view, setView] = React.useState<ViewState>({ x: 0, y: 0, zoom: 1 })
  const [marquee, setMarquee] = React.useState<ScreenRect | undefined>(undefined)
  const [guides, setGuides] = React.useState<Guides | undefined>(undefined)
  const [notice, setNotice] = React.useState<string | undefined>(undefined)

  const viewport = React.useRef<HTMLDivElement | null>(null)
  const fileInput = React.useRef<HTMLInputElement | null>(null)
  const drag = React.useRef<{ id: string; startX: number; startY: number; x: number; y: number; w: number; h: number } | null>(null)
  const resize = React.useRef<{ id: string; startX: number; startY: number; w: number; h: number; ratio: number } | null>(null)
  const rotate = React.useRef<{ id: string; cx: number; cy: number; startAngle: number; startRotation: number } | null>(null)
  const pan = React.useRef<{ startX: number; startY: number; viewX: number; viewY: number } | null>(null)
  const marqueeStart = React.useRef<{ x: number; y: number } | null>(null)
  const viewRef = React.useRef(view)
  viewRef.current = view
  const noticeTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  React.useEffect(() => {
    void controller.init()
    return () => controller.dispose()
  }, [controller])

  React.useEffect(() => {
    const element = viewport.current
    if (element === null) return undefined
    const handler = (event: WheelEvent): void => {
      event.preventDefault()
      const current = viewRef.current
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current.zoom * Math.exp(-event.deltaY * 0.0015)))
      const rect = element.getBoundingClientRect()
      const sx = event.clientX - rect.left
      const sy = event.clientY - rect.top
      const wx = (sx - current.x) / current.zoom
      const wy = (sy - current.y) / current.zoom
      const next = { x: sx - wx * nextZoom, y: sy - wy * nextZoom, zoom: nextZoom }
      viewRef.current = next
      setView(next)
    }
    element.addEventListener('wheel', handler, { passive: false })
    return () => element.removeEventListener('wheel', handler)
  }, [snapshot.phase, snapshot.boardId])

  const visible = tabInfo?.tab?.visible ?? true
  React.useEffect(() => {
    controller.setVisible(visible)
  }, [controller, visible])

  const boards = snapshot.boards
  const activeBoard = boards.find(board => board.id === snapshot.boardId)
  const missing = new Set(snapshot.manifest?.items
    .filter(item => !snapshot.files.some(file => file.src === item.src))
    .map(item => item.id) ?? [])
  const visibleItems = (snapshot.manifest?.items ?? [])
    .filter(item => item.hidden !== true)
    .slice()
    .sort((a, b) => a.z - b.z)
  const selectedItems = visibleItems.filter(item => selected.has(item.id))
  const selectedItem = selectedItems.length === 1 ? selectedItems[0] : undefined
  const itemMenuTarget = itemMenu === undefined
    ? undefined
    : snapshot.manifest?.items.find(item => item.id === itemMenu.itemId)

  React.useEffect(() => {
    setSelected(new Set())
    setItemMenu(undefined)
    setBlankMenu(undefined)
    setOrganizeOpen(false)
    setView({ x: 0, y: 0, zoom: 1 })
  }, [snapshot.boardId])

  React.useEffect(() => () => {
    if (noticeTimer.current !== undefined) clearTimeout(noticeTimer.current)
  }, [])

  const notify = (message: string): void => {
    setNotice(message)
    if (noticeTimer.current !== undefined) clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => setNotice(undefined), 2600)
  }

  const screenToWorld = (clientX: number, clientY: number): { x: number; y: number } => {
    const element = viewport.current
    const current = viewRef.current
    if (element === null) return { x: 0, y: 0 }
    const rect = element.getBoundingClientRect()
    return {
      x: (clientX - rect.left - current.x) / current.zoom,
      y: (clientY - rect.top - current.y) / current.zoom,
    }
  }

  const toggleSelection = (itemId: string): void => {
    setSelected(previous => {
      const next = new Set(previous)
      if (next.has(itemId)) next.delete(itemId)
      else next.add(itemId)
      return next
    })
  }

  const openEditor = async (item: BoardItem): Promise<void> => {
    if (missing.has(item.id)) return
    if (snapshot.boardId === undefined || snapshot.manifest === undefined) return
    if (imageMime(item.src) === 'image/gif') {
      window.alert(t('editor.gifUnsupported'))
      return
    }
    const base = controller.baseIdentity
    const outcome = await editorApi.open({
      sessionId,
      boardId: snapshot.boardId,
      item,
      manifestRev: base.rev,
      manifestHash: base.hash,
    })
    if (outcome.status === 'saved' || outcome.status === 'copied') await controller.refresh()
  }

  const importFiles = (files: File[], point?: { x: number; y: number }): void => {
    if (files.length === 0) return
    void controller.importFiles(files, point?.x, point?.y).then(() => {
      notify(t('state.imported', { count: files.length }))
    })
  }

  const handleDrop = (event: React.DragEvent): void => {
    event.preventDefault()
    const files = Array.from(event.dataTransfer.files).filter(file => file.type.startsWith('image/'))
    const point = screenToWorld(event.clientX, event.clientY)
    importFiles(files, point)
  }

  const onItemPointerDown = (event: React.PointerEvent, item: BoardItem): void => {
    if (event.button !== 0) return
    const additive = event.shiftKey || multiMode
    if (additive) {
      event.stopPropagation()
      event.preventDefault()
      toggleSelection(item.id)
      setItemMenu(undefined)
      return
    }
    setSelected(new Set([item.id]))
    if (missing.has(item.id) || item.locked) {
      event.stopPropagation()
      return
    }
    event.stopPropagation()
    drag.current = {
      id: item.id,
      startX: event.clientX,
      startY: event.clientY,
      x: item.x,
      y: item.y,
      w: item.w,
      h: item.h,
    }
    setGuides(undefined)
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  const onItemPointerMove = (event: React.PointerEvent): void => {
    const current = drag.current
    if (current === null) return
    const zoom = viewRef.current.zoom
    let x = Math.round(current.x + (event.clientX - current.startX) / zoom)
    let y = Math.round(current.y + (event.clientY - current.startY) / zoom)
    let nextGuides: Guides | undefined
    if (event.ctrlKey || event.metaKey) {
      const others = visibleItems.filter(item => item.id !== current.id)
      const xTargets = others.flatMap(item => [item.x, item.x + item.w / 2, item.x + item.w])
      const yTargets = others.flatMap(item => [item.y, item.y + item.h / 2, item.y + item.h])
      const threshold = 8 / zoom
      const xSnap = snapAxis([x, x + current.w / 2, x + current.w], xTargets, threshold)
      const ySnap = snapAxis([y, y + current.h / 2, y + current.h], yTargets, threshold)
      x += xSnap.delta
      y += ySnap.delta
      if (xSnap.line !== undefined || ySnap.line !== undefined) {
        nextGuides = { x: xSnap.line, y: ySnap.line }
      }
    }
    setGuides(nextGuides)
    controller.updateItem(current.id, { x, y })
  }

  const onItemPointerUp = (event: React.PointerEvent): void => {
    const current = drag.current
    drag.current = null
    setGuides(undefined)
    if (current !== null) controller.scheduleSave()
    ;(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId)
  }

  const startResize = (event: React.PointerEvent, item: BoardItem): void => {
    event.stopPropagation()
    event.preventDefault()
    setSelected(new Set([item.id]))
    resize.current = {
      id: item.id,
      startX: event.clientX,
      startY: event.clientY,
      w: item.w,
      h: item.h,
      ratio: item.w / Math.max(1, item.h),
    }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  const moveResize = (event: React.PointerEvent): void => {
    const current = resize.current
    if (current === null) return
    const zoom = viewRef.current.zoom
    const dx = (event.clientX - current.startX) / zoom
    const dy = (event.clientY - current.startY) / zoom
    let w = Math.max(24, Math.round(current.w + dx))
    let h = Math.max(24, Math.round(current.h + dy))
    if (event.ctrlKey || event.metaKey) {
      if (Math.abs(dx) >= Math.abs(dy)) h = Math.max(24, Math.round(w / current.ratio))
      else w = Math.max(24, Math.round(h * current.ratio))
    }
    controller.updateItem(current.id, { w, h })
  }

  const endResize = (event: React.PointerEvent): void => {
    if (resize.current !== null) controller.scheduleSave()
    resize.current = null
    ;(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId)
  }

  const startRotate = (event: React.PointerEvent, item: BoardItem): void => {
    event.stopPropagation()
    event.preventDefault()
    setSelected(new Set([item.id]))
    const element = (event.currentTarget as HTMLElement).closest('.dp-item') as HTMLElement | null
    if (element === null) return
    const rect = element.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    rotate.current = {
      id: item.id,
      cx,
      cy,
      startAngle: Math.atan2(event.clientY - cy, event.clientX - cx),
      startRotation: item.rotation ?? 0,
    }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  const moveRotate = (event: React.PointerEvent): void => {
    const current = rotate.current
    if (current === null) return
    const angle = Math.atan2(event.clientY - current.cy, event.clientX - current.cx)
    const degrees = current.startRotation + (angle - current.startAngle) * 180 / Math.PI
    const normalized = ((degrees % 360) + 360) % 360
    controller.updateItem(current.id, { rotation: Math.round(normalized * 10) / 10 })
  }

  const endRotate = (event: React.PointerEvent): void => {
    if (rotate.current !== null) controller.scheduleSave()
    rotate.current = null
    ;(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId)
  }

  const onViewportPointerDown = (event: React.PointerEvent): void => {
    if (event.button === 1) {
      event.preventDefault()
      pan.current = {
        startX: event.clientX,
        startY: event.clientY,
        viewX: viewRef.current.x,
        viewY: viewRef.current.y,
      }
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      return
    }
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest('.dp-item') !== null) return
    if (event.shiftKey) {
      event.preventDefault()
      const point = screenToWorld(event.clientX, event.clientY)
      marqueeStart.current = point
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
      setMarquee({ x: event.clientX - rect.left, y: event.clientY - rect.top, w: 0, h: 0 })
      setSelected(new Set())
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      return
    }
    setSelected(new Set())
    setItemMenu(undefined)
    setBlankMenu(undefined)
    setOrganizeOpen(false)
  }

  const onViewportPointerMove = (event: React.PointerEvent): void => {
    if (pan.current !== null) {
      const current = pan.current
      setView(previous => ({
        ...previous,
        x: current.viewX + event.clientX - current.startX,
        y: current.viewY + event.clientY - current.startY,
      }))
      return
    }
    if (marqueeStart.current !== null) {
      const start = marqueeStart.current
      const end = screenToWorld(event.clientX, event.clientY)
      const screen = normalizeRect(
        { x: start.x * viewRef.current.zoom + viewRef.current.x, y: start.y * viewRef.current.zoom + viewRef.current.y },
        { x: end.x * viewRef.current.zoom + viewRef.current.x, y: end.y * viewRef.current.zoom + viewRef.current.y },
      )
      setMarquee({ x: screen.x, y: screen.y, w: screen.w, h: screen.h })
      const world = normalizeRect(start, end)
      setSelected(new Set(visibleItems.filter(item => intersects(world, item)).map(item => item.id)))
    }
  }

  const onViewportPointerUp = (event: React.PointerEvent): void => {
    const hadCapture = pan.current !== null || marqueeStart.current !== null
    pan.current = null
    marqueeStart.current = null
    setMarquee(undefined)
    if (hadCapture) {
      try {
        ;(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId)
      } catch {
        // Pointer capture may already be gone.
      }
    }
  }

  const fitView = (): void => {
    const element = viewport.current
    if (element === null || visibleItems.length === 0) {
      setView({ x: 0, y: 0, zoom: 1 })
      return
    }
    const minX = Math.min(...visibleItems.map(item => item.x))
    const minY = Math.min(...visibleItems.map(item => item.y))
    const maxX = Math.max(...visibleItems.map(item => item.x + item.w))
    const maxY = Math.max(...visibleItems.map(item => item.y + item.h))
    const width = Math.max(1, maxX - minX)
    const height = Math.max(1, maxY - minY)
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min((element.clientWidth - 80) / width, (element.clientHeight - 80) / height, 1)))
    setView({
      x: (element.clientWidth - width * zoom) / 2 - minX * zoom,
      y: (element.clientHeight - height * zoom) / 2 - minY * zoom,
      zoom,
    })
  }

  const arrange = (kind: 'grid' | 'aspect' | 'size'): void => {
    const ids = [...selected]
    const count = kind === 'grid'
      ? controller.alignToGrid(ids)
      : kind === 'aspect'
        ? controller.restoreAspect(ids)
        : controller.restoreOriginalSize(ids)
    if (count > 0) {
      notify(kind === 'grid'
        ? t('state.aligned', { count })
        : kind === 'aspect'
          ? t('state.aspectRestored', { count })
          : t('state.sizeRestored', { count }))
    } else {
      notify(t('state.nothingToArrange'))
    }
    setOrganizeOpen(false)
    setItemMenu(undefined)
  }

  const sendSelectionToChat = (): void => {
    if (selectedItems.length === 0) return
    const boardTitle = activeBoard?.title ?? t('board.default')
    const prompt = buildPainterSelectionPrompt(boardTitle, snapshot.boardId ?? '', selectedItems)
    if (bridge !== undefined && bridge.append(sessionId, prompt)) {
      notify(t('state.chatAdded', { count: selectedItems.length }))
      return
    }
    void navigator.clipboard?.writeText(prompt).catch(() => undefined)
    notify(t('state.chatCopied'))
  }

  const saveNote = (): void => {
    if (noteDialog === undefined) return
    const text = noteDialog.text.trim()
    controller.updateItem(noteDialog.itemId, { note: text === '' ? undefined : text }, true)
    setNoteDialog(undefined)
    notify(t('state.noteSaved'))
  }

  const onItemContextMenu = (event: React.MouseEvent, item: BoardItem): void => {
    event.preventDefault()
    event.stopPropagation()
    if (!selected.has(item.id)) setSelected(new Set([item.id]))
    setItemMenu({ x: event.clientX, y: event.clientY, itemId: item.id })
    setBlankMenu(undefined)
  }

  const onBlankContextMenu = (event: React.MouseEvent): void => {
    event.preventDefault()
    const point = screenToWorld(event.clientX, event.clientY)
    setSelected(new Set())
    setItemMenu(undefined)
    setBlankMenu({
      x: event.clientX,
      y: event.clientY,
      worldX: point.x,
      worldY: point.y,
    })
  }

  const openCreateBoard = (): void => {
    setMenuOpen(false)
    setDialogName(t('board.default'))
    setBoardDialog({ mode: 'create' })
  }

  const openRenameBoard = (board = activeBoard): void => {
    if (board === undefined) return
    setMenuOpen(false)
    setDialogName(board.title)
    setBoardDialog({ mode: 'rename', boardId: board.id })
  }

  const openDeleteBoard = (board = activeBoard): void => {
    if (board === undefined) return
    if (boards.length <= 1) {
      window.alert(t('board.deleteNo'))
      return
    }
    setMenuOpen(false)
    setBoardDialog({ mode: 'delete', boardId: board.id })
  }

  const openManageBoards = (): void => {
    setMenuOpen(false)
    setBoardDialog({ mode: 'manage' })
  }

  const closeBoardDialog = (): void => {
    setBoardDialog(undefined)
    setDialogName('')
  }

  const submitBoardDialog = (): void => {
    if (boardDialog === undefined) return
    const name = dialogName.trim()
    if (boardDialog.mode === 'create') {
      if (name === '') return
      void controller.createBoard(name)
    } else if (boardDialog.mode === 'rename' && boardDialog.boardId !== undefined) {
      if (name === '') return
      void controller.renameBoardById(boardDialog.boardId, name)
    }
    closeBoardDialog()
  }

  const confirmDeleteBoard = (): void => {
    if (boardDialog?.boardId !== undefined) void controller.deleteBoard(boardDialog.boardId)
    closeBoardDialog()
  }

  const renameItem = (item: BoardItem): void => {
    const current = item.src.split('/').pop() ?? item.src
    const next = window.prompt(t('menu.rename'), current)
    if (next !== null && next.trim() !== '' && next.trim() !== current) {
      void controller.renameItemFile(item.id, next.trim())
    }
    setItemMenu(undefined)
  }

  const deleteItem = (item: BoardItem): void => {
    if (window.confirm(t('menu.deleteConfirm'))) void controller.trashItem(item.id)
    setItemMenu(undefined)
  }

  if (snapshot.phase === 'loading' && snapshot.manifest === undefined) {
    return <div className="dp-page"><div className="dp-center">{t('state.loading')}</div></div>
  }
  if (snapshot.phase === 'error') {
    return (
      <div className="dp-page">
        <div className="dp-center">
          <div className="dp-error">{t('state.error')}</div>
          <div className="dp-error-detail">{snapshot.error}</div>
          <button className="dp-btn" onClick={() => void controller.init()}>{t('state.retry')}</button>
        </div>
      </div>
    )
  }

  const zoomPercent = Math.round(view.zoom * 100)

  return (
    <div className="dp-page">
      <div className="dp-top">
        <div className="dp-board-switch">
          <button className="dp-board-btn" onClick={() => setMenuOpen(value => !value)}>
            <span>{activeBoard?.title ?? t('board.empty')}</span>
            <span className="dp-chevron">▾</span>
          </button>
          {menuOpen && (
            <div className="dp-menu" role="menu">
              {boards.map(board => (
                <button
                  key={board.id}
                  className={`dp-menu-row ${board.id === snapshot.boardId ? 'dp-menu-row-active' : ''}`}
                  onClick={() => {
                    setMenuOpen(false)
                    void controller.loadBoard(board.id)
                  }}
                >
                  <span>{board.title}</span>
                  {board.id === snapshot.boardId && <span>✓</span>}
                </button>
              ))}
              <div className="dp-menu-sep" />
              <button className="dp-menu-row" onClick={openCreateBoard}>＋ {t('board.new')}</button>
              <button className="dp-menu-row" onClick={() => openRenameBoard(activeBoard)}>{t('board.rename')}</button>
              <button className="dp-menu-row" onClick={() => openDeleteBoard(activeBoard)}>{t('board.delete')}</button>
              <button className="dp-menu-row" onClick={openManageBoards}>{t('board.manage')}</button>
            </div>
          )}
        </div>
        <div className="dp-actions">
          <button
            className={`dp-btn ${multiMode ? 'dp-btn-active' : ''}`}
            aria-pressed={multiMode}
            onClick={() => setMultiMode(value => !value)}
          >{t('action.multi')}</button>
          <div className="dp-board-switch">
            <button className="dp-btn" onClick={() => setOrganizeOpen(value => !value)}>{t('action.arrange')} ▾</button>
            {organizeOpen && (
              <div className="dp-menu dp-menu-right" role="menu">
                <button className="dp-menu-row" onClick={() => arrange('grid')}>{t('action.alignGrid')}</button>
                <button className="dp-menu-row" onClick={() => arrange('aspect')}>{t('action.restoreAspect')}</button>
                <button className="dp-menu-row" onClick={() => arrange('size')}>{t('action.restoreSize')}</button>
                <div className="dp-menu-sep" />
                <button className="dp-menu-row" onClick={fitView}>{t('action.fitContent')}</button>
                <button className="dp-menu-row" onClick={() => { setView({ x: 0, y: 0, zoom: 1 }); setOrganizeOpen(false) }}>{t('action.resetView')}</button>
              </div>
            )}
          </div>
          {selectedItem !== undefined && (
            <button className="dp-btn" onClick={() => void openEditor(selectedItem)}>{t('action.edit')}</button>
          )}
          {selectedItems.length > 0 && (
            <button className="dp-btn" onClick={sendSelectionToChat}>{t('action.toChat')}</button>
          )}
          <button className="dp-btn" onClick={() => { setImportPoint(undefined); fileInput.current?.click() }}>{t('action.import')}</button>
          <button className="dp-btn" onClick={() => void controller.refresh()}>{t('action.refresh')}</button>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            hidden
            onChange={event => {
              const files = Array.from(event.target.files ?? [])
              const point = importPoint
              setImportPoint(undefined)
              event.target.value = ''
              if (files.length > 0) importFiles(files, point)
            }}
          />
        </div>
      </div>

      {snapshot.conflict !== undefined && (
        <div className="dp-conflict">
          <span>{t('state.conflict')}</span>
          <button className="dp-btn" onClick={() => { void controller.loadBoard(snapshot.boardId!) }}>{t('state.reload')}</button>
          <button className="dp-btn" onClick={() => { void controller.save(true) }}>{t('state.overwrite')}</button>
        </div>
      )}

      <div
        ref={viewport}
        className="dp-viewport"
        onDragOver={event => event.preventDefault()}
        onDrop={handleDrop}
        onPointerDown={onViewportPointerDown}
        onPointerMove={onViewportPointerMove}
        onPointerUp={onViewportPointerUp}
        onContextMenu={onBlankContextMenu}
      >
        <div
          className="dp-world"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
        >
          {visibleItems.map(item => {
            const url = controller.imageUrl(item)
            const isMissing = missing.has(item.id)
            const isSelected = selected.has(item.id)
            const showHandles = isSelected && selected.size === 1 && !isMissing && !item.locked
            return (
              <div
                key={item.id}
                className={`dp-item ${isSelected ? 'dp-item-selected' : ''} ${isMissing ? 'dp-item-missing' : ''} ${item.locked ? 'dp-item-locked' : ''}`}
                style={{
                  left: item.x,
                  top: item.y,
                  width: item.w,
                  height: item.h,
                  transform: item.rotation === 0 ? undefined : `rotate(${item.rotation}deg)`,
                  zIndex: isSelected ? 1000 : Math.max(1, item.z + 1),
                }}
                onPointerDown={event => onItemPointerDown(event, item)}
                onPointerMove={onItemPointerMove}
                onPointerUp={onItemPointerUp}
                onDoubleClick={() => void openEditor(item)}
                onContextMenu={event => onItemContextMenu(event, item)}
              >
                {isMissing || url === undefined
                  ? (
                    <div className="dp-missing-card">
                      <div className="dp-missing-title">{t('state.missing')}</div>
                      <div className="dp-missing-path">{item.src}</div>
                      <div className="dp-missing-hint">{t('state.missingHint')}</div>
                    </div>
                  )
                  : (
                    <img
                      className="dp-img"
                      src={url}
                      alt={item.title ?? item.src}
                      draggable={false}
                      onLoad={event => controller.measureItem(item, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
                    />
                  )}
                {item.note !== undefined && <div className="dp-note">{item.note}</div>}
                {item.locked && <div className="dp-lock-badge" aria-hidden="true">🔒</div>}
                {showHandles && (
                  <>
                    <div
                      className="dp-rotate-handle"
                      role="button"
                      aria-label="rotate"
                      onPointerDown={event => startRotate(event, item)}
                      onPointerMove={moveRotate}
                      onPointerUp={endRotate}
                    />
                    <div
                      className="dp-resize-handle"
                      role="button"
                      aria-label="resize"
                      onPointerDown={event => startResize(event, item)}
                      onPointerMove={moveResize}
                      onPointerUp={endResize}
                    />
                  </>
                )}
              </div>
            )
          })}
          {guides?.x !== undefined && <div className="dp-guide-v" style={{ left: guides.x }} />}
          {guides?.y !== undefined && <div className="dp-guide-h" style={{ top: guides.y }} />}
        </div>

        {marquee !== undefined && (
          <div
            className="dp-marquee"
            style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
          />
        )}

        {snapshot.manifest === undefined || snapshot.manifest.items.length === 0 ? (
          <div className="dp-center dp-empty-board">
            <div>{t('state.empty')}</div>
            <div className="dp-muted">{activeBoard?.id ?? ''}</div>
          </div>
        ) : null}
      </div>

      {itemMenu !== undefined && itemMenuTarget !== undefined && (
        <div
          className="dp-item-menu"
          style={{ left: itemMenu.x, top: itemMenu.y }}
          onPointerDown={event => event.stopPropagation()}
        >
          <button
            className="dp-menu-row"
            disabled={missing.has(itemMenuTarget.id)}
            onClick={() => { setItemMenu(undefined); void openEditor(itemMenuTarget) }}
          >{t('menu.edit')}</button>
          <button
            className="dp-menu-row"
            onClick={() => { setItemMenu(undefined); setNoteDialog({ itemId: itemMenuTarget.id, text: itemMenuTarget.note ?? '' }) }}
          >{itemMenuTarget.note === undefined ? t('note.add') : t('note.edit')}</button>
          <button
            className="dp-menu-row"
            disabled={missing.has(itemMenuTarget.id)}
            onClick={() => { setItemMenu(undefined); void controller.copyItem(itemMenuTarget.id) }}
          >{t('menu.copy')}</button>
          <button
            className="dp-menu-row"
            disabled={missing.has(itemMenuTarget.id)}
            onClick={() => renameItem(itemMenuTarget)}
          >{t('menu.rename')}</button>
          <div className="dp-menu-sep" />
          <button className="dp-menu-row" onClick={() => arrange('grid')}>{t('action.alignGrid')}</button>
          <button className="dp-menu-row" onClick={() => arrange('aspect')}>{t('action.restoreAspect')}</button>
          <button className="dp-menu-row" onClick={() => arrange('size')}>{t('action.restoreSize')}</button>
          <div className="dp-menu-sep" />
          <button
            className="dp-menu-row"
            onClick={() => {
              controller.updateItem(itemMenuTarget.id, { locked: !itemMenuTarget.locked }, true)
              setItemMenu(undefined)
            }}
          >{itemMenuTarget.locked ? t('menu.unlock') : t('menu.lock')}</button>
          <button
            className="dp-menu-row"
            onClick={() => { controller.bringToFront(itemMenuTarget.id); setItemMenu(undefined) }}
          >{t('menu.front')}</button>
          <button
            className="dp-menu-row"
            onClick={() => { controller.sendToBack(itemMenuTarget.id); setItemMenu(undefined) }}
          >{t('menu.back')}</button>
          <div className="dp-menu-sep" />
          <button className="dp-menu-row" onClick={() => deleteItem(itemMenuTarget)}>{t('menu.delete')}</button>
        </div>
      )}

      {blankMenu !== undefined && (
        <div
          className="dp-item-menu"
          style={{ left: blankMenu.x, top: blankMenu.y }}
          onPointerDown={event => event.stopPropagation()}
        >
          <button
            className="dp-menu-row"
            onClick={() => {
              setImportPoint({ x: blankMenu.worldX, y: blankMenu.worldY })
              fileInput.current?.click()
              setBlankMenu(undefined)
            }}
          >{t('menu.importHere')}</button>
          <button className="dp-menu-row" onClick={() => setBlankMenu(undefined)}>{t('dialog.cancel')}</button>
        </div>
      )}

      <div className="dp-status">
        <span>{t('state.items', { count: snapshot.manifest?.items.length ?? 0 })}</span>
        {missing.size > 0 && <span className="dp-warn">{t('state.missingCount', { count: missing.size })}</span>}
        <span>{t('state.selectedCount', { count: selectedItems.length })}</span>
        <span className="dp-spacer" />
        {notice !== undefined && <span className="dp-notice">{notice}</span>}
        <span>{snapshot.saving || snapshot.dirty ? t('state.saving') : t('state.saved')}</span>
        <span>{t('state.zoom', { percent: zoomPercent })}</span>
      </div>

      {boardDialog !== undefined && (
        <div className="dp-dialog-backdrop" onPointerDown={closeBoardDialog}>
          <div className="dp-dialog" role="dialog" aria-modal="true" onPointerDown={event => event.stopPropagation()}>
            {boardDialog.mode === 'manage'
              ? (
                <>
                  <div className="dp-dialog-title">{t('dialog.manageTitle')}</div>
                  <div className="dp-board-list">
                    {boards.map(board => (
                      <div className="dp-board-row" key={board.id}>
                        <span className="dp-board-row-title">
                          {board.title}
                          {board.id === snapshot.boardId ? ` · ${t('dialog.current')}` : ''}
                        </span>
                        <button className="dp-btn" onClick={() => { void controller.loadBoard(board.id); closeBoardDialog() }}>{t('dialog.switch')}</button>
                        <button className="dp-btn" onClick={() => { setDialogName(board.title); setBoardDialog({ mode: 'rename', boardId: board.id }) }}>{t('board.rename')}</button>
                        <button className="dp-btn" onClick={() => {
                          if (boards.length <= 1) { window.alert(t('board.deleteNo')); return }
                          setBoardDialog({ mode: 'delete', boardId: board.id })
                        }}>{t('board.delete')}</button>
                      </div>
                    ))}
                  </div>
                  <div className="dp-dialog-actions">
                    <button className="dp-btn" onClick={openCreateBoard}>＋ {t('board.new')}</button>
                    <button className="dp-btn" onClick={closeBoardDialog}>{t('dialog.close')}</button>
                  </div>
                </>
              )
              : boardDialog.mode === 'delete'
                ? (
                  <>
                    <div className="dp-dialog-title">{t('dialog.deleteTitle')}</div>
                    <div className="dp-muted">
                      {t('dialog.deleteBody', { title: boards.find(board => board.id === boardDialog.boardId)?.title ?? '' })}
                    </div>
                    <div className="dp-dialog-actions">
                      <button className="dp-btn" onClick={confirmDeleteBoard}>{t('dialog.delete')}</button>
                      <button className="dp-btn" onClick={closeBoardDialog}>{t('dialog.cancel')}</button>
                    </div>
                  </>
                )
                : (
                  <form className="dp-dialog-form" onSubmit={event => { event.preventDefault(); submitBoardDialog() }}>
                    <div className="dp-dialog-title">{boardDialog.mode === 'create' ? t('dialog.createTitle') : t('dialog.renameTitle')}</div>
                    <label className="dp-dialog-label">
                      {t('dialog.name')}
                      <input
                        className="dp-dialog-input"
                        value={dialogName}
                        maxLength={80}
                        autoFocus
                        onChange={event => setDialogName(event.target.value)}
                      />
                    </label>
                    <div className="dp-dialog-actions">
                      <button type="submit" className="dp-btn" disabled={dialogName.trim() === ''}>
                        {boardDialog.mode === 'create' ? t('dialog.create') : t('dialog.save')}
                      </button>
                      <button type="button" className="dp-btn" onClick={closeBoardDialog}>{t('dialog.cancel')}</button>
                    </div>
                  </form>
                )}
          </div>
        </div>
      )}

      {noteDialog !== undefined && (
        <div className="dp-dialog-backdrop" onPointerDown={() => setNoteDialog(undefined)}>
          <div className="dp-dialog" role="dialog" aria-modal="true" onPointerDown={event => event.stopPropagation()}>
            <div className="dp-dialog-title">{t('note.title')}</div>
            <textarea
              className="dp-dialog-textarea"
              value={noteDialog.text}
              maxLength={500}
              rows={5}
              autoFocus
              onChange={event => setNoteDialog({ ...noteDialog, text: event.target.value })}
            />
            <div className="dp-dialog-actions">
              <button className="dp-btn" onClick={saveNote}>{t('dialog.save')}</button>
              <button
                className="dp-btn"
                onClick={() => {
                  controller.updateItem(noteDialog.itemId, { note: undefined }, true)
                  setNoteDialog(undefined)
                  notify(t('state.noteSaved'))
                }}
              >{t('note.clear')}</button>
              <button className="dp-btn" onClick={() => setNoteDialog(undefined)}>{t('dialog.cancel')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

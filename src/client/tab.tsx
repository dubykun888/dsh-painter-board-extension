import React from 'react'
import type { BoardItem, BoardManifest } from '../shared/types.ts'
import { imageMime } from '../shared/paths.ts'
import type { BoardController, PainterSnapshot } from './controller.ts'
import type { EditorApi } from './editor-api.ts'

export function PainterTab(props: any): React.ReactElement {
  const { sessionId, createController, editor, t, useTabInfo } = props
  const editorApi: EditorApi = editor
  const tabInfo = typeof useTabInfo === 'function' ? useTabInfo() : undefined
  const controller: BoardController = React.useMemo(() => createController(sessionId), [createController, sessionId])
  const snapshot = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<string | undefined>(undefined)
  const [itemMenu, setItemMenu] = React.useState<{ x: number; y: number } | undefined>(undefined)
  const [boardDialog, setBoardDialog] = React.useState<{ mode: 'create' | 'rename' | 'delete' | 'manage'; boardId?: string } | undefined>(undefined)
  const [dialogName, setDialogName] = React.useState('')
  const fileInput = React.useRef<HTMLInputElement | null>(null)
  const drag = React.useRef<{ id: string; startX: number; startY: number; x: number; y: number } | null>(null)
  const resize = React.useRef<{ id: string; startX: number; startY: number; w: number; h: number } | null>(null)
  const rotate = React.useRef<{ id: string; cx: number; cy: number; startAngle: number; startRotation: number } | null>(null)
  const viewport = React.useRef<HTMLDivElement | null>(null)

  React.useEffect(() => {
    void controller.init()
    return () => controller.dispose()
  }, [controller])

  const visible = tabInfo?.tab?.visible ?? true
  React.useEffect(() => {
    controller.setVisible(visible)
  }, [controller, visible])

  const boards = snapshot.boards
  const activeBoard = boards.find(board => board.id === snapshot.boardId)
  const missing = new Set(snapshot.manifest?.items
    .filter(item => !snapshot.files.some(file => file.src === item.src))
    .map(item => item.id) ?? [])
  const selectedItem = snapshot.manifest?.items.find(item => item.id === selected)
  const visibleItems = (snapshot.manifest?.items ?? [])
    .filter(item => item.hidden !== true)
    .slice()
    .sort((a, b) => a.z - b.z)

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

  const handleDrop = (event: React.DragEvent): void => {
    event.preventDefault()
    const files = Array.from(event.dataTransfer.files).filter(file => file.type.startsWith('image/'))
    if (files.length > 0) void controller.importFiles(files)
  }

  const handlePointerDown = (event: React.PointerEvent, item: BoardItem): void => {
    setSelected(item.id)
    if (missing.has(item.id)) return
    event.stopPropagation()
    if (item.locked) return
    drag.current = {
      id: item.id,
      startX: event.clientX,
      startY: event.clientY,
      x: item.x,
      y: item.y,
    }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: React.PointerEvent): void => {
    const current = drag.current
    if (current === null) return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    controller.updateItem(current.id, {
      x: Math.round(current.x + dx),
      y: Math.round(current.y + dy),
    })
  }

  const handlePointerUp = (event: React.PointerEvent): void => {
    const current = drag.current
    drag.current = null
    if (current !== null) controller.scheduleSave()
    ;(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId)
  }

  const startResize = (event: React.PointerEvent, item: BoardItem): void => {
    event.stopPropagation()
    event.preventDefault()
    setSelected(item.id)
    resize.current = { id: item.id, startX: event.clientX, startY: event.clientY, w: item.w, h: item.h }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  const moveResize = (event: React.PointerEvent): void => {
    const current = resize.current
    if (current === null) return
    controller.updateItem(current.id, {
      w: Math.max(24, Math.round(current.w + event.clientX - current.startX)),
      h: Math.max(24, Math.round(current.h + event.clientY - current.startY)),
    })
  }

  const endResize = (event: React.PointerEvent): void => {
    if (resize.current !== null) controller.scheduleSave()
    resize.current = null
    ;(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId)
  }

  const startRotate = (event: React.PointerEvent, item: BoardItem): void => {
    event.stopPropagation()
    event.preventDefault()
    setSelected(item.id)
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
          {selectedItem !== undefined && (
            <button className="dp-btn" onClick={() => void openEditor(selectedItem)}>{t('action.edit')}</button>
          )}
          <button className="dp-btn" onClick={() => fileInput.current?.click()}>{t('action.import')}</button>
          <button className="dp-btn" onClick={() => void controller.refresh()}>{t('action.refresh')}</button>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            hidden
            onChange={event => {
              const files = Array.from(event.target.files ?? [])
              if (files.length > 0) void controller.importFiles(files)
              event.target.value = ''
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
        onPointerDown={() => { setSelected(undefined); setItemMenu(undefined) }}
      >
        {snapshot.manifest === undefined || snapshot.manifest.items.length === 0 ? (
          <div className="dp-center dp-empty-board">
            <div>{t('state.empty')}</div>
            <div className="dp-muted">{activeBoard?.id ?? ''}</div>
          </div>
        ) : (
          visibleItems.map(item => {
            const url = controller.imageUrl(item)
            const isMissing = missing.has(item.id)
            return (
              <div
                key={item.id}
                className={`dp-item ${selected === item.id ? 'dp-item-selected' : ''} ${isMissing ? 'dp-item-missing' : ''} ${item.locked ? 'dp-item-locked' : ''}`}
                style={{
                  left: item.x,
                  top: item.y,
                  width: item.w,
                  height: item.h,
                  transform: item.rotation === 0 ? undefined : `rotate(${item.rotation}deg)`,
                  zIndex: selected === item.id ? 1000 : Math.max(1, item.z + 1),
                }}
                onPointerDown={event => handlePointerDown(event, item)}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onDoubleClick={() => void openEditor(item)}
                onContextMenu={event => {
                  event.preventDefault()
                  event.stopPropagation()
                  setSelected(item.id)
                  setItemMenu({ x: event.clientX, y: event.clientY })
                }}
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
                {item.locked && <div className="dp-lock-badge" aria-hidden="true">🔒</div>}
                {!isMissing && selected === item.id && !item.locked && (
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
          })
        )}
      </div>

      {itemMenu !== undefined && selectedItem !== undefined && (
        <div
          className="dp-item-menu"
          style={{ left: itemMenu.x, top: itemMenu.y }}
          onPointerDown={event => event.stopPropagation()}
        >
          <button
            className="dp-menu-row"
            disabled={missing.has(selectedItem.id)}
            onClick={() => { setItemMenu(undefined); void openEditor(selectedItem) }}
          >{t('menu.edit')}</button>
          <button
            className="dp-menu-row"
            disabled={missing.has(selectedItem.id)}
            onClick={() => { setItemMenu(undefined); void controller.copyItem(selectedItem.id) }}
          >{t('menu.copy')}</button>
          <button
            className="dp-menu-row"
            disabled={missing.has(selectedItem.id)}
            onClick={() => renameItem(selectedItem)}
          >{t('menu.rename')}</button>
          <div className="dp-menu-sep" />
          <button
            className="dp-menu-row"
            onClick={() => {
              controller.updateItem(selectedItem.id, { locked: !selectedItem.locked }, true)
              setItemMenu(undefined)
            }}
          >{selectedItem.locked ? t('menu.unlock') : t('menu.lock')}</button>
          <button
            className="dp-menu-row"
            onClick={() => { controller.bringToFront(selectedItem.id); setItemMenu(undefined) }}
          >{t('menu.front')}</button>
          <button
            className="dp-menu-row"
            onClick={() => { controller.sendToBack(selectedItem.id); setItemMenu(undefined) }}
          >{t('menu.back')}</button>
          <div className="dp-menu-sep" />
          <button className="dp-menu-row" onClick={() => deleteItem(selectedItem)}>{t('menu.delete')}</button>
        </div>
      )}

      <div className="dp-status">
        <span>{t('state.items', { count: snapshot.manifest?.items.length ?? 0 })}</span>
        {missing.size > 0 && <span className="dp-warn">{t('state.missingCount', { count: missing.size })}</span>}
        <span className="dp-spacer" />
        {snapshot.saving ? <span>{t('state.saving')}</span> : snapshot.dirty ? <span>{t('state.saving')}</span> : <span>{t('state.saved')}</span>}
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
    </div>
  )
}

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
  const fileInput = React.useRef<HTMLInputElement | null>(null)
  const drag = React.useRef<{ id: string; startX: number; startY: number; x: number; y: number } | null>(null)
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
    if (missing.has(item.id)) return
    event.stopPropagation()
    setSelected(item.id)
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

  const newBoard = (): void => {
    const title = window.prompt(t('board.prompt'), t('board.default'))
    if (title !== null && title.trim() !== '') void controller.createBoard(title.trim())
    setMenuOpen(false)
  }

  const renameBoard = (): void => {
    if (activeBoard === undefined) return
    const title = window.prompt(t('board.prompt'), activeBoard.title)
    if (title !== null && title.trim() !== '') void controller.renameBoard(title.trim())
    setMenuOpen(false)
  }

  const deleteBoard = (): void => {
    if (activeBoard === undefined) return
    if (boards.length <= 1) {
      window.alert(t('board.deleteNo'))
      return
    }
    if (window.confirm(t('board.deleteConfirm'))) void controller.deleteBoard(activeBoard.id)
    setMenuOpen(false)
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
              <button className="dp-menu-row" onClick={newBoard}>＋ {t('board.new')}</button>
              <button className="dp-menu-row" onClick={renameBoard}>{t('board.rename')}</button>
              <button className="dp-menu-row" onClick={deleteBoard}>{t('board.delete')}</button>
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
          snapshot.manifest.items.filter(item => item.hidden !== true).map(item => {
            const url = controller.imageUrl(item)
            const isMissing = missing.has(item.id)
            return (
              <div
                key={item.id}
                className={`dp-item ${selected === item.id ? 'dp-item-selected' : ''} ${isMissing ? 'dp-item-missing' : ''}`}
                style={{ left: item.x, top: item.y, width: item.w, height: item.h }}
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
          <button className="dp-menu-row" onClick={() => deleteItem(selectedItem)}>{t('menu.delete')}</button>
        </div>
      )}

      <div className="dp-status">
        <span>{t('state.items', { count: snapshot.manifest?.items.length ?? 0 })}</span>
        {missing.size > 0 && <span className="dp-warn">{t('state.missingCount', { count: missing.size })}</span>}
        <span className="dp-spacer" />
        {snapshot.saving ? <span>{t('state.saving')}</span> : snapshot.dirty ? <span>{t('state.saving')}</span> : <span>{t('state.saved')}</span>}
      </div>
    </div>
  )
}

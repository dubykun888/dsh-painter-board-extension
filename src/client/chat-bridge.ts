import React from 'react'
import type { BoardItem } from '../shared/types.ts'

interface ChatSeat {
  actions: {
    captureInsertion?: () => unknown
    insertText?: (text: string, span: unknown) => boolean
    setDraft: (text: string) => void
  }
  draft: () => string
}

/**
 * Bridge between the canvas tab and the mounted conversation composer.
 * The tiny dock entry below receives the Session-scoped inputActions face and
 * exposes it here, so the right-dock tab can append image references without
 * reaching into the chat DOM.
 */
export class ChatBridge {
  private readonly seats = new Map<string, ChatSeat>()

  attach(sessionId: string, seat: ChatSeat): void {
    this.seats.set(sessionId, seat)
  }

  detach(sessionId: string): void {
    this.seats.delete(sessionId)
  }

  canSend(sessionId: string): boolean {
    return this.seats.has(sessionId)
  }

  append(sessionId: string, text: string): boolean {
    const seat = this.seats.get(sessionId)
    if (seat === undefined || text.trim() === '') return false
    const current = seat.draft()
    const prefix = current.trim() === '' ? '' : '\n\n'
    try {
      const span = seat.actions.captureInsertion?.()
      if (span !== undefined && seat.actions.insertText?.(`${prefix}${text}`, span) === true) return true
    } catch {
      // Fall through to replacing the draft while preserving its text.
    }
    try {
      seat.actions.setDraft(`${current}${prefix}${text}`)
      return true
    } catch {
      return false
    }
  }
}

/** Hidden conversation.input.dock entry that keeps one ChatSeat per Session. */
export function ChatBridgeSeat({ sessionId, inputActions, useInput, chatBridge }: any): null {
  const draft = useInput((state: any) => state.draft)
  const draftRef = React.useRef(draft)
  draftRef.current = draft
  React.useEffect(() => {
    if (inputActions === undefined) return undefined
    chatBridge.attach(sessionId, { actions: inputActions, draft: () => draftRef.current })
    return () => chatBridge.detach(sessionId)
  }, [chatBridge, inputActions, sessionId])
  return null
}

export function buildPainterSelectionPrompt(boardTitle: string, boardId: string, items: BoardItem[]): string {
  const lines = items.map((item, index) => {
    const natural = item.natural === undefined ? '' : ` · 原图 ${item.natural.width}×${item.natural.height}`
    const note = item.note === undefined ? '' : `\n   注释：${item.note}`
    return `${index + 1}. canvas/${boardId}/${item.src}（显示 ${item.w}×${item.h}${natural}）${note}`
  })
  return [
    '【画板选中图片】',
    `画板：${boardTitle}（canvas/${boardId}）`,
    ...lines,
    '请读取这些图片并识别/描述内容；如果有文字注释，请结合注释回答。',
  ].join('\n')
}

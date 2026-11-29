import React from 'react'
import { NS, zh, en } from './locale.ts'
import { BoardController } from './controller.ts'
import { ChatBridge, ChatBridgeSeat } from './chat-bridge.ts'
import { EditorApi } from './editor-api.ts'
import { EditorHost } from './editor.tsx'
import { PainterLauncher } from './launcher.tsx'
import { PainterTab } from './tab.tsx'
import { PAINTER_CSS } from './styles.ts'

const TAB_ID = 'painter.canvas'
const TAB_KIND = 'painter.canvas'

function PainterIcon({ size = 18 }: { size?: number }): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="3.5" width="19" height="17" rx="4" stroke="currentColor" strokeWidth="1.6" />
      <rect x="6" y="7" width="6" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M6 17L10 12.5L13 16L15.5 13.5L18.5 17" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export const inject = ['slots', 'layout', 'locale', 'sessions', 'connection']

export function apply(ctx: any): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'painter: locale')
  ctx.effect(() => {
    const style = document.createElement('style')
    style.setAttribute('data-dsh-painter', '')
    style.textContent = PAINTER_CSS
    document.head.append(style)
    return () => style.remove()
  }, 'painter: styles')

  const listeners = new Set<() => void>()
  const launcher: any = {
    available: false,
    failed: undefined as string | undefined,
    sidebarRight: undefined as any,
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setAvailable(value: boolean): void {
      launcher.available = value
      for (const listener of [...listeners]) listener()
    },
    openAfterConversation(sessionId: string): void {
      const sidebar = launcher.sidebarRight
      if (sidebar === undefined) {
        launcher.failed = 'right sidebar service is unavailable'
        ctx.layout.selectPanel('painter')
        return
      }
      ctx.layout.selectPanel(null)
      let attempts = 0
      const step = (): void => {
        attempts += 1
        const mounted = sidebar.mounted?.getSnapshot?.()
        if (mounted === sessionId) {
          try {
            sidebar.openTab(TAB_KIND)
          } catch (error) {
            launcher.failed = error instanceof Error ? error.message : String(error)
            ctx.layout.selectPanel('painter')
          }
          return
        }
        if (attempts < 90) {
          requestAnimationFrame(step)
          return
        }
        launcher.failed = 'right sidebar did not become ready'
        ctx.layout.selectPanel('painter')
      }
      requestAnimationFrame(step)
    },
  }

  const editor = new EditorApi(ctx)
  const chatBridge = new ChatBridge()
  const createController = (sessionId: string): BoardController =>
    new BoardController({ ctx, sessionId, t })

  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock',
    id: 'painter.chat-bridge',
    order: 100,
    locale: NS,
    inject: () => ({ chatBridge }),
  }, ChatBridgeSeat))

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'painter.editor',
    locale: NS,
    inject: () => ({ editor }),
  }, EditorHost))

  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: 'painter',
    order: 20,
    locale: NS,
    label: () => t('panel'),
  }, PainterIcon))

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: 'painter',
    locale: NS,
    inject: () => ({ launcher }),
  }, PainterLauncher))

  ctx.inject(['sidebarRight', 'sidebarRightTabs'], (scope: any) => {
    launcher.sidebarRight = scope.sidebarRight
    launcher.setAvailable(true)
    ctx.effect(() => scope.sidebarRightTabs.register({
      id: TAB_ID,
      kind: TAB_KIND,
      title: () => t('tab'),
      keepMounted: true,
    }), 'painter: tab type')
    ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: TAB_ID,
      locale: NS,
      inject: () => ({ createController, editor, chatBridge }),
    }, PainterTab))
  })
}

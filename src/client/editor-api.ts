import type { BoardItem } from '../shared/types.ts'
import { painterRpc } from './rpc.ts'

export interface EditorRequest {
  sessionId: string
  boardId: string
  item: BoardItem
  manifestRev: number
  manifestHash: string
}

export type EditorOutcome =
  | { status: 'saved'; itemId: string }
  | { status: 'copied'; itemId?: string }
  | { status: 'cancelled' }

/** Plugin-level single-editor store shared by the tab and the shell overlay. */
export class EditorApi {
  private readonly ctx: any
  private request: EditorRequest | undefined
  private resolve: ((outcome: EditorOutcome) => void) | undefined
  private readonly listeners = new Set<() => void>()

  constructor(ctx: any) {
    this.ctx = ctx
  }

  rpc(endpoint: string, payload: unknown): Promise<any> {
    return painterRpc(this.ctx, endpoint, payload)
  }

  open(request: EditorRequest): Promise<EditorOutcome> {
    if (this.request !== undefined) this.close({ status: 'cancelled' })
    return new Promise<EditorOutcome>(resolve => {
      this.request = request
      this.resolve = resolve
      this.emit()
    })
  }

  close(outcome: EditorOutcome): void {
    const resolve = this.resolve
    this.request = undefined
    this.resolve = undefined
    this.emit()
    resolve?.(outcome)
  }

  getSnapshot = (): EditorRequest | undefined => this.request

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener()
  }
}

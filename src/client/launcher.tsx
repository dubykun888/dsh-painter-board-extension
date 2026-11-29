import React from 'react'

function sessionRows(state: any): any[] {
  if (state === null || state === undefined) return []
  if (Array.isArray(state)) return state
  const byId = state.byId ?? state.list?.byId ?? state.sessions?.byId
  if (byId !== null && typeof byId === 'object') return Object.values(byId)
  return []
}

export function PainterLauncher(props: any): React.ReactElement | null {
  const { launcher, useSessions, t } = props
  const sessions = useSessions((value: any) => value)
  const sessionId = sessionRows(sessions).find(row => (row?.retainedBy?.mainView ?? 0) > 0)?.id
  const available = React.useSyncExternalStore(launcher.subscribe, () => launcher.available, () => launcher.available)
  const done = React.useRef(false)

  React.useLayoutEffect(() => {
    if (done.current) return
    if (sessionId === undefined || !available || launcher.failed) return
    done.current = true
    launcher.openAfterConversation(sessionId)
  }, [available, launcher, sessionId])

  if (sessionId === undefined) {
    return <div className="dp-page"><div className="dp-center">{t('state.noSession')}</div></div>
  }
  if (!available) {
    return <div className="dp-page"><div className="dp-center">{t('state.noDock')}</div></div>
  }
  if (launcher.failed) {
    return (
      <div className="dp-page">
        <div className="dp-center">
          <div className="dp-error">{t('state.noDock')}</div>
          <div className="dp-error-detail">{launcher.failed}</div>
          <button className="dp-btn" onClick={() => { launcher.failed = undefined; launcher.openAfterConversation(sessionId) }}>
            {t('state.retry')}
          </button>
        </div>
      </div>
    )
  }
  return null
}

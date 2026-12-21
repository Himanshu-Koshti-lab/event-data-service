import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { api, auth, SIGNED_OUT, type ConsumerStatus, type Me, type PublishStatus } from './api'
import { count, errorText } from './format'
import { readQuery, usePoll, writeQuery } from './hooks'
import CardsView from './components/CardsView'
import DashboardView from './components/DashboardView'
import Sidebar, { TITLES, type View } from './components/Sidebar'
import Login from './components/Login'
import UserMenu from './components/UserMenu'
import SwipesView, { type SwipeFilter } from './components/SwipesView'
import { AccountView, UsersView } from './components/UsersView'
import { Toast, type Notify } from './components/ui'
import AboutButton from './components/About'

const VIEWS: View[] = ['dashboard', 'swipes', 'cards', 'users', 'account']

function filterFromQuery(): SwipeFilter {
  const o = readQuery('outcome')
  const card = readQuery('card')
  return {
    outcome: o === 'APPROVED' || o === 'REJECTED' ? o : '',
    reason: readQuery('reason'),
    cardId: card && /^\d+$/.test(card) ? Number(card) : null,
    last4: '',
  }
}

/** Sign-in gate, as in PGaas: the console is only rendered for a signed-in user. */
export default function App() {
  // undefined: still asking the server; null: signed out.
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const [notice, setNotice] = useState<string>()

  useEffect(() => {
    auth.me().then(setMe).catch(() => setMe(null))
    const signedOut = () => {
      setMe(null)
      setNotice('Your session ended. Please sign in again.')
    }
    window.addEventListener(SIGNED_OUT, signedOut)
    return () => window.removeEventListener(SIGNED_OUT, signedOut)
  }, [])

  if (me === undefined)
    return (
      <div className="login-screen">
        <p className="muted">
          connecting<span className="cursor" />
        </p>
      </div>
    )
  if (me === null)
    return (
      <Login
        notice={notice}
        onLogin={(m) => {
          setNotice(undefined)
          setMe(m)
        }}
      />
    )
  return (
    <Console
      key={me.username}
      me={me}
      onSignOut={() => {
        void auth.logout().finally(() => {
          setNotice(undefined)
          setMe(null)
        })
      }}
    />
  )
}

function Console({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const admin = me.role === 'admin'
  const [view, setView] = useState<View>(() => {
    const v = VIEWS.find((x) => x === readQuery('v')) ?? 'dashboard'
    return v === 'users' && !admin ? 'dashboard' : v
  })
  const [filter, setFilter] = useState<SwipeFilter>(filterFromQuery)
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'bad' } | null>(null)
  const notify: Notify = useCallback((message, tone = 'ok') => setToast({ message, tone }), [])
  const consumer = usePoll(api.consumer, [], POLL_MS)
  const c = consumer.data
  const publish = usePoll(api.publish, [], POLL_MS)
  const [updated, setUpdated] = useState<Date | null>(null)
  useEffect(() => {
    if (c) setUpdated(new Date())
  }, [c])

  useEffect(() => {
    writeQuery({ v: view === 'dashboard' ? '' : view })
    if (view !== 'swipes') writeQuery({ outcome: '', reason: '', card: '' })
  }, [view])

  /** Dashboard and Cards link into Swipes with a filter. */
  const openSwipes = (f: Partial<SwipeFilter>) => {
    const next = { outcome: '', reason: '', cardId: null, last4: '', ...f } as SwipeFilter
    setFilter(next)
    setView('swipes')
  }

  const toggleConsumer = async () => {
    try {
      await (c?.state === 'PAUSED' ? api.resume() : api.pause())
      await consumer.refresh()
      notify(c?.state === 'PAUSED' ? 'Consumer resumed' : 'Consumer paused: events wait on the topic')
    } catch (e) {
      notify(errorText(e), 'bad')
    }
  }

  return (
    <div className="shell">
      <Sidebar view={view} onView={setView} me={me} />
      <main className="workspace">
        {/* One toolbar, as in Red Skull: where you are, how the consumer is doing, the action. */}
        <header className="topbar">
          <div className="crumbs">
            <h1>{TITLES[view]}</h1>
          </div>
          <ConsumerStrip c={c} error={consumer.error} />
          <div className="spacer" />
          {c && admin && (
            <button onClick={toggleConsumer} disabled={c.state === 'STOPPED'} title="Pause stops reading; events wait on the topic until resumed">
              {c.state === 'PAUSED' ? '▶ Resume' : '❚❚ Pause'}
            </button>
          )}
          <AboutButton />
          <UserMenu me={me} onAccount={() => setView('account')} onSignOut={onSignOut} />
        </header>

        {consumer.error && !c && <div className="banner bad">Cannot reach the EDS server: {consumer.error}</div>}
        {c && !c.reachable && <div className="banner bad">Kafka at {c.bootstrapServers} is not answering: {c.error}</div>}
        {c?.databaseWaitSince && (
          <div className="banner bad">
            Waiting for the database since {new Date(c.databaseWaitSince).toLocaleTimeString()}: swipes stay on the topic and are processed once it is back, none are skipped.
            {c.databaseError && <span className="muted"> ({c.databaseError})</span>}
          </div>
        )}

        {view === 'dashboard' && <DashboardView openSwipes={openSwipes} notify={notify} admin={admin} />}
        {view === 'swipes' && <SwipesView initial={filter} onFilter={setFilter} />}
        {view === 'cards' && <CardsView notify={notify} openSwipes={openSwipes} admin={admin} />}
        {view === 'users' && admin && <UsersView me={me} notify={notify} />}
        {view === 'account' && <AccountView me={me} />}

        <footer className="statusbar">
          <span className={`seg ${consumer.error ? '' : 'live'}`} title={`The consumer state is polled every ${POLL_MS / 1000} s; a hidden tab does not poll`}>
            {consumer.error ? <span className="dot small bad" /> : <span className="live-dot" />}
            live · every {POLL_MS / 1000} s
          </span>
          <span className="seg" title={updated?.toLocaleString()}>
            {consumer.error ? <span className="bad-text">refresh failed: {consumer.error}</span> : updated ? `updated ${updated.toLocaleTimeString()}` : 'loading…'}
          </span>
          <button className="seg seg-btn" onClick={() => void consumer.refresh()} title="Refresh now">
            ↻ refresh
          </button>
          <PublishSeg p={publish.data} />
          {c && c.deadLettered > 0 && (
            <span className="seg" title={`Records EDS could not process (not a database outage) went to ${c.topic}.eds.dlt`}>
              <span className="bad-text">{count(c.deadLettered)} dead-lettered</span>
            </span>
          )}
          <span className="seg" title={admin ? 'Pause/resume, cards, test events and logins are on for you' : 'Viewer: read-only'}>
            {admin ? 'actions on' : 'read-only'}
          </span>
        </footer>
      </main>
      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  )
}

const POLL_MS = 3000

/** Where approved swipes go: card-swipes-approved while ERS approves EDS's producer registration. */
function PublishSeg({ p }: { p: PublishStatus | null }) {
  if (!p) return null
  const why: Record<PublishStatus['state'], string> = {
    NO_KEY: 'not publishing: no ERS key (EDS_ERS_KEY)',
    CHECKING: 'asking ERS…',
    APPROVED: '',
    DENIED: 'publishing paused: not approved in ERS',
    NOT_DIRECT: 'publishing paused: the ERS key is not a direct producer registration',
    UNREACHABLE: 'publishing paused: ERS unreachable',
  }
  const ok = p.state === 'APPROVED'
  const title = [
    ok ? `ERS registration #${p.registration}: ${p.event} v${p.version}` : why[p.state],
    p.error,
    p.checkedAt && `ERS checked ${new Date(p.checkedAt).toLocaleTimeString()}`,
    `${count(p.published)} published since start-up`,
  ].filter(Boolean).join('\n')
  return (
    <span className="seg" title={title}>
      <span className={`dot small ${ok ? (p.error ? 'warn' : 'ok') : 'warn'}`} />
      {ok ? <>→ {p.topic}</> : why[p.state]}
      {p.backlog !== 0 && <> · backlog {p.backlog < 0 ? '?' : count(p.backlog)}</>}
    </span>
  )
}

/** Small line icons (16 px grid, stroke = currentColor) for the consumer strip. */
const ICONS: Record<string, ReactNode> = {
  // Three brokers joined: Kafka.
  kafka: (
    <>
      <circle cx="8" cy="3.5" r="1.8" />
      <circle cx="3.5" cy="12" r="1.8" />
      <circle cx="12.5" cy="12" r="1.8" />
      <path d="M7.1 5.1L4.4 10.4M8.9 5.1l2.7 5.3M5.3 12h5.4" />
    </>
  ),
  state: <path d="M2 8h2.5l2-4.5 3 9 2-4.5H14" />,
  lag: (
    <>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 4.6V8l2.4 1.6" />
    </>
  ),
  processed: <path d="M2.5 8.5l3.2 3.2L13.5 4" />,
}

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className="cl-icon" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name]}
    </svg>
  )
}

/**
 * The consumer, said once, inside the toolbar (Red Skull's cluster strip): where it reads from, then its state, lag
 * and processed count; the details are in the tooltips.
 */
function ConsumerStrip({ c, error }: { c: ConsumerStatus | null; error: string | null }) {
  const down = !!error && !c
  const tone = !c ? (error ? 'bad' : 'idle') : !c.reachable ? 'bad' : c.state === 'RUNNING' ? 'ok' : 'warn'
  return (
    <div className={`cl-strip ${down ? 'down' : ''}`}>
      <div className="cl-item cl-where" title={c ? `topic ${c.topic} · group ${c.groupId}\nKafka ${c.bootstrapServers}${c.error ? `\n${c.error}` : ''}` : (error ?? undefined)}>
        <span className={`dot small ${tone}`} />
        <Icon name="kafka" />
        {down ? (
          <span className="bad-text">EDS server unreachable</span>
        ) : c ? (
          <span className="cl-meta">
            <b>{c.topic}</b>
            <span className="hide-narrow">group {c.groupId}</span>
          </span>
        ) : (
          <span className="muted">…</span>
        )}
      </div>
      {c && (
        <>
          <div className={`cl-item ${tone}`} title={c.reachable ? 'Pause stops reading; events wait on the topic until resumed' : (c.error ?? undefined)}>
            <Icon name="state" />
            <b className="cl-num">{!c.reachable ? 'Kafka unreachable' : c.state === 'RUNNING' ? 'consuming' : c.state.toLowerCase()}</b>
          </div>
          <div className={`cl-item ${c.lag ? 'warn' : ''}`} title={c.partitions.map((p) => `partition ${p.partition}: lag ${count(p.lag)}`).join('\n') || 'Events on the topic not yet processed'}>
            <Icon name="lag" />
            <b className="cl-num">{count(c.lag)}</b>
            <span className="cl-label">lag</span>
          </div>
          <div className="cl-item" title="Events processed since EDS started">
            <Icon name="processed" />
            <b className="cl-num">{count(c.processed)}</b>
            <span className="cl-label">processed</span>
          </div>
        </>
      )}
    </div>
  )
}

import { useEffect, useState } from 'react'
import type { Me } from '../api'

export type View = 'dashboard' | 'swipes' | 'cards' | 'users' | 'account'

export const TITLES: Record<View, string> = {
  dashboard: 'Dashboard',
  swipes: 'Swipes',
  cards: 'Cards',
  users: 'Users',
  account: 'Account',
}

const GROUPS: { label: string; items: { id: View; glyph: string; hint: string }[] }[] = [
  { label: 'Overview', items: [{ id: 'dashboard', glyph: '◰', hint: 'Swipes, rejections and reasons over time' }] },
  {
    label: 'Data',
    items: [
      { id: 'swipes', glyph: '≡', hint: 'Every processed event, approved or rejected, with the reason' },
      { id: 'cards', glyph: '▭', hint: 'Known cards: status, limit, swipe counts; block or activate' },
    ],
  },
  { label: 'Admin', items: [{ id: 'users', glyph: '⚇', hint: 'Logins and roles' }] },
]

const KEY = 'eds.sidebar'

function initiallyCollapsed() {
  try {
    return localStorage.getItem(KEY) === 'collapsed'
  } catch {
    return false
  }
}

/**
 * Left rail, as in Red Skull: brand and views (the signed-in user, settings and sign-out are in the profile menu at the top right). The consumer's state lives
 * in the header strip, said once. Collapses to icons with the « button, Ctrl+B (⌘B) or the [ key.
 */
export default function Sidebar({ view, onView, me }: { view: View; onView: (v: View) => void; me: Me; }) {
  const admin = me.role === 'admin'
  const [collapsed, setCollapsed] = useState(initiallyCollapsed)
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(KEY, c ? 'expanded' : 'collapsed')
      } catch {
        // storage blocked: the choice lasts for this page only
      }
      return !c
    })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        toggle()
        return
      }
      const t = e.target as HTMLElement
      if (e.key !== '[' || e.ctrlKey || e.metaKey || e.altKey || t.closest('input, textarea, select, [contenteditable]')) return
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="Sidebar">
      <div className="sb-brand">
        <img src="/favicon.svg" alt="EDS" className="sb-logo" width={32} height={32} title={collapsed ? 'EDS · Event Data Service' : undefined} />
        <div className="sb-brand-text">
          <div className="sb-title">EDS</div>
          <div className="sb-sub">Event Data Service</div>
        </div>
        <button
          className="icon sb-toggle"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={`${collapsed ? 'Expand' : 'Collapse'} sidebar (Ctrl+B)`}
        >
          {collapsed ? '»' : '«'}
        </button>
      </div>

      <div className="sb-groups">
        {GROUPS.filter((g) => admin || g.label !== 'Admin').map((g) => (
          <div key={g.label} className="sb-group">
            <div className="sb-section">
              <span>{g.label}</span>
            </div>
            <nav className="sb-nav" aria-label={g.label}>
              {g.items.map((n) => (
                <button
                  key={n.id}
                  className={`nav-item ${view === n.id ? 'active' : ''}`}
                  onClick={() => onView(n.id)}
                  title={collapsed ? TITLES[n.id] : n.hint}
                  aria-label={TITLES[n.id]}
                >
                  <span className="nav-glyph">{n.glyph}</span>
                  <span className="nav-label">{TITLES[n.id]}</span>
                </button>
              ))}
            </nav>
          </div>
        ))}
      </div>

    </aside>
  )
}


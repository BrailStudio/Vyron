import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Icon } from './Icon'
import { useApp } from '../state/AppState'
import { logo } from '../brand'
import { APP_TAGLINE, APP_VERSION, visibleNavItems } from '@shared/defaults'
import type { NavId } from '@shared/types'

const NAV_ICON: Record<NavId, string> = {
  home: 'home',
  vms: 'vms',
  create: 'plus',
  snapshots: 'snapshots',
  sandbox: 'sandbox',
  activity: 'activity',
  settings: 'settings',
  help: 'help'
}

export function Sidebar(): JSX.Element {
  const { prefs, page, navigate, vms, readiness, readinessError, updatePrefs } = useApp()
  const items = visibleNavItems(prefs.appearance.navOrder, prefs.appearance.hiddenNav)
  const backend = readiness?.backend ?? null
  const runningCount = vms.filter((v) => v.lastKnownState === 'running' || v.lastKnownState === 'paused').length

  const clampWidth = (w: number): number => Math.max(188, Math.min(400, Math.round(w)))

  const onResizeStart = (e: ReactPointerEvent<HTMLDivElement>): void => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = prefs.appearance.navWidth
    const onMove = (ev: PointerEvent): void => {
      updatePrefs({ appearance: { navWidth: clampWidth(startWidth + ev.clientX - startX) } })
    }
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const onResizeKey = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      updatePrefs({ appearance: { navWidth: clampWidth(prefs.appearance.navWidth - 12) } })
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      updatePrefs({ appearance: { navWidth: clampWidth(prefs.appearance.navWidth + 12) } })
    }
  }

  return (
    <aside className="sidebar" aria-label="Primary navigation">
      <div className="brand">
        <img className="brand-logo" src={logo} alt="VYRON logo" draggable={false} />
        <div className="brand-text">
          <div className="brand-name">VYRON</div>
          <div className="brand-tag">{APP_TAGLINE}</div>
        </div>
      </div>

      <nav className="nav" aria-label="Main">
        {items.map((item) => {
          const active = page === item.id
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${active ? 'nav-item-active' : ''}`}
              onClick={() => navigate(item.id)}
              aria-current={active ? 'page' : undefined}
              title={item.description}
            >
              <Icon name={NAV_ICON[item.id]} size={18} />
              <span className="nav-label">{item.label}</span>
              {item.id === 'vms' && vms.length > 0 ? (
                <span className="nav-count" aria-label={`${runningCount} of ${vms.length} virtual machines active`}>
                  {runningCount > 0 ? `${runningCount}/${vms.length}` : vms.length}
                </span>
              ) : null}
            </button>
          )
        })}
      </nav>

      <div className="sidebar-foot">
        <button
          type="button"
          className={`backend-chip ${backend?.ready ? 'backend-ready' : 'backend-limited'}`}
          onClick={() => navigate('help')}
          title="Open Help & Diagnostics"
        >
          <span className="status-dot" />
          <span className="backend-chip-text">
            <span className="backend-chip-title">{backend?.ready ? `${backend.name} ready` : readinessError ? 'Readiness check failed' : backend ? 'Limited mode' : 'Checking…'}</span>
            <span className="backend-chip-sub">{backend?.ready ? 'Backend is ready' : 'Virtualization is not available'}</span>
          </span>
        </button>
        <div className="sidebar-version">VYRON v{APP_VERSION} · Brail Studio</div>
      </div>

      <div
        className="sidebar-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize navigation panel"
        aria-valuenow={prefs.appearance.navWidth}
        aria-valuemin={188}
        aria-valuemax={400}
        tabIndex={0}
        onPointerDown={onResizeStart}
        onKeyDown={onResizeKey}
        title="Drag to resize the navigation panel"
      />
    </aside>
  )
}

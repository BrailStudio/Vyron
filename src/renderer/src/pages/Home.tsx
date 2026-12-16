import { useState } from 'react'
import type { DashboardWidgetId } from '@shared/types'
import { DASHBOARD_WIDGETS, DEFAULT_DASHBOARD_WIDGETS } from '@shared/defaults'
import { useApp } from '../state/AppState'
import { Button, IconButton, Modal, Notice, SectionCard, StatusPill, Toggle } from '../components/ui'
import { Icon } from '../components/Icon'
import { timeAgo } from '../api'

function CheckIcon({ status }: { status: 'pass' | 'warn' | 'fail' | 'info' }): JSX.Element {
  const name = status === 'pass' ? 'check' : status === 'info' ? 'info' : status === 'warn' ? 'warning' : 'x'
  return (
    <span className={`check-icon check-${status}`}>
      <Icon name={name} size={13} />
    </span>
  )
}

export function HomePage(): JSX.Element {
  const { readiness, readinessError, refreshing, refreshReadiness, vms, prefs, updatePrefs, navigate, openVm, syncVms } = useApp()
  const backend = readiness?.backend ?? null
  const running = vms.filter((v) => v.lastKnownState === 'running' || v.lastKnownState === 'paused').length
  const recent = [...vms].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5)
  const widgets = prefs.dashboardWidgets && prefs.dashboardWidgets.length > 0 ? prefs.dashboardWidgets : DEFAULT_DASHBOARD_WIDGETS
  const [showCustomize, setShowCustomize] = useState(false)

  const pinned = vms.filter((v) => prefs.pinnedVmIds.includes(v.id))

  const moveWidget = (index: number, dir: -1 | 1): void => {
    const next = [...widgets]
    const j = index + dir
    if (j < 0 || j >= next.length) return
    ;[next[index], next[j]] = [next[j], next[index]]
    updatePrefs({ dashboardWidgets: next })
  }

  const setWidget = (id: DashboardWidgetId, enabled: boolean): void => {
    if (enabled) {
      if (widgets.includes(id)) return
      const ordered = DASHBOARD_WIDGETS.map((w) => w.id).filter((w) => w === id || widgets.includes(w))
      updatePrefs({ dashboardWidgets: ordered })
    } else {
      updatePrefs({ dashboardWidgets: widgets.filter((w) => w !== id) })
    }
  }

  const togglePin = (id: string): void => {
    const has = prefs.pinnedVmIds.includes(id)
    updatePrefs({ pinnedVmIds: has ? prefs.pinnedVmIds.filter((x) => x !== id) : [...prefs.pinnedVmIds, id] })
  }

  const vmRow = (vm: (typeof vms)[number], showPin: boolean): JSX.Element => (
    <li key={vm.id}>
      <div className="recent-item recent-item-row">
        <button type="button" className="recent-main" onClick={() => openVm(vm.id)}>
          <span className="recent-icon">
            <Icon name="monitor" size={17} />
          </span>
          <span className="recent-text">
            <span className="recent-name">{vm.name}</span>
            <span className="recent-meta">
              {vm.guestOsLabel} {vm.guestOsVersion} · {vm.cpuCount} vCPU · {vm.memoryMb} MB RAM · updated {timeAgo(vm.updatedAt)}
            </span>
          </span>
        </button>
        <StatusPill state={vm.lastKnownState} />
        {showPin ? (
          <IconButton
            icon="pin"
            label={`Unpin ${vm.name}`}
            onClick={() => togglePin(vm.id)}
            variant="secondary"
          />
        ) : null}
      </div>
    </li>
  )

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Home</h1>
          <p className="page-sub">Overview of VYRON, this PC, and your virtual machines.</p>
        </div>
        <div className="page-head-actions">
          <Button icon="settings" onClick={() => setShowCustomize(true)}>
            Customize dashboard
          </Button>
          <Button icon="refresh" onClick={() => void refreshReadiness()} busy={refreshing}>
            Check again
          </Button>
          <Button variant="primary" icon="plus" onClick={() => navigate('create')}>
            Create VM
          </Button>
        </div>
      </header>

      {!readiness && !readinessError ? (
        <Notice tone="info">Reading system readiness and backend status…</Notice>
      ) : readinessError ? (
        <Notice tone="err">
          <strong>Readiness check failed.</strong> {readinessError}
        </Notice>
      ) : backend && !backend.ready ? (
        <Notice tone="warn">
          <strong>Limited mode.</strong> Real virtual machines need a ready backend. {backend.reasons[0] ?? 'The backend is not ready.'}{' '}
          <button type="button" className="link-btn" onClick={() => navigate('help')}>
            Open Help &amp; Diagnostics
          </button>
        </Notice>
      ) : null}

      {widgets.map((id, index) => {
        if (id === 'stats') {
          return (
            <div className="stat-grid" key={id}>
              <div className="stat-card">
                <div className="stat-icon">
                  <Icon name="shield" size={18} />
                </div>
                <div className="stat-label">Readiness</div>
                <div className="stat-value">{backend ? (backend.ready ? 'Ready' : 'Limited mode') : '—'}</div>
                <div className="stat-sub">{backend ? (backend.ready ? `${backend.name} can run VMs` : `${backend.name} is not ready`) : 'Checking…'}</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">
                  <Icon name="vms" size={18} />
                </div>
                <div className="stat-label">Virtual machines</div>
                <div className="stat-value">{vms.length}</div>
                <div className="stat-sub">{running > 0 ? `${running} active now` : 'None active'}</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">
                  <Icon name="memory" size={18} />
                </div>
                <div className="stat-label">Memory</div>
                <div className="stat-value">{readiness ? `${Math.round(readiness.memory.totalMb / 1024)} GB` : '—'}</div>
                <div className="stat-sub">{readiness ? `About ${Math.round(readiness.memory.freeMb / 1024)} GB free now` : ' '}</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">
                  <Icon name="disk" size={18} />
                </div>
                <div className="stat-label">Free disk ({readiness?.disk.drive ?? 'C:'})</div>
                <div className="stat-value">{readiness ? `${Math.round(readiness.disk.freeGb)} GB` : '—'}</div>
                <div className="stat-sub">{readiness ? `of ${Math.round(readiness.disk.totalGb)} GB total` : ' '}</div>
              </div>
            </div>
          )
        }

        if (id === 'pinned') {
          return (
            <SectionCard
              key={id}
              title="Pinned virtual machines"
              subtitle="Virtual machines you pinned for quick access."
              actions={
                <Button size="sm" variant="ghost" icon="vms" onClick={() => navigate('vms')}>
                  Open library
                </Button>
              }
            >
              {pinned.length === 0 ? (
                <div className="mini-empty">
                  <Icon name="pin" size={22} />
                  <p>No pinned VMs yet. Use the pin button on a VM card or in the VM details to keep it here.</p>
                </div>
              ) : (
                <ul className="recent-list">{pinned.map((vm) => vmRow(vm, true))}</ul>
              )}
            </SectionCard>
          )
        }

        if (id === 'recent') {
          return (
            <SectionCard
              key={id}
              title="Recent virtual machines"
              subtitle="The VMs you changed most recently."
              actions={
                <Button size="sm" variant="ghost" icon="vms" onClick={() => navigate('vms')}>
                  Open library
                </Button>
              }
            >
              {recent.length === 0 ? (
                <div className="mini-empty">
                  <Icon name="vms" size={22} />
                  <p>No virtual machines yet. Create one from an ISO image to get started.</p>
                  <Button variant="primary" icon="plus" onClick={() => navigate('create')}>
                    Create VM
                  </Button>
                </div>
              ) : (
                <ul className="recent-list">{recent.map((vm) => vmRow(vm, prefs.pinnedVmIds.includes(vm.id)))}</ul>
              )}
            </SectionCard>
          )
        }

        if (id === 'quick') {
          return (
            <SectionCard key={id} title="Quick actions" subtitle="Common tasks.">
              <div className="quick-grid">
                <button type="button" className="quick-action" onClick={() => navigate('create')}>
                  <Icon name="plus" size={18} />
                  <span>
                    <strong>Create VM</strong>
                    <small>Guided setup from an ISO or existing disk</small>
                  </span>
                </button>
                <button type="button" className="quick-action" onClick={() => navigate('sandbox')}>
                  <Icon name="sandbox" size={18} />
                  <span>
                    <strong>Developer Sandbox</strong>
                    <small>Disposable environments</small>
                  </span>
                </button>
                <button type="button" className="quick-action" onClick={() => navigate('activity')}>
                  <Icon name="activity" size={18} />
                  <span>
                    <strong>Activity log</strong>
                    <small>Operation history</small>
                  </span>
                </button>
                <button type="button" className="quick-action" onClick={() => navigate('help')}>
                  <Icon name="help" size={18} />
                  <span>
                    <strong>Help &amp; Diagnostics</strong>
                    <small>Requirements and export</small>
                  </span>
                </button>
              </div>
              {backend?.ready ? (
                <div className="card-foot-row">
                  <Button size="sm" variant="ghost" icon="refresh" onClick={() => void syncVms()}>
                    Refresh VM states
                  </Button>
                </div>
              ) : null}
            </SectionCard>
          )
        }

        if (id === 'readiness') {
          return (
            <SectionCard key={id} title="System readiness" subtitle="Each check uses real data from this PC.">
              {!readiness ? (
                <div className="mini-empty">
                  <Icon name="refresh" size={20} />
                  <p>{readinessError ?? 'Running readiness checks…'}</p>
                </div>
              ) : (
                <ul className="check-list">
                  {readiness.checks.map((c) => (
                    <li key={c.id} className={`check-row check-row-${c.status}`}>
                      <CheckIcon status={c.status} />
                      <div className="check-text">
                        <div className="check-label">{c.label}</div>
                        <div className="check-detail">{c.detail}</div>
                        {c.action ? <div className="check-action">{c.action}</div> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          )
        }

        void index
        return null
      })}

      {widgets.length === 0 ? (
        <SectionCard>
          <div className="mini-empty">
            <Icon name="settings" size={22} />
            <p>All dashboard widgets are hidden. Use "Customize dashboard" to show them again.</p>
            <Button variant="primary" icon="settings" onClick={() => setShowCustomize(true)}>
              Customize dashboard
            </Button>
          </div>
        </SectionCard>
      ) : null}

      {showCustomize ? (
        <Modal title="Customize dashboard" subtitle="Show, hide, and reorder the Home widgets. The order is saved in your preferences." onClose={() => setShowCustomize(false)} size="md">
          <div className="nav-order-list">
            {widgets.map((id, index) => {
              const info = DASHBOARD_WIDGETS.find((w) => w.id === id)
              if (!info) return null
              return (
                <div key={id} className="nav-order-row">
                  <div>
                    <div className="nav-order-name">{info.label}</div>
                    <div className="settings-row-desc">{info.description}</div>
                  </div>
                  <div className="nav-order-tools">
                    <IconButton icon="up" label={`Move ${info.label} up`} onClick={() => moveWidget(index, -1)} disabled={index === 0} />
                    <IconButton icon="down" label={`Move ${info.label} down`} onClick={() => moveWidget(index, 1)} disabled={index === widgets.length - 1} />
                    <Toggle checked onChange={() => setWidget(id, false)} label={`Hide ${info.label}`} />
                  </div>
                </div>
              )
            })}
          </div>
          <div className="settings-group">
            {DASHBOARD_WIDGETS.filter((w) => !widgets.includes(w.id)).map((w) => (
              <Toggle key={w.id} checked={false} onChange={(v) => setWidget(w.id, v)} label={`Show ${w.label}`} description={w.description} />
            ))}
          </div>
          <div className="form-actions">
            <Button
              icon="restart"
              onClick={() => updatePrefs({ dashboardWidgets: [...DEFAULT_DASHBOARD_WIDGETS] })}
            >
              Restore default widgets
            </Button>
            <Button variant="primary" onClick={() => setShowCustomize(false)}>
              Done
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}

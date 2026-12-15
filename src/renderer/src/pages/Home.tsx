import { useApp } from '../state/AppState'
import { Button, Notice, SectionCard, StatusPill, IconButton } from '../components/ui'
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
  const { readiness, readinessError, refreshing, refreshReadiness, vms, navigate, openVm, syncVms } = useApp()
  const backend = readiness?.backend ?? null
  const running = vms.filter((v) => v.lastKnownState === 'running' || v.lastKnownState === 'paused').length
  const recent = [...vms].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5)

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Home</h1>
          <p className="page-sub">Overview of VYRON, this PC, and your virtual machines.</p>
        </div>
        <div className="page-head-actions">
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
          <strong>Limited mode.</strong> Real virtual machines need the Hyper-V backend. {backend.reasons[0] ?? 'The backend is not ready.'}{' '}
          <button type="button" className="link-btn" onClick={() => navigate('help')}>
            Open Help &amp; Diagnostics
          </button>
        </Notice>
      ) : null}

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-icon">
            <Icon name="shield" size={18} />
          </div>
          <div className="stat-label">Readiness</div>
          <div className="stat-value">{backend ? (backend.ready ? 'Ready' : 'Limited mode') : '—'}</div>
          <div className="stat-sub">{backend ? (backend.ready ? 'Hyper-V can run VMs' : 'Hyper-V is not ready') : 'Checking…'}</div>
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

      <div className="two-col">
        <SectionCard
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
            <ul className="recent-list">
              {recent.map((vm) => (
                <li key={vm.id}>
                  <button type="button" className="recent-item" onClick={() => openVm(vm.id)}>
                    <span className="recent-icon">
                      <Icon name="monitor" size={17} />
                    </span>
                    <span className="recent-text">
                      <span className="recent-name">{vm.name}</span>
                      <span className="recent-meta">
                        {vm.guestOsLabel} {vm.guestOsVersion} · {vm.cpuCount} vCPU · {vm.memoryMb} MB RAM · updated {timeAgo(vm.updatedAt)}
                      </span>
                    </span>
                    <StatusPill state={vm.lastKnownState} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Quick actions" subtitle="Common tasks.">
          <div className="quick-grid">
            <button type="button" className="quick-action" onClick={() => navigate('create')}>
              <Icon name="plus" size={18} />
              <span>
                <strong>Create VM</strong>
                <small>Guided setup from an ISO</small>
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
      </div>

      <SectionCard title="System readiness" subtitle="Each check uses real data from this PC.">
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
    </div>
  )
}

import { useMemo, useState } from 'react'
import type { VMOperation } from '@shared/types'
import { useApp } from '../state/AppState'
import { Button, ConfirmDialog, CopyButton, EmptyState, SectionCard } from '../components/ui'
import { Icon } from '../components/Icon'
import { api, errorText, formatDate } from '../api'

type OpFilter = 'all' | 'success' | 'failed' | 'running'

function duration(op: VMOperation): string {
  if (!op.completedAt) return 'in progress'
  const ms = new Date(op.completedAt).getTime() - new Date(op.startedAt).getTime()
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${ms} ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1)} s`
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`
}

export function ActivityPage(): JSX.Element {
  const { activity, refreshActivity, notify } = useApp()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<OpFilter>('all')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return activity.filter((op) => {
      if (filter !== 'all' && op.status !== filter) return false
      if (!q) return true
      return [op.summary, op.vmName, op.operationType, op.detail ?? '', op.errorCode ?? ''].some((t) => t.toLowerCase().includes(q))
    })
  }, [activity, query, filter])

  const clear = async (): Promise<void> => {
    setConfirmClear(false)
    try {
      await api.activity.clear()
      await refreshActivity()
      notify('info', 'Activity history cleared')
    } catch (err) {
      notify('error', 'Could not clear activity history', errorText(err))
    }
  }

  const failedCount = activity.filter((a) => a.status === 'failed').length

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Activity / Logs</h1>
          <p className="page-sub">Local record of VM operations. Logs stay on this PC and are never uploaded.</p>
        </div>
        <div className="page-head-actions">
          <Button icon="refresh" onClick={() => void refreshActivity()}>
            Refresh
          </Button>
          <Button icon="trash" onClick={() => setConfirmClear(true)} disabled={activity.length === 0}>
            Clear history
          </Button>
        </div>
      </header>

      <div className="toolbar">
        <div className="search-box">
          <Icon name="search" size={16} />
          <input className="search-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search operations, VM names, errors" aria-label="Search activity" />
        </div>
        <select className="input toolbar-select" value={filter} onChange={(e) => setFilter(e.target.value as OpFilter)} aria-label="Filter by status">
          <option value="all">All statuses</option>
          <option value="success">Successful</option>
          <option value="failed">Failed{failedCount > 0 ? ` (${failedCount})` : ''}</option>
          <option value="running">Running</option>
        </select>
        <span className="toolbar-spacer" />
        <span className="muted">{filtered.length} of {activity.length} operations</span>
      </div>

      <SectionCard>
        {activity.length === 0 ? (
          <EmptyState icon="activity" title="No operations yet" text="Create, start, or change a virtual machine. Each operation appears here with its result and error details." />
        ) : filtered.length === 0 ? (
          <EmptyState icon="search" title="No matching operations" text="Change the search text or the status filter." />
        ) : (
          <ul className="activity-list">
            {filtered.map((op) => {
              const open = expanded === op.id
              const tone = op.status === 'success' ? 'ok' : op.status === 'failed' ? 'err' : 'accent'
              return (
                <li key={op.id} className={`activity-item activity-${tone}`}>
                  <button type="button" className="activity-row" onClick={() => setExpanded(open ? null : op.id)} aria-expanded={open}>
                    <span className={`activity-icon activity-icon-${tone}`}>
                      <Icon name={op.status === 'success' ? 'check' : op.status === 'failed' ? 'x' : 'refresh'} size={14} />
                    </span>
                    <span className="activity-main">
                      <span className="activity-summary">{op.summary}</span>
                      <span className="activity-meta">
                        {op.vmName ? `${op.vmName} · ` : ''}
                        {op.operationType} · {formatDate(op.startedAt)} · {duration(op)}
                      </span>
                    </span>
                    <span className={`badge badge-${tone === 'ok' ? 'ok' : tone === 'err' ? 'err' : 'accent'}`}>{op.status}</span>
                    <Icon name={open ? 'x' : 'arrowRight'} size={15} />
                  </button>
                  {open ? (
                    <div className="activity-detail">
                      <div className="detail-grid-two">
                        <div>
                          <span className="detail-k">Operation ID</span>
                          <code className="code-inline">{op.id}</code>
                        </div>
                        <div>
                          <span className="detail-k">Started</span>
                          <span>{formatDate(op.startedAt)}</span>
                        </div>
                        <div>
                          <span className="detail-k">Completed</span>
                          <span>{op.completedAt ? formatDate(op.completedAt) : 'Not completed yet'}</span>
                        </div>
                        <div>
                          <span className="detail-k">Error code</span>
                          <span>{op.errorCode ?? 'None'}</span>
                        </div>
                      </div>
                      {op.detail ? (
                        <div className="detail-block">
                          <div className="detail-block-head">
                            <span className="detail-k">Error details</span>
                            <CopyButton text={op.detail} label="Copy details" />
                          </div>
                          <pre className="code-block">{op.detail}</pre>
                        </div>
                      ) : (
                        <p className="muted">No error details. This operation completed without an error.</p>
                      )}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </SectionCard>

      {confirmClear ? (
        <ConfirmDialog title="Clear activity history?" confirmLabel="Clear history" onCancel={() => setConfirmClear(false)} onConfirm={() => void clear()}>
          <p>This removes the local operation history from VYRON. It does not change any virtual machine. The text log file stays in the data folder.</p>
        </ConfirmDialog>
      ) : null}
    </div>
  )
}

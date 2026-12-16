import { useMemo, useState } from 'react'
import type { VirtualMachine } from '@shared/types'
import { NETWORK_MODE_INFO } from '@shared/defaults'
import { useApp } from '../state/AppState'
import { useVmAction, type VmActionController } from '../hooks/useVmAction'
import { Button, EmptyState, ErrorBanner, Field, IconButton, Modal, Notice, StatusPill } from '../components/ui'
import { Icon } from '../components/Icon'
import { api, errorText, timeAgo } from '../api'

type StatusFilter = 'all' | 'running' | 'stopped' | 'paused' | 'other'
type SortKey = 'updated' | 'name' | 'created' | 'memory' | 'cpu'

function statusMatches(vm: VirtualMachine, filter: StatusFilter): boolean {
  const s = vm.lastKnownState
  if (filter === 'all') return true
  if (filter === 'running') return s === 'running' || s === 'starting'
  if (filter === 'stopped') return s === 'stopped' || s === 'saved' || s === 'stopping'
  if (filter === 'paused') return s === 'paused'
  return s !== 'running' && s !== 'starting' && s !== 'stopped' && s !== 'saved' && s !== 'stopping' && s !== 'paused'
}

export function VmsPage(): JSX.Element {
  const { vms, prefs, updatePrefs, refreshVms, navigate, openVm, readiness, syncVms, notify, busy } = useApp()
  const actions = useVmAction()
  const [showImport, setShowImport] = useState(false)
  const [importFolder, setImportFolder] = useState('')
  const [importName, setImportName] = useState('')
  const [importMode, setImportMode] = useState<'copy' | 'register'>('copy')
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [sort, setSort] = useState<SortKey>('updated')
  const [syncing, setSyncing] = useState(false)
  const view = prefs.appearance.cardView
  const caps = readiness?.backend ?? null
  const ready = Boolean(caps?.ready)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = vms.filter((vm) => {
      if (!statusMatches(vm, status)) return false
      if (!q) return true
      return [vm.name, vm.guestOsLabel, vm.guestOsVersion, vm.tags.join(' '), vm.notes, vm.diskPath].some((t) => t.toLowerCase().includes(q))
    })
    const sorted = [...list]
    sorted.sort((a, b) => {
      switch (sort) {
        case 'name':
          return a.name.localeCompare(b.name)
        case 'created':
          return b.createdAt.localeCompare(a.createdAt)
        case 'memory':
          return b.memoryMb - a.memoryMb
        case 'cpu':
          return b.cpuCount - a.cpuCount
        default:
          return b.updatedAt.localeCompare(a.updatedAt)
      }
    })
    return sorted
  }, [vms, query, status, sort])

  const refresh = async (): Promise<void> => {
    setSyncing(true)
    const ok = await syncVms()
    setSyncing(false)
    if (ok) notify('info', `VM states refreshed from ${caps?.name ?? 'the backend'}`)
    else notify('error', 'Could not refresh VM states', 'The backend did not respond.')
  }

  const togglePin = (id: string): void => {
    const has = prefs.pinnedVmIds.includes(id)
    updatePrefs({ pinnedVmIds: has ? prefs.pinnedVmIds.filter((x) => x !== id) : [...prefs.pinnedVmIds, id] })
  }

  const openImport = (): void => {
    setImportFolder('')
    setImportName('')
    setImportMode('copy')
    setImportError(null)
    setShowImport(true)
  }

  const pickImportFolder = async (): Promise<void> => {
    const picked = await api.dialog.pickFolder()
    if (picked) {
      setImportFolder(picked)
      if (!importName.trim()) {
        const parts = picked.replace(/[\\/]+$/, '').split(/[\\/]/)
        setImportName(parts[parts.length - 1] || 'Imported VM')
      }
    }
  }

  const runImport = async (): Promise<void> => {
    if (!importFolder.trim() || !importName.trim()) return
    setImporting(true)
    setImportError(null)
    try {
      const vm = await api.vms.importVm({ folder: importFolder.trim(), name: importName.trim(), mode: importMode })
      setShowImport(false)
      notify('success', 'Virtual machine imported', `"${vm.name}" is in the library.`)
      await refreshVms()
    } catch (err) {
      setImportError(errorText(err))
    } finally {
      setImporting(false)
    }
  }

  const openConsole = async (vm: VirtualMachine): Promise<void> => {
    try {
      await api.vms.openConsole(vm.id)
    } catch (err) {
      notify('error', 'Could not open the console', errorText(err))
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Virtual Machines</h1>
          <p className="page-sub">Your VM library with lifecycle controls. All actions use the real backend on this PC.</p>
        </div>
        <div className="page-head-actions">
          <Button icon="refresh" onClick={() => void refresh()} busy={syncing} disabled={!caps?.detected}>
            Refresh states
          </Button>
          <Button icon="export" onClick={openImport} disabled={!ready} title={ready ? `Import an exported ${caps?.name ?? ''} VM package` : 'Needs a ready backend'}>
            Import VM
          </Button>
          <Button variant="primary" icon="plus" onClick={() => navigate('create')}>
            Create VM
          </Button>
        </div>
      </header>

      {caps && !caps.ready ? (
        <Notice tone="warn">
          <strong>Limited mode.</strong> {caps.reasons[0] ?? 'The backend is not ready.'} You can view saved VM details. Lifecycle
          controls stay disabled until the backend is ready.{' '}
          <button type="button" className="link-btn" onClick={() => navigate('help')}>
            View requirements
          </button>
        </Notice>
      ) : null}

      <div className="toolbar">
        <div className="search-box">
          <Icon name="search" size={16} />
          <input
            className="search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, guest OS, tag, or path"
            aria-label="Search virtual machines"
          />
        </div>
        <select className="input toolbar-select" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} aria-label="Filter by status">
          <option value="all">All states</option>
          <option value="running">Running</option>
          <option value="stopped">Powered off</option>
          <option value="paused">Paused</option>
          <option value="other">Other states</option>
        </select>
        <select className="input toolbar-select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort virtual machines">
          <option value="updated">Recently changed</option>
          <option value="name">Name (A–Z)</option>
          <option value="created">Newest first</option>
          <option value="memory">Most memory</option>
          <option value="cpu">Most CPU cores</option>
        </select>
        <div className="view-toggle" role="group" aria-label="Library view">
          <button type="button" className={`view-btn ${view === 'grid' ? 'view-btn-active' : ''}`} onClick={() => updatePrefs({ appearance: { cardView: 'grid' } })} aria-pressed={view === 'grid'} title="Card view">
            <Icon name="vms" size={16} />
          </button>
          <button type="button" className={`view-btn ${view === 'list' ? 'view-btn-active' : ''}`} onClick={() => updatePrefs({ appearance: { cardView: 'list' } })} aria-pressed={view === 'list'} title="List view">
            <Icon name="activity" size={16} />
          </button>
        </div>
      </div>

      {vms.length === 0 ? (
        <EmptyState
          icon="vms"
          title="No virtual machines yet"
          text="Create a virtual machine from an ISO image you already have. VYRON never downloads operating system images for you."
          action={
            <Button variant="primary" icon="plus" onClick={() => navigate('create')}>
              Create your first VM
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="search"
          title="No matching virtual machines"
          text="No VM matches your search and filter. Clear the search or change the filters."
          action={
            <Button
              icon="x"
              onClick={() => {
                setQuery('')
                setStatus('all')
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className={view === 'grid' ? 'vm-grid' : 'vm-list'}>
          {filtered.map((vm) => {
            const state = vm.lastKnownState
            const vmBusy = actions.isBusy(vm.id) || Boolean(busy[`vm:${vm.id}`])
            const canConsole = ready && Boolean(caps?.features.console) && (state === 'running' || state === 'paused')
            return (
              <article
                key={vm.id}
                className={`vm-card ${view === 'list' ? 'vm-card-list' : ''}`}
                onClick={() => openVm(vm.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    openVm(vm.id)
                  }
                }}
                tabIndex={0}
                role="button"
                aria-label={`Open details for ${vm.name}`}
              >
                <div className="vm-card-head">
                  <div className="vm-card-title">
                    <span className="vm-icon">
                      <Icon name="monitor" size={18} />
                    </span>
                    <div>
                      <div className="vm-name">{vm.name}</div>
                      <div className="vm-sub">
                        {vm.guestOsLabel} {vm.guestOsVersion} · {vm.backend === 'qemu' ? 'QEMU' : 'Hyper-V'}
                      </div>
                    </div>
                  </div>
                  <div className="vm-card-head-right" onClick={(e) => e.stopPropagation()}>
                    <span className={prefs.pinnedVmIds.includes(vm.id) ? 'pin-active' : ''}>
                      <IconButton
                        icon="pin"
                        label={prefs.pinnedVmIds.includes(vm.id) ? `Unpin ${vm.name}` : `Pin ${vm.name} to Home`}
                        onClick={() => togglePin(vm.id)}
                        variant="ghost"
                      />
                    </span>
                    <StatusPill state={state} />
                  </div>
                </div>

                <div className="vm-badges">
                  {vm.isDisposable ? <span className="badge badge-accent">Sandbox</span> : null}
                  {vm.isDisposable && vm.expiresAt ? <span className="badge badge-warn">Expires {new Date(vm.expiresAt).toLocaleDateString()}</span> : null}
                  {vm.tags.map((t) => (
                    <span key={t} className="badge badge-neutral">
                      {t}
                    </span>
                  ))}
                </div>

                <dl className="vm-specs">
                  <div>
                    <dt>
                      <Icon name="cpu" size={13} /> CPU
                    </dt>
                    <dd>{vm.cpuCount} cores</dd>
                  </div>
                  <div>
                    <dt>
                      <Icon name="memory" size={13} /> Memory
                    </dt>
                    <dd>{vm.memoryMb} MB</dd>
                  </div>
                  <div>
                    <dt>
                      <Icon name="disk" size={13} /> Disk
                    </dt>
                    <dd>
                      {vm.diskSizeGb} GB · {vm.diskFormat}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Icon name="network" size={13} /> Network
                    </dt>
                    <dd>{NETWORK_MODE_INFO[vm.network.mode].label.replace(/ \(.*\)$/, '')}</dd>
                  </div>
                </dl>

                <div className="vm-card-foot">
                  <span className="vm-updated">Changed {timeAgo(vm.updatedAt)}</span>
                  <div className="vm-actions" onClick={(e) => e.stopPropagation()}>
                    {state === 'running' ? (
                      <Button size="sm" icon="stop" onClick={() => actions.request(vm, 'shutdown')} busy={vmBusy} title="Ask the guest OS to shut down cleanly">
                        Shut down
                      </Button>
                    ) : null}
                    {state === 'paused' ? (
                      <Button size="sm" variant="primary" icon="play" onClick={() => actions.request(vm, 'resume')} busy={vmBusy}>
                        Resume
                      </Button>
                    ) : null}
                    {state === 'stopped' || state === 'saved' ? (
                      <Button size="sm" variant="primary" icon="play" onClick={() => actions.request(vm, 'start')} busy={vmBusy} disabled={!ready}>
                        Start
                      </Button>
                    ) : null}
                    {state === 'running' ? (
                      <IconButton icon="pause" label={`Pause ${vm.name}`} onClick={() => actions.request(vm, 'pause')} disabled={vmBusy || !ready} />
                    ) : null}
                    {state === 'running' || state === 'paused' ? (
                      <IconButton icon="restart" label={`Restart ${vm.name}`} onClick={() => actions.request(vm, 'restart')} disabled={vmBusy || !ready} />
                    ) : null}
                    {state === 'running' || state === 'paused' || state === 'saved' ? (
                      <IconButton icon="power" label={`Power off ${vm.name}`} onClick={() => actions.request(vm, 'turnOff')} disabled={vmBusy || !ready} variant="danger" />
                    ) : null}
                    <IconButton icon="console" label={canConsole ? `Open console for ${vm.name}` : 'Start the VM to open its console'} onClick={() => void openConsole(vm)} disabled={!canConsole} />
                    <IconButton icon="edit" label={`Details for ${vm.name}`} onClick={() => openVm(vm.id)} variant="secondary" />
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
      {actions.dialog}

      {showImport ? (
        <Modal
          title="Import VM package"
          subtitle={`Import a virtual machine exported from ${caps?.name ?? 'the backend'}. Use Export in the VM details to make the package.`}
          onClose={() => (importing ? undefined : setShowImport(false))}
          size="md"
          footer={
            <>
              <Button variant="ghost" onClick={() => setShowImport(false)} disabled={importing}>
                Cancel
              </Button>
              <Button variant="primary" icon="export" onClick={() => void runImport()} busy={importing} disabled={!importFolder.trim() || !importName.trim()}>
                Import VM
              </Button>
            </>
          }
        >
          <div className="form-stack">
            {importError ? <ErrorBanner message={importError} onRetry={() => void runImport()} /> : null}
            <Field label="Exported VM folder" hint="Select the folder that Export created: it holds the VM configuration and its virtual disk.">
              <div className="input-row">
                <input className="input" value={importFolder} onChange={(e) => setImportFolder(e.target.value)} placeholder="C:\\Users\\you\\Documents\\VYRON\\Exports\\MyVM" />
                <Button icon="folder" onClick={() => void pickImportFolder()}>
                  Browse
                </Button>
              </div>
            </Field>
            <Field label="Name for the imported virtual machine" hint="The name must be unique on this PC. Use a new name if the original VM still exists.">
              <input className="input" value={importName} maxLength={63} onChange={(e) => setImportName(e.target.value)} placeholder="Imported VM" />
            </Field>
            <Field label="Import mode">
              <select className="input" value={importMode} onChange={(e) => setImportMode(e.target.value === 'register' ? 'register' : 'copy')}>
                <option value="copy">Copy into my default VM folder (recommended)</option>
                <option value="register">Register in place (keep the files where they are)</option>
              </select>
            </Field>
            <Notice tone="info">
              {importMode === 'copy'
                ? `VYRON copies the VM and its virtual disks into: ${prefs.defaultVmFolder}`
                : 'VYRON registers the VM at its current folder. The files are not moved or copied.'}
            </Notice>
            <Notice tone="warn">Only import VM packages that you trust. Guest disks and configuration files are treated as untrusted input.</Notice>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}

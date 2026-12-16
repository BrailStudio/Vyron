import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { NetworkMode, VmConfigUpdate, VirtualMachine } from '@shared/types'
import { NETWORK_MODE_INFO } from '@shared/defaults'
import { validateConfigUpdate } from '@shared/validate'
import { Badge, Button, ConfirmDialog, CopyButton, ErrorBanner, Field, IconButton, Modal, Notice, StatusPill, Tabs } from './ui'
import { Icon } from './Icon'
import { CheckpointPanel } from './CheckpointPanel'
import { useApp } from '../state/AppState'
import { useVmAction } from '../hooks/useVmAction'
import { api, errorText, formatDate, timeAgo } from '../api'

type TabId = 'overview' | 'config' | 'checkpoints' | 'manage'

function InfoRow({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <div className="info-row">
      <div className="info-label">{label}</div>
      <div className="info-value">{children}</div>
    </div>
  )
}

export function VmDetail({ vmId }: { vmId: string }): JSX.Element {
  const { vms, openVm, readiness, notify, refreshVms, prefs, updatePrefs } = useApp()
  const vm = vms.find((v) => v.id === vmId) ?? null
  const actions = useVmAction()
  const [tab, setTab] = useState<TabId>('overview')
  const [consoleBusy, setConsoleBusy] = useState(false)

  if (!vm) {
    return (
      <Modal title="Virtual machine not found" onClose={() => openVm(null)} size="sm">
        <p>This virtual machine is no longer in the VYRON library.</p>
        <div className="modal-inline-actions">
          <Button variant="primary" onClick={() => openVm(null)}>
            Close
          </Button>
        </div>
      </Modal>
    )
  }

  const caps = readiness?.backend ?? null
  const state = vm.lastKnownState
  const isRunning = state === 'running'
  const isPaused = state === 'paused'
  const isStopped = state === 'stopped'
  const canConsole = Boolean(caps?.ready && caps.features.console && (isRunning || isPaused))

  const openConsole = async (): Promise<void> => {
    setConsoleBusy(true)
    try {
      await api.vms.openConsole(vm.id)
      notify('info', 'Console opened in VM Connect', 'The VM Connect window runs separately from VYRON.')
    } catch (err) {
      notify('error', 'Could not open the console', errorText(err))
    } finally {
      setConsoleBusy(false)
    }
  }

  return (
    <Modal
      title={vm.name}
      subtitle={`${vm.guestOsLabel} ${vm.guestOsVersion} · ${vm.backend === 'qemu' ? 'QEMU' : 'Hyper-V'} · Updated ${timeAgo(vm.updatedAt)}`}
      onClose={() => openVm(null)}
      size="lg"
    >
      <div className="detail-top">
        <div className="detail-status">
          <StatusPill state={state} />
          {vm.isDisposable ? <Badge tone="accent">Sandbox</Badge> : null}
          {vm.tags.map((t) => (
            <Badge key={t} tone="neutral">
              {t}
            </Badge>
          ))}
          <span className={prefs.pinnedVmIds.includes(vm.id) ? 'pin-active' : ''}>
            <IconButton
              icon="pin"
              label={prefs.pinnedVmIds.includes(vm.id) ? `Unpin ${vm.name} from Home` : `Pin ${vm.name} to Home`}
              variant="secondary"
              onClick={() => {
                const pinned = prefs.pinnedVmIds.includes(vm.id)
                updatePrefs({ pinnedVmIds: pinned ? prefs.pinnedVmIds.filter((x) => x !== vm.id) : [...prefs.pinnedVmIds, vm.id] })
              }}
            />
          </span>
        </div>
        <div className="detail-actions">
          {isStopped || state === 'saved' ? (
            <Button variant="primary" icon="play" onClick={() => actions.request(vm, 'start')} disabled={!caps?.ready} busy={actions.isBusy(vm.id)}>
              Start
            </Button>
          ) : null}
          {isRunning ? (
            <Button icon="stop" onClick={() => actions.request(vm, 'shutdown')} busy={actions.isBusy(vm.id)}>
              Shut down
            </Button>
          ) : null}
          {isRunning ? (
            <Button icon="pause" onClick={() => actions.request(vm, 'pause')} busy={actions.isBusy(vm.id)}>
              Pause
            </Button>
          ) : null}
          {isPaused ? (
            <Button variant="primary" icon="play" onClick={() => actions.request(vm, 'resume')} busy={actions.isBusy(vm.id)}>
              Resume
            </Button>
          ) : null}
          {isRunning || isPaused ? (
            <Button icon="restart" onClick={() => actions.request(vm, 'restart')} busy={actions.isBusy(vm.id)}>
              Restart
            </Button>
          ) : null}
          {isRunning || isPaused || state === 'saved' ? (
            <Button variant="danger" icon="power" onClick={() => actions.request(vm, 'turnOff')} busy={actions.isBusy(vm.id)}>
              Power off
            </Button>
          ) : null}
          <Button icon="console" onClick={() => void openConsole()} disabled={!canConsole} busy={consoleBusy} title={canConsole ? 'Open the VM console in VM Connect' : 'Start the VM to open its console'}>
            Console
          </Button>
        </div>
      </div>

      {state === 'unknown' ? (
        <Notice tone="warn">
          VYRON did not find this virtual machine in the backend. It may have been removed outside VYRON. Refresh the library to check the
          state again.
        </Notice>
      ) : null}

      <Tabs
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'config', label: 'Hardware & settings' },
          { id: 'checkpoints', label: 'Checkpoints' },
          { id: 'manage', label: 'Clone & delete' }
        ]}
        value={tab}
        onChange={(id) => setTab(id as TabId)}
      />

      {tab === 'overview' ? (
        <div className="detail-grid">
          <div className="info-list">
            <InfoRow label="Guest OS">{vm.guestOsLabel} {vm.guestOsVersion}</InfoRow>
            <InfoRow label="Backend">{vm.backend === 'qemu' ? 'QEMU (WHPX)' : 'Hyper-V'} (capability-aware)</InfoRow>
            <InfoRow label="CPU">{vm.cpuCount} virtual processor{vm.cpuCount === 1 ? '' : 's'}</InfoRow>
            <InfoRow label="Memory">{vm.memoryMb} MB (static)</InfoRow>
            <InfoRow label="Virtual disk">
              {vm.diskSizeGb} GB · {vm.diskFormat === 'dynamic' ? 'Dynamic' : 'Fixed'} ·{' '}
              {vm.backend === 'qemu' ? (vm.diskPath.split('.').pop() || 'qcow2').toUpperCase() : 'VHDX'}
            </InfoRow>
            <InfoRow label="Disk path">
              <code className="code-inline">{vm.diskPath}</code>
            </InfoRow>
            <InfoRow label="VM folder">
              <code className="code-inline">{vm.vmPath}</code>
            </InfoRow>
            <InfoRow label="Installation ISO">
              {vm.isoPath ? <code className="code-inline">{vm.isoPath}</code> : <span className="muted">None attached</span>}
            </InfoRow>
            <InfoRow label="Network">
              {NETWORK_MODE_INFO[vm.network.mode].label}
              {vm.network.switchName ? ` · ${vm.network.switchName}` : ''}
            </InfoRow>
            <InfoRow label="Created">{formatDate(vm.createdAt)}</InfoRow>
            <InfoRow label="Last change">{formatDate(vm.updatedAt)}</InfoRow>
            {vm.isDisposable ? (
              <InfoRow label="Sandbox expiry">{vm.expiresAt ? formatDate(vm.expiresAt) : 'No expiry (delete manually)'}</InfoRow>
            ) : null}
            {vm.notes ? <InfoRow label="Notes">{vm.notes}</InfoRow> : null}
          </div>
          <div className="detail-side">
            <Notice tone="info" icon="info">
              <strong>Integration features.</strong> The {vm.backend === 'qemu' ? 'QEMU' : 'Hyper-V'} backend does not provide shared
              folders, clipboard sync, drag and drop, or seamless mode. VYRON does not show these as available.
            </Notice>
            {vm.backend === 'qemu' ? (
              <Notice tone="info" icon="console">
                <strong>Console.</strong> QEMU opens its own window when the virtual machine starts. Click inside that window to send input
                to the guest. Close it with Power off in VYRON, or shut down from inside the guest.
              </Notice>
            ) : (
              <Notice tone="info" icon="console">
                <strong>Console.</strong> VYRON opens the Windows VM Connect tool. Click inside the console to send input to the guest.
                Press <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>End</kbd> or move the pointer to the top of the window to release keyboard and
                mouse capture.
              </Notice>
            )}
            {vm.lastKnownState === 'stopped' ? (
              <Notice tone="info" icon="power">
                <strong>Graceful shut down.</strong> A guest OS needs integration services to shut down cleanly. If shut down fails, the
                guest is not responding. Use Power off only when you accept possible data loss.
              </Notice>
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === 'config' ? <ConfigForm vm={vm} /> : null}
      {tab === 'checkpoints' ? <CheckpointPanel vm={vm} /> : null}
      {tab === 'manage' ? <ManagePanel vm={vm} onChanged={() => void refreshVms()} /> : null}

      {actions.dialog}
    </Modal>
  )
}

/* ---------------- Hardware & settings ---------------- */

function ConfigForm({ vm }: { vm: VirtualMachine }): JSX.Element {
  const { readiness, notify } = useApp()
  const [cpu, setCpu] = useState(String(vm.cpuCount))
  const [mem, setMem] = useState(String(vm.memoryMb))
  const [disk, setDisk] = useState(String(vm.diskSizeGb))
  const [netMode, setNetMode] = useState<NetworkMode>(vm.network.mode)
  const [switchName, setSwitchName] = useState(vm.network.switchName ?? '')
  const [iso, setIso] = useState(vm.isoPath ?? '')
  const [notes, setNotes] = useState(vm.notes)
  const [tags, setTags] = useState(vm.tags.join(', '))
  const [switches, setSwitches] = useState<{ name: string; type: string; status: string }[]>([])
  const [switchError, setSwitchError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const caps = readiness?.backend ?? null
  const off = vm.lastKnownState === 'stopped' || vm.lastKnownState === 'unknown'
  const host = readiness
    ? {
        logicalProcessors: readiness.cpu.logicalProcessors,
        totalMemoryMb: readiness.memory.totalMb,
        freeMemoryMb: readiness.memory.freeMb,
        freeDiskGb: readiness.disk.freeGb
      }
    : null

  useEffect(() => {
    if (!caps?.ready) return
    api.system
      .switches()
      .then((res) => {
        if (res.ok) {
          setSwitches(res.switches)
          setSwitchError(null)
        } else {
          setSwitchError(res.error ?? 'Could not read Hyper-V switches.')
        }
      })
      .catch((err) => setSwitchError(errorText(err)))
  }, [caps?.ready])

  const cpuNum = Number(cpu)
  const memNum = Number(mem)
  const diskNum = Number(disk)
  const newSwitch = netMode === 'default-switch' ? 'Default Switch' : netMode === 'none' ? '' : switchName.trim()

  const patch = useMemo<VmConfigUpdate>(() => {
    const p: VmConfigUpdate = {}
    if (cpuNum !== vm.cpuCount) p.cpuCount = cpuNum
    if (memNum !== vm.memoryMb) p.memoryMb = memNum
    if (diskNum !== vm.diskSizeGb) p.diskSizeGb = diskNum
    if (netMode !== vm.network.mode || newSwitch !== (vm.network.switchName ?? '')) p.network = { mode: netMode, switchName: newSwitch }
    const cleanIso = iso.trim() ? iso.trim() : null
    if (cleanIso !== vm.isoPath) p.isoPath = cleanIso
    if (notes.trim() !== vm.notes) p.notes = notes.trim()
    const tagList = tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
    if (tagList.join('|') !== vm.tags.join('|')) p.tags = tagList
    return p
  }, [cpuNum, memNum, diskNum, netMode, newSwitch, iso, notes, tags, vm])

  const dirty = Object.keys(patch).length > 0
  const hasHardwareChange =
    patch.cpuCount !== undefined || patch.memoryMb !== undefined || patch.diskSizeGb !== undefined || patch.network !== undefined || patch.isoPath !== undefined

  const validation = validateConfigUpdate(
    vm,
    {
      cpuCount: Number.isFinite(cpuNum) ? cpuNum : vm.cpuCount,
      memoryMb: Number.isFinite(memNum) ? memNum : vm.memoryMb,
      diskSizeGb: Number.isFinite(diskNum) ? diskNum : vm.diskSizeGb
    },
    host
  )
  if (iso.trim() && !/\.iso$/i.test(iso.trim())) validation.errors.push('Installation media must be an .iso file.')
  const canSave = dirty && validation.errors.length === 0 && !saving && (!hasHardwareChange || off) && Boolean(caps?.ready)

  const pickIso = async (): Promise<void> => {
    const picked = await api.dialog.pickIso()
    if (picked) setIso(picked)
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      const updated = await api.vms.update(vm.id, patch)
      notify('success', 'Settings saved', `"${updated.name}" was updated.`)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  const matchingSwitches = switches.filter((s) => (netMode === 'external' ? s.type === 'External' : s.type === 'Internal'))

  return (
    <div className="config-form">
      {!caps?.ready ? (
        <Notice tone="warn">Hardware settings can be changed when the {caps?.name ?? 'virtualization'} backend is ready.</Notice>
      ) : !off ? (
        <Notice tone="warn" icon="power">
          Power off the virtual machine before you change CPU, memory, disk, network, or ISO settings. Notes and tags can be saved at any
          time.
        </Notice>
      ) : null}

      {error ? <ErrorBanner message={error} /> : null}

      <div className="form-grid">
        <Field label="CPU cores" hint={`Range: 1 to ${readiness?.cpu.logicalProcessors ?? '?'} logical processors`} error={!Number.isInteger(cpuNum) || cpuNum < 1 ? 'Enter a whole number of at least 1.' : null}>
          <input className="input" type="number" min={1} max={readiness?.cpu.logicalProcessors ?? 64} step={1} value={cpu} onChange={(e) => setCpu(e.target.value)} disabled={!off} />
        </Field>
        <Field label="Memory (MB)" hint="Static memory. Range: 512 MB to installed RAM." error={!Number.isInteger(memNum) || memNum < 512 ? 'Enter at least 512 MB.' : null}>
          <input className="input" type="number" min={512} step={256} value={mem} onChange={(e) => setMem(e.target.value)} disabled={!off} />
        </Field>
        <Field
          label="Virtual disk size (GB)"
          hint={`Current size: ${vm.diskSizeGb} GB. VYRON can only expand a virtual disk here. The guest filesystem must also support expansion.`}
          error={Number.isFinite(diskNum) && diskNum < vm.diskSizeGb ? `Cannot be smaller than ${vm.diskSizeGb} GB.` : null}
        >
          <input className="input" type="number" min={vm.diskSizeGb} step={1} value={disk} onChange={(e) => setDisk(e.target.value)} disabled={!off} />
        </Field>
        <Field label="Network mode" hint={NETWORK_MODE_INFO[netMode].short}>
          <select className="input" value={netMode} onChange={(e) => setNetMode(e.target.value as NetworkMode)} disabled={!off}>
            {(Object.keys(NETWORK_MODE_INFO) as NetworkMode[])
              .filter((mode) => caps?.backend !== 'qemu' || mode === 'default-switch' || mode === 'none')
              .map((mode) => (
                <option key={mode} value={mode}>
                  {NETWORK_MODE_INFO[mode].label}
                </option>
              ))}
          </select>
        </Field>
        {netMode === 'external' || netMode === 'internal' ? (
          <Field
            label="Virtual switch"
            hint={
              matchingSwitches.length > 0
                ? `Existing ${netMode === 'external' ? 'External' : 'Internal'} switches on this PC.`
                : `No ${netMode === 'external' ? 'External' : 'Internal'} switch found. Create one in Hyper-V Manager, or type its exact name.`
            }
          >
            {matchingSwitches.length > 0 ? (
              <select className="input" value={switchName} onChange={(e) => setSwitchName(e.target.value)} disabled={!off}>
                <option value="">Select a switch…</option>
                {matchingSwitches.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
                {switchName && !matchingSwitches.some((s) => s.name === switchName) ? <option value={switchName}>{switchName}</option> : null}
              </select>
            ) : (
              <input className="input" value={switchName} onChange={(e) => setSwitchName(e.target.value)} placeholder="Switch name" disabled={!off} />
            )}
          </Field>
        ) : null}
        <Field label="Installation ISO" hint="The ISO is attached as a virtual DVD drive. Clear the field to remove the ISO.">
          <div className="input-row">
            <input className="input" value={iso} onChange={(e) => setIso(e.target.value)} placeholder="No ISO attached" disabled={!off} />
            <Button icon="folder" onClick={() => void pickIso()} disabled={!off}>
              Browse
            </Button>
            {iso ? (
              <Button variant="ghost" icon="x" onClick={() => setIso('')} disabled={!off}>
                Clear
              </Button>
            ) : null}
          </div>
        </Field>
        <Field label="Tags" hint="Separate tags with commas.">
          <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="dev, test, linux" />
        </Field>
        <Field label="Notes">
          <textarea className="input textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes for this VM" />
        </Field>
      </div>

      {switchError ? <div className="field-msg field-msg-err">{switchError}</div> : null}
      {validation.errors.length > 0 ? (
        <Notice tone="err">
          <ul className="plain-list">
            {validation.errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {validation.warnings.length > 0 ? (
        <Notice tone="warn">
          <ul className="plain-list">
            {validation.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Notice>
      ) : null}

      <div className="form-actions">
        <Button variant="primary" icon="check" onClick={() => void save()} disabled={!canSave} busy={saving}>
          Save changes
        </Button>
        {dirty ? <span className="muted">You have unsaved changes.</span> : null}
      </div>
    </div>
  )
}

/* ---------------- Clone & delete ---------------- */

function ManagePanel({ vm, onChanged }: { vm: VirtualMachine; onChanged: () => void }): JSX.Element {
  const { readiness, notify, openVm, prefs } = useApp()
  const caps = readiness?.backend ?? null
  const [cloneName, setCloneName] = useState(`${vm.name}-clone`)
  const [cloning, setCloning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmUnregister, setConfirmUnregister] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportPath, setExportPath] = useState<string | null>(null)
  const off = vm.lastKnownState === 'stopped' || vm.lastKnownState === 'unknown'

  const clone = async (): Promise<void> => {
    setCloning(true)
    setError(null)
    try {
      const cloned = await api.vms.clone(vm.id, cloneName.trim())
      notify('success', 'Virtual machine cloned', `"${cloned.name}" is in the library.`)
      onChanged()
      openVm(cloned.id)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setCloning(false)
    }
  }

  const exportVm = async (): Promise<void> => {
    const folder = await api.dialog.pickFolder()
    if (!folder) return
    setExporting(true)
    setError(null)
    setExportPath(null)
    try {
      const res = await api.vms.exportVm(vm.id, folder)
      setExportPath(res.path)
      notify('success', 'VM exported', `Package saved to ${res.path}`)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setExporting(false)
    }
  }

  const remove = async (deleteFiles: boolean): Promise<void> => {
    setConfirmUnregister(false)
    setConfirmDelete(false)
    setRemoving(true)
    setError(null)
    try {
      const res = await api.vms.remove(vm.id, { unregister: true, deleteFiles })
      notify('success', deleteFiles ? 'Virtual machine deleted' : 'VM registration removed', deleteFiles ? `"${vm.name}" and its files were removed.` : `Files for "${vm.name}" were kept on disk.`)
      void res
      onChanged()
      openVm(null)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setRemoving(false)
    }
  }

  return (
    <div className="manage-panel">
      {error ? <ErrorBanner message={error} /> : null}

      <section className="sub-card">
        <h3 className="sub-title">
          <Icon name="clone" size={17} /> Clone this virtual machine
        </h3>
        <p className="sub-text">
          A clone is a full, independent copy with a new identity and a new virtual disk. The source VM must be powered off. The clone
          is saved in your default VM folder: <code className="code-inline">{prefs.defaultVmFolder}</code>
        </p>
        {!off ? (
          <Notice tone="warn" icon="power">
            Power off "{vm.name}" before you clone it.
          </Notice>
        ) : null}
        {caps && !caps.features.clone ? <Notice tone="warn">This backend does not support cloning.</Notice> : null}
        <div className="inline-form">
          <Field label="Name of the clone">
            <input className="input" value={cloneName} maxLength={63} onChange={(e) => setCloneName(e.target.value)} />
          </Field>
          <Button variant="primary" icon="clone" onClick={() => void clone()} busy={cloning} disabled={!off || !cloneName.trim() || !caps?.ready}>
            Clone VM
          </Button>
        </div>
      </section>

      <section className="sub-card">
        <h3 className="sub-title">
          <Icon name="export" size={17} /> Export VM package
        </h3>
        <p className="sub-text">
          Exports the VM configuration and its virtual disks to a folder, so you can import the VM later or on another Windows PC with
          VYRON. The VM must be powered off. This is a full export, not a backup of the guest data inside the disks.
        </p>
        {!off ? (
          <Notice tone="warn" icon="power">
            Power off "{vm.name}" before you export it.
          </Notice>
        ) : null}
        {caps && !caps.features.exportImport ? <Notice tone="warn">This backend does not support VM export.</Notice> : null}
        {exportPath ? (
          <Notice tone="ok">
            <div>
              Exported to <code className="code-inline">{exportPath}</code>
            </div>
            <CopyButton text={exportPath} label="Copy path" />
          </Notice>
        ) : null}
        <div className="form-actions">
          <Button icon="export" onClick={() => void exportVm()} busy={exporting} disabled={!off || !caps?.ready}>
            Export to folder…
          </Button>
        </div>
      </section>

      <section className="sub-card sub-card-danger">
        <h3 className="sub-title">
          <Icon name="trash" size={17} /> Remove or delete
        </h3>
        <Notice tone="warn">
          Checkpoints for this VM are deleted with the VM. They are not a backup. Make sure you have a copy of files you need before you
          continue.
        </Notice>
        <div className="danger-actions">
          <div className="danger-action">
            <div>
              <strong>Remove registration only</strong>
              <p className="sub-text">Removes the VM from VYRON and from the backend. The disk and configuration files stay on disk.</p>
              <code className="code-inline">{vm.vmPath}</code>
            </div>
            <Button icon="x" onClick={() => setConfirmUnregister(true)} busy={removing} disabled={!caps?.ready}>
              Remove registration
            </Button>
          </div>
          <div className="danger-action danger-action-strong">
            <div>
              <strong>Delete the VM and all files</strong>
              <p className="sub-text">Removes the registration and permanently deletes the VM folder and the virtual disk. This cannot be undone.</p>
              <code className="code-inline">{vm.diskPath}</code>
            </div>
            <Button variant="danger" icon="trash" onClick={() => setConfirmDelete(true)} busy={removing}>
              Delete VM and files
            </Button>
          </div>
        </div>
      </section>

      {confirmUnregister ? (
        <ConfirmDialog
          title={`Remove "${vm.name}" from the backend?`}
          danger
          confirmLabel="Remove registration"
          onCancel={() => setConfirmUnregister(false)}
          onConfirm={() => void remove(false)}
        >
          <p>The virtual machine is removed from the backend and from the VYRON library. Its files stay in:</p>
          <p>
            <code className="code-inline">{vm.vmPath}</code>
          </p>
          <p>Any checkpoints for this VM are deleted. To use the VM again, you must import its folder or package later.</p>
        </ConfirmDialog>
      ) : null}

      {confirmDelete ? (
        <ConfirmDialog
          title={`Delete "${vm.name}" and all files?`}
          danger
          confirmLabel="Delete permanently"
          requireText={vm.name}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void remove(true)}
        >
          <p>This permanently deletes the virtual machine, all checkpoints, the virtual disk, and the VM configuration files:</p>
          <p>
            <code className="code-inline">{vm.vmPath}</code>
          </p>
          <p>
            <code className="code-inline">{vm.diskPath}</code>
          </p>
          <p>This cannot be undone.</p>
        </ConfirmDialog>
      ) : null}
    </div>
  )
}

import { useState } from 'react'
import type { VirtualMachine } from '@shared/types'
import { useApp } from '../state/AppState'
import { validateVmName } from '@shared/validate'
import { Badge, Button, ConfirmDialog, EmptyState, ErrorBanner, Field, Notice, SectionCard, StatusPill } from '../components/ui'
import { Icon } from '../components/Icon'
import { api, errorText, formatDate, timeAgo } from '../api'

function joinWin(a: string, b: string): string {
  return a.replace(/[\\/]+$/, '') + '\\' + b
}

function safeStem(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/, '')
  return cleaned || 'Sandbox'
}

export function SandboxPage(): JSX.Element {
  const { vms, prefs, readiness, notify, navigate, openVm, refreshVms } = useApp()
  const caps = readiness?.backend ?? null
  const ready = Boolean(caps?.ready)
  const backendName = caps?.name ?? 'virtualization'
  const isQemu = caps?.backend === 'qemu'
  const sandboxes = vms.filter((v) => v.isDisposable)

  const [name, setName] = useState('')
  const [isoPath, setIsoPath] = useState<string | null>(null)
  const [expiryHours, setExpiryHours] = useState('24')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [toReset, setToReset] = useState<VirtualMachine | null>(null)

  const nameError = name.trim() ? validateVmName(name, vms) : null
  const canCreate = ready && name.trim().length > 0 && !nameError && !creating

  const pickIso = async (): Promise<void> => {
    const picked = await api.dialog.pickIso()
    if (picked) setIsoPath(picked)
  }

  const createSandbox = async (): Promise<void> => {
    if (!canCreate) return
    setCreating(true)
    setFormError(null)
    const stem = safeStem(name)
    const vmPath = joinWin(prefs.defaultVmFolder, stem)
    const hours = Number(expiryHours)
    try {
      const created = await api.vms.create({
        name: name.trim(),
        vmPath,
        diskPath: joinWin(vmPath, `${stem}${isQemu ? '.qcow2' : '.vhdx'}`),
        useExistingDisk: false,
        diskSizeGb: prefs.vmDefaults.diskSizeGb,
        diskFormat: prefs.vmDefaults.diskFormat,
        isoPath,
        guestOsFamily: prefs.vmDefaults.guestOsFamily,
        guestOsLabel: prefs.vmDefaults.guestOsLabel,
        guestOsVersion: '',
        cpuCount: prefs.vmDefaults.cpuCount,
        memoryMb: prefs.vmDefaults.memoryMb,
        network: {
          mode: isQemu && prefs.vmDefaults.networkMode !== 'none' ? 'default-switch' : prefs.vmDefaults.networkMode,
          switchName: prefs.vmDefaults.networkMode === 'default-switch' ? 'Default Switch' : ''
        },
        isDisposable: true,
        expiresAt: Number.isFinite(hours) && hours > 0 ? new Date(Date.now() + hours * 3600 * 1000).toISOString() : null,
        tags: ['sandbox'],
        notes: 'Disposable developer sandbox created by VYRON.',
        startAfterCreate: false
      })
      setName('')
      setIsoPath(null)
      notify('success', 'Sandbox created', `"${created.name}" is ready. Install the guest, then set a baseline before you reset.`)
      void refreshVms()
    } catch (err) {
      setFormError(errorText(err))
    } finally {
      setCreating(false)
    }
  }

  const setBaseline = async (vm: VirtualMachine): Promise<void> => {
    setBusyId(vm.id)
    try {
      await api.vms.setBaseline(vm.id)
      notify('success', 'Baseline set', `"${vm.name}" can now be reset to this state.`)
      void refreshVms()
    } catch (err) {
      notify('error', 'Could not set the baseline', errorText(err))
    } finally {
      setBusyId(null)
    }
  }

  const resetSandbox = async (): Promise<void> => {
    if (!toReset) return
    const vm = toReset
    setToReset(null)
    setBusyId(vm.id)
    try {
      const updated = await api.vms.resetSandbox(vm.id)
      notify('success', 'Sandbox reset', `"${vm.name}" is back at its baseline and powered off.`)
      void updated
      void refreshVms()
    } catch (err) {
      notify('error', 'Could not reset the sandbox', errorText(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Developer Sandbox</h1>
          <p className="page-sub">Disposable environments for tests, builds, and experiments. Reset them to a clean baseline at any time.</p>
        </div>
      </header>

      {caps && !caps.ready ? (
        <Notice tone="warn">
          <strong>Limited mode.</strong> {caps.reasons[0] ?? 'The backend is not ready.'} You can see saved sandboxes, but you cannot
          create or reset them yet.{' '}
          <button type="button" className="link-btn" onClick={() => navigate('help')}>
            Open Help &amp; Diagnostics
          </button>
        </Notice>
      ) : null}

      <div className="two-col two-col-wide">
        <SectionCard title="New sandbox" subtitle="Uses your VM defaults from Settings.">
          {formError ? <ErrorBanner message={formError} /> : null}
          <div className="form-stack">
            <Field label="Sandbox name" htmlFor="sandbox-name" hint="Shown in the library with a Sandbox label." error={nameError}>
              <input id="sandbox-name" className="input" value={name} maxLength={63} onChange={(e) => setName(e.target.value)} placeholder="Example: Test build 42" />
            </Field>
            <Field label="Installation ISO (optional)" hint="Attach an ISO now or later in the VM settings.">
              <div className="input-row">
                <input className="input" value={isoPath ?? ''} readOnly placeholder="No ISO selected" />
                <Button icon="folder" onClick={() => void pickIso()}>
                  Browse
                </Button>
                {isoPath ? (
                  <Button variant="ghost" icon="x" onClick={() => setIsoPath(null)}>
                    Clear
                  </Button>
                ) : null}
              </div>
            </Field>
            <Field label="Expiry (hours from now)" hint="VYRON never deletes the sandbox automatically. When it passes the expiry date, VYRON asks you to confirm the cleanup.">
              <input className="input input-narrow" type="number" min={0} step={1} value={expiryHours} onChange={(e) => setExpiryHours(e.target.value)} />
            </Field>
            <div className="sandbox-defaults">
              <Icon name="cpu" size={14} /> {prefs.vmDefaults.cpuCount} vCPU
              <Icon name="memory" size={14} /> {prefs.vmDefaults.memoryMb} MB RAM
              <Icon name="disk" size={14} /> {prefs.vmDefaults.diskSizeGb} GB {prefs.vmDefaults.diskFormat}
            </div>
            <div className="form-actions">
              <Button variant="primary" icon="sandbox" onClick={() => void createSandbox()} busy={creating} disabled={!canCreate}>
                Create sandbox
              </Button>
              {!ready ? <span className="muted">Needs a ready {backendName} backend.</span> : null}
            </div>
          </div>
        </SectionCard>

        <SectionCard title="How sandbox reset works" subtitle="A clear, safe workflow.">
          <ol className="steps-list">
            <li>
              <strong>Create a sandbox.</strong> VYRON marks it as disposable so it is easy to identify.
            </li>
            <li>
              <strong>Install and prepare the guest.</strong> Install the OS and the tools you need.
            </li>
            <li>
              <strong>Set the baseline.</strong> VYRON creates a checkpoint named "VYRON Baseline".
            </li>
            <li>
              <strong>Work freely.</strong> Break things, run tests, install packages.
            </li>
            <li>
              <strong>Reset to baseline.</strong> VYRON restores the checkpoint and powers off the sandbox. Everything after the baseline is discarded.
            </li>
          </ol>
          <Notice tone="warn">VYRON never deletes a normal VM. Sandbox expiry only adds a reminder that you must confirm.</Notice>
        </SectionCard>
      </div>

      <SectionCard title={`Sandboxes (${sandboxes.length})`} subtitle="Disposable virtual machines only.">
        {sandboxes.length === 0 ? (
          <EmptyState icon="sandbox" title="No sandboxes yet" text="Create a sandbox with the form above. It uses your default CPU, memory, and disk settings." />
        ) : (
          <div className="sandbox-list">
            {sandboxes.map((vm) => {
              const expired = vm.expiresAt ? new Date(vm.expiresAt).getTime() < Date.now() : false
              const notInBackend = vm.lastKnownState === 'unknown'
              const vmBusy = busyId === vm.id
              return (
                <article key={vm.id} className={`sandbox-card ${expired ? 'sandbox-expired' : ''}`}>
                  <div className="sandbox-head">
                    <div className="vm-card-title">
                      <span className="vm-icon">
                        <Icon name="sandbox" size={18} />
                      </span>
                      <div>
                        <div className="vm-name">{vm.name}</div>
                        <div className="vm-sub">
                          {vm.guestOsLabel} {vm.guestOsVersion} · {vm.cpuCount} vCPU · {vm.memoryMb} MB RAM · {vm.diskSizeGb} GB
                        </div>
                      </div>
                    </div>
                    <div className="sandbox-badges">
                      <Badge tone="accent">Sandbox</Badge>
                      <StatusPill state={vm.lastKnownState} />
                    </div>
                  </div>
                  <div className="sandbox-meta">
                    <span>
                      <Icon name="clock" size={13} />{' '}
                      {vm.expiresAt ? (
                        expired ? (
                          <span className="text-warn">Expired {timeAgo(vm.expiresAt)} — confirm cleanup</span>
                        ) : (
                          `Expires ${formatDate(vm.expiresAt)}`
                        )
                      ) : (
                        'No expiry date'
                      )}
                    </span>
                    <span>Changed {timeAgo(vm.updatedAt)}</span>
                  </div>
                  {notInBackend ? <Notice tone="warn">VYRON did not find this sandbox in the backend. Refresh the library to check its state again.</Notice> : null}
                  {expired ? (
                    <Notice tone="warn">
                      This sandbox passed its expiry date. VYRON did not delete it. Open the sandbox to delete it yourself, or keep working.
                    </Notice>
                  ) : null}
                  <div className="sandbox-actions">
                    <Button size="sm" variant="primary" icon="restart" onClick={() => setToReset(vm)} busy={vmBusy} disabled={!ready || notInBackend}>
                      Reset to baseline
                    </Button>
                    <Button size="sm" icon="snapshots" onClick={() => void setBaseline(vm)} busy={vmBusy} disabled={!ready || notInBackend} title="Create or keep a checkpoint named VYRON Baseline from the current state">
                      Set baseline
                    </Button>
                    <Button size="sm" icon="edit" onClick={() => openVm(vm.id)}>
                      Open details
                    </Button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </SectionCard>

      {toReset ? (
        <ConfirmDialog
          title={`Reset "${toReset.name}" to its baseline?`}
          danger
          confirmLabel="Reset sandbox"
          onCancel={() => setToReset(null)}
          onConfirm={() => void resetSandbox()}
        >
          <p>The sandbox is restored to the "VYRON Baseline" checkpoint. Everything saved in the guest after the baseline is discarded.</p>
          <p>If the sandbox is running, VYRON powers it off first. The sandbox stays in your library, powered off.</p>
          {!ready ? <p>This action needs a ready {backendName} backend.</p> : null}
        </ConfirmDialog>
      ) : null}
    </div>
  )
}

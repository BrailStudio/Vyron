import { useState } from 'react'
import { useApp } from '../state/AppState'
import { Button, ErrorBanner, Notice, SectionCard } from '../components/ui'
import { Icon } from '../components/Icon'
import { api, errorText, formatBytes, formatDate } from '../api'

const FEATURES: { label: string; value: 'yes' | 'no' | 'partial'; note: string }[] = [
  { label: 'Create VM from a user-provided ISO', value: 'yes', note: 'VYRON attaches the ISO as a virtual DVD drive and sets CD first in the boot order.' },
  { label: 'Start, shut down, power off, restart', value: 'yes', note: 'Graceful shut down depends on integration services in the guest OS.' },
  { label: 'Pause and resume', value: 'yes', note: 'Supported for running VMs.' },
  { label: 'Edit CPU, memory, disk, network', value: 'yes', note: 'Only while the VM is powered off. Virtual disks can be expanded, not shrunk.' },
  { label: 'Checkpoints', value: 'yes', note: 'Not a backup. Checkpoints share the virtual disk with the VM.' },
  { label: 'Clone', value: 'yes', note: 'Full copy with a new identity. The source VM must be powered off.' },
  { label: 'Use an existing virtual disk', value: 'yes', note: 'Attaches an existing .vhdx or .vhd in place when you create a VM.' },
  { label: 'Export and import VM packages', value: 'yes', note: 'Export-VM and Import-VM. Export needs a powered-off VM. Import copies or registers in place.' },
  { label: 'VM console', value: 'partial', note: 'Uses vmconnect.exe from Hyper-V Management Tools. Windowed and full-screen follow VM Connect.' },
  { label: 'Shared folders', value: 'no', note: 'The Hyper-V backend does not provide this. Controls stay disabled.' },
  { label: 'Clipboard sharing', value: 'no', note: 'The Hyper-V backend does not provide this through VYRON.' },
  { label: 'Drag and drop files', value: 'no', note: 'The Hyper-V backend does not provide this through VYRON.' },
  { label: 'Seamless (coherence) mode', value: 'no', note: 'The Hyper-V backend does not provide this.' }
]

const REQUIREMENTS: { item: string; need: string; why: string }[] = [
  { item: 'Windows version', need: '64-bit Windows 11 (recommended) or Windows 10', why: 'VYRON runs on Windows desktop editions. Windows 10 support depends on the Hyper-V support matrix.' },
  { item: 'Windows edition', need: 'Pro, Enterprise, or Education', why: 'Windows Home does not include Hyper-V.' },
  { item: 'CPU', need: 'Intel VT-x or AMD-V enabled in BIOS/UEFI, with SLAT', why: 'Hyper-V needs hardware virtualization.' },
  { item: 'Memory', need: '4 GB minimum, 8 GB or more recommended', why: 'The host and the guest share physical RAM.' },
  { item: 'Disk space', need: '30 GB or more free', why: 'Virtual disks grow as the guest OS and files are added.' },
  { item: 'Windows feature', need: 'Hyper-V and Hyper-V Management Tools', why: 'These provide the backend cmdlets and the VM Connect console.' },
  { item: 'Permission', need: 'Administrator permission for VM operations', why: 'Hyper-V creates and changes VMs through Windows with elevated rights. VYRON keeps the app itself least-privilege and shows a UAC prompt when needed.' }
]

export function HelpPage(): JSX.Element {
  const { readiness, readinessError, refreshing, refreshReadiness, navigate } = useApp()
  const caps = readiness?.backend ?? null
  const [exporting, setExporting] = useState(false)
  const [exportInfo, setExportInfo] = useState<{ path: string; bytes: number } | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  const exportDiagnostics = async (): Promise<void> => {
    setExporting(true)
    setExportError(null)
    try {
      const res = await api.diagnostics.export()
      if (res) setExportInfo(res)
    } catch (err) {
      setExportError(errorText(err))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Help &amp; Diagnostics</h1>
          <p className="page-sub">Requirements, compatibility, troubleshooting, and a local diagnostics export.</p>
        </div>
        <div className="page-head-actions">
          <Button icon="export" onClick={() => void exportDiagnostics()} busy={exporting}>
            Export diagnostics
          </Button>
          <Button variant="primary" icon="refresh" onClick={() => void refreshReadiness()} busy={refreshing}>
            Check again
          </Button>
        </div>
      </header>

      {exportError ? <ErrorBanner message={exportError} onRetry={() => void exportDiagnostics()} /> : null}
      {exportInfo ? (
        <Notice tone="ok">
          Diagnostics exported ({formatBytes(exportInfo.bytes)}) to <code className="code-inline">{exportInfo.path}</code>. The file stays on
          this PC.
        </Notice>
      ) : null}
      {readinessError ? <ErrorBanner message={readinessError} onRetry={() => void refreshReadiness()} /> : null}

      {readiness ? (
        <SectionCard
          title="Readiness checks"
          subtitle={`Last checked ${formatDate(readiness.generatedAt)}. Each check uses real data from this PC.`}
        >
          <ul className="check-list">
            {readiness.checks.map((c) => {
              const icon = c.status === 'pass' ? 'check' : c.status === 'info' ? 'info' : c.status === 'warn' ? 'warning' : 'x'
              return (
                <li key={c.id} className={`check-row check-row-${c.status}`}>
                  <span className={`check-icon check-${c.status}`}>
                    <Icon name={icon} size={13} />
                  </span>
                  <div className="check-text">
                    <div className="check-label">{c.label}</div>
                    <div className="check-detail">{c.detail}</div>
                    {c.action ? <div className="check-action">{c.action}</div> : null}
                  </div>
                </li>
              )
            })}
          </ul>
        </SectionCard>
      ) : (
        <SectionCard>
          <div className="mini-empty">
            <Icon name="refresh" size={20} />
            <p>Running readiness checks…</p>
          </div>
        </SectionCard>
      )}

      {readiness ? (
        <SectionCard title="This PC" subtitle="Values reported by Windows.">
          <div className="info-grid">
            <div>
              <span className="detail-k">Operating system</span>
              <span className="info-strong">{readiness.os.caption}</span>
            </div>
            <div>
              <span className="detail-k">Version / build</span>
              <span className="info-strong">
                {readiness.os.version} (build {readiness.os.build})
              </span>
            </div>
            <div>
              <span className="detail-k">Architecture</span>
              <span className="info-strong">{readiness.os.architecture}</span>
            </div>
            <div>
              <span className="detail-k">CPU</span>
              <span className="info-strong">{readiness.cpu.name}</span>
            </div>
            <div>
              <span className="detail-k">Logical processors</span>
              <span className="info-strong">{readiness.cpu.logicalProcessors}</span>
            </div>
            <div>
              <span className="detail-k">Memory</span>
              <span className="info-strong">
                {Math.round(readiness.memory.totalMb / 1024)} GB total, {Math.round(readiness.memory.freeMb / 1024)} GB free
              </span>
            </div>
            <div>
              <span className="detail-k">Disk {readiness.disk.drive}</span>
              <span className="info-strong">
                {readiness.disk.freeGb} GB free of {readiness.disk.totalGb} GB
              </span>
            </div>
            <div>
              <span className="detail-k">VYRON data folder</span>
              <code className="code-inline">{readiness.dataFolder}</code>
            </div>
            <div>
              <span className="detail-k">Backend</span>
              <span className="info-strong">
                Hyper-V — {caps?.ready ? 'ready' : 'not ready'}
              </span>
            </div>
          </div>
          {caps && !caps.ready ? (
            <Notice tone="warn">
              <strong>VYRON is in limited mode.</strong> You can browse saved VM details, but real VM operations need the backend.{' '}
              <button type="button" className="link-btn" onClick={() => navigate('settings')}>
                Open Virtualization settings
              </button>
            </Notice>
          ) : null}
        </SectionCard>
      ) : null}

      <SectionCard title="System requirements" subtitle="What VYRON and the Hyper-V backend need.">
        <table className="matrix-table">
          <thead>
            <tr>
              <th>Requirement</th>
              <th>Needed</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {REQUIREMENTS.map((r) => (
              <tr key={r.item}>
                <td>{r.item}</td>
                <td>{r.need}</td>
                <td className="muted">{r.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </SectionCard>

      <SectionCard title="Backend capability matrix" subtitle="VYRON shows unsupported features as unavailable. It does not fake them.">
        <table className="matrix-table">
          <thead>
            <tr>
              <th>Feature</th>
              <th>Hyper-V</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {FEATURES.map((f) => (
              <tr key={f.label}>
                <td>{f.label}</td>
                <td>
                  <span className={`cap-pill ${f.value === 'yes' ? 'cap-yes' : f.value === 'no' ? 'cap-no' : 'cap-partial'}`}>
                    <Icon name={f.value === 'yes' ? 'check' : f.value === 'no' ? 'x' : 'info'} size={13} /> {f.value === 'yes' ? 'Yes' : f.value === 'no' ? 'No' : 'Partial'}
                  </span>
                </td>
                <td className="muted">{f.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Notice tone="info">
          Shared folders, clipboard sharing, drag and drop, and seamless mode need guest integration that the Hyper-V backend does not
          provide through VYRON. VYRON does not grant broad host filesystem access to guests.
        </Notice>
      </SectionCard>

      <SectionCard title="Troubleshooting" subtitle="Common problems and exact steps.">
        <div className="help-list">
          <details className="help-item" open>
            <summary>Hyper-V is not ready or is turned off</summary>
            <div className="help-body">
              <ol className="steps-list">
                <li>Open Start, search for "Turn Windows features on or off", and open it.</li>
                <li>Tick "Hyper-V" and "Hyper-V Management Tools", then select OK.</li>
                <li>Restart Windows. The hypervisor starts only after a restart.</li>
                <li>Open VYRON and select "Check again".</li>
              </ol>
              <p>Windows Home does not include Hyper-V. Use Windows 11 Pro, Enterprise, or Education for the Hyper-V backend.</p>
              <p>VYRON does not change Windows features or firmware settings silently. Any change is made by you, with full control.</p>
            </div>
          </details>
          <details className="help-item">
            <summary>CPU virtualization is disabled in the firmware</summary>
            <div className="help-body">
              <p>Restart the PC, open BIOS/UEFI settings (usually F2, F10, or Del at startup), and turn on "Intel Virtualization Technology (VT-x)" or "AMD SVM Mode". Save and restart.</p>
              <p>Then select "Check again".</p>
            </div>
          </details>
          <details className="help-item">
            <summary>The console does not open</summary>
            <div className="help-body">
              <p>The console uses Windows VM Connect (vmconnect.exe). Start the VM first. If vmconnect.exe is missing, turn on "Hyper-V Management Tools" in Windows features.</p>
              <p>Inside the console, click the window to send input to the guest. Press Ctrl+Alt+End or use the VM Connect toolbar to release the keyboard and mouse.</p>
            </div>
          </details>
          <details className="help-item">
            <summary>"Shut down" fails or the VM is not responding</summary>
            <div className="help-body">
              <p>A graceful shut down needs integration services in the guest OS. If the guest is still booting, has no integration services, or is frozen, shut down fails.</p>
              <p>Use "Power off" only when you accept that unsaved guest data can be lost. VYRON explains this in the confirmation dialog.</p>
            </div>
          </details>
          <details className="help-item">
            <summary>Network switch not found</summary>
            <div className="help-body">
              <p>"Default Switch" is created by Hyper-V. If it is missing, open Hyper-V Manager and create it, or choose another network mode.</p>
              <p>External (bridged) and Internal (host-only) switches are created and managed in Hyper-V Manager. VYRON lists the existing switches and connects the VM to the one you select.</p>
            </div>
          </details>
          <details className="help-item">
            <summary>A VM shows "Not found in Hyper-V"</summary>
            <div className="help-body">
              <p>The VM might have been renamed or removed in Hyper-V Manager, or Hyper-V is not running. Open the Virtual Machines page and select "Refresh states".</p>
              <p>VYRON keeps your library entry so notes and tags are not lost. Use "Remove registration" in the VM details to clean it up.</p>
            </div>
          </details>
          <details className="help-item">
            <summary>Windows shows a UAC prompt for each VM operation</summary>
            <div className="help-body">
              <p>Hyper-V operations need administrator permission. VYRON runs as a standard app and asks Windows for elevation for each operation that needs it. This keeps VYRON least-privilege.</p>
              <p>If you do not want repeated prompts, start VYRON with "Run as administrator". VYRON shows the current permission state on the Virtualization settings page.</p>
            </div>
          </details>
          <details className="help-item">
            <summary>Checkpoints and backups</summary>
            <div className="help-body">
              <p>Checkpoints are for quick rollbacks. They are not a backup: they share the virtual disk with the running VM. If the disk fails or you delete the VM, its checkpoints are gone.</p>
              <p>Keep independent copies of important VM files.</p>
            </div>
          </details>
        </div>
      </SectionCard>
    </div>
  )
}

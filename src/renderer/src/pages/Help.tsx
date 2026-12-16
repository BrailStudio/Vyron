import { useState } from 'react'
import { useApp } from '../state/AppState'
import { Button, ErrorBanner, Notice, SectionCard } from '../components/ui'
import { Icon } from '../components/Icon'
import { api, errorText, formatBytes, formatDate } from '../api'

type CapValue = 'yes' | 'no' | 'partial'

const FEATURES: { label: string; hyperv: CapValue; qemu: CapValue; note: string }[] = [
  { label: 'Create VM from a user-provided ISO', hyperv: 'yes', qemu: 'yes', note: 'VYRON attaches the ISO as a virtual DVD drive and boots from it.' },
  { label: 'Start, shut down, power off, restart', hyperv: 'yes', qemu: 'yes', note: 'Graceful shut down depends on the guest OS.' },
  { label: 'Pause and resume', hyperv: 'yes', qemu: 'yes', note: 'Supported for running VMs.' },
  { label: 'Edit CPU, memory, disk, network', hyperv: 'yes', qemu: 'yes', note: 'Only while the VM is powered off. Virtual disks can be expanded, not shrunk.' },
  { label: 'Checkpoints', hyperv: 'yes', qemu: 'partial', note: 'Not a backup. QEMU checkpoints need a qcow2 disk and the VM off to restore or delete.' },
  { label: 'Clone', hyperv: 'yes', qemu: 'yes', note: 'Full copy with a new identity. The source VM must be powered off.' },
  { label: 'Use an existing virtual disk', hyperv: 'yes', qemu: 'yes', note: 'Hyper-V uses .vhdx and .vhd. QEMU also uses .qcow2, .qcow, .img, and .raw.' },
  { label: 'Export and import VM packages', hyperv: 'yes', qemu: 'yes', note: 'Export needs a powered-off VM. Each backend imports its own packages.' },
  { label: 'Network modes', hyperv: 'yes', qemu: 'partial', note: 'QEMU supports Default Switch (NAT) and Not connected. External and Internal switches need Hyper-V.' },
  { label: 'VM console', hyperv: 'partial', qemu: 'partial', note: 'Hyper-V uses vmconnect.exe. QEMU opens its own window when the VM starts.' },
  { label: 'Shared folders', hyperv: 'no', qemu: 'no', note: 'Neither backend provides this. Controls stay disabled.' },
  { label: 'Clipboard sharing', hyperv: 'no', qemu: 'no', note: 'Neither backend provides this through VYRON.' },
  { label: 'Drag and drop files', hyperv: 'no', qemu: 'no', note: 'Neither backend provides this through VYRON.' },
  { label: 'Seamless (coherence) mode', hyperv: 'no', qemu: 'no', note: 'Neither backend provides this.' }
]

const REQUIREMENTS: { item: string; need: string; why: string }[] = [
  { item: 'Windows version', need: '64-bit Windows 11 (recommended) or Windows 10', why: 'VYRON runs on Windows desktop editions.' },
  { item: 'Windows edition', need: 'Any edition, including Home', why: 'Pro, Enterprise, and Education use Hyper-V. Home uses QEMU with WHPX.' },
  { item: 'CPU', need: 'Intel VT-x or AMD-V enabled in BIOS/UEFI', why: 'Both backends need hardware virtualization. Hyper-V also needs SLAT.' },
  { item: 'Windows feature (Hyper-V)', need: 'Hyper-V and Hyper-V Management Tools', why: 'Pro, Enterprise, or Education only. Provides the backend cmdlets and VM Connect.' },
  { item: 'Windows feature (QEMU)', need: 'Windows Hypervisor Platform (WHPX)', why: 'Available on Windows 11 Home and Pro. QEMU uses it for hardware acceleration.' },
  { item: 'QEMU backend files', need: 'QEMU for Windows (qemu-system-x86_64.exe)', why: 'QEMU runs the VMs on Home. VYRON finds it in Program Files, on PATH, or through the VYRON_QEMU_PATH variable.' },
  { item: 'Memory', need: '4 GB minimum, 8 GB or more recommended', why: 'The host and the guest share physical RAM.' },
  { item: 'Disk space', need: '30 GB or more free', why: 'Virtual disks grow as the guest OS and files are added.' },
  { item: 'Permission', need: 'Administrator permission for Hyper-V only', why: 'Hyper-V needs UAC elevation for each VM operation. QEMU with user-mode networking does not.' }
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
                {caps?.name ?? 'Hyper-V'} — {caps?.ready ? 'ready' : 'not ready'}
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

      <SectionCard title="System requirements" subtitle="What VYRON needs. Hyper-V and QEMU are two backends; VYRON picks the one that is ready.">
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
              <th>QEMU</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {FEATURES.map((f) => (
              <tr key={f.label}>
                <td>{f.label}</td>
                {([f.hyperv, f.qemu] as CapValue[]).map((value, i) => (
                  <td key={i}>
                    <span className={`cap-pill ${value === 'yes' ? 'cap-yes' : value === 'no' ? 'cap-no' : 'cap-partial'}`}>
                      <Icon name={value === 'yes' ? 'check' : value === 'no' ? 'x' : 'info'} size={13} /> {value === 'yes' ? 'Yes' : value === 'no' ? 'No' : 'Partial'}
                    </span>
                  </td>
                ))}
                <td className="muted">{f.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Notice tone="info">
          Shared folders, clipboard sharing, drag and drop, and seamless mode need guest integration that neither backend provides through
          VYRON. VYRON does not grant broad host filesystem access to guests.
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
              <p>Windows 11 Home does not include Hyper-V. On Home, VYRON uses the QEMU backend with WHPX instead. See the next help item.</p>
              <p>VYRON does not change Windows features or firmware settings silently. Any change is made by you, with full control.</p>
            </div>
          </details>
          <details className="help-item" open>
            <summary>Windows 11 Home: use the QEMU backend (WHPX)</summary>
            <div className="help-body">
              <ol className="steps-list">
                <li>Open Start, search for "Turn Windows features on or off", and open it.</li>
                <li>Tick "Windows Hypervisor Platform". Do not tick "Hyper-V" (Home does not have it). Select OK.</li>
                <li>Restart Windows. The hypervisor starts only after a restart.</li>
                <li>
                  Install QEMU for Windows from <code className="code-inline">qemu.org/download/#windows</code> so that
                  <code className="code-inline">qemu-system-x86_64.exe</code> is in <code className="code-inline">C:\Program Files\qemu</code> or
                  on your PATH. If QEMU is in another folder, set the <code className="code-inline">VYRON_QEMU_PATH</code> environment
                  variable to the full path of <code className="code-inline">qemu-system-x86_64.exe</code>.
                </li>
                <li>Open VYRON and select "Check again". The sidebar shows "QEMU ready" when it works.</li>
              </ol>
              <p>
                QEMU VMs use qcow2 disks and open their own window when started. VYRON controls them (start, shut down, pause, restart,
                checkpoints) through QEMU's local control channel. Only Default Switch (NAT) and Not connected network modes are available.
              </p>
              <p>If QEMU exits as soon as a VM starts, check the qemu.log file in the VM folder. A common cause is that WHPX is not active until after a restart.</p>
            </div>
          </details>
          <details className="help-item">
            <summary>QEMU: checkpoints need a qcow2 disk and a powered-off VM to restore or delete</summary>
            <div className="help-body">
              <p>
                VYRON saves QEMU checkpoints inside the qcow2 disk file. You can create a checkpoint while the VM runs, but you must power
                off the VM before you restore or delete one. VMs that use an existing .vhdx, .vhd, .img, or .raw disk cannot have checkpoints.
              </p>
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
              <p>On Hyper-V, the console uses Windows VM Connect (vmconnect.exe). Start the VM first. If vmconnect.exe is missing, turn on "Hyper-V Management Tools" in Windows features.</p>
              <p>On QEMU, VYRON has no separate console button: QEMU opens its own window when the VM starts. If the window is closed, the VM keeps running. Use Power off in VYRON to stop it.</p>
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
            <summary>A VM shows "Not found in backend"</summary>
            <div className="help-body">
              <p>The VM might have been renamed or removed outside VYRON, or the backend is not running. Open the Virtual Machines page and select "Refresh states".</p>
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

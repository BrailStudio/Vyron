import { useEffect, useMemo, useState } from 'react'
import type { CreateVmSpec, DiskFormat, GuestOsFamily, NetworkMode, VirtualMachine } from '@shared/types'
import { GUEST_OS_CATALOG, NETWORK_MODE_INFO, detectGuestOsFromIso } from '@shared/defaults'
import { validateCreateSpec, validateFolderPath, validateVmName } from '@shared/validate'
import { Button, ErrorBanner, Field, Notice, ProgressBar, SectionCard, Toggle } from '../components/ui'
import { Icon } from '../components/Icon'
import { useApp } from '../state/AppState'
import { api, errorText } from '../api'

const STEPS = [
  { id: 'basics', title: 'Name & location' },
  { id: 'source', title: 'Installation source' },
  { id: 'guest', title: 'Guest OS' },
  { id: 'backend', title: 'Backend' },
  { id: 'compute', title: 'CPU & memory' },
  { id: 'storage', title: 'Virtual disk' },
  { id: 'network', title: 'Network' },
  { id: 'review', title: 'Review & create' }
] as const

function joinWin(a: string, b: string): string {
  return a.replace(/[\\/]+$/, '') + '\\' + b
}

function safeStem(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/, '')
  return cleaned || 'VM'
}

export function CreateVmPage(): JSX.Element {
  const { prefs, vms, readiness, notify, progress, setProgress, refreshVms, openVm, navigate, updatePrefs, refreshReadiness } = useApp()
  const caps = readiness?.backend ?? null
  const backendName = caps?.name ?? 'Virtualization'
  const isQemu = caps?.backend === 'qemu'
  const diskExt = isQemu ? '.qcow2' : '.vhdx'
  const networkModes = (Object.keys(NETWORK_MODE_INFO) as NetworkMode[]).filter((m) => !isQemu || m === 'default-switch' || m === 'none')
  const defaults = prefs.vmDefaults

  const [step, setStep] = useState(0)
  const [advanced, setAdvanced] = useState(false)
  const [name, setName] = useState('')
  const [folderRoot, setFolderRoot] = useState(prefs.defaultVmFolder)
  const [diskOverride, setDiskOverride] = useState<string | null>(null)
  const [isoPath, setIsoPath] = useState<string | null>(null)
  const [osLabel, setOsLabel] = useState(defaults.guestOsLabel)
  const [osFamily, setOsFamily] = useState<GuestOsFamily>(defaults.guestOsFamily)
  const [osVersion, setOsVersion] = useState('')
  const [cpu, setCpu] = useState(String(defaults.cpuCount))
  const [memory, setMemory] = useState(String(defaults.memoryMb))
  const [diskSize, setDiskSize] = useState(String(defaults.diskSizeGb))
  const [diskFormat, setDiskFormat] = useState<DiskFormat>(defaults.diskFormat)
  const [useExistingDisk, setUseExistingDisk] = useState(false)
  const [existingDiskPath, setExistingDiskPath] = useState('')
  const [netMode, setNetMode] = useState<NetworkMode>(defaults.networkMode)
  const [switchName, setSwitchName] = useState('')
  const [switches, setSwitches] = useState<{ name: string; type: string; status: string }[]>([])
  const [switchesError, setSwitchesError] = useState<string | null>(null)
  const [tags, setTags] = useState('')
  const [notes, setNotes] = useState('')
  const [isDisposable, setIsDisposable] = useState(false)
  const [expiryHours, setExpiryHours] = useState('24')
  const [startAfter, setStartAfter] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<VirtualMachine | null>(null)
  const [visited, setVisited] = useState(1)

  const stem = safeStem(name || 'New VM')
  const vmPath = joinWin(folderRoot || '', stem)
  const diskPath = useExistingDisk ? existingDiskPath.trim() : diskOverride ?? joinWin(vmPath, `${stem}${diskExt}`)

  const osOption = GUEST_OS_CATALOG.find((o) => o.label === osLabel) ?? GUEST_OS_CATALOG[GUEST_OS_CATALOG.length - 1]
  const versionOptions = osOption.versions
  const effectiveVersion = osVersion || versionOptions[0] || ''

  const host = readiness
    ? {
        logicalProcessors: readiness.cpu.logicalProcessors,
        totalMemoryMb: readiness.memory.totalMb,
        freeMemoryMb: readiness.memory.freeMb,
        freeDiskGb: readiness.disk.freeGb
      }
    : null

  const tagList = tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)

  const expiresAt = isDisposable && Number(expiryHours) > 0 ? new Date(Date.now() + Number(expiryHours) * 3600 * 1000).toISOString() : null

  const spec: CreateVmSpec = {
    name: name.trim(),
    vmPath,
    diskPath,
    useExistingDisk,
    diskSizeGb: useExistingDisk ? 0 : Number(diskSize),
    diskFormat,
    isoPath,
    guestOsFamily: osFamily,
    guestOsLabel: osLabel,
    guestOsVersion: effectiveVersion,
    cpuCount: Number(cpu),
    memoryMb: Number(memory),
    network: { mode: netMode, switchName: netMode === 'default-switch' ? 'Default Switch' : netMode === 'none' ? '' : switchName.trim() },
    isDisposable,
    expiresAt,
    tags: tagList,
    notes: notes.trim(),
    startAfterCreate: startAfter
  }

  const validation = useMemo(() => validateCreateSpec(spec, vms, host), [spec, vms, host])

  useEffect(() => {
    // QEMU supports only Default Switch (NAT) and Not connected.
    if (isQemu && netMode !== 'default-switch' && netMode !== 'none') {
      setNetMode('default-switch')
      setSwitchName('Default Switch')
    }
  }, [isQemu, netMode])

  useEffect(() => {
    if (!caps?.ready) return
    api.system
      .switches()
      .then((res) => {
        if (res.ok) {
          setSwitches(res.switches)
          setSwitchesError(null)
          const def = res.switches.find((s) => s.name === 'Default Switch')
          if (def && netMode === 'default-switch' && !switchName) setSwitchName('Default Switch')
        } else setSwitchesError(res.error ?? 'Could not read virtual switches.')
      })
      .catch((err) => setSwitchesError(errorText(err)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caps?.ready])

  const stepErrors = (index: number): string[] => {
    const id = STEPS[index].id
    const errs: string[] = []
    if (id === 'basics') {
      const nameErr = validateVmName(name, vms)
      if (nameErr) errs.push(nameErr)
      const folderErr = validateFolderPath(folderRoot, 'VM location')
      if (folderErr) errs.push(folderErr)
      if (!useExistingDisk && diskOverride) {
        const diskErr = validateFolderPath(diskOverride, 'Disk file')
        if (diskErr) errs.push(diskErr)
        else if (!diskOverride.toLowerCase().endsWith(diskExt)) errs.push(`The disk file must end with ${diskExt}.`)
      }
    }
    if (id === 'source' && isoPath) {
      const isoErr = validateFolderPath(isoPath, 'ISO file')
      if (isoErr) errs.push(isoErr)
      else if (!/\.iso$/i.test(isoPath)) errs.push('Installation media must be an .iso file.')
    }
    if (id === 'backend' && !caps?.ready) {
      errs.push(`The ${backendName} backend is not ready on this PC.`)
    }
    if (id === 'compute') {
      errs.push(...validation.errors.filter((e) => /CPU|processor|Memory|RAM|memory/i.test(e)))
    }
    if (id === 'storage') {
      if (useExistingDisk) {
        const existingErr = validateFolderPath(existingDiskPath, 'Existing virtual disk')
        if (existingErr) errs.push(existingErr)
        else if (!/\.(vhdx|vhd|qcow2|qcow|img|raw)$/i.test(existingDiskPath.trim()))
          errs.push('The existing virtual disk must be a .vhdx, .vhd, .qcow2, .qcow, .img, or .raw file.')
      } else {
        errs.push(...validation.errors.filter((e) => /disk|GB|space/i.test(e)))
      }
    }
    if (id === 'network' && !isQemu && (netMode === 'external' || netMode === 'internal') && !switchName.trim()) {
      errs.push('Select or enter the name of a Hyper-V virtual switch.')
    }
    return errs
  }

  const currentErrors = stepErrors(step)
  const blockingErrors = step >= 3 ? validation.errors : currentErrors

  const next = (): void => {
    if (currentErrors.length > 0) return
    const target = Math.min(STEPS.length - 1, step + 1)
    setStep(target)
    setVisited((v) => Math.max(v, target + 1))
  }

  const back = (): void => {
    setError(null)
    setStep((s) => Math.max(0, s - 1))
  }

  const pickIso = async (): Promise<void> => {
    const picked = await api.dialog.pickIso()
    if (!picked) return
    setIsoPath(picked)
    const detected = detectGuestOsFromIso(picked)
    if (detected) {
      setOsLabel(detected.label)
      setOsFamily(detected.family)
      setOsVersion(detected.version)
      notify('info', 'Guest OS detected from the ISO name', `${detected.label} ${detected.version}. You can change it in the next step.`)
    }
  }

  const pickFolder = async (): Promise<void> => {
    const picked = await api.dialog.pickFolder(folderRoot)
    if (picked) setFolderRoot(picked)
  }

  const pickDiskFolder = async (): Promise<void> => {
    const picked = await api.dialog.pickFolder(vmPath)
    if (picked) setDiskOverride(joinWin(picked, `${stem}${diskExt}`))
  }

  const pickExistingDisk = async (): Promise<void> => {
    const picked = await api.dialog.pickDisk()
    if (picked) setExistingDiskPath(picked)
  }

  const changeOs = (label: string): void => {
    const opt = GUEST_OS_CATALOG.find((o) => o.label === label)
    if (!opt) return
    setOsLabel(opt.label)
    setOsFamily(opt.family)
    setOsVersion(opt.versions[0] ?? '')
  }

  const resetForm = (): void => {
    setName('')
    setFolderRoot(prefs.defaultVmFolder)
    setDiskOverride(null)
    setIsoPath(null)
    setOsLabel(defaults.guestOsLabel)
    setOsFamily(defaults.guestOsFamily)
    setOsVersion('')
    setCpu(String(defaults.cpuCount))
    setMemory(String(defaults.memoryMb))
    setDiskSize(String(defaults.diskSizeGb))
    setDiskFormat(defaults.diskFormat)
    setUseExistingDisk(false)
    setExistingDiskPath('')
    setNetMode(defaults.networkMode)
    setSwitchName(netMode === 'default-switch' ? 'Default Switch' : '')
    setTags('')
    setNotes('')
    setIsDisposable(false)
    setExpiryHours('24')
    setStartAfter(false)
    setError(null)
    setCreated(null)
    setProgress(null)
    setStep(0)
    setVisited(1)
  }

  const create = async (): Promise<void> => {
    if (validation.errors.length > 0 || !caps?.ready) return
    setCreating(true)
    setError(null)
    setProgress({ vmId: null, stage: 'start', message: 'Preparing to create the virtual machine…', percent: 4 })
    try {
      const vm = await api.vms.create(spec)
      setCreated(vm)
      setProgress(null)
      notify('success', 'Virtual machine created', `"${vm.name}" is ready in your library.`)
      void refreshVms()
      // Remember the compute and storage choices as new defaults.
      updatePrefs({
        vmDefaults: {
          cpuCount: spec.cpuCount,
          memoryMb: spec.memoryMb,
          diskSizeGb: spec.diskSizeGb,
          diskFormat: spec.diskFormat,
          networkMode: spec.network.mode,
          guestOsLabel: spec.guestOsLabel,
          guestOsFamily: spec.guestOsFamily
        }
      })
    } catch (err) {
      const msg = errorText(err)
      setError(msg)
      setProgress(null)
      notify('error', 'Could not create the virtual machine', msg)
    } finally {
      setCreating(false)
    }
  }

  /* ---------------- Created result ---------------- */

  if (created) {
    return (
      <div className="page">
        <header className="page-head">
          <div>
            <h1 className="page-title">Virtual machine created</h1>
            <p className="page-sub">"{created.name}" was created in {created.backend === 'qemu' ? 'QEMU' : 'Hyper-V'} and added to your library.</p>
          </div>
        </header>
        <SectionCard>
          <div className="result-panel">
            <div className="result-icon">
              <Icon name="check" size={28} />
            </div>
            <h2 className="result-title">{created.name} is ready</h2>
            <p className="result-text">
              {created.guestOsLabel} {created.guestOsVersion} · {created.cpuCount} vCPU · {created.memoryMb} MB RAM · {created.diskSizeGb} GB
              {created.diskFormat === 'dynamic' ? ' dynamic' : ' fixed'} disk
            </p>
            <p className="result-text">{created.isoPath ? 'The ISO is attached as a virtual DVD drive. Start the VM to begin the OS installation.' : 'No ISO is attached. Attach one in the VM settings before you start the installation.'}</p>
            <div className="result-actions">
              <Button variant="primary" icon="edit" onClick={() => openVm(created.id)}>
                Open virtual machine
              </Button>
              <Button icon="vms" onClick={() => navigate('vms')}>
                Go to library
              </Button>
              <Button icon="plus" onClick={resetForm}>
                Create another
              </Button>
            </div>
          </div>
        </SectionCard>
      </div>
    )
  }

  /* ---------------- Wizard ---------------- */

  const matchingSwitches = switches.filter((s) => (netMode === 'external' ? s.type === 'External' : s.type === 'Internal'))

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Create VM</h1>
          <p className="page-sub">Guided setup with validation. You control the location, resources, and installation media.</p>
        </div>
        <div className="page-head-actions">
          <Toggle checked={advanced} onChange={setAdvanced} label="Advanced options" description="Show paths, disk format, tags, and sandbox options" />
        </div>
      </header>

      {!readiness ? (
        <Notice tone="info">Checking the virtualization backend…</Notice>
      ) : !caps?.ready ? (
        <Notice tone="warn">
          <strong>You cannot create a VM yet.</strong> {caps?.reasons[0] ?? 'The backend is not ready.'}{' '}
          <button type="button" className="link-btn" onClick={() => navigate('help')}>
            Open Help &amp; Diagnostics
          </button>{' '}
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              void refreshReadiness()
            }}
          >
            Check again
          </button>
        </Notice>
      ) : null}

      {caps?.ready && caps.elevationRequired ? (
        <Notice tone="info" icon="shield">
          Creating a VM needs administrator permission. Windows shows a UAC prompt when you select Create. This is normal for Hyper-V
          operations.
        </Notice>
      ) : null}

      <div className="wizard">
        <ol className="wizard-steps" aria-label="Wizard steps">
          {STEPS.map((s, i) => (
            <li key={s.id}>
              <button
                type="button"
                className={`wizard-step ${i === step ? 'wizard-step-active' : ''} ${i < step ? 'wizard-step-done' : ''}`}
                onClick={() => {
                  if (i < visited && i <= step) setStep(i)
                }}
                disabled={i > step}
                aria-current={i === step ? 'step' : undefined}
              >
                <span className="wizard-num">{i < step ? <Icon name="check" size={13} /> : i + 1}</span>
                <span className="wizard-step-title">{s.title}</span>
              </button>
            </li>
          ))}
        </ol>

        <div className="wizard-panel">
          {error ? <ErrorBanner message={error} onRetry={() => void create()} /> : null}

          {step === 0 ? (
            <div className="form-stack">
              <h2 className="panel-title">Name and location</h2>
              <Field
                label="Virtual machine name"
                htmlFor="vm-name"
                hint="Shown in the VYRON library and in the backend."
                error={name.trim() ? validateVmName(name, vms) : null}
              >
                <input id="vm-name" className="input" value={name} maxLength={63} onChange={(e) => setName(e.target.value)} placeholder="Example: Ubuntu Dev" autoFocus />
              </Field>
              <Field label="Default VM folder" htmlFor="vm-folder" hint="VMs are saved in a subfolder with the VM name." error={folderRoot.trim() ? validateFolderPath(folderRoot, 'VM location') : null}>
                <div className="input-row">
                  <input id="vm-folder" className="input" value={folderRoot} onChange={(e) => setFolderRoot(e.target.value)} placeholder="C:\\Users\\you\\Documents\\VYRON\\Virtual Machines" />
                  <Button icon="folder" onClick={() => void pickFolder()}>
                    Browse
                  </Button>
                  <Button variant="ghost" onClick={() => setFolderRoot(prefs.defaultVmFolder)} title="Use the default folder from Settings">
                    Default
                  </Button>
                </div>
              </Field>
              <div className="path-preview">
                <div>
                  <span className="path-preview-label">VM configuration folder</span>
                  <code className="code-inline">{vmPath}</code>
                </div>
                <div>
                  <span className="path-preview-label">Virtual disk file</span>
                  <code className="code-inline">{diskPath}</code>
                </div>
              </div>
              {advanced ? (
                <Field label="Custom disk file path (optional)" hint={`Leave empty to use <VM folder>\\<name>${diskExt}. The file must end with ${diskExt}.`}>
                  <div className="input-row">
                    <input className="input" value={diskOverride ?? ''} onChange={(e) => setDiskOverride(e.target.value ? e.target.value : null)} placeholder={joinWin(vmPath, `${stem}${diskExt}`)} />
                    <Button icon="folder" onClick={() => void pickDiskFolder()}>
                      Browse
                    </Button>
                    {diskOverride ? (
                      <Button variant="ghost" icon="x" onClick={() => setDiskOverride(null)}>
                        Reset
                      </Button>
                    ) : null}
                  </div>
                </Field>
              ) : null}
              <Notice tone="info">
                {backendName} registers the VM by its name. Names must be unique on this PC.
              </Notice>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="form-stack">
              <h2 className="panel-title">Installation source</h2>
              <p className="panel-text">
                Select an ISO image you already have on this PC. VYRON attaches it as a virtual DVD drive. VYRON does not download
                operating system images. OS licenses and installation media are your responsibility.
              </p>
              <div className={`iso-picker ${isoPath ? 'iso-picker-set' : ''}`}>
                <Icon name="disk" size={22} />
                <div className="iso-picker-text">
                  <div className="iso-picker-title">{isoPath ? isoPath.split(/[\\/]/).pop() : 'No ISO image selected'}</div>
                  <div className="iso-picker-sub">{isoPath ?? 'Select an .iso file, or continue without one and attach it later.'}</div>
                </div>
                <div className="iso-picker-actions">
                  <Button icon="folder" onClick={() => void pickIso()}>
                    {isoPath ? 'Change ISO' : 'Browse ISO'}
                  </Button>
                  {isoPath ? (
                    <Button variant="ghost" icon="x" onClick={() => setIsoPath(null)}>
                      Clear
                    </Button>
                  ) : null}
                </div>
              </div>
              {isoPath && !/\.iso$/i.test(isoPath) ? <Notice tone="err">Installation media must be an .iso file.</Notice> : null}
              {!isoPath ? (
                <Notice tone="info">You can create the VM without an ISO. Install the OS later by attaching an ISO in the VM settings.</Notice>
              ) : null}
              <Notice tone="warn">
                Only use ISO images from sources you trust. VYRON treats ISO files and guest systems as untrusted input, and it does not
                scan them for you.
              </Notice>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="form-stack">
              <h2 className="panel-title">Guest operating system</h2>
              <p className="panel-text">
                VYRON does not open the ISO to detect the OS. It uses the file name as a best guess, and you can override it. This label
                is for your library only. It does not change how the guest runs.
              </p>
              <div className="form-grid">
                <Field label="Operating system">
                  <select className="input" value={osLabel} onChange={(e) => changeOs(e.target.value)}>
                    {GUEST_OS_CATALOG.map((o) => (
                      <option key={o.label} value={o.label}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Version / release">
                  <select className="input" value={effectiveVersion} onChange={(e) => setOsVersion(e.target.value)}>
                    {versionOptions.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Notice tone="info">
                <strong>Guest integration.</strong> The selected backend does not provide shared folders, clipboard sync, drag and drop,
                or seamless mode through VYRON. Install guest tools inside the guest OS for the best experience.
              </Notice>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="form-stack">
              <h2 className="panel-title">Backend</h2>
              <p className="panel-text">VYRON uses the best backend that can run on this PC. Hyper-V is used when it is ready. On Windows 11 Home, QEMU with WHPX is used.</p>
              <div className={`backend-option ${caps?.ready ? 'backend-option-ok' : 'backend-option-bad'}`}>
                <div className="backend-option-icon">
                  <Icon name={caps?.ready ? 'check' : 'warning'} size={20} />
                </div>
                <div className="backend-option-text">
                  <div className="backend-option-title">
                    {backendName} {caps?.ready ? '— ready' : '— not ready'}
                  </div>
                  <div className="backend-option-sub">
                    {caps?.ready
                      ? isQemu
                        ? 'QEMU runs with WHPX (Windows Hypervisor Platform). No administrator prompt is needed.'
                        : `Hyper-V is enabled and running. ${caps.admin ? 'VYRON is running as administrator.' : 'Windows asks for administrator permission for VM operations.'}`
                      : caps?.reasons.join(' ') ?? 'Checking…'}
                  </div>
                </div>
              </div>
              {caps?.ready ? (
                <ul className="feature-matrix">
                  <li>
                    <Icon name="check" size={14} /> Create VM from ISO, start, stop, restart, pause, and resume
                  </li>
                  <li>
                    <Icon name="check" size={14} /> Checkpoints, cloning, hardware settings while powered off
                  </li>
                  {isQemu ? (
                    <li>
                      <Icon name="check" size={14} /> QEMU opens its own window when the VM starts
                    </li>
                  ) : (
                    <li>
                      <Icon name="check" size={14} /> Console through Windows VM Connect {caps.features.console ? '' : '(VM Connect not installed)'}
                    </li>
                  )}
                  <li className="feature-off">
                    <Icon name="x" size={14} /> Shared folders, clipboard sync, drag and drop, seamless mode — not supported by this backend
                  </li>
                </ul>
              ) : (
                <Notice tone="warn">
                  You can continue to review the steps, but Create stays disabled until the backend is ready.{' '}
                  <button type="button" className="link-btn" onClick={() => navigate('help')}>
                    Open Help &amp; Diagnostics
                  </button>
                </Notice>
              )}
              <Notice tone="info">
                {isQemu ? (
                  <>
                    <strong>Which network modes work:</strong> {NETWORK_MODE_INFO['default-switch'].label} (user-mode networking with outbound
                    internet access) and {NETWORK_MODE_INFO['none'].label}. External and Internal switches are not available with QEMU in VYRON.
                  </>
                ) : (
                  <>
                    <strong>Which network modes work:</strong> {NETWORK_MODE_INFO['default-switch'].label} works on every Hyper-V install.
                    External and Internal switches must already exist in Hyper-V Manager.
                  </>
                )}
              </Notice>
            </div>
          ) : null}

          {step === 4 ? (
            <div className="form-stack">
              <h2 className="panel-title">CPU and memory</h2>
              <p className="panel-text">
                This PC has {readiness?.cpu.logicalProcessors ?? '?'} logical processors and {readiness ? `${Math.round(readiness.memory.totalMb / 1024)} GB` : '?'} of RAM.
                VYRON checks your values against the real host capacity.
              </p>
              <div className="form-grid">
                <Field label="CPU cores" hint={`1 to ${readiness?.cpu.logicalProcessors ?? '?'} logical processors. 2 is a good default.`}>
                  <div className="range-row">
                    <input type="range" min={1} max={readiness?.cpu.logicalProcessors ?? 16} step={1} value={Number(cpu) || 1} onChange={(e) => setCpu(e.target.value)} aria-label="CPU cores slider" />
                    <input className="input input-narrow" type="number" min={1} step={1} value={cpu} onChange={(e) => setCpu(e.target.value)} aria-label="CPU cores" />
                  </div>
                </Field>
                <Field label="Memory (MB)" hint="Static memory. 2048 MB is enough for many Linux desktops. Windows needs 4096 MB or more.">
                  <div className="range-row">
                    <input type="range" min={512} max={Math.max(1024, Math.floor((host?.totalMemoryMb ?? 8192) / 256) * 256)} step={256} value={Number(memory) || 512} onChange={(e) => setMemory(e.target.value)} aria-label="Memory slider" />
                    <input className="input input-narrow" type="number" min={512} step={256} value={memory} onChange={(e) => setMemory(e.target.value)} aria-label="Memory in MB" />
                  </div>
                </Field>
              </div>
              <div className="preset-row">
                <Button size="sm" onClick={() => { setCpu('1'); setMemory('1024') }}>Light (1 core, 1 GB)</Button>
                <Button size="sm" onClick={() => { setCpu('2'); setMemory('2048') }}>Linux desktop (2 cores, 2 GB)</Button>
                <Button size="sm" onClick={() => { setCpu('2'); setMemory('4096') }}>Windows (2 cores, 4 GB)</Button>
                <Button size="sm" onClick={() => { setCpu('4'); setMemory('8192') }}>Heavy (4 cores, 8 GB)</Button>
              </div>
              {validation.warnings.filter((w) => /RAM|memory|processor|host/i.test(w)).map((w, i) => (
                <Notice key={i} tone="warn">
                  {w}
                </Notice>
              ))}
              {validation.errors.filter((e) => /CPU|processor|Memory|RAM|memory/i.test(e)).map((e, i) => (
                <Notice key={i} tone="err">
                  {e}
                </Notice>
              ))}
            </div>
          ) : null}

          {step === 5 ? (
            <div className="form-stack">
              <h2 className="panel-title">Virtual disk</h2>
              <p className="panel-text">
                Create a new virtual disk ({isQemu ? 'qcow2' : 'VHDX'}), or attach a virtual disk that already exists on this PC.
              </p>
              <div className="mode-list" role="radiogroup" aria-label="Disk source">
                <label className={`mode-option ${!useExistingDisk ? 'mode-option-active' : ''}`}>
                  <input type="radio" name="disksource" checked={!useExistingDisk} onChange={() => setUseExistingDisk(false)} />
                  <span>
                    <span className="mode-title">Create a new virtual disk</span>
                    <span className="mode-short">VYRON makes a new {isQemu ? 'qcow2' : 'VHDX'} file for the guest OS and your files.</span>
                  </span>
                </label>
                <label className={`mode-option ${useExistingDisk ? 'mode-option-active' : ''}`}>
                  <input type="radio" name="disksource" checked={useExistingDisk} onChange={() => setUseExistingDisk(true)} />
                  <span>
                    <span className="mode-title">Use an existing virtual disk</span>
                    <span className="mode-short">Attach an existing disk (.vhdx, .vhd, or .qcow2). The guest OS on that disk starts when you power on the VM.</span>
                  </span>
                </label>
              </div>
              {useExistingDisk ? (
                <>
                  <Field label="Existing virtual disk file" hint="A .vhdx, .vhd, .qcow2, .qcow, .img, or .raw file. VYRON does not change or delete the existing disk unless you later delete the VM and its files." error={existingDiskPath.trim() ? validateFolderPath(existingDiskPath, 'Existing virtual disk') : null}>
                    <div className="input-row">
                      <input className="input" value={existingDiskPath} onChange={(e) => setExistingDiskPath(e.target.value)} placeholder="C:\\VMs\\MyVM\\disk.vhdx" />
                      <Button icon="folder" onClick={() => void pickExistingDisk()}>
                        Browse
                      </Button>
                    </div>
                  </Field>
                  {existingDiskPath.trim() && !/\.(vhdx|vhd|qcow2|qcow|img|raw)$/i.test(existingDiskPath.trim()) ? <Notice tone="err">The existing virtual disk must be a .vhdx, .vhd, .qcow2, .qcow, .img, or .raw file.</Notice> : null}
                  <Notice tone="warn">The existing disk is used in place. It is not copied. Do not attach the same disk to two running VMs at the same time.</Notice>
                </>
              ) : (
                <>
                  <div className="form-grid">
                    <Field label="Disk size (GB)" hint="1 to 4096 GB. This is the maximum size of the virtual disk, not the space used now.">
                      <div className="range-row">
                        <input type="range" min={8} max={512} step={4} value={Math.min(512, Math.max(8, Number(diskSize) || 8))} onChange={(e) => setDiskSize(e.target.value)} aria-label="Disk size slider" />
                        <input className="input input-narrow" type="number" min={1} max={4096} step={1} value={diskSize} onChange={(e) => setDiskSize(e.target.value)} aria-label="Disk size in GB" />
                      </div>
                    </Field>
                    <Field label="Disk format" hint={diskFormat === 'dynamic' ? 'Dynamic: the file grows as data is written. Starts small.' : 'Fixed: the full size is allocated now. Uses the space immediately.'}>
                      <select className="input" value={diskFormat} onChange={(e) => setDiskFormat(e.target.value as DiskFormat)}>
                        <option value="dynamic">Dynamic (recommended)</option>
                        <option value="fixed">Fixed size</option>
                      </select>
                    </Field>
                  </div>
                  <div className="path-preview">
                    <div>
                      <span className="path-preview-label">Disk file</span>
                      <code className="code-inline">{diskPath}</code>
                    </div>
                    <div>
                      <span className="path-preview-label">Free space on {readiness?.disk.drive ?? 'C:'}</span>
                      <span className="path-preview-value">{readiness ? `${Math.round(readiness.disk.freeGb)} GB` : '—'}</span>
                    </div>
                  </div>
                </>
              )}
              {!useExistingDisk
                ? validation.warnings
                    .filter((w) => /disk|GB|space/i.test(w))
                    .map((w, i) => (
                      <Notice key={i} tone="warn">
                        {w}
                      </Notice>
                    ))
                : null}
              {!useExistingDisk
                ? validation.errors
                    .filter((e) => /disk|GB|space/i.test(e))
                    .map((e, i) => (
                      <Notice key={i} tone="err">
                        {e}
                      </Notice>
                    ))
                : null}
            </div>
          ) : null}

          {step === 6 ? (
            <div className="form-stack">
              <h2 className="panel-title">Network</h2>
              <p className="panel-text">Choose how the virtual machine connects to networks. VYRON does not add hidden port forwarding or covert network access.</p>
              <div className="mode-list" role="radiogroup" aria-label="Network mode">
                {networkModes.map((mode) => {
                  const info = NETWORK_MODE_INFO[mode]
                  return (
                    <label key={mode} className={`mode-option ${netMode === mode ? 'mode-option-active' : ''}`}>
                      <input type="radio" name="netmode" value={mode} checked={netMode === mode} onChange={() => setNetMode(mode)} />
                      <span>
                        <span className="mode-title">{info.label}</span>
                        <span className="mode-short">{info.short}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
              <Notice tone="info">{NETWORK_MODE_INFO[netMode].detail}</Notice>
              {!isQemu && (netMode === 'external' || netMode === 'internal') ? (
                <Field
                  label="Hyper-V virtual switch"
                  hint={
                    matchingSwitches.length > 0
                      ? `Existing ${netMode === 'external' ? 'External' : 'Internal'} switches on this PC.`
                      : `No ${netMode === 'external' ? 'External' : 'Internal'} switch exists yet. Create one in Hyper-V Manager, or type its exact name.`
                  }
                >
                  {matchingSwitches.length > 0 ? (
                    <select className="input" value={switchName} onChange={(e) => setSwitchName(e.target.value)}>
                      <option value="">Select a switch…</option>
                      {matchingSwitches.map((s) => (
                        <option key={s.name} value={s.name}>
                          {s.name} {s.status ? `(${s.status})` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input className="input" value={switchName} onChange={(e) => setSwitchName(e.target.value)} placeholder="Switch name" />
                  )}
                </Field>
              ) : null}
              {switchesError ? <div className="field-msg field-msg-err">{switchesError}</div> : null}
              <div className="sub-card">
                <h3 className="sub-title">
                  <Icon name="lock" size={16} /> Integration settings
                </h3>
                <Toggle checked={false} onChange={() => undefined} label="Shared folders" description="Not supported by the selected backend. VYRON does not grant guest access to host folders." disabled />
                <Toggle checked={false} onChange={() => undefined} label="Clipboard sharing" description="Not supported by the selected backend." disabled />
              </div>
            </div>
          ) : null}

          {step === 7 ? (
            <div className="form-stack">
              <h2 className="panel-title">Review and create</h2>
              <p className="panel-text">Check the configuration. You can go back to change any step.</p>
              <div className="review-grid">
                <div className="review-item">
                  <span className="review-label">Name</span>
                  <span className="review-value">{spec.name || '—'}</span>
                </div>
                <div className="review-item">
                  <span className="review-label">Guest OS</span>
                  <span className="review-value">
                    {spec.guestOsLabel} {spec.guestOsVersion}
                  </span>
                </div>
                <div className="review-item">
                  <span className="review-label">Backend</span>
                  <span className="review-value">{backendName}</span>
                </div>
                <div className="review-item">
                  <span className="review-label">CPU</span>
                  <span className="review-value">{spec.cpuCount} virtual processors</span>
                </div>
                <div className="review-item">
                  <span className="review-label">Memory</span>
                  <span className="review-value">{spec.memoryMb} MB</span>
                </div>
                <div className="review-item">
                  <span className="review-label">Disk</span>
                  <span className="review-value">
                    {spec.useExistingDisk ? 'Existing virtual disk (attached in place)' : `${spec.diskSizeGb} GB ${spec.diskFormat === 'dynamic' ? 'dynamic' : 'fixed'} ${isQemu ? 'qcow2' : 'VHDX'}`}
                  </span>
                </div>
                <div className="review-item">
                  <span className="review-label">Network</span>
                  <span className="review-value">
                    {NETWORK_MODE_INFO[spec.network.mode].label}
                    {spec.network.switchName && spec.network.mode !== 'default-switch' ? ` · ${spec.network.switchName}` : ''}
                  </span>
                </div>
                <div className="review-item">
                  <span className="review-label">Installation ISO</span>
                  <span className="review-value">{spec.isoPath ?? 'None (attach later)'}</span>
                </div>
                <div className="review-item review-item-wide">
                  <span className="review-label">VM folder</span>
                  <span className="review-value">
                    <code className="code-inline">{spec.vmPath}</code>
                  </span>
                </div>
                <div className="review-item review-item-wide">
                  <span className="review-label">Disk file</span>
                  <span className="review-value">
                    <code className="code-inline">{spec.diskPath}</code>
                  </span>
                </div>
                {spec.isDisposable ? (
                  <div className="review-item">
                    <span className="review-label">Sandbox</span>
                    <span className="review-value">Disposable{spec.expiresAt ? ` · expires ${new Date(spec.expiresAt).toLocaleString()}` : ''}</span>
                  </div>
                ) : null}
                {spec.tags.length > 0 ? (
                  <div className="review-item">
                    <span className="review-label">Tags</span>
                    <span className="review-value">{spec.tags.join(', ')}</span>
                  </div>
                ) : null}
                {spec.notes ? (
                  <div className="review-item review-item-wide">
                    <span className="review-label">Notes</span>
                    <span className="review-value">{spec.notes}</span>
                  </div>
                ) : null}
              </div>

              {advanced ? (
                <div className="sub-card">
                  <h3 className="sub-title">Advanced options</h3>
                  <Toggle checked={isDisposable} onChange={setIsDisposable} label="Mark as a disposable sandbox VM" description="Sandbox VMs can be reset to a baseline checkpoint and are clearly labelled in the library." />
                  {isDisposable ? (
                    <Field label="Expiry (hours from now)" hint="VYRON never deletes a sandbox automatically. It shows a warning when the sandbox passes its expiry, and you confirm the cleanup.">
                      <input className="input input-narrow" type="number" min={0} step={1} value={expiryHours} onChange={(e) => setExpiryHours(e.target.value)} />
                    </Field>
                  ) : null}
                  <Toggle checked={startAfter} onChange={setStartAfter} label="Start the VM after creation" description="The VM boots from the attached ISO. You can start it later from the library." />
                  <Field label="Tags" hint="Separate tags with commas.">
                    <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="dev, qa, linux" />
                  </Field>
                  <Field label="Notes">
                    <textarea className="input textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes" />
                  </Field>
                </div>
              ) : null}

              {validation.errors.length > 0 ? (
                <Notice tone="err">
                  <strong>Fix these items before you create the VM:</strong>
                  <ul className="plain-list">
                    {validation.errors.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                </Notice>
              ) : null}
              {validation.warnings.length > 0 ? (
                <Notice tone="warn">
                  <strong>Warnings</strong>
                  <ul className="plain-list">
                    {validation.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </Notice>
              ) : null}
              {!advanced ? (
                <p className="panel-text">
                  Need sandbox marking, tags, notes, or auto-start? Turn on <strong>Advanced options</strong> at the top of this page.
                </p>
              ) : null}

              <Notice tone="info">
                <strong>Before you select Create:</strong> VYRON creates the VM registration, folders, and virtual disk with {backendName}. If an
                error occurs, VYRON removes the partial VM. OS licenses and installation media are your responsibility.
              </Notice>

              {creating ? (
                <div className="progress-box" role="status" aria-live="polite">
                  <ProgressBar percent={progress?.percent ?? 5} label="Creating virtual machine" />
                  <div className="progress-text">{progress?.message ?? 'Creating the virtual machine…'}</div>
                  <div className="progress-hint">Do not close VYRON while {backendName} creates the VM.</div>
                </div>
              ) : null}
            </div>
          ) : null}

          {currentErrors.length > 0 && step !== 7 ? (
            <Notice tone="err">
              <ul className="plain-list">
                {currentErrors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </Notice>
          ) : null}

          <div className="wizard-nav">
            <Button variant="ghost" icon="arrowLeft" onClick={back} disabled={step === 0 || creating}>
              Back
            </Button>
            <span className="wizard-progress-text">
              Step {step + 1} of {STEPS.length}
            </span>
            {step < STEPS.length - 1 ? (
              <Button variant="primary" onClick={next} disabled={currentErrors.length > 0 || creating} title={currentErrors[0] ?? 'Continue'}>
                Next
                <Icon name="arrowRight" size={15} />
              </Button>
            ) : (
              <Button variant="primary" icon="check" onClick={() => void create()} busy={creating} disabled={validation.errors.length > 0 || !caps?.ready}>
                Create virtual machine
              </Button>
            )}
          </div>
        </div>
      </div>
      {blockingErrors.length === 0 ? null : null}
    </div>
  )
}

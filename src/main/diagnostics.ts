import type { BackendCapabilities, ReadinessCheck, ReadinessReport } from '@shared/types'
import { runPowerShell, type PsResult } from './powershell'
import { getCapabilities } from './backend'
import { dataFolder } from './logger'

interface SystemRaw {
  caption: string
  version: string
  build: string
  architecture: string
  cpuName: string
  logicalProcessors: number
  firmwareVirtualization: boolean
  slat: boolean
  totalMb: number
  freeMb: number
  drive: string
  diskTotalGb: number
  diskFreeGb: number
}

const SYSTEM_BODY = `
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$drive = [string]$env:SystemDrive
$disk = Get-CimInstance Win32_LogicalDisk -Filter ("DeviceID='" + $drive + "'")
[pscustomobject]@{
  caption = [string]$os.Caption
  version = [string]$os.Version
  build = [string]$os.BuildNumber
  architecture = [string]$os.OSArchitecture
  cpuName = [string]$cpu.Name
  logicalProcessors = [int]$cs.NumberOfLogicalProcessors
  firmwareVirtualization = [bool]$cpu.VirtualizationFirmwareEnabled
  slat = [bool]$cpu.SecondLevelAddressTranslationExtensions
  totalMb = [int64]($cs.TotalPhysicalMemory / 1MB)
  freeMb = [int64]($os.FreePhysicalMemory / 1KB)
  drive = $drive
  diskTotalGb = [math]::Round($disk.Size / 1GB, 1)
  diskFreeGb = [math]::Round($disk.FreeSpace / 1GB, 1)
}
`

function buildChecks(sys: SystemRaw | null, backend: BackendCapabilities, sysError?: string): ReadinessCheck[] {
  const checks: ReadinessCheck[] = []

  if (!sys) {
    checks.push({
      id: 'system',
      label: 'System information',
      status: 'fail',
      detail: sysError ?? 'VYRON could not read system information from Windows.',
      action: 'Open Help & Diagnostics for details.'
    })
    return checks
  }

  const buildNum = Number(sys.build) || 0
  const isWin11 = buildNum >= 22000
  const isWin10 = buildNum >= 10240 && buildNum < 22000
  if (isWin11) {
    checks.push({ id: 'os', label: 'Windows version', status: 'pass', detail: `${sys.caption} (build ${sys.build}).`, action: null })
  } else if (isWin10) {
    checks.push({
      id: 'os',
      label: 'Windows version',
      status: 'warn',
      detail: `${sys.caption} (build ${sys.build}). Windows 10 works with QEMU on version 1803 or later. Windows 11 is recommended.`,
      action: 'Keep Windows updated.'
    })
  } else {
    checks.push({
      id: 'os',
      label: 'Windows version',
      status: 'fail',
      detail: `${sys.caption} (build ${sys.build}) is not a supported version. VYRON needs 64-bit Windows 10 or Windows 11.`,
      action: 'Use a supported Windows version.'
    })
  }

  checks.push({
    id: 'arch',
    label: 'Architecture',
    status: /64/.test(sys.architecture) ? 'pass' : 'fail',
    detail: `${sys.architecture} operating system.`,
    action: /64/.test(sys.architecture) ? null : 'VYRON needs a 64-bit version of Windows.'
  })

  checks.push({
    id: 'cpu',
    label: 'CPU virtualization (VT-x / AMD-V)',
    status: sys.firmwareVirtualization ? 'pass' : 'fail',
    detail: sys.firmwareVirtualization
      ? `${sys.cpuName} has ${sys.logicalProcessors} logical processors. Hardware virtualization is enabled.`
      : `${sys.cpuName}: hardware virtualization is off in the firmware.`,
    action: sys.firmwareVirtualization
      ? null
      : 'Restart the PC, open BIOS/UEFI settings, and turn on Intel VT-x or AMD-V (SVM Mode).'
  })

  checks.push({
    id: 'slat',
    label: 'Second Level Address Translation',
    status: sys.slat ? 'pass' : 'warn',
    detail: sys.slat ? 'The CPU supports SLAT.' : 'VYRON could not confirm SLAT support. Hyper-V needs it; QEMU does not.',
    action: sys.slat ? null : 'Check the CPU specification from the manufacturer.'
  })

  if (backend.backend === 'qemu') {
    checks.push({
      id: 'hyperv',
      label: 'Windows Hypervisor Platform feature',
      status: backend.featureState === 'enabled' && backend.hypervisorPresent ? 'pass' : backend.featureState === 'enabled' ? 'warn' : 'fail',
      detail:
        backend.featureState === 'enabled'
          ? backend.hypervisorPresent
            ? 'Windows Hypervisor Platform is enabled and the hypervisor is active. QEMU uses WHPX for hardware acceleration.'
            : 'Windows Hypervisor Platform is enabled but the hypervisor is not active yet. Restart Windows.'
          : backend.featureState === 'disabled'
            ? 'Windows Hypervisor Platform is turned off. Windows 11 Home includes this feature.'
            : backend.featureState === 'absent'
              ? 'Windows Hypervisor Platform is not available on this Windows edition.'
              : 'VYRON could not read the Windows Hypervisor Platform feature state.',
      action:
        backend.featureState === 'enabled'
          ? backend.hypervisorPresent
            ? null
            : 'Restart Windows to start the hypervisor.'
          : backend.featureState === 'disabled'
            ? 'Open "Turn Windows features on or off", tick "Windows Hypervisor Platform", then restart Windows.'
            : backend.featureState === 'absent'
              ? 'Windows 10 version 1803 or later, or Windows 11, is required for WHPX.'
              : 'Open Help & Diagnostics for details.'
    })
    checks.push({
      id: 'qemu',
      label: 'QEMU backend files',
      status: backend.detected ? 'pass' : 'fail',
      detail: backend.detected
        ? 'QEMU (qemu-system-x86_64.exe) was found on this PC.'
        : 'QEMU was not found on this PC. Install QEMU for Windows, or set VYRON_QEMU_PATH to qemu-system-x86_64.exe.',
      action: backend.detected ? null : 'Download QEMU for Windows from qemu.org/download and install it. Then select "Check again".'
    })
  } else if (backend.featureState === 'enabled') {
    checks.push({
      id: 'hyperv',
      label: 'Hyper-V Windows feature',
      status: backend.hypervisorPresent ? 'pass' : 'warn',
      detail: backend.hypervisorPresent
        ? 'Hyper-V is enabled and the hypervisor is active.'
        : 'Hyper-V is enabled but the hypervisor is not active yet. Restart Windows.',
      action: backend.hypervisorPresent ? null : 'Restart Windows to start the hypervisor.'
    })
  } else {
    checks.push({
      id: 'hyperv',
      label: 'Hyper-V Windows feature',
      status: 'fail',
      detail:
        backend.featureState === 'disabled'
          ? 'Hyper-V is turned off.'
          : backend.featureState === 'absent'
            ? 'Hyper-V is not available on this Windows edition.'
            : 'VYRON could not read the Hyper-V feature state.',
      action:
        backend.featureState === 'disabled'
          ? 'Open "Turn Windows features on or off", enable "Hyper-V" and "Hyper-V Management Tools", then restart Windows.'
          : backend.featureState === 'absent'
            ? 'Windows 11 Pro, Enterprise, or Education is required for the Hyper-V backend.'
            : 'Open Help & Diagnostics for details.'
    })
  }

  checks.push({
    id: 'backend',
    label: `Virtualization backend (${backend.name})`,
    status: backend.ready ? 'pass' : 'fail',
    detail: backend.ready ? `${backend.name} is ready. VYRON can create and run virtual machines.` : backend.reasons[0] ?? 'The backend is not ready.',
    action: backend.ready ? null : backend.reasons.length > 1 ? `Also: ${backend.reasons.slice(1).join(' ')}` : 'Follow the steps above, then select "Check again".'
  })

  const memGb = Math.round(sys.totalMb / 1024)
  checks.push({
    id: 'memory',
    label: 'Memory (RAM)',
    status: sys.totalMb >= 8192 ? 'pass' : sys.totalMb >= 4096 ? 'warn' : 'fail',
    detail: `${memGb} GB installed, about ${Math.round(sys.freeMb / 1024)} GB free now. 8 GB or more is recommended for a VM.`,
    action: sys.totalMb < 4096 ? 'Add RAM or use a PC with at least 4 GB.' : sys.totalMb < 8192 ? 'Keep the VM memory allocation small (2 GB or less).' : null
  })

  checks.push({
    id: 'disk',
    label: `Free disk space on ${sys.drive}`,
    status: sys.diskFreeGb >= 30 ? 'pass' : sys.diskFreeGb >= 10 ? 'warn' : 'fail',
    detail: `${sys.diskFreeGb} GB free of ${sys.diskTotalGb} GB. VM disks need space for the OS and your files.`,
    action: sys.diskFreeGb < 30 ? 'Free space on the drive or choose another VM folder in Settings.' : null
  })

  checks.push({
    id: 'permissions',
    label: 'Administrator permission',
    status: backend.admin ? 'pass' : 'warn',
    detail: backend.admin
      ? 'VYRON is running as administrator. Backend operations run directly.'
      : 'VYRON is not running as administrator. Windows shows a UAC prompt when a VM operation needs elevated permission. This is normal and keeps access least-privilege.',
    action: null
  })

  return checks
}

export async function getReadiness(): Promise<{ report: ReadinessReport; raw: SystemRaw | null }> {
  const [sysRes, backendRes] = await Promise.all([
    runPowerShell<SystemRaw>(SYSTEM_BODY) as Promise<PsResult<SystemRaw>>,
    getCapabilities()
  ])
  const sys = sysRes.ok && sysRes.data ? sysRes.data : null
  const backend = backendRes.capabilities
  const checks = buildChecks(sys, backend, sysRes.error)
  const report: ReadinessReport = {
    generatedAt: new Date().toISOString(),
    os: {
      caption: sys?.caption ?? 'Unknown',
      version: sys?.version ?? 'Unknown',
      build: sys?.build ?? 'Unknown',
      architecture: sys?.architecture ?? 'Unknown'
    },
    cpu: {
      name: sys?.cpuName ?? 'Unknown',
      logicalProcessors: sys?.logicalProcessors ?? 0,
      firmwareVirtualization: sys?.firmwareVirtualization ?? false,
      slat: sys?.slat ?? false
    },
    memory: { totalMb: sys?.totalMb ?? 0, freeMb: sys?.freeMb ?? 0 },
    disk: { drive: sys?.drive ?? 'C:', totalGb: sys?.diskTotalGb ?? 0, freeGb: sys?.diskFreeGb ?? 0 },
    dataFolder: dataFolder(),
    checks,
    backend
  }
  return { report, raw: sys }
}

import * as fs from 'node:fs'
import * as path from 'node:path'
import { spawn } from 'node:child_process'
import type { BackendCapabilities, CheckpointInfo, CreateVmSpec, VMState, VirtualMachine } from '@shared/types'
import { runPowerShell, asArray, type PsResult } from '../powershell'
import { log } from '../logger'

export const BASELINE_CHECKPOINT = 'VYRON Baseline'

export interface DetectRaw {
  admin: boolean
  caption: string
  build: string
  version: string
  edition: string
  architecture: string
  cpuName: string
  logicalProcessors: number
  firmwareVirtualization: boolean
  slat: boolean
  hypervisorPresent: boolean
  featureState: string
  platformState: string
  getVm: boolean
  vmmsStatus: string
  vmconnect: boolean
}

const DETECT_BODY = `
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
function Get-OptionalState([string]$featureName) {
  try {
    $f = Get-CimInstance Win32_OptionalFeature -Filter ("Name='" + $featureName + "'") -ErrorAction Stop
    if ($f.InstallState -eq 1) { return 'enabled' }
    if ($f.InstallState -eq 2) { return 'disabled' }
    if ($f.InstallState -eq 3) { return 'absent' }
    return 'unknown'
  } catch { return 'unknown' }
}
$featureState = Get-OptionalState 'Microsoft-Hyper-V-All'
$platformState = Get-OptionalState 'HypervisorPlatform'
$getVm = [bool](Get-Command Get-VM -ErrorAction SilentlyContinue)
$vmmsStatus = ''
try { $vmmsStatus = (Get-Service -Name vmms -ErrorAction Stop).Status.ToString() } catch { $vmmsStatus = 'missing' }
$vmconnect = Test-Path -LiteralPath (Join-Path $env:SystemRoot 'System32\\vmconnect.exe')
[pscustomobject]@{
  admin = $admin
  caption = [string]$os.Caption
  build = [string]$os.BuildNumber
  version = [string]$os.Version
  edition = [string]$os.Caption
  architecture = [string]$os.OSArchitecture
  cpuName = [string]$cpu.Name
  logicalProcessors = [int]$cs.NumberOfLogicalProcessors
  firmwareVirtualization = [bool]$cpu.VirtualizationFirmwareEnabled
  slat = [bool]$cpu.SecondLevelAddressTranslationExtensions
  hypervisorPresent = [bool]$cs.HypervisorPresent
  featureState = $featureState
  platformState = $platformState
  getVm = $getVm
  vmmsStatus = $vmmsStatus
  vmconnect = $vmconnect
}
`

export async function detectRaw(): Promise<PsResult<DetectRaw>> {
  return runPowerShell<DetectRaw>(DETECT_BODY)
}

export function mapState(state: string | undefined): VMState {
  switch ((state ?? '').toLowerCase()) {
    case 'off':
    case 'stopped':
      return 'stopped'
    case 'starting':
      return 'starting'
    case 'stopping':
      return 'stopping'
    case 'creating':
      return 'creating'
    case 'error':
      return 'error'
    case 'running':
      return 'running'
    case 'paused':
      return 'paused'
    case 'saved':
      return 'saved'
    default:
      return 'unknown'
  }
}

export function buildCapabilities(raw: DetectRaw): BackendCapabilities {
  const editionSupported = !/home/i.test(raw.edition)
  const featureEnabled = raw.featureState === 'enabled'
  const vmmsRunning = raw.vmmsStatus.toLowerCase() === 'running'
  const detected = raw.getVm || featureEnabled
  const ready = featureEnabled && raw.getVm && vmmsRunning && raw.firmwareVirtualization && editionSupported
  const reasons: string[] = []

  if (!editionSupported) {
    reasons.push(
      `${raw.edition} does not include Hyper-V. VYRON needs Windows 11 Pro, Enterprise, or Education (or Windows 10 Pro and above) for the Hyper-V backend.`
    )
  }
  if (!raw.firmwareVirtualization) {
    reasons.push('CPU virtualization (Intel VT-x or AMD-V) is off in the firmware. Turn it on in BIOS/UEFI settings.')
  }
  if (!featureEnabled) {
    if (raw.featureState === 'disabled') {
      reasons.push('The Windows feature "Hyper-V" is turned off. Enable it in "Turn Windows features on or off", then restart Windows.')
    } else if (raw.featureState === 'absent') {
      reasons.push('The Windows feature "Hyper-V" is not present on this edition of Windows.')
    } else {
      reasons.push('VYRON could not read the Hyper-V Windows feature state.')
    }
  }
  if (featureEnabled && !raw.getVm) {
    reasons.push('The Hyper-V PowerShell module was not found. Turn on "Hyper-V" and its Management Tools in Windows features.')
  }
  if (raw.getVm && !vmmsRunning) {
    reasons.push(`The Hyper-V Virtual Machine Management service (vmms) is not running (state: ${raw.vmmsStatus || 'unknown'}).`)
  }
  if (ready && !raw.hypervisorPresent) {
    reasons.push('The hypervisor is not active yet. Restart Windows after you enable Hyper-V.')
  }

  return {
    backend: 'hyperv',
    name: 'Hyper-V',
    detected,
    ready,
    admin: raw.admin,
    elevationRequired: !raw.admin,
    featureState: (['enabled', 'disabled', 'absent'].includes(raw.featureState) ? raw.featureState : 'unknown') as BackendCapabilities['featureState'],
    hypervisorPresent: raw.hypervisorPresent,
    firmwareVirtualization: raw.firmwareVirtualization,
    slatSupported: raw.slat,
    edition: raw.edition,
    editionSupported,
    reasons,
    // These capabilities describe what the Hyper-V backend supports.
    // The UI disables them when the backend is not ready.
    features: {
      lifecycle: true,
      pauseResume: true,
      console: raw.vmconnect,
      snapshots: true,
      clone: true,
      configEdit: true,
      diskExpand: true,
      sharedFolders: false,
      clipboard: false,
      dragAndDrop: false,
      seamlessMode: false,
      startFromIso: true,
      existingDisk: true,
      exportImport: true
    }
  }
}

export async function getCapabilities(): Promise<{ capabilities: BackendCapabilities; raw: DetectRaw | null; error?: string }> {
  const res = await detectRaw()
  if (!res.ok || !res.data) {
    const fallback: BackendCapabilities = {
      backend: 'hyperv',
      name: 'Hyper-V',
      detected: false,
      ready: false,
      admin: false,
      elevationRequired: true,
      featureState: 'unknown',
      hypervisorPresent: false,
      firmwareVirtualization: false,
      slatSupported: false,
      edition: 'Unknown',
      editionSupported: false,
      reasons: [res.error ?? 'VYRON could not read the backend status.'],
      features: {
        lifecycle: true,
        pauseResume: true,
        console: false,
        snapshots: true,
        clone: true,
        configEdit: true,
        diskExpand: true,
        sharedFolders: false,
        clipboard: false,
        dragAndDrop: false,
        seamlessMode: false,
        startFromIso: true,
        existingDisk: true,
        exportImport: true
      }
    }
    return { capabilities: fallback, raw: null, error: res.error }
  }
  return { capabilities: buildCapabilities(res.data), raw: res.data }
}

/* ---------------- VM listing ---------------- */

export interface BackendVmInfo {
  name: string
  state: string
}

export async function listBackendVms(): Promise<PsResult<BackendVmInfo[]>> {
  const body = `
$items = @(Get-VM -ErrorAction Stop | ForEach-Object { [pscustomobject]@{ name = [string]$_.Name; state = [string]$_.State } })
@{ items = $items }
`
  const res = await runPowerShell<{ items: BackendVmInfo | BackendVmInfo[] }>(body)
  if (!res.ok || !res.data) return { ok: false, error: res.error ?? 'Could not read the VM list from Hyper-V.', detail: res.detail }
  return { ok: true, data: asArray(res.data.items) }
}

export async function listSwitches(): Promise<PsResult<{ name: string; type: string; status: string }[]>> {
  const body = `
$items = @(Get-VMSwitch -ErrorAction Stop | ForEach-Object {
  [pscustomobject]@{
    name = [string]$_.Name
    type = [string]$_.SwitchType
    status = [string]$_.NetAdapterInterfaceDescription
  }
})
@{ items = $items }
`
  const res = await runPowerShell<{ items: { name: string; type: string; status: string } | { name: string; type: string; status: string }[] }>(body)
  if (!res.ok || !res.data) return { ok: false, error: res.error ?? 'Could not read the virtual switches.', detail: res.detail }
  return { ok: true, data: asArray(res.data.items) }
}

/* ---------------- VM creation ---------------- */

const CREATE_BODY = `
$name = [string]$a.name
$vmPath = [string]$a.vmPath
$diskPath = [string]$a.diskPath
if (Get-VM -Name $name -ErrorAction SilentlyContinue) { throw "A Hyper-V virtual machine named '" + $name + "' already exists." }
if (-not $a.useExistingDisk) { if (Test-Path -LiteralPath $diskPath) { throw "A disk file already exists at: " + $diskPath } }
$dirExisted = Test-Path -LiteralPath $vmPath
New-Item -ItemType Directory -Force -Path $vmPath | Out-Null
$diskParent = Split-Path -Parent $diskPath
if ($diskParent) { New-Item -ItemType Directory -Force -Path $diskParent | Out-Null }
$createdVm = $false
try {
  New-VM -Name $name -Path $vmPath -MemoryStartupBytes ([int64]$a.memoryMb * 1MB) -Generation 1 -ErrorAction Stop | Out-Null
  $createdVm = $true
  Set-VMProcessor -VMName $name -Count ([int]$a.cpuCount) -ErrorAction Stop
  Set-VMMemory -VMName $name -DynamicMemoryEnabled $false -StartupBytes ([int64]$a.memoryMb * 1MB) -ErrorAction Stop
  if ($a.useExistingDisk) {
    if (-not (Test-Path -LiteralPath $diskPath)) { throw ("The existing virtual disk was not found: " + $diskPath) }
    Add-VMHardDiskDrive -VMName $name -Path $diskPath -ErrorAction Stop
  } else {
    $sizeBytes = [int64]$a.diskSizeGb * 1GB
    if ([string]$a.diskFormat -eq 'fixed') {
      New-VHD -Path $diskPath -SizeBytes $sizeBytes -Fixed -ErrorAction Stop | Out-Null
    } else {
      New-VHD -Path $diskPath -SizeBytes $sizeBytes -Dynamic -ErrorAction Stop | Out-Null
    }
    Add-VMHardDiskDrive -VMName $name -Path $diskPath -ErrorAction Stop
  }
  if ($a.isoPath) {
    Add-VMDvdDrive -VMName $name -Path ([string]$a.isoPath) -ErrorAction Stop
    Set-VMBios -VMName $name -StartupOrder @('CD','IDE','LegacyNetworkAdapter','Floppy') -ErrorAction Stop | Out-Null
  }
  $mode = [string]$a.networkMode
  if ($mode -ne 'none') {
    $switchName = [string]$a.switchName
    if (-not $switchName) {
      $def = Get-VMSwitch -Name 'Default Switch' -ErrorAction SilentlyContinue
      if (-not $def) { throw 'The Hyper-V Default Switch was not found. Create a switch in Hyper-V Manager or choose another network mode.' }
      $switchName = 'Default Switch'
    }
    $sw = Get-VMSwitch -Name $switchName -ErrorAction SilentlyContinue
    if (-not $sw) { throw "Virtual switch '" + $switchName + "' was not found. Create it in Hyper-V Manager or choose another network mode." }
    Connect-VMNetworkAdapter -VMName $name -Name 'Network Adapter' -SwitchName $switchName -ErrorAction Stop
  } else {
    Remove-VMNetworkAdapter -VMName $name -ErrorAction SilentlyContinue
  }
  $diskGb = 0
  try { $diskGb = [math]::Round((Get-VHD -Path $diskPath -ErrorAction Stop).Size / 1GB) } catch {}
  [pscustomobject]@{ name = $name; state = [string](Get-VM -Name $name).State; diskSizeGb = [int]$diskGb }
} catch {
  $reason = $_.Exception.Message
  if ($createdVm) { try { Remove-VM -Name $name -Force -ErrorAction SilentlyContinue } catch {} }
  try { if (-not $a.useExistingDisk) { if (Test-Path -LiteralPath $diskPath) { Remove-Item -LiteralPath $diskPath -Force -ErrorAction SilentlyContinue } } } catch {}
  if ((-not $dirExisted) -and (Test-Path -LiteralPath $vmPath)) {
    try { Remove-Item -LiteralPath $vmPath -Recurse -Force -ErrorAction SilentlyContinue } catch {}
  }
  throw ("VM creation failed and the partial VM was removed. " + $reason)
}
`

export async function backendCreateVm(spec: CreateVmSpec, capabilities: BackendCapabilities): Promise<PsResult<{ name: string; state: string; diskSizeGb?: number }>> {
  return runPowerShell<{ name: string; state: string; diskSizeGb?: number }>(
    CREATE_BODY,
    {
      name: spec.name,
      vmPath: spec.vmPath,
      diskPath: spec.diskPath,
      useExistingDisk: Boolean(spec.useExistingDisk),
      diskSizeGb: spec.diskSizeGb,
      diskFormat: spec.diskFormat,
      isoPath: spec.isoPath,
      cpuCount: spec.cpuCount,
      memoryMb: spec.memoryMb,
      networkMode: spec.network.mode,
      switchName: spec.network.switchName
    },
    { elevated: capabilities.elevationRequired }
  )
}

/* ---------------- Lifecycle ---------------- */

const ACTION_BODY = `
$name = [string]$a.name
$vm = Get-VM -Name $name -ErrorAction Stop
$action = [string]$a.action
switch ($action) {
  'start' { if ($vm.State -eq 'Off') { Start-VM -VM $vm -ErrorAction Stop } }
  'shutdown' {
    if ($vm.State -eq 'Running') { Stop-VM -VM $vm -Shutdown -ErrorAction Stop }
    elseif ($vm.State -eq 'Off') { throw 'The virtual machine is already powered off.' }
    else { throw ('The virtual machine is ' + $vm.State + '. Resume it or power it off instead.') }
  }
  'turnOff' { if ($vm.State -ne 'Off') { Stop-VM -VM $vm -TurnOff -Force -ErrorAction Stop } }
  'restart' {
    if ($vm.State -eq 'Off') { Start-VM -VM $vm -ErrorAction Stop }
    elseif ($vm.State -eq 'Paused') { throw 'The virtual machine is paused. Resume it before you restart it.' }
    else { Stop-VM -VM $vm -TurnOff -Force -ErrorAction Stop; Start-Sleep -Milliseconds 800; Start-VM -VM $name -ErrorAction Stop }
  }
  'pause' {
    if ($vm.State -eq 'Running') { Suspend-VM -VM $vm -ErrorAction Stop }
    else { throw 'Only a running virtual machine can be paused.' }
  }
  'resume' {
    if ($vm.State -eq 'Paused') { Resume-VM -VM $vm -ErrorAction Stop }
    else { throw 'The virtual machine is not paused.' }
  }
  default { throw ('Unknown action: ' + $action) }
}
Start-Sleep -Milliseconds 500
$state = [string](Get-VM -Name $name -ErrorAction Stop).State
[pscustomobject]@{ name = $name; state = $state }
`

export async function backendAction(
  name: string,
  action: 'start' | 'shutdown' | 'turnOff' | 'restart' | 'pause' | 'resume',
  capabilities: BackendCapabilities
): Promise<PsResult<{ name: string; state: string }>> {
  return runPowerShell<{ name: string; state: string }>(ACTION_BODY, { name, action }, { elevated: capabilities.elevationRequired })
}

export async function getVmState(name: string): Promise<VMState> {
  const body = `
$vm = Get-VM -Name ([string]$a.name) -ErrorAction Stop
[pscustomobject]@{ state = [string]$vm.State }
`
  const res = await runPowerShell<{ state: string }>(body, { name })
  if (!res.ok || !res.data) return 'unknown'
  return mapState(res.data.state)
}

/* ---------------- Deletion ---------------- */

const DELETE_BODY = `
$name = [string]$a.name
$vm = Get-VM -Name $name -ErrorAction SilentlyContinue
if ($vm) { Remove-VM -VM $vm -Force -ErrorAction Stop }
$removed = @()
if ($a.deleteFiles) {
  foreach ($p in @($a.paths)) {
    $target = [string]$p
    if (-not $target) { continue }
    if (-not ($target -match '^[A-Za-z]:\\\\')) { continue }
    if (Test-Path -LiteralPath $target) {
      Remove-Item -LiteralPath $target -Recurse -Force -ErrorAction Stop
      $removed += $target
    }
  }
}
@{ unregistered = [bool]$vm; removed = @($removed) }
`

export async function backendDeleteVm(
  name: string,
  paths: string[],
  deleteFiles: boolean,
  capabilities: BackendCapabilities
): Promise<PsResult<{ unregistered: boolean; removed: string[] }>> {
  const safePaths = paths.filter((p) => /^[A-Za-z]:\\/.test(p) && p.replace(/\\/g, '').length > 3)
  const res = await runPowerShell<{ unregistered: boolean; removed: string | string[] }>(
    DELETE_BODY,
    { name, deleteFiles, paths: safePaths },
    { elevated: capabilities.elevationRequired }
  )
  if (!res.ok || !res.data) return { ok: false, error: res.error, detail: res.detail }
  return { ok: true, data: { unregistered: Boolean(res.data.unregistered), removed: asArray(res.data.removed) } }
}

/* ---------------- Config update ---------------- */

const UPDATE_BODY = `
$name = [string]$a.name
$vm = Get-VM -Name $name -ErrorAction Stop
if ($vm.State -ne 'Off') { throw 'Power off the virtual machine before you change its hardware settings.' }
if ([int]$a.cpuCount -gt 0) { Set-VMProcessor -VMName $name -Count ([int]$a.cpuCount) -ErrorAction Stop }
if ([int]$a.memoryMb -gt 0) { Set-VMMemory -VMName $name -DynamicMemoryEnabled $false -StartupBytes ([int64]$a.memoryMb * 1MB) -ErrorAction Stop }
if ([int]$a.diskSizeGb -gt 0) {
  $diskPath = [string]$a.diskPath
  $vhd = Get-VHD -Path $diskPath -ErrorAction Stop
  $wanted = [int64]$a.diskSizeGb * 1GB
  if ($wanted -gt $vhd.Size) { Resize-VHD -Path $diskPath -SizeBytes $wanted -ErrorAction Stop }
}
if ($a.hasIso) {
  if ($a.isoPath) {
    $dvd = Get-VMDvdDrive -VMName $name -ErrorAction SilentlyContinue
    if ($dvd) { Set-VMDvdDrive -VMName $name -Path ([string]$a.isoPath) -ErrorAction Stop }
    else { Add-VMDvdDrive -VMName $name -Path ([string]$a.isoPath) -ErrorAction Stop }
    Set-VMBios -VMName $name -StartupOrder @('CD','IDE','LegacyNetworkAdapter','Floppy') -ErrorAction SilentlyContinue | Out-Null
  } else {
    $dvd = Get-VMDvdDrive -VMName $name -ErrorAction SilentlyContinue
    if ($dvd) { Set-VMDvdDrive -VMName $name -Path $null -ErrorAction Stop }
  }
}
if ($a.hasNetwork) {
  $mode = [string]$a.networkMode
  if ($mode -eq 'none') {
    Disconnect-VMNetworkAdapter -VMName $name -ErrorAction Stop
  } else {
    $switchName = [string]$a.switchName
    if (-not $switchName) { $switchName = 'Default Switch' }
    $sw = Get-VMSwitch -Name $switchName -ErrorAction SilentlyContinue
    if (-not $sw) { throw ("Virtual switch '" + $switchName + "' was not found.") }
    $nic = Get-VMNetworkAdapter -VMName $name -ErrorAction Stop | Select-Object -First 1
    if (-not $nic) { Add-VMNetworkAdapter -VMName $name -SwitchName $switchName -ErrorAction Stop | Out-Null }
    else { Connect-VMNetworkAdapter -VMNetworkAdapter $nic -SwitchName $switchName -ErrorAction Stop }
  }
}
[pscustomobject]@{ name = $name; updated = $true }
`

export async function backendUpdateVm(args: {
  name: string
  cpuCount: number
  memoryMb: number
  diskSizeGb: number
  diskPath: string
  hasIso: boolean
  isoPath: string | null
  hasNetwork: boolean
  networkMode: string
  switchName: string
  capabilities: BackendCapabilities
}): Promise<PsResult<{ name: string; updated: boolean }>> {
  const { capabilities, ...payload } = args
  return runPowerShell<{ name: string; updated: boolean }>(UPDATE_BODY, payload, { elevated: capabilities.elevationRequired })
}

/* ---------------- Checkpoints ---------------- */

function mapCheckpoints(raw: unknown): CheckpointInfo[] {
  return asArray(raw as { id: string; name: string; createdAt: string; parentId: string | null }[]).map((c) => ({
    id: String(c.id),
    name: String(c.name),
    createdAt: String(c.createdAt),
    parentId: c.parentId ? String(c.parentId) : null,
    isBaseline: String(c.name) === BASELINE_CHECKPOINT
  }))
}

const LIST_CHECKPOINTS_BODY = `
$name = [string]$a.name
$items = @(Get-VMSnapshot -VMName $name -ErrorAction Stop | ForEach-Object {
  [pscustomobject]@{
    id = [string]$_.Id
    name = [string]$_.Name
    createdAt = $_.CreationTime.ToString('o')
    parentId = if ($_.ParentSnapshotId) { [string]$_.ParentSnapshotId } else { $null }
  }
})
@{ items = $items }
`

export async function backendListCheckpoints(name: string): Promise<PsResult<CheckpointInfo[]>> {
  const res = await runPowerShell<{ items: unknown }>(LIST_CHECKPOINTS_BODY, { name })
  if (!res.ok || !res.data) return { ok: false, error: res.error ?? 'Could not read checkpoints.', detail: res.detail }
  return { ok: true, data: mapCheckpoints(res.data.items) }
}

const CREATE_CHECKPOINT_BODY = `
$name = [string]$a.name
$snapName = [string]$a.snapshotName
$existing = Get-VMSnapshot -VMName $name -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq $snapName }
if ($existing) { throw ("A checkpoint named '" + $snapName + "' already exists for this virtual machine.") }
Checkpoint-VM -VMName $name -SnapshotName $snapName -ErrorAction Stop
[pscustomobject]@{ name = $snapName; created = $true }
`

export async function backendCreateCheckpoint(name: string, snapshotName: string, capabilities: BackendCapabilities): Promise<PsResult<{ created: boolean }>> {
  return runPowerShell<{ created: boolean }>(CREATE_CHECKPOINT_BODY, { name, snapshotName }, { elevated: capabilities.elevationRequired })
}

const RESTORE_CHECKPOINT_BODY = `
$name = [string]$a.name
$snap = Get-VMSnapshot -VMName $name -ErrorAction Stop | Where-Object { $_.Id.ToString() -eq [string]$a.checkpointId }
if (-not $snap) { throw 'The checkpoint was not found. Refresh the list and try again.' }
$vm = Get-VM -Name $name -ErrorAction Stop
if ($vm.State -ne 'Off') { Stop-VM -VM $vm -TurnOff -Force -ErrorAction Stop; Start-Sleep -Milliseconds 800 }
Restore-VMSnapshot -VMSnapshot $snap -Confirm:$false -ErrorAction Stop
[pscustomobject]@{ restored = $true }
`

export async function backendRestoreCheckpoint(name: string, checkpointId: string, capabilities: BackendCapabilities): Promise<PsResult<{ restored: boolean }>> {
  return runPowerShell<{ restored: boolean }>(RESTORE_CHECKPOINT_BODY, { name, checkpointId }, { elevated: capabilities.elevationRequired })
}

const DELETE_CHECKPOINT_BODY = `
$name = [string]$a.name
$snap = Get-VMSnapshot -VMName $name -ErrorAction Stop | Where-Object { $_.Id.ToString() -eq [string]$a.checkpointId }
if (-not $snap) { throw 'The checkpoint was not found. Refresh the list and try again.' }
Remove-VMSnapshot -VMSnapshot $snap -Confirm:$false -ErrorAction Stop
[pscustomobject]@{ deleted = $true }
`

export async function backendDeleteCheckpoint(name: string, checkpointId: string, capabilities: BackendCapabilities): Promise<PsResult<{ deleted: boolean }>> {
  return runPowerShell<{ deleted: boolean }>(DELETE_CHECKPOINT_BODY, { name, checkpointId }, { elevated: capabilities.elevationRequired })
}

/* ---------------- Clone ---------------- */

const CLONE_BODY = `
$src = Get-VM -Name ([string]$a.sourceName) -ErrorAction Stop
if ($src.State -ne 'Off') { throw 'Power off the source virtual machine before you clone it.' }
$dest = [string]$a.destinationPath
$exportRoot = Join-Path $dest '__vyron-export'
if (Test-Path -LiteralPath $exportRoot) { Remove-Item -LiteralPath $exportRoot -Recurse -Force -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force -Path $exportRoot | Out-Null
try {
  Export-VM -VM $src -Path $exportRoot -ErrorAction Stop | Out-Null
  $vmcx = Get-ChildItem -Path $exportRoot -Recurse -Filter *.vmcx -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $vmcx) { throw 'Export did not produce a VM configuration file.' }
  $newVmPath = Join-Path $dest 'Config'
  $newVhdPath = Join-Path $dest 'Virtual Hard Disks'
  New-Item -ItemType Directory -Force -Path $newVmPath | Out-Null
  New-Item -ItemType Directory -Force -Path $newVhdPath | Out-Null
  Import-VM -Path $vmcx.FullName -Copy -GenerateNewId -VirtualMachinePath $newVmPath -VhdDestinationPath $newVhdPath -ErrorAction Stop | Out-Null
  $imported = Get-VM | Where-Object { $_.Path -like ($newVmPath + '*') } | Select-Object -First 1
  if (-not $imported) { throw 'Import did not register a new virtual machine.' }
  Rename-VM -VM $imported -NewName ([string]$a.newName) -ErrorAction Stop
  $disk = Get-VMHardDiskDrive -VMName ([string]$a.newName) -ErrorAction SilentlyContinue | Select-Object -First 1
  [pscustomobject]@{
    name = [string]$a.newName
    vmPath = $newVmPath
    diskPath = if ($disk) { [string]$disk.Path } else { '' }
  }
} finally {
  try { if (Test-Path -LiteralPath $exportRoot) { Remove-Item -LiteralPath $exportRoot -Recurse -Force -ErrorAction SilentlyContinue } } catch {}
}
`

export async function backendCloneVm(
  sourceName: string,
  newName: string,
  destinationPath: string,
  capabilities: BackendCapabilities
): Promise<PsResult<{ name: string; vmPath: string; diskPath: string }>> {
  return runPowerShell<{ name: string; vmPath: string; diskPath: string }>(
    CLONE_BODY,
    { sourceName, newName, destinationPath },
    { elevated: capabilities.elevationRequired }
  )
}

/* ---------------- Export / import VM packages ---------------- */

const EXPORT_BODY = `
$name = [string]$a.name
$vm = Get-VM -Name $name -ErrorAction Stop
if ($vm.State -ne 'Off') { throw 'Power off the virtual machine before you export it.' }
$dest = [string]$a.folder
if (-not (Test-Path -LiteralPath $dest)) { New-Item -ItemType Directory -Force -Path $dest | Out-Null }
Export-VM -VM $vm -Path $dest -ErrorAction Stop | Out-Null
[pscustomobject]@{ path = (Join-Path $dest $name) }
`

export async function backendExportVm(name: string, folder: string, capabilities: BackendCapabilities): Promise<PsResult<{ path: string }>> {
  return runPowerShell<{ path: string }>(EXPORT_BODY, { name, folder }, { elevated: capabilities.elevationRequired })
}

const IMPORT_BODY = `
$folder = [string]$a.folder
$newName = [string]$a.name
if (-not (Test-Path -LiteralPath $folder)) { throw ('The selected folder was not found: ' + $folder) }
$vmcx = Get-ChildItem -LiteralPath $folder -Recurse -Filter *.vmcx -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $vmcx) { throw 'No .vmcx configuration file was found. Select the folder of an exported Hyper-V virtual machine.' }
if (Get-VM -Name $newName -ErrorAction SilentlyContinue) { throw ("A Hyper-V virtual machine named '" + $newName + "' already exists.") }
$imported = $null
if ([string]$a.mode -eq 'register') {
  Import-VM -Path $vmcx.FullName -Register -ErrorAction Stop | Out-Null
  $srcDir = Split-Path -Parent $vmcx.FullName
  $imported = Get-VM | Where-Object { $_.Path -and ((Split-Path -Parent ([string]$_.Path)) -eq $srcDir -or [string]$_.Path -eq $srcDir) } | Select-Object -First 1
} else {
  $dest = [string]$a.destination
  $newVmPath = Join-Path $dest 'Config'
  $newVhdPath = Join-Path $dest 'Virtual Hard Disks'
  New-Item -ItemType Directory -Force -Path $newVmPath | Out-Null
  New-Item -ItemType Directory -Force -Path $newVhdPath | Out-Null
  Import-VM -Path $vmcx.FullName -Copy -GenerateNewId -VirtualMachinePath $newVmPath -VhdDestinationPath $newVhdPath -ErrorAction Stop | Out-Null
  $imported = Get-VM | Where-Object { $_.Path -like ($newVmPath + '*') } | Select-Object -First 1
}
if (-not $imported) { throw 'The import finished, but VYRON could not find the registered virtual machine.' }
Rename-VM -VM $imported -NewName $newName -ErrorAction Stop
$vm = Get-VM -Name $newName -ErrorAction Stop
$disk = Get-VMHardDiskDrive -VMName $newName -ErrorAction SilentlyContinue | Select-Object -First 1
$diskPath = if ($disk) { [string]$disk.Path } else { '' }
$diskGb = 0
if ($diskPath -and (Test-Path -LiteralPath $diskPath)) { try { $diskGb = [math]::Round((Get-VHD -Path $diskPath -ErrorAction Stop).Size / 1GB) } catch {} }
$nic = Get-VMNetworkAdapter -VMName $newName -ErrorAction SilentlyContinue | Select-Object -First 1
$switchName = ''
$netMode = 'none'
if ($nic) {
  $switchName = [string]$nic.SwitchName
  if ($switchName) {
    $netMode = 'external'
    if ($switchName -eq 'Default Switch') { $netMode = 'default-switch' }
    else {
      $sw = Get-VMSwitch -Name $switchName -ErrorAction SilentlyContinue
      if ($sw -and ([string]$sw.SwitchType -eq 'Internal')) { $netMode = 'internal' }
    }
  }
}
[pscustomobject]@{
  name = $newName
  vmPath = ([string]$vm.Path)
  diskPath = $diskPath
  diskSizeGb = [int]$diskGb
  cpuCount = [int]$vm.ProcessorCount
  memoryMb = [int]([int64]$vm.MemoryStartup / 1MB)
  switchName = $switchName
  networkMode = $netMode
  state = [string]$vm.State
}
`

export interface ImportVmRaw {
  name: string
  vmPath: string
  diskPath: string
  diskSizeGb: number
  cpuCount: number
  memoryMb: number
  switchName: string
  networkMode: string
  state: string
}

export async function backendImportVm(
  folder: string,
  newName: string,
  mode: 'copy' | 'register',
  destination: string,
  capabilities: BackendCapabilities
): Promise<PsResult<ImportVmRaw>> {
  return runPowerShell<ImportVmRaw>(IMPORT_BODY, { folder, name: newName, mode, destination }, { elevated: capabilities.elevationRequired })
}

/* ---------------- Console ---------------- */

export function openConsoleWindow(vmName: string): { ok: boolean; error?: string } {
  if (process.platform !== 'win32') return { ok: false, error: 'The console is only available on Windows.' }
  const exe = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'vmconnect.exe')
  if (!fs.existsSync(exe)) {
    return {
      ok: false,
      error:
        'vmconnect.exe was not found. Install the Hyper-V Management Tools (VM Connect) from "Turn Windows features on or off" to open VM consoles.'
    }
  }
  try {
    const child = spawn(exe, ['localhost', vmName], { detached: true, stdio: 'ignore', windowsHide: false })
    child.unref()
    return { ok: true }
  } catch (err) {
    log('ERROR', 'Failed to open VM console', err instanceof Error ? err.message : String(err))
    return { ok: false, error: 'Could not open the VM Connect console. See the log for details.' }
  }
}

/* ---------------- Helper ---------------- */

export function vmFolderFor(meta: VirtualMachine): string {
  return meta.vmPath
}

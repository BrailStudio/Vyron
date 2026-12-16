import type { BackendCapabilities, CheckpointInfo, CreateVmSpec, VirtualMachine, VMState } from '@shared/types'
import type { PsResult } from '../powershell'
import * as store from '../store'
import * as hyperv from './hyperv'
import * as qemu from './qemu'

export type DetectRaw = hyperv.DetectRaw
export const BASELINE_CHECKPOINT = hyperv.BASELINE_CHECKPOINT

/*
 * Backend router.
 * Hyper-V is used when it is ready. QEMU with WHPX is used when Hyper-V is not
 * available (for example on Windows 11 Home) and QEMU is ready. Every VM keeps its
 * own backend id, so each operation is sent to the backend that owns that VM.
 */

function isHomeEdition(raw: hyperv.DetectRaw | null): boolean {
  return /home/i.test(raw?.edition ?? '')
}

export async function getCapabilities(): Promise<{ capabilities: BackendCapabilities; raw: hyperv.DetectRaw | null; error?: string }> {
  const hv = await hyperv.getCapabilities()
  const qCaps = qemu.getCapabilities(hv.raw)
  let chosen: BackendCapabilities
  if (hv.capabilities.ready) chosen = hv.capabilities
  else if (qCaps.ready) chosen = qCaps
  else if (hv.capabilities.detected || !isHomeEdition(hv.raw)) chosen = hv.capabilities
  else chosen = qCaps
  return { capabilities: chosen, raw: hv.raw, error: hv.error }
}

export function mapState(state: string | undefined): VMState {
  return hyperv.mapState(state)
}

function backendOf(vm: VirtualMachine | undefined): 'hyperv' | 'qemu' {
  return vm?.backend === 'qemu' ? 'qemu' : 'hyperv'
}

function findVm(name: string): VirtualMachine | undefined {
  const key = name.trim().toLowerCase()
  return store.loadStore().vms.find((v) => v.name.trim().toLowerCase() === key)
}

export async function listBackendVms(): Promise<PsResult<{ name: string; state: string }[]>> {
  const vms = store.loadStore().vms
  const out: { name: string; state: string }[] = []
  const hvVms = vms.filter((v) => backendOf(v) === 'hyperv')
  if (hvVms.length > 0) {
    const res = await hyperv.listBackendVms()
    if (res.ok && res.data) out.push(...res.data)
    else if (res.error) {
      // Hyper-V may be absent on this PC. QEMU VMs can still report their state.
      for (const vm of hvVms) out.push({ name: vm.name, state: 'unknown' })
    }
  }
  for (const vm of vms) {
    if (backendOf(vm) !== 'qemu') continue
    out.push({ name: vm.name, state: await qemu.state(vm) })
  }
  return { ok: true, data: out }
}

export async function listSwitches(): Promise<PsResult<{ name: string; type: string; status: string }[]>> {
  const caps = (await getCapabilities()).capabilities
  if (caps.backend === 'qemu') return { ok: true, data: [] }
  return hyperv.listSwitches()
}

export async function backendCreateVm(
  spec: CreateVmSpec,
  capabilities: BackendCapabilities
): Promise<PsResult<{ name: string; state: string; diskSizeGb?: number }>> {
  if (capabilities.backend === 'qemu') return qemu.createVm(spec)
  return hyperv.backendCreateVm(spec, capabilities)
}

export async function backendAction(
  name: string,
  action: 'start' | 'shutdown' | 'turnOff' | 'restart' | 'pause' | 'resume',
  capabilities: BackendCapabilities
): Promise<PsResult<{ name: string; state: string }>> {
  const vm = findVm(name)
  if (backendOf(vm) === 'qemu' && vm) return qemu.action(vm, action)
  return hyperv.backendAction(name, action, capabilities)
}

export async function getVmState(name: string): Promise<VMState> {
  const vm = findVm(name)
  if (backendOf(vm) === 'qemu' && vm) return qemu.state(vm)
  return hyperv.getVmState(name)
}

export async function backendDeleteVm(
  name: string,
  paths: string[],
  deleteFiles: boolean,
  capabilities: BackendCapabilities
): Promise<PsResult<{ unregistered: boolean; removed: string[] }>> {
  const vm = findVm(name)
  if (backendOf(vm) === 'qemu' && vm) {
    const targets = deleteFiles ? Array.from(new Set([...paths, vm.vmPath])) : []
    return qemu.deleteVm(vm, targets, deleteFiles)
  }
  return hyperv.backendDeleteVm(name, paths, deleteFiles, capabilities)
}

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
  const vm = findVm(args.name)
  if (backendOf(vm) === 'qemu') {
    const { capabilities: _caps, ...rest } = args
    return qemu.updateVm(rest)
  }
  return hyperv.backendUpdateVm(args)
}

export async function backendListCheckpoints(name: string): Promise<PsResult<CheckpointInfo[]>> {
  const vm = findVm(name)
  if (backendOf(vm) === 'qemu' && vm) return qemu.listCheckpoints(vm)
  return hyperv.backendListCheckpoints(name)
}

export async function backendCreateCheckpoint(
  name: string,
  snapshotName: string,
  capabilities: BackendCapabilities
): Promise<PsResult<{ created: boolean }>> {
  const vm = findVm(name)
  if (backendOf(vm) === 'qemu' && vm) return qemu.createCheckpoint(vm, snapshotName)
  return hyperv.backendCreateCheckpoint(name, snapshotName, capabilities)
}

export async function backendRestoreCheckpoint(
  name: string,
  checkpointId: string,
  capabilities: BackendCapabilities
): Promise<PsResult<{ restored: boolean }>> {
  const vm = findVm(name)
  if (backendOf(vm) === 'qemu' && vm) return qemu.restoreCheckpoint(vm, checkpointId)
  return hyperv.backendRestoreCheckpoint(name, checkpointId, capabilities)
}

export async function backendDeleteCheckpoint(
  name: string,
  checkpointId: string,
  capabilities: BackendCapabilities
): Promise<PsResult<{ deleted: boolean }>> {
  const vm = findVm(name)
  if (backendOf(vm) === 'qemu' && vm) return qemu.deleteCheckpoint(vm, checkpointId)
  return hyperv.backendDeleteCheckpoint(name, checkpointId, capabilities)
}

export async function backendCloneVm(
  sourceName: string,
  newName: string,
  destinationPath: string,
  capabilities: BackendCapabilities
): Promise<PsResult<{ name: string; vmPath: string; diskPath: string }>> {
  const vm = findVm(sourceName)
  if (backendOf(vm) === 'qemu' && vm) return qemu.cloneVm(vm, newName, destinationPath)
  return hyperv.backendCloneVm(sourceName, newName, destinationPath, capabilities)
}

export async function backendExportVm(
  name: string,
  folder: string,
  capabilities: BackendCapabilities
): Promise<PsResult<{ path: string }>> {
  const vm = findVm(name)
  if (backendOf(vm) === 'qemu' && vm) return qemu.exportVm(vm, folder)
  return hyperv.backendExportVm(name, folder, capabilities)
}

export async function backendImportVm(
  folder: string,
  newName: string,
  mode: 'copy' | 'register',
  destination: string,
  capabilities: BackendCapabilities
): Promise<PsResult<hyperv.ImportVmRaw>> {
  if (capabilities.backend === 'qemu') return qemu.importVm(folder, newName, mode, destination)
  return hyperv.backendImportVm(folder, newName, mode, destination, capabilities)
}

export function openConsoleWindow(vmName: string): { ok: boolean; error?: string } {
  const vm = findVm(vmName)
  if (backendOf(vm) === 'qemu') {
    return {
      ok: false,
      error: 'The QEMU backend opens its own VM window when the virtual machine starts. VYRON does not attach a separate console.'
    }
  }
  return hyperv.openConsoleWindow(vmName)
}

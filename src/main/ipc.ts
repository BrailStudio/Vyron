import { BrowserWindow, app, clipboard, dialog, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { spawn } from 'node:child_process'
import type {
  AppInfo,
  BackendCapabilities,
  CheckpointInfo,
  CreateVmSpec,
  DeleteVmOptions,
  DiagnosticExport,
  ImportVmRequest,
  PreferencesPatch,
  ReadinessReport,
  UninstallScope,
  UpdateCheckResult,
  UserPreferences,
  VirtualMachine,
  VMOperation,
  VmConfigUpdate
} from '@shared/types'
import { validateConfigUpdate, validateCreateSpec, validateFolderPath, validateVmName, type HostLimits } from '@shared/validate'
import { APP_AUTHOR, APP_FOUNDER, APP_NAME, APP_TAGLINE, APP_VERSION, CHANGELOG } from '@shared/defaults'
import * as store from './store'
import * as hyperv from './backend'
import { getReadiness } from './diagnostics'
import { dataFolder, log, readLogTail, redact } from './logger'
import type { CreateProgress } from '@shared/api'

let lastReadiness: ReadinessReport | null = null
let capsCache: { caps: BackendCapabilities; at: number } | null = null

function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

function emitVms(): void {
  broadcast('evt:vms', store.loadStore().vms)
}

function emitActivity(): void {
  broadcast('evt:activity', store.loadStore().operations.slice().reverse())
}

function emitProgress(p: CreateProgress): void {
  broadcast('evt:progress', p)
}

async function getCaps(force = false): Promise<{ capabilities: BackendCapabilities; raw: hyperv.DetectRaw | null }> {
  if (!force && capsCache && Date.now() - capsCache.at < 8000) {
    return { capabilities: capsCache.caps, raw: null }
  }
  const res = await hyperv.getCapabilities()
  capsCache = { caps: res.capabilities, at: Date.now() }
  return res
}

async function getHostLimits(): Promise<HostLimits | null> {
  const { report } = await getReadiness()
  lastReadiness = report
  capsCache = { caps: report.backend, at: Date.now() }
  if (!report.cpu.logicalProcessors || !report.memory.totalMb) return null
  return {
    logicalProcessors: report.cpu.logicalProcessors,
    totalMemoryMb: report.memory.totalMb,
    freeMemoryMb: report.memory.freeMb,
    freeDiskGb: report.disk.freeGb
  }
}

async function runOp<T>(
  meta: { vmId: string | null; vmName: string; operationType: string; summary: string },
  fn: () => Promise<T>,
  progress?: (percent: number, stage: string, message: string) => void
): Promise<T> {
  const op: VMOperation = {
    id: randomUUID(),
    vmId: meta.vmId,
    vmName: meta.vmName,
    operationType: meta.operationType,
    startedAt: new Date().toISOString(),
    completedAt: null,
    status: 'running',
    errorCode: null,
    summary: meta.summary,
    detail: null
  }
  store.addOperation(op)
  emitActivity()
  try {
    const data = await fn()
    store.updateOperation(op.id, { status: 'success', completedAt: new Date().toISOString() })
    log('INFO', `${meta.operationType}: ${meta.summary} (success)`)
    emitActivity()
    return data
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    store.updateOperation(op.id, {
      status: 'failed',
      completedAt: new Date().toISOString(),
      errorCode: 'OPERATION_FAILED',
      detail: redact(message)
    })
    log('ERROR', `${meta.operationType}: ${meta.summary} failed`, message)
    emitActivity()
    throw new Error(cleanError(message))
  } finally {
    void progress
  }
}

function cleanError(message: string | undefined): string {
  const text = (message ?? 'The operation failed.').trim()
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

function requireVm(id: string): VirtualMachine {
  const vm = store.loadStore().vms.find((v) => v.id === id)
  if (!vm) throw new Error('This virtual machine is no longer in the VYRON library. Refresh the library.')
  return vm
}

function nowIso(): string {
  return new Date().toISOString()
}

function uniqueFolderName(base: string, parent: string): string {
  let candidate = path.join(parent, base)
  let n = 2
  while (fs.existsSync(candidate)) {
    candidate = path.join(parent, `${base} (${n})`)
    n += 1
  }
  return candidate
}

function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0)
  const pb = b.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d > 0 ? 1 : -1
  }
  return 0
}

export function registerIpc(): void {
  /* ---------------- System ---------------- */

  ipcMain.handle('system:check', async () => {
    const { report } = await getReadiness()
    lastReadiness = report
    capsCache = { caps: report.backend, at: Date.now() }
    return report
  })

  ipcMain.handle('system:capabilities', async () => {
    const { capabilities } = await getCaps(true)
    return capabilities
  })

  ipcMain.handle('system:switches', async () => {
    const caps = (await getCaps()).capabilities
    if (!caps.detected) return { ok: false, switches: [], error: `${caps.name} tools are not available on this PC.` }
    const res = await hyperv.listSwitches()
    if (!res.ok) return { ok: false, switches: [], error: res.error }
    return { ok: true, switches: res.data ?? [] }
  })

  ipcMain.handle('system:info', async (): Promise<AppInfo> => {
    return {
      name: APP_NAME,
      version: APP_VERSION,
      author: APP_AUTHOR,
      founder: APP_FOUNDER,
      tagline: APP_TAGLINE,
      platform: `${process.platform} ${process.arch}`,
      isPackaged: app.isPackaged,
      dataFolder: dataFolder(),
      changelog: CHANGELOG
    }
  })

  /* ---------------- Preferences ---------------- */

  ipcMain.handle('prefs:get', async (): Promise<UserPreferences> => store.getPreferences())

  ipcMain.handle('prefs:set', async (_e, patch: PreferencesPatch): Promise<UserPreferences> => {
    return store.applyPreferencesPatch(patch)
  })

  ipcMain.handle('prefs:reset', async (): Promise<UserPreferences> => store.resetPreferences())

  /* ---------------- Dialogs ---------------- */

  ipcMain.handle('dialog:iso', async (): Promise<string | null> => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const res = await dialog.showOpenDialog(win, {
      title: 'Select an installation ISO',
      properties: ['openFile'],
      filters: [{ name: 'Disk images', extensions: ['iso'] }]
    })
    if (res.canceled || !res.filePaths[0]) return null
    return res.filePaths[0]
  })

  ipcMain.handle('dialog:disk', async (): Promise<string | null> => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const res = await dialog.showOpenDialog(win, {
      title: 'Select an existing virtual disk',
      properties: ['openFile'],
      filters: [{ name: 'Virtual disks', extensions: ['vhdx', 'vhd', 'qcow2', 'qcow', 'img', 'raw'] }]
    })
    if (res.canceled || !res.filePaths[0]) return null
    return res.filePaths[0]
  })

  ipcMain.handle('dialog:folder', async (_e, defaultPath?: string): Promise<string | null> => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const res = await dialog.showOpenDialog(win, {
      title: 'Select a folder',
      defaultPath: defaultPath && defaultPath.trim() ? defaultPath : undefined,
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || !res.filePaths[0]) return null
    return res.filePaths[0]
  })

  /* ---------------- VM library ---------------- */

  ipcMain.handle('vms:list', async (): Promise<VirtualMachine[]> => store.loadStore().vms)

  ipcMain.handle('vms:sync', async (): Promise<VirtualMachine[]> => {
    const caps = (await getCaps()).capabilities
    const snapshot = store.loadStore()
    if (!caps.detected) return snapshot.vms
    const res = await hyperv.listBackendVms()
    if (!res.ok || !res.data) {
      log('WARN', 'VM state sync failed', res.error)
      return snapshot.vms
    }
    const byName = new Map<string, string>()
    for (const item of res.data) byName.set(item.name.toLowerCase(), item.state)
    let changed = false
    for (const vm of snapshot.vms) {
      const raw = byName.get(vm.name.toLowerCase())
      // A VM that is not known to the backend stays as saved only when the backend cannot be reached.
      const next = raw === undefined ? (caps.ready ? 'unknown' : vm.lastKnownState) : hyperv.mapState(raw)
      if (vm.lastKnownState !== next) {
        vm.lastKnownState = next
        changed = true
      }
    }
    if (changed) {
      store.saveStore(snapshot)
      emitVms()
    }
    return snapshot.vms
  })

  ipcMain.handle('vms:create', async (_e, rawSpec: CreateVmSpec): Promise<VirtualMachine> => {
    const caps = (await getCaps(true)).capabilities
    if (!caps.ready) {
      throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready. Open Help & Diagnostics.`)
    }
    const spec: CreateVmSpec = {
      ...rawSpec,
      useExistingDisk: Boolean(rawSpec.useExistingDisk),
      name: rawSpec.name.trim(),
      vmPath: rawSpec.vmPath.trim(),
      diskPath: rawSpec.diskPath.trim(),
      isoPath: rawSpec.isoPath ? rawSpec.isoPath.trim() : null,
      tags: (rawSpec.tags ?? []).map((t) => t.trim()).filter(Boolean)
    }
    // QEMU uses qcow2 disks. Keep the name of the file but use the .qcow2 extension.
    if (caps.backend === 'qemu' && !spec.useExistingDisk && !/\.(qcow2|qcow)$/i.test(spec.diskPath)) {
      spec.diskPath = spec.diskPath.replace(/\.(vhdx|vhd)$/i, '') + '.qcow2'
    }
    const host = await getHostLimits()
    const existing = store.loadStore().vms
    const check = validateCreateSpec(spec, existing, host)
    if (check.errors.length) throw new Error(check.errors.join(' '))

    const id = randomUUID()
    const created = await runOp(
      { vmId: id, vmName: spec.name, operationType: 'create', summary: `Create VM "${spec.name}"` },
      async () => {
        emitProgress({ vmId: id, stage: 'validate', message: `Checking the VM name with ${caps.name}`, percent: 10 })
        const list = await hyperv.listBackendVms()
        if (list.ok && list.data?.some((v) => v.name.toLowerCase() === spec.name.toLowerCase())) {
          throw new Error(`A ${caps.name} virtual machine named "${spec.name}" already exists. Choose another name.`)
        }
        emitProgress({
          vmId: id,
          stage: 'create',
          message: `Creating the virtual machine with ${caps.name}. Approve the Windows permission prompt if it appears.`,
          percent: 30
        })
        const res = await hyperv.backendCreateVm(spec, caps)
        if (!res.ok || !res.data) {
          log('ERROR', `${caps.name} VM creation failed`, `${res.error}\n${res.detail ?? ''}`)
          throw new Error(res.error ?? `${caps.name} could not create the virtual machine.`)
        }
        emitProgress({ vmId: id, stage: 'save', message: 'Saving VM details to the body', percent: 85 })
        const timestamp = nowIso()
        const vm: VirtualMachine = {
          id,
          name: spec.name,
          backend: caps.backend,
          guestOsFamily: spec.guestOsFamily,
          guestOsLabel: spec.guestOsLabel,
          guestOsVersion: spec.guestOsVersion,
          vmPath: spec.vmPath,
          diskPath: spec.diskPath,
          diskSizeGb: spec.useExistingDisk && res.data.diskSizeGb && res.data.diskSizeGb > 0 ? res.data.diskSizeGb : spec.useExistingDisk ? 0 : spec.diskSizeGb,
          diskFormat: spec.diskFormat,
          isoPath: spec.isoPath,
          cpuCount: spec.cpuCount,
          memoryMb: spec.memoryMb,
          network: { mode: spec.network.mode, switchName: spec.network.switchName || (spec.network.mode === 'default-switch' ? 'Default Switch' : '') },
          display: { width: 1280, height: 800 },
          integration: { sharedFolderHostPath: null, clipboard: false },
          tags: spec.tags,
          isDisposable: spec.isDisposable,
          expiresAt: spec.isDisposable ? spec.expiresAt : null,
          createdAt: timestamp,
          updatedAt: timestamp,
          lastKnownState: hyperv.mapState(res.data.state),
          notes: spec.notes ?? ''
        }
        store.upsertVm(vm)
        emitVms()
        if (spec.startAfterCreate) {
          emitProgress({ vmId: id, stage: 'start', message: 'Starting the virtual machine', percent: 92 })
          const startRes = await hyperv.backendAction(spec.name, 'start', caps)
          if (startRes.ok && startRes.data) {
            vm.lastKnownState = hyperv.mapState(startRes.data.state)
            vm.updatedAt = nowIso()
            store.upsertVm(vm)
            emitVms()
          } else {
            log('WARN', 'VM created but start failed', startRes.error)
          }
        }
        emitProgress({ vmId: id, stage: 'done', message: 'Virtual machine created', percent: 100 })
        return vm
      }
    )
    return created
  })

  ipcMain.handle('vms:update', async (_e, id: string, patch: VmConfigUpdate): Promise<VirtualMachine> => {
    const caps = (await getCaps(true)).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    const vm = requireVm(id)
    const host = await getHostLimits()
    const check = validateConfigUpdate(vm, patch, host)
    if (check.errors.length) throw new Error(check.errors.join(' '))

    const nextCpu = patch.cpuCount ?? vm.cpuCount
    const nextMem = patch.memoryMb ?? vm.memoryMb
    const nextDisk = patch.diskSizeGb ?? vm.diskSizeGb
    const hardwareChange = nextCpu !== vm.cpuCount || nextMem !== vm.memoryMb || nextDisk !== vm.diskSizeGb || patch.network !== undefined || patch.isoPath !== undefined
    if (hardwareChange && vm.lastKnownState !== 'stopped' && vm.lastKnownState !== 'unknown') {
      throw new Error('Power off the virtual machine before you change its hardware settings.')
    }
    if (patch.isoPath && !/\.iso$/i.test(patch.isoPath)) throw new Error('Installation media must be an .iso file.')

    return runOp(
      { vmId: vm.id, vmName: vm.name, operationType: 'update-config', summary: `Update settings for "${vm.name}"` },
      async () => {
        if (hardwareChange) {
          const res = await hyperv.backendUpdateVm({
            name: vm.name,
            cpuCount: nextCpu !== vm.cpuCount ? nextCpu : 0,
            memoryMb: nextMem !== vm.memoryMb ? nextMem : 0,
            diskSizeGb: nextDisk !== vm.diskSizeGb ? nextDisk : 0,
            diskPath: vm.diskPath,
            hasIso: patch.isoPath !== undefined,
            isoPath: patch.isoPath ?? null,
            hasNetwork: patch.network !== undefined,
            networkMode: patch.network?.mode ?? 'none',
            switchName: patch.network?.switchName ?? '',
            capabilities: caps
          })
          if (!res.ok) {
            log('ERROR', `${caps.name} config update failed`, `${res.error}\n${res.detail ?? ''}`)
            throw new Error(res.error ?? `${caps.name} could not apply the settings. The existing configuration was not changed.`)
          }
        }
        vm.cpuCount = nextCpu
        vm.memoryMb = nextMem
        vm.diskSizeGb = nextDisk
        if (patch.network) vm.network = patch.network
        if (patch.isoPath !== undefined) vm.isoPath = patch.isoPath
        if (patch.notes !== undefined) vm.notes = patch.notes
        if (patch.tags !== undefined) vm.tags = patch.tags
        vm.updatedAt = nowIso()
        store.upsertVm(vm)
        emitVms()
        return vm
      }
    )
  })

  ipcMain.handle('vms:remove', async (_e, id: string, options: DeleteVmOptions): Promise<{ removed: string[] }> => {
    const vm = requireVm(id)
    const caps = (await getCaps(true)).capabilities
    const deleteFiles = Boolean(options.deleteFiles)
    const unregister = Boolean(options.unregister) || deleteFiles

    return runOp(
      { vmId: vm.id, vmName: vm.name, operationType: deleteFiles ? 'delete-vm-files' : 'remove-vm', summary: deleteFiles ? `Delete VM "${vm.name}" and its files` : `Remove VM registration "${vm.name}"` },
      async () => {
        const removed: string[] = []
        if (unregister) {
          if (!caps.detected && !deleteFiles) {
            throw new Error(`${caps.name} is not available on this PC, so VYRON cannot remove the VM registration.`)
          }
          const paths = deleteFiles ? Array.from(new Set([vm.diskPath, vm.vmPath])) : []
          const res = await hyperv.backendDeleteVm(vm.name, paths, deleteFiles, caps)
          if (!res.ok) throw new Error(res.error ?? `${caps.name} could not remove the virtual machine.`)
          if (deleteFiles) removed.push(...(res.data?.removed ?? []))
        }
        store.removeVmFromStore(id)
        emitVms()
        return { removed }
      }
    )
  })

  ipcMain.handle('vms:action', async (_e, id: string, action: 'start' | 'shutdown' | 'turnOff' | 'restart' | 'pause' | 'resume'): Promise<VirtualMachine> => {
    const caps = (await getCaps(true)).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    const vm = requireVm(id)
    const labels: Record<string, string> = {
      start: 'Start',
      shutdown: 'Shut down',
      turnOff: 'Power off',
      restart: 'Restart',
      pause: 'Pause',
      resume: 'Resume'
    }
    if (action === 'pause' && !caps.features.pauseResume) throw new Error('This backend does not support pausing virtual machines.')
    if (action === 'resume' && !caps.features.pauseResume) throw new Error('This backend does not support resuming virtual machines.')

    return runOp(
      { vmId: vm.id, vmName: vm.name, operationType: `vm-${action}`, summary: `${labels[action] ?? action} "${vm.name}"` },
      async () => {
        if (action === 'start') {
          vm.lastKnownState = 'starting'
          vm.updatedAt = nowIso()
          store.upsertVm(vm)
          emitVms()
        } else if (action === 'shutdown' || action === 'turnOff') {
          vm.lastKnownState = 'stopping'
          vm.updatedAt = nowIso()
          store.upsertVm(vm)
          emitVms()
        }
        try {
          const res = await hyperv.backendAction(vm.name, action, caps)
          if (!res.ok || !res.data) {
            log('ERROR', `${caps.name} ${action} failed`, `${res.error}\n${res.detail ?? ''}`)
            throw new Error(res.error ?? `${caps.name} could not ${labels[action]?.toLowerCase() ?? action} the virtual machine.`)
          }
          vm.lastKnownState = hyperv.mapState(res.data.state)
          vm.updatedAt = nowIso()
          store.upsertVm(vm)
          emitVms()
          return vm
        } catch (err) {
          // Restore a truthful state from the backend after a failure.
          const state = await hyperv.getVmState(vm.name)
          vm.lastKnownState = state === 'unknown' ? 'stopped' : state
          vm.updatedAt = nowIso()
          store.upsertVm(vm)
          emitVms()
          throw err
        }
      }
    )
  })

  ipcMain.handle('vms:console', async (_e, id: string): Promise<void> => {
    const caps = (await getCaps()).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    if (!caps.features.console) {
      throw new Error(
        caps.backend === 'qemu'
          ? 'The QEMU backend opens its own VM window when a VM starts. VYRON does not attach a separate console.'
          : 'VM Connect is not installed. Add "Hyper-V Management Tools" in Windows features.'
      )
    }
    const vm = requireVm(id)
    const state = vm.lastKnownState
    if (state !== 'running' && state !== 'paused') {
      throw new Error('Start the virtual machine before you open its console.')
    }
    const res = hyperv.openConsoleWindow(vm.name)
    if (!res.ok) throw new Error(res.error ?? 'Could not open the console.')
    store.addOperation({
      id: randomUUID(),
      vmId: vm.id,
      vmName: vm.name,
      operationType: 'open-console',
      startedAt: nowIso(),
      completedAt: nowIso(),
      status: 'success',
      errorCode: null,
      summary: `Open console for "${vm.name}"`,
      detail: null
    })
    emitActivity()
  })

  /* ---------------- Checkpoints ---------------- */

  ipcMain.handle('vms:checkpoints', async (_e, id: string): Promise<CheckpointInfo[]> => {
    const caps = (await getCaps()).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    const vm = requireVm(id)
    const res = await hyperv.backendListCheckpoints(vm.name)
    if (!res.ok) throw new Error(res.error ?? 'Could not read checkpoints.')
    return res.data ?? []
  })

  ipcMain.handle('vms:checkpoint:create', async (_e, id: string, name: string): Promise<CheckpointInfo[]> => {
    const caps = (await getCaps(true)).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    if (!caps.features.snapshots) throw new Error('This backend does not support checkpoints.')
    const vm = requireVm(id)
    const clean = name.trim().replace(/[<>:"/\\|?*]/g, '').slice(0, 60)
    if (!clean) throw new Error('Enter a label for the checkpoint.')
    return runOp(
      { vmId: vm.id, vmName: vm.name, operationType: 'checkpoint-create', summary: `Create checkpoint "${clean}" for "${vm.name}"` },
      async () => {
        const res = await hyperv.backendCreateCheckpoint(vm.name, clean, caps)
        if (!res.ok) throw new Error(res.error ?? 'Could not create the checkpoint.')
        const list = await hyperv.backendListCheckpoints(vm.name)
        return list.data ?? []
      }
    )
  })

  ipcMain.handle('vms:checkpoint:restore', async (_e, id: string, checkpointId: string): Promise<void> => {
    const caps = (await getCaps(true)).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    const vm = requireVm(id)
    await runOp(
      { vmId: vm.id, vmName: vm.name, operationType: 'checkpoint-restore', summary: `Restore "${vm.name}" to checkpoint` },
      async () => {
        const res = await hyperv.backendRestoreCheckpoint(vm.name, checkpointId, caps)
        if (!res.ok) throw new Error(res.error ?? 'Could not restore the checkpoint.')
        vm.lastKnownState = 'stopped'
        vm.updatedAt = nowIso()
        store.upsertVm(vm)
        emitVms()
      }
    )
  })

  ipcMain.handle('vms:checkpoint:delete', async (_e, id: string, checkpointId: string): Promise<CheckpointInfo[]> => {
    const caps = (await getCaps(true)).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    const vm = requireVm(id)
    return runOp(
      { vmId: vm.id, vmName: vm.name, operationType: 'checkpoint-delete', summary: `Delete a checkpoint of "${vm.name}"` },
      async () => {
        const res = await hyperv.backendDeleteCheckpoint(vm.name, checkpointId, caps)
        if (!res.ok) throw new Error(res.error ?? 'Could not delete the checkpoint.')
        const list = await hyperv.backendListCheckpoints(vm.name)
        return list.data ?? []
      }
    )
  })

  ipcMain.handle('vms:baseline', async (_e, id: string): Promise<CheckpointInfo[]> => {
    const caps = (await getCaps(true)).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    const vm = requireVm(id)
    return runOp(
      { vmId: vm.id, vmName: vm.name, operationType: 'sandbox-baseline', summary: `Set baseline for sandbox "${vm.name}"` },
      async () => {
        const existing = await hyperv.backendListCheckpoints(vm.name)
        if (existing.ok && existing.data?.some((c) => c.isBaseline)) {
          return existing.data
        }
        const res = await hyperv.backendCreateCheckpoint(vm.name, hyperv.BASELINE_CHECKPOINT, caps)
        if (!res.ok) throw new Error(res.error ?? 'Could not create the baseline checkpoint.')
        const list = await hyperv.backendListCheckpoints(vm.name)
        return list.data ?? []
      }
    )
  })

  ipcMain.handle('vms:sandbox:reset', async (_e, id: string): Promise<VirtualMachine> => {
    const caps = (await getCaps(true)).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    const vm = requireVm(id)
    if (!vm.isDisposable) throw new Error('Only developer sandbox virtual machines can be reset. Normal VMs are never reset automatically.')
    return runOp(
      { vmId: vm.id, vmName: vm.name, operationType: 'sandbox-reset', summary: `Reset sandbox "${vm.name}" to baseline` },
      async () => {
        const list = await hyperv.backendListCheckpoints(vm.name)
        if (!list.ok) throw new Error(list.error ?? 'Could not read checkpoints.')
        const baseline = (list.data ?? []).find((c) => c.isBaseline)
        if (!baseline) {
          throw new Error('This sandbox has no baseline yet. Install the guest, then select "Set baseline" before you reset.')
        }
        const res = await hyperv.backendRestoreCheckpoint(vm.name, baseline.id, caps)
        if (!res.ok) throw new Error(res.error ?? 'Could not reset the sandbox.')
        vm.lastKnownState = 'stopped'
        vm.updatedAt = nowIso()
        store.upsertVm(vm)
        emitVms()
        return vm
      }
    )
  })

  /* ---------------- Clone ---------------- */

  ipcMain.handle('vms:clone', async (_e, id: string, newNameRaw: string): Promise<VirtualMachine> => {
    const caps = (await getCaps(true)).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    if (!caps.features.clone) throw new Error('This backend does not support cloning.')
    const source = requireVm(id)
    const newName = newNameRaw.trim()
    const existing = store.loadStore().vms
    const nameError = validateVmName(newName, existing)
    if (nameError) throw new Error(nameError)
    if (source.lastKnownState !== 'stopped' && source.lastKnownState !== 'unknown') {
      throw new Error('Power off the source virtual machine before you clone it.')
    }
    const prefs = store.getPreferences()
    const dest = uniqueFolderName(newName, prefs.defaultVmFolder)
    const cloneId = randomUUID()

    return runOp(
      { vmId: cloneId, vmName: newName, operationType: 'clone', summary: `Clone "${source.name}" to "${newName}"` },
      async () => {
        const res = await hyperv.backendCloneVm(source.name, newName, dest, caps)
        if (!res.ok || !res.data) {
          log('ERROR', `${caps.name} clone failed`, `${res.error}\n${res.detail ?? ''}`)
          throw new Error(res.error ?? `${caps.name} could not clone the virtual machine.`)
        }
        const timestamp = nowIso()
        const vm: VirtualMachine = {
          ...source,
          id: cloneId,
          name: newName,
          vmPath: res.data.vmPath || path.join(dest, 'Config'),
          diskPath: res.data.diskPath || source.diskPath,
          tags: Array.from(new Set([...source.tags, 'clone'])),
          isDisposable: false,
          expiresAt: null,
          createdAt: timestamp,
          updatedAt: timestamp,
          lastKnownState: 'stopped'
        }
        store.upsertVm(vm)
        emitVms()
        return vm
      }
    )
  })

  /* ---------------- Export / import ---------------- */

  ipcMain.handle('vms:export', async (_e, id: string, folder: string): Promise<{ path: string }> => {
    const caps = (await getCaps(true)).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    if (!caps.features.exportImport) throw new Error('This backend does not support VM export.')
    const vm = requireVm(id)
    const folderError = validateFolderPath(folder, 'Export folder')
    if (folderError) throw new Error(folderError)
    if (vm.lastKnownState !== 'stopped' && vm.lastKnownState !== 'unknown') {
      throw new Error('Power off the virtual machine before you export it.')
    }
    return runOp(
      { vmId: vm.id, vmName: vm.name, operationType: 'export-vm', summary: `Export "${vm.name}" to a VM package` },
      async () => {
        const res = await hyperv.backendExportVm(vm.name, folder, caps)
        if (!res.ok || !res.data) {
          log('ERROR', `${caps.name} export failed`, `${res.error}\n${res.detail ?? ''}`)
          throw new Error(res.error ?? `${caps.name} could not export the virtual machine.`)
        }
        return { path: res.data.path || path.join(folder, vm.name) }
      }
    )
  })

  ipcMain.handle('vms:import', async (_e, request: ImportVmRequest): Promise<VirtualMachine> => {
    const caps = (await getCaps(true)).capabilities
    if (!caps.ready) throw new Error(caps.reasons[0] ?? `${caps.name} backend is not ready.`)
    if (!caps.features.exportImport) throw new Error('This backend does not support VM import.')
    const folder = String(request?.folder ?? '').trim()
    const folderError = validateFolderPath(folder, 'Import folder')
    if (folderError) throw new Error(folderError)
    const mode = request.mode === 'register' ? 'register' : 'copy'
    const newName = String(request.name ?? '').trim()
    const existing = store.loadStore().vms
    const nameError = validateVmName(newName, existing)
    if (nameError) throw new Error(nameError)
    const prefs = store.getPreferences()
    const dest = uniqueFolderName(newName, prefs.defaultVmFolder)
    const id = randomUUID()

    return runOp(
      { vmId: id, vmName: newName, operationType: 'import-vm', summary: `Import VM package as "${newName}" (${mode})` },
      async () => {
        const list = await hyperv.listBackendVms()
        if (list.ok && list.data?.some((v) => v.name.toLowerCase() === newName.toLowerCase())) {
          throw new Error(`A ${caps.name} virtual machine named "${newName}" already exists. Choose another name.`)
        }
        const res = await hyperv.backendImportVm(folder, newName, mode, dest, caps)
        if (!res.ok || !res.data) {
          log('ERROR', `${caps.name} import failed`, `${res.error}\n${res.detail ?? ''}`)
          throw new Error(res.error ?? `${caps.name} could not import the virtual machine.`)
        }
        const raw = res.data
        const netMode: VirtualMachine['network']['mode'] =
          raw.networkMode === 'default-switch' || raw.networkMode === 'external' || raw.networkMode === 'internal' || raw.networkMode === 'none'
            ? raw.networkMode
            : raw.switchName
              ? 'external'
              : 'none'
        const timestamp = nowIso()
        const vm: VirtualMachine = {
          id,
          name: newName,
          backend: caps.backend,
          guestOsFamily: 'other',
          guestOsLabel: 'Imported VM',
          guestOsVersion: '',
          vmPath: raw.vmPath || (mode === 'copy' ? path.join(dest, 'Config') : folder),
          diskPath: raw.diskPath || '',
          diskSizeGb: Number(raw.diskSizeGb) || 0,
          diskFormat: 'dynamic',
          isoPath: null,
          cpuCount: Math.max(1, Number(raw.cpuCount) || 1),
          memoryMb: Math.max(512, Number(raw.memoryMb) || 512),
          network: { mode: netMode, switchName: raw.switchName || (netMode === 'default-switch' ? 'Default Switch' : '') },
          display: { width: 1280, height: 800 },
          integration: { sharedFolderHostPath: null, clipboard: false },
          tags: ['imported'],
          isDisposable: false,
          expiresAt: null,
          createdAt: timestamp,
          updatedAt: timestamp,
          lastKnownState: hyperv.mapState(raw.state),
          notes: `Imported from ${folder}`
        }
        store.upsertVm(vm)
        emitVms()
        return vm
      }
    )
  })

  /* ---------------- Activity ---------------- */

  ipcMain.handle('activity:list', async (): Promise<VMOperation[]> => store.loadStore().operations.slice().reverse())

  ipcMain.handle('activity:clear', async (): Promise<void> => {
    store.clearOperations()
    emitActivity()
  })

  /* ---------------- Diagnostics ---------------- */

  ipcMain.handle('diag:export', async (): Promise<DiagnosticExport | null> => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const prefs = store.getPreferences()
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const res = await dialog.showSaveDialog(win, {
      title: 'Export VYRON diagnostics',
      defaultPath: path.join(app.getPath('documents'), `vyron-diagnostics-${stamp}.txt`),
      filters: [{ name: 'Text file', extensions: ['txt'] }]
    })
    if (res.canceled || !res.filePath) return null

    const { report } = await getReadiness()
    const s = store.loadStore()
    const info: AppInfo = {
      name: APP_NAME,
      version: APP_VERSION,
      author: APP_AUTHOR,
      founder: APP_FOUNDER,
      tagline: APP_TAGLINE,
      platform: `${process.platform} ${process.arch}`,
      isPackaged: app.isPackaged,
      dataFolder: dataFolder(),
      changelog: CHANGELOG
    }
    const scrub = (text: string): string => {
      const base = redact(text)
      if (prefs.diagnosticIncludePaths) return base
      // Remove full user paths from diagnostics unless the user opted in.
      return base
        .replace(/[A-Za-z]:\\Users\\[^\\\r\n"']+/g, '%USERPROFILE%')
        .replace(/[A-Za-z]:\\(?:Documents|Downloads|Desktop|AppData)[^\r\n"']*/g, '[LOCAL_PATH]')
    }
    const parts: string[] = []
    parts.push('VYRON Diagnostics Export')
    parts.push('========================')
    parts.push(`Created: ${nowIso()}`)
    parts.push(`App: ${info.name} ${info.version} by ${info.author} (Founder: ${info.founder})`)
    parts.push(`Platform: ${info.platform} | Packaged: ${info.isPackaged}`)
    parts.push('')
    parts.push('NOTE: This file is created only when you ask for it. VYRON never uploads diagnostics.')
    parts.push('Credentials and secrets are redacted. Paths are reduced unless "Include full paths" is on in Privacy settings.')
    parts.push('')
    parts.push('--- System readiness ---')
    parts.push(scrub(JSON.stringify(report, null, 2)))
    parts.push('')
    parts.push('--- Preferred backend capabilities ---')
    parts.push(scrub(JSON.stringify(report.backend, null, 2)))
    parts.push('')
    parts.push('--- Virtual machines (metadata) ---')
    parts.push(
      scrub(
        JSON.stringify(
          s.vms.map((v) => ({
            id: v.id,
            name: v.name,
            guest: `${v.guestOsLabel} ${v.guestOsVersion}`,
            cpu: v.cpuCount,
            memoryMb: v.memoryMb,
            diskGb: v.diskSizeGb,
            state: v.lastKnownState,
            disposable: v.isDisposable
          })),
          null,
          2
        )
      )
    )
    parts.push('')
    parts.push('--- Recent operations ---')
    parts.push(scrub(JSON.stringify(s.operations.slice(-100), null, 2)))
    parts.push('')
    parts.push('--- Local log (tail) ---')
    parts.push(scrub(readLogTail(60000)))
    const content = scrub(parts.join('\n'))
    try {
      fs.writeFileSync(res.filePath, content, 'utf8')
    } catch (err) {
      throw new Error(`Could not write the diagnostics file: ${err instanceof Error ? err.message : String(err)}`)
    }
    const bytes = Buffer.byteLength(content, 'utf8')
    log('INFO', 'Diagnostics exported', res.filePath)
    return { path: res.filePath, bytes }
  })

  ipcMain.handle('diag:copy', async (_e, text: string): Promise<void> => {
    clipboard.writeText(String(text ?? ''))
  })

  /* ---------------- Updates ---------------- */

  ipcMain.handle('updates:check', async (): Promise<UpdateCheckResult> => {
    const checkedAt = nowIso()
    store.applyPreferencesPatch({ lastUpdateCheck: checkedAt })
    const repo = 'BrailStudio/Vyron'
    const base = {
      configured: true,
      currentVersion: APP_VERSION,
      checkedAt,
      releaseUrl: `https://github.com/${repo}/releases`
    }
    const fail = (message: string): UpdateCheckResult => ({
      ...base,
      status: 'error',
      latestVersion: null,
      notes: null,
      message
    })
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 12000)
      let res: Response
      try {
        res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
          headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'VYRON' },
          signal: controller.signal
        })
      } finally {
        clearTimeout(timer)
      }
      if (res.status === 404) {
        return {
          ...base,
          status: 'not-configured',
          latestVersion: null,
          notes: null,
          message: 'No published release was found on the VYRON release feed yet.'
        }
      }
      if (!res.ok) return fail(`The release feed responded with HTTP ${res.status}. Try again later.`)
      const data = (await res.json()) as { tag_name?: string; html_url?: string; body?: string; draft?: boolean; prerelease?: boolean }
      if (data.draft || data.prerelease || !data.tag_name) {
        return { ...base, status: 'not-configured', latestVersion: null, notes: null, message: 'The latest release on the feed is not a stable published version.' }
      }
      const latest = data.tag_name.replace(/^v/i, '')
      const cmp = compareVersions(latest, APP_VERSION)
      return {
        ...base,
        status: cmp > 0 ? 'available' : 'up-to-date',
        latestVersion: latest,
        releaseUrl: data.html_url ?? base.releaseUrl,
        notes: data.body ?? null,
        message:
          cmp > 0
            ? `VYRON ${latest} is available. Open the release page and download the installer from GitHub. VYRON does not download or install updates by itself, so you can check the checksum and signature first.`
            : `You have the latest stable version (${APP_VERSION}).`
      }
    } catch (err) {
      const msg = err instanceof Error && err.name === 'AbortError' ? 'The update check timed out.' : 'VYRON could not reach the release feed. Check your internet connection.'
      log('WARN', 'Update check failed', err instanceof Error ? err.message : String(err))
      return fail(msg)
    }
  })

  /* ---------------- Uninstall ---------------- */

  ipcMain.handle('uninstall:plan', async () => {
    const s = store.loadStore()
    return {
      appFiles: app.isPackaged ? [path.dirname(app.getPath('exe')), app.getPath('userData')] : [],
      settingsFolder: dataFolder(),
      vmFiles: s.vms.map((v) => ({ id: v.id, name: v.name, path: v.vmPath, diskPath: v.diskPath }))
    }
  })

  ipcMain.handle('uninstall:run', async (_e, scope: UninstallScope): Promise<{ removed: string[]; retained: string[] }> => {
    const removed: string[] = []
    const retained: string[] = []
    const caps = (await getCaps(true)).capabilities
    const s = store.loadStore()
    const deleteIds = new Set(scope.deleteVmFiles ?? [])

    for (const vm of s.vms) {
      const wantsDelete = deleteIds.has(vm.id)
      if (wantsDelete) {
        if (!caps.detected && !caps.ready) {
          retained.push(`VM files and registration for "${vm.name}" (${caps.name} is not available)`)
          continue
        }
        const res = await hyperv.backendDeleteVm(vm.name, [vm.diskPath, vm.vmPath], true, caps)
        if (res.ok) {
          store.removeVmFromStore(vm.id)
          removed.push(`VM files and registration for "${vm.name}"`)
        } else {
          retained.push(`VM "${vm.name}" (could not be removed: ${res.error})`)
        }
      } else if (scope.removeVmRegistrations) {
        if (!caps.detected && !caps.ready) {
          retained.push(`VM registration for "${vm.name}" (${caps.name} is not available)`)
          continue
        }
        const res = await hyperv.backendDeleteVm(vm.name, [], false, caps)
        if (res.ok) {
          store.removeVmFromStore(vm.id)
          removed.push(`VM registration for "${vm.name}" (files kept at ${vm.vmPath})`)
          retained.push(`VM files for "${vm.name}": ${vm.vmPath}`)
        } else {
          retained.push(`VM registration for "${vm.name}" (could not be removed: ${res.error})`)
        }
      } else {
        retained.push(`VM "${vm.name}" and its files: ${vm.vmPath}`)
      }
    }

    if (scope.removeSettings) {
      try {
        fs.rmSync(dataFolder(), { recursive: true, force: true })
        removed.push(`VYRON settings, preferences, and logs (${dataFolder()})`)
      } catch (err) {
        retained.push(`VYRON settings folder (could not be removed: ${err instanceof Error ? err.message : String(err)})`)
      }
    } else {
      retained.push(`VYRON settings and logs: ${dataFolder()}`)
    }

    if (scope.removeAppFiles) {
      if (app.isPackaged) {
        const uninstaller = path.join(path.dirname(app.getPath('exe')), 'Uninstall VYRON.exe')
        if (fs.existsSync(uninstaller)) {
          removed.push('VYRON application files (the Windows uninstaller starts now)')
          setTimeout(() => {
            try {
              spawn(uninstaller, ['/S'], { detached: true, stdio: 'ignore' }).unref()
            } catch {
              /* ignore */
            }
            app.quit()
          }, 1200)
        } else {
          retained.push('VYRON application files (uninstaller not found; remove VYRON from Windows Settings > Apps)')
        }
      } else {
        retained.push('VYRON application files (not removed in development mode)')
      }
    } else {
      retained.push('VYRON application files')
    }

    emitVms()
    return { removed, retained }
  })

}

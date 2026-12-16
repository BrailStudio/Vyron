import * as fs from 'node:fs'
import * as path from 'node:path'
import * as net from 'node:net'
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { BackendCapabilities, CheckpointInfo, CreateVmSpec, VirtualMachine, VMState } from '@shared/types'
import type { PsResult } from '../powershell'
import type { DetectRaw } from './hyperv'
import { log } from '../logger'

export const QEMU_MISSING_MESSAGE =
  'QEMU is not installed. Install QEMU for Windows so that qemu-system-x86_64.exe is available, or set the VYRON_QEMU_PATH environment variable to the full path of qemu-system-x86_64.exe.'

/* ---------------- Locate QEMU ---------------- */

export interface QemuPaths {
  system: string
  img: string
}

function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

export function findQemu(): QemuPaths | null {
  const exe = process.platform === 'win32' ? 'qemu-system-x86_64.exe' : 'qemu-system-x86_64'
  const imgExe = process.platform === 'win32' ? 'qemu-img.exe' : 'qemu-img'
  const candidates: string[] = []
  const envPath = process.env.VYRON_QEMU_PATH
  if (envPath) {
    candidates.push(envPath)
    const dir = path.dirname(envPath)
    candidates.push(path.join(dir, exe))
  }
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  if (resources) candidates.push(path.join(resources, 'qemu', exe))
  if (process.platform === 'win32') {
    candidates.push(path.join('C:\\Program Files\\qemu', exe))
    candidates.push(path.join('C:\\Program Files (x86)\\qemu', exe))
    const pathVar = process.env.PATH ?? process.env.Path ?? ''
    for (const dir of pathVar.split(path.delimiter)) {
      if (dir.trim()) candidates.push(path.join(dir.trim().replace(/^"|"$/g, ''), exe))
    }
  }
  for (const candidate of candidates) {
    if (isFile(candidate)) {
      const img = path.join(path.dirname(candidate), imgExe)
      return { system: candidate, img: isFile(img) ? img : imgExe }
    }
  }
  return null
}

/* ---------------- Capabilities ---------------- */

export function getCapabilities(raw: DetectRaw | null): BackendCapabilities {
  const q = findQemu()
  const reasons: string[] = []
  const platformState = raw?.platformState ?? 'unknown'

  if (!raw) {
    reasons.push('VYRON could not read the Windows status that QEMU needs.')
  } else {
    if (!raw.firmwareVirtualization) {
      reasons.push('CPU virtualization (Intel VT-x or AMD-V) is off in the firmware. Turn it on in BIOS/UEFI settings.')
    }
    if (platformState === 'disabled') {
      reasons.push(
        'The Windows feature "Windows Hypervisor Platform" is turned off. Open "Turn Windows features on or off", tick "Windows Hypervisor Platform", then restart Windows.'
      )
    } else if (platformState === 'absent') {
      reasons.push('The Windows feature "Windows Hypervisor Platform" is not present on this edition of Windows.')
    } else if (platformState !== 'enabled') {
      reasons.push('VYRON could not read the Windows Hypervisor Platform feature state.')
    }
    if (platformState === 'enabled' && !raw.hypervisorPresent) {
      reasons.push('The hypervisor is not active yet. Restart Windows after you enable Windows Hypervisor Platform.')
    }
  }
  if (!q) reasons.push(QEMU_MISSING_MESSAGE)

  const ready =
    Boolean(q) &&
    raw !== null &&
    raw.firmwareVirtualization &&
    platformState === 'enabled' &&
    raw.hypervisorPresent

  return {
    backend: 'qemu',
    name: 'QEMU',
    detected: Boolean(q),
    ready,
    admin: raw?.admin ?? false,
    // QEMU with user-mode networking does not need administrator permission.
    elevationRequired: false,
    featureState: (['enabled', 'disabled', 'absent'].includes(platformState) ? platformState : 'unknown') as BackendCapabilities['featureState'],
    hypervisorPresent: raw?.hypervisorPresent ?? false,
    firmwareVirtualization: raw?.firmwareVirtualization ?? false,
    slatSupported: raw?.slat ?? false,
    edition: raw?.edition ?? 'Unknown',
    editionSupported: true,
    reasons,
    features: {
      lifecycle: true,
      pauseResume: true,
      // QEMU shows its own window when a VM starts. VYRON does not attach a separate console.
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
}

/* ---------------- Helpers ---------------- */

interface QemuStateFile {
  pid: number
  port: number
  startedAt: string
}

interface CheckpointEntry {
  id: string
  name: string
  createdAt: string
  parentId: string | null
  tag: string
}

function stateFile(vm: VirtualMachine): string {
  return path.join(vm.vmPath, 'vyron-qemu.json')
}

function checkpointsFile(vm: VirtualMachine): string {
  return path.join(vm.vmPath, 'checkpoints.json')
}

function readState(vm: VirtualMachine): QemuStateFile | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile(vm), 'utf8')) as Partial<QemuStateFile>
    if (typeof parsed.pid === 'number' && typeof parsed.port === 'number') {
      return { pid: parsed.pid, port: parsed.port, startedAt: String(parsed.startedAt ?? '') }
    }
  } catch {
    /* ignore */
  }
  return null
}

function clearState(vm: VirtualMachine): void {
  try {
    fs.rmSync(stateFile(vm), { force: true })
  } catch {
    /* ignore */
  }
}

function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return code === 'EPERM'
  }
}

function readCheckpointFile(vm: VirtualMachine): CheckpointEntry[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(checkpointsFile(vm), 'utf8')) as CheckpointEntry[]
    return Array.isArray(parsed) ? parsed.filter((c) => c && typeof c.id === 'string' && typeof c.tag === 'string') : []
  } catch {
    return []
  }
}

function writeCheckpointFile(vm: VirtualMachine, list: CheckpointEntry[]): void {
  fs.mkdirSync(vm.vmPath, { recursive: true })
  fs.writeFileSync(checkpointsFile(vm), JSON.stringify(list, null, 2), 'utf8')
}

function driveFormat(diskPath: string): string {
  const ext = path.extname(diskPath).toLowerCase()
  if (ext === '.qcow2' || ext === '.qcow') return 'qcow2'
  if (ext === '.vhdx') return 'vhdx'
  if (ext === '.vhd') return 'vpc'
  return 'raw'
}

function isQcow2(diskPath: string): boolean {
  const ext = path.extname(diskPath).toLowerCase()
  return ext === '.qcow2' || ext === '.qcow'
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolve(port))
    })
  })
}

function runTool(file: string, args: string[], timeoutMs = 10 * 60 * 1000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      let code = 0
      if (error) {
        const e = error as NodeJS.ErrnoException & { code?: number | string }
        code = typeof e.code === 'number' ? e.code : 1
      }
      resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
    })
  })
}

function tailFile(file: string, maxChars = 1500): string {
  try {
    const text = fs.readFileSync(file, 'utf8')
    return text.trim().slice(-maxChars)
  } catch {
    return ''
  }
}

/* ---------------- QMP control channel ---------------- */

function qmpCommand(port: number, execute: string, args?: Record<string, unknown>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port })
    let buffer = ''
    let settled = false
    let timer: NodeJS.Timeout | null = null
    const finish = (err: Error | null, value?: unknown): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      socket.destroy()
      if (err) reject(err)
      else resolve(value)
    }
    timer = setTimeout(() => finish(new Error('QEMU did not answer the control command in time.')), 10000)
    socket.on('connect', () => {
      socket.write(JSON.stringify({ execute: 'qmp_capabilities', id: 0 }) + '\n')
    })
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      let idx = buffer.indexOf('\n')
      while (idx >= 0) {
        const line = buffer.slice(0, idx).trim()
        buffer = buffer.slice(idx + 1)
        idx = buffer.indexOf('\n')
        if (!line) continue
        let msg: { id?: number; error?: { desc?: string }; return?: unknown }
        try {
          msg = JSON.parse(line) as { id?: number; error?: { desc?: string }; return?: unknown }
        } catch {
          continue
        }
        if (msg.id === undefined) continue
        if (msg.id === 0) {
          if (msg.error) {
            finish(new Error(String(msg.error.desc ?? 'QEMU rejected the control connection.')))
            return
          }
          socket.write(JSON.stringify({ execute, arguments: args ?? {}, id: 1 }) + '\n')
        } else if (msg.id === 1) {
          if (msg.error) finish(new Error(String(msg.error.desc ?? `QEMU rejected the command "${execute}".`)))
          else finish(null, msg.return)
        }
      }
    })
    socket.on('error', (err) => finish(new Error(`Could not talk to the QEMU process: ${err.message}`)))
    socket.on('close', () => {
      if (!settled) finish(new Error('The QEMU process closed the control connection.'))
    })
  })
}

async function humanMonitor(port: number, commandLine: string): Promise<string> {
  const res = await qmpCommand(port, 'human-monitor-command', { 'command-line': commandLine })
  const text = String(res ?? '')
  if (/\berror\b/i.test(text) || /not found|could not|failed/i.test(text)) {
    throw new Error(text.trim() || `QEMU could not run "${commandLine}".`)
  }
  return text
}

/* ---------------- State ---------------- */

export async function state(vm: VirtualMachine): Promise<VMState> {
  const st = readState(vm)
  if (!st || !isAlive(st.pid)) {
    if (st) clearState(vm)
    return 'stopped'
  }
  try {
    const res = (await qmpCommand(st.port, 'query-status')) as { running?: boolean; status?: string } | null
    if (res && typeof res.status === 'string') {
      const s = res.status.toLowerCase()
      if (s === 'paused' || s === 'suspended') return 'paused'
      if (s === 'running') return 'running'
      if (s === 'shutdown' || s === 'prelaunch') return 'stopped'
    }
    if (res && res.running === false) return 'paused'
  } catch {
    /* The process is alive but busy. Report it as running. */
  }
  return 'running'
}

/* ---------------- Create ---------------- */

export async function createVm(spec: CreateVmSpec): Promise<PsResult<{ name: string; state: string; diskSizeGb?: number }>> {
  const q = findQemu()
  if (!q) return { ok: false, error: QEMU_MISSING_MESSAGE }
  if (spec.network.mode === 'external' || spec.network.mode === 'internal') {
    return {
      ok: false,
      error: 'The QEMU backend supports only "Default Switch (NAT)" and "Not connected" network modes. Choose one of these modes.'
    }
  }
  const dirExisted = fs.existsSync(spec.vmPath)
  let diskCreated = false
  try {
    if (spec.useExistingDisk) {
      if (!fs.existsSync(spec.diskPath)) throw new Error(`The existing virtual disk was not found: ${spec.diskPath}`)
    } else if (fs.existsSync(spec.diskPath)) {
      throw new Error(`A disk file already exists at: ${spec.diskPath}`)
    }
    fs.mkdirSync(spec.vmPath, { recursive: true })
    const diskParent = path.dirname(spec.diskPath)
    if (diskParent) fs.mkdirSync(diskParent, { recursive: true })

    let diskSizeGb = 0
    if (!spec.useExistingDisk) {
      const args = ['create', '-f', 'qcow2']
      if (spec.diskFormat === 'fixed') args.push('-o', 'preallocation=full')
      args.push(spec.diskPath, `${Math.max(1, Math.round(spec.diskSizeGb))}G`)
      const res = await runTool(q.img, args)
      if (res.code !== 0) {
        throw new Error(`qemu-img could not create the virtual disk. ${(res.stderr || res.stdout).trim().slice(0, 500)}`)
      }
      diskCreated = true
      diskSizeGb = Math.round(spec.diskSizeGb)
    } else {
      diskSizeGb = await virtualSizeGb(q.img, spec.diskPath)
    }
    return { ok: true, data: { name: spec.name, state: 'Off', diskSizeGb } }
  } catch (err) {
    if (diskCreated) {
      try {
        fs.rmSync(spec.diskPath, { force: true })
      } catch {
        /* ignore */
      }
    }
    if (!dirExisted) {
      try {
        fs.rmSync(spec.vmPath, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

async function virtualSizeGb(img: string, diskPath: string): Promise<number> {
  try {
    const res = await runTool(img, ['info', '--output=json', diskPath], 60000)
    if (res.code === 0) {
      const parsed = JSON.parse(res.stdout) as { 'virtual-size'?: number }
      if (typeof parsed['virtual-size'] === 'number' && parsed['virtual-size'] > 0) {
        return Math.round(parsed['virtual-size'] / (1024 * 1024 * 1024))
      }
    }
  } catch {
    /* ignore */
  }
  return 0
}

/* ---------------- Lifecycle ---------------- */

async function startVm(vm: VirtualMachine): Promise<PsResult<{ name: string; state: string }>> {
  const q = findQemu()
  if (!q) return { ok: false, error: QEMU_MISSING_MESSAGE }
  const current = await state(vm)
  if (current === 'running' || current === 'paused') return { ok: true, data: { name: vm.name, state: current === 'paused' ? 'Paused' : 'Running' } }
  if (vm.network.mode === 'external' || vm.network.mode === 'internal') {
    return { ok: false, error: 'The QEMU backend supports only "Default Switch (NAT)" and "Not connected" network modes. Change the network mode first.' }
  }
  if (!fs.existsSync(vm.diskPath)) {
    return { ok: false, error: `The virtual disk file was not found: ${vm.diskPath}` }
  }
  let port = 0
  try {
    port = await freePort()
  } catch (err) {
    return { ok: false, error: `Could not find a local control port for QEMU: ${err instanceof Error ? err.message : String(err)}` }
  }
  const args: string[] = [
    '-name',
    vm.name,
    '-m',
    String(vm.memoryMb),
    '-smp',
    String(vm.cpuCount),
    '-accel',
    'whpx',
    '-cpu',
    'max',
    '-rtc',
    'base=localtime',
    '-drive',
    `file=${vm.diskPath},format=${driveFormat(vm.diskPath)},if=ide,index=0`
  ]
  if (vm.isoPath && fs.existsSync(vm.isoPath)) {
    args.push('-drive', `file=${vm.isoPath},media=cdrom,if=ide,index=2,readonly=on`, '-boot', 'order=d')
  } else {
    args.push('-boot', 'order=c')
  }
  if (vm.network.mode === 'none') {
    args.push('-nic', 'none')
  } else {
    args.push('-nic', 'user,model=e1000')
  }
  args.push('-qmp', `tcp:127.0.0.1:${port},server=on,wait=off`)

  const logPath = path.join(vm.vmPath, 'qemu.log')
  try {
    fs.mkdirSync(vm.vmPath, { recursive: true })
    const fd = fs.openSync(logPath, 'a')
    try {
      const child = spawn(q.system, args, { detached: true, stdio: ['ignore', fd, fd], windowsHide: false })
      child.unref()
      if (!child.pid) return { ok: false, error: 'QEMU did not start.' }
      const st: QemuStateFile = { pid: child.pid, port, startedAt: new Date().toISOString() }
      fs.writeFileSync(stateFile(vm), JSON.stringify(st, null, 2), 'utf8')
    } finally {
      fs.closeSync(fd)
    }
  } catch (err) {
    return { ok: false, error: `QEMU could not start: ${err instanceof Error ? err.message : String(err)}` }
  }

  // Wait a moment and confirm the process is alive.
  for (let i = 0; i < 8; i += 1) {
    await sleep(300)
    const st = readState(vm)
    if (!st || !isAlive(st.pid)) break
    try {
      await qmpCommand(st.port, 'query-status')
      return { ok: true, data: { name: vm.name, state: 'Running' } }
    } catch {
      /* QEMU is still starting. */
    }
  }
  const st = readState(vm)
  if (st && isAlive(st.pid)) {
    // The process is alive but the control port did not answer yet.
    return { ok: true, data: { name: vm.name, state: 'Running' } }
  }
  clearState(vm)
  const tail = tailFile(logPath)
  log('ERROR', 'QEMU exited during start', tail)
  return {
    ok: false,
    error: `QEMU exited right after it started.${tail ? ` Last log lines: ${tail}` : ' Check that WHPX is active and that the disk file is valid.'}`
  }
}

async function stopVm(vm: VirtualMachine, mode: 'quit' | 'kill'): Promise<void> {
  const st = readState(vm)
  if (!st || !isAlive(st.pid)) {
    clearState(vm)
    return
  }
  if (mode === 'quit') {
    try {
      await qmpCommand(st.port, 'quit')
    } catch {
      /* Fall through to process termination below. */
    }
    for (let i = 0; i < 20; i += 1) {
      if (!isAlive(st.pid)) break
      await sleep(200)
    }
  }
  if (isAlive(st.pid)) {
    try {
      process.kill(st.pid)
    } catch {
      /* ignore */
    }
    for (let i = 0; i < 10; i += 1) {
      if (!isAlive(st.pid)) break
      await sleep(200)
    }
  }
  if (isAlive(st.pid)) {
    await runTool('taskkill', ['/PID', String(st.pid), '/T', '/F'], 30000)
    await sleep(300)
  }
  clearState(vm)
}

export async function action(
  vm: VirtualMachine,
  act: 'start' | 'shutdown' | 'turnOff' | 'restart' | 'pause' | 'resume'
): Promise<PsResult<{ name: string; state: string }>> {
  if (act === 'start') return startVm(vm)
  const current = await state(vm)
  const st = readState(vm)
  try {
    switch (act) {
      case 'shutdown': {
        if (current === 'stopped' || current === 'unknown') {
          return { ok: false, error: 'The virtual machine is already powered off.' }
        }
        if (!st) return { ok: false, error: 'VYRON did not start this QEMU process, so it cannot ask the guest to shut down. Use Power off.' }
        await qmpCommand(st.port, 'system_powerdown')
        for (let i = 0; i < 60; i += 1) {
          await sleep(500)
          if (!isAlive(st.pid)) {
            clearState(vm)
            return { ok: true, data: { name: vm.name, state: 'Off' } }
          }
        }
        return { ok: true, data: { name: vm.name, state: 'Running' } }
      }
      case 'turnOff': {
        if (current === 'stopped' || current === 'unknown') {
          return { ok: true, data: { name: vm.name, state: 'Off' } }
        }
        await stopVm(vm, 'kill')
        return { ok: true, data: { name: vm.name, state: 'Off' } }
      }
      case 'restart': {
        if (current === 'stopped' || current === 'unknown') return startVm(vm)
        if (current === 'paused') return { ok: false, error: 'The virtual machine is paused. Resume it before you restart it.' }
        if (!st) return { ok: false, error: 'VYRON did not start this QEMU process, so it cannot restart it. Power it off and start it again.' }
        await qmpCommand(st.port, 'system_reset')
        return { ok: true, data: { name: vm.name, state: 'Running' } }
      }
      case 'pause': {
        if (current !== 'running') return { ok: false, error: 'Only a running virtual machine can be paused.' }
        if (!st) return { ok: false, error: 'VYRON did not start this QEMU process, so it cannot pause it.' }
        await qmpCommand(st.port, 'stop')
        return { ok: true, data: { name: vm.name, state: 'Paused' } }
      }
      case 'resume': {
        if (current !== 'paused') return { ok: false, error: 'The virtual machine is not paused.' }
        if (!st) return { ok: false, error: 'VYRON did not start this QEMU process, so it cannot resume it.' }
        await qmpCommand(st.port, 'cont')
        return { ok: true, data: { name: vm.name, state: 'Running' } }
      }
      default:
        return { ok: false, error: `Unknown action: ${String(act)}` }
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/* ---------------- Delete ---------------- */

export async function deleteVm(
  vm: VirtualMachine,
  paths: string[],
  deleteFiles: boolean
): Promise<PsResult<{ unregistered: boolean; removed: string[] }>> {
  const current = await state(vm)
  if (current === 'running' || current === 'paused') {
    return { ok: false, error: 'Power off the virtual machine before you remove it.' }
  }
  clearState(vm)
  const removed: string[] = []
  if (deleteFiles) {
    const targets = Array.from(new Set(paths.filter((p) => /^[A-Za-z]:\\/.test(p) && p.replace(/\\/g, '').length > 3)))
    try {
      for (const target of targets) {
        if (!fs.existsSync(target)) continue
        // A VM folder must never be a drive root or a top-level folder.
        const isDriveRoot = /^[A-Za-z]:\\?$/.test(target)
        if (isDriveRoot) continue
        fs.rmSync(target, { recursive: true, force: true })
        removed.push(target)
      }
    } catch (err) {
      return { ok: false, error: `Could not delete the VM files: ${err instanceof Error ? err.message : String(err)}` }
    }
  }
  return { ok: true, data: { unregistered: true, removed } }
}

/* ---------------- Config update ---------------- */

export async function updateVm(args: {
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
}): Promise<PsResult<{ name: string; updated: boolean }>> {
  if (args.hasNetwork && (args.networkMode === 'external' || args.networkMode === 'internal')) {
    return {
      ok: false,
      error: 'The QEMU backend supports only "Default Switch (NAT)" and "Not connected" network modes. The existing configuration was not changed.'
    }
  }
  if (args.diskSizeGb > 0 && args.diskPath) {
    const q = findQemu()
    if (!q) return { ok: false, error: QEMU_MISSING_MESSAGE }
    if (!fs.existsSync(args.diskPath)) return { ok: false, error: `The virtual disk file was not found: ${args.diskPath}` }
    const res = await runTool(q.img, ['resize', args.diskPath, `${Math.round(args.diskSizeGb)}G`], 120000)
    if (res.code !== 0) {
      const msg = (res.stderr || res.stdout).trim()
      return { ok: false, error: `qemu-img could not resize the virtual disk. ${msg}` }
    }
  }
  return { ok: true, data: { name: args.name, updated: true } }
}

/* ---------------- Checkpoints (qcow2 snapshots) ---------------- */

export async function listCheckpoints(vm: VirtualMachine): Promise<PsResult<CheckpointInfo[]>> {
  const list = readCheckpointFile(vm)
  return {
    ok: true,
    data: list.map((c) => ({
      id: c.id,
      name: c.name,
      createdAt: c.createdAt,
      parentId: c.parentId ?? null,
      isBaseline: c.name === 'VYRON Baseline'
    }))
  }
}

export async function createCheckpoint(vm: VirtualMachine, snapName: string): Promise<PsResult<{ created: boolean }>> {
  const q = findQemu()
  if (!q) return { ok: false, error: QEMU_MISSING_MESSAGE }
  if (!isQcow2(vm.diskPath)) {
    return { ok: false, error: 'Checkpoints need a QEMU qcow2 disk. This VM uses another disk format, so checkpoints are not available for it.' }
  }
  const list = readCheckpointFile(vm)
  if (list.some((c) => c.name === snapName)) {
    return { ok: false, error: `A checkpoint named "${snapName}" already exists for this virtual machine.` }
  }
  const id = randomUUID()
  const tag = `vyron-${id.replace(/-/g, '').slice(0, 10)}`
  const current = await state(vm)
  try {
    if (current === 'running' || current === 'paused') {
      const st = readState(vm)
      if (!st) throw new Error('VYRON did not start this QEMU process, so it cannot create a live checkpoint. Power off the VM and try again.')
      await humanMonitor(st.port, `savevm ${tag}`)
    } else {
      const res = await runTool(q.img, ['snapshot', '-c', tag, vm.diskPath])
      if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim() || 'qemu-img could not create the snapshot.')
    }
    list.push({ id, name: snapName, createdAt: new Date().toISOString(), parentId: null, tag })
    writeCheckpointFile(vm, list)
    return { ok: true, data: { created: true } }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export async function restoreCheckpoint(vm: VirtualMachine, checkpointId: string): Promise<PsResult<{ restored: boolean }>> {
  const q = findQemu()
  if (!q) return { ok: false, error: QEMU_MISSING_MESSAGE }
  const list = readCheckpointFile(vm)
  const entry = list.find((c) => c.id === checkpointId)
  if (!entry) return { ok: false, error: 'The checkpoint was not found. Refresh the list and try again.' }
  try {
    const current = await state(vm)
    if (current === 'running' || current === 'paused') {
      await stopVm(vm, 'quit')
    }
    const res = await runTool(q.img, ['snapshot', '-a', entry.tag, vm.diskPath], 10 * 60 * 1000)
    if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim() || 'qemu-img could not restore the snapshot.')
    return { ok: true, data: { restored: true } }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export async function deleteCheckpoint(vm: VirtualMachine, checkpointId: string): Promise<PsResult<{ deleted: boolean }>> {
  const q = findQemu()
  if (!q) return { ok: false, error: QEMU_MISSING_MESSAGE }
  const list = readCheckpointFile(vm)
  const entry = list.find((c) => c.id === checkpointId)
  if (!entry) return { ok: false, error: 'The checkpoint was not found. Refresh the list and try again.' }
  const current = await state(vm)
  if (current === 'running' || current === 'paused') {
    return { ok: false, error: 'Power off the virtual machine before you delete a checkpoint.' }
  }
  try {
    const res = await runTool(q.img, ['snapshot', '-d', entry.tag, vm.diskPath], 5 * 60 * 1000)
    if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim() || 'qemu-img could not delete the snapshot.')
    writeCheckpointFile(
      vm,
      list.filter((c) => c.id !== checkpointId)
    )
    return { ok: true, data: { deleted: true } }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/* ---------------- Clone ---------------- */

export async function cloneVm(
  source: VirtualMachine,
  newName: string,
  destinationPath: string
): Promise<PsResult<{ name: string; vmPath: string; diskPath: string }>> {
  const current = await state(source)
  if (current === 'running' || current === 'paused') {
    return { ok: false, error: 'Power off the source virtual machine before you clone it.' }
  }
  if (!fs.existsSync(source.diskPath)) {
    return { ok: false, error: `The source virtual disk was not found: ${source.diskPath}` }
  }
  try {
    fs.mkdirSync(destinationPath, { recursive: true })
    const diskName = path.basename(source.diskPath)
    const newDisk = path.join(destinationPath, diskName)
    await fs.promises.copyFile(source.diskPath, newDisk)
    return { ok: true, data: { name: newName, vmPath: destinationPath, diskPath: newDisk } }
  } catch (err) {
    try {
      fs.rmSync(destinationPath, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/* ---------------- Export / import ---------------- */

const PACKAGE_FILE = 'vyron-qemu-vm.json'

interface QemuPackageMeta {
  format: 'vyron-qemu-vm'
  version: number
  name: string
  diskFile: string
  diskSizeGb: number
  diskFormat: 'dynamic' | 'fixed'
  isoPath: string | null
  cpuCount: number
  memoryMb: number
  networkMode: 'default-switch' | 'none'
  guestOsFamily: 'windows' | 'linux' | 'other'
  guestOsLabel: string
  guestOsVersion: string
  notes: string
}

export async function exportVm(vm: VirtualMachine, folder: string): Promise<PsResult<{ path: string }>> {
  const current = await state(vm)
  if (current === 'running' || current === 'paused') {
    return { ok: false, error: 'Power off the virtual machine before you export it.' }
  }
  if (!fs.existsSync(vm.diskPath)) {
    return { ok: false, error: `The virtual disk was not found: ${vm.diskPath}` }
  }
  const safeName = vm.name.replace(/[<>:"/\\|?*]/g, '_').trim() || 'VM'
  const dest = path.join(folder, safeName)
  try {
    fs.mkdirSync(dest, { recursive: true })
    const diskName = path.basename(vm.diskPath)
    await fs.promises.copyFile(vm.diskPath, path.join(dest, diskName))
    const meta: QemuPackageMeta = {
      format: 'vyron-qemu-vm',
      version: 1,
      name: vm.name,
      diskFile: diskName,
      diskSizeGb: vm.diskSizeGb,
      diskFormat: vm.diskFormat,
      isoPath: vm.isoPath,
      cpuCount: vm.cpuCount,
      memoryMb: vm.memoryMb,
      networkMode: vm.network.mode === 'none' ? 'none' : 'default-switch',
      guestOsFamily: vm.guestOsFamily,
      guestOsLabel: vm.guestOsLabel,
      guestOsVersion: vm.guestOsVersion,
      notes: vm.notes
    }
    fs.writeFileSync(path.join(dest, PACKAGE_FILE), JSON.stringify(meta, null, 2), 'utf8')
    return { ok: true, data: { path: dest } }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export interface QemuImportRaw {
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

function findPackage(folder: string, depth = 0): string | null {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true })
  } catch {
    return null
  }
  if (entries.some((e) => e.isFile() && e.name.toLowerCase() === PACKAGE_FILE)) return path.join(folder, PACKAGE_FILE)
  if (depth >= 3) return null
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const found = findPackage(path.join(folder, e.name), depth + 1)
    if (found) return found
  }
  return null
}

export async function importVm(
  folder: string,
  newName: string,
  mode: 'copy' | 'register',
  destination: string
): Promise<PsResult<QemuImportRaw>> {
  if (!fs.existsSync(folder)) return { ok: false, error: `The selected folder was not found: ${folder}` }
  const pkgPath = findPackage(folder)
  if (!pkgPath) {
    return {
      ok: false,
      error: 'No VYRON QEMU VM package was found. Select the folder that VYRON created with "Export to folder" on the QEMU backend.'
    }
  }
  const pkgDir = path.dirname(pkgPath)
  let meta: Partial<QemuPackageMeta>
  try {
    meta = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as Partial<QemuPackageMeta>
  } catch {
    return { ok: false, error: 'The VM package file could not be read. It may be damaged.' }
  }
  let diskSource = meta.diskFile ? path.join(pkgDir, String(meta.diskFile)) : ''
  if (!diskSource || !fs.existsSync(diskSource)) {
    const diskEntry = fs
      .readdirSync(pkgDir, { withFileTypes: true })
      .find((e) => e.isFile() && /\.(qcow2|qcow|vhdx|vhd|img|raw)$/i.test(e.name))
    if (!diskEntry) return { ok: false, error: 'No virtual disk was found in the VM package folder.' }
    diskSource = path.join(pkgDir, diskEntry.name)
  }
  try {
    let vmPath = pkgDir
    let diskPath = diskSource
    if (mode !== 'register') {
      fs.mkdirSync(destination, { recursive: true })
      vmPath = destination
      diskPath = path.join(destination, path.basename(diskSource))
      await fs.promises.copyFile(diskSource, diskPath)
    }
    let diskSizeGb = Number(meta.diskSizeGb) || 0
    const q = findQemu()
    if (!diskSizeGb && q) diskSizeGb = await virtualSizeGb(q.img, diskPath)
    return {
      ok: true,
      data: {
        name: newName,
        vmPath,
        diskPath,
        diskSizeGb,
        cpuCount: Math.max(1, Number(meta.cpuCount) || 1),
        memoryMb: Math.max(512, Number(meta.memoryMb) || 512),
        switchName: '',
        networkMode: meta.networkMode === 'none' ? 'none' : 'default-switch',
        state: 'Off'
      }
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

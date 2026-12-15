import * as fs from 'node:fs'
import * as path from 'node:path'
import type { PreferencesPatch, UserPreferences, VirtualMachine, VMOperation } from '@shared/types'
import { DASHBOARD_WIDGETS, DEFAULT_APPEARANCE, DEFAULT_DASHBOARD_WIDGETS, DEFAULT_SHORTCUTS, DEFAULT_VM_DEFAULTS, defaultPreferences, normalizeNavOrder, isValidHex, visibleNavItems } from '@shared/defaults'
import { dataFolder } from './logger'
import os from 'node:os'

export interface StoreData {
  schemaVersion: number
  vms: VirtualMachine[]
  operations: VMOperation[]
  preferences: UserPreferences
}

const SCHEMA_VERSION = 1
const MAX_OPERATIONS = 500

export function defaultVmFolder(): string {
  return path.join(os.homedir(), 'Documents', 'VYRON', 'Virtual Machines')
}

function storeFile(): string {
  return path.join(dataFolder(), 'data', 'store.json')
}

function writeJsonAtomic(file: string, data: unknown): void {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  const payload = JSON.stringify(data, null, 2)
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeSync(fd, payload, 0, 'utf8')
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(tmp, file)
}

export function atomicWriteFile(file: string, content: string): void {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmp, content, 'utf8')
  fs.renameSync(tmp, file)
}

function sanitizeAppearance(input: Partial<UserPreferences['appearance']> | undefined) {
  const base = { ...DEFAULT_APPEARANCE }
  if (!input) return base
  const out = { ...base, ...input }
  if (!['dark', 'light', 'oled'].includes(out.theme)) out.theme = base.theme
  if (!['compact', 'comfortable', 'spacious'].includes(out.density)) out.density = base.density
  if (!['grid', 'list'].includes(out.cardView)) out.cardView = base.cardView
  if (!['none', 'subtle', 'full'].includes(out.animations)) out.animations = base.animations
  out.accent = isValidHex(out.accent) ? out.accent : base.accent
  out.accent2 = isValidHex(out.accent2) ? out.accent2 : base.accent2
  out.navWidth = Math.max(180, Math.min(420, Number.isFinite(out.navWidth) ? out.navWidth : base.navWidth))
  out.navOrder = normalizeNavOrder(out.navOrder, out.hiddenNav)
  if (!Array.isArray(out.hiddenNav)) out.hiddenNav = []
  return out
}

function sanitizePrefs(input: Partial<UserPreferences> | undefined): UserPreferences {
  const base = defaultPreferences(defaultVmFolder())
  if (!input) return base
  const appearance = sanitizeAppearance(input.appearance)
  const shortcuts = { ...DEFAULT_SHORTCUTS, ...(input.keyboardShortcuts ?? {}) }
  const vmDefaults = { ...DEFAULT_VM_DEFAULTS, ...(input.vmDefaults ?? {}) }
  const merged: UserPreferences = {
    appearance,
    startupPage: input.startupPage ?? base.startupPage,
    startupWindow: input.startupWindow === 'library' ? 'library' : 'home',
    confirmPowerOff: input.confirmPowerOff ?? base.confirmPowerOff,
    confirmRestart: input.confirmRestart ?? base.confirmRestart,
    notifications: input.notifications ?? base.notifications,
    keyboardShortcuts: shortcuts,
    vmDefaults,
    defaultVmFolder: typeof input.defaultVmFolder === 'string' && input.defaultVmFolder.trim() ? input.defaultVmFolder : base.defaultVmFolder,
    profiles: Array.isArray(input.profiles) ? input.profiles : [],
    lastUpdateCheck: input.lastUpdateCheck ?? null,
    diagnosticIncludePaths: input.diagnosticIncludePaths ?? false,
    pinnedVmIds: Array.isArray(input.pinnedVmIds) ? input.pinnedVmIds.filter((x): x is string => typeof x === 'string') : [],
    dashboardWidgets: normalizeWidgets(input.dashboardWidgets)
  }
  if (!visibleNavItems(merged.appearance.navOrder, merged.appearance.hiddenNav).some((n) => n.id === merged.startupPage)) {
    merged.startupPage = 'home'
  }
  return merged
}

export function normalizeWidgets(input: unknown): UserPreferences['dashboardWidgets'] {
  const valid = new Set(DASHBOARD_WIDGETS.map((w) => w.id))
  const seen = new Set<string>()
  const out: UserPreferences['dashboardWidgets'] = []
  if (Array.isArray(input)) {
    for (const id of input) {
      if (typeof id === 'string' && valid.has(id as never) && !seen.has(id)) {
        seen.add(id)
        out.push(id as UserPreferences['dashboardWidgets'][number])
      }
    }
  }
  for (const id of DEFAULT_DASHBOARD_WIDGETS) {
    if (!seen.has(id)) out.push(id)
  }
  return out
}

export function emptyStore(): StoreData {
  return { schemaVersion: SCHEMA_VERSION, vms: [], operations: [], preferences: sanitizePrefs(undefined) }
}

export function loadStore(): StoreData {
  const file = storeFile()
  try {
    if (!fs.existsSync(file)) return emptyStore()
    const raw = fs.readFileSync(file, 'utf8')
    const parsed = JSON.parse(raw) as Partial<StoreData>
    return {
      schemaVersion: SCHEMA_VERSION,
      vms: Array.isArray(parsed.vms) ? parsed.vms : [],
      operations: Array.isArray(parsed.operations) ? parsed.operations : [],
      preferences: sanitizePrefs(parsed.preferences)
    }
  } catch {
    // Keep the broken file for recovery instead of overwriting it.
    try {
      fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`)
    } catch {
      /* ignore */
    }
    return emptyStore()
  }
}

export function saveStore(store: StoreData): void {
  if (store.operations.length > MAX_OPERATIONS) {
    store.operations = store.operations.slice(store.operations.length - MAX_OPERATIONS)
  }
  writeJsonAtomic(storeFile(), store)
}

export function getPreferences(): UserPreferences {
  return loadStore().preferences
}

export function applyPreferencesPatch(patch: PreferencesPatch): UserPreferences {
  const store = loadStore()
  const current = store.preferences
  const merged: UserPreferences = {
    ...current,
    ...(patch.startupPage !== undefined ? { startupPage: patch.startupPage } : {}),
    ...(patch.startupWindow !== undefined ? { startupWindow: patch.startupWindow } : {}),
    ...(patch.confirmPowerOff !== undefined ? { confirmPowerOff: patch.confirmPowerOff } : {}),
    ...(patch.confirmRestart !== undefined ? { confirmRestart: patch.confirmRestart } : {}),
    ...(patch.notifications !== undefined ? { notifications: patch.notifications } : {}),
    ...(patch.keyboardShortcuts !== undefined ? { keyboardShortcuts: { ...current.keyboardShortcuts, ...patch.keyboardShortcuts } } : {}),
    ...(patch.vmDefaults !== undefined ? { vmDefaults: { ...current.vmDefaults, ...patch.vmDefaults } } : {}),
    ...(patch.defaultVmFolder !== undefined ? { defaultVmFolder: patch.defaultVmFolder } : {}),
    ...(patch.profiles !== undefined ? { profiles: patch.profiles } : {}),
    ...(patch.lastUpdateCheck !== undefined ? { lastUpdateCheck: patch.lastUpdateCheck } : {}),
    ...(patch.diagnosticIncludePaths !== undefined ? { diagnosticIncludePaths: patch.diagnosticIncludePaths } : {}),
    ...(patch.pinnedVmIds !== undefined ? { pinnedVmIds: patch.pinnedVmIds } : {}),
    ...(patch.dashboardWidgets !== undefined ? { dashboardWidgets: patch.dashboardWidgets } : {}),
    appearance: { ...current.appearance, ...(patch.appearance ?? {}) }
  }
  store.preferences = sanitizePrefs(merged)
  saveStore(store)
  return store.preferences
}

export function resetPreferences(): UserPreferences {
  const store = loadStore()
  store.preferences = sanitizePrefs(undefined)
  saveStore(store)
  return store.preferences
}

export function upsertVm(vm: VirtualMachine): void {
  const store = loadStore()
  const index = store.vms.findIndex((v) => v.id === vm.id)
  if (index >= 0) store.vms[index] = vm
  else store.vms.push(vm)
  store.vms.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  saveStore(store)
}

export function removeVmFromStore(id: string): void {
  const store = loadStore()
  store.vms = store.vms.filter((v) => v.id !== id)
  saveStore(store)
}

export function addOperation(op: VMOperation): void {
  const store = loadStore()
  store.operations.push(op)
  saveStore(store)
}

export function updateOperation(id: string, patch: Partial<VMOperation>): void {
  const store = loadStore()
  const index = store.operations.findIndex((o) => o.id === id)
  if (index < 0) return
  store.operations[index] = { ...store.operations[index], ...patch }
  saveStore(store)
}

export function clearOperations(): void {
  const store = loadStore()
  store.operations = []
  saveStore(store)
}

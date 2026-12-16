import type {
  AppearancePreferences,
  DashboardWidgetId,
  GuestOsFamily,
  NavId,
  NetworkMode,
  UserPreferences,
  VmDefaults
} from './types'

export const APP_NAME = 'VYRON'
export const APP_TAGLINE = 'Virtualization. Without limits.'
export const APP_AUTHOR = 'Brail Studio'
export const APP_FOUNDER = 'Amin'
export const APP_VERSION = '1.1.0'
export const CHANGELOG: { version: string; date: string; notes: string[] }[] = [
  {
    version: '1.1.0',
    date: '2026-12-16',
    notes: [
      'New QEMU backend with WHPX (Windows Hypervisor Platform) for Windows 11 Home and PCs without Hyper-V.',
      'VYRON picks Hyper-V when it is ready and QEMU otherwise. Each VM keeps its own backend.',
      'QEMU VMs support create, lifecycle controls, checkpoints on qcow2 disks, clone, and export/import.',
      'Updated Help, Settings, and readiness checks for both backends.'
    ]
  },
  {
    version: '1.0.0',
    date: '2026-12-15',
    notes: [
      'First release of the VYRON desktop manager.',
      'Hyper-V backend with capability-aware controls.',
      'Guided Create VM wizard with validation and progress.',
      'VM library, lifecycle controls, console launch, and checkpoints.',
      'Developer Sandbox with disposable VMs and baseline reset.',
      'Local activity log, diagnostics export, and readiness checks.',
      'Full customization: themes, accent colors, density, motion, fonts, layout, and profiles.'
    ]
  }
]

export interface NavItem {
  id: NavId
  label: string
  description: string
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Home', description: 'Overview, readiness, recent VMs, quick actions' },
  { id: 'vms', label: 'Virtual Machines', description: 'VM library and lifecycle controls' },
  { id: 'create', label: 'Create VM', description: 'Guided VM creation wizard' },
  { id: 'snapshots', label: 'Snapshots', description: 'Checkpoint browser' },
  { id: 'sandbox', label: 'Developer Sandbox', description: 'Disposable environments and baseline reset' },
  { id: 'activity', label: 'Activity / Logs', description: 'Operation history and diagnostics' },
  { id: 'settings', label: 'Settings', description: 'Application, appearance, and virtualization settings' },
  { id: 'help', label: 'Help & Diagnostics', description: 'Requirements, compatibility, and troubleshooting' }
]

export const DEFAULT_NAV_ORDER: NavId[] = NAV_ITEMS.map((n) => n.id)

export const DASHBOARD_WIDGETS: { id: DashboardWidgetId; label: string; description: string }[] = [
  { id: 'stats', label: 'System summary', description: 'Readiness, VM count, memory, and free disk.' },
  { id: 'pinned', label: 'Pinned VMs', description: 'Virtual machines you pin for quick access.' },
  { id: 'recent', label: 'Recent virtual machines', description: 'The VMs you changed most recently.' },
  { id: 'quick', label: 'Quick actions', description: 'Create a VM, open the sandbox, logs, and help.' },
  { id: 'readiness', label: 'System readiness', description: 'Every readiness check with its result.' }
]

export const DEFAULT_DASHBOARD_WIDGETS: DashboardWidgetId[] = DASHBOARD_WIDGETS.map((w) => w.id)

export const DEFAULT_SHORTCUTS: Record<string, string> = {
  'nav.home': 'Alt+1',
  'nav.vms': 'Alt+2',
  'nav.create': 'Alt+3',
  'nav.snapshots': 'Alt+4',
  'nav.sandbox': 'Alt+5',
  'nav.activity': 'Alt+6',
  'nav.settings': 'Alt+7',
  'nav.help': 'Alt+8'
}

export const SHORTCUT_LABELS: Record<string, string> = {
  'nav.home': 'Go to Home',
  'nav.vms': 'Go to Virtual Machines',
  'nav.create': 'Go to Create VM',
  'nav.snapshots': 'Go to Snapshots',
  'nav.sandbox': 'Go to Developer Sandbox',
  'nav.activity': 'Go to Activity / Logs',
  'nav.settings': 'Go to Settings',
  'nav.help': 'Go to Help & Diagnostics'
}

export const DEFAULT_FONT_STACK = "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"

export const FONT_OPTIONS: { label: string; value: string }[] = [
  { label: 'System default (Segoe UI)', value: DEFAULT_FONT_STACK },
  { label: 'Segoe UI', value: "'Segoe UI', system-ui, sans-serif" },
  { label: 'Cascadia Code', value: "'Cascadia Code', Consolas, monospace" },
  { label: 'Consolas', value: "Consolas, 'Courier New', monospace" },
  { label: 'Bahnschrift', value: "Bahnschrift, 'Segoe UI', sans-serif" },
  { label: 'Georgia', value: "Georgia, 'Times New Roman', serif" }
]

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  theme: 'dark',
  accent: '#22D3EE',
  accent2: '#F472B6',
  density: 'comfortable',
  reducedMotion: false,
  fontFamily: DEFAULT_FONT_STACK,
  navWidth: 248,
  hiddenNav: [],
  navOrder: DEFAULT_NAV_ORDER,
  cardView: 'grid',
  animations: 'full'
}

export const DEFAULT_VM_DEFAULTS: VmDefaults = {
  cpuCount: 2,
  memoryMb: 4096,
  diskSizeGb: 64,
  diskFormat: 'dynamic',
  networkMode: 'default-switch',
  guestOsLabel: 'Ubuntu',
  guestOsFamily: 'linux'
}

export function defaultPreferences(defaultVmFolder: string): UserPreferences {
  return {
    appearance: { ...DEFAULT_APPEARANCE, hiddenNav: [], navOrder: [...DEFAULT_NAV_ORDER] },
    startupPage: 'home',
    startupWindow: 'home',
    confirmPowerOff: true,
    confirmRestart: true,
    notifications: true,
    keyboardShortcuts: { ...DEFAULT_SHORTCUTS },
    vmDefaults: { ...DEFAULT_VM_DEFAULTS },
    defaultVmFolder,
    profiles: [],
    lastUpdateCheck: null,
    diagnosticIncludePaths: false,
    pinnedVmIds: [],
    dashboardWidgets: [...DEFAULT_DASHBOARD_WIDGETS]
  }
}

export const NETWORK_MODE_INFO: Record<NetworkMode, { label: string; short: string; detail: string }> = {
  'default-switch': {
    label: 'Default Switch (NAT)',
    short: 'Outbound internet through the host. Isolated from your LAN.',
    detail:
      'Hyper-V Default Switch gives the VM an automatic private address and outbound internet access through your PC. Other devices on your network cannot reach the VM. No extra setup is needed.'
  },
  external: {
    label: 'External switch (bridged)',
    short: 'The VM appears as a device on your LAN.',
    detail:
      'Bridges the VM to a physical network adapter through an existing Hyper-V External switch. The VM gets an address on your LAN and can be reached by other devices. Switches are created in Hyper-V Manager.'
  },
  internal: {
    label: 'Internal switch (host-only)',
    short: 'VM can talk to the host and other VMs on the same switch.',
    detail:
      'Connects the VM to an existing Hyper-V Internal switch. The VM can reach the host and other VMs on that switch. It has no LAN or internet access unless the host shares a connection.'
  },
  none: {
    label: 'Not connected',
    short: 'No network adapter connection.',
    detail: 'The VM has a network adapter but it is not connected to any switch. You can connect it later in VM settings.'
  }
}

export interface GuestOsOption {
  label: string
  family: GuestOsFamily
  versions: string[]
  keywords: string[]
}

export const GUEST_OS_CATALOG: GuestOsOption[] = [
  { label: 'Windows 11', family: 'windows', versions: ['Windows 11'], keywords: ['win11', 'windows 11'] },
  { label: 'Windows 10', family: 'windows', versions: ['Windows 10'], keywords: ['win10', 'windows 10'] },
  { label: 'Windows Server', family: 'windows', versions: ['2025', '2022', '2019'], keywords: ['server'] },
  { label: 'Ubuntu', family: 'linux', versions: ['24.04 LTS', '22.04 LTS', '20.04 LTS', 'Latest'], keywords: ['ubuntu'] },
  { label: 'Debian', family: 'linux', versions: ['12', '11', 'Testing'], keywords: ['debian'] },
  { label: 'Fedora', family: 'linux', versions: ['Latest', 'Workstation'], keywords: ['fedora'] },
  { label: 'Linux Mint', family: 'linux', versions: ['Latest', 'LMDE'], keywords: ['mint'] },
  { label: 'Arch Linux', family: 'linux', versions: ['Rolling'], keywords: ['arch'] },
  { label: 'Kali Linux', family: 'linux', versions: ['Latest'], keywords: ['kali'] },
  { label: 'openSUSE', family: 'linux', versions: ['Tumbleweed', 'Leap'], keywords: ['opensuse', 'suse'] },
  { label: 'Other Linux', family: 'linux', versions: ['Generic'], keywords: [] },
  { label: 'Other', family: 'other', versions: ['Generic'], keywords: [] }
]

export function detectGuestOsFromIso(isoPath: string): { label: string; family: GuestOsFamily; version: string } | null {
  const file = isoPath.split(/[\\/]/).pop()?.toLowerCase() ?? ''
  for (const option of GUEST_OS_CATALOG) {
    if (option.keywords.some((k) => file.includes(k))) {
      return { label: option.label, family: option.family, version: option.versions[0] ?? '' }
    }
  }
  return null
}

export function normalizeNavOrder(order: NavId[] | undefined, hidden: NavId[] | undefined): NavId[] {
  const valid = new Set(DEFAULT_NAV_ORDER)
  const seen = new Set<NavId>()
  const out: NavId[] = []
  for (const id of order ?? []) {
    if (valid.has(id) && !seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }
  for (const id of DEFAULT_NAV_ORDER) {
    if (!seen.has(id)) out.push(id)
  }
  // Settings and Help must stay reachable so the user can always undo changes.
  return out
}

export function visibleNavItems(order: NavId[], hidden: NavId[]): NavItem[] {
  const hide = new Set(hidden)
  return normalizeNavOrder(order, hidden)
    .filter((id) => !hide.has(id) || id === 'settings' || id === 'help')
    .map((id) => NAV_ITEMS.find((n) => n.id === id) as NavItem)
}

export function hexToRgb(hex: string): [number, number, number] {
  let h = hex.trim().replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return [34, 211, 238]
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

export function isValidHex(value: string): boolean {
  return /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim())
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  return '#' + [r, g, b].map((n) => clamp(n).toString(16).padStart(2, '0')).join('').toUpperCase()
}

export interface ShortcutEventLike {
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  key: string
}

export function formatShortcut(event: ShortcutEventLike): string {
  const mods: string[] = []
  if (event.ctrlKey) mods.push('Ctrl')
  if (event.altKey) mods.push('Alt')
  if (event.shiftKey) mods.push('Shift')
  const key = event.key.length === 1 ? event.key.toUpperCase() : event.key
  return [...mods, key].join('+')
}

export function matchShortcut(event: ShortcutEventLike, binding: string): boolean {
  return formatShortcut(event) === binding
}

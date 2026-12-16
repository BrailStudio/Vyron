/** Shared types between main process, preload and renderer. */

export type BackendId = 'hyperv' | 'qemu'

export type VMState =
  | 'stopped'
  | 'running'
  | 'paused'
  | 'saved'
  | 'starting'
  | 'stopping'
  | 'creating'
  | 'error'
  | 'unknown'

export type NetworkMode = 'default-switch' | 'external' | 'internal' | 'none'

export type DiskFormat = 'dynamic' | 'fixed'

export type GuestOsFamily = 'windows' | 'linux' | 'other'

export interface NetworkAdapterConfig {
  mode: NetworkMode
  /** Name of the Hyper-V virtual switch for 'external' and 'internal' modes. Not used by QEMU. */
  switchName: string
}

export interface VirtualMachine {
  id: string
  name: string
  backend: BackendId
  guestOsFamily: GuestOsFamily
  guestOsLabel: string
  guestOsVersion: string
  /** Folder that holds the VM files (Hyper-V configuration or QEMU state files). */
  vmPath: string
  diskPath: string
  diskSizeGb: number
  diskFormat: DiskFormat
  isoPath: string | null
  cpuCount: number
  memoryMb: number
  network: NetworkAdapterConfig
  display: { width: number; height: number }
  integration: { sharedFolderHostPath: string | null; clipboard: boolean }
  tags: string[]
  isDisposable: boolean
  /** Sandbox expiry. The VM is never deleted without user confirmation. */
  expiresAt: string | null
  createdAt: string
  updatedAt: string
  lastKnownState: VMState
  notes: string
}

export type DashboardWidgetId = 'stats' | 'pinned' | 'recent' | 'quick' | 'readiness'

export interface CreateVmSpec {
  name: string
  vmPath: string
  diskPath: string
  /** When true, diskPath points to an existing .vhd/.vhdx that is attached instead of creating a new disk. */
  useExistingDisk: boolean
  diskSizeGb: number
  diskFormat: DiskFormat
  isoPath: string | null
  guestOsFamily: GuestOsFamily
  guestOsLabel: string
  guestOsVersion: string
  cpuCount: number
  memoryMb: number
  network: NetworkAdapterConfig
  isDisposable: boolean
  expiresAt: string | null
  tags: string[]
  notes: string
  startAfterCreate?: boolean
}

export type OperationStatus = 'running' | 'success' | 'failed' | 'cancelled'

export interface VMOperation {
  id: string
  vmId: string | null
  vmName: string
  operationType: string
  startedAt: string
  completedAt: string | null
  status: OperationStatus
  errorCode: string | null
  summary: string
  detail: string | null
}

export type NavId =
  | 'home'
  | 'vms'
  | 'create'
  | 'snapshots'
  | 'sandbox'
  | 'activity'
  | 'settings'
  | 'help'

export interface AppearancePreferences {
  theme: 'dark' | 'light' | 'oled'
  accent: string
  accent2: string
  density: 'compact' | 'comfortable' | 'spacious'
  reducedMotion: boolean
  fontFamily: string
  navWidth: number
  hiddenNav: NavId[]
  navOrder: NavId[]
  cardView: 'grid' | 'list'
  animations: 'none' | 'subtle' | 'full'
}

export interface UiProfile {
  name: string
  appearance: AppearancePreferences
}

export interface VmDefaults {
  cpuCount: number
  memoryMb: number
  diskSizeGb: number
  diskFormat: DiskFormat
  networkMode: NetworkMode
  guestOsLabel: string
  guestOsFamily: GuestOsFamily
}

export interface UserPreferences {
  appearance: AppearancePreferences
  startupPage: NavId
  startupWindow: 'home' | 'library'
  confirmPowerOff: boolean
  confirmRestart: boolean
  notifications: boolean
  keyboardShortcuts: Record<string, string>
  vmDefaults: VmDefaults
  defaultVmFolder: string
  profiles: UiProfile[]
  lastUpdateCheck: string | null
  diagnosticIncludePaths: boolean
  pinnedVmIds: string[]
  dashboardWidgets: DashboardWidgetId[]
}

export interface PreferencesPatch {
  appearance?: Partial<AppearancePreferences>
  startupPage?: NavId
  startupWindow?: 'home' | 'library'
  confirmPowerOff?: boolean
  confirmRestart?: boolean
  notifications?: boolean
  keyboardShortcuts?: Record<string, string>
  vmDefaults?: Partial<VmDefaults>
  defaultVmFolder?: string
  profiles?: UiProfile[]
  lastUpdateCheck?: string | null
  diagnosticIncludePaths?: boolean
  pinnedVmIds?: string[]
  dashboardWidgets?: DashboardWidgetId[]
}

/* ---------- System readiness ---------- */

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'info'

export interface ReadinessCheck {
  id: string
  label: string
  status: CheckStatus
  detail: string
  action: string | null
}

export interface BackendCapabilities {
  backend: BackendId
  name: string
  /** True when the backend tools exist on this PC. */
  detected: boolean
  /** True only when the backend reports that it can run VMs. */
  ready: boolean
  admin: boolean
  elevationRequired: boolean
  featureState: 'enabled' | 'disabled' | 'absent' | 'unknown'
  hypervisorPresent: boolean
  firmwareVirtualization: boolean
  slatSupported: boolean
  edition: string
  editionSupported: boolean
  reasons: string[]
  features: {
    lifecycle: boolean
    pauseResume: boolean
    console: boolean
    snapshots: boolean
    clone: boolean
    configEdit: boolean
    diskExpand: boolean
    sharedFolders: boolean
    clipboard: boolean
    dragAndDrop: boolean
    seamlessMode: boolean
    startFromIso: boolean
    existingDisk: boolean
    exportImport: boolean
  }
}

export interface ReadinessReport {
  generatedAt: string
  os: { caption: string; version: string; build: string; architecture: string }
  cpu: { name: string; logicalProcessors: number; firmwareVirtualization: boolean; slat: boolean }
  memory: { totalMb: number; freeMb: number }
  disk: { drive: string; totalGb: number; freeGb: number }
  dataFolder: string
  checks: ReadinessCheck[]
  backend: BackendCapabilities
}

/* ---------- Snapshots ---------- */

export interface CheckpointInfo {
  id: string
  name: string
  createdAt: string
  parentId: string | null
  isBaseline: boolean
}

/* ---------- Diagnostics / app info ---------- */

export interface AppInfo {
  name: string
  version: string
  author: string
  founder: string
  tagline: string
  platform: string
  isPackaged: boolean
  dataFolder: string
  changelog: { version: string; date: string; notes: string[] }[]
}

export interface UpdateCheckResult {
  configured: boolean
  status: 'not-configured' | 'up-to-date' | 'available' | 'error'
  currentVersion: string
  latestVersion: string | null
  message: string
  checkedAt: string
  releaseUrl: string | null
  notes: string | null
}

export interface ImportVmRequest {
  /** Folder that contains an exported VM package (.vmcx for Hyper-V, vyron-qemu-vm.json for QEMU). */
  folder: string
  name: string
  /** copy = import as a copy into the default VM folder. register = register in place. */
  mode: 'copy' | 'register'
}

export interface VmAction {
  action: 'start' | 'shutdown' | 'turnOff' | 'restart' | 'pause' | 'resume'
}

export interface VmConfigUpdate {
  cpuCount?: number
  memoryMb?: number
  diskSizeGb?: number
  network?: NetworkAdapterConfig
  notes?: string
  tags?: string[]
  isoPath?: string | null
}

export interface DeleteVmOptions {
  /** Remove the Hyper-V registration. */
  unregister: boolean
  /** Delete the VM folder, disk and configuration files from disk. */
  deleteFiles: boolean
}

export interface UninstallScope {
  removeAppFiles: boolean
  removeSettings: boolean
  removeVmRegistrations: boolean
  deleteVmFiles: string[]
}

export interface DiagnosticExport {
  path: string
  bytes: number
}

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
} from './types'

export interface CreateProgress {
  vmId: string | null
  stage: string
  message: string
  percent: number
}

export interface OpResult<T = unknown> {
  ok: boolean
  data?: T
  error?: string
  detail?: string
}

export interface VyronApi {
  system: {
    check(): Promise<ReadinessReport>
    capabilities(): Promise<BackendCapabilities>
    switches(): Promise<{ ok: boolean; switches: { name: string; type: string; status: string }[]; error?: string }>
    info(): Promise<AppInfo>
  }
  prefs: {
    get(): Promise<UserPreferences>
    set(patch: PreferencesPatch): Promise<UserPreferences>
    reset(): Promise<UserPreferences>
  }
  vms: {
    list(): Promise<VirtualMachine[]>
    sync(): Promise<VirtualMachine[]>
    create(spec: CreateVmSpec): Promise<VirtualMachine>
    update(id: string, patch: VmConfigUpdate): Promise<VirtualMachine>
    remove(id: string, options: DeleteVmOptions): Promise<{ removed: string[] }>
    action(id: string, action: 'start' | 'shutdown' | 'turnOff' | 'restart' | 'pause' | 'resume'): Promise<VirtualMachine>
    openConsole(id: string): Promise<void>
    checkpoints(id: string): Promise<CheckpointInfo[]>
    createCheckpoint(id: string, name: string): Promise<CheckpointInfo[]>
    restoreCheckpoint(id: string, checkpointId: string): Promise<void>
    deleteCheckpoint(id: string, checkpointId: string): Promise<CheckpointInfo[]>
    setBaseline(id: string): Promise<CheckpointInfo[]>
    resetSandbox(id: string): Promise<VirtualMachine>
    clone(id: string, name: string, options: { linkDisk: boolean }): Promise<VirtualMachine>
    exportVm(id: string, folder: string): Promise<{ path: string }>
    importVm(request: ImportVmRequest): Promise<VirtualMachine>
  }
  activity: {
    list(): Promise<VMOperation[]>
    clear(): Promise<void>
  }
  diagnostics: {
    export(): Promise<DiagnosticExport | null>
    copyText(text: string): Promise<void>
  }
  updates: {
    check(): Promise<UpdateCheckResult>
  }
  uninstall: {
    plan(): Promise<{ appFiles: string[]; settingsFolder: string; vmFiles: { id: string; name: string; path: string }[] }>
    run(scope: UninstallScope): Promise<{ removed: string[]; retained: string[] }>
  }
  dialog: {
    pickIso(): Promise<string | null>
    pickDisk(): Promise<string | null>
    pickFolder(defaultPath?: string): Promise<string | null>
  }
  window: {
    minimize(): void
    toggleMaximize(): void
    close(): void
  }
  on: {
    progress(cb: (p: CreateProgress) => void): () => void
    vmsChanged(cb: (vms: VirtualMachine[]) => void): () => void
    activityChanged(cb: (ops: VMOperation[]) => void): () => void
  }
}

import { contextBridge, ipcRenderer } from 'electron'
import type { VyronApi, CreateProgress } from '@shared/api'
import type { VirtualMachine, VMOperation } from '@shared/types'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: VyronApi = {
  system: {
    check: () => ipcRenderer.invoke('system:check'),
    capabilities: () => ipcRenderer.invoke('system:capabilities'),
    switches: () => ipcRenderer.invoke('system:switches'),
    info: () => ipcRenderer.invoke('system:info')
  },
  prefs: {
    get: () => ipcRenderer.invoke('prefs:get'),
    set: (patch) => ipcRenderer.invoke('prefs:set', patch),
    reset: () => ipcRenderer.invoke('prefs:reset')
  },
  vms: {
    list: () => ipcRenderer.invoke('vms:list'),
    sync: () => ipcRenderer.invoke('vms:sync'),
    create: (spec) => ipcRenderer.invoke('vms:create', spec),
    update: (id, patch) => ipcRenderer.invoke('vms:update', id, patch),
    remove: (id, options) => ipcRenderer.invoke('vms:remove', id, options),
    action: (id, action) => ipcRenderer.invoke('vms:action', id, action),
    openConsole: (id) => ipcRenderer.invoke('vms:console', id),
    checkpoints: (id) => ipcRenderer.invoke('vms:checkpoints', id),
    createCheckpoint: (id, name) => ipcRenderer.invoke('vms:checkpoint:create', id, name),
    restoreCheckpoint: (id, checkpointId) => ipcRenderer.invoke('vms:checkpoint:restore', id, checkpointId),
    deleteCheckpoint: (id, checkpointId) => ipcRenderer.invoke('vms:checkpoint:delete', id, checkpointId),
    setBaseline: (id) => ipcRenderer.invoke('vms:baseline', id),
    resetSandbox: (id) => ipcRenderer.invoke('vms:sandbox:reset', id),
    clone: (id, name) => ipcRenderer.invoke('vms:clone', id, name),
    exportVm: (id, folder) => ipcRenderer.invoke('vms:export', id, folder),
    importVm: (request) => ipcRenderer.invoke('vms:import', request)
  },
  activity: {
    list: () => ipcRenderer.invoke('activity:list'),
    clear: () => ipcRenderer.invoke('activity:clear')
  },
  diagnostics: {
    export: () => ipcRenderer.invoke('diag:export'),
    copyText: (text) => ipcRenderer.invoke('diag:copy', text)
  },
  updates: {
    check: () => ipcRenderer.invoke('updates:check')
  },
  uninstall: {
    plan: () => ipcRenderer.invoke('uninstall:plan'),
    run: (scope) => ipcRenderer.invoke('uninstall:run', scope)
  },
  dialog: {
    pickIso: () => ipcRenderer.invoke('dialog:iso'),
    pickDisk: () => ipcRenderer.invoke('dialog:disk'),
    pickFolder: (defaultPath) => ipcRenderer.invoke('dialog:folder', defaultPath)
  },
  window: {
    minimize: () => ipcRenderer.send('win:min'),
    toggleMaximize: () => ipcRenderer.send('win:max'),
    close: () => ipcRenderer.send('win:close')
  },
  on: {
    progress: (cb) => subscribe<CreateProgress>('evt:progress', cb),
    vmsChanged: (cb) => subscribe<VirtualMachine[]>('evt:vms', cb),
    activityChanged: (cb) => subscribe<VMOperation[]>('evt:activity', cb)
  }
}

contextBridge.exposeInMainWorld('vyron', api)

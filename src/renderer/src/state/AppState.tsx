import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  NavId,
  PreferencesPatch,
  ReadinessReport,
  UserPreferences,
  VirtualMachine,
  VMOperation
} from '@shared/types'
import type { CreateProgress } from '@shared/api'
import { defaultPreferences, matchShortcut, normalizeNavOrder, visibleNavItems } from '@shared/defaults'
import { api, errorText } from '../api'

export interface ToastItem {
  id: number
  kind: 'success' | 'error' | 'info'
  message: string
  detail?: string
}

interface AppStateValue {
  ready: boolean
  prefs: UserPreferences
  updatePrefs: (patch: PreferencesPatch) => void
  resetPrefs: () => Promise<void>
  vms: VirtualMachine[]
  refreshVms: () => Promise<void>
  syncVms: () => Promise<boolean>
  readiness: ReadinessReport | null
  readinessError: string | null
  refreshing: boolean
  refreshReadiness: () => Promise<ReadinessReport | null>
  activity: VMOperation[]
  refreshActivity: () => Promise<void>
  page: NavId
  navigate: (page: NavId) => void
  selectedVmId: string | null
  openVm: (id: string | null) => void
  toasts: ToastItem[]
  notify: (kind: ToastItem['kind'], message: string, detail?: string) => void
  dismissToast: (id: number) => void
  busy: Record<string, boolean>
  setBusy: (key: string, value: boolean) => void
  progress: CreateProgress | null
  setProgress: (p: CreateProgress | null) => void
}

const AppContext = createContext<AppStateValue | null>(null)

function applyLocalPrefs(current: UserPreferences, patch: PreferencesPatch): UserPreferences {
  return {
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
}

function mergePatch(a: PreferencesPatch, b: PreferencesPatch): PreferencesPatch {
  return {
    ...a,
    ...b,
    appearance: { ...(a.appearance ?? {}), ...(b.appearance ?? {}) },
    vmDefaults: { ...(a.vmDefaults ?? {}), ...(b.vmDefaults ?? {}) },
    keyboardShortcuts: { ...(a.keyboardShortcuts ?? {}), ...(b.keyboardShortcuts ?? {}) }
  }
}

export function AppProvider({ children }: { children: ReactNode }): JSX.Element {
  const [ready, setReady] = useState(false)
  const [prefs, setPrefs] = useState<UserPreferences>(() => defaultPreferences(''))
  const [vms, setVms] = useState<VirtualMachine[]>([])
  const [readiness, setReadiness] = useState<ReadinessReport | null>(null)
  const [readinessError, setReadinessError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [activity, setActivity] = useState<VMOperation[]>([])
  const [page, setPage] = useState<NavId>('home')
  const [selectedVmId, setSelectedVmId] = useState<string | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [busy, setBusyState] = useState<Record<string, boolean>>({})
  const [progress, setProgress] = useState<CreateProgress | null>(null)

  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const pendingPatch = useRef<PreferencesPatch>({})
  const saveTimer = useRef<number | null>(null)
  const toastSeq = useRef(1)
  const timers = useRef<number[]>([])

  const dismissToast = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id))
  }, [])

  const notify = useCallback(
    (kind: ToastItem['kind'], message: string, detail?: string) => {
      if (kind !== 'error' && !prefsRef.current.notifications) return
      const id = toastSeq.current++
      setToasts((t) => [...t.slice(-4), { id, kind, message, detail }])
      const ms = kind === 'error' ? 10000 : 5000
      const handle = window.setTimeout(() => dismissToast(id), ms)
      timers.current.push(handle)
    },
    [dismissToast]
  )

  const setBusy = useCallback((key: string, value: boolean) => {
    setBusyState((prev) => {
      if (value) return { ...prev, [key]: true }
      const next = { ...prev }
      delete next[key]
      return next
    })
  }, [])

  const flushPrefs = useCallback(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current)
      saveTimer.current = null
    }
    const patch = pendingPatch.current
    pendingPatch.current = {}
    if (Object.keys(patch).length === 0) return
    api.prefs.set(patch).catch((err) => {
      notify('error', 'Could not save your preferences', errorText(err))
    })
  }, [notify])

  const updatePrefs = useCallback(
    (patch: PreferencesPatch) => {
      setPrefs((current) => applyLocalPrefs(current, patch))
      pendingPatch.current = mergePatch(pendingPatch.current, patch)
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(flushPrefs, 180)
    },
    [flushPrefs]
  )

  const resetPrefs = useCallback(async () => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current)
      saveTimer.current = null
    }
    pendingPatch.current = {}
    try {
      const fresh = await api.prefs.reset()
      setPrefs(fresh)
      notify('info', 'Appearance and settings were reset to defaults')
    } catch (err) {
      notify('error', 'Could not reset preferences', errorText(err))
    }
  }, [notify])

  const refreshVms = useCallback(async () => {
    try {
      const list = await api.vms.list()
      setVms(list)
    } catch (err) {
      notify('error', 'Could not load the VM library', errorText(err))
    }
  }, [notify])

  const refreshActivity = useCallback(async () => {
    try {
      setActivity(await api.activity.list())
    } catch {
      /* activity is non-critical */
    }
  }, [])

  const syncVms = useCallback(async (): Promise<boolean> => {
    try {
      const list = await api.vms.sync()
      setVms(list)
      return true
    } catch {
      return false
    }
  }, [])

  const refreshReadiness = useCallback(async (): Promise<ReadinessReport | null> => {
    setRefreshing(true)
    try {
      const report = await api.system.check()
      setReadiness(report)
      setReadinessError(null)
      return report
    } catch (err) {
      setReadinessError(errorText(err))
      return null
    } finally {
      setRefreshing(false)
    }
  }, [])

  const navigate = useCallback((next: NavId) => {
    setPage(next)
    if (next !== 'vms') setSelectedVmId(null)
  }, [])

  const openVm = useCallback((id: string | null) => {
    setSelectedVmId(id)
    if (id) setPage('vms')
  }, [])

  /* Initial load */
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [p, vmList, ops] = await Promise.all([api.prefs.get(), api.vms.list(), api.activity.list()])
        if (cancelled) return
        setPrefs(p)
        setVms(vmList)
        setActivity(ops)
        const visible = visibleNavItems(p.appearance.navOrder, p.appearance.hiddenNav).map((n) => n.id)
        if (p.startupWindow === 'library') setPage(visible.includes('vms') ? 'vms' : 'home')
        else setPage(visible.includes(p.startupPage) ? p.startupPage : 'home')
      } catch (err) {
        notify('error', 'VYRON could not load local data', errorText(err))
      } finally {
        if (!cancelled) setReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [notify])

  /* Subscriptions + initial system check */
  useEffect(() => {
    if (!ready) return
    const offProgress = api.on.progress((p) => setProgress(p))
    const offVms = api.on.vmsChanged((list) => setVms(list))
    const offActivity = api.on.activityChanged((ops) => setActivity(ops))
    void refreshReadiness().then((report) => {
      if (report?.backend.ready) void syncVms()
    })
    return () => {
      offProgress()
      offVms()
      offActivity()
    }
  }, [ready, refreshReadiness, syncVms])

  /* Apply appearance preferences to the document */
  useEffect(() => {
    const root = document.documentElement
    const a = prefs.appearance
    root.dataset.theme = a.theme
    root.dataset.density = a.density
    root.dataset.motion = a.reducedMotion || a.animations === 'none' ? 'reduced' : 'full'
    root.dataset.anim = a.animations
    root.style.setProperty('--accent', a.accent)
    root.style.setProperty('--accent2', a.accent2)
    const [r, g, b] = hexToRgbLocal(a.accent)
    root.style.setProperty('--accent-rgb', `${r}, ${g}, ${b}`)
    const [r2, g2, b2] = hexToRgbLocal(a.accent2)
    root.style.setProperty('--accent2-rgb', `${r2}, ${g2}, ${b2}`)
    root.style.setProperty('--nav-width', `${a.navWidth}px`)
    root.style.setProperty('--font-ui', a.fontFamily || "'Segoe UI', system-ui, sans-serif")
  }, [prefs.appearance])

  /* Keyboard shortcuts */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return
      }
      const map = prefsRef.current.keyboardShortcuts
      for (const [action, binding] of Object.entries(map)) {
        if (!binding) continue
        if (matchShortcut(e, binding)) {
          if (action.startsWith('nav.')) {
            const navId = action.slice(4) as NavId
            const visible = visibleNavItems(prefsRef.current.appearance.navOrder, prefsRef.current.appearance.hiddenNav).map((n) => n.id)
            if (visible.includes(navId)) {
              e.preventDefault()
              setPage(navId)
              if (navId !== 'vms') setSelectedVmId(null)
            }
          }
          break
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  /* Flush pending preference writes on unmount */
  useEffect(() => {
    return () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
      if (Object.keys(pendingPatch.current).length > 0) {
        api.prefs.set(pendingPatch.current).catch(() => undefined)
      }
      timers.current.forEach((t) => window.clearTimeout(t))
    }
  }, [])

  const normalizedPrefs = useMemo(() => {
    return { ...prefs, appearance: { ...prefs.appearance, navOrder: normalizeNavOrder(prefs.appearance.navOrder, prefs.appearance.hiddenNav) } }
  }, [prefs])

  const value: AppStateValue = {
    ready,
    prefs: normalizedPrefs,
    updatePrefs,
    resetPrefs,
    vms,
    refreshVms,
    syncVms,
    readiness,
    readinessError,
    refreshing,
    refreshReadiness,
    activity,
    refreshActivity,
    page,
    navigate,
    selectedVmId,
    openVm,
    toasts,
    notify,
    dismissToast,
    busy,
    setBusy,
    progress,
    setProgress
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

function hexToRgbLocal(hex: string): [number, number, number] {
  let h = (hex || '').replace('#', '').trim()
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return [34, 211, 238]
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

export function useApp(): AppStateValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}

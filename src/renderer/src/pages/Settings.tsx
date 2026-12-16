import { useEffect, useState } from 'react'
import type { BackendCapabilities, NavId, NetworkMode, UiProfile, UpdateCheckResult } from '@shared/types'
import {
  DEFAULT_SHORTCUTS,
  FONT_OPTIONS,
  GUEST_OS_CATALOG,
  NETWORK_MODE_INFO,
  SHORTCUT_LABELS,
  formatShortcut,
  hexToRgb,
  isValidHex,
  normalizeNavOrder,
  rgbToHex,
  visibleNavItems
} from '@shared/defaults'
import { validateFolderPath } from '@shared/validate'
import { Button, ConfirmDialog, ErrorBanner, Field, IconButton, Modal, Notice, SectionCard, Tabs, Toggle } from '../components/ui'
import { Icon } from '../components/Icon'
import { UninstallWizard } from '../components/UninstallWizard'
import { useApp } from '../state/AppState'
import { api, errorText, formatBytes, formatDate } from '../api'
import { logo } from '../brand'

const TABS = [
  { id: 'general', label: 'General' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'virtualization', label: 'Virtualization' },
  { id: 'defaults', label: 'VM Defaults & Storage' },
  { id: 'networking', label: 'Networking' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'shortcuts', label: 'Shortcuts' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'privacy', label: 'Privacy & Updates' },
  { id: 'about', label: 'About' }
]

const ACCENT_PRESETS = ['#22D3EE', '#38BDF8', '#6366F1', '#A855F7', '#F472B6', '#FB7185', '#F59E0B', '#34D399']

function normalizeHex(value: string): string | null {
  if (!isValidHex(value)) return null
  let h = value.trim().replace('#', '')
  if (h.length === 3) {
    h = h
      .split('')
      .map((c) => c + c)
      .join('')
  }
  return '#' + h.toUpperCase()
}

function clamp255(value: string, fallback: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(255, Math.round(n)))
}

function RgbInputs({ hex, onChange, label }: { hex: string; onChange: (hex: string) => void; label: string }): JSX.Element {
  const [r, g, b] = hexToRgb(hex)
  return (
    <div className="rgb-row" role="group" aria-label={`${label} RGB values`}>
      <label>
        <span>R</span>
        <input className="input input-xs" type="number" min={0} max={255} value={r} onChange={(e) => onChange(rgbToHex(clamp255(e.target.value, r), g, b))} />
      </label>
      <label>
        <span>G</span>
        <input className="input input-xs" type="number" min={0} max={255} value={g} onChange={(e) => onChange(rgbToHex(r, clamp255(e.target.value, g), b))} />
      </label>
      <label>
        <span>B</span>
        <input className="input input-xs" type="number" min={0} max={255} value={b} onChange={(e) => onChange(rgbToHex(r, g, clamp255(e.target.value, b)))} />
      </label>
    </div>
  )
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  label: string
}): JSX.Element {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={`segmented-btn ${value === o.value ? 'segmented-active' : ''}`} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function SettingsPage(): JSX.Element {
  const [tab, setTab] = useState('general')
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-sub">Customize VYRON, manage the backend, and control your data.</p>
        </div>
      </header>
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      <div className="settings-body">
        {tab === 'general' ? <GeneralTab onOpenTab={setTab} /> : null}
        {tab === 'appearance' ? <AppearanceTab /> : null}
        {tab === 'virtualization' ? <VirtualizationTab /> : null}
        {tab === 'defaults' ? <DefaultsTab /> : null}
        {tab === 'networking' ? <NetworkingTab /> : null}
        {tab === 'integrations' ? <IntegrationsTab /> : null}
        {tab === 'shortcuts' ? <ShortcutsTab /> : null}
        {tab === 'notifications' ? <NotificationsTab /> : null}
        {tab === 'privacy' ? <PrivacyTab /> : null}
        {tab === 'about' ? <AboutTab /> : null}
      </div>
    </div>
  )
}

/* ---------------- General ---------------- */

function GeneralTab({ onOpenTab }: { onOpenTab: (id: string) => void }): JSX.Element {
  const { prefs, updatePrefs } = useApp()
  const items = visibleNavItems(prefs.appearance.navOrder, prefs.appearance.hiddenNav)
  return (
    <div className="settings-stack">
      <SectionCard title="Startup" subtitle="Choose what VYRON shows when it opens.">
        <div className="form-grid">
          <Field label="Startup window" hint="Open the dashboard or go straight to the VM library.">
            <select className="input" value={prefs.startupWindow} onChange={(e) => updatePrefs({ startupWindow: e.target.value === 'library' ? 'library' : 'home' })}>
              <option value="home">Home dashboard</option>
              <option value="library">Virtual Machines library</option>
            </select>
          </Field>
          <Field label="Startup page" hint="Used when the startup window is the Home dashboard.">
            <select
              className="input"
              value={prefs.startupPage}
              disabled={prefs.startupWindow === 'library'}
              onChange={(e) => updatePrefs({ startupPage: e.target.value as NavId })}
            >
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Confirmations" subtitle="Critical destructive actions always need a confirmation, even when these are off.">
        <div className="toggle-list">
          <Toggle
            checked={prefs.confirmPowerOff}
            onChange={(v) => updatePrefs({ confirmPowerOff: v })}
            label="Confirm forced power off"
            description="Ask before a VM is stopped without a graceful shutdown. Unsaved guest data can be lost."
          />
          <Toggle
            checked={prefs.confirmRestart}
            onChange={(v) => updatePrefs({ confirmRestart: v })}
            label="Confirm forced restart"
            description="Ask before a VM is forced off and started again."
          />
        </div>
        <Notice tone="info">
          Deleting VM files, restoring checkpoints, and removing VM registrations always ask for confirmation. They cannot be turned off.
        </Notice>
      </SectionCard>

      <SectionCard title="Keyboard shortcuts" subtitle="Navigate VYRON without the mouse.">
        <p className="panel-text">Edit navigation shortcuts on the Shortcuts tab. Default: Alt+1 to Alt+8 for the navigation items.</p>
        <Button icon="keyboard" onClick={() => onOpenTab('shortcuts')}>
          Open shortcut settings
        </Button>
      </SectionCard>
    </div>
  )
}

/* ---------------- Appearance ---------------- */

function AppearanceTab(): JSX.Element {
  const { prefs, updatePrefs, resetPrefs, notify } = useApp()
  const a = prefs.appearance
  const [accentText, setAccentText] = useState(a.accent)
  const [accent2Text, setAccent2Text] = useState(a.accent2)
  const [profileName, setProfileName] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)

  useEffect(() => {
    setAccentText(a.accent)
  }, [a.accent])
  useEffect(() => {
    setAccent2Text(a.accent2)
  }, [a.accent2])

  const order = normalizeNavOrder(a.navOrder, a.hiddenNav)
  const hidden = a.hiddenNav
  const inFontList = FONT_OPTIONS.some((f) => f.value === a.fontFamily)

  const moveNav = (index: number, dir: -1 | 1): void => {
    const next = [...order]
    const j = index + dir
    if (j < 0 || j >= next.length) return
    ;[next[index], next[j]] = [next[j], next[index]]
    updatePrefs({ appearance: { navOrder: next } })
  }

  const toggleHidden = (id: NavId, show: boolean): void => {
    const next = show ? hidden.filter((h) => h !== id) : Array.from(new Set([...hidden, id]))
    updatePrefs({ appearance: { hiddenNav: next, navOrder: order } })
  }

  const onAccentText = (value: string): void => {
    setAccentText(value)
    const n = normalizeHex(value)
    if (n) updatePrefs({ appearance: { accent: n } })
  }

  const onAccent2Text = (value: string): void => {
    setAccent2Text(value)
    const n = normalizeHex(value)
    if (n) updatePrefs({ appearance: { accent2: n } })
  }

  const saveProfile = (): void => {
    const clean = profileName.trim()
    if (!clean) return
    const profile: UiProfile = {
      name: clean,
      appearance: { ...a, hiddenNav: [...a.hiddenNav], navOrder: [...order] }
    }
    const next = [...prefs.profiles.filter((p) => p.name.toLowerCase() !== clean.toLowerCase()), profile]
    updatePrefs({ profiles: next })
    setProfileName('')
    notify('success', 'Profile saved', `"${clean}" stores the current appearance and layout.`)
  }

  const applyProfile = (profile: UiProfile): void => {
    updatePrefs({ appearance: profile.appearance })
    notify('info', 'Profile applied', `"${profile.name}" is now active.`)
  }

  const deleteProfile = (name: string): void => {
    updatePrefs({ profiles: prefs.profiles.filter((p) => p.name !== name) })
  }

  return (
    <div className="settings-stack">
      <SectionCard title="Theme" subtitle="Dark and light themes. OLED is true black for OLED displays.">
        <Segmented
          label="Theme"
          value={a.theme}
          onChange={(v) => updatePrefs({ appearance: { theme: v } })}
          options={[
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
            { value: 'oled', label: 'OLED (true black)' }
          ]}
        />
      </SectionCard>

      <SectionCard title="Accent colors" subtitle="Used for highlights, focus rings, and primary buttons.">
        <div className="color-editor">
          <div className="color-block">
            <div className="color-block-title">Primary accent</div>
            <div className="color-row">
              <input
                type="color"
                className="color-input"
                aria-label="Primary accent color picker"
                value={a.accent}
                onChange={(e) => updatePrefs({ appearance: { accent: e.target.value.toUpperCase() } })}
              />
              <Field label="HEX value" error={!normalizeHex(accentText) ? 'Use #RGB or #RRGGBB.' : null}>
                <input className="input input-narrow" value={accentText} maxLength={7} onChange={(e) => onAccentText(e.target.value)} aria-label="Primary accent HEX" />
              </Field>
              <RgbInputs label="Primary accent" hex={a.accent} onChange={(hex) => updatePrefs({ appearance: { accent: hex } })} />
            </div>
            <div className="swatches">
              {ACCENT_PRESETS.map((c) => (
                <button key={c} type="button" className={`swatch ${a.accent === c ? 'swatch-active' : ''}`} style={{ background: c }} onClick={() => updatePrefs({ appearance: { accent: c } })} aria-label={`Use accent ${c}`} title={c} />
              ))}
            </div>
          </div>

          <div className="color-block">
            <div className="color-block-title">Secondary accent</div>
            <div className="color-row">
              <input
                type="color"
                className="color-input"
                aria-label="Secondary accent color picker"
                value={a.accent2}
                onChange={(e) => updatePrefs({ appearance: { accent2: e.target.value.toUpperCase() } })}
              />
              <Field label="HEX value" error={!normalizeHex(accent2Text) ? 'Use #RGB or #RRGGBB.' : null}>
                <input className="input input-narrow" value={accent2Text} maxLength={7} onChange={(e) => onAccent2Text(e.target.value)} aria-label="Secondary accent HEX" />
              </Field>
              <RgbInputs label="Secondary accent" hex={a.accent2} onChange={(hex) => updatePrefs({ appearance: { accent2: hex } })} />
            </div>
            <div className="swatches">
              {ACCENT_PRESETS.map((c) => (
                <button key={c} type="button" className={`swatch ${a.accent2 === c ? 'swatch-active' : ''}`} style={{ background: c }} onClick={() => updatePrefs({ appearance: { accent2: c } })} aria-label={`Use secondary accent ${c}`} title={c} />
              ))}
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Layout and motion" subtitle="Control spacing, fonts, and animation.">
        <div className="settings-group">
          <div className="settings-row">
            <div>
              <div className="settings-row-label">UI density</div>
              <div className="settings-row-desc">How much space each control takes.</div>
            </div>
            <Segmented
              label="UI density"
              value={a.density}
              onChange={(v) => updatePrefs({ appearance: { density: v } })}
              options={[
                { value: 'compact', label: 'Compact' },
                { value: 'comfortable', label: 'Comfortable' },
                { value: 'spacious', label: 'Spacious' }
              ]}
            />
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row-label">Animation intensity</div>
              <div className="settings-row-desc">Reduce or remove motion effects.</div>
            </div>
            <Segmented
              label="Animation intensity"
              value={a.animations}
              onChange={(v) => updatePrefs({ appearance: { animations: v } })}
              options={[
                { value: 'full', label: 'Full' },
                { value: 'subtle', label: 'Subtle' },
                { value: 'none', label: 'None' }
              ]}
            />
          </div>
          <Toggle
            checked={a.reducedMotion}
            onChange={(v) => updatePrefs({ appearance: { reducedMotion: v } })}
            label="Reduce motion"
            description="Turns off transitions and animations across VYRON. VYRON also follows the Windows reduced-motion setting."
          />
          <Field label="Interface font">
            <select className="input" value={inFontList ? a.fontFamily : '__custom__'} onChange={(e) => { if (e.target.value !== '__custom__') updatePrefs({ appearance: { fontFamily: e.target.value } }) }}>
              {FONT_OPTIONS.map((f) => (
                <option key={f.label} value={f.value}>
                  {f.label}
                </option>
              ))}
              <option value="__custom__">Custom font family…</option>
            </select>
          </Field>
          <Field label="Custom font family" hint="Use fonts installed on this PC. Always add a fallback, for example: 'Cascadia Mono', Consolas, monospace">
            <input className="input" value={inFontList ? '' : a.fontFamily} placeholder={inFontList ? 'Select a preset above, or type here' : a.fontFamily} onChange={(e) => updatePrefs({ appearance: { fontFamily: e.target.value || "'Segoe UI', system-ui, sans-serif" } })} />
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Navigation and library" subtitle="Resize, reorder, or hide navigation items. Settings and Help always stay visible.">
        <Field label={`Navigation panel width: ${a.navWidth}px`} hint="You can also drag the edge of the sidebar.">
          <input type="range" min={188} max={400} step={4} value={a.navWidth} onChange={(e) => updatePrefs({ appearance: { navWidth: Number(e.target.value) } })} aria-label="Navigation panel width" />
        </Field>

        <div className="nav-order-list">
          {order.map((id, index) => {
            const item = visibleNavItems(order, []).find((n) => n.id === id)
            if (!item) return null
            const locked = id === 'settings' || id === 'help'
            return (
              <div key={id} className="nav-order-row">
                <span className="nav-order-name">{item.label}</span>
                <div className="nav-order-tools">
                  <IconButton icon="up" label={`Move ${item.label} up`} onClick={() => moveNav(index, -1)} disabled={index === 0} />
                  <IconButton icon="down" label={`Move ${item.label} down`} onClick={() => moveNav(index, 1)} disabled={index === order.length - 1} />
                  <Toggle checked={!hidden.includes(id)} onChange={(show) => toggleHidden(id, show)} label={`Show ${item.label}`} disabled={locked} />
                </div>
              </div>
            )
          })}
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">Default library view</div>
            <div className="settings-row-desc">Used by the Virtual Machines page. You can switch it there too.</div>
          </div>
          <Segmented
            label="Default library view"
            value={a.cardView}
            onChange={(v) => updatePrefs({ appearance: { cardView: v } })}
            options={[
              { value: 'grid', label: 'Cards' },
              { value: 'list', label: 'List' }
            ]}
          />
        </div>
      </SectionCard>

      <SectionCard title="UI profiles" subtitle="Save named appearance and layout profiles and switch between them.">
        {prefs.profiles.length === 0 ? (
          <p className="muted">No profiles saved yet. Set up your appearance and layout, then save it here.</p>
        ) : (
          <ul className="profile-list">
            {prefs.profiles.map((p) => (
              <li key={p.name} className="profile-row">
                <div>
                  <div className="profile-name">{p.name}</div>
                  <div className="profile-meta">
                    {p.appearance.theme} · {p.appearance.density} · accent {p.appearance.accent} · {p.appearance.cardView === 'grid' ? 'cards' : 'list'}
                  </div>
                </div>
                <div className="profile-actions">
                  <Button size="sm" icon="check" onClick={() => applyProfile(p)}>
                    Apply
                  </Button>
                  <Button size="sm" variant="ghost" icon="trash" onClick={() => deleteProfile(p.name)}>
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="inline-form">
          <Field label="Profile name">
            <input className="input" value={profileName} maxLength={40} onChange={(e) => setProfileName(e.target.value)} placeholder="Example: Work dark, Teaching light" />
          </Field>
          <Button variant="primary" icon="check" onClick={saveProfile} disabled={!profileName.trim()}>
            Save current as profile
          </Button>
        </div>
      </SectionCard>

      <SectionCard title="Reset" subtitle="Return every appearance and behavior setting to its default.">
        <Button variant="danger" icon="restart" onClick={() => setConfirmReset(true)}>
          Reset all settings to defaults
        </Button>
      </SectionCard>

      {confirmReset ? (
        <ConfirmDialog
          title="Reset all settings to defaults?"
          danger
          confirmLabel="Reset settings"
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            setConfirmReset(false)
            void resetPrefs()
          }}
        >
          <p>Theme, accent colors, density, motion, fonts, navigation layout, shortcuts, VM defaults, and saved profiles return to their default values.</p>
          <p>Your virtual machines, activity history, and VM files are not changed.</p>
        </ConfirmDialog>
      ) : null}
    </div>
  )
}

/* ---------------- Virtualization ---------------- */

const FEATURE_ROWS: { key: keyof BackendCapabilities['features']; label: string; note: string }[] = [
  { key: 'lifecycle', label: 'Start, shut down, power off, restart', note: 'Uses the real VM backend on this PC.' },
  { key: 'pauseResume', label: 'Pause and resume', note: 'Supported for running VMs.' },
  { key: 'snapshots', label: 'Checkpoints', note: 'Hyper-V checkpoints or QEMU qcow2 snapshots.' },
  { key: 'clone', label: 'Clone', note: 'Full copy with a new identity. The VM must be off.' },
  { key: 'configEdit', label: 'Edit CPU, memory, disk, network', note: 'Only while the VM is powered off.' },
  { key: 'diskExpand', label: 'Expand virtual disk', note: 'Expand only. The guest filesystem must also support it.' },
  { key: 'startFromIso', label: 'Install from a user-provided ISO', note: 'Attached as a virtual DVD drive.' },
  { key: 'existingDisk', label: 'Use an existing virtual disk', note: 'Attaches an existing virtual disk in place.' },
  { key: 'exportImport', label: 'Export and import VM packages', note: 'Export needs a powered-off VM.' },
  { key: 'console', label: 'Separate VM console window', note: 'Hyper-V uses vmconnect.exe. QEMU opens its own window when the VM starts.' },
  { key: 'sharedFolders', label: 'Shared folders', note: 'Not provided by the selected backend.' },
  { key: 'clipboard', label: 'Clipboard sharing', note: 'Not provided by the selected backend.' },
  { key: 'dragAndDrop', label: 'Drag and drop files', note: 'Not provided by the selected backend.' },
  { key: 'seamlessMode', label: 'Seamless (coherence) mode', note: 'Not provided by the selected backend.' }
]

function VirtualizationTab(): JSX.Element {
  const { readiness, refreshing, refreshReadiness, navigate } = useApp()
  const caps = readiness?.backend ?? null
  const [switches, setSwitches] = useState<{ name: string; type: string; status: string }[]>([])
  const [switchError, setSwitchError] = useState<string | null>(null)

  const loadSwitches = (): void => {
    api.system
      .switches()
      .then((res) => {
        if (res.ok) {
          setSwitches(res.switches)
          setSwitchError(null)
        } else {
          setSwitches([])
          setSwitchError(res.error ?? 'Could not read virtual switches.')
        }
      })
      .catch((err) => setSwitchError(errorText(err)))
  }

  useEffect(() => {
    if (caps?.detected && caps.backend !== 'qemu') loadSwitches()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caps?.detected, caps?.ready, caps?.backend])

  return (
    <div className="settings-stack">
      <SectionCard
        title="Virtualization backend"
        subtitle="The backend that provides real virtual machines. VYRON checks it live."
        actions={
          <Button
            icon="refresh"
            busy={refreshing}
            onClick={() => {
              void refreshReadiness().then(() => loadSwitches())
            }}
          >
            Check again
          </Button>
        }
      >
        {!caps ? (
          <div className="mini-empty">
            <Icon name="refresh" size={20} />
            <p>Checking the virtualization backend…</p>
          </div>
        ) : (
          <>
            <div className={`backend-option ${caps.ready ? 'backend-option-ok' : 'backend-option-bad'}`}>
              <div className="backend-option-icon">
                <Icon name={caps.ready ? 'check' : 'warning'} size={20} />
              </div>
              <div className="backend-option-text">
                <div className="backend-option-title">
                  {caps.name} — {caps.ready ? 'ready' : 'not ready'}
                </div>
                <div className="backend-option-sub">
                  {caps.ready
                    ? `${caps.name} can create and run virtual machines on this PC.${caps.backend === 'qemu' ? ' QEMU uses WHPX (Windows Hypervisor Platform).' : ''}`
                    : caps.reasons[0] ?? 'The backend is not ready.'}
                </div>
              </div>
            </div>

            {caps.reasons.length > 0 ? (
              <Notice tone="warn">
                <strong>Why the backend is not ready:</strong>
                <ul className="plain-list">
                  {caps.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </Notice>
            ) : null}

            <div className="info-grid">
              <div>
                <span className="detail-k">{caps.backend === 'qemu' ? 'Windows Hypervisor Platform' : 'Hyper-V feature state'}</span>
                <span className="info-strong">{caps.featureState}</span>
              </div>
              <div>
                <span className="detail-k">Hypervisor active</span>
                <span className="info-strong">{caps.hypervisorPresent ? 'Yes' : 'No'}</span>
              </div>
              <div>
                <span className="detail-k">CPU virtualization in firmware</span>
                <span className="info-strong">{caps.firmwareVirtualization ? 'Enabled' : 'Disabled'}</span>
              </div>
              <div>
                <span className="detail-k">Windows edition</span>
                <span className="info-strong">{caps.edition}</span>
              </div>
              <div>
                <span className="detail-k">Edition supported</span>
                <span className="info-strong">{caps.editionSupported ? 'Yes' : 'No'}</span>
              </div>
              <div>
                <span className="detail-k">Running as administrator</span>
                <span className="info-strong">
                  {caps.backend === 'qemu' ? 'Not needed for QEMU' : caps.admin ? 'Yes' : 'No — UAC prompt per operation'}
                </span>
              </div>
            </div>
            {!caps.ready ? (
              <Button icon="help" onClick={() => navigate('help')}>
                Open Help &amp; Diagnostics
              </Button>
            ) : null}
          </>
        )}
      </SectionCard>

      <SectionCard title="Capability matrix" subtitle="Controls are disabled when the backend does not support a feature.">
        <table className="matrix-table">
          <thead>
            <tr>
              <th>Feature</th>
              <th>Supported</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {FEATURE_ROWS.map((row) => {
              const supported = Boolean(caps?.features[row.key])
              return (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td>
                    <span className={`cap-pill ${supported ? 'cap-yes' : 'cap-no'}`}>
                      <Icon name={supported ? 'check' : 'x'} size={13} /> {supported ? 'Yes' : 'No'}
                    </span>
                  </td>
                  <td className="muted">{row.note}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </SectionCard>

      {caps?.backend === 'qemu' ? (
        <SectionCard title="Networking (QEMU)" subtitle="How QEMU connects virtual machines to networks.">
          <p className="muted">
            Default Switch (NAT) uses QEMU user-mode networking: the guest can reach the internet through this PC, and other devices
            cannot reach the guest. Not connected removes the network adapter. External and Internal Hyper-V switches are not available on
            the QEMU backend. VYRON does not add port forwarding.
          </p>
        </SectionCard>
      ) : (
        <SectionCard title="Virtual switches" subtitle="Hyper-V network switches found on this PC. VYRON does not create or change switches.">
          {!caps?.detected ? (
            <Notice tone="info">Hyper-V tools are not available, so VYRON cannot list virtual switches.</Notice>
          ) : switchError ? (
            <ErrorBanner message={switchError} onRetry={loadSwitches} />
          ) : switches.length === 0 ? (
            <p className="muted">No virtual switches found. Create them in Hyper-V Manager, then check again.</p>
          ) : (
            <ul className="switch-list">
              {switches.map((s) => (
                <li key={s.name}>
                  <span className="switch-name">{s.name}</span>
                  <span className="badge badge-info">{s.type}</span>
                  {s.status ? <span className="muted">{s.status}</span> : null}
                </li>
              ))}
            </ul>
          )}
          <Notice tone="info">Switches and advanced network settings are managed in Windows Hyper-V Manager. VYRON does not add port forwarding.</Notice>
        </SectionCard>
      )}
    </div>
  )
}

/* ---------------- VM Defaults & Storage ---------------- */

function DefaultsTab(): JSX.Element {
  const { prefs, updatePrefs, notify } = useApp()
  const d = prefs.vmDefaults
  const [osLabel, setOsLabel] = useState(d.guestOsLabel)
  const [cpu, setCpu] = useState(String(d.cpuCount))
  const [memory, setMemory] = useState(String(d.memoryMb))
  const [disk, setDisk] = useState(String(d.diskSizeGb))
  const [diskFormat, setDiskFormat] = useState(d.diskFormat)
  const [netMode, setNetMode] = useState<NetworkMode>(d.networkMode)
  const [folder, setFolder] = useState(prefs.defaultVmFolder)

  const folderError = validateFolderPath(folder, 'Default VM folder')
  const cpuNum = Number(cpu)
  const memNum = Number(memory)
  const diskNum = Number(disk)
  const errors: string[] = []
  if (folderError) errors.push(folderError)
  if (!Number.isInteger(cpuNum) || cpuNum < 1) errors.push('Default CPU cores must be a whole number of at least 1.')
  if (!Number.isInteger(memNum) || memNum < 512) errors.push('Default memory must be at least 512 MB.')
  if (!Number.isFinite(diskNum) || diskNum < 1 || diskNum > 4096) errors.push('Default disk size must be between 1 and 4096 GB.')

  const browse = async (): Promise<void> => {
    const picked = await api.dialog.pickFolder(folder)
    if (picked) setFolder(picked)
  }

  const save = (): void => {
    if (errors.length > 0) return
    const opt = GUEST_OS_CATALOG.find((o) => o.label === osLabel)
    updatePrefs({
      defaultVmFolder: folder.trim(),
      vmDefaults: {
        cpuCount: cpuNum,
        memoryMb: memNum,
        diskSizeGb: diskNum,
        diskFormat,
        networkMode: netMode,
        guestOsLabel: osLabel,
        guestOsFamily: opt?.family ?? 'linux'
      }
    })
    notify('success', 'Defaults saved', 'New VMs and sandboxes use these values.')
  }

  return (
    <div className="settings-stack">
      <SectionCard title="New VM defaults" subtitle="Pre-filled values in the Create VM wizard and the Developer Sandbox.">
        <div className="form-grid">
          <Field label="Default guest OS">
            <select className="input" value={osLabel} onChange={(e) => setOsLabel(e.target.value)}>
              {GUEST_OS_CATALOG.map((o) => (
                <option key={o.label} value={o.label}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Default CPU cores">
            <input className="input" type="number" min={1} step={1} value={cpu} onChange={(e) => setCpu(e.target.value)} />
          </Field>
          <Field label="Default memory (MB)">
            <input className="input" type="number" min={512} step={256} value={memory} onChange={(e) => setMemory(e.target.value)} />
          </Field>
          <Field label="Default disk size (GB)">
            <input className="input" type="number" min={1} max={4096} step={1} value={disk} onChange={(e) => setDisk(e.target.value)} />
          </Field>
          <Field label="Default disk format">
            <select className="input" value={diskFormat} onChange={(e) => setDiskFormat(e.target.value as 'dynamic' | 'fixed')}>
              <option value="dynamic">Dynamic</option>
              <option value="fixed">Fixed</option>
            </select>
          </Field>
          <Field label="Default network mode" hint={NETWORK_MODE_INFO[netMode].short}>
            <select className="input" value={netMode} onChange={(e) => setNetMode(e.target.value as NetworkMode)}>
              {(Object.keys(NETWORK_MODE_INFO) as NetworkMode[]).map((m) => (
                <option key={m} value={m}>
                  {NETWORK_MODE_INFO[m].label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Storage" subtitle="Where new VMs, disks, sandboxes, and clones are saved.">
        <Field label="Default VM folder" hint="Each new VM gets a subfolder with its name. Existing VMs keep their current location." error={folder ? folderError : null}>
          <div className="input-row">
            <input className="input" value={folder} onChange={(e) => setFolder(e.target.value)} />
            <Button icon="folder" onClick={() => void browse()}>
              Browse
            </Button>
          </div>
        </Field>
        <Notice tone="info">
          Moving an existing VM folder is not offered in v1.0. Use Hyper-V Manager for advanced storage moves, or create the VM in the new
          folder from the start.
        </Notice>
      </SectionCard>

      {errors.length > 0 ? (
        <Notice tone="err">
          <ul className="plain-list">
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </Notice>
      ) : null}

      <div className="form-actions">
        <Button variant="primary" icon="check" onClick={save} disabled={errors.length > 0}>
          Save defaults
        </Button>
      </div>
    </div>
  )
}

/* ---------------- Shortcuts ---------------- */

function ShortcutsTab(): JSX.Element {
  const { prefs, updatePrefs, notify } = useApp()
  const [listening, setListening] = useState<string | null>(null)

  useEffect(() => {
    if (!listening) return
    const handler = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setListening(null)
        return
      }
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return
      const combo = formatShortcut(e)
      const conflict = Object.entries(prefs.keyboardShortcuts).find(([action, binding]) => action !== listening && binding === combo)
      if (conflict) {
        notify('error', 'Shortcut already in use', `${combo} is assigned to "${SHORTCUT_LABELS[conflict[0]] ?? conflict[0]}". Choose another combination.`)
        setListening(null)
        return
      }
      updatePrefs({ keyboardShortcuts: { [listening]: combo } })
      notify('success', 'Shortcut updated', `${SHORTCUT_LABELS[listening] ?? listening}: ${combo}`)
      setListening(null)
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [listening, prefs.keyboardShortcuts, updatePrefs, notify])

  const reset = (): void => {
    updatePrefs({ keyboardShortcuts: { ...DEFAULT_SHORTCUTS } })
    notify('info', 'Shortcuts reset to defaults')
  }

  return (
    <div className="settings-stack">
      <SectionCard
        title="Keyboard shortcuts"
        subtitle="Select Change, then press the new key combination. Press Escape to cancel."
        actions={
          <Button size="sm" icon="restart" onClick={reset}>
            Reset defaults
          </Button>
        }
      >
        <ul className="shortcut-list">
          {Object.keys(SHORTCUT_LABELS).map((action) => {
            const binding = prefs.keyboardShortcuts[action] ?? ''
            const isListening = listening === action
            return (
              <li key={action} className="shortcut-row">
                <span className="shortcut-label">{SHORTCUT_LABELS[action]}</span>
                <span className="shortcut-keys">
                  {isListening ? (
                    <span className="listening-text">Press keys… (Esc to cancel)</span>
                  ) : binding ? (
                    binding.split('+').map((k) => (
                      <kbd key={k} className="kbd">
                        {k}
                      </kbd>
                    ))
                  ) : (
                    <span className="muted">Not set</span>
                  )}
                </span>
                <span className="shortcut-actions">
                  <Button size="sm" icon="keyboard" onClick={() => setListening(action)} disabled={isListening}>
                    Change
                  </Button>
                  <Button size="sm" variant="ghost" icon="x" onClick={() => updatePrefs({ keyboardShortcuts: { [action]: '' } })} disabled={!binding}>
                    Clear
                  </Button>
                </span>
              </li>
            )
          })}
        </ul>
        <Notice tone="info">Shortcuts work when you are not typing in a text field. If two actions use the same keys, VYRON warns you before it saves.</Notice>
      </SectionCard>
    </div>
  )
}

/* ---------------- Networking ---------------- */

function NetworkingTab(): JSX.Element {
  const { prefs, updatePrefs, readiness, notify } = useApp()
  const caps = readiness?.backend ?? null
  const [switches, setSwitches] = useState<{ name: string; type: string; status: string }[]>([])
  const [switchError, setSwitchError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const loadSwitches = (): void => {
    setLoading(true)
    api.system
      .switches()
      .then((res) => {
        if (res.ok) {
          setSwitches(res.switches)
          setSwitchError(null)
        } else {
          setSwitches([])
          setSwitchError(res.error ?? 'Could not read virtual switches.')
        }
      })
      .catch((err) => setSwitchError(errorText(err)))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (caps?.detected) loadSwitches()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caps?.detected])

  const mode = prefs.vmDefaults.networkMode

  return (
    <div className="settings-stack">
      <SectionCard title="Default network mode" subtitle="Pre-selected in the Create VM wizard and the Developer Sandbox.">
        <Field label="Network mode for new VMs" hint={NETWORK_MODE_INFO[mode].short}>
          <select
            className="input"
            value={mode}
            onChange={(e) => {
              updatePrefs({ vmDefaults: { networkMode: e.target.value as NetworkMode } })
              notify('info', 'Default network mode saved', NETWORK_MODE_INFO[e.target.value as NetworkMode].label)
            }}
          >
            {(Object.keys(NETWORK_MODE_INFO) as NetworkMode[]).map((m) => (
              <option key={m} value={m}>
                {NETWORK_MODE_INFO[m].label}
              </option>
            ))}
          </select>
        </Field>
        <Notice tone="info">{NETWORK_MODE_INFO[mode].detail}</Notice>
        <p className="panel-text">
          VYRON does not create, change, or delete Hyper-V virtual switches. Create External (bridged) and Internal (host-only) switches in
          Windows Hyper-V Manager, then select them in the wizard or in the VM settings. VYRON adds no hidden port forwarding and no
          covert network exposure.
        </p>
      </SectionCard>

      <SectionCard
        title="Hyper-V virtual switches"
        subtitle="Switches found on this PC. Read-only."
        actions={
          <Button size="sm" icon="refresh" onClick={loadSwitches} busy={loading} disabled={!caps?.detected}>
            Refresh
          </Button>
        }
      >
        {!caps?.detected ? (
          <Notice tone="info">Hyper-V tools are not available on this PC, so VYRON cannot list virtual switches.</Notice>
        ) : switchError ? (
          <ErrorBanner message={switchError} onRetry={loadSwitches} />
        ) : switches.length === 0 ? (
          <p className="muted">No virtual switches found. Create them in Hyper-V Manager, then select Refresh.</p>
        ) : (
          <ul className="switch-list">
            {switches.map((s) => (
              <li key={s.name}>
                <span className="switch-name">{s.name}</span>
                <span className="badge badge-info">{s.type}</span>
                {s.status ? <span className="muted">{s.status}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}

/* ---------------- Integrations ---------------- */

const INTEGRATION_ROWS: { key: keyof BackendCapabilities['features']; label: string; detail: string }[] = [
  {
    key: 'sharedFolders',
    label: 'Shared folders',
    detail: 'Needs a backend and guest tools that expose a chosen host folder. The Hyper-V backend in VYRON does not provide this, and VYRON does not grant broad host filesystem access by default.'
  },
  {
    key: 'clipboard',
    label: 'Clipboard sharing',
    detail: 'Needs guest integration that the Hyper-V backend in VYRON does not provide. Copy and paste inside the VM Connect window follows Windows VM Connect behavior.'
  },
  {
    key: 'dragAndDrop',
    label: 'Drag and drop files',
    detail: 'Not provided by the Hyper-V backend in VYRON.'
  },
  {
    key: 'seamlessMode',
    label: 'Seamless (coherence) mode',
    detail: 'Not provided by the Hyper-V backend in VYRON. The VM runs in its own VM Connect window.'
  }
]

function IntegrationsTab(): JSX.Element {
  const { readiness, vms } = useApp()
  const caps = readiness?.backend ?? null
  const anyEnabled = INTEGRATION_ROWS.some((row) => Boolean(caps?.features[row.key]))

  return (
    <div className="settings-stack">
      <SectionCard title="Guest integration" subtitle="What the selected backend can do between the host and the guest.">
        <Notice tone={anyEnabled ? 'ok' : 'info'} icon="lock">
          {anyEnabled
            ? 'Some integration features are available on this PC. VYRON enables only the ones the backend reports as supported.'
            : 'This backend provides no host-guest integration features. VYRON shows them as unavailable and does not fake them. VM data moves through networks or drives you attach to the VM.'}
        </Notice>
        <table className="matrix-table">
          <thead>
            <tr>
              <th>Feature</th>
              <th>Status</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {INTEGRATION_ROWS.map((row) => {
              const supported = Boolean(caps?.features[row.key])
              return (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td>
                    <span className={`cap-pill ${supported ? 'cap-yes' : 'cap-no'}`}>
                      <Icon name={supported ? 'check' : 'x'} size={13} /> {supported ? 'Available' : 'Not available'}
                    </span>
                  </td>
                  <td className="muted">{row.detail}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </SectionCard>

      <SectionCard title="Permission boundaries" subtitle="What VYRON does and does not share with guests.">
        <ul className="plain-list feature-list">
          <li>VYRON never shares a host folder with a guest unless a supported integration feature lets you select that exact folder.</li>
          <li>Host credentials, VYRON preferences, logs, and other VMs are never exposed to a guest.</li>
          <li>Network access follows the switch you choose in the VM settings. Nothing is forwarded without your choice.</li>
          <li>The VM Connect console shows only the selected VM display and keyboard input.</li>
        </ul>
      </SectionCard>

      <SectionCard title="Your virtual machines" subtitle="Integration state for each VM in the library.">
        {vms.length === 0 ? (
          <p className="muted">No virtual machines yet.</p>
        ) : (
          <ul className="switch-list">
            {vms.map((v) => (
              <li key={v.id}>
                <span className="switch-name">{v.name}</span>
                <span className="muted">
                  Shared folder: {v.integration.sharedFolderHostPath ?? 'none'} · Clipboard sharing: {caps?.features.clipboard && v.integration.clipboard ? 'on' : 'off'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}

/* ---------------- Notifications ---------------- */

function NotificationsTab(): JSX.Element {
  const { prefs, updatePrefs } = useApp()
  return (
    <div className="settings-stack">
      <SectionCard title="In-app notifications" subtitle="Short messages in the corner of the window.">
        <Toggle
          checked={prefs.notifications}
          onChange={(v) => updatePrefs({ notifications: v })}
          label="Show success and information notifications"
          description="Error messages always show so you never miss a failure."
        />
        <Notice tone="info">
          VYRON sends no desktop notifications and no emails. Notifications appear only inside the VYRON window, and the full history is
          always in Activity / Logs.
        </Notice>
      </SectionCard>
    </div>
  )
}

/* ---------------- Privacy & Updates ---------------- */

function PrivacyTab(): JSX.Element {
  const { prefs, updatePrefs, notify } = useApp()
  const [exporting, setExporting] = useState(false)
  const [exportInfo, setExportInfo] = useState<{ path: string; bytes: number } | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [update, setUpdate] = useState<UpdateCheckResult | null>(null)

  const exportDiagnostics = async (): Promise<void> => {
    setExporting(true)
    setExportError(null)
    try {
      const res = await api.diagnostics.export()
      if (res) {
        setExportInfo(res)
        notify('success', 'Diagnostics exported', res.path)
      }
    } catch (err) {
      const msg = errorText(err)
      setExportError(msg)
      notify('error', 'Could not export diagnostics', msg)
    } finally {
      setExporting(false)
    }
  }

  const checkUpdates = async (): Promise<void> => {
    setChecking(true)
    try {
      setUpdate(await api.updates.check())
    } catch (err) {
      notify('error', 'Could not check for updates', errorText(err))
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="settings-stack">
      <SectionCard title="Privacy" subtitle="Local-first by default. No account is needed for core use.">
        <ul className="plain-list feature-list">
          <li>VYRON stores VM metadata, operation history, preferences, and logs on this PC only.</li>
          <li>VYRON does not upload diagnostics or usage data. Diagnostics are exported only when you ask for them.</li>
          <li>VYRON does not store passwords or secrets in preferences.</li>
          <li>VYRON does not download operating system images or licenses.</li>
          <li>Logs and diagnostics redact secrets and, by default, reduce local paths.</li>
        </ul>
        <Toggle
          checked={prefs.diagnosticIncludePaths}
          onChange={(v) => updatePrefs({ diagnosticIncludePaths: v })}
          label="Include full local paths in diagnostic exports"
          description="Off by default. When off, exports replace your user folder and common personal folders with placeholders."
        />
      </SectionCard>

      <SectionCard title="Diagnostics export" subtitle="Create a local text file with readiness data, backend status, VM metadata, recent operations, and the log tail.">
        {exportError ? <ErrorBanner message={exportError} onRetry={() => void exportDiagnostics()} /> : null}
        {exportInfo ? (
          <Notice tone="ok">
            Exported {formatBytes(exportInfo.bytes)} to <code className="code-inline">{exportInfo.path}</code>
          </Notice>
        ) : null}
        <Button variant="primary" icon="export" onClick={() => void exportDiagnostics()} busy={exporting}>
          Export diagnostics…
        </Button>
      </SectionCard>

      <SectionCard title="Updates" subtitle="Release version, changelog, and update checks.">
        <div className="info-grid">
          <div>
            <span className="detail-k">Installed version</span>
            <span className="info-strong">VYRON 1.0.0</span>
          </div>
          <div>
            <span className="detail-k">Last update check</span>
            <span className="info-strong">{prefs.lastUpdateCheck ? formatDate(prefs.lastUpdateCheck) : 'Never'}</span>
          </div>
        </div>
        <Notice tone="warn">
          Updates are installed only from signed packages with a verified signature. VYRON never installs unsigned or unverified packages.
        </Notice>
        {update ? (
          <Notice tone={update.configured ? 'ok' : 'info'}>
            <strong>{update.status === 'not-configured' ? 'Update server not configured.' : update.status === 'up-to-date' ? 'VYRON is up to date.' : 'Update available.'}</strong>{' '}
            {update.message} (Checked {formatDate(update.checkedAt)})
          </Notice>
        ) : null}
        <Button icon="refresh" onClick={() => void checkUpdates()} busy={checking}>
          Check for updates
        </Button>
      </SectionCard>
    </div>
  )
}

/* ---------------- About ---------------- */

const NOTICES = [
  { name: 'Electron', license: 'MIT License', use: 'Desktop application runtime' },
  { name: 'React and React DOM', license: 'MIT License', use: 'User interface library' },
  { name: 'Vite and @vitejs/plugin-react', license: 'MIT License', use: 'Build tooling' },
  { name: 'electron-vite', license: 'MIT License', use: 'Electron build integration' },
  { name: 'electron-builder', license: 'MIT License', use: 'Installer packaging' },
  { name: 'TypeScript', license: 'Apache License 2.0', use: 'Type checking and compiler' },
  { name: 'Hyper-V and VM Connect', license: 'Part of Microsoft Windows', use: 'Virtualization backend and console. Not bundled with VYRON.' }
]

function AboutTab(): JSX.Element {
  const { readiness, navigate, refreshReadiness } = useApp()
  const [info, setInfo] = useState<{ version: string; platform: string; isPackaged: boolean; dataFolder: string; changelog: { version: string; date: string; notes: string[] }[] } | null>(null)
  const [showNotices, setShowNotices] = useState(false)
  const [showUninstall, setShowUninstall] = useState(false)

  useEffect(() => {
    api.system
      .info()
      .then((i) => setInfo({ version: i.version, platform: i.platform, isPackaged: i.isPackaged, dataFolder: i.dataFolder, changelog: i.changelog }))
      .catch(() => undefined)
  }, [])

  return (
    <div className="settings-stack">
      <SectionCard>
        <div className="about-hero">
          <img src={logo} alt="VYRON logo" className="about-logo" draggable={false} />
          <div>
            <div className="about-name">VYRON</div>
            <div className="about-tagline">Virtualization. Without limits.</div>
            <div className="about-meta">Version {info?.version ?? '1.0.0'} · Developer Tools / Desktop Virtualization</div>
            <div className="about-meta">Author: Brail Studio · Founder: Amin</div>
          </div>
        </div>
        <div className="info-grid">
          <div>
            <span className="detail-k">Data folder</span>
            <code className="code-inline">{info?.dataFolder ?? readiness?.dataFolder ?? '—'}</code>
          </div>
          <div>
            <span className="detail-k">Platform</span>
            <span className="info-strong">{info?.platform ?? '—'}</span>
          </div>
          <div>
            <span className="detail-k">Build type</span>
            <span className="info-strong">{info ? (info.isPackaged ? 'Installed release' : 'Development build') : '—'}</span>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Changelog">
        {(info?.changelog ?? []).map((release) => (
          <div key={release.version} className="changelog-block">
            <div className="changelog-head">
              <strong>v{release.version}</strong> <span className="muted">{release.date}</span>
            </div>
            <ul className="plain-list">
              {release.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </div>
        ))}
      </SectionCard>

      <SectionCard title="Notices and licensing" subtitle="VYRON license and third-party components.">
        <p className="panel-text">
          VYRON is a product of Brail Studio. VYRON is a management layer on top of Microsoft Hyper-V. VYRON does not include a
          hypervisor, Windows licenses, or guest operating system licenses. Windows and Hyper-V are products of Microsoft Corporation.
        </p>
        <Button icon="shield" onClick={() => setShowNotices(true)}>
          View third-party notices
        </Button>
      </SectionCard>

      <SectionCard title="Uninstall" subtitle="Remove application files, settings, or VM data with explicit choices.">
        <Notice tone="info" icon="shield">
          The uninstaller keeps your VM files by default. It clearly separates removing the app from deleting virtual machines.
        </Notice>
        <div className="form-actions">
          <Button variant="danger" icon="trash" onClick={() => setShowUninstall(true)}>
            Uninstall VYRON…
          </Button>
          <Button
            icon="help"
            onClick={() => {
              void refreshReadiness()
              navigate('help')
            }}
          >
            Help &amp; Diagnostics
          </Button>
        </div>
      </SectionCard>

      {showNotices ? (
        <Modal title="Third-party notices" onClose={() => setShowNotices(false)} size="md">
          <p className="panel-text">VYRON uses these components. Each component keeps its own license. The full license texts ship with the package sources in node_modules after installation.</p>
          <table className="matrix-table">
            <thead>
              <tr>
                <th>Component</th>
                <th>License</th>
                <th>Use</th>
              </tr>
            </thead>
            <tbody>
              {NOTICES.map((n) => (
                <tr key={n.name}>
                  <td>{n.name}</td>
                  <td>{n.license}</td>
                  <td className="muted">{n.use}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Modal>
      ) : null}

      {showUninstall ? <UninstallWizard onClose={() => setShowUninstall(false)} /> : null}
    </div>
  )
}

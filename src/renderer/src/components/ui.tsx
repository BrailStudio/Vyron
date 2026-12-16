import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import type { VMState } from '@shared/types'
import { api } from '../api'
import { useApp } from '../state/AppState'

/* ---------------- Button ---------------- */

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md'
  icon?: string
  busy?: boolean
}

export function Button({ variant = 'secondary', size = 'md', icon, busy, children, className = '', disabled, ...rest }: ButtonProps): JSX.Element {
  return (
    <button
      type="button"
      className={`btn btn-${variant} btn-${size} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <Spinner size={14} /> : icon ? <Icon name={icon} size={size === 'sm' ? 14 : 16} /> : null}
      {children ? <span>{children}</span> : null}
    </button>
  )
}

export function IconButton({
  icon,
  label,
  onClick,
  disabled,
  variant = 'ghost',
  busy
}: {
  icon: string
  label: string
  onClick?: () => void
  disabled?: boolean
  variant?: 'ghost' | 'danger' | 'secondary'
  busy?: boolean
}): JSX.Element {
  return (
    <button type="button" className={`icon-btn icon-btn-${variant}`} aria-label={label} title={label} onClick={onClick} disabled={disabled || busy}>
      {busy ? <Spinner size={15} /> : <Icon name={icon} size={16} />}
    </button>
  )
}

/* ---------------- Spinner / Badge ---------------- */

export function Spinner({ size = 16 }: { size?: number }): JSX.Element {
  return <span className="spinner" style={{ width: size, height: size }} role="status" aria-label="Loading" />
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'ok' | 'warn' | 'err' | 'accent' | 'info' }): JSX.Element {
  return <span className={`badge badge-${tone}`}>{children}</span>
}

export function StatusPill({ state }: { state: VMState }): JSX.Element {
  const map: Record<VMState, { label: string; tone: 'ok' | 'warn' | 'err' | 'accent' | 'neutral' | 'info'; spin?: boolean }> = {
    running: { label: 'Running', tone: 'ok' },
    paused: { label: 'Paused', tone: 'warn' },
    stopped: { label: 'Powered off', tone: 'neutral' },
    saved: { label: 'Saved', tone: 'info' },
    starting: { label: 'Starting…', tone: 'accent', spin: true },
    stopping: { label: 'Stopping…', tone: 'accent', spin: true },
    creating: { label: 'Creating…', tone: 'accent', spin: true },
    error: { label: 'Error', tone: 'err' },
    unknown: { label: 'Not found in backend', tone: 'warn' }
  }
  const info = map[state] ?? map.unknown
  return (
    <span className={`status-pill status-${info.tone}`}>
      {info.spin ? <span className="status-dot pulsing" /> : <span className="status-dot" />}
      {info.label}
    </span>
  )
}

/* ---------------- Form controls ---------------- */

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor
}: {
  label: string
  hint?: string | null
  error?: string | null
  children: ReactNode
  htmlFor?: string
}): JSX.Element {
  return (
    <div className={`field ${error ? 'field-error' : ''}`}>
      <label className="field-label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? <div className="field-msg field-msg-err">{error}</div> : hint ? <div className="field-msg">{hint}</div> : null}
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  description?: string
  disabled?: boolean
}): JSX.Element {
  return (
    <label className={`toggle-row ${disabled ? 'is-disabled' : ''}`}>
      <span className="toggle-text">
        <span className="toggle-label">{label}</span>
        {description ? <span className="toggle-desc">{description}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`switch ${checked ? 'switch-on' : ''}`}
        onClick={() => !disabled && onChange(!checked)}
        disabled={disabled}
      >
        <span className="switch-thumb" />
      </button>
    </label>
  )
}

/* ---------------- Layout helpers ---------------- */

export function SectionCard({
  title,
  subtitle,
  actions,
  children,
  className = ''
}: {
  title?: string
  subtitle?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
}): JSX.Element {
  return (
    <section className={`card ${className}`}>
      {title || actions ? (
        <header className="card-head">
          <div>
            {title ? <h3 className="card-title">{title}</h3> : null}
            {subtitle ? <p className="card-subtitle">{subtitle}</p> : null}
          </div>
          {actions ? <div className="card-actions">{actions}</div> : null}
        </header>
      ) : null}
      <div className="card-body">{children}</div>
    </section>
  )
}

export function EmptyState({ icon, title, text, action }: { icon: string; title: string; text: string; action?: ReactNode }): JSX.Element {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name={icon} size={26} />
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  )
}

export function Notice({ tone = 'info', icon, children }: { tone?: 'info' | 'warn' | 'err' | 'ok'; icon?: string; children: ReactNode }): JSX.Element {
  const defaultIcon = tone === 'warn' || tone === 'err' ? 'warning' : tone === 'ok' ? 'check' : 'info'
  return (
    <div className={`notice notice-${tone}`} role={tone === 'err' ? 'alert' : undefined}>
      <Icon name={icon ?? defaultIcon} size={17} />
      <div className="notice-body">{children}</div>
    </div>
  )
}

export function ProgressBar({ percent, label }: { percent: number; label?: string }): JSX.Element {
  const value = Math.max(0, Math.min(100, percent))
  return (
    <div className="progress" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? 'Progress'}>
      <div className="progress-fill" style={{ width: `${value}%` }} />
    </div>
  )
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void }): JSX.Element {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} className={`tab ${value === t.id ? 'tab-active' : ''}`} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

export function CopyButton({ text, label = 'Copy', icon = 'copy' }: { text: string; label?: string; icon?: string }): JSX.Element {
  const [done, setDone] = useState(false)
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={done ? 'check' : icon}
      onClick={() => {
        api.diagnostics
          .copyText(text)
          .then(() => {
            setDone(true)
            window.setTimeout(() => setDone(false), 1600)
          })
          .catch(() => undefined)
      }}
    >
      {done ? 'Copied' : label}
    </Button>
  )
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }): JSX.Element {
  return (
    <div className="notice notice-err" role="alert">
      <Icon name="warning" size={17} />
      <div className="notice-body">
        <div>{message}</div>
        <div className="error-actions">
          <CopyButton text={message} label="Copy error" />
          {onRetry ? (
            <Button size="sm" variant="ghost" icon="refresh" onClick={onRetry}>
              Try again
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/* ---------------- Modal ---------------- */

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  size = 'md'
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
}): JSX.Element {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    const previous = document.activeElement as HTMLElement | null
    dialogRef.current?.focus()
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [])

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeRef.current()
      }}
    >
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={dialogRef}>
        <header className="modal-head">
          <div>
            <h2 className="modal-title">{title}</h2>
            {subtitle ? <p className="modal-sub">{subtitle}</p> : null}
          </div>
          <IconButton icon="x" label="Close dialog" onClick={() => closeRef.current()} />
        </header>
        <div className="modal-body">{children}</div>
        {footer ? <footer className="modal-footer">{footer}</footer> : null}
      </div>
    </div>,
    document.body
  )
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger,
  busy,
  requireText,
  onConfirm,
  onCancel
}: {
  title: string
  children: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  requireText?: string
  onConfirm: () => void
  onCancel: () => void
}): JSX.Element {
  const [typed, setTyped] = useState('')
  const blocked = Boolean(requireText) && typed.trim() !== requireText
  return (
    <Modal
      title={title}
      onClose={onCancel}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={blocked} busy={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="confirm-body">{children}</div>
      {requireText ? (
        <Field label={`Type "${requireText}" to confirm`} htmlFor="confirm-text">
          <input id="confirm-text" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
      ) : null}
    </Modal>
  )
}

/* ---------------- Toasts ---------------- */

export function Toasts(): JSX.Element {
  const { toasts, dismissToast } = useApp()
  return createPortal(
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          <Icon name={t.kind === 'success' ? 'check' : t.kind === 'error' ? 'warning' : 'info'} size={17} />
          <div className="toast-body">
            <div className="toast-msg">{t.message}</div>
            {t.detail ? <div className="toast-detail">{t.detail}</div> : null}
          </div>
          <button type="button" className="toast-close" aria-label="Dismiss notification" onClick={() => dismissToast(t.id)}>
            <Icon name="x" size={14} />
          </button>
        </div>
      ))}
    </div>,
    document.body
  )
}

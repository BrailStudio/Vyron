import { useEffect, useState } from 'react'
import type { UninstallScope } from '@shared/types'
import { Button, ErrorBanner, Field, Modal, Notice, ProgressBar } from './ui'
import { Icon } from './Icon'
import { api, errorText } from '../api'

interface UninstallPlan {
  appFiles: string[]
  settingsFolder: string
  vmFiles: { id: string; name: string; path: string }[]
}

type Step = 'scope' | 'confirm' | 'running' | 'result'

export function UninstallWizard({ onClose }: { onClose: () => void }): JSX.Element {
  const [step, setStep] = useState<Step>('scope')
  const [plan, setPlan] = useState<UninstallPlan | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [removeAppFiles, setRemoveAppFiles] = useState(false)
  const [removeSettings, setRemoveSettings] = useState(false)
  const [removeVmRegistrations, setRemoveVmRegistrations] = useState(false)
  const [deleteVmFiles, setDeleteVmFiles] = useState<string[]>([])
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<{ removed: string[]; retained: string[] } | null>(null)

  useEffect(() => {
    api.uninstall
      .plan()
      .then((p) => setPlan(p))
      .catch((err) => setLoadError(errorText(err)))
  }, [])

  const needsTypedConfirm = deleteVmFiles.length > 0
  const nothingSelected = !removeAppFiles && !removeSettings && !removeVmRegistrations && deleteVmFiles.length === 0
  const confirmBlocked = needsTypedConfirm && typed.trim() !== 'DELETE'

  const toggleVmFile = (id: string, checked: boolean): void => {
    setDeleteVmFiles((prev) => (checked ? Array.from(new Set([...prev, id])) : prev.filter((x) => x !== id)))
  }

  const run = async (): Promise<void> => {
    const scope: UninstallScope = {
      removeAppFiles,
      removeSettings,
      removeVmRegistrations,
      deleteVmFiles
    }
    setStep('running')
    setError(null)
    try {
      const res = await api.uninstall.run(scope)
      setResult(res)
      setStep('result')
    } catch (err) {
      setError(errorText(err))
      setStep('confirm')
    }
  }

  const footer =
    step === 'scope' ? (
      <>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" onClick={() => setStep('confirm')} disabled={nothingSelected || !plan}>
          Review removal
        </Button>
      </>
    ) : step === 'confirm' ? (
      <>
        <Button variant="ghost" onClick={() => setStep('scope')}>
          Back
        </Button>
        <Button variant="danger" icon="trash" onClick={() => void run()} disabled={confirmBlocked}>
          Confirm uninstall
        </Button>
      </>
    ) : step === 'result' ? (
      <Button variant="primary" onClick={onClose}>
        Close
      </Button>
    ) : undefined

  return (
    <Modal title="Uninstall VYRON" subtitle="Choose what to remove. VM data is kept by default." onClose={step === 'running' ? () => undefined : onClose} size="lg" footer={footer}>
      {error ? <ErrorBanner message={error} /> : null}
      {loadError ? <ErrorBanner message={loadError} /> : null}

      {step === 'scope' ? (
        <div className="form-stack">
          <Notice tone="info" icon="shield">
            VYRON separates <strong>application removal</strong> from <strong>VM deletion</strong>. By default, your virtual machines, virtual
            disks, and VM registrations stay on this PC.
          </Notice>

          <div className="uninstall-group">
            <h3 className="sub-title">Application and settings</h3>
            <label className="check-row-input">
              <input type="checkbox" checked={removeAppFiles} onChange={(e) => setRemoveAppFiles(e.target.checked)} />
              <span>
                <strong>Remove VYRON application files</strong>
                <small>Runs the Windows uninstaller and closes VYRON. Shortcuts are removed.</small>
              </span>
            </label>
            <label className="check-row-input">
              <input type="checkbox" checked={removeSettings} onChange={(e) => setRemoveSettings(e.target.checked)} />
              <span>
                <strong>Remove application settings, UI profiles, and logs</strong>
                <small>
                  Deletes <code className="code-inline">{plan?.settingsFolder ?? 'the VYRON data folder'}</code>. VM metadata in the library is
                  lost, but VM files on disk are not touched.
                </small>
              </span>
            </label>
          </div>

          <div className="uninstall-group">
            <h3 className="sub-title">Virtual machines</h3>
            <label className="check-row-input">
              <input type="checkbox" checked={removeVmRegistrations} onChange={(e) => setRemoveVmRegistrations(e.target.checked)} />
              <span>
                <strong>Remove VM registrations from Hyper-V</strong>
                <small>Deletes the VM entries from Hyper-V and from the VYRON library. The VM files and disks stay on disk.</small>
              </span>
            </label>

            <div className="vm-file-list">
              <div className="vm-file-title">Delete selected VM files permanently (explicit confirmation)</div>
              {!plan ? (
                <p className="muted">Reading VM list…</p>
              ) : plan.vmFiles.length === 0 ? (
                <p className="muted">No virtual machines are registered in the VYRON library.</p>
              ) : (
                plan.vmFiles.map((vm) => (
                  <label key={vm.id} className="check-row-input check-row-danger">
                    <input type="checkbox" checked={deleteVmFiles.includes(vm.id)} onChange={(e) => toggleVmFile(vm.id, e.target.checked)} />
                    <span>
                      <strong>{vm.name}</strong>
                      <small>
                        <code className="code-inline">{vm.path}</code> — the VM, its checkpoints, and its virtual disk are deleted. This cannot be
                        undone.
                      </small>
                    </span>
                  </label>
                ))
              )}
            </div>
          </div>

          {removeVmRegistrations && deleteVmFiles.length > 0 ? (
            <Notice tone="info">Selected VM files are deleted once. "Remove registrations" also covers the VMs that you selected for deletion.</Notice>
          ) : null}
        </div>
      ) : null}

      {step === 'confirm' ? (
        <div className="form-stack">
          <h3 className="panel-title">Review what changes</h3>
          <div className="review-grid">
            <div className="review-item">
              <span className="review-label">Application files</span>
              <span className="review-value">{removeAppFiles ? 'Removed' : 'Kept'}</span>
            </div>
            <div className="review-item">
              <span className="review-label">Settings, profiles, logs</span>
              <span className="review-value">{removeSettings ? 'Removed' : 'Kept'}</span>
            </div>
            <div className="review-item">
              <span className="review-label">VM registrations in Hyper-V</span>
              <span className="review-value">{removeVmRegistrations ? 'Removed (files kept)' : 'Kept'}</span>
            </div>
            <div className="review-item">
              <span className="review-label">VM files deleted permanently</span>
              <span className="review-value">{deleteVmFiles.length === 0 ? 'None' : `${deleteVmFiles.length} virtual machine${deleteVmFiles.length === 1 ? '' : 's'}`}</span>
            </div>
          </div>

          {deleteVmFiles.length > 0 ? (
            <>
              <Notice tone="err">
                <strong>Permanent deletion.</strong> The following virtual machines and all of their files are deleted. This cannot be undone.
                <ul className="plain-list">
                  {plan?.vmFiles
                    .filter((v) => deleteVmFiles.includes(v.id))
                    .map((v) => (
                      <li key={v.id}>
                        {v.name} — <code className="code-inline">{v.path}</code>
                      </li>
                    ))}
                </ul>
              </Notice>
              <Field label='Type "DELETE" to confirm permanent VM file deletion'>
                <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
              </Field>
            </>
          ) : (
            <Notice tone="ok">No virtual machine files will be deleted.</Notice>
          )}

          {removeAppFiles ? (
            <Notice tone="warn">
              VYRON closes after the uninstaller starts. If VYRON was started in development mode, the application files are not removed.
            </Notice>
          ) : null}
        </div>
      ) : null}

      {step === 'running' ? (
        <div className="progress-box" role="status" aria-live="polite">
          <ProgressBar percent={60} label="Uninstalling" />
          <div className="progress-text">Applying your choices. Hyper-V operations may show a UAC prompt.</div>
          <div className="progress-hint">Do not close VYRON until the summary appears.</div>
        </div>
      ) : null}

      {step === 'result' && result ? (
        <div className="form-stack">
          <div className="result-panel">
            <div className="result-icon">
              <Icon name="check" size={26} />
            </div>
            <h2 className="result-title">Uninstall complete</h2>
            <p className="result-text">Here is the final summary of what VYRON removed and what it kept.</p>
          </div>
          <div className="two-col">
            <div className="sub-card">
              <h3 className="sub-title">Removed</h3>
              {result.removed.length === 0 ? <p className="muted">Nothing was removed.</p> : <ul className="plain-list">{result.removed.map((r, i) => <li key={i}>{r}</li>)}</ul>}
            </div>
            <div className="sub-card">
              <h3 className="sub-title">Retained</h3>
              {result.retained.length === 0 ? <p className="muted">Nothing was retained.</p> : <ul className="plain-list">{result.retained.map((r, i) => <li key={i}>{r}</li>)}</ul>}
            </div>
          </div>
          {removeAppFiles ? <Notice tone="info">If the Windows uninstaller started, VYRON closes by itself in a moment.</Notice> : null}
        </div>
      ) : null}
    </Modal>
  )
}

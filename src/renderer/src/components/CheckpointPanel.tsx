import { useCallback, useEffect, useState } from 'react'
import type { CheckpointInfo, VirtualMachine } from '@shared/types'
import { Badge, Button, ConfirmDialog, ErrorBanner, Field, Notice } from './ui'
import { Icon } from './Icon'
import { api, errorText, formatDate } from '../api'
import { useApp } from '../state/AppState'

export function CheckpointPanel({ vm }: { vm: VirtualMachine }): JSX.Element {
  const { notify, readiness } = useApp()
  const [list, setList] = useState<CheckpointInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [creating, setCreating] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [toRestore, setToRestore] = useState<CheckpointInfo | null>(null)
  const [toDelete, setToDelete] = useState<CheckpointInfo | null>(null)
  const ready = Boolean(readiness?.backend.ready)
  const snapshotsSupported = Boolean(readiness?.backend.features.snapshots)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setList(await api.vms.checkpoints(vm.id))
    } catch (err) {
      setError(errorText(err))
    } finally {
      setLoading(false)
    }
  }, [vm.id])

  useEffect(() => {
    if (ready) void load()
    else setLoading(false)
  }, [ready, load])

  const create = async (): Promise<void> => {
    const name = newName.trim()
    if (!name) return
    setCreating(true)
    setError(null)
    try {
      setList(await api.vms.createCheckpoint(vm.id, name))
      setNewName('')
      notify('success', 'Checkpoint created', `"${name}" was saved for "${vm.name}".`)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setCreating(false)
    }
  }

  const restore = async (): Promise<void> => {
    if (!toRestore) return
    const target = toRestore
    setToRestore(null)
    setBusyId(target.id)
    setError(null)
    try {
      await api.vms.restoreCheckpoint(vm.id, target.id)
      notify('success', 'Checkpoint restored', `"${vm.name}" is back at "${target.name}". The VM is powered off.`)
      await load()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (): Promise<void> => {
    if (!toDelete) return
    const target = toDelete
    setToDelete(null)
    setBusyId(target.id)
    setError(null)
    try {
      setList(await api.vms.deleteCheckpoint(vm.id, target.id))
      notify('success', 'Checkpoint deleted', `"${target.name}" was removed.`)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusyId(null)
    }
  }

  if (!ready) {
    return <Notice tone="warn">Checkpoints are available when the virtualization backend is ready. Open Help &amp; Diagnostics for the requirements.</Notice>
  }
  if (!snapshotsSupported) {
    return <Notice tone="warn">The selected backend does not support checkpoints for this VM.</Notice>
  }

  return (
    <div className="checkpoint-panel">
      <Notice tone="info" icon="info">
        Checkpoints help you roll back a VM. They are <strong>not a substitute for backups</strong>. A checkpoint shares the virtual disk
        with the live VM, so a disk failure or a deleted VM removes both.
      </Notice>

      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}

      <div className="inline-form">
        <Field label="New checkpoint label" hint="Example: before update, clean install, test baseline">
          <input
            className="input"
            value={newName}
            maxLength={60}
            placeholder="Enter a label"
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newName.trim() && !creating) void create()
            }}
          />
        </Field>
        <Button variant="primary" icon="snapshots" onClick={() => void create()} busy={creating} disabled={!newName.trim()}>
          Create checkpoint
        </Button>
      </div>

      {loading ? (
        <div className="mini-empty">
          <Icon name="refresh" size={20} />
          <p>Reading checkpoints from the backend…</p>
        </div>
      ) : list.length === 0 ? (
        <div className="mini-empty">
          <Icon name="snapshots" size={22} />
          <p>No checkpoints yet for this virtual machine.</p>
        </div>
      ) : (
        <ul className="checkpoint-list">
          {list.map((c) => (
            <li key={c.id} className="checkpoint-row">
              <span className="checkpoint-icon">
                <Icon name="snapshots" size={17} />
              </span>
              <div className="checkpoint-text">
                <div className="checkpoint-name">
                  {c.name} {c.isBaseline ? <Badge tone="accent">Baseline</Badge> : null}
                </div>
                <div className="checkpoint-meta">Created {formatDate(c.createdAt)}</div>
              </div>
              <div className="checkpoint-actions">
                <Button size="sm" icon="restart" onClick={() => setToRestore(c)} busy={busyId === c.id} disabled={busyId !== null}>
                  Restore
                </Button>
                <Button size="sm" variant="ghost" icon="trash" onClick={() => setToDelete(c)} disabled={busyId !== null}>
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {toRestore ? (
        <ConfirmDialog
          title={`Restore "${vm.name}" to "${toRestore.name}"?`}
          danger
          confirmLabel="Restore checkpoint"
          onCancel={() => setToRestore(null)}
          onConfirm={() => void restore()}
        >
          <p>The current state of the virtual machine is discarded and replaced by this checkpoint.</p>
          <p>If the VM is running, VYRON powers it off first. Anything saved in the guest after this checkpoint is lost. QEMU checkpoints need a qcow2 disk.</p>
        </ConfirmDialog>
      ) : null}

      {toDelete ? (
        <ConfirmDialog
          title={`Delete checkpoint "${toDelete.name}"?`}
          danger
          confirmLabel="Delete checkpoint"
          onCancel={() => setToDelete(null)}
          onConfirm={() => void remove()}
        >
          <p>The checkpoint is removed and its saved state is discarded by the backend. This cannot be undone. Power off the VM first when you use QEMU.</p>
        </ConfirmDialog>
      ) : null}
    </div>
  )
}

import { useState } from 'react'
import { useApp } from '../state/AppState'
import { Button, EmptyState, Notice, SectionCard, StatusPill } from '../components/ui'
import { CheckpointPanel } from '../components/CheckpointPanel'

export function SnapshotsPage(): JSX.Element {
  const { vms, readiness, navigate, openVm } = useApp()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const caps = readiness?.backend ?? null
  const selected = vms.find((v) => v.id === selectedId) ?? vms[0] ?? null

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Snapshots</h1>
          <p className="page-sub">Browse, create, restore, and delete checkpoints for a virtual machine.</p>
        </div>
        <div className="page-head-actions">
          <Button icon="plus" onClick={() => navigate('create')}>
            Create VM
          </Button>
        </div>
      </header>

      {caps && !caps.ready ? (
        <Notice tone="warn">
          <strong>Limited mode.</strong> {caps.reasons[0] ?? 'The backend is not ready.'} Checkpoints need a ready backend.
        </Notice>
      ) : null}
      {caps?.ready && !caps.features.snapshots ? <Notice tone="warn">The {caps.name} backend on this PC does not report checkpoint support.</Notice> : null}

      {vms.length === 0 ? (
        <EmptyState
          icon="snapshots"
          title="No virtual machines to snapshot"
          text="Create a virtual machine first. Then you can take checkpoints before updates, installs, or risky tests."
          action={
            <Button variant="primary" icon="plus" onClick={() => navigate('create')}>
              Create VM
            </Button>
          }
        />
      ) : (
        <div className="split-layout">
          <aside className="vm-picker" aria-label="Choose a virtual machine">
            <div className="vm-picker-title">Virtual machines</div>
            <ul className="vm-picker-list">
              {vms.map((vm) => (
                <li key={vm.id}>
                  <button
                    type="button"
                    className={`vm-picker-item ${selected?.id === vm.id ? 'vm-picker-active' : ''}`}
                    onClick={() => setSelectedId(vm.id)}
                    aria-current={selected?.id === vm.id ? 'true' : undefined}
                  >
                    <span className="vm-picker-name">{vm.name}</span>
                    <StatusPill state={vm.lastKnownState} />
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <div className="split-main">
            {selected ? (
              <SectionCard
                title={selected.name}
                subtitle={`${selected.guestOsLabel} ${selected.guestOsVersion} · ${selected.backend === 'qemu' ? 'QEMU' : 'Hyper-V'}`}
                actions={
                  <Button size="sm" variant="ghost" icon="edit" onClick={() => openVm(selected.id)}>
                    VM details
                  </Button>
                }
              >
                <CheckpointPanel key={selected.id} vm={selected} />
              </SectionCard>
            ) : null}
          </div>
        </div>
      )}
    </div>
  )
}

import { useState, type ReactNode } from 'react'
import type { VirtualMachine } from '@shared/types'
import { ConfirmDialog } from '../components/ui'
import { api, errorText } from '../api'
import { useApp } from '../state/AppState'

export type VmActionType = 'start' | 'shutdown' | 'turnOff' | 'restart' | 'pause' | 'resume'

const LABEL: Record<VmActionType, string> = {
  start: 'Start',
  shutdown: 'Shut down',
  turnOff: 'Power off',
  restart: 'Restart',
  pause: 'Pause',
  resume: 'Resume'
}

const STATE_TEXT: Record<string, string> = {
  running: 'running',
  stopped: 'powered off',
  paused: 'paused',
  saved: 'saved',
  starting: 'starting',
  stopping: 'stopping',
  unknown: 'in an unknown state'
}

export interface VmActionController {
  request: (vm: VirtualMachine, action: VmActionType) => void
  isBusy: (vmId: string) => boolean
  dialog: ReactNode
}

/** Shared VM lifecycle actions with the confirmation rules from preferences. */
export function useVmAction(): VmActionController {
  const { prefs, notify, setBusy, busy } = useApp()
  const [pending, setPending] = useState<{ vm: VirtualMachine; action: VmActionType } | null>(null)

  const execute = async (vm: VirtualMachine, action: VmActionType): Promise<void> => {
    setPending(null)
    const key = `vm:${vm.id}`
    setBusy(key, true)
    try {
      const updated = await api.vms.action(vm.id, action)
      notify('success', `${LABEL[action]} completed`, `"${vm.name}" is ${STATE_TEXT[updated.lastKnownState] ?? updated.lastKnownState}.`)
    } catch (err) {
      notify('error', `Could not ${LABEL[action].toLowerCase()} "${vm.name}"`, errorText(err))
    } finally {
      setBusy(key, false)
    }
  }

  const request = (vm: VirtualMachine, action: VmActionType): void => {
    if (action === 'turnOff' && prefs.confirmPowerOff) {
      setPending({ vm, action })
      return
    }
    if (action === 'restart' && prefs.confirmRestart) {
      setPending({ vm, action })
      return
    }
    void execute(vm, action)
  }

  let dialog: ReactNode = null
  if (pending) {
    const isTurnOff = pending.action === 'turnOff'
    dialog = (
      <ConfirmDialog
        title={isTurnOff ? `Power off "${pending.vm.name}"?` : `Restart "${pending.vm.name}"?`}
        danger
        confirmLabel={isTurnOff ? 'Power off' : 'Restart'}
        onCancel={() => setPending(null)}
        onConfirm={() => void execute(pending.vm, pending.action)}
      >
        {isTurnOff ? (
          <p>
            A forced power off stops the virtual machine immediately. The guest operating system does not get a chance to save data.
            Unsaved work inside the guest may be lost.
          </p>
        ) : (
          <p>
            The virtual machine is forced off and started again. Unsaved work inside the guest may be lost. Use a graceful shut down
            and start when the guest must save its state.
          </p>
        )}
      </ConfirmDialog>
    )
  }

  return {
    request,
    isBusy: (vmId: string) => Boolean(busy[`vm:${vmId}`]),
    dialog
  }
}

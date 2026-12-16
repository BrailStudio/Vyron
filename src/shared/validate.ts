import type { CreateVmSpec, VmConfigUpdate, VirtualMachine } from './types'

export interface ValidationResult {
  errors: string[]
  warnings: string[]
}

const VM_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,62}$/

export function validateVmName(name: string, existing: VirtualMachine[], ignoreId?: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Enter a name for the virtual machine.'
  if (!VM_NAME_RE.test(trimmed)) {
    return 'Use 1 to 63 letters, numbers, spaces, dots, dashes, or underscores. Start with a letter or number.'
  }
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(trimmed)) {
    return 'This name is reserved by Windows. Choose another name.'
  }
  if (trimmed.endsWith('.') || trimmed.endsWith(' ')) return 'The name cannot end with a dot or a space.'
  const clash = existing.find((v) => v.id !== ignoreId && v.name.toLowerCase() === trimmed.toLowerCase())
  if (clash) return 'A virtual machine with this name already exists.'
  return null
}

export function isAbsoluteWindowsPath(p: string): boolean {
  return /^[A-Za-z]:[\\/].+/.test(p) || /^\\\\[^\\]+\\[^\\]+/.test(p)
}

export function validateFolderPath(p: string, label = 'Folder'): string | null {
  const trimmed = p.trim()
  if (!trimmed) return `${label} is required.`
  if (!isAbsoluteWindowsPath(trimmed)) return `${label} must be a full Windows path, for example C:\\VMs.`
  if (/[<>"|?*]/.test(trimmed)) return `${label} contains characters that Windows does not allow.`
  return null
}

export interface HostLimits {
  logicalProcessors: number
  totalMemoryMb: number
  freeMemoryMb: number
  freeDiskGb: number
}

export function validateCpuMemory(cpuCount: number, memoryMb: number, host: HostLimits | null): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []

  if (!Number.isInteger(cpuCount) || cpuCount < 1) errors.push('CPU cores must be a whole number of at least 1.')
  if (!Number.isInteger(memoryMb) || memoryMb < 512) errors.push('Memory must be a whole number of at least 512 MB.')

  if (host) {
    const maxCpu = Math.max(1, host.logicalProcessors)
    if (Number.isInteger(cpuCount) && cpuCount > maxCpu) {
      errors.push(`This PC has ${host.logicalProcessors} logical processors. CPU cores cannot be more than ${maxCpu}.`)
    }
    if (Number.isInteger(cpuCount) && cpuCount === maxCpu && maxCpu > 1) {
      warnings.push('All logical processors are assigned to the VM. The host may feel slow while the VM runs.')
    }
    if (memoryMb > host.totalMemoryMb) {
      errors.push(
        `Memory is more than the ${Math.round(host.totalMemoryMb / 1024)} GB installed in this PC. Choose a smaller value.`
      )
    } else {
      const left = host.totalMemoryMb - memoryMb
      if (left < 1536) {
        warnings.push(
          `Only ${left} MB of RAM would remain for Windows and other apps. The host may run out of memory. 2048 MB or more of free RAM is safer.`
        )
      } else if (memoryMb > host.freeMemoryMb && memoryMb <= host.totalMemoryMb) {
        warnings.push(
          `This PC has about ${Math.round(host.freeMemoryMb / 1024)} GB of RAM free now. The VM is set to ${memoryMb} MB. Close other apps if the VM will not start.`
        )
      }
    }
  }

  return { errors, warnings }
}

export function validateDiskSize(diskSizeGb: number, host: HostLimits | null): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []
  if (!Number.isFinite(diskSizeGb) || diskSizeGb < 1) errors.push('Disk size must be at least 1 GB.')
  if (diskSizeGb > 4096) errors.push('Disk size can be at most 4096 GB.')
  if (host) {
    if (diskSizeGb > host.freeDiskGb && Number.isFinite(diskSizeGb) && diskSizeGb >= 1) {
      errors.push(
        `Disk size (${diskSizeGb} GB) is larger than the ${Math.round(host.freeDiskGb)} GB free on this drive. Free space or choose a smaller disk.`
      )
    } else if (host.freeDiskGb - diskSizeGb < 10 && Number.isFinite(diskSizeGb) && diskSizeGb >= 1) {
      warnings.push(`Less than 10 GB will remain free after the disk is created (${Math.round(host.freeDiskGb - diskSizeGb)} GB).`)
    }
    if (host.freeDiskGb < 20) warnings.push('This drive has less than 20 GB free. VM files need space to grow.')
  }
  return { errors, warnings }
}

export function validateResources(
  cpuCount: number,
  memoryMb: number,
  diskSizeGb: number,
  host: HostLimits | null
): ValidationResult {
  const cpuMem = validateCpuMemory(cpuCount, memoryMb, host)
  const disk = validateDiskSize(diskSizeGb, host)
  return {
    errors: [...cpuMem.errors, ...disk.errors],
    warnings: [...cpuMem.warnings, ...disk.warnings]
  }
}

export function validateCreateSpec(
  spec: CreateVmSpec,
  existing: VirtualMachine[],
  host: HostLimits | null
): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []

  const nameError = validateVmName(spec.name, existing)
  if (nameError) errors.push(nameError)

  const vmPathError = validateFolderPath(spec.vmPath, 'VM folder')
  if (vmPathError) errors.push(vmPathError)
  const diskPathError = validateFolderPath(spec.diskPath, spec.useExistingDisk ? 'Existing virtual disk' : 'Disk file')
  if (diskPathError) errors.push(diskPathError)

  if (spec.useExistingDisk) {
    if (!diskPathError && !/\.(vhdx|vhd|qcow2|qcow|img|raw)$/i.test(spec.diskPath)) {
      errors.push('An existing virtual disk must be a .vhdx, .vhd, .qcow2, .qcow, .img, or .raw file.')
    }
  }

  if (spec.isoPath) {
    const isoError = validateFolderPath(spec.isoPath, 'ISO file')
    if (isoError) errors.push(isoError)
    else if (!/\.iso$/i.test(spec.isoPath)) errors.push('Installation media must be an .iso file.')
  }

  const cpuMem = validateCpuMemory(spec.cpuCount, spec.memoryMb, host)
  errors.push(...cpuMem.errors)
  warnings.push(...cpuMem.warnings)

  if (!spec.useExistingDisk) {
    const disk = validateDiskSize(spec.diskSizeGb, host)
    errors.push(...disk.errors)
    warnings.push(...disk.warnings)
  }

  if (spec.isoPath && /\.iso$/i.test(spec.isoPath)) {
    warnings.push('Check that you are allowed to use this installation image. OS licenses are your responsibility.')
  }
  if (spec.useExistingDisk) {
    warnings.push('VYRON attaches the existing disk as it is. The guest OS already on that disk starts when you power on the VM.')
  }
  if (spec.isDisposable && !spec.expiresAt) {
    warnings.push('This sandbox has no expiry date. You can delete it manually at any time.')
  }
  return { errors, warnings }
}

export function validateConfigUpdate(
  vm: VirtualMachine,
  patch: VmConfigUpdate,
  host: HostLimits | null
): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []
  const cpu = patch.cpuCount ?? vm.cpuCount
  const mem = patch.memoryMb ?? vm.memoryMb
  const disk = patch.diskSizeGb ?? vm.diskSizeGb
  if (patch.diskSizeGb !== undefined && patch.diskSizeGb < vm.diskSizeGb) {
    errors.push(`A virtual disk cannot be made smaller (current size: ${vm.diskSizeGb} GB).`)
  }
  const cpuMem = validateCpuMemory(cpu, mem, host)
  errors.push(...cpuMem.errors)
  warnings.push(...cpuMem.warnings)
  if (patch.diskSizeGb !== undefined && patch.diskSizeGb !== vm.diskSizeGb) {
    const diskRes = validateDiskSize(disk, host)
    errors.push(...diskRes.errors)
    warnings.push(...diskRes.warnings)
  }
  return { errors, warnings }
}

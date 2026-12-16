# VYRON v1.1.0

**Virtualization. Without limits.**

VYRON is a Windows desktop manager for virtual machines. It uses Microsoft Hyper-V on Windows Pro, Enterprise, and Education, and QEMU with WHPX (Windows Hypervisor Platform) on Windows 11 Home. Author: Brail Studio. Founder: Amin.

## Highlights

- New QEMU backend with WHPX for Windows 11 Home and other PCs without Hyper-V. VYRON picks Hyper-V when it is ready and QEMU otherwise.
- Real backends with a capability matrix. Unsupported features are disabled and explained.
- QEMU VMs: create from ISO or an existing disk, start, shut down, power off, restart, pause, resume, edit hardware while off, checkpoints (qcow2), clone, export and import.
- Windows 11 Home setup: enable "Windows Hypervisor Platform", install QEMU for Windows, then select "Check again" in VYRON.
- VM library with search, filter, sort, and card or list view.
- Guided Create VM wizard with validation, warnings, progress, and rollback of partial VMs. Disk format follows the backend (.vhdx for Hyper-V, .qcow2 for QEMU).
- VM console through Windows VM Connect on Hyper-V. QEMU opens its own window when a VM starts.
- Settings edit while powered off, checkpoints, clone, and Developer Sandbox with baseline reset.
- Local activity log with copyable error details and redacted diagnostics export.
- Full customization: dark, light, and OLED themes, accent colors, density, motion, fonts, layout, profiles, and shortcuts.
- In-app uninstall wizard that keeps VM data by default.
- The VYRON logo is the app, taskbar, installer, and uninstaller icon.
- README guide for code-signing certificates and the `CSC_LINK` and `CSC_KEY_PASSWORD` secrets.

## Requirements

- 64-bit Windows 11 (recommended) or Windows 10
- Any Windows edition, including Home
- CPU virtualization (Intel VT-x or AMD-V) enabled in firmware
- Hyper-V path (Pro, Enterprise, Education): Hyper-V and Hyper-V Management Tools enabled, administrator permission for VM operations
- QEMU path (Home): Windows Hypervisor Platform enabled, QEMU for Windows installed (or `VYRON_QEMU_PATH` set)

## Notes

- QEMU supports only Default Switch (NAT) and Not connected network modes. External and Internal switches need Hyper-V.
- QEMU checkpoints need a qcow2 disk. Restore and delete need the VM powered off.
- Shared folders, clipboard sharing, drag and drop, and seamless mode are not provided by either backend in this release.
- Checkpoints are not a backup.
- OS licenses and installation media are the user's responsibility.
- VYRON never installs unsigned updates.

## Verify the download

Each installer has a `.sha256` file next to it in the release assets. Compare the SHA-256 hash before you run the installer.

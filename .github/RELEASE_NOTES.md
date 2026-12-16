# VYRON v1.0.2

**Virtualization. Without limits.**

VYRON is a Windows desktop manager for virtual machines that uses Microsoft Hyper-V. Author: Brail Studio. Founder: Amin.

## Highlights

- Real Hyper-V backend with a capability matrix. Unsupported features are disabled and explained.
- VM library with search, filter, sort, and card or list view.
- Guided Create VM wizard with validation, warnings, progress, and rollback of partial VMs.
- Lifecycle controls: start, graceful shut down, forced power off, restart, pause, resume.
- VM console through Windows VM Connect.
- Settings edit while powered off, checkpoints, clone, and Developer Sandbox with baseline reset.
- Local activity log with copyable error details and redacted diagnostics export.
- Full customization: dark, light, and OLED themes, accent colors, density, motion, fonts, layout, profiles, and shortcuts.
- In-app uninstall wizard that keeps VM data by default.
- The VYRON logo is the app, taskbar, installer, and uninstaller icon.
- Refreshed interface: accent page headers, clearer sidebar and active item, nicer cards, buttons, toolbars, and dialogs.
- README guide for code-signing certificates and the `CSC_LINK` and `CSC_KEY_PASSWORD` secrets.

## Requirements

- 64-bit Windows 11 (recommended) or Windows 10
- Windows Pro, Enterprise, or Education (Windows Home does not include Hyper-V)
- CPU virtualization (Intel VT-x or AMD-V) enabled in firmware
- Hyper-V and Hyper-V Management Tools enabled
- Administrator permission for VM operations (Windows shows a UAC prompt)

## Notes

- Shared folders, clipboard sharing, drag and drop, and seamless mode are not provided by the Hyper-V backend in this release.
- Checkpoints are not a backup.
- OS licenses and installation media are the user's responsibility.
- VYRON never installs unsigned updates.

## Verify the download

Each installer has a `.sha256` file next to it in the release assets. Compare the SHA-256 hash before you run the installer.

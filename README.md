# VYRON

**Virtualization. Without limits.**

VYRON is a Windows desktop app for creating, running, and managing virtual
machines through Microsoft Hyper-V. It is a management layer on top of
Hyper-V, not a new hypervisor. Author: Brail Studio. Founder: Amin.

## What VYRON does

- Checks real system readiness: Windows version, edition, CPU virtualization,
  RAM, free disk, Hyper-V feature state, hypervisor state, and administrator
  permission.
- Shows the VM library with search, status filter, sort, card view, and list view.
- Creates VMs with a guided wizard: name and location, ISO, guest OS label,
  backend, CPU and memory, virtual disk, network, and review, with validation,
  host-capacity warnings, progress, error recovery, and rollback of partial VMs.
- Runs real VM lifecycle operations: start, graceful shut down, forced power off,
  restart, pause, and resume.
- Opens the VM console with Windows VM Connect (`vmconnect.exe`).
- Edits CPU, memory, disk size (expand only), network mode and switch, attached
  ISO, tags, and notes while the VM is powered off.
- Creates, restores, and deletes Hyper-V checkpoints.
- Clones VMs with a new identity and an independent disk, and exports or imports
  VM packages (copy into the default folder, or register in place).
- Uses an existing virtual disk (.vhdx or .vhd) as the installation source when
  you create a VM.
- Lets you pin VMs to Home and show, hide, or reorder dashboard widgets.
- Checks for updates against the public GitHub release feed
  (github.com/BrailStudio/Vyron). VYRON never downloads or installs updates by
  itself; it points you to the release page and installer checksums.
- Provides a Developer Sandbox with disposable VMs, a baseline checkpoint, and a
  reset workflow. VYRON never deletes non-disposable VMs or expired sandboxes
  without user confirmation.
- Keeps a local activity log with copyable error details and exports redacted
  diagnostics only when the user asks.
- Provides full customization: dark, light, and OLED themes; accent color with
  HEX and RGB input and presets; density; reduced motion; animation intensity;
  fonts; resizable navigation; navigation order and visibility; default library
  view; shortcut remapping with conflict detection; and named UI profiles.
- Includes an in-app uninstall wizard that separates application removal from VM
  deletion. The NSIS uninstaller keeps VM data and settings by default.

## Backend and honest limits

The only backend in v1.0 is **Hyper-V**. A capability registry marks what the
backend supports, and the interface disables or explains the rest.

| Feature | Hyper-V in VYRON |
| --- | --- |
| Create from ISO, lifecycle, pause and resume | Yes |
| Checkpoints, clone, hardware edit while off | Yes |
| Console | Yes, through VM Connect (needs Hyper-V Management Tools) |
| Shared folders, clipboard sharing, drag and drop, seamless mode | No, shown as unavailable |

VYRON never simulates a VM or a guest OS. If Hyper-V is not ready, the app runs
in limited mode: it shows readiness details and saved metadata, and it disables
operations that need the backend.

Windows Home does not include Hyper-V. Use Windows 11 Pro, Enterprise, or
Education (or Windows 10 Pro and above, subject to the Hyper-V support matrix).

## Requirements (development)

- Node.js 20 or later and npm
- Windows 11 or Windows 10, 64-bit, for testing the backend
- PowerShell 5.1 (included in Windows)

## Commands

```bash
npm install          # install dependencies
npm run dev          # start VYRON in development mode
npm run typecheck    # TypeScript checks for main, preload, renderer, shared
npm run build        # build main, preload, and renderer into out/
npm run dist         # build a branded NSIS installer into release/
npm run dist:dir     # build an unpacked app into release/win-unpacked
```

All commands run on Windows because the backend uses Hyper-V.

## Project structure

```
src/
  shared/            Types, defaults, validation, IPC API contract
  main/              Electron main process
    backend/hyperv.ts  Hyper-V backend through PowerShell with JSON files
    diagnostics.ts     System readiness checks
    store.ts           Atomic JSON metadata store
    logger.ts          Local log with redaction
    powershell.ts      Script runner with UAC elevation support
    ipc.ts             IPC handlers and operation logging
  preload/           Typed contextBridge API (window.vyron)
  renderer/          React interface
    src/pages/       Home, VMs, Create VM, Snapshots, Sandbox, Activity, Settings, Help
    src/components/  Sidebar, VM detail, checkpoints, uninstall wizard, UI kit
    src/state/       App state, preferences, appearance application
build/installer.nsh  NSIS hooks: preserves VM data on uninstall
electron-builder.yml Installer configuration
```

## Data locations

- Settings, VM metadata, activity history, logs: `%APPDATA%\VYRON`
  (`data/store.json`, `logs/vyron.log`)
- New VMs and virtual disks: `Documents\VYRON\Virtual Machines\<name>` by default
  (change it in Settings > VM Defaults & Storage)

VM metadata is written atomically (temp file, then rename). If the store file is
damaged, VYRON keeps a copy as `store.json.corrupt-<time>` and starts clean.

## Permissions

VYRON runs as a standard user. Each VM operation that needs Hyper-V elevation
shows a Windows UAC prompt. If you cancel the prompt, the operation stops and
VYRON reports it. VYRON never changes Windows features or firmware settings.

## VM console

The console button opens `vmconnect.exe localhost "<VM name>"` in its own
window. Click inside the console to send input to the guest. Press
`Ctrl+Alt+End` or use the VM Connect toolbar to release keyboard and mouse.

## Branding and the exe icon

The in-app logo is the neon V image supplied by Brail Studio, stored at
`src/renderer/src/assets/logo.webp` and imported by `src/renderer/src/brand.ts`.
Vite bundles it into the renderer output, so it is included in the packaged app.

To show the same logo as the Windows `.exe` and installer icon, convert the image
to `build/icon.ico` (256, 128, 64, 48, 32, 16 px) before you run `npm run dist`.
electron-builder uses `build/icon.ico` automatically when it exists. This
repository does not contain a generated `.ico`.

The installer and uninstaller pages come from electron-builder NSIS with
`build/installer.nsh`:
- Destination folder page, license page (this repository's `LICENSE`), shortcut
  and startup options, progress, and completion page with launch.
- Publisher identity: Brail Studio.
- The uninstaller keeps `%APPDATA%\VYRON` (settings) and VM files by default
  and shows a notice that VM data is kept.

The full branded uninstall scope selection (app files, settings, VM
registrations, selected VM files with explicit confirmation and a final summary)
is in the app: **Settings > About > Uninstall VYRON**.

## GitHub Actions (CI and release)

- `.github/workflows/ci.yml` runs on pushes to `main` and on pull requests:
  installs dependencies, runs the typecheck, and builds the app.
- `.github/workflows/release.yml` runs when you push a tag like `v1.0.0`:
  checks that the tag matches `package.json`, installs dependencies, runs the
  typecheck and build, creates the Windows installer, writes SHA-256 checksums,
  and publishes a GitHub Release with the installer and checksum as assets.
- The tag must match the version in `package.json`. To release v1.0.0:
  `git tag v1.0.0 && git push origin v1.0.0`.
- Add repository secrets `CSC_LINK` and `CSC_KEY_PASSWORD` to sign the installer
  in CI. Without them the release build is unsigned.

## Packaging and signing

1. Run `npm install`.
2. Optional: add `build/icon.ico`.
3. Set code-signing environment variables: `CSC_LINK` and `CSC_KEY_PASSWORD`.
4. Run `npm run dist`.
5. Sign the installer and uninstaller with a trusted certificate. Never publish
   unsigned installers. VYRON's update check refuses unsigned or unverified
   packages by design, and this build does not ship an update server.

## Updates

Settings > Privacy & Updates shows the installed version and changelog and has a
"Check for updates" button. This build has no update server configured, so the
check reports that clearly. VYRON does not install unsigned packages and does
not download updates silently.

## Known limits in v1.0

- Hyper-V only. No QEMU backend yet.
- No shared folders, clipboard sync, drag and drop, or seamless mode.
- No moving of existing VM folders from inside VYRON (Hyper-V Manager can do it).
- The update check reads the public GitHub release feed. VYRON does not download or install updates itself, and it has no automatic rollback.
- The VM console look and full-screen behavior belong to Windows VM Connect.

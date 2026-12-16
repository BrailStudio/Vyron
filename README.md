# VYRON

**Virtualization. Without limits.**

VYRON is a Windows desktop app for creating, running, and managing virtual
machines with Microsoft Hyper-V on Windows Pro, Enterprise, and Education, and
with QEMU + WHPX on Windows 11 Home. It is a management layer on top of these
backends, not a new hypervisor. Author: Brail Studio. Founder: Amin.

## What VYRON does

- Checks real system readiness: Windows version, edition, CPU virtualization,
  RAM, free disk, backend feature state (Hyper-V or Windows Hypervisor
  Platform), hypervisor state, QEMU files, and administrator permission.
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

## Backends and honest limits

VYRON has two backends and picks the one that is ready on this PC:

1. **Hyper-V** when the Hyper-V role is enabled (Windows Pro, Enterprise,
   Education).
2. **QEMU with WHPX** (Windows Hypervisor Platform) when Hyper-V is not
   available, for example on **Windows 11 Home**.

A capability registry marks what the selected backend supports, and the interface
disables or explains the rest.

| Feature | Hyper-V in VYRON | QEMU in VYRON |
| --- | --- | --- |
| Create from ISO, lifecycle, pause and resume | Yes | Yes |
| Checkpoints, clone, hardware edit while off | Yes | Yes (checkpoints need a qcow2 disk) |
| Network modes | Default Switch, External, Internal, none | Default Switch (NAT), none |
| Console | Yes, through VM Connect (needs Hyper-V Management Tools) | QEMU opens its own window when the VM starts |
| Existing disks | .vhdx, .vhd | .vhdx, .vhd, .qcow2, .qcow, .img, .raw |
| Shared folders, clipboard sharing, drag and drop, seamless mode | No, shown as unavailable | No, shown as unavailable |

VYRON never simulates a VM or a guest OS. If no backend is ready, the app runs
in limited mode: it shows readiness details and saved metadata, and it disables
operations that need the backend.

### Using VYRON on Windows 11 Home

Windows 11 Home does not include Hyper-V, but it includes the **Windows
Hypervisor Platform** feature. VYRON uses it through QEMU:

1. Open **Turn Windows features on or off**, tick **Windows Hypervisor
   Platform**, select OK, and restart Windows.
2. Install QEMU for Windows from <https://www.qemu.org/download/#windows> so that
   `qemu-system-x86_64.exe` is in `C:\Program Files\qemu` or on your PATH. If it
   is in another folder, set the `VYRON_QEMU_PATH` environment variable to the
   full path of `qemu-system-x86_64.exe`.
3. Open VYRON and select **Check again**. The sidebar shows **QEMU ready**.

QEMU does not need administrator permission for VMs with user-mode networking.
Each QEMU VM keeps `vyron-qemu.json` (process id and local control port),
`qemu.log`, and `checkpoints.json` in its VM folder. The virtual disk is qcow2 by
default. VYRON controls the running VM through QEMU's local QMP channel
(`127.0.0.1`, random port).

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

All commands run on Windows because the backends are Windows only.

## Project structure

```
src/
  shared/            Types, defaults, validation, IPC API contract
  main/              Electron main process
    backend/hyperv.ts  Hyper-V backend through PowerShell with JSON files
    backend/qemu.ts    QEMU + WHPX backend with qemu-img and a local QMP channel
    backend/index.ts   Backend router: picks Hyper-V or QEMU and sends each VM
                       operation to the backend that owns the VM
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
VYRON reports it. QEMU operations do not need elevation. VYRON never changes
Windows features or firmware settings.

## VM console

On Hyper-V, the console button opens `vmconnect.exe localhost "<VM name>"` in
its own window. Click inside the console to send input to the guest. Press
`Ctrl+Alt+End` or use the VM Connect toolbar to release keyboard and mouse.

On QEMU, the VM window opens when the VM starts. VYRON does not attach a second
console. Use Power off in VYRON to stop the VM, or shut down from inside the
guest.

## Branding and the exe icon

The in-app logo is the neon V image supplied by Brail Studio, stored at
`src/renderer/src/assets/logo.webp` and imported by `src/renderer/src/brand.ts`.
Vite bundles it into the renderer output, so it is included in the packaged app.

To show the same logo as the Windows `.exe` and installer icon, `npm run icon`
resizes the image to a 512×512 `build/icon.png` with `scripts/make-icon.mjs`.
electron-builder converts it to an `.ico` with all needed sizes. The `dist`
scripts and both GitHub workflows run `npm run icon` before the build, so the
generated file is not committed.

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
- The release workflow reads the repository secrets `CSC_LINK` and
  `CSC_KEY_PASSWORD` and passes them to electron-builder. Without them the
  release build is unsigned. See [Code signing](#code-signing).

## Code signing

An unsigned installer shows a Windows SmartScreen warning. Sign the installer
with a code-signing certificate before you publish it.

### 1. Get a code-signing certificate

Buy a Windows code-signing certificate (Authenticode) from a trusted certificate
authority, for example DigiCert, Sectigo, GlobalSign, or SSL.com. The authority
checks your identity, then gives you the certificate.

- For GitHub Actions you need an exportable `.pfx` (PKCS#12) file and its
  password. Export the certificate and its private key as `.pfx` from the
  Windows certificate store (`certmgr.msc` > Personal > Certificates > All
  Tasks > Export) or from the provider's portal.
- Many authorities now send the key on a hardware token, so you cannot export a
  `.pfx`. In that case, ask the authority for a cloud signing or key storage
  option, or sign the installer on a Windows PC that has the token.
- An OV certificate works for a self-signed release. An EV certificate builds
  SmartScreen trust faster, but it usually needs hardware.

Keep the `.pfx` file and its password private. Never commit them to the
repository.

### 2. Make the `CSC_LINK` value

In GitHub Actions, `CSC_LINK` must be the base64 text of the `.pfx` file on one
line. In PowerShell:

```powershell
$base64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes('C:\path\to\vyron-codesign.pfx'))
$base64 | Set-Content -NoNewline -Encoding ascii .\csc-link.txt
```

Or with Git Bash:

```bash
base64 -w 0 vyron-codesign.pfx > csc-link.txt
```

### 3. Add the repository secrets

1. Open the repository on GitHub: **Settings > Secrets and variables > Actions**.
2. Select **New repository secret**.
3. Name it `CSC_LINK` and paste the full base64 text from `csc-link.txt`.
4. Add a second secret named `CSC_KEY_PASSWORD` with the `.pfx` password.

Do not add quotes or line breaks to the values.

### 4. Build and check a signed installer

Push a tag that matches `package.json` (for example `v1.1.0`). The release
workflow gives both secrets to electron-builder, which signs the app `.exe`,
the installer, and the uninstaller, and adds a timestamp. Open the release
assets and check the signature before you share the installer. In PowerShell:

```powershell
Get-AuthenticodeSignature .\VYRON-Setup-1.1.0.exe | Format-List Status, SignerCertificate
```

`Status` must be `Valid`. Without the secrets, electron-builder still builds the
installer, but it stays unsigned.

### Sign a local build

Set the two environment variables in the same terminal, then run `npm run dist`:

```powershell
$env:CSC_LINK = 'C:\path\to\vyron-codesign.pfx'
$env:CSC_KEY_PASSWORD = 'your-pfx-password'
npm run dist
```

For a local build, `CSC_LINK` can be the file path instead of base64. If the
`.pfx` file has no password, leave `CSC_KEY_PASSWORD` empty.

## Packaging

1. Run `npm install`.
2. Optional: run `npm run icon` to make `build/icon.png` (the `dist` scripts do
   this for you).
3. Set code-signing environment variables: `CSC_LINK` and `CSC_KEY_PASSWORD`
   (see [Code signing](#code-signing)).
4. Run `npm run dist`.

## Updates

Settings > Privacy & Updates shows the installed version and changelog and has a
"Check for updates" button. This build has no update server configured, so the
check reports that clearly. VYRON does not install unsigned packages and does
not download updates silently.

## Known limits in v1.1

- No shared folders, clipboard sync, drag and drop, or seamless mode on either backend.
- QEMU supports only Default Switch (NAT) and Not connected network modes. External and Internal switches need Hyper-V.
- QEMU saves checkpoints inside the qcow2 disk. Restore and delete need the VM powered off, and existing non-qcow2 disks have no checkpoints.
- QEMU checkpoints cannot be restored on disks that use an existing .vhdx, .vhd, .img, or .raw file.
- No moving of existing VM folders from inside VYRON.
- The update check reads the public GitHub release feed. VYRON does not download or install updates itself, and it has no automatic rollback.
- The Hyper-V VM console look and full-screen behavior belong to Windows VM Connect.

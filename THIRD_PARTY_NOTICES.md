# VYRON — Third-Party Notices

VYRON is a product of Brail Studio. VYRON uses the components below. Each component
keeps its own license. The full license texts are included in each package under
`node_modules/<package>/LICENSE` after you install dependencies, and they ship with
the application package.

| Component | License | Use |
| --- | --- | --- |
| Electron | MIT | Desktop runtime |
| React, React DOM | MIT | User interface |
| Vite, @vitejs/plugin-react-swc, @swc/core | MIT / Apache-2.0 | Renderer build tooling |
| electron-vite | MIT | Electron build integration |
| electron-builder | MIT | Installer packaging |
| TypeScript | Apache-2.0 | Type checking |
| @types/node, @types/react, @types/react-dom | MIT | Type definitions (build only) |

## Windows components (not bundled)

- **Microsoft Hyper-V** and **VM Connect (vmconnect.exe)** are part of Microsoft
  Windows. VYRON calls them through PowerShell and the standard Windows tools.
  They are not bundled with VYRON and are covered by the Microsoft license terms
  that apply to the user's Windows installation.
- Microsoft, Windows, Windows 11, and Hyper-V are trademarks of Microsoft
  Corporation.

## Guest operating systems

VYRON does not bundle, download, or license guest operating systems. The user
supplies ISO images and holds the required licenses.

## Brand assets

The VYRON name, logo, and visual identity belong to Brail Studio. The logo image
supplied by Brail Studio is used by the application interface.

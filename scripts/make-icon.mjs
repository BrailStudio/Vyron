// Build the Windows app icon from the VYRON logo.
// Runs before packaging. electron-builder converts build/icon.png to an .ico
// and embeds it in the app, the installer, and the uninstaller.
import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'src', 'renderer', 'src', 'assets', 'logo.webp')
const outDir = path.join(root, 'build')

await mkdir(outDir, { recursive: true })
await sharp(source)
  .resize(512, 512, { fit: 'cover' })
  .png()
  .toFile(path.join(outDir, 'icon.png'))

console.log('Wrote build/icon.png')

import { app } from 'electron'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

export function dataFolder(): string {
  const override = process.env.VYRON_DATA_DIR
  if (override && override.trim()) return path.resolve(override)
  return path.join(app.getPath('appData'), 'VYRON')
}

export function logsFolder(): string {
  return path.join(dataFolder(), 'logs')
}

export function logFile(): string {
  return path.join(logsFolder(), 'vyron.log')
}

/** Remove sensitive values before they are written to logs or diagnostics. */
export function redact(input: string): string {
  let text = input
  const home = os.homedir()
  if (home) {
    const escaped = home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    text = text.replace(new RegExp(escaped, 'gi'), '%USERPROFILE%')
  }
  text = text.replace(/\b(password|passwd|pwd|secret|token|apikey|api_key|credential)\b(\s*[:=]\s*)(\S+)/gi, '$1$2[REDACTED]')
  return text
}

function ensureLogDir(): void {
  try {
    fs.mkdirSync(logsFolder(), { recursive: true })
  } catch {
    /* ignore */
  }
}

export function log(level: 'INFO' | 'WARN' | 'ERROR', message: string, detail?: string): void {
  try {
    ensureLogDir()
    const line =
      `[${new Date().toISOString()}] [${level}] ${redact(message)}` +
      (detail ? `\n${redact(detail).split('\n').map((l) => '    ' + l).join('\n')}` : '') +
      '\n'
    fs.appendFileSync(logFile(), line, 'utf8')
  } catch {
    /* Logging must never crash the app. */
  }
}

export function readLogTail(maxChars = 200000): string {
  try {
    const text = fs.readFileSync(logFile(), 'utf8')
    return text.length > maxChars ? text.slice(text.length - maxChars) : text
  } catch {
    return ''
  }
}

export function logSizeBytes(): number {
  try {
    return fs.statSync(logFile()).size
  } catch {
    return 0
  }
}

/** Keep the local log file bounded. */
export function trimLogIfNeeded(): void {
  try {
    const max = 2 * 1024 * 1024
    const stat = fs.statSync(logFile())
    if (stat.size <= max) return
    const text = fs.readFileSync(logFile(), 'utf8')
    fs.writeFileSync(logFile(), text.slice(text.length - Math.floor(max * 0.75)), 'utf8')
  } catch {
    /* ignore */
  }
}

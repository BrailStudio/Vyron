import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { randomBytes } from 'node:crypto'

export interface PsResult<T = unknown> {
  ok: boolean
  data?: T
  error?: string
  detail?: string
}

const TIMEOUT_MS = 15 * 60 * 1000

function psSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

function wrapScript(body: string): string {
  return `param([string]$ArgsFile,[string]$OutFile)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
try {
  $a = $null
  if ($ArgsFile -and (Test-Path -LiteralPath $ArgsFile)) {
    $raw = [IO.File]::ReadAllText($ArgsFile)
    if ($raw.Trim().Length -gt 0) { $a = $raw | ConvertFrom-Json }
  }
  $result = & {
${body}
  }
  $json = @{ ok = $true; data = $result } | ConvertTo-Json -Depth 8 -Compress
} catch {
  $json = @{ ok = $false; error = $_.Exception.Message; detail = ($_ | Out-String) } | ConvertTo-Json -Depth 4 -Compress
}
[IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding($false)))
`
}

function runExec(file: string, args: string[], timeout = TIMEOUT_MS): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { windowsHide: true, timeout, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        let code = 0
        if (error) {
          const e = error as NodeJS.ErrnoException & { code?: number | string }
          code = typeof e.code === 'number' ? e.code : 1
        }
        resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
      }
    )
  })
}

export interface RunPsOptions {
  elevated?: boolean
  timeoutMs?: number
}

/**
 * Run a PowerShell script through a wrapper.
 * Arguments are passed as a JSON file, never interpolated into the script.
 * When `elevated` is true and the app is not an administrator, Windows shows
 * a UAC prompt and the script runs in a separate elevated PowerShell process.
 */
export async function runPowerShell<T = unknown>(body: string, args?: Record<string, unknown>, options: RunPsOptions = {}): Promise<PsResult<T>> {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'VYRON uses the Hyper-V backend, which is only available on Windows.' }
  }
  const tmpDir = path.join(os.tmpdir(), `vyron-ps-${randomBytes(6).toString('hex')}`)
  const scriptPath = path.join(tmpDir, 'script.ps1')
  const argsPath = path.join(tmpDir, 'args.json')
  const outPath = path.join(tmpDir, 'out.json')

  try {
    fs.mkdirSync(tmpDir, { recursive: true })
    fs.writeFileSync(scriptPath, wrapScript(body), 'utf8')
    fs.writeFileSync(argsPath, JSON.stringify(args ?? {}), 'utf8')

    let launchError = ''
    if (options.elevated) {
      const launch = [
        '$ErrorActionPreference = "Stop"',
        'try {',
        `  $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',${psSingleQuote(scriptPath)},'-ArgsFile',${psSingleQuote(argsPath)},'-OutFile',${psSingleQuote(outPath)})`,
        '  if (-not $p.WaitForExit(900000)) { try { $p.Kill() } catch {}; Write-Error "The elevated operation timed out."; exit 3 }',
        '  exit $p.ExitCode',
        '} catch { Write-Output $_.Exception.Message; exit 1 }'
      ].join('\n')
      const tmpLaunch = path.join(tmpDir, 'launch.ps1')
      fs.writeFileSync(tmpLaunch, launch, 'utf8')
      const res = await runExec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpLaunch], options.timeoutMs ?? TIMEOUT_MS)
      if (res.code !== 0) {
        launchError = (res.stdout + '\n' + res.stderr).trim()
        if (/canceled by the user|cancelled by the user|The operation was canceled/i.test(launchError)) {
          return { ok: false, error: 'The UAC permission prompt was cancelled. This operation needs administrator permission.' }
        }
        if (!fs.existsSync(outPath)) {
          return { ok: false, error: 'The elevated operation did not start.', detail: launchError }
        }
      }
    } else {
      const res = await runExec(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-ArgsFile', argsPath, '-OutFile', outPath],
        options.timeoutMs ?? TIMEOUT_MS
      )
      if (!fs.existsSync(outPath)) {
        return {
          ok: false,
          error: 'PowerShell did not return a result.',
          detail: (res.stdout + '\n' + res.stderr).trim() || `Exit code ${res.code}`
        }
      }
    }

    const rawText = fs.readFileSync(outPath, 'utf8').replace(/^\uFEFF/, '')
    if (!rawText.trim()) {
      return { ok: false, error: 'PowerShell returned an empty result.', detail: launchError }
    }
    const parsed = JSON.parse(rawText) as PsResult<T>
    return parsed
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
}

/** Make sure a value from a single PowerShell property is always an array. */
export function asArray<T>(value: T | T[] | null | undefined): T[] {
  if (value === null || value === undefined) return []
  return Array.isArray(value) ? value : [value]
}

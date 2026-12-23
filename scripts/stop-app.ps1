# Stop running Haidou Companion instances before overwriting files on upgrade/reinstall.
# Matches: (1) processes under this installation root, (2) any portable / older copy whose
# executable path is ...\haidou\node_modules\electron\dist\electron.exe (e.g. the Desktop folder build).
$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$procs = Get-CimInstance Win32_Process -Filter "Name='electron.exe'"
foreach ($p in $procs) {
  $exe = $p.ExecutablePath
  if (-not $exe) { continue }
  $mine = $false
  if ($root -and $exe.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) { $mine = $true }
  if ($exe -match '\\haidou\\node_modules\\electron\\dist\\electron\.exe$') { $mine = $true }
  if ($mine) {
    try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch { }
  }
}
Start-Sleep -Milliseconds 600
exit 0

# Called by the uninstaller: stop app processes from this install dir and remove the scheduled task.
# (Set HD_KEEP_TASK=1 to keep the scheduled task; used by automated installer tests only.)
$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if ($root) {
  $procs = Get-CimInstance Win32_Process -Filter "Name='electron.exe'"
  foreach ($p in $procs) {
    $exe = $p.ExecutablePath
    if ($exe -and $exe.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {
      try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch { }
    }
  }
}
Start-Sleep -Milliseconds 400
if ($env:HD_KEEP_TASK -eq '1') { exit 0 }
& schtasks.exe /Delete /TN "HaidouOverlay" /F *> $null
if ($LASTEXITCODE -ne 0) {
  try { Start-Process -FilePath "schtasks.exe" -ArgumentList @('/Delete','/TN','HaidouOverlay','/F') -Verb RunAs -WindowStyle Hidden -Wait } catch { }
}
exit 0

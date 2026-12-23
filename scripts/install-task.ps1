# Haidou Companion: register a scheduled task that starts the overlay with admin rights.
# Run this once (the launcher calls it automatically on first launch).
# Windows asks for elevation (UAC) once here; after that the desktop launcher starts the
# task silently through "schtasks /run", so no UAC prompt appears on later launches.
# Re-running this script just updates the task (e.g. after moving the project folder).
$ErrorActionPreference = 'Stop'
try {
  $scriptPath = $MyInvocation.MyCommand.Path
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $isAdmin = ([Security.Principal.WindowsPrincipal] $identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $isAdmin) {
    # Elevate just for this registration step; hidden console, only the UAC prompt shows.
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $scriptPath + '"'))
    $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argList -WindowStyle Hidden -Wait -PassThru
    exit $p.ExitCode
  }

  $root = Split-Path -Parent (Split-Path -Parent $scriptPath)
  $exe = Join-Path $root 'node_modules\electron\dist\electron.exe'
  if (-not (Test-Path -LiteralPath $exe)) { exit 2 }

  $userId = $identity.Name
  $action = New-ScheduledTaskAction -Execute $exe -Argument ('"' + $root + '"') -WorkingDirectory $root
  $principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
  Register-ScheduledTask -TaskName 'HaidouOverlay' -Action $action -Principal $principal -Settings $settings -Force | Out-Null
  exit 0
} catch {
  exit 1
}

@echo off
setlocal
title Haidou Companion
set "ELECTRON_RUN_AS_NODE="
set "APP=%~dp0"

rem 1) If the admin task was installed once, start it silently (no UAC prompt).
schtasks /query /tn "HaidouOverlay" >nul 2>&1
if not errorlevel 1 (
  schtasks /run /tn "HaidouOverlay" >nul 2>&1
  if not errorlevel 1 exit /b 0
)

cd /d "%APP%"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Preparing runtime for first launch, please wait...
  call npm install --registry=https://registry.npmmirror.com --no-audit --no-fund
  if not exist "node_modules\electron\dist\electron.exe" set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
  if not exist "node_modules\electron\dist\electron.exe" call node node_modules\electron\install.js
)
if not exist "node_modules\electron\dist\electron.exe" (
  echo Runtime is not ready. Check your network and run this file again.
  pause
  exit /b 1
)

rem 2) First run only: ask for admin approval once and install the task, then start it.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%APP%\scripts\install-task.ps1"
if not errorlevel 1 (
  schtasks /run /tn "HaidouOverlay" >nul 2>&1
  if not errorlevel 1 exit /b 0
)

rem 3) Fallback: start normally; the overlay can still restart itself as admin from its own button.
start "" "node_modules\electron\dist\electron.exe" "."
exit /b 0

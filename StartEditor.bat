@echo off
rem Killin' Fieldz Mission Editor: installs what it needs on the first run, then starts it at http://localhost:3000
rem Close this window to stop the editor.
title Killin' Fieldz Mission Editor
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

rem pnpm: use the installed one, or the one that comes with Node.js (corepack)
set "PNPM=pnpm"
where pnpm >nul 2>nul
if errorlevel 1 set "PNPM=corepack pnpm"

rem node_modules\.modules.yaml is written by pnpm only when an install has finished
if not exist "node_modules\.modules.yaml" (
  echo Installing the editor's packages, this takes a minute...
  call %PNPM% install
  if errorlevel 1 (
    echo Installing failed. See the messages above.
    pause
    exit /b 1
  )
)

rem Chrome: the editor's project folder and autosave need it (Firefox does not let pages use folders).
rem Falls back to the default browser when Chrome is not installed.
set "BROWSER="
reg query "HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe" /ve >nul 2>nul && set "BROWSER=chrome"
reg query "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe" /ve >nul 2>nul && set "BROWSER=chrome"
if not defined BROWSER echo Chrome was not found: opening the default browser. Folder features need Chrome or Edge.

rem open the browser as soon as the editor answers (checks once a second, up to 2 minutes)
start "" /min cmd /c "for /l %%i in (1,1,120) do @(curl -s -o nul http://localhost:3000 && (start "" %BROWSER% http://localhost:3000 & exit) || timeout /t 1 /nobreak >nul)"

echo Starting the editor at http://localhost:3000  (close this window to stop it)
rem --strictPort: stop with a clear message if port 3000 is already taken instead of quietly using another port
rem CF_LOCAL=1: run without Netlify's local emulation (see vite.config.ts)
set "CF_LOCAL=1"
call %PNPM% dev --strictPort
pause

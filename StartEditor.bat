@echo off
rem CannonFodder Mission Editor: installs what it needs on the first run, then starts it at http://localhost:3000
rem Close this window to stop the editor.
title CannonFodder Mission Editor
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

rem open the browser once the editor has had a few seconds to start
start "" cmd /c "timeout /t 6 /nobreak >nul & start "" http://localhost:3000"

echo Starting the editor at http://localhost:3000  (close this window to stop it)
call %PNPM% dev
pause

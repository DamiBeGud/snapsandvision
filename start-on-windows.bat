@echo off
title snapsandvisions
cd /d "%~dp0"
if not exist server.js goto notextracted
where node >nul 2>nul
if errorlevel 1 goto nonode
if exist node_modules\nodemailer goto ready
echo Setting up for the first time. This needs internet and takes about a minute.
call npm install --omit=dev
if errorlevel 1 goto failed
:ready
echo.
set "ADMIN_PASSWORD="
set /p "ADMIN_PASSWORD=Choose a password for the admin page, then press Enter: "
if not defined ADMIN_PASSWORD goto ready
echo.
echo Site:   http://localhost:3000
echo Admin:  http://localhost:3000/admin
echo Keep this window open while you use the site. Close it to stop.
echo.
start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:3000"
node server.js
pause
exit /b
:notextracted
echo Please extract the whole zip first (right-click it, Extract All), then run this file again.
pause
exit /b
:nonode
echo Node.js is missing. Install the LTS version from https://nodejs.org, then run this file again.
pause
exit /b
:failed
echo The setup did not finish. Check your internet connection and run this file again.
pause

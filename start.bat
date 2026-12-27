@echo off
cd /d "%~dp0"
if "%~1"=="" (
  node server.js
) else (
  node server.js --dir "%~1"
)
pause

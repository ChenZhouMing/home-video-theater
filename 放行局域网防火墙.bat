@echo off
cd /d "%~dp0"
echo Requesting Administrator permission to allow LAN ports TCP 3000 and UDP 41234...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','%~dp0scripts\allow-firewall.ps1'"
echo.
echo Done! Please test http://<your-lan-ip>:3000 from your phone, Mac, or TV.
pause

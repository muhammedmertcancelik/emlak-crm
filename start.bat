@echo off
title Payidar CRM
cd /d "%~dp0"
set HOST=0.0.0.0
echo Payidar CRM - bilgisayar: http://localhost:3000
echo Mobil erisim: http://192.168.1.100:3000
node server/index.js
pause

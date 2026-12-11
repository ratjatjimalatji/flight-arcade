@echo off
rem Double-click to start the API on EC2 and the frontend.
rem Extra arguments are passed on, e.g.:  start-flight.cmd -Ip 13.48.192.0
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-flight.ps1" %*
pause

@echo off
rem Double-click to run the frontend against the API in .env.local (EC2).
rem Options are passed on, e.g.:
rem   run-frontend.cmd -Api 13.48.192.0     use this EC2 address
rem   run-frontend.cmd -Mock                use the local mock API instead
rem   run-frontend.cmd -SmokeTest           run every check, then stop
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run-frontend.ps1" %*
if errorlevel 1 pause

@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run-local.ps1" %*
set "dashboard_exit=%ERRORLEVEL%"
if not "%dashboard_exit%"=="0" (
    echo.
    echo Local dashboard failed to start. Exit code: %dashboard_exit%
    pause
)
exit /b %dashboard_exit%

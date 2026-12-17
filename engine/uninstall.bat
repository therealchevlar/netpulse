@echo off
setlocal
cd /d "%~dp0\.."

echo ====================================================
echo   NETPULSE AI — Uninstall Local Engine
echo ====================================================
set /p CONFIRM="Remove virtual environment and startup entries? (Y/N): "
if /I not "%CONFIRM%"=="Y" (
    echo Cancelled.
    exit /b 0
)

call engine\stop.bat >nul 2>&1

reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "NetPulseAI" /f >nul 2>&1

if exist "engine\.venv" (
    echo Removing Python virtual environment...
    rmdir /s /q "engine\.venv"
)

set /p REMOVEDB="Also delete local SQLite telemetry history (engine\data)? (Y/N): "
if /I "%REMOVEDB%"=="Y" (
    if exist "engine\data" rmdir /s /q "engine\data"
    if exist "engine\logs" rmdir /s /q "engine\logs"
)

echo Uninstall complete.
pause

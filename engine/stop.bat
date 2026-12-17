@echo off
setlocal
cd /d "%~dp0\.."

echo Stopping NETPULSE AI Engine gracefully...
powershell -NoProfile -NonInteractive -Command "try { Invoke-RestMethod -Uri 'http://127.0.0.1:8765/api/system/shutdown' -Method Post -TimeoutSec 3 | Out-Null; Write-Host 'Shutdown signal sent.' } catch { Write-Host 'Engine not responding on port 8765.' }"

if exist "engine\data\netpulse.pid" (
    set /p NPPID=<"engine\data\netpulse.pid"
    taskkill /PID %NPPID% /F >nul 2>&1
    del "engine\data\netpulse.pid" >nul 2>&1
)

echo NETPULSE AI stopped.
pause

@echo off
setlocal
cd /d "%~dp0\.."

if not exist "engine\.venv\Scripts\python.exe" (
    echo [INFO] Virtual environment not found. Running setup.bat first...
    call engine\setup.bat
)

set NETPULSE_PORT=8765
if exist "engine\.env" (
    for /f "usebackq tokens=1,2 delims==" %%A in ("engine\.env") do (
        if "%%A"=="NETPULSE_PORT" set NETPULSE_PORT=%%B
    )
)

echo Starting NETPULSE AI Local Engine on http://127.0.0.1:%NETPULSE_PORT% ...
start "NETPULSE AI Engine" /B engine\.venv\Scripts\python.exe -m uvicorn engine.main:app --host 127.0.0.1 --port %NETPULSE_PORT%

timeout /t 2 /nobreak >nul
start "NETPULSE AI Tray" /B engine\.venv\Scripts\pythonw.exe -m engine.tray

echo Opening NETPULSE AI Command Center...
start "" "http://127.0.0.1:%NETPULSE_PORT%/"

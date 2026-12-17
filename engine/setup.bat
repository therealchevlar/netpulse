@echo off
setlocal enabledelayedexpansion
echo ====================================================
echo   NETPULSE AI — Local Windows Engine Setup
echo ====================================================
cd /d "%~dp0\.."

where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python 3.10+ not found in PATH. Install Python from https://www.python.org/downloads/
    pause
    exit /b 1
)

if not exist "engine\.venv" (
    echo [1/4] Creating Python virtual environment...
    python -m venv engine\.venv
)

echo [2/4] Installing pinned Python engine dependencies...
call engine\.venv\Scripts\activate.bat
python -m pip install --upgrade pip
pip install -r engine\requirements.txt

if not exist "engine\.env" (
    copy "engine\.env.example" "engine\.env" >nul
    echo Created engine\.env from .env.example
)

echo [3/4] Initializing SQLite telemetry database...
python -c "from engine.core.database import db; print('SQLite DB initialized at:', db.db_path)"

where npm >nul 2>&1
if not errorlevel 1 (
    if exist "package.json" (
        echo [4/4] Building local frontend bundle into dist/...
        call npm install
        call npm run build
    )
) else (
    echo [4/4] Node.js not found; skipping frontend rebuild (use pre-built dist/ or run from browser).
)

echo.
echo Setup complete! Double-click engine\start.bat to launch NETPULSE AI.
pause

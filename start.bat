@echo off
setlocal

cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required but was not found in PATH.
  pause
  exit /b 1
)

echo Checking services...
powershell -NoProfile -Command "if ((Test-NetConnection 127.0.0.1 -Port 27017 -InformationLevel Quiet)) { exit 0 } else { exit 1 }" >nul 2>nul
if errorlevel 1 (
  echo MongoDB is not reachable on 127.0.0.1:27017.
  echo Start the MongoDB service, then run this launcher again.
  pause
  exit /b 1
)

curl.exe --silent --fail http://127.0.0.1:5000/api/health >nul 2>nul
if errorlevel 1 (
  echo Starting backend...
  start "Careflow Backend" cmd /k "cd /d "%~dp0backend" && npm run dev"
) else (
  echo Backend is already running on port 5000.
)

curl.exe --silent --fail http://127.0.0.1:5173/ >nul 2>nul
if errorlevel 1 (
  echo Starting frontend...
  start "Careflow Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev -- --host 127.0.0.1"
) else (
  echo Frontend is already running on port 5173.
)

timeout /t 3 /nobreak >nul
start "" http://127.0.0.1:5173/

endlocal

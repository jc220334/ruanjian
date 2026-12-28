@echo off
setlocal
cd /d "%~dp0"

powershell -NoProfile -Command "try { $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000/api/health' -TimeoutSec 2; if ($response.StatusCode -eq 200) { exit 0 } } catch {}; exit 1"
if %errorlevel%==0 (
  if not defined TRIP_PREVIEW_NO_BROWSER start "" "http://localhost:3000"
  exit /b 0
)

powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if %errorlevel%==0 (
  echo.
  echo [ERROR] Port 3000 is occupied by a service that is not responding.
  echo Close the old process and try again.
  echo.
  pause
  exit /b 1
)

set "NODE_EXE="
if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" set "NODE_EXE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not defined NODE_EXE for /f "delims=" %%I in ('where.exe node.exe 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%I"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if defined NODE_EXE if not exist "%NODE_EXE%" set "NODE_EXE="

if not defined NODE_EXE (
  echo.
  echo [ERROR] Node.js was not found.
  echo Install Node.js 22 or newer, then run: pnpm install
  echo.
  pause
  exit /b 1
)

:node_ready
if not exist ".\node_modules\next\dist\bin\next" (
  echo.
  echo [ERROR] Project dependencies are missing.
  echo Run: pnpm install
  echo.
  pause
  exit /b 1
)

for %%I in ("%NODE_EXE%") do set "NODE_DIR=%%~dpI"
if defined NODE_DIR set "PATH=%NODE_DIR%;%PATH%"

if not defined TRIP_PREVIEW_NO_BROWSER start "" /b powershell -NoProfile -WindowStyle Hidden -Command "$deadline=(Get-Date).AddSeconds(90); while((Get-Date) -lt $deadline){ try { $response=Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000/api/health' -TimeoutSec 2; if($response.StatusCode -eq 200){ Start-Process 'http://localhost:3000'; break } } catch {}; Start-Sleep -Milliseconds 800 }"

"%NODE_EXE%" ".\node_modules\next\dist\bin\next" dev --webpack
pause

@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo  lingmindu-workbench · cloud-web local trial
echo ============================================
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] node not found in PATH. Install Node.js 18+ first.
  pause
  exit /b 1
)
node start-local.mjs
echo.
echo [cloud-web] stopped. Press any key to close.
pause >nul

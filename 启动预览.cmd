@echo off
cd /d "%~dp0"
call pnpm exec next dev --webpack
pause

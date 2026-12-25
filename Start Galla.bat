@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
if not exist dist call npm run build
echo Galla is running. Keep this window open while you use it.
call npx vite preview --port 4173 --strictPort --open
pause

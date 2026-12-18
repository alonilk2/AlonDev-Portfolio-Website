@echo off
setlocal
cd /d "%~dp0"
echo AlonDev - local review
echo Open http://127.0.0.1:8771/he/ when the server is ready.
echo For English, open http://127.0.0.1:8771/
echo Keep this window open during review. Stop the server with Ctrl+C.
if not exist ".venv\Scripts\python.exe" goto setup
if not exist ".models\qwen.gguf" goto setup
if not exist ".models\llama\llama-server.exe" goto setup
if not exist "dist\lab\index.html" (
  call npm run build
  if errorlevel 1 goto setup
)
".venv\Scripts\python.exe" -m orchestra.review
if errorlevel 1 pause
exit /b
:setup
echo This checkout needs the one-time setup. See orchestra\README.md.
pause

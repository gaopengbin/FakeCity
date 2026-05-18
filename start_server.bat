@echo off
title FakeCity Backend Server
echo Starting FakeCity Backend...
echo.

cd /d G:\code\FakeCity\server

:: Clear cache
echo Clearing GLB cache...
del /q cache\*.glb 2>nul
echo.

:: Start server with hot reload
echo Starting server on http://127.0.0.1:8000 (hot reload enabled)
echo Press Ctrl+C to stop
echo.
.venv312\Scripts\uvicorn.exe app:app --host 127.0.0.1 --port 8000 --reload

pause

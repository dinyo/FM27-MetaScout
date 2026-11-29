@echo off
setlocal
cd /d "%~dp0"

set "EXE=%~dp0dist\app\win-unpacked\FM27 MetaScout.exe"
if exist "%EXE%" (
  start "" "%EXE%"
  endlocal
  exit /b 0
)

if not exist "%~dp0dist\renderer\index.html" (
  echo [ERROR] The app has not been built yet. Run build.cmd first.
  pause
  endlocal
  exit /b 1
)

npm run electron
if errorlevel 1 (
  echo.
  echo [ERROR] FM27 MetaScout stopped with an error.
  pause
)
endlocal

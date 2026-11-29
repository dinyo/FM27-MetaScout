@echo off
setlocal
cd /d "%~dp0"

echo FM27 MetaScout - Dev (hot reload)
echo.

if not exist "node_modules\" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 goto :fail
)

if not exist "reader\dist\FM27MetaScout.Reader.exe" (
  if not exist "reader\bin\Release\net6.0-windows\FM27MetaScout.Reader.exe" (
    echo [WARN] The reader is not built. Scanning will not work until build.cmd has run once.
    echo.
  )
)

echo Starting Vite...
for /f %%p in ('powershell -NoProfile -Command "(Start-Process cmd -ArgumentList '/c npm run dev' -WindowStyle Minimized -PassThru).Id"') do set "VITE_PID=%%p"

powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 80;$i++){ $c=New-Object Net.Sockets.TcpClient; try{$c.Connect('127.0.0.1',5173);$ok=$true;break}catch{}finally{$c.Dispose()}; Start-Sleep -Milliseconds 250 }; if(-not $ok){exit 1}"
if errorlevel 1 (
  echo [ERROR] Vite did not start on port 5173.
  goto :cleanup
)

echo Starting Electron...
call npm run electron

:cleanup
if defined VITE_PID (
  echo Stopping Vite...
  taskkill /PID %VITE_PID% /T /F >nul 2>&1
)
endlocal
exit /b 0

:fail
echo.
echo [ERROR] Dev setup failed.
pause
endlocal
exit /b 1

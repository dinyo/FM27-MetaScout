@echo off
setlocal
cd /d "%~dp0"

echo FM27 MetaScout - Build
echo.

echo Publishing the reader...
set "DOTNET=%~dp0.opencode-dotnet-sdk\dotnet.exe"
if not exist "%DOTNET%" set "DOTNET=C:\Users\dinyo\AppData\Local\dotnet-sdk\dotnet.exe"
if not exist "%DOTNET%" set "DOTNET=dotnet"
"%DOTNET%" publish "%~dp0reader\FM27MetaScout.Reader.csproj" -c Release -o "%~dp0reader\dist" --nologo
if errorlevel 1 goto :fail

echo Running tests...
call npm test
if errorlevel 1 goto :fail

echo Building the Electron app...
call npm run build
if errorlevel 1 goto :fail

echo.
echo [OK] Built: %~dp0dist\app\win-unpacked\FM27 MetaScout.exe
endlocal
exit /b 0

:fail
echo.
echo [ERROR] Build failed.
pause
endlocal
exit /b 1

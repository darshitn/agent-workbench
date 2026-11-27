@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not defined ELECTRON_CACHE set "ELECTRON_CACHE=%CD%\obj\electron-cache"
if not defined npm_config_cache set "npm_config_cache=%CD%\obj\npm-cache"
set "needs_install="
for %%P in ("node_modules\node-pty\lib\index.js" "node_modules\electron\install.js" "node_modules\@xterm\xterm\lib\xterm.js" "node_modules\@xterm\xterm\css\xterm.css" "node_modules\@xterm\addon-fit\lib\addon-fit.js") do (
    if not exist "%%~P" set "needs_install=1"
)
if defined needs_install (
    where node.exe >nul 2>&1
    if errorlevel 1 goto :missing_node
    where npm.cmd >nul 2>&1
    if errorlevel 1 goto :missing_node
    call npm.cmd ci --no-fund
    if errorlevel 1 goto :failed
)
if not exist "node_modules\electron\dist\electron.exe" (
    where node.exe >nul 2>&1
    if errorlevel 1 goto :missing_node
    node "node_modules\electron\install.js"
    if errorlevel 1 goto :failed
)
if not exist "node_modules\electron\dist\electron.exe" goto :failed
where npm.cmd >nul 2>&1
if not errorlevel 1 (
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%CD%\scripts\Update-Codex.ps1" -IfMissing
    if errorlevel 1 echo Could not install the managed Codex runtime. Workbench will check the existing installation.
)
start "" "%CD%\node_modules\electron\dist\electron.exe" "%CD%" || goto :failed
popd
exit /b 0

:missing_node
echo Install Node.js 22.12 or later with npm to restore the desktop dependencies, then reopen Agent Workbench.
goto :failed

:failed
echo Agent Workbench could not start.
popd
pause
exit /b 1

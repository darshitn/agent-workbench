@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not defined ELECTRON_CACHE set "ELECTRON_CACHE=%CD%\obj\electron-cache"
if not defined npm_config_cache set "npm_config_cache=%CD%\obj\npm-cache"
where node.exe >nul 2>&1
if errorlevel 1 goto :missing_node

set "needs_install="
for %%P in ("node_modules\node-pty\package.json" "node_modules\electron\package.json" "node_modules\@xterm\xterm\package.json" "node_modules\@xterm\addon-fit\package.json") do (
    if not exist "%%~P" set "needs_install=1"
)
if defined needs_install (
    call npm.cmd ci --no-fund
    if errorlevel 1 goto :failed
)
if not exist "node_modules\electron\dist\electron.exe" (
    node "node_modules\electron\install.js"
    if errorlevel 1 goto :failed
)
if not exist "node_modules\electron\dist\electron.exe" goto :failed
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%CD%\scripts\Update-Codex.ps1" -IfMissing
if errorlevel 1 echo Could not install the managed Codex runtime. Workbench will check the existing installation.
start "" "%CD%\node_modules\electron\dist\electron.exe" "%CD%"
popd
exit /b 0

:missing_node
echo Install Node.js with npm for Windows, then reopen Agent Workbench.
goto :failed

:failed
echo Agent Workbench could not start.
popd
pause
exit /b 1

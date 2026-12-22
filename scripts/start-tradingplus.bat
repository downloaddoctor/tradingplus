@echo off
setlocal
cd /d "%~dp0"
title Trading+
rem Trading+ one-click launcher. When tradingplus-proxy.cjs is already next to this file and Node 20+ runs it, it is started at once.
rem Otherwise it finds Node 20+ (installs a private copy in .\node-runtime when missing), downloads tradingplus-proxy.cjs from the site, then runs it.
rem Colours: Windows 10+ consoles understand ANSI; the ESC character comes from the prompt $E code
for /f %%e in ('echo prompt $E^| cmd') do set "ESC=%%e"
set "CY=%ESC%[36m"
set "GR=%ESC%[32m"
set "YE=%ESC%[33m"
set "RD=%ESC%[31m"
set "DM=%ESC%[90m"
set "R=%ESC%[0m"
rem tells the server the launcher already showed the logo and the start header
set "TRADINGPLUS_LAUNCHER=1"
set "TRADINGPLUS_SITE=__SITE__"
set "PATH=%~dp0node-runtime;%PATH%"
set "A=x64"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "A=arm64"
echo.
echo %CY%+-----------------+
echo %CY%^| T R A D I N G + ^|
echo %CY%+-----------------+%R%
echo %DM%  local charts server%R%
echo.
echo %CY%[ Setup - toolchain ]%R%
rem a leftover file that is not the proxy script (such as an HTML page) is removed and downloaded again
if exist "%~dp0tradingplus-proxy.cjs" (
  findstr /c:"Trading+ offline server" "%~dp0tradingplus-proxy.cjs" >nul 2>&1
  if errorlevel 1 del "%~dp0tradingplus-proxy.cjs"
)
rem with the proxy present and a usable Node, nothing below installs or downloads: it runs right away
node -e "process.exit(+process.versions.node.split('.')[0]>=20?0:1)" >nul 2>&1
if errorlevel 1 (
  echo %YE%[INFO]%R% Node 20+ missing, installing...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $v=(Invoke-RestMethod 'https://nodejs.org/dist/index.json' | Where-Object { $_.version -like 'v22.*' } | Select-Object -First 1).version; $z=Join-Path $env:TEMP 'tradingplus-node.zip'; Invoke-WebRequest ('https://nodejs.org/dist/'+$v+'/node-'+$v+'-win-%A%.zip') -OutFile $z; $t=Join-Path $env:TEMP 'tradingplus-node-x'; Remove-Item $t -Recurse -Force -ErrorAction SilentlyContinue; Remove-Item 'node-runtime' -Recurse -Force -ErrorAction SilentlyContinue; Expand-Archive $z $t; Move-Item (Get-ChildItem $t | Select-Object -First 1).FullName 'node-runtime'"
)
node -e "process.exit(+process.versions.node.split('.')[0]>=20?0:1)" >nul 2>&1
if errorlevel 1 (
  echo %RD%[FAIL]%R% Node install failed. Get it at nodejs.org
  pause
  exit /b 1
)
echo %GR%[OK]%R% Toolchain ready
if not exist "%~dp0tradingplus-proxy.cjs" echo.
if not exist "%~dp0tradingplus-proxy.cjs" echo %CY%[ Setup - proxy ]%R%
if not exist "%~dp0tradingplus-proxy.cjs" echo %YE%[INFO]%R% Downloading the proxy...
if not exist "%~dp0tradingplus-proxy.cjs" node -e "fetch(process.env.TRADINGPLUS_SITE+'tradingplus-proxy.cjs').then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.text()}).then(t=>{if(t.trimStart().startsWith('<')||!t.includes('Trading+ offline server'))throw new Error('the site did not serve the proxy file');require('fs').writeFileSync('tradingplus-proxy.cjs',t)}).catch(e=>{console.error(e.message);process.exit(1)})"
if not exist "%~dp0tradingplus-proxy.cjs" (
  echo %RD%[FAIL]%R% Proxy download failed. Check internet
  pause
  exit /b 1
)
echo %GR%[OK]%R% Proxy file ready
rem the proxy opens the browser itself (port 24730, or 24731 when taken)
if not exist "%~dp0sync-hub.cjs" node -e "fetch(process.env.TRADINGPLUS_SITE+'sync-hub.cjs').then(r=>r.ok?r.text():Promise.reject()).then(t=>{if(t.trimStart().startsWith('<'))throw 0;require('fs').writeFileSync('sync-hub.cjs',t)}).catch(()=>{})"
echo.
echo %CY%[ Start - proxy ]%R%
node "%~dp0tradingplus-proxy.cjs" %*
echo.
echo %YE%[WARN]%R% Stopped. Run again to start.
pause

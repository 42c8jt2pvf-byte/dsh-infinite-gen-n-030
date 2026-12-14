@echo off
setlocal
rem 无限N代 2.0（DSH 0.3.0）安装器包装：拖到命令行或双击均可。
rem 用法：install-armor2.cmd [--app "DSH 安装目录"] [--profile desktop] [--link]

if "%~1"=="" goto usage

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 命令行里找不到 node。装一个 Node.js 18+ 再加进 PATH，或用 DSH 自带的 node：
  echo        "%%LOCALAPPDATA%%\Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe"
  exit /b 1
)

node "%~dp0install-armor2.mjs" %*
exit /b %errorlevel%

:usage
echo 用法：
echo   install-armor2.cmd --app "C:\Path\To\DeepSeek Harness" --profile desktop
echo   install-armor2.cmd --app "..." --profile desktop --link
echo.
echo 不带参数时安装器会自己找 DSH 安装目录和 DSH_HOME，找不到会列出试过的路径。
echo 直接跑一次试试：
node "%~dp0install-armor2.mjs"
exit /b %errorlevel%

@echo off
setlocal
chcp 65001 >nul

cd /d "%~dp0"

echo.
echo [1/3] 生成应用图标...
pushd frontend
call npm run icons
if errorlevel 1 (
    popd
    goto :fail
)

echo.
echo [2/3] 构建前端...
call npm run build
if errorlevel 1 (
    popd
    goto :fail
)
popd

echo.
echo [3/3] Wails 打包...
call wails build
if errorlevel 1 goto :fail

echo.
echo 构建完成：build\bin\PomDig.exe
exit /b 0

:fail
echo.
echo 构建失败，请查看上方日志。
exit /b 1

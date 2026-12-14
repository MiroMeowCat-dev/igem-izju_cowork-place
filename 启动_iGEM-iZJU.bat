@echo off
chcp 65001 >nul
title iGEM-iZJU 本地工作台
cd /d "%~dp0"
echo 正在启动 iGEM-iZJU 本地服务...
echo 启动后将自动在浏览器打开 http://localhost:3000
echo （关闭此窗口即可停止服务）
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:3000"
npm run dev
pause

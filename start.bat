@echo off
title HelpLink - local server
cd /d "%~dp0"
echo Starting HelpLink...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
pause

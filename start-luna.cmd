@echo off
cd /d "%~dp0"
node server.js > luna.log 2>&1

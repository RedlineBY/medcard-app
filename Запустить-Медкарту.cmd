@echo off
chcp 65001 >nul
title Медкарта — локальный сервер
cd /d "%~dp0"

echo.
echo  Медкарта: запускаю локальный сервер на порту 8777
echo  Окно закрывать нельзя — пока оно открыто, приложение работает.
echo.

start "" http://127.0.0.1:8777/

where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server 8777 --bind 127.0.0.1
  goto :end
)

set "PY=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe"
if exist "%PY%" (
  "%PY%" -m http.server 8777 --bind 127.0.0.1
  goto :end
)

echo  Python не найден. Установите Python или запустите вручную:
echo    python -m http.server 8777 --bind 127.0.0.1
pause

:end

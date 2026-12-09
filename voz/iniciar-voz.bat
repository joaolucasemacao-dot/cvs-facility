@echo off
REM Servico de voz da CVS Facility (Kokoro). Feche esta janela para encerrar.
cd /d "%~dp0"
set PY=python
where py >nul 2>nul && set PY=py -3
if not exist .venv\Scripts\python.exe (
  echo Preparando o servico de voz pela primeira vez...
  %PY% -m venv .venv || (echo Instale o Python 3.10 ou mais novo em https://www.python.org/downloads/ e marque "Add to PATH". & pause & exit /b 1)
)
.venv\Scripts\python.exe -m pip install --disable-pip-version-check -q -r requirements.txt || (echo Nao consegui instalar as dependencias. Verifique a internet. & pause & exit /b 1)
.venv\Scripts\python.exe servidor_voz.py
pause

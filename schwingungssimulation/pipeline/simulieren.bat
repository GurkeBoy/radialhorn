@echo off
rem STEP-Datei(en) auf diese Datei ziehen
"%~dp0..\bem-env\Scripts\python.exe" -u "%~dp0lauf.py" %*
echo.
pause

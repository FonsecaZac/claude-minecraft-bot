@echo off
setlocal
title Remover do Claude Desktop - Claude Minecraft Bot
cd /d "%~dp0"
echo Isto tira o servidor "minecraft" da configuracao do Claude Desktop
echo (com copia de seguranca do arquivo). Nao mexe no Minecraft nem nos mundos.
echo Feche o Claude Desktop por completo antes de continuar.
echo.
choice /c SN /m "Continuar"
if errorlevel 2 exit /b 0
node scripts\configurar-claude.mjs --remover
echo.
echo Agora voce pode apagar esta pasta inteira, se quiser.
pause

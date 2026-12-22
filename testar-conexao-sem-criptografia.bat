@echo off
setlocal
title Teste de conexao SEM criptografia - Claude Minecraft Bot
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRO] O Node.js nao esta instalado. Rode primeiro o instalar.bat.
  pause
  exit /b 1
)
if not exist "node_modules\socket-be" (
  echo [ERRO] As bibliotecas nao estao instaladas. Rode primeiro o instalar.bat.
  pause
  exit /b 1
)

echo ==================================================
echo   Teste de conexao com o Minecraft
echo   (deixe o Claude Desktop FECHADO durante o teste,
echo    porque os dois usam a mesma porta)
echo ==================================================
echo.
echo Para testar com a criptografia desligada, rode:
echo     testar-conexao.bat --criptografia=desligada
echo Para usar outra porta:
echo     testar-conexao.bat --porta=19132
echo.

node dist\index.js --somente-websocket --criptografia=desligada %*

echo.
pause

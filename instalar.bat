@echo off
setlocal
title Instalar - Claude Minecraft Bot
cd /d "%~dp0"

echo ==================================================
echo   Claude Minecraft Bot - instalacao
echo ==================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRO] O Node.js nao esta instalado.
  echo Baixe a versao LTS em https://nodejs.org/ , instale com as opcoes padrao,
  echo feche esta janela e rode o instalar.bat de novo.
  echo.
  start "" "https://nodejs.org/"
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODEMAJOR=%%v
if not defined NODEMAJOR set NODEMAJOR=0
echo Node.js encontrado: versao principal %NODEMAJOR%
if %NODEMAJOR% LSS 22 (
  echo [ERRO] E preciso o Node.js 22 ou mais novo. Instale a versao LTS em https://nodejs.org/
  start "" "https://nodejs.org/"
  pause
  exit /b 1
)

if not exist "dist\index.js" (
  echo [ERRO] A pasta dist nao foi encontrada. Extraia o ZIP inteiro antes de rodar.
  pause
  exit /b 1
)

echo.
echo Instalando as bibliotecas (precisa de internet, leva 1-2 minutos)...
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo [ERRO] O npm install falhou. Veja a mensagem acima.
  pause
  exit /b 1
)

echo.
echo Bibliotecas instaladas com sucesso.
echo.
echo IMPORTANTE: antes de continuar, feche o Claude Desktop por completo
echo (inclusive o icone perto do relogio do Windows).
echo.
choice /c SN /m "Quer que eu configure o Claude Desktop automaticamente agora"
if errorlevel 2 goto manual

node scripts\configurar-claude.mjs
goto fim

:manual
echo.
echo Tudo bem. Para configurar a mao, siga o LEIA-ME (secao "Configurar o Claude Desktop").
echo Depois, se mudar de ideia, rode:  node scripts\configurar-claude.mjs

:fim
echo.
echo Proximo passo: rode o testar-conexao.bat (com o Claude Desktop fechado)
echo e siga o LEIA-ME.
pause

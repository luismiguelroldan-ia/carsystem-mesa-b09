@echo off
REM Carsystem MVP: instala, crea la base, carga los CSV y levanta la API. Requiere Node.js 22.13 o superior.
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta Node.js: instala la version LTS desde https://nodejs.org & pause & exit /b 1)
call npm install --omit=dev --no-fund --no-audit || (pause & exit /b 1)
node scripts/preparar.js || (pause & exit /b 1)
echo.
echo Abre http://localhost:3000  (Ctrl+C para detener)
node --env-file=.env src/server.js

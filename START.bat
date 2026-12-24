@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 LTS kerak: https://nodejs.org/
  pause
  exit /b 1
)
node -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1)"
if errorlevel 1 (
  echo Node.js 24 yoki yangirogi kerak.
  pause
  exit /b 1
)
if not exist node_modules\fastify\package.json (
  echo Birinchi ishga tushirish: kutubxonalar yuklanmoqda.
  call npm ci --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo Kutubxonalarni yuklash muvaffaqiyatsiz.
    pause
    exit /b 1
  )
)
if not exist dist\index.html (
  echo Tayyor dist papkasi mavjud emas. Source build uchun npm ci va npm run build bajaring.
  pause
  exit /b 1
)
set OPEN_BROWSER=yes
node server.mjs
echo Server to'xtadi.
pause

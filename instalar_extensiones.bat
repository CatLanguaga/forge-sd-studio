@echo off
REM ---------------------------------------------------------------------------
REM SD Studio - instala las extensiones opcionales en extensions\ del WebUI:
REM   1. ADetailer (Bing-su): "Face fix" y LoRAs por zona. Se le aplica
REM      patches\adetailer-neo.patch, porque el original falla en Forge Neo.
REM   2. Forge Couple (Haoming02): "Personajes por zona" y "Agregar personaje".
REM Se clonan en el commit con el que se probo Studio. Lo que ya exista no se toca.
REM Requiere git. Despues: reiniciar el servidor.
REM Los modelos de "Pose de referencia" van aparte: descargar_pose.bat
REM ---------------------------------------------------------------------------
setlocal
set "EXT=%~dp0"
cd /d "%~dp0..\.."
if not exist webui.py (
    echo ERROR: esta carpeta debe estar en extensions\sd-studio dentro del WebUI.
    goto :fail
)
where git >nul 2>nul
if errorlevel 1 (
    echo ERROR: falta git en el PATH. https://git-scm.com/
    goto :fail
)

echo [1/2] ADetailer
if exist extensions\adetailer (
    echo   ya existe, no se toca. En Neo necesita patches\adetailer-neo.patch ^(ver README^).
) else (
    call :clone adetailer https://github.com/Bing-su/adetailer 3a599f5d4607d8f9d8b9fc5a15526197418dae1a || goto :fail
    git -C extensions\adetailer apply "%EXT%patches\adetailer-neo.patch"
    if errorlevel 1 (
        echo   ERROR: no se pudo aplicar el parche de ADetailer.
        goto :fail
    )
)

echo [2/2] Forge Couple
if exist extensions\sd-forge-couple (
    echo   ya existe, no se toca.
) else (
    call :clone sd-forge-couple https://github.com/Haoming02/sd-forge-couple c7884e81623d7fcbf4c92e3aea14ced8b5b6aa74 || goto :fail
)

echo.
echo Listo. Reinicia el servidor.
pause
exit /b 0

REM :clone <carpeta> <url> <commit> - autocrlf=false para que el parche coincida
:clone
git clone -c core.autocrlf=false "%~2" "extensions\%~1" || exit /b 1
git -C "extensions\%~1" -c advice.detachedHead=false checkout "%~3" || exit /b 1
exit /b 0

:fail
echo.
echo Instalacion incompleta. Borra la carpeta que haya quedado a medias y reintenta.
pause
exit /b 1

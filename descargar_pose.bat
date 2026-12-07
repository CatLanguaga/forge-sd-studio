@echo off
REM ---------------------------------------------------------------------------
REM SD Studio - descarga los modelos para "Pose de referencia" (ControlNet).
REM
REM Baja a models\ del WebUI donde esta instalada la extension:
REM   1. models\ControlNet\noob-openpose.safetensors               (~2.5 GB)
REM      OpenPose de NoobAI (base Illustrious): copia la pose de una imagen.
REM      (xinsir-openpose-sdxl, generico SDXL, seguia peor la pose en Illustrious)
REM   2. models\ControlNet\ip-adapter-plus_sdxl_vit-h.safetensors  (~850 MB)
REM      IP-Adapter: mantiene el personaje de la imagen base.
REM   3. models\ControlNetPreprocessor\CLIP-ViT-H-14.safetensors   (~2.5 GB)
REM      Codificador de imagen que usa el IP-Adapter.
REM   4. models\ControlNetPreprocessor\openpose\yolox_l.onnx + dw-ll_ucoco_384.onnx (~350 MB)
REM      DWPose: detecta la pose. Neo los bajaria solo en el primer uso, pero
REM      desde Python puede fallar por SSL (proxy/antivirus); curl no.
REM   5. models\ControlNet\noob-depth / noob-tile / noob-lineart-anime / noob-canny (~2.5 GB c/u)
REM      ControlNet NoobAI (Eugeoter) para el bloque "Referencia" de Studio:
REM      depth = volumen y encuadre, lineart = boceto/line art, canny = bordes,
REM      tile = "Refinar" con mas detalle sin cambiar caras.
REM Cada archivo se salta si ya existe; re-ejecutable sin riesgo.
REM Despues: reiniciar el servidor (studio.bat).
REM ---------------------------------------------------------------------------
setlocal
cd /d "%~dp0..\.."
if not exist models\ControlNet mkdir models\ControlNet
if not exist models\ControlNetPreprocessor\openpose mkdir models\ControlNetPreprocessor\openpose

call :get "models\ControlNet\noob-openpose.safetensors" "https://huggingface.co/Laxhar/noob_openpose/resolve/main/openpose_pre.safetensors" || goto :fail
call :get "models\ControlNet\ip-adapter-plus_sdxl_vit-h.safetensors" "https://huggingface.co/h94/IP-Adapter/resolve/main/sdxl_models/ip-adapter-plus_sdxl_vit-h.safetensors" || goto :fail
call :get "models\ControlNetPreprocessor\CLIP-ViT-H-14.safetensors" "https://huggingface.co/h94/IP-Adapter/resolve/main/models/image_encoder/model.safetensors" || goto :fail
call :get "models\ControlNetPreprocessor\openpose\yolox_l.onnx" "https://huggingface.co/yzd-v/DWPose/resolve/main/yolox_l.onnx" || goto :fail
call :get "models\ControlNetPreprocessor\openpose\dw-ll_ucoco_384.onnx" "https://huggingface.co/yzd-v/DWPose/resolve/main/dw-ll_ucoco_384.onnx" || goto :fail
call :get "models\ControlNet\noob-depth.safetensors" "https://huggingface.co/Eugeoter/noob-sdxl-controlnet-depth_midas-v1-1/resolve/main/diffusion_pytorch_model.fp16.safetensors" || goto :fail
call :get "models\ControlNet\noob-tile.safetensors" "https://huggingface.co/Eugeoter/noob-sdxl-controlnet-tile/resolve/main/diffusion_pytorch_model.fp16.safetensors" || goto :fail
call :get "models\ControlNet\noob-lineart-anime.safetensors" "https://huggingface.co/Eugeoter/noob-sdxl-controlnet-lineart_anime/resolve/main/diffusion_pytorch_model.fp16.safetensors" || goto :fail
call :get "models\ControlNet\noob-canny.safetensors" "https://huggingface.co/Eugeoter/noob-sdxl-controlnet-canny/resolve/main/diffusion_pytorch_model.fp16.safetensors" || goto :fail

echo.
echo Listo. Reinicia el servidor para que Studio vea los modelos.
pause
exit /b 0

REM :get <destino> <url> - descarga a <destino>.part y renombra al terminar
:get
if exist "%~1" (
    echo   ya existe: %~1
    exit /b 0
)
echo.
echo   descargando %~1 ...
curl -fL --retry 3 -C - -o "%~1.part" "%~2"
if errorlevel 1 (
    echo   ERROR al descargar %~2
    exit /b 1
)
move /y "%~1.part" "%~1" >nul
exit /b 0

:fail
echo.
echo Fallo la descarga. Revisa la conexion y vuelve a ejecutar (continua donde quedo).
pause
exit /b 1

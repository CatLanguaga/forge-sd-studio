@echo off
REM ---------------------------------------------------------------------------
REM SD Studio launcher.
REM Starts the WebUI this extension is installed in (Forge Neo or reForge) through
REM its own webui-user.bat, and opens http://127.0.0.1:%PORT%/studio/ once the
REM server answers.
REM
REM Requirements: webui-user.bat must include --api (Studio uses /sdapi/v1/*)
REM and, if not 7860, the same --port as PORT below.
REM Closing this window (or Ctrl+C) stops the server.
REM ---------------------------------------------------------------------------

REM Port the WebUI listens on (Forge Neo setup here: 7861; reForge default: 7860)
set PORT=7861

REM extensions\sd-studio -> WebUI root
cd /d "%~dp0..\.."

REM Wait in background until the port accepts connections, then open Studio in the browser
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "while($true){try{$c=New-Object Net.Sockets.TcpClient('127.0.0.1',%PORT%);$c.Close();break}catch{Start-Sleep 2}}; Start-Sleep 3; Start-Process 'http://127.0.0.1:%PORT%/studio/'"

call webui-user.bat

# Start GridLab 3D locally: FastAPI on :8000 and Vite on :5173. Works offline after setup.
# First-time setup:
#   py -3.13 -m venv backend\.venv ; backend\.venv\Scripts\pip install -r backend\requirements.txt
#   npm --prefix frontend ci
$root = Split-Path -Parent $PSScriptRoot
Start-Process -NoNewWindow -FilePath "$root\backend\.venv\Scripts\python.exe" -ArgumentList "-m","uvicorn","app.main:app","--app-dir","$root\backend","--port","8000"
Set-Location "$root\frontend"
npm run dev

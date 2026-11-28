# Build VertexAIRouter.exe (one file, windowed) from this checkout.
#   powershell -ExecutionPolicy Bypass -File windows\build.ps1
# Output: dist\VertexAIRouter.exe. Uses the repo's .venv (uv) and installs PyInstaller into it.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$py = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path $py)) { throw "No .venv found. Create it first: uv venv --python 3.12; uv pip install -r requirements.txt" }

uv pip install --python $py -q -r requirements.txt -r windows\requirements-build.txt
if ($LASTEXITCODE -ne 0) { throw "dependency install failed" }

$ico = Join-Path $root 'windows\app.ico'
& $py -m PyInstaller --noconfirm --clean --onefile --windowed `
    --name VertexAIRouter `
    --icon $ico `
    --paths $root --paths (Join-Path $root 'linux') `
    --hidden-import main --hidden-import vertex_router_config `
    --hidden-import pystray._win32 `
    --collect-submodules uvicorn `
    --collect-submodules google.genai `
    --add-data "$ico;windows" `
    --distpath (Join-Path $root 'dist') --workpath (Join-Path $root 'build\pyinstaller') --specpath (Join-Path $root 'build') `
    (Join-Path $root 'windows\vertex_router_app.py')
if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed" }

$exe = Join-Path $root 'dist\VertexAIRouter.exe'
"built $exe ({0:N1} MB)" -f ((Get-Item $exe).Length / 1MB)

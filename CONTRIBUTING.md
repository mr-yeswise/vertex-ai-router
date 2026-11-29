# Contributing

Bug reports and pull requests are welcome. This file covers the local loop and what CI
expects; [`CODEBASE.md`](CODEBASE.md) explains where a change belongs.

## Setup

```bash
git clone https://github.com/mr-yeswise/vertex-ai-router
cd vertex-ai-router
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -r requirements.txt
# Windows: uv pip install --python .venv/Scripts/python.exe -r requirements.txt
```

Optional extras: `uv pip install --python .venv/bin/python -r windows/requirements-build.txt`
for the PyInstaller build, `npm install` at the repository root for Router Studio.

You do not need a Google Cloud project to work on the router: every test runs offline
against fakes.

## Tests

CI runs the offline Python suite, SVG XML checks, Studio Node/Frontend checks, and the Windows exe build; run the same checks locally before opening a PR:

```bash
.venv/bin/python -m py_compile $(git ls-files '*.py')   # CI compiles every tracked .py file
.venv/bin/python test_upstream_errors.py                # retries, status mapping, stream errors, security
.venv/bin/python linux/tests/test_linux_app.py          # Linux app config, permissions, service
.venv/bin/python -c "import glob, xml.etree.ElementTree as ET; [ET.parse(f) for f in glob.glob('docs/assets/**/*.svg', recursive=True)]"

npm ci
node --check backend/server.js && node --check frontend/vertex-ai-proxy-interceptor.js
node backend/test_proxy.mjs
npm run build --prefix frontend
```

There is no pytest and no linter. The test scripts assert and exit non-zero on failure, so
a passing run prints its checks and returns 0. To try the router by hand you need real
credentials — see [README](README.md#configure).

## Scope of a change

- **`main.py` is the product.** Changes to the OpenAI surface belong there, together with a
  case in `test_upstream_errors.py` when they touch error handling.
- **Gemini-only is a policy, not a gap.** Partner Model Garden models and custom endpoints
  are rejected on purpose (`400 model_not_allowed`); do not add passthrough without
  opening an issue first.
- **Desktop apps build their own environment.** `linux/install.sh` and `windows/build.ps1`
  copy `main.py`; they do not share code with `install_and_run.py`.
- **`frontend/`, `backend/` are optional tooling** and the Express proxy is experimental.
  Keep them working, but the router must never depend on them.
- **Never commit** `.env`, a project id, a key or a service-account JSON file. `.env.example`
  is the place for documented settings.

## Pull requests

1. Branch from `main`, keep the change focused, and describe what it fixes.
2. Update the docs the change touches: `README.md` for user-facing behaviour,
   `CODEBASE.md` for structure, `.env.example` for any new setting.
3. Make sure `git ls-files '*.py' | xargs .venv/bin/python -m py_compile`,
   `test_upstream_errors.py` and `linux/tests/test_linux_app.py` all pass.
4. Wait for CI. `.github/workflows/ci.yml` compiles and tests on Ubuntu, builds
   `VertexAIRouter.exe` on Windows, and only releases from `main`, so a PR gets an artifact,
   not a release.

Commit messages: one line in the imperative mood, plus a body when the reason is not
obvious.

## Reporting bugs

Include the router version (`/docs` shows the FastAPI app version), your OS and Python
version, the exact request and response (redact the bearer key), the relevant log lines,
and whether you ran the bootstrapper, a checkout, or a desktop app. Security issues go to
[`SECURITY.md`](SECURITY.md) instead of the public tracker.

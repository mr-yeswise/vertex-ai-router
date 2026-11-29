#!/usr/bin/env python3
"""Install and optionally run the Vertex AI <-> OpenAI router from GitHub.

Downloads the latest ``main``, creates ``.venv``, installs ``requirements.txt``,
prepares ``.env`` and tells you which values to fill in::

    python install_and_run.py                  # install into ./vertex-ai-router
    python install_and_run.py --dir ~/router   # custom install dir
    python install_and_run.py --run            # install, then start uvicorn

Stdlib only, Python 3.10+, Windows / Linux / macOS.
"""

import argparse
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

DEFAULT_REPO = "mr-yeswise/vertex-ai-router"
# Values shipped in .env.example: never treat them as real configuration.
PLACEHOLDERS = {"", "your-gcp-project-id", "CHANGE_ME_to_a_random_key_min_24_chars"}
MIN_KEY_LEN = 24


def log(message: str) -> None:
    print(f"[install] {message}", flush=True)


def fail(message: str) -> None:
    sys.exit(f"\n[install] ERROR: {message}")


def run(cmd: list[str], cwd: Path | None = None) -> None:
    log("run: " + " ".join(cmd))
    try:
        code = subprocess.run(cmd, cwd=str(cwd) if cwd else None).returncode
    except OSError as exc:
        fail(f"cannot run {cmd[0]}: {exc}")
    if code:
        fail(f"command failed ({code}): {' '.join(cmd)}")


def fetch(repo: str, dest: Path) -> None:
    """Put the latest main of ``repo`` into ``dest`` (git when available, else the zip)."""
    git = shutil.which("git")
    if git and (dest / ".git").is_dir():
        log(f"updating existing clone in {dest} (git pull --ff-only)")
        run([git, "-C", str(dest), "pull", "--ff-only"])
        return
    if all((dest / n).is_file() for n in ("main.py", "requirements.txt", ".env.example")):
        log(f"{dest} already holds the router - using it as is")
        return
    if dest.exists() and any(dest.iterdir()):
        fail(f"{dest} exists, is not empty and does not look like the router; choose another --dir")
    if git:
        log(f"cloning https://github.com/{repo}.git (depth 1)")
        run([git, "clone", "--depth", "1", f"https://github.com/{repo}.git", str(dest)])
        return
    url = f"https://github.com/{repo}/archive/refs/heads/main.zip"
    log(f"git not found - downloading {url}")
    with tempfile.TemporaryDirectory() as tmp:
        archive = Path(tmp) / "main.zip"
        try:
            urllib.request.urlretrieve(url, archive)
        except OSError as exc:
            fail(f"download failed: {exc}")
        with zipfile.ZipFile(archive) as zf:
            tmp_root = Path(tmp).resolve()
            for member in zf.infolist():
                target = (tmp_root / member.filename).resolve()
                if not target.is_relative_to(tmp_root):
                    fail(f"unsafe path in downloaded archive: {member.filename}")
            zf.extractall(tmp_root)
        roots = [p for p in Path(tmp).iterdir() if p.is_dir()]
        if not roots:
            fail("downloaded archive is empty")
        dest.mkdir(parents=True, exist_ok=True)
        for item in roots[0].iterdir():
            target = dest / item.name
            if item.is_dir():
                shutil.copytree(item, target, dirs_exist_ok=True)
            else:
                shutil.copy2(item, target)


def install_deps(dest: Path) -> Path:
    python = dest / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    uv = shutil.which("uv")
    if not python.exists():
        if uv:
            log("creating .venv with uv")
            run([uv, "venv", str(dest / ".venv")])
        else:
            log("creating .venv with python -m venv")
            run([sys.executable, "-m", "venv", str(dest / ".venv")])
    if not python.exists():
        fail(f"no interpreter at {python} after creating the virtualenv")
    requirements = dest / "requirements.txt"
    if not requirements.is_file():
        fail(f"{requirements} is missing from the download")
    log("installing requirements.txt")
    if uv:
        run([uv, "pip", "install", "--python", str(python), "-r", str(requirements)])
    else:
        run([str(python), "-m", "pip", "install", "--upgrade", "pip", "--quiet"])
        run([str(python), "-m", "pip", "install", "-r", str(requirements)])
    return python


def read_env(env_file: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            name, _, value = line.partition("=")
            values[name.strip()] = value.strip().strip('"').strip("'")
    return values


def secure_env_file(env_file: Path) -> None:
    if os.name != "nt":
        os.chmod(env_file, 0o600)


def write_env_value(env_file: Path, name: str, value: str) -> None:
    lines = env_file.read_text(encoding="utf-8").splitlines()
    for index, line in enumerate(lines):
        if line.strip().startswith(f"{name}="):
            lines[index] = f"{name}={value}"
            break
    env_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
    secure_env_file(env_file)


def prepare_env(dest: Path) -> dict[str, str]:
    env_file = dest / ".env"
    if env_file.is_file():
        log(f"{env_file} already exists - leaving it untouched")
    elif (dest / ".env.example").is_file():
        shutil.copyfile(dest / ".env.example", env_file)
        secure_env_file(env_file)
        log(f"created {env_file} from .env.example")
    else:
        fail("no .env.example in the download; cannot create .env")
    values = read_env(env_file)
    if values.get("PROXY_API_KEY", "") in PLACEHOLDERS:
        write_env_value(env_file, "PROXY_API_KEY", secrets.token_urlsafe(32))
        values["PROXY_API_KEY"] = "generated"
        log(f"wrote a random PROXY_API_KEY into {env_file} (the value is not printed)")
    return values


def check_required(env_file: Path, values: dict[str, str]) -> None:
    problems = []
    if values.get("GCP_PROJECT_ID", "") in PLACEHOLDERS:
        problems.append("GCP_PROJECT_ID is not set")
    key = values.get("PROXY_API_KEY", "")
    if key in PLACEHOLDERS or (key != "generated" and len(key) < MIN_KEY_LEN):
        problems.append(f"PROXY_API_KEY is not set or shorter than {MIN_KEY_LEN} characters")
    if problems:
        fail(
            "cannot continue yet:\n  - " + "\n  - ".join(problems)
            + f"\n\nEdit {env_file} and set:\n"
            "  GCP_PROJECT_ID   your Google Cloud project id\n"
            "  PROXY_API_KEY    a random key of at least 24 characters\n\n"
            "Credentials: run `gcloud auth application-default login` first, or point\n"
            "GOOGLE_APPLICATION_CREDENTIALS at a service-account JSON key.\n"
            "Then run this script again."
        )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Install the Vertex AI <-> OpenAI router from the latest GitHub main.",
        epilog=f"Repo default: {DEFAULT_REPO} (override: --repo or VERTEX_ROUTER_REPO).",
    )
    parser.add_argument(
        "--repo",
        default=os.environ.get("VERTEX_ROUTER_REPO", DEFAULT_REPO),
        help="GitHub repository as owner/name (default: %(default)s)",
    )
    parser.add_argument("--dir", default="./vertex-ai-router",
                        help="install directory (default: %(default)s)")
    parser.add_argument("--run", action="store_true", help="start uvicorn after installing")
    args = parser.parse_args()

    dest = Path(args.dir).expanduser().resolve()
    log(f"install directory: {dest}")

    fetch(args.repo, dest)
    python = install_deps(dest)
    values = prepare_env(dest)
    check_required(dest / ".env", values)

    port = values.get("ROUTER_PORT") or "8000"
    log(f"installed. Start it with: {python} -m uvicorn main:app --host 127.0.0.1 --port {port}")
    if args.run:
        log(f"starting the router on http://127.0.0.1:{port}")
        run([str(python), "-m", "uvicorn", "main:app", "--host", "127.0.0.1",
             "--port", port], cwd=dest)
    return 0


if __name__ == "__main__":
    sys.exit(main())

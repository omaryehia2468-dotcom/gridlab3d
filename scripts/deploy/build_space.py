"""Assemble the Hugging Face Space for GridLab 3D in deploy/hf-space (git-ignored).

Usage: backend/.venv/Scripts/python.exe scripts/deploy/build_space.py [--no-build]
Builds the frontend (npm run build, unless --no-build) and copies into deploy/hf-space:
  Dockerfile, README.md, requirements.txt, .gitattributes  (from scripts/deploy/space)
  backend/app                                              (the solver and API; no tests)
  static/                                                  (frontend/dist)
Only the app goes into the Space: no docs, report, references/ or tests. An existing deploy/hf-space/.git is kept,
so the folder can be committed and pushed again after each rebuild.
"""
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "deploy" / "hf-space"
SPACE = ROOT / "scripts" / "deploy" / "space"
SKIP = shutil.ignore_patterns("__pycache__", "*.pyc")

if "--no-build" not in sys.argv:
    subprocess.run("npm run build", cwd=ROOT / "frontend", shell=True, check=True)
dist = ROOT / "frontend" / "dist"
if not (dist / "index.html").is_file():
    sys.exit("frontend/dist/index.html is missing: run without --no-build")

OUT.mkdir(parents=True, exist_ok=True)
for p in OUT.iterdir():
    if p.name != ".git":
        shutil.rmtree(p) if p.is_dir() else p.unlink()
for f in SPACE.iterdir():
    shutil.copy2(f, OUT / f.name)
shutil.copytree(ROOT / "backend" / "app", OUT / "backend" / "app", ignore=SKIP)
shutil.copytree(dist, OUT / "static")
n = sum(1 for p in OUT.rglob("*") if p.is_file() and ".git" not in p.parts)
mb = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file() and ".git" not in p.parts) / 1e6
print(f"{OUT}: {n} files, {mb:.1f} MB")

"""Assemble the Vercel project for GridLab 3D in deploy/vercel (git-ignored).

Usage: backend/.venv/Scripts/python.exe scripts/deploy/build_vercel.py [--no-build]
Builds the frontend (npm run build, unless --no-build) and copies into deploy/vercel:
  app/              the solver and API (backend/app; Vercel finds the FastAPI `app` in app/main.py)
  public/           the built site (frontend/dist), served by Vercel's CDN; /api goes to the Python function
  requirements.txt  runtime packages only (scripts/deploy/space/requirements.txt, without uvicorn)
  .python-version   3.12, as in development
Only the app goes in: no docs, report, references/ or tests. An existing deploy/vercel/.vercel (the project link
the Vercel CLI writes) is kept, so later deploys go to the same project.
"""
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "deploy" / "vercel"
SKIP = shutil.ignore_patterns("__pycache__", "*.pyc")

if "--no-build" not in sys.argv:
    subprocess.run("npm run build", cwd=ROOT / "frontend", shell=True, check=True)
dist = ROOT / "frontend" / "dist"
if not (dist / "index.html").is_file():
    sys.exit("frontend/dist/index.html is missing: run without --no-build")

OUT.mkdir(parents=True, exist_ok=True)
for p in OUT.iterdir():
    if p.name != ".vercel":
        shutil.rmtree(p) if p.is_dir() else p.unlink()
shutil.copytree(ROOT / "backend" / "app", OUT / "app", ignore=SKIP)
shutil.copytree(dist, OUT / "public")
reqs = (ROOT / "scripts" / "deploy" / "space" / "requirements.txt").read_text(encoding="utf-8").splitlines()
(OUT / "requirements.txt").write_text("\n".join(r for r in reqs if not r.startswith("uvicorn")) + "\n", encoding="utf-8")
(OUT / ".python-version").write_text("3.12\n", encoding="utf-8")
n = sum(1 for p in OUT.rglob("*") if p.is_file() and ".vercel" not in p.parts)
mb = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file() and ".vercel" not in p.parts) / 1e6
print(f"{OUT}: {n} files, {mb:.1f} MB")

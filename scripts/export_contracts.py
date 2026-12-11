"""Export the backend's OpenAPI schema and the visible scenario presets for the frontend.

Single source of truth stays in backend/app; the frontend only reads these generated files.
Run: backend/.venv/Scripts/python scripts/export_contracts.py
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.main import app  # noqa: E402
from app.scenarios import ADVANCED, FUNDAMENTALS  # noqa: E402

(ROOT / "docs/api/openapi.json").write_text(json.dumps(app.openapi(), indent=2), encoding="utf-8")
presets = [s.model_dump(mode="json") for s in FUNDAMENTALS + ADVANCED]
out = ROOT / "frontend/src/data/presets.generated.json"
out.write_text(json.dumps({"_generated_by": "scripts/export_contracts.py", "presets": presets}, indent=2), encoding="utf-8")
print("wrote openapi.json and", out.name, "with", [p["id"] for p in presets])

# GridLab 3D

An interactive 3D laboratory for **load frequency control (LFC)** and the **automatic voltage regulator (AVR)** of a steam power station.

**Live app:** https://gridlab3d.vercel.app (opens in Edge or Chrome, nothing to install)

Students operate a 3D power station, apply a load step and watch the frequency, the governors, the tie line and the
voltage loop respond, next to the block diagram and the response graphs. Every number on screen (frequencies, poles,
Routh arrays, root loci, settling times, step-by-step calculations) comes from one Python solver; the browser computes
nothing.

- **Fundamentals:** isolated station, several units in parallel, droop, load damping, AVR.
- **Advanced:** AGC, two interconnected areas, tie line, area control error with frequency bias.
- **Generator trip and blackout:** trip a unit mid-run and watch under-frequency relays shed load (the 3D loads go dark) or, with shedding off, the area black out (preset S-TRIP; protection settings illustrative).
- **Lab steps:** 01 Setup → 02 Run → 03 Analysis → 04 Learn (worked examples explained step by step, solver-checked challenges).
- Labelled honestly in the app: the AVR model is provisional, AGC gains are illustrative, and the tie-line transient convention is unverified.

ELEN536 Team Project 2 · Omar Al Asswad, Jean Abi Hanna · Instructor: Dr. Mohammad Khaldi

## Run it locally

Needs Python 3.13 and Node 24. From this folder, in PowerShell:

```powershell
py -3.13 -m venv backend\.venv
backend\.venv\Scripts\python -m pip install -r backend\requirements.txt
npm --prefix frontend install
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
```

Then open http://127.0.0.1:5173 (API on port 8000, app on port 5173).

## Tests

| Check | Command | Result |
|---|---|---|
| Backend tests | `cd backend; .venv\Scripts\python -m pytest -q` | 128 passed |
| Independent targets (SymPy, does not import the solver) | `backend\.venv\Scripts\python scripts\verify_class_exercises.py` | 43/43 |
| End-to-end, headless Microsoft Edge (servers running) | `node scripts\e2e_smoke.mjs` | 20/20 |
| MATLAB cross-check (Control System Toolbox) | `backend\.venv\Scripts\python scripts\export_matlab_reference.py`, then run `matlab/gridlab_verify.m` in MATLAB | 105/105 agree |

The MATLAB script rebuilds every preset from its block diagram (`tf`, `connect`, `lsim`) and compares poles, steady states, nadirs, the critical gain and every simulated curve with the solver and with the course values. It writes `matlab/results/` (comparison table, log and one figure per preset).

## Layout

| Folder | Contents |
|---|---|
| `backend/app` | FastAPI solver: state-space model, exact zero-order-hold simulation, poles, Routh–Hurwitz, root locus, steady state, step-by-step calculations, presets, challenges |
| `backend/tests` | pytest suite and the independent targets |
| `frontend/src` | React + TypeScript app, 3D station (three.js / React Three Fiber), block diagrams, charts, KaTeX |
| `frontend/public/media` | Intro video and the nine explainer videos |
| `scripts` | Dev launcher, end-to-end tests, independent verification, deployment build (`deploy/build_vercel.py`) |
| `matlab` | MATLAB verification script and its latest results |
| `docs/api/openapi.json` | API contract; `npm --prefix frontend run gen:api` regenerates the TypeScript types from it |

## Deploying

```powershell
backend\.venv\Scripts\python.exe scripts\deploy\build_vercel.py
cd deploy\vercel; npx vercel@latest deploy --prod --yes --name gridlab3d
```

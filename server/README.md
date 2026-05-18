# FakeCity PRT Backend (FastAPI + pyprt)

This service executes CityEngine CGA rule packages (RPK) via pyprt and exports GLB for the frontend to load.

## Quickstart (Windows PowerShell)

```powershell
# From project root
cd server
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -U pip
pip install -r requirements.txt

# Put some .rpk files into server/assets/rpk
# e.g. copy from Esri pyprt-examples repo or CityEngine example data

uvicorn app:app --host 127.0.0.1 --port 8000 --reload
```

Then the API is available at:
- List RPK: GET http://127.0.0.1:8000/rpk
- Generate GLB: POST http://127.0.0.1:8000/generate
- Download GLB: GET http://127.0.0.1:8000/assets/{jobId}.glb

## Request payload example

```json
{
  "footprint": [[0,0],[30,0],[30,20],[0,20]],
  "rpkId": "building_shell.rpk",
  "startRule": "Lot",
  "attrs": {"height": 18},
  "seed": 1,
  "encoderOptions": {"binary": true, "embedTextures": true},
  "origin": {"lon": 116.391, "lat": 39.907, "h": 0}
}
```

## Notes
- pyprt wheels contain the necessary PRT runtime; no separate C++ SDK install is required.
- Only whitelisted RPK in `assets/rpk` are allowed.
- Initial MVP supports simple polygons without holes; extend `app.py` if you need holes/multipolygons.

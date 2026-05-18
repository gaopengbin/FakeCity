# FakeCity PRT Backend (FastAPI + pyprt)

This service executes CityEngine CGA rule packages (RPK) via pyprt and exports GLB for the frontend to load.

## Python 版本要求（重要）

**pyprt 仅发布 Python 3.10 / 3.11 / 3.12 的 wheel**，且 Esri PRT 二进制依赖 MSVC 运行时。
本仓库已自带 `server/.venv312`（Python 3.12.10 + pyprt）。**请直接使用它，不要用 `.venv`**——
`.venv` 是 Python 3.14 环境，pyprt 无对应 wheel，启动后所有 `/generate` 都会返回 500
`{"detail":"pyprt not available: No module named 'pyprt'"}`。

## Quickstart (Windows PowerShell)

```powershell
# From project root —— 推荐：直接用已配置的 venv312
cd server
.\.venv312\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
```

如果要从零搭建：

```powershell
cd server
py -3.12 -m venv .venv312       # 必须 3.12（或 3.10/3.11），不要用 3.13/3.14
.\.venv312\Scripts\Activate.ps1
pip install -U pip
pip install -r requirements.txt

# Put some .rpk files into server/assets/rpk
# e.g. copy from Esri pyprt-examples repo or CityEngine example data

python -m uvicorn app:app --host 127.0.0.1 --port 8000 --reload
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

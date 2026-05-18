from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from typing import Any, Dict, List, Optional, Union
import hashlib
import json
import os
import math
import tempfile
import uuid
import sys

# Fix PROJ_LIB path for GDAL - must be set before importing osgeo
_venv_proj_data = os.path.join(sys.prefix, "Lib", "site-packages", "osgeo", "data", "proj")
if os.path.isdir(_venv_proj_data):
    os.environ["PROJ_LIB"] = _venv_proj_data

try:
    import pyprt  # type: ignore
    _IMPORT_ERR = None
except Exception as e:  # pylint: disable=broad-except
    pyprt = None
    _IMPORT_ERR = str(e)

APP_ROOT = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.join(APP_ROOT, "assets")
RPK_DIR = os.path.join(ASSETS_DIR, "rpk")
CACHE_DIR = os.path.join(APP_ROOT, "cache")
os.makedirs(RPK_DIR, exist_ok=True)
os.makedirs(CACHE_DIR, exist_ok=True)

# 取消标志
_cancel_flag = False

app = FastAPI(title="FakeCity PRT GLB Service", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/assets", StaticFiles(directory=CACHE_DIR), name="assets")


class Origin(BaseModel):
    lon: float
    lat: float
    h: float = 0.0

class GenerateReq(BaseModel):
    footprint: List[List[float]] = Field(..., description="List of [x,y] in meters, CCW")
    rpkId: str = Field(..., description="File name under assets/rpk, e.g. building_shell.rpk")
    startRule: str = "Lot"
    attrs: Dict[str, Union[str, float, bool]] = {}  # CGA attrs can be string, float, or bool
    seed: int = 1
    encoderOptions: Dict[str, object] = {"binary": True, "embedTextures": True}
    origin: Optional[Origin] = None
    flipZ: bool = False  # if true, map footprint as (x,0,-y) to flip vertical orientation
    frontEdgeIndex: int = -1  # -1 = auto-detect (longest edge), 0+ = specific edge index

class GenerateResp(BaseModel):
    jobId: str
    glbUrl: str
    origin: Optional[Origin]
    cached: bool = False

# ===== Road preprocessing request/response =====
class RoadPath(BaseModel):
    # If useLonLat is True (default), coords are [lon,lat]; otherwise coords are local [x,y] meters
    coords: List[List[float]]
    width: float = 12.0
    useLonLat: bool = True

class GenerateRoadsReq(BaseModel):
    paths: List[RoadPath]
    rpkId: str = ""  # empty = skip CGA, use simple mode
    startRule: str = "Street"
    uvRepeatM: float = 4.0
    zLift: float = 0.05
    origin: Optional[Origin] = None  # used when paths.useLonLat = True
    encoderOptions: Dict[str, object] = {"binary": True, "embedTextures": True}
    simpleMode: bool = False  # True = bypass CGA, generate simple GLB directly
    # CGA attributes for road generation
    inputLanes: int = 2
    inputLaneWidth: float = 3.5

class RoadTransform(BaseModel):
    """Transform info for positioning canonical road geometry in world space."""
    x: float  # translation X (start point)
    z: float  # translation Z (start point in Y-up coords)
    angle: float  # rotation angle around Y axis in radians

class GenerateRoadsResp(BaseModel):
    jobId: str
    glbUrls: List[str]
    transforms: List[RoadTransform] = []  # transform for each GLB
    origin: Optional[Origin]
    cached: bool = False


def compute_cache_key(req: GenerateReq) -> str:
    """Compute a stable hash key from request parameters."""
    # Normalize footprint to consistent precision
    fp_norm = [[round(x, 6), round(y, 6)] for x, y in req.footprint]
    key_data = {
        "footprint": fp_norm,
        "rpkId": req.rpkId,
        "startRule": req.startRule,
        "attrs": dict(sorted((req.attrs or {}).items())),
        "seed": req.seed,
        "encoderOptions": dict(sorted((req.encoderOptions or {}).items(), key=lambda x: str(x[0]))),
        "frontEdgeIndex": req.frontEdgeIndex,
    }
    key_json = json.dumps(key_data, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(key_json.encode()).hexdigest()[:16]


def compute_roads_cache_key(req: GenerateRoadsReq) -> str:
    """Compute hash key for a roads network request."""
    norm_paths = []
    for p in req.paths:
        coords = [[round(c[0], 4), round(c[1], 4)] for c in p.coords]
        norm_paths.append({"coords": coords, "width": round(p.width, 3), "useLonLat": bool(p.useLonLat)})
    key_data = {
        "paths": norm_paths,
        "rpkId": req.rpkId,
        "startRule": req.startRule,
        "uvRepeatM": round(req.uvRepeatM, 3),
        "zLift": round(req.zLift, 3),
        "origin": req.origin.model_dump() if req.origin else None,
        "encoderOptions": dict(sorted((req.encoderOptions or {}).items(), key=lambda x: str(x[0]))),
    }
    key_json = json.dumps(key_data, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(key_json.encode()).hexdigest()[:16]


@app.post("/cancel")
def cancel_generation():
    """Set cancel flag to stop subsequent generation requests."""
    global _cancel_flag
    _cancel_flag = True
    return {"cancelled": True}


@app.post("/resume")
def resume_generation():
    """Clear cancel flag to allow generation."""
    global _cancel_flag
    _cancel_flag = False
    return {"resumed": True}


@app.get("/status")
def get_status():
    """Get current generation status."""
    return {"cancelled": _cancel_flag}


@app.get("/rpk")
def list_rpk():
    if not os.path.isdir(RPK_DIR):
        return []
    out = []
    for fn in os.listdir(RPK_DIR):
        if fn.lower().endswith(".rpk"):
            out.append({"id": fn, "name": fn})
    return out


@app.get("/rpk/{rpk_id}/info")
def get_rpk_info(rpk_id: str):
    """Get detailed info about an RPK: rules, attributes, annotations, etc."""
    if pyprt is None:
        raise HTTPException(status_code=500, detail=f"pyprt not available: {_IMPORT_ERR}")
    
    rpk_path = os.path.join(RPK_DIR, rpk_id)
    if not os.path.isfile(rpk_path):
        raise HTTPException(status_code=404, detail=f"RPK not found: {rpk_id}")
    
    try:
        # Get attributes info from RPK using pyprt.get_rpk_attributes_info()
        # Returns dict with attribute names, types, and annotations
        attr_info = pyprt.get_rpk_attributes_info(rpk_path)
        
        result = {
            "rpkId": rpk_id,
            "attributes": attr_info,  # Full attribute info dict
        }
        
        return result
    except Exception as e:
        # Return error info if extraction fails
        return {
            "rpkId": rpk_id,
            "error": str(e),
            "attributes": {}
        }


@app.get("/rpk/{rpk_id}/assets")
def get_rpk_assets(rpk_id: str):
    """List all assets (textures, obj files, etc.) inside an RPK.
    
    RPK files are 7z archives containing CGA rules and supplementary assets.
    This endpoint reads the archive listing (without extracting) and returns it.
    """
    import py7zr
    
    rpk_path = os.path.join(RPK_DIR, rpk_id)
    if not os.path.isfile(rpk_path):
        raise HTTPException(status_code=404, detail=f"RPK not found: {rpk_id}")
    
    try:
        assets = {
            "textures": [],
            "models": [],
            "rules": [],
            "other": [],
        }
        
        # Texture file extensions
        texture_exts = {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".tga", ".dds"}
        # 3D model file extensions
        model_exts = {".obj", ".dae", ".fbx", ".3ds"}
        # Rule file extensions
        rule_exts = {".cga", ".cgb"}
        
        with py7zr.SevenZipFile(rpk_path, 'r') as archive:
            for info in archive.list():
                if info.is_directory:
                    continue
                
                name = info.filename
                ext = os.path.splitext(name)[1].lower()
                size = info.uncompressed or 0
                
                entry = {
                    "path": name,
                    "size": size,
                }
                
                if ext in texture_exts:
                    assets["textures"].append(entry)
                elif ext in model_exts:
                    assets["models"].append(entry)
                elif ext in rule_exts:
                    assets["rules"].append(entry)
                else:
                    assets["other"].append(entry)
        
        # Sort each category by path
        for cat in assets:
            assets[cat].sort(key=lambda x: x["path"])
        
        return {
            "rpkId": rpk_id,
            "assets": assets,
            "summary": {
                "textures": len(assets["textures"]),
                "models": len(assets["models"]),
                "rules": len(assets["rules"]),
                "other": len(assets["other"]),
            }
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to read RPK: {e}")


# Asset cache directory
ASSET_CACHE_DIR = os.path.join(CACHE_DIR, "rpk_assets")
os.makedirs(ASSET_CACHE_DIR, exist_ok=True)


def parse_cga_attrs(cga_content: str) -> list:
    """Parse attr definitions from CGA source code."""
    import re
    lines = cga_content.split('\n')
    attrs = []
    current_annotations = []
    
    for line in lines:
        stripped = line.strip()
        if stripped.startswith('@'):
            current_annotations.append(stripped)
        elif stripped.startswith('attr '):
            match = re.match(r'attr\s+(\w+)\s*=\s*(.+)', stripped)
            if match:
                name = match.group(1)
                default_val = match.group(2).strip()
                parsed_ann = parse_cga_annotations(current_annotations)
                attrs.append({
                    'name': name,
                    'default': default_val,
                    **parsed_ann
                })
            current_annotations = []
        elif stripped and not stripped.startswith('//'):
            current_annotations = []
    return attrs


def parse_cga_annotations(annotations: list) -> dict:
    """Parse CGA annotations into structured data."""
    import re
    result = {
        'group': None,
        'description': None,
        'range': None,
        'order': None,
        'color': False,
        'file': False,
    }
    
    for ann in annotations:
        match = re.match(r'@Group\s*\(\s*"([^"]+)"\s*\)', ann)
        if match:
            result['group'] = match.group(1)
            continue
        
        match = re.match(r'@Order\s*\(\s*(\d+)\s*\)', ann)
        if match:
            result['order'] = int(match.group(1))
            continue
        
        match = re.match(r'@Range\s*\((.+)\)', ann)
        if match:
            range_content = match.group(1)
            if '"' in range_content:
                options = re.findall(r'"([^"]+)"', range_content)
                result['range'] = {'type': 'enum', 'options': options}
            else:
                min_match = re.search(r'min\s*=\s*([\d.]+)', range_content)
                max_match = re.search(r'max\s*=\s*([\d.]+)', range_content)
                if min_match and max_match:
                    result['range'] = {
                        'type': 'number',
                        'min': float(min_match.group(1)),
                        'max': float(max_match.group(1))
                    }
            continue
        
        match = re.match(r'@Description\s*\(\s*"([^"]+)"\s*\)', ann)
        if match:
            result['description'] = match.group(1)
            continue
        
        if ann.strip() == '@Color':
            result['color'] = True
            continue
        
        if '@File' in ann:
            result['file'] = True
            continue
    
    return result


@app.get("/rpk/{rpk_id}/params")
def get_rpk_params(rpk_id: str):
    """Extract all attr definitions from CGA source files in the RPK.
    
    Returns structured parameter info parsed from the CGA source code.
    """
    import py7zr
    import tempfile
    
    rpk_path = os.path.join(RPK_DIR, rpk_id)
    if not os.path.isfile(rpk_path):
        raise HTTPException(status_code=404, detail=f"RPK not found: {rpk_id}")
    
    try:
        all_attrs = []
        
        with py7zr.SevenZipFile(rpk_path, 'r') as archive:
            cga_files = [f.filename for f in archive.list() if f.filename.endswith('.cga')]
            
            if not cga_files:
                return {"rpkId": rpk_id, "params": [], "groups": {}}
            
            with tempfile.TemporaryDirectory() as tmpdir:
                archive.extract(tmpdir, cga_files)
                
                for cga_file in cga_files:
                    cga_path = os.path.join(tmpdir, cga_file)
                    if os.path.exists(cga_path):
                        with open(cga_path, 'r', encoding='utf-8', errors='ignore') as f:
                            content = f.read()
                        attrs = parse_cga_attrs(content)
                        for a in attrs:
                            a['source'] = cga_file.split('/')[-1]
                        all_attrs.extend(attrs)
        
        # 去重 (以 name 为键，保留有更多信息的)
        seen = {}
        for a in all_attrs:
            name = a['name']
            if name not in seen:
                seen[name] = a
            else:
                # 如果新的有更多信息，替换
                existing = seen[name]
                if a.get('group') and not existing.get('group'):
                    seen[name] = a
                elif a.get('description') and not existing.get('description'):
                    seen[name] = a
                elif a.get('range') and not existing.get('range'):
                    seen[name] = a
        
        unique_attrs = list(seen.values())
        
        # 按 group 分组
        groups = {}
        for a in unique_attrs:
            # 跳过内部变量 (以 _ 开头)
            if a['name'].startswith('_'):
                continue
            g = a.get('group') or '其他'
            if g not in groups:
                groups[g] = []
            groups[g].append(a)
        
        # 每组按 order 排序
        for g in groups:
            groups[g].sort(key=lambda x: (x.get('order') or 9999, x['name']))
        
        return {
            "rpkId": rpk_id,
            "params": unique_attrs,
            "groups": groups
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to parse CGA: {e}")


def get_asset_cache_path(rpk_id: str, asset_path: str) -> str:
    """Get cached asset file path. Uses hash to avoid path issues."""
    import hashlib
    # Create a unique cache key from rpk_id + asset_path
    cache_key = hashlib.sha256(f"{rpk_id}:{asset_path}".encode()).hexdigest()[:16]
    ext = os.path.splitext(asset_path)[1]
    return os.path.join(ASSET_CACHE_DIR, f"{cache_key}{ext}")


@app.get("/rpk/{rpk_id}/asset/{asset_path:path}")
def get_rpk_asset(rpk_id: str, asset_path: str):
    """Extract and return a single asset file from an RPK.
    
    Uses disk cache to avoid re-extracting the same asset.
    """
    import py7zr
    import tempfile
    from fastapi.responses import FileResponse, Response
    
    rpk_path = os.path.join(RPK_DIR, rpk_id)
    if not os.path.isfile(rpk_path):
        raise HTTPException(status_code=404, detail=f"RPK not found: {rpk_id}")
    
    # Check cache first
    cache_path = get_asset_cache_path(rpk_id, asset_path)
    if os.path.isfile(cache_path):
        # Determine content type
        ext = os.path.splitext(asset_path)[1].lower()
        content_types = {
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".gif": "image/gif",
            ".bmp": "image/bmp",
            ".tga": "image/x-tga",
            ".tif": "image/tiff",
            ".tiff": "image/tiff",
            ".dds": "image/vnd-ms.dds",
            ".obj": "text/plain",
            ".mtl": "text/plain",
            ".cga": "text/plain",
            ".xml": "application/xml",
            ".json": "application/json",
        }
        content_type = content_types.get(ext, "application/octet-stream")
        return FileResponse(
            cache_path,
            media_type=content_type,
            filename=os.path.basename(asset_path),
            headers={"Cache-Control": "public, max-age=31536000"}  # 1 year browser cache
        )
    
    try:
        with py7zr.SevenZipFile(rpk_path, 'r') as archive:
            # Check if file exists
            names = archive.getnames()
            if asset_path not in names:
                raise HTTPException(status_code=404, detail=f"Asset not found: {asset_path}")
            
            # Extract single file to temp directory
            with tempfile.TemporaryDirectory() as tmpdir:
                archive.extract(tmpdir, [asset_path])
                extracted_path = os.path.join(tmpdir, asset_path)
                
                if not os.path.isfile(extracted_path):
                    raise HTTPException(status_code=500, detail="Failed to extract asset")
                
                # Copy to cache
                import shutil
                shutil.copy2(extracted_path, cache_path)
            
            # Determine content type
            ext = os.path.splitext(asset_path)[1].lower()
            content_types = {
                ".png": "image/png",
                ".jpg": "image/jpeg",
                ".jpeg": "image/jpeg",
                ".gif": "image/gif",
                ".bmp": "image/bmp",
                ".tga": "image/x-tga",
                ".tif": "image/tiff",
                ".tiff": "image/tiff",
                ".dds": "image/vnd-ms.dds",
                ".obj": "text/plain",
                ".mtl": "text/plain",
                ".cga": "text/plain",
                ".xml": "application/xml",
                ".json": "application/json",
            }
            content_type = content_types.get(ext, "application/octet-stream")
            
            return FileResponse(
                cache_path,
                media_type=content_type,
                filename=os.path.basename(asset_path),
                headers={"Cache-Control": "public, max-age=31536000"}
            )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to extract asset: {e}")


@app.post("/generate", response_model=GenerateResp)
def generate(req: GenerateReq):
    global _cancel_flag
    
    # 检查取消标志
    if _cancel_flag:
        raise HTTPException(status_code=499, detail="Generation cancelled")
    
    if pyprt is None:
        raise HTTPException(status_code=500, detail=f"pyprt not available: {_IMPORT_ERR}")

    if not req.footprint or len(req.footprint) < 3:
        raise HTTPException(status_code=400, detail="footprint requires at least 3 points")

    rpk_path = os.path.join(RPK_DIR, req.rpkId)
    if not os.path.isfile(rpk_path):
        raise HTTPException(status_code=404, detail=f"RPK not found: {req.rpkId}")

    # Check cache first
    cache_key = compute_cache_key(req)
    cached_glb = os.path.join(CACHE_DIR, f"{cache_key}.glb")
    if os.path.isfile(cached_glb):
        return GenerateResp(
            jobId=cache_key,
            glbUrl=f"/assets/{cache_key}.glb",
            origin=req.origin,
            cached=True,
        )

    # Use CW orientation for correct texture direction
    ring = req.footprint[:]
    def signed_area_xy(r):
        s = 0.0
        n = len(r)
        for i in range(n):
            x1, y1 = r[i]
            x2, y2 = r[(i + 1) % n]
            s += x1 * y2 - x2 * y1
        return 0.5 * s
    # If CCW (area > 0), reverse to make CW
    if len(ring) >= 3 and signed_area_xy(ring) > 0:
        ring.reverse()
    
    # Remove closing point if present (we'll add it back later)
    if len(ring) > 1 and ring[0] == ring[-1]:
        ring = ring[:-1]
    
    # Rotate ring so that the "front" edge becomes the first edge
    # frontEdgeIndex = -1: auto-detect (use longest edge)
    # frontEdgeIndex >= 0: use specific edge index
    if len(ring) >= 3:
        front_idx = req.frontEdgeIndex
        if front_idx < 0:
            # Auto-detect: find the longest edge
            max_len = 0.0
            max_idx = 0
            n = len(ring)
            for i in range(n):
                x1, y1 = ring[i]
                x2, y2 = ring[(i + 1) % n]
                edge_len = math.hypot(x2 - x1, y2 - y1)
                if edge_len > max_len:
                    max_len = edge_len
                    max_idx = i
            front_idx = max_idx
        # Rotate the ring so front_idx becomes index 0
        if front_idx > 0 and front_idx < len(ring):
            ring = ring[front_idx:] + ring[:front_idx]
    
    # Ensure closed
    ring = ring + [ring[0]]
    
    # Triplets (x,y,z)
    verts: List[float] = []
    for x, y in ring:
        # PRT expects initial shapes on XZ plane with Y as up
        z = -float(y) if req.flipZ else float(y)
        verts.extend([float(x), 0.0, z])

    try:
        # Build initial shape (single face)
        ishape = pyprt.InitialShape(verts)
        mg = pyprt.ModelGenerator([ishape])
        enc_id = "com.esri.prt.codecs.GLTFEncoder"
        
        # pyprt outputs to directory with baseName prefix
        enc_opts = {
            "outputPath": CACHE_DIR,
            "baseName": cache_key,
            "coordinateSystem": "ZUp",
        }
        # Merge user encoder options (but preserve our outputPath/baseName)
        for k, v in (req.encoderOptions or {}).items():
            if k not in ("outputPath", "baseName"):
                enc_opts[k] = v

        # Build shape attributes (seed + user attrs)
        shape_attrs = {"seed": int(req.seed)}
        for k, v in (req.attrs or {}).items():
            # pyprt expects float/bool/str; ensure numeric become float
            if isinstance(v, bool) or isinstance(v, str):
                shape_attrs[k] = v
            else:
                shape_attrs[k] = float(v)

        # Generate (exporter writes to directory)
        _ = mg.generate_model([shape_attrs], rpk_path, enc_id, enc_opts)

        # pyprt outputs as {baseName}_0.glb
        out_glb = os.path.join(CACHE_DIR, f"{cache_key}_0.glb")
        # Rename to our expected cache filename
        if os.path.isfile(out_glb) and out_glb != cached_glb:
            os.rename(out_glb, cached_glb)

        if not os.path.isfile(cached_glb):
            raise RuntimeError("GLB not produced; check encoder options and RPK")

        return GenerateResp(
            jobId=cache_key,
            glbUrl=f"/assets/{cache_key}.glb",
            origin=req.origin,
            cached=False,
        )
    except Exception as e:  # pylint: disable=broad-except
        raise HTTPException(status_code=500, detail=f"Generation failed: {e}")


@app.get("/cache/stats")
def cache_stats():
    """Return cache statistics."""
    if not os.path.isdir(CACHE_DIR):
        return {"count": 0, "size_mb": 0}
    files = [f for f in os.listdir(CACHE_DIR) if f.endswith(".glb")]
    total_size = sum(os.path.getsize(os.path.join(CACHE_DIR, f)) for f in files)
    return {
        "count": len(files),
        "size_mb": round(total_size / (1024 * 1024), 2),
    }


@app.delete("/cache")
def clear_cache():
    """Clear all cached GLB files."""
    if not os.path.isdir(CACHE_DIR):
        return {"deleted": 0}
    deleted = 0
    for f in os.listdir(CACHE_DIR):
        if f.endswith(".glb"):
            try:
                os.remove(os.path.join(CACHE_DIR, f))
                deleted += 1
            except OSError:
                pass
    return {"deleted": deleted}


# ===== Utilities for roads preprocessing =====
EARTH_R = 6378137.0


def lonlat_to_local_xy(coords: List[List[float]], origin: Origin) -> List[List[float]]:
    """Convert [lon,lat] to local meters (east,north) using equirectangular approx around origin."""
    lon0 = math.radians(origin.lon)
    lat0 = math.radians(origin.lat)
    cos0 = math.cos(lat0)
    out: List[List[float]] = []
    for lon, lat in coords:
        lr = math.radians(lon)
        br = math.radians(lat)
        x = (lr - lon0) * cos0 * EARTH_R
        y = (br - lat0) * EARTH_R
        out.append([x, y])
    return out

def build_road_vertices(line_xy: List[List[float]], width_m: float, y_lift: float) -> tuple:
    """Create vertices array for a whole polyline as a single straight strip.
    Kept for compatibility but not used for curved roads.
    """
    if len(line_xy) < 2:
        raise ValueError("line requires at least 2 points")
    x0, y0 = line_xy[0]
    x1, y1 = line_xy[-1]
    angle = math.atan2(y1 - y0, x1 - x0)
    length = 0.0
    for i in range(1, len(line_xy)):
        ax, ay = line_xy[i-1]; bx, by = line_xy[i]
        length += math.hypot(bx-ax, by-ay)
    half = width_m * 0.5
    verts = [ half, y_lift, 0.0, -half, y_lift, 0.0, -half, y_lift, length, half, y_lift, length ]
    transform = {"x": x0, "z": y0, "angle": angle}
    return verts, transform

def build_segment_vertices(ax: float, ay: float, bx: float, by: float, width_m: float, y_lift: float) -> tuple:
    """Create vertices array for one line segment as a rectangle in canonical orientation.
    Returns (verts, transform) where verts are in local canonical coords (XZ),
    and transform places the segment at (ax,ay) with rotation toward (bx,by).
    """
    seg_len = math.hypot(bx-ax, by-ay)
    angle = math.atan2(by - ay, bx - ax)
    half = width_m * 0.5
    verts = [
        half, y_lift, 0.0,
        -half, y_lift, 0.0,
        -half, y_lift, seg_len,
        half, y_lift, seg_len,
    ]
    transform = {"x": ax, "z": ay, "angle": angle}
    return verts, transform

# ----------------
def build_segment_glb_xy(line_xy: List[List[float]], width_m: float, repeat_m: float, z_lift: float) -> tuple:
    """Create a temp GLB file for road segment in CANONICAL orientation.
    
    Returns: (glb_path, transform_dict)
    
    Canonical orientation for CGA:
    - X axis = along road length (scope.sx = road length)
    - Y axis = up (scope.sy ~ 0)
    - Z axis = road width (scope.sz = road width)
    
    This ensures split(z) correctly splits across the road width.
    The transform_dict contains info to position the result in world space.
    """
    import struct
    
    if len(line_xy) < 2:
        raise ValueError("line requires at least 2 points")
    
    # Calculate road direction (from first to last point)
    x0, y0 = line_xy[0]
    x1, y1 = line_xy[-1]
    road_angle = math.atan2(y1 - y0, x1 - x0)  # angle in 2D XY plane
    
    # Accumulate length along the polyline
    s = [0.0]
    for i in range(1, len(line_xy)):
        ax, ay = line_xy[i-1]; bx, by = line_xy[i]
        s.append(s[-1] + math.hypot(bx-ax, by-ay))
    total_length = s[-1] if s else 1.0
    
    half = width_m * 0.5
    positions = []
    normals_arr = []
    uv0 = []  # UV set 0: texture repeat
    uv1 = []  # UV set 1: road direction
    
    # Generate geometry in CANONICAL orientation for pyprt:
    # pyprt swaps X<->Z when reading GLB, so we generate:
    # X = width offset (-half to +half) -> becomes scope.sz in CGA
    # Y = z_lift (small height above ground) -> becomes scope.sy in CGA
    # Z = distance along road (0 to total_length) -> becomes scope.sx in CGA
    for i in range(len(line_xy)):
        dist = s[i]
        u_tex = dist / max(1e-6, repeat_m)
        u_dir = dist / max(1e-6, total_length)
        
        # Left vertex (X = +half, Z = dist)
        positions.extend([half, z_lift, dist])
        normals_arr.extend([0, 1, 0])
        uv0.extend([u_tex, 1.0])
        uv1.extend([u_dir, 1.0])
        
        # Right vertex (X = -half, Z = dist)
        positions.extend([-half, z_lift, dist])
        normals_arr.extend([0, 1, 0])
        uv0.extend([u_tex, 0.0])
        uv1.extend([u_dir, 0.0])
    
    indices = []
    for i in range(len(line_xy)-1):
        al, ar = i*2, i*2+1
        bl, br = (i+1)*2, (i+1)*2+1
        indices.extend([al, ar, bl, ar, br, bl])
    
    num_verts = len(positions) // 3
    num_indices = len(indices)
    
    # Pack binary data
    pos_data = struct.pack(f'{len(positions)}f', *positions)
    norm_data = struct.pack(f'{len(normals_arr)}f', *normals_arr)
    uv0_data = struct.pack(f'{len(uv0)}f', *uv0)
    uv1_data = struct.pack(f'{len(uv1)}f', *uv1)
    idx_data = struct.pack(f'{num_indices}H', *indices)
    
    # Pad to 4-byte alignment
    def pad4(data):
        rem = len(data) % 4
        return data + b'\x00' * (4 - rem) if rem else data
    
    idx_data = pad4(idx_data)
    pos_data = pad4(pos_data)
    norm_data = pad4(norm_data)
    uv0_data = pad4(uv0_data)
    uv1_data = pad4(uv1_data)
    
    # Calculate bounds
    pos_min = [min(positions[i::3]) for i in range(3)]
    pos_max = [max(positions[i::3]) for i in range(3)]
    
    # Buffer layout: indices, positions, normals, uv0, uv1
    idx_offset = 0
    pos_offset = idx_offset + len(idx_data)
    norm_offset = pos_offset + len(pos_data)
    uv0_offset = norm_offset + len(norm_data)
    uv1_offset = uv0_offset + len(uv0_data)
    total_bin = idx_data + pos_data + norm_data + uv0_data + uv1_data
    
    gltf_json = {
        "asset": {"version": "2.0", "generator": "FakeCity"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "Road"}],
        "meshes": [{"primitives": [{
            "attributes": {
                "POSITION": 1,
                "NORMAL": 2,
                "TEXCOORD_0": 3,
                "TEXCOORD_1": 4
            },
            "indices": 0
        }]}],
        "accessors": [
            {"bufferView": 0, "componentType": 5123, "count": num_indices, "type": "SCALAR"},
            {"bufferView": 1, "componentType": 5126, "count": num_verts, "type": "VEC3", "min": pos_min, "max": pos_max},
            {"bufferView": 2, "componentType": 5126, "count": num_verts, "type": "VEC3"},
            {"bufferView": 3, "componentType": 5126, "count": num_verts, "type": "VEC2"},
            {"bufferView": 4, "componentType": 5126, "count": num_verts, "type": "VEC2"}
        ],
        "bufferViews": [
            {"buffer": 0, "byteOffset": idx_offset, "byteLength": len(idx_data), "target": 34963},
            {"buffer": 0, "byteOffset": pos_offset, "byteLength": len(pos_data), "target": 34962},
            {"buffer": 0, "byteOffset": norm_offset, "byteLength": len(norm_data), "target": 34962},
            {"buffer": 0, "byteOffset": uv0_offset, "byteLength": len(uv0_data), "target": 34962},
            {"buffer": 0, "byteOffset": uv1_offset, "byteLength": len(uv1_data), "target": 34962}
        ],
        "buffers": [{"byteLength": len(total_bin)}]
    }
    
    json_str = json.dumps(gltf_json, separators=(',', ':'))
    json_bytes = json_str.encode('utf-8')
    json_pad = (4 - len(json_bytes) % 4) % 4
    json_bytes += b' ' * json_pad
    
    glb_header = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(json_bytes) + 8 + len(total_bin))
    json_chunk = struct.pack('<II', len(json_bytes), 0x4E4F534A) + json_bytes
    bin_chunk = struct.pack('<II', len(total_bin), 0x004E4942) + total_bin
    
    glb_data = glb_header + json_chunk + bin_chunk
    
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.glb')
    tmp.write(glb_data)
    tmp.close()
    
    # Return path and transform info for world positioning
    transform = {
        "x": x0,      # start X in local meters
        "z": y0,      # start Y becomes Z in Y-up coords
        "angle": road_angle  # rotation around Y axis
    }
    return tmp.name, transform


def build_segment_dae_xy(line_xy: List[List[float]], width_m: float, repeat_m: float, z_lift: float) -> str:
    """Create a temp Collada DAE file for road segment with UV set 0 and UV set 1."""
    if len(line_xy) < 2:
        raise ValueError("line requires at least 2 points")
    
    # accumulate length
    s = [0.0]
    for i in range(1, len(line_xy)):
        ax, ay = line_xy[i-1]; bx, by = line_xy[i]
        s.append(s[-1] + math.hypot(bx-ax, by-ay))
    
    # tangents
    dirs = []
    for i in range(len(line_xy)-1):
        ax, ay = line_xy[i]; bx, by = line_xy[i+1]
        dx, dy = bx-ax, by-ay
        L = math.hypot(dx, dy) or 1.0
        dirs.append((dx/L, dy/L))
    
    # normals
    norms = []
    for i in range(len(line_xy)):
        if i == 0:
            tx, ty = dirs[0]
        elif i == len(line_xy)-1:
            tx, ty = dirs[-1]
        else:
            t0x, t0y = dirs[i-1]; t1x, t1y = dirs[i]
            tx, ty = (t0x + t1x, t0y + t1y)
            if tx == 0.0 and ty == 0.0:
                tx, ty = dirs[i-1]
        nx, ny = -ty, tx
        nL = math.hypot(nx, ny) or 1.0
        norms.append((nx/nL, ny/nL))
    
    half = width_m * 0.5
    verts = []  # (x, y, z) - Y up for Collada
    uv0 = []    # UV set 0
    uv1 = []    # UV set 1 (same as UV set 0 for road direction)
    normals_arr = []  # vertex normals (all pointing up)
    
    for i, ((x,y), (nx,ny)) in enumerate(zip(line_xy, norms)):
        xl, yl = x + nx*half, y + ny*half
        xr, yr = x - nx*half, y - ny*half
        # Collada Y-up: (x, z, y) where z is our z_lift
        verts += [(xl, z_lift, yl), (xr, z_lift, yr)]
        u = s[i] / max(1e-6, repeat_m)
        uv0 += [(u, 1.0), (u, 0.0)]
        uv1 += [(u, 1.0), (u, 0.0)]  # duplicate for UV set 1
        normals_arr += [(0, 1, 0), (0, 1, 0)]  # up normals
    
    # faces (triangles, 0-indexed)
    faces = []
    for i in range(len(line_xy)-1):
        al, ar = 2*i, 2*i+1
        bl, br = 2*(i+1), 2*(i+1)+1
        faces.append((al, ar, bl))
        faces.append((ar, br, bl))
    
    # Build Collada XML
    pos_str = ' '.join(f'{v[0]:.6f} {v[1]:.6f} {v[2]:.6f}' for v in verts)
    norm_str = ' '.join(f'{n[0]:.6f} {n[1]:.6f} {n[2]:.6f}' for n in normals_arr)
    uv0_str = ' '.join(f'{uv[0]:.6f} {uv[1]:.6f}' for uv in uv0)
    uv1_str = ' '.join(f'{uv[0]:.6f} {uv[1]:.6f}' for uv in uv1)
    
    # triangle indices: each triangle has vertex/normal/uv0/uv1 indices
    # For simplicity, all share the same index since we have per-vertex data
    tri_indices = []
    for f in faces:
        for vi in f:
            tri_indices.extend([vi, vi, vi, vi])  # pos, normal, uv0, uv1
    tri_str = ' '.join(str(i) for i in tri_indices)
    
    num_verts = len(verts)
    num_tris = len(faces)
    
    dae_content = f'''<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset>
    <created>2024-01-01T00:00:00</created>
    <modified>2024-01-01T00:00:00</modified>
    <unit name="meter" meter="1"/>
    <up_axis>Y_UP</up_axis>
  </asset>
  <library_effects>
    <effect id="road-effect">
      <profile_COMMON>
        <technique sid="common">
          <phong>
            <diffuse><color>0.6 0.6 0.6 1</color></diffuse>
          </phong>
        </technique>
      </profile_COMMON>
    </effect>
  </library_effects>
  <library_materials>
    <material id="road-material" name="RoadMaterial">
      <instance_effect url="#road-effect"/>
    </material>
  </library_materials>
  <library_geometries>
    <geometry id="road-mesh" name="road">
      <mesh>
        <source id="road-positions">
          <float_array id="road-positions-array" count="{num_verts*3}">{pos_str}</float_array>
          <technique_common>
            <accessor source="#road-positions-array" count="{num_verts}" stride="3">
              <param name="X" type="float"/>
              <param name="Y" type="float"/>
              <param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <source id="road-normals">
          <float_array id="road-normals-array" count="{num_verts*3}">{norm_str}</float_array>
          <technique_common>
            <accessor source="#road-normals-array" count="{num_verts}" stride="3">
              <param name="X" type="float"/>
              <param name="Y" type="float"/>
              <param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <source id="road-map0">
          <float_array id="road-map0-array" count="{num_verts*2}">{uv0_str}</float_array>
          <technique_common>
            <accessor source="#road-map0-array" count="{num_verts}" stride="2">
              <param name="S" type="float"/>
              <param name="T" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <source id="road-map1">
          <float_array id="road-map1-array" count="{num_verts*2}">{uv1_str}</float_array>
          <technique_common>
            <accessor source="#road-map1-array" count="{num_verts}" stride="2">
              <param name="S" type="float"/>
              <param name="T" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <vertices id="road-vertices">
          <input semantic="POSITION" source="#road-positions"/>
        </vertices>
        <triangles material="road-material" count="{num_tris}">
          <input semantic="VERTEX" source="#road-vertices" offset="0"/>
          <input semantic="NORMAL" source="#road-normals" offset="1"/>
          <input semantic="TEXCOORD" source="#road-map0" offset="2" set="0"/>
          <input semantic="TEXCOORD" source="#road-map1" offset="3" set="1"/>
          <p>{tri_str}</p>
        </triangles>
      </mesh>
    </geometry>
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="Scene" name="Scene">
      <node id="Road" name="Road" type="NODE">
        <instance_geometry url="#road-mesh">
          <bind_material>
            <technique_common>
              <instance_material symbol="road-material" target="#road-material">
                <bind_vertex_input semantic="TEXCOORD0" input_semantic="TEXCOORD" input_set="0"/>
                <bind_vertex_input semantic="TEXCOORD1" input_semantic="TEXCOORD" input_set="1"/>
              </instance_material>
            </technique_common>
          </bind_material>
        </instance_geometry>
      </node>
    </visual_scene>
  </library_visual_scenes>
  <scene>
    <instance_visual_scene url="#Scene"/>
  </scene>
</COLLADA>
'''
    
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.dae', mode='w', encoding='utf-8')
    tmp.write(dae_content)
    tmp.close()
    return tmp.name


def build_simple_road_glb(all_roads_local: List[dict], cache_key: str, z_lift: float, repeat_m: float) -> str:
    """Build a simple GLB road mesh directly without CGA."""
    import struct
    
    all_positions = []
    all_normals = []
    all_uvs = []
    all_indices = []
    vertex_offset = 0
    
    for road in all_roads_local:
        line_xy = road['coords']
        width_m = road['width']
        
        if len(line_xy) < 2:
            continue
        
        # Accumulate length
        s = [0.0]
        for i in range(1, len(line_xy)):
            ax, ay = line_xy[i-1]; bx, by = line_xy[i]
            s.append(s[-1] + math.hypot(bx-ax, by-ay))
        
        # Tangents
        dirs = []
        for i in range(len(line_xy)-1):
            ax, ay = line_xy[i]; bx, by = line_xy[i+1]
            dx, dy = bx-ax, by-ay
            L = math.hypot(dx, dy) or 1.0
            dirs.append((dx/L, dy/L))
        
        # Normals
        norms = []
        for i in range(len(line_xy)):
            if i == 0:
                tx, ty = dirs[0]
            elif i == len(line_xy)-1:
                tx, ty = dirs[-1]
            else:
                t0x, t0y = dirs[i-1]; t1x, t1y = dirs[i]
                tx, ty = (t0x + t1x, t0y + t1y)
                if tx == 0.0 and ty == 0.0:
                    tx, ty = dirs[i-1]
            nx, ny = -ty, tx
            nL = math.hypot(nx, ny) or 1.0
            norms.append((nx/nL, ny/nL))
        
        half = width_m * 0.5
        
        # Generate vertices for this road
        road_start_idx = len(all_positions) // 3
        for i, ((x,y), (nx,ny)) in enumerate(zip(line_xy, norms)):
            xl, yl = x + nx*half, y + ny*half
            xr, yr = x - nx*half, y - ny*half
            u = s[i] / max(1e-6, repeat_m)
            # Left vertex (Y-up: x, z_lift, y)
            all_positions.extend([xl, z_lift, yl])
            all_normals.extend([0, 1, 0])
            all_uvs.extend([u, 1.0])
            # Right vertex
            all_positions.extend([xr, z_lift, yr])
            all_normals.extend([0, 1, 0])
            all_uvs.extend([u, 0.0])
        
        # Generate indices
        for i in range(len(line_xy)-1):
            al = road_start_idx + i * 2
            ar = road_start_idx + i * 2 + 1
            bl = road_start_idx + (i + 1) * 2
            br = road_start_idx + (i + 1) * 2 + 1
            all_indices.extend([al, ar, bl, ar, br, bl])
    
    if not all_indices:
        raise ValueError("No valid road geometry")
    
    # Build GLB manually
    num_verts = len(all_positions) // 3
    num_indices = len(all_indices)
    
    # Binary data
    pos_data = struct.pack(f'{len(all_positions)}f', *all_positions)
    norm_data = struct.pack(f'{len(all_normals)}f', *all_normals)
    uv_data = struct.pack(f'{len(all_uvs)}f', *all_uvs)
    idx_data = struct.pack(f'{num_indices}I', *all_indices)
    
    # Calculate bounds
    pos_min = [min(all_positions[i::3]) for i in range(3)]
    pos_max = [max(all_positions[i::3]) for i in range(3)]
    
    # Padding for alignment
    def pad4(data):
        rem = len(data) % 4
        return data + b'\x00' * (4 - rem) if rem else data
    
    pos_data = pad4(pos_data)
    norm_data = pad4(norm_data)
    uv_data = pad4(uv_data)
    idx_data = pad4(idx_data)
    
    # Buffer views offsets
    idx_offset = 0
    pos_offset = idx_offset + len(idx_data)
    norm_offset = pos_offset + len(pos_data)
    uv_offset = norm_offset + len(norm_data)
    total_bin = idx_data + pos_data + norm_data + uv_data
    
    gltf_json = {
        "asset": {"version": "2.0", "generator": "FakeCity"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "Road"}],
        "meshes": [{
            "primitives": [{
                "attributes": {"POSITION": 1, "NORMAL": 2, "TEXCOORD_0": 3},
                "indices": 0,
                "material": 0
            }]
        }],
        "materials": [{
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.25, 0.25, 0.27, 1.0],
                "metallicFactor": 0.0,
                "roughnessFactor": 0.9
            },
            "name": "RoadMaterial"
        }],
        "accessors": [
            {"bufferView": 0, "componentType": 5125, "count": num_indices, "type": "SCALAR"},
            {"bufferView": 1, "componentType": 5126, "count": num_verts, "type": "VEC3", "min": pos_min, "max": pos_max},
            {"bufferView": 2, "componentType": 5126, "count": num_verts, "type": "VEC3"},
            {"bufferView": 3, "componentType": 5126, "count": num_verts, "type": "VEC2"}
        ],
        "bufferViews": [
            {"buffer": 0, "byteOffset": idx_offset, "byteLength": len(idx_data), "target": 34963},
            {"buffer": 0, "byteOffset": pos_offset, "byteLength": len(pos_data), "target": 34962},
            {"buffer": 0, "byteOffset": norm_offset, "byteLength": len(norm_data), "target": 34962},
            {"buffer": 0, "byteOffset": uv_offset, "byteLength": len(uv_data), "target": 34962}
        ],
        "buffers": [{"byteLength": len(total_bin)}]
    }
    
    json_str = json.dumps(gltf_json, separators=(',', ':'))
    json_bytes = json_str.encode('utf-8')
    # Pad JSON to 4-byte alignment
    json_pad = (4 - len(json_bytes) % 4) % 4
    json_bytes += b' ' * json_pad
    
    # GLB header
    glb_header = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(json_bytes) + 8 + len(total_bin))  # magic, version, length
    json_chunk = struct.pack('<II', len(json_bytes), 0x4E4F534A) + json_bytes  # JSON chunk
    bin_chunk = struct.pack('<II', len(total_bin), 0x004E4942) + total_bin  # BIN chunk
    
    glb_data = glb_header + json_chunk + bin_chunk
    
    out_path = os.path.join(CACHE_DIR, f"{cache_key}_simple.glb")
    with open(out_path, 'wb') as f:
        f.write(glb_data)
    
    return out_path


@app.post("/generate_roads", response_model=GenerateRoadsResp)
def generate_roads(req: GenerateRoadsReq):
    if not req.paths:
        raise HTTPException(status_code=400, detail="paths is empty")
    
    cache_key = compute_roads_cache_key(req)
    # Simple mode: bypass CGA, generate GLB directly
    if req.simpleMode or not req.rpkId:
        manifest = os.path.join(CACHE_DIR, f"{cache_key}_simple.json")
        if os.path.isfile(manifest):
            try:
                j = json.load(open(manifest, 'r', encoding='utf-8'))
                return GenerateRoadsResp(jobId=cache_key, glbUrls=j.get('glbUrls', []), origin=req.origin, cached=True)
            except Exception:
                pass
        
        # Convert all paths to local coordinates
        all_roads_local = []
        for p in req.paths:
            if p.useLonLat:
                if not req.origin:
                    raise HTTPException(status_code=400, detail="origin required when useLonLat=True")
                local = lonlat_to_local_xy(p.coords, req.origin)
            else:
                local = [[c[0], c[1]] for c in p.coords]
            all_roads_local.append({'coords': local, 'width': p.width})
        
        try:
            glb_path = build_simple_road_glb(all_roads_local, cache_key, req.zLift, req.uvRepeatM)
            glb_urls = [f"/assets/{cache_key}_simple.glb"]
            json.dump({"glbUrls": glb_urls}, open(manifest, 'w', encoding='utf-8'))
            return GenerateRoadsResp(jobId=cache_key, glbUrls=glb_urls, origin=req.origin, cached=False)
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Simple road generation failed: {e}")
    
    # CGA mode
    if pyprt is None:
        raise HTTPException(status_code=500, detail=f"pyprt not available: {_IMPORT_ERR}")

    rpk_path = os.path.join(RPK_DIR, req.rpkId)
    if not os.path.isfile(rpk_path):
        raise HTTPException(status_code=404, detail=f"RPK not found: {req.rpkId}")

    cache_key = compute_roads_cache_key(req)
    # check if a manifest exists
    manifest = os.path.join(CACHE_DIR, f"{cache_key}_roads.json")
    if os.path.isfile(manifest):
        try:
            j = json.load(open(manifest, 'r', encoding='utf-8'))
            transforms = [RoadTransform(**t) for t in j.get('transforms', [])]
            return GenerateRoadsResp(jobId=cache_key, glbUrls=j.get('glbUrls', []), 
                                     transforms=transforms, origin=req.origin, cached=True)
        except Exception:  # noqa
            pass

    # Build InitialShape directly from vertex coordinates
    # This gives better control over scope dimensions than GLB files
    shapes: List = []
    road_transforms: List[dict] = []  # transform info for each output shape (segment)
    try:
        for p in req.paths:
            if p.useLonLat:
                if not req.origin:
                    raise HTTPException(status_code=400, detail="origin required when useLonLat=True")
                local = lonlat_to_local_xy(p.coords, req.origin)
            else:
                local = [[c[0], c[1]] for c in p.coords]
            # Build one InitialShape per segment to follow the path
            for i in range(1, len(local)):
                ax, ay = local[i-1]
                bx, by = local[i]
                verts, transform = build_segment_vertices(ax, ay, bx, by, p.width, req.zLift)
                shapes.append(pyprt.InitialShape(verts))
                road_transforms.append(transform)
        mg = pyprt.ModelGenerator(shapes)
        enc_id = "com.esri.prt.codecs.GLTFEncoder"
        enc_opts = {
            "outputPath": CACHE_DIR,
            "baseName": cache_key,
            "coordinateSystem": "ZUp",
        }
        for k, v in (req.encoderOptions or {}).items():
            if k not in ("outputPath", "baseName"):
                enc_opts[k] = v

        # attributes per shape - one per segment, include lane info
        attrs_list = []
        seg_index = 0
        for p in req.paths:
            lanes = max(1, round(p.width / req.inputLaneWidth))
            num_segs = max(0, len(p.coords) - 1)
            for _ in range(num_segs):
                attrs_list.append({
                    "seed": seg_index,
                    "inputLanes": lanes,
                    "inputLaneWidth": float(req.inputLaneWidth),
                })
                seg_index += 1

        _ = mg.generate_model(attrs_list, rpk_path, enc_id, enc_opts)

        # Collect GLB outputs
        glb_urls: List[str] = []
        transforms_out: List[RoadTransform] = []
        i = 0
        while True:
            fn = os.path.join(CACHE_DIR, f"{cache_key}_{i}.glb")
            if not os.path.isfile(fn):
                break
            glb_urls.append(f"/assets/{cache_key}_{i}.glb")
            if i < len(road_transforms):
                transforms_out.append(RoadTransform(**road_transforms[i]))
            i += 1
        if not glb_urls:
            raise HTTPException(status_code=500, detail="No GLB produced for roads")
        
        # Save with transforms
        json.dump({
            "glbUrls": glb_urls, 
            "transforms": [t.model_dump() for t in transforms_out]
        }, open(manifest, 'w', encoding='utf-8'))
        return GenerateRoadsResp(jobId=cache_key, glbUrls=glb_urls, 
                                 transforms=transforms_out, origin=req.origin, cached=False)
    finally:
        # no temp files to cleanup when using InitialShape vertices
        pass


# ===== GDB/SHP to GeoJSON conversion =====
from fastapi import UploadFile, File
from fastapi.responses import JSONResponse
import zipfile
import shutil

try:
    from osgeo import ogr, osr
    ogr.UseExceptions()
    _GDAL_OK = True
except ImportError:
    _GDAL_OK = False


@app.post("/convert/gdb")
async def convert_gdb(file: UploadFile = File(...), layer: str = ""):
    """Convert uploaded GDB (as zip) or folder path to GeoJSON.
    
    Accepts:
    - .zip file containing .gdb folder
    - .gdb.zip file
    
    Query params:
    - layer: specific layer name (optional, returns first layer if empty)
    
    Returns GeoJSON FeatureCollection.
    """
    if not _GDAL_OK:
        raise HTTPException(status_code=500, detail="GDAL not available")
    
    # Save uploaded file to temp
    tmp_dir = tempfile.mkdtemp()
    try:
        zip_path = os.path.join(tmp_dir, file.filename or "upload.zip")
        with open(zip_path, "wb") as f:
            content = await file.read()
            f.write(content)
        
        # Extract if zip
        gdb_path = None
        if zipfile.is_zipfile(zip_path):
            extract_dir = os.path.join(tmp_dir, "extracted")
            with zipfile.ZipFile(zip_path, 'r') as zf:
                zf.extractall(extract_dir)
            
            # Find .gdb folder
            for root, dirs, files in os.walk(extract_dir):
                for d in dirs:
                    if d.endswith('.gdb'):
                        gdb_path = os.path.join(root, d)
                        break
                if gdb_path:
                    break
        
        if not gdb_path:
            raise HTTPException(status_code=400, detail="No .gdb folder found in uploaded file")
        
        # Open with GDAL
        ds = ogr.Open(gdb_path)
        if ds is None:
            raise HTTPException(status_code=400, detail=f"Failed to open GDB: {gdb_path}")
        
        # List layers if no specific layer requested
        layer_count = ds.GetLayerCount()
        layer_names = [ds.GetLayerByIndex(i).GetName() for i in range(layer_count)]
        
        if not layer:
            # Return first layer or list if multiple
            if layer_count == 0:
                raise HTTPException(status_code=400, detail="GDB contains no layers")
            layer = layer_names[0]
        
        lyr = ds.GetLayerByName(layer)
        if lyr is None:
            raise HTTPException(status_code=404, detail=f"Layer '{layer}' not found. Available: {layer_names}")
        
        # Convert to GeoJSON
        features = []
        lyr.ResetReading()
        
        # Get spatial reference for reprojection to WGS84
        src_srs = lyr.GetSpatialRef()
        dst_srs = osr.SpatialReference()
        dst_srs.ImportFromEPSG(4326)
        transform = None
        if src_srs and not src_srs.IsSame(dst_srs):
            transform = osr.CoordinateTransformation(src_srs, dst_srs)
        
        for feat in lyr:
            geom = feat.GetGeometryRef()
            if geom is None:
                continue
            
            # Reproject if needed
            if transform:
                geom.Transform(transform)
            
            # Get properties
            props = {}
            for i in range(feat.GetFieldCount()):
                field_name = feat.GetFieldDefnRef(i).GetName()
                props[field_name] = feat.GetField(i)
            
            features.append({
                "type": "Feature",
                "geometry": json.loads(geom.ExportToJson()),
                "properties": props,
            })
        
        ds = None  # Close
        
        return {
            "type": "FeatureCollection",
            "features": features,
            "_meta": {
                "layer": layer,
                "layers": layer_names,
                "count": len(features),
            }
        }
    finally:
        # Cleanup
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.get("/convert/gdb/layers")
async def list_gdb_layers(path: str):
    """List layers in a local GDB path."""
    if not _GDAL_OK:
        raise HTTPException(status_code=500, detail="GDAL not available")
    
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail=f"Path not found: {path}")
    
    ds = ogr.Open(path)
    if ds is None:
        raise HTTPException(status_code=400, detail=f"Failed to open: {path}")
    
    layers = []
    for i in range(ds.GetLayerCount()):
        lyr = ds.GetLayerByIndex(i)
        layers.append({
            "name": lyr.GetName(),
            "featureCount": lyr.GetFeatureCount(),
            "geomType": ogr.GeometryTypeToName(lyr.GetGeomType()),
        })
    
    ds = None
    return {"path": path, "layers": layers}


@app.get("/convert/gdb/read")
async def read_gdb_layer(path: str, layer: str = "", limit: int = 0):
    """Read a layer from local GDB path as GeoJSON.
    
    Query params:
    - path: local path to .gdb folder
    - layer: layer name (uses first if empty)
    - limit: max features (0 = unlimited)
    """
    if not _GDAL_OK:
        raise HTTPException(status_code=500, detail="GDAL not available")
    
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail=f"Path not found: {path}")
    
    ds = ogr.Open(path)
    if ds is None:
        raise HTTPException(status_code=400, detail=f"Failed to open: {path}")
    
    layer_names = [ds.GetLayerByIndex(i).GetName() for i in range(ds.GetLayerCount())]
    
    if not layer:
        if ds.GetLayerCount() == 0:
            raise HTTPException(status_code=400, detail="No layers in GDB")
        layer = layer_names[0]
    
    lyr = ds.GetLayerByName(layer)
    if lyr is None:
        raise HTTPException(status_code=404, detail=f"Layer '{layer}' not found. Available: {layer_names}")
    
    # Try to reproject to WGS84, skip if PROJ fails
    src_srs = lyr.GetSpatialRef()
    transform = None
    try:
        if src_srs:
            dst_srs = osr.SpatialReference()
            dst_srs.ImportFromEPSG(4326)
            if not src_srs.IsSame(dst_srs):
                transform = osr.CoordinateTransformation(src_srs, dst_srs)
    except Exception as e:
        print(f"Warning: Could not create coordinate transform: {e}")
        transform = None
    
    # Get total count before iterating
    total_in_layer = lyr.GetFeatureCount()
    
    features = []
    lyr.ResetReading()
    count = 0
    for feat in lyr:
        if limit > 0 and count >= limit:
            break
        
        geom = feat.GetGeometryRef()
        if geom is None:
            continue
        
        try:
            if transform:
                geom.Transform(transform)
        except:
            pass  # Keep original coordinates if transform fails
        
        props = {}
        for i in range(feat.GetFieldCount()):
            field_name = feat.GetFieldDefnRef(i).GetName()
            props[field_name] = feat.GetField(i)
        
        features.append({
            "type": "Feature",
            "geometry": json.loads(geom.ExportToJson()),
            "properties": props,
        })
        count += 1
    
    ds = None
    
    return {
        "type": "FeatureCollection",
        "features": features,
        "_meta": {
            "layer": layer,
            "layers": layer_names,
            "count": len(features),
            "totalInLayer": total_in_layer,
        }
    }


# ===== GDB/SHP to GeoJSON conversion =====
from fastapi import UploadFile, File
from fastapi.responses import JSONResponse
import zipfile
import shutil

try:
    from osgeo import ogr, osr
    ogr.UseExceptions()
    _GDAL_OK = True
except ImportError:
    _GDAL_OK = False


@app.post("/convert/gdb")
async def convert_gdb(file: UploadFile = File(...), layer: str = ""):
    """上传 GDB zip 文件转 GeoJSON"""
    if not _GDAL_OK:
        raise HTTPException(status_code=500, detail="GDAL not available")
    
    tmp_dir = tempfile.mkdtemp()
    try:
        zip_path = os.path.join(tmp_dir, file.filename or "upload.zip")
        with open(zip_path, "wb") as f:
            content = await file.read()
            f.write(content)
        
        gdb_path = None
        if zipfile.is_zipfile(zip_path):
            extract_dir = os.path.join(tmp_dir, "extracted")
            with zipfile.ZipFile(zip_path, 'r') as zf:
                zf.extractall(extract_dir)
            
            for root, dirs, files in os.walk(extract_dir):
                for d in dirs:
                    if d.endswith('.gdb'):
                        gdb_path = os.path.join(root, d)
                        break
                if gdb_path:
                    break
        
        if not gdb_path:
            raise HTTPException(status_code=400, detail="No .gdb folder found")
        
        ds = ogr.Open(gdb_path)
        if ds is None:
            raise HTTPException(status_code=400, detail=f"Failed to open GDB")
        
        layer_names = [ds.GetLayerByIndex(i).GetName() for i in range(ds.GetLayerCount())]
        
        if not layer:
            if ds.GetLayerCount() == 0:
                raise HTTPException(status_code=400, detail="GDB contains no layers")
            layer = layer_names[0]
        
        lyr = ds.GetLayerByName(layer)
        if lyr is None:
            raise HTTPException(status_code=404, detail=f"Layer '{layer}' not found. Available: {layer_names}")
        
        features = []
        src_srs = lyr.GetSpatialRef()
        dst_srs = osr.SpatialReference()
        dst_srs.ImportFromEPSG(4326)
        transform = None
        if src_srs and not src_srs.IsSame(dst_srs):
            transform = osr.CoordinateTransformation(src_srs, dst_srs)
        
        for feat in lyr:
            geom = feat.GetGeometryRef()
            if geom is None:
                continue
            if transform:
                geom.Transform(transform)
            
            props = {}
            for i in range(feat.GetFieldCount()):
                props[feat.GetFieldDefnRef(i).GetName()] = feat.GetField(i)
            
            features.append({
                "type": "Feature",
                "geometry": json.loads(geom.ExportToJson()),
                "properties": props,
            })
        
        ds = None
        
        return {
            "type": "FeatureCollection",
            "features": features,
            "_meta": {"layer": layer, "layers": layer_names, "count": len(features)}
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.get("/convert/gdb/layers")
async def list_gdb_layers(path: str):
    """列出本地 GDB 图层"""
    if not _GDAL_OK:
        raise HTTPException(status_code=500, detail="GDAL not available")
    
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail=f"Path not found: {path}")
    
    ds = ogr.Open(path)
    if ds is None:
        raise HTTPException(status_code=400, detail=f"Failed to open: {path}")
    
    layers = []
    for i in range(ds.GetLayerCount()):
        lyr = ds.GetLayerByIndex(i)
        layers.append({
            "name": lyr.GetName(),
            "featureCount": lyr.GetFeatureCount(),
            "geomType": ogr.GeometryTypeToName(lyr.GetGeomType()),
        })
    ds = None
    return {"path": path, "layers": layers}


@app.get("/convert/gdb/read")
async def read_gdb_layer(path: str, layer: str = "", limit: int = 0):
    """读取本地 GDB 图层转 GeoJSON"""
    if not _GDAL_OK:
        raise HTTPException(status_code=500, detail="GDAL not available")
    
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail=f"Path not found: {path}")
    
    ds = ogr.Open(path)
    if ds is None:
        raise HTTPException(status_code=400, detail=f"Failed to open: {path}")
    
    layer_names = [ds.GetLayerByIndex(i).GetName() for i in range(ds.GetLayerCount())]
    
    if not layer:
        if ds.GetLayerCount() == 0:
            raise HTTPException(status_code=400, detail="No layers")
        layer = layer_names[0]
    
    lyr = ds.GetLayerByName(layer)
    if lyr is None:
        raise HTTPException(status_code=404, detail=f"Layer '{layer}' not found")
    
    # 尝试创建坐标转换，失败则跳过
    src_srs = lyr.GetSpatialRef()
    transform = None
    try:
        if src_srs:
            dst_srs = osr.SpatialReference()
            dst_srs.ImportFromEPSG(4326)
            if not src_srs.IsSame(dst_srs):
                transform = osr.CoordinateTransformation(src_srs, dst_srs)
    except Exception as e:
        print(f"Warning: Could not create coordinate transform: {e}")
        transform = None
    
    features = []
    total = lyr.GetFeatureCount()
    count = 0
    for feat in lyr:
        if limit > 0 and count >= limit:
            break
        geom = feat.GetGeometryRef()
        if geom is None:
            continue
        try:
            if transform:
                geom.Transform(transform)
        except:
            pass  # 转换失败则保持原坐标
        
        props = {}
        for i in range(feat.GetFieldCount()):
            props[feat.GetFieldDefnRef(i).GetName()] = feat.GetField(i)
        
        features.append({
            "type": "Feature",
            "geometry": json.loads(geom.ExportToJson()),
            "properties": props,
        })
        count += 1
    
    ds = None
    return {
        "type": "FeatureCollection",
        "features": features,
        "_meta": {"layer": layer, "layers": layer_names, "count": len(features), "total": total}
    }


def _sanitize_value(val):
    """清理属性值中的非法 Unicode 字符"""
    if isinstance(val, str):
        # 移除代理字符和其他非法字符
        return val.encode('utf-8', errors='surrogateescape').decode('utf-8', errors='replace')
    return val


@app.post("/convert/shp")
async def convert_shp(files: List[UploadFile] = File(...), limit: int = 0):
    """读取上传的 SHP 文件转 GeoJSON（自动进行坐标转换到 WGS84）
    
    需要同时上传 .shp、.dbf、.shx 文件，可选上传 .prj 文件
    如果有 .prj 文件，将自动进行坐标转换
    """
    if not _GDAL_OK:
        raise HTTPException(status_code=500, detail="GDAL not available")
    
    # 保存文件到临时目录
    tmp_dir = tempfile.mkdtemp()
    try:
        shp_path = None
        for f in files:
            fname = f.filename or "unknown"
            fpath = os.path.join(tmp_dir, fname)
            content = await f.read()
            with open(fpath, "wb") as fp:
                fp.write(content)
            if fname.lower().endswith('.shp'):
                shp_path = fpath
        
        if not shp_path:
            raise HTTPException(status_code=400, detail="No .shp file found")
        
        # 检查是否有 .cpg 文件指定编码
        cpg_path = shp_path[:-4] + '.cpg'
        has_cpg = os.path.exists(cpg_path)
        
        # 如果没有 .cpg 文件，创建一个指定 GBK 编码
        created_cpg = False
        if not has_cpg:
            try:
                with open(cpg_path, 'w') as f:
                    f.write('GBK')
                created_cpg = True
            except:
                pass
        
        # 使用 GDAL 打开
        ds = ogr.Open(shp_path)
        if ds is None:
            raise HTTPException(status_code=400, detail=f"Failed to open SHP: {shp_path}")
        
        lyr = ds.GetLayer(0)
        if lyr is None:
            raise HTTPException(status_code=400, detail="No layer in SHP")
        
        layer_name = lyr.GetName()
        geom_type = ogr.GeometryTypeToName(lyr.GetGeomType())
        
        # 坐标转换
        src_srs = lyr.GetSpatialRef()
        transform = None
        src_srs_name = None
        try:
            if src_srs:
                src_srs_name = src_srs.GetName() or src_srs.ExportToWkt()[:100]
                dst_srs = osr.SpatialReference()
                dst_srs.ImportFromEPSG(4326)
                if not src_srs.IsSame(dst_srs):
                    transform = osr.CoordinateTransformation(src_srs, dst_srs)
        except Exception as e:
            print(f"Warning: Could not create coordinate transform: {e}")
            transform = None
        
        features = []
        total = lyr.GetFeatureCount()
        count = 0
        for feat in lyr:
            if limit > 0 and count >= limit:
                break
            geom = feat.GetGeometryRef()
            if geom is None:
                continue
            try:
                if transform:
                    geom.Transform(transform)
            except:
                pass
            
            props = {}
            for i in range(feat.GetFieldCount()):
                field_name = feat.GetFieldDefnRef(i).GetName()
                field_val = feat.GetField(i)
                props[_sanitize_value(field_name)] = _sanitize_value(field_val)
            
            features.append({
                "type": "Feature",
                "geometry": json.loads(geom.ExportToJson()),
                "properties": props,
            })
            count += 1
        
        ds = None
        
        return {
            "type": "FeatureCollection",
            "features": features,
            "_meta": {
                "layer": layer_name,
                "geomType": geom_type,
                "count": len(features),
                "total": total,
                "srcSrs": src_srs_name,
                "transformed": transform is not None,
            }
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.get("/browse")
async def browse_directory(path: str = ""):
    """浏览目录，返回文件夹列表（支持 GDB 检测）"""
    # 默认返回驱动器列表（Windows）
    if not path:
        import string
        drives = []
        for letter in string.ascii_uppercase:
            drive = f"{letter}:\\"
            if os.path.exists(drive):
                drives.append({"name": drive, "path": drive, "isGDB": False, "isDir": True})
        return {"path": "", "items": drives, "parent": None}
    
    # 规范化路径
    path = os.path.normpath(path)
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail=f"Path not found: {path}")
    
    if not os.path.isdir(path):
        raise HTTPException(status_code=400, detail=f"Not a directory: {path}")
    
    items = []
    try:
        for name in os.listdir(path):
            full_path = os.path.join(path, name)
            if os.path.isdir(full_path):
                is_gdb = name.lower().endswith('.gdb')
                items.append({
                    "name": name,
                    "path": full_path,
                    "isGDB": is_gdb,
                    "isDir": True
                })
    except PermissionError:
        raise HTTPException(status_code=403, detail=f"Permission denied: {path}")
    
    # 排序：GDB 优先，然后按名称
    items.sort(key=lambda x: (not x["isGDB"], x["name"].lower()))
    
    parent = os.path.dirname(path)
    if parent == path:  # 根目录
        parent = ""
    
    return {"path": path, "items": items, "parent": parent}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)

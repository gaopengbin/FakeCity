import * as THREE from 'three';
import * as Utils from './utils';

type RoadData = {
  coords: number[][];
  width: number;
  props: any;
  pts?: THREE.Vector2[];
  s?: number[];
  norms?: THREE.Vector2[];
  origin?: { lon: number; lat: number };
  intersections?: number[];
};

export function processRoads(
  features: any[],
  scene: THREE.Scene,
  groupList: THREE.Object3D[],
  materials: { road: THREE.Material; sidewalk: THREE.Material; line: THREE.Material },
  defaultWidth: number
) {
  const roads: RoadData[] = [];
  for (const feat of features) {
    const geom = feat?.geometry;
    if (!geom) continue;
    const props = feat?.properties || {};
    const width = Math.max(0.1, Number(props?.width) || defaultWidth || 10);
    const collectLine = (coords: number[][]) => {
      if (coords.length >= 2) roads.push({ coords, width, props });
    };
    if (geom.type === 'LineString') collectLine(geom.coordinates);
    else if (geom.type === 'MultiLineString') for (const line of geom.coordinates) collectLine(line);
  }

  if (roads.length === 0) return;

  let lonSum = 0, latSum = 0, count = 0;
  for (const road of roads) {
    for (const [lon, lat] of road.coords) { lonSum += lon; latSum += lat; count++; }
  }
  const centerLon = lonSum / count;
  const centerLat = latSum / count;
  const { inv } = Utils.makeEnuGroup(centerLon, centerLat, 0);

  // Preprocess
  for (const road of roads) {
    road.origin = { lon: centerLon, lat: centerLat };
    road.pts = Utils.ringToLocalXY(road.coords, inv);
    road.s = [0.0];
    for (let i = 1; i < road.pts.length; i++) {
        road.s.push(road.s[i - 1] + road.pts[i].distanceTo(road.pts[i - 1]));
    }
    // Normals
    const dirs: THREE.Vector2[] = [];
    for (let i = 0; i < road.pts.length - 1; i++) {
        const d = road.pts[i+1].clone().sub(road.pts[i]).normalize();
        dirs.push(d);
    }
    road.norms = [];
    for (let i = 0; i < road.pts.length; i++) {
        let tx: number, ty: number;
        if (i === 0) { tx = dirs[0].x; ty = dirs[0].y; }
        else if (i === road.pts.length - 1) { tx = dirs[dirs.length - 1].x; ty = dirs[dirs.length - 1].y; }
        else { tx = dirs[i - 1].x + dirs[i].x; ty = dirs[i - 1].y + dirs[i].y; }
        const n = new THREE.Vector2(-ty, tx).normalize();
        road.norms.push(n);
    }
    road.intersections = [];
  }

  // Detect intersections
  const intersectionRadius = 5.0;
  for (let i = 0; i < roads.length; i++) {
    for (let j = i + 1; j < roads.length; j++) {
      const inters = findRoadIntersections(roads[i], roads[j]);
      for (const { dist1, dist2 } of inters) {
        roads[i].intersections!.push(dist1);
        roads[j].intersections!.push(dist2);
      }
    }
  }
  for (const road of roads) road.intersections!.sort((a, b) => a - b);

  // Generate
  for (const road of roads) {
    if (!road.pts || road.pts.length < 2 || !road.origin) continue;
    const { group } = Utils.makeEnuGroup(road.origin.lon, road.origin.lat, 0);
    
    const roadWidth = road.width;
    const sidewalkW = Math.max(1.2, Math.min(3.0, roadWidth * 0.25));
    const halfRoad = roadWidth * 0.5;
    
    const excludeZones: [number, number][] = [];
    for (const dist of road.intersections || []) {
        excludeZones.push([dist - Math.max(5.0, roadWidth * 0.6), dist + Math.max(5.0, roadWidth * 0.6)]);
    }
    const mergedZones = Utils.mergeIntervals(excludeZones);

    // Road Surface
    const roadGeo = buildStrip(
        road.pts, road.norms!, road.s!,
        (p, n) => new THREE.Vector2(p.x + n.x * halfRoad, p.y + n.y * halfRoad),
        (p, n) => new THREE.Vector2(p.x - n.x * halfRoad, p.y - n.y * halfRoad),
        0.05, 6.0, roadWidth / 4.0
    );
    group.add(new THREE.Mesh(roadGeo, materials.road));

    // Sidewalks
    const swLeft = buildStripWithExclusion(road.pts, road.norms!, road.s!, halfRoad + sidewalkW, halfRoad, 0.08, 2.0, sidewalkW/2.0, mergedZones);
    const swRight = buildStripWithExclusion(road.pts, road.norms!, road.s!, -halfRoad, -(halfRoad + sidewalkW), 0.08, 2.0, sidewalkW/2.0, mergedZones);
    if (swLeft) group.add(new THREE.Mesh(swLeft, materials.sidewalk));
    if (swRight) group.add(new THREE.Mesh(swRight, materials.sidewalk));

    // Lines
    const centerLine = buildDashedLineGeoWithExclusion(road.pts, road.norms!, road.s!, 0, 0.07, 0.15, 3.0, 3.0, mergedZones);
    if (centerLine) group.add(new THREE.Mesh(centerLine, materials.line));
    
    const edgeOffset = halfRoad - 0.2;
    const leftEdge = buildSolidLineGeoWithExclusion(road.pts, road.norms!, road.s!, edgeOffset, 0.07, 0.15, mergedZones);
    const rightEdge = buildSolidLineGeoWithExclusion(road.pts, road.norms!, road.s!, -edgeOffset, 0.07, 0.15, mergedZones);
    if (leftEdge) group.add(new THREE.Mesh(leftEdge, materials.line));
    if (rightEdge) group.add(new THREE.Mesh(rightEdge, materials.line));

    scene.add(group);
    groupList.push(group);
  }
}

function findRoadIntersections(r1: RoadData, r2: RoadData) {
    const res: { dist1: number; dist2: number }[] = [];
    if (!r1.pts || !r2.pts) return res;
    for (let i = 0; i < r1.pts.length - 1; i++) {
        for (let j = 0; j < r2.pts.length - 1; j++) {
            const inter = Utils.lineSegmentIntersection(r1.pts[i], r1.pts[i+1], r2.pts[j], r2.pts[j+1]);
            if (inter) {
                const len1 = r1.s![i+1] - r1.s![i];
                const len2 = r2.s![j+1] - r2.s![j];
                res.push({ dist1: r1.s![i] + inter.t1 * len1, dist2: r2.s![j] + inter.t2 * len2 });
            }
        }
    }
    return res;
}

function buildStrip(pts: THREE.Vector2[], norms: THREE.Vector2[], s: number[], getA: (p: THREE.Vector2, n: THREE.Vector2)=>THREE.Vector2, getB: (p: THREE.Vector2, n: THREE.Vector2)=>THREE.Vector2, z: number, repeatM: number, vScale: number) {
    const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
    for (let i = 0; i < pts.length; i++) {
        const a = getA(pts[i], norms[i]);
        const b = getB(pts[i], norms[i]);
        const u = s[i] / Math.max(1e-6, repeatM);
        pos.push(a.x, a.y, z, b.x, b.y, z);
        uvs.push(u, vScale, u, 0.0);
    }
    for (let i = 0; i < pts.length - 1; i++) {
        const base = i * 2;
        idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
}

function buildStripWithExclusion(
    pts: THREE.Vector2[], norms: THREE.Vector2[], s: number[],
    offA: number, offB: number,
    z: number, repeatM: number, vScale: number,
    excludeZones: [number, number][]
): THREE.BufferGeometry | null {
    const totalLen = s[s.length - 1];
    const segments: { start: number; end: number }[] = [];
    let validStart = 0;
    for (const [zStart, zEnd] of excludeZones) {
        if (zStart > validStart) segments.push({ start: validStart, end: zStart });
        validStart = Math.max(validStart, zEnd);
    }
    if (validStart < totalLen) segments.push({ start: validStart, end: totalLen });
    if (segments.length === 0) return null;

    const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
    for (const seg of segments) {
        const segPts: { a: THREE.Vector2, b: THREE.Vector2, dist: number }[] = [];
        const addPt = (dist: number) => {
            const pt = Utils.interpolateAlongPath(pts, norms, s, dist, 0);
            const n = Utils.interpolateNormAlongPath(pts, norms, s, dist);
            if (pt && n) {
                segPts.push({
                    a: new THREE.Vector2(pt.x + n.x * offA, pt.y + n.y * offA),
                    b: new THREE.Vector2(pt.x + n.x * offB, pt.y + n.y * offB),
                    dist
                });
            }
        };
        addPt(seg.start);
        for (let i = 0; i < pts.length; i++) {
            if (s[i] > seg.start + 0.01 && s[i] < seg.end - 0.01) {
                const p = pts[i], n = norms[i];
                segPts.push({
                    a: new THREE.Vector2(p.x + n.x * offA, p.y + n.y * offA),
                    b: new THREE.Vector2(p.x + n.x * offB, p.y + n.y * offB),
                    dist: s[i]
                });
            }
        }
        addPt(seg.end);
        
        if (segPts.length < 2) continue;
        const base = pos.length / 3;
        for (const p of segPts) {
            const u = p.dist / repeatM;
            pos.push(p.a.x, p.a.y, z, p.b.x, p.b.y, z);
            uvs.push(u, vScale, u, 0.0);
        }
        for (let i = 0; i < segPts.length - 1; i++) {
            const b = base + i * 2;
            idx.push(b, b+1, b+2, b+1, b+3, b+2);
        }
    }
    if (pos.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
}

function buildDashedLineGeoWithExclusion(
    pts: THREE.Vector2[], norms: THREE.Vector2[], s: number[],
    offset: number, z: number, width: number, dashLen: number, gapLen: number,
    excludeZones: [number, number][]
): THREE.BufferGeometry | null {
    const totalLen = s[s.length - 1];
    const pos: number[] = [], idx: number[] = [];
    const halfW = width * 0.5;
    const period = dashLen + gapLen;
    let dashStart = 0;
    while (dashStart < totalLen) {
        const dashEnd = Math.min(dashStart + dashLen, totalLen);
        const dashMid = (dashStart + dashEnd) / 2;
        let skip = false;
        for (const [zS, zE] of excludeZones) if (dashMid >= zS && dashMid <= zE) skip = true;
        
        if (!skip) {
            const p1 = Utils.interpolateAlongPath(pts, norms, s, dashStart, offset);
            const p2 = Utils.interpolateAlongPath(pts, norms, s, dashEnd, offset);
            if (p1 && p2) {
                const dir = p2.clone().sub(p1).normalize();
                const px = -dir.y * halfW, py = dir.x * halfW;
                const base = pos.length / 3;
                pos.push(p1.x+px, p1.y+py, z, p1.x-px, p1.y-py, z, p2.x+px, p2.y+py, z, p2.x-px, p2.y-py, z);
                idx.push(base, base+1, base+2, base+1, base+3, base+2);
            }
        }
        dashStart += period;
    }
    if (pos.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    return geo;
}

function buildSolidLineGeoWithExclusion(
    pts: THREE.Vector2[], norms: THREE.Vector2[], s: number[],
    offset: number, z: number, width: number,
    excludeZones: [number, number][]
): THREE.BufferGeometry | null {
    return buildStripWithExclusion(pts, norms, s, offset + width/2, offset - width/2, z, 1, 1, excludeZones);
}

import * as Cesium from 'cesium';
import * as THREE from 'three';

export function cesiumMat4ToThree(m: Cesium.Matrix4): THREE.Matrix4 {
  const a = new Array<number>(16);
  Cesium.Matrix4.toArray(m, a);
  return new THREE.Matrix4().set(
    a[0], a[4], a[8],  a[12],
    a[1], a[5], a[9],  a[13],
    a[2], a[6], a[10], a[14],
    a[3], a[7], a[11], a[15]
  );
}

export function makeEnuGroup(lon: number, lat: number, height = 0): { group: THREE.Group; inv: THREE.Matrix4 } {
  const originECEF = Cesium.Cartesian3.fromDegrees(lon, lat, height);
  const enuToEcef = Cesium.Transforms.eastNorthUpToFixedFrame(originECEF);
  const enuToEcefThree = cesiumMat4ToThree(enuToEcef);
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  group.matrix.copy(enuToEcefThree);
  const inv = enuToEcefThree.clone().invert();
  return { group, inv };
}

export function ringToLocalXY(ring: number[][], inv: THREE.Matrix4): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const v4 = new THREE.Vector4();
  const n = ring.length;
  const end = n > 1 && ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1] ? n - 1 : n;
  for (let i = 0; i < end; i++) {
    const [lon, lat, h = 0] = ring[i];
    const p = Cesium.Cartesian3.fromDegrees(lon, lat, h);
    v4.set(p.x, p.y, p.z, 1).applyMatrix4(inv);
    pts.push(new THREE.Vector2(v4.x, v4.y));
  }
  return pts;
}

export function pointInPolygon(p: THREE.Vector2, poly: THREE.Vector2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = ((yi > p.y) !== (yj > p.y)) &&
      (p.x < (xj - xi) * (p.y - yi) / ((yj - yi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function computeRoofParams(shapePts: THREE.Vector2[], height: number, roofRatio = 0.2) {
  let minX=Infinity, maxX=-Infinity, minY=Infinity, maxY=-Infinity, cx=0, cy=0;
  for (const p of shapePts) { minX=Math.min(minX,p.x); maxX=Math.max(maxX,p.x); minY=Math.min(minY,p.y); maxY=Math.max(maxY,p.y); cx+=p.x; cy+=p.y; }
  cx/=shapePts.length; cy/=shapePts.length;
  const widthX = maxX-minX, widthY=maxY-minY;
  const ridgeDir = widthX>=widthY ? new THREE.Vector2(1,0) : new THREE.Vector2(0,1);
  const perp = new THREE.Vector2(-ridgeDir.y, ridgeDir.x);
  const halfPerp = (widthX>=widthY? widthY: widthX)/2 || 1e-3;
  const roofH = Math.max(0.5, Math.min(height*Number(roofRatio||0.2), Math.max(1, height)));
  const baseLift = 0.02;
  return { minX, maxX, minY, maxY, cx, cy, widthX, widthY, ridgeDir, perp, halfPerp, roofH, baseLift };
}

export function lineSegmentIntersection(
  p1: THREE.Vector2, p2: THREE.Vector2,
  p3: THREE.Vector2, p4: THREE.Vector2
): { t1: number; t2: number } | null {
  const d1x = p2.x - p1.x, d1y = p2.y - p1.y;
  const d2x = p4.x - p3.x, d2y = p4.y - p3.y;
  const cross = d1x * d2y - d1y * d2x;
  if (Math.abs(cross) < 1e-10) return null;
  const dx = p3.x - p1.x, dy = p3.y - p1.y;
  const t1 = (dx * d2y - dy * d2x) / cross;
  const t2 = (dx * d1y - dy * d1x) / cross;
  if (t1 >= 0 && t1 <= 1 && t2 >= 0 && t2 <= 1) {
    return { t1, t2 };
  }
  return null;
}

export function mergeIntervals(intervals: [number, number][]): [number, number][] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1];
    if (sorted[i][0] <= last[1]) {
      last[1] = Math.max(last[1], sorted[i][1]);
    } else {
      merged.push(sorted[i]);
    }
  }
  return merged;
}

export function interpolateAlongPath(
  pts: THREE.Vector2[], norms: THREE.Vector2[], s: number[],
  dist: number, offset: number
): THREE.Vector2 | null {
  if (pts.length < 2) return null;
  if (dist <= 0) {
    const p = pts[0], n = norms[0];
    return new THREE.Vector2(p.x + n.x * offset, p.y + n.y * offset);
  }
  const totalLen = s[s.length - 1];
  if (dist >= totalLen) {
    const p = pts[pts.length - 1], n = norms[norms.length - 1];
    return new THREE.Vector2(p.x + n.x * offset, p.y + n.y * offset);
  }
  for (let i = 0; i < s.length - 1; i++) {
    if (dist >= s[i] && dist <= s[i + 1]) {
      const segLen = s[i + 1] - s[i];
      const t = segLen > 0 ? (dist - s[i]) / segLen : 0;
      const p0 = pts[i], p1 = pts[i + 1];
      const n0 = norms[i], n1 = norms[i + 1];
      const px = p0.x + (p1.x - p0.x) * t;
      const py = p0.y + (p1.y - p0.y) * t;
      const nx = n0.x + (n1.x - n0.x) * t;
      const ny = n0.y + (n1.y - n0.y) * t;
      const nLen = Math.hypot(nx, ny) || 1;
      return new THREE.Vector2(
        px + (nx / nLen) * offset,
        py + (ny / nLen) * offset
      );
    }
  }
  return null;
}

export function interpolateNormAlongPath(
  pts: THREE.Vector2[], norms: THREE.Vector2[], s: number[],
  dist: number
): THREE.Vector2 | null {
  if (pts.length < 2 || norms.length < 2) return null;
  if (dist <= 0) return norms[0].clone();
  const totalLen = s[s.length - 1];
  if (dist >= totalLen) return norms[norms.length - 1].clone();
  for (let i = 0; i < s.length - 1; i++) {
    if (dist >= s[i] && dist <= s[i + 1]) {
      const segLen = s[i + 1] - s[i];
      const t = segLen > 0 ? (dist - s[i]) / segLen : 0;
      const n0 = norms[i], n1 = norms[i + 1];
      const nx = n0.x + (n1.x - n0.x) * t;
      const ny = n0.y + (n1.y - n0.y) * t;
      const nLen = Math.hypot(nx, ny) || 1;
      return new THREE.Vector2(nx / nLen, ny / nLen);
    }
  }
  return null;
}

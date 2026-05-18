import * as Cesium from 'cesium';
import * as THREE from 'three';
import * as Utils from '../utils';
import { createGlowWallMaterial } from './materials';
import type { FakeCityEngine } from '../FakeCityEngine';

const WALL_HEIGHT = 50;

function animateOutlines(engine: FakeCityEngine) {
  if (engine.outlineEffects.length === 0) return;
  const elapsed = (performance.now() - engine.outlineStartTime) / 1000;
  for (const group of engine.outlineEffects) {
    if (!group) continue;
    group.traverse((obj: any) => {
      if (obj.material && obj.material.uniforms) {
        obj.material.uniforms.uTime.value = elapsed;
      }
    });
  }
  engine.outlineAnimationId = requestAnimationFrame(() => animateOutlines(engine));
}

export function showOutlineEffects(engine: FakeCityEngine, features: any[]) {
  if (!engine.threeScene) return;
  clearOutlineEffects(engine);

  let lonSum = 0, latSum = 0, count = 0;
  for (const feat of features) {
    const geom = feat?.geometry;
    if (!geom) continue;
    const collectCoords = (coords: number[][]) => {
      for (const [lon, lat] of coords) {
        lonSum += lon; latSum += lat; count++;
      }
    };
    if (geom.type === 'Polygon') collectCoords(geom.coordinates[0]);
    else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) collectCoords(poly[0]);
    } else if (geom.type === 'LineString') collectCoords(geom.coordinates);
    else if (geom.type === 'MultiLineString') {
      for (const line of geom.coordinates) collectCoords(line);
    }
  }

  if (count === 0) return;
  const origin = { lon: lonSum / count, lat: latSum / count };

  const createPoly = (ring: number[][]) => {
    const { group, inv } = Utils.makeEnuGroup(origin.lon, origin.lat, 0);
    const pts = Utils.ringToLocalXY(ring, inv);
    if (pts.length < 3) return;

    const positions: number[] = [];
    const lineDistances: number[] = [];
    const vertexHeights: number[] = [];
    const indices: number[] = [];

    let totalDist = 0;
    const n = pts.length;

    for (let i = 0; i <= n; i++) {
      const p = pts[i % n];
      const prevP = pts[(i - 1 + n) % n];
      if (i > 0) {
        totalDist += Math.hypot(p.x - prevP.x, p.y - prevP.y);
      }
      positions.push(p.x, p.y, 0);
      lineDistances.push(totalDist);
      vertexHeights.push(0);
      positions.push(p.x, p.y, WALL_HEIGHT);
      lineDistances.push(totalDist);
      vertexHeights.push(WALL_HEIGHT);

      if (i > 0) {
        const base = (i - 1) * 2;
        indices.push(base, base + 2, base + 1);
        indices.push(base + 1, base + 2, base + 3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('lineDistance', new THREE.Float32BufferAttribute(lineDistances, 1));
    geo.setAttribute('vertexHeight', new THREE.Float32BufferAttribute(vertexHeights, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = createGlowWallMaterial();
    mat.uniforms.uMaxHeight.value = WALL_HEIGHT;
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);
    engine.threeScene?.add(group);
    engine.outlineEffects.push(group);
  };

  const createLine = (coords: number[][]) => {
    const { group, inv } = Utils.makeEnuGroup(origin.lon, origin.lat, 0);
    const positions: number[] = [];
    const lineDistances: number[] = [];
    const vertexHeights: number[] = [];
    const indices: number[] = [];

    let totalDist = 0;
    const pts: THREE.Vector2[] = [];

    for (let i = 0; i < coords.length; i++) {
      const [lon, lat, h = 0] = coords[i];
      const p = Cesium.Cartesian3.fromDegrees(lon, lat, h);
      const v4 = new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(inv);
      pts.push(new THREE.Vector2(v4.x, v4.y));

      if (i > 0) {
        totalDist += pts[i].distanceTo(pts[i - 1]);
      }

      positions.push(v4.x, v4.y, 0);
      lineDistances.push(totalDist);
      vertexHeights.push(0);
      positions.push(v4.x, v4.y, WALL_HEIGHT);
      lineDistances.push(totalDist);
      vertexHeights.push(WALL_HEIGHT);

      if (i > 0) {
        const base = (i - 1) * 2;
        indices.push(base, base + 2, base + 1);
        indices.push(base + 1, base + 2, base + 3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('lineDistance', new THREE.Float32BufferAttribute(lineDistances, 1));
    geo.setAttribute('vertexHeight', new THREE.Float32BufferAttribute(vertexHeights, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = createGlowWallMaterial();
    mat.uniforms.uMaxHeight.value = WALL_HEIGHT;
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);
    engine.threeScene?.add(group);
    engine.outlineEffects.push(group);
  };

  for (const feat of features) {
    const geom = feat?.geometry;
    if (!geom) continue;
    if (geom.type === 'Polygon') createPoly(geom.coordinates[0]);
    else if (geom.type === 'MultiPolygon') for (const p of geom.coordinates) createPoly(p[0]);
    else if (geom.type === 'LineString') createLine(geom.coordinates);
    else if (geom.type === 'MultiLineString') for (const l of geom.coordinates) createLine(l);
  }

  engine.outlineStartTime = performance.now();
  animateOutlines(engine);
}

// 移除单个光效
export function removeOutlineEffect(engine: FakeCityEngine, index: number) {
  if (!engine.threeScene || index < 0 || index >= engine.outlineEffects.length) return;
  const group = engine.outlineEffects[index];
  if (group) {
    engine._disposeObject3D(group);
    engine.threeScene.remove(group);
    engine.outlineEffects[index] = null as any;
  }
}

export function clearOutlineEffects(engine: FakeCityEngine, fadeOut = false) {
  if (engine.outlineAnimationId) {
    cancelAnimationFrame(engine.outlineAnimationId);
    engine.outlineAnimationId = null;
  }
  if (fadeOut && engine.outlineEffects.length > 0) {
    const fadeStart = performance.now();
    const fadeDuration = 500;
    const fadeStep = () => {
      const progress = Math.min(1, (performance.now() - fadeStart) / fadeDuration);
      const alpha = 1 - progress;
      for (const group of engine.outlineEffects) {
        if (!group) continue;
        group.traverse((obj: any) => {
          if (obj.material && obj.material.uniforms) obj.material.uniforms.uOpacity.value = alpha;
        });
      }
      if (progress < 1) requestAnimationFrame(fadeStep);
      else removeOutlineObjects(engine);
    };
    fadeStep();
  } else {
    removeOutlineObjects(engine);
  }
}

export function removeOutlineObjects(engine: FakeCityEngine) {
  if (!engine.threeScene) return;
  for (const group of engine.outlineEffects) {
    if (!group) continue;
    engine._disposeObject3D(group);
    engine.threeScene.remove(group);
  }
  engine.outlineEffects = [];
}

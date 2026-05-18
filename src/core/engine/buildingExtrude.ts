import * as THREE from 'three';
import type { FakeCityEngine } from '../FakeCityEngine';
import * as Utils from '../utils';
import { ROOF_COLORS, WALL_COLORS, WINDOW_COLORS } from '../constants';
import { createRoofTileTexture, createFacadeTexture } from '../../materials/procedural';
import { type Overrides } from '../../rules/engine';

export function extrudeFromFeature(engine: FakeCityEngine, feat: any, featureOverride: Overrides | null): THREE.Object3D | null {
  if (!engine.threeScene) return null;
  const geom = feat?.geometry;
  if (!geom) return null;
  const props = feat?.properties || {};

  let lvlH = Number(featureOverride?.levelH);
  if (!isFinite(lvlH)) lvlH = Number(engine.params.defaultLevelHeight);
  if (!isFinite(lvlH)) lvlH = 2.8 + Math.random() * 0.7;

  let h = Number(props?.height);
  if (!isFinite(h)) h = Number(featureOverride?.height);
  let levels = Number(props?.levels);
  if (!isFinite(levels)) levels = Number(featureOverride?.levels);

  if (!isFinite(h) && isFinite(levels)) h = levels * lvlH;
  if (!isFinite(h)) {
    const rndLv = 4 + Math.floor(Math.random() * 6);
    h = rndLv * lvlH;
  }
  if (!isFinite(h)) h = ((featureOverride?.height ?? Number(engine.params.defaultHeight)) || 20);
  const minH = Number(engine.params.minHeight) || 0;
  const maxH = Number(engine.params.maxHeight) || 1e6;
  h = Math.min(Math.max(h, minH), maxH);

  const minBase = Number(props?.min_height);
  if (isFinite(minBase) && minBase > 0) h = Math.max(0, h - minBase);

  const extrudeOnePolygon = (polyCoords: number[][][]): THREE.Object3D | null => {
    const outer = polyCoords[0];
    if (!outer || outer.length < 3) return null;
    let lonSum = 0, latSum = 0;
    for (const [lon, lat] of outer) { lonSum += lon; latSum += lat; }
    const lon0 = lonSum / outer.length;
    const lat0 = latSum / outer.length;

    const { group, inv } = Utils.makeEnuGroup(lon0, lat0, 0);
    const shapePts = Utils.ringToLocalXY(outer, inv);
    const shape = new THREE.Shape(shapePts);
    for (let i = 1; i < polyCoords.length; i++) {
      const holeRing = polyCoords[i];
      const holePts = Utils.ringToLocalXY(holeRing, inv);
      const hole = new THREE.Path(holePts);
      shape.holes.push(hole);
    }

    const extrudeGeom = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });

    let wallMat: THREE.MeshStandardMaterial;
    if (engine.params.useProceduralTex) {
      wallMat = engine._getWallMat(engine.params.wallTex);
      (wallMat.map as THREE.Texture).repeat.set(engine.params.wallScale, engine.params.wallScale);
    } else {
      wallMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(engine.params.color),
        wireframe: engine.params.wireframe, metalness: 0.1, roughness: 0.9
      });
    }

    const roofColor = ROOF_COLORS[engine.params.roofTex] ?? 0xc8c8c8;
    const capMat = new THREE.MeshStandardMaterial({ color: roofColor, metalness: 0.0, roughness: 0.9 });
    const mesh = new THREE.Mesh(extrudeGeom, [capMat, wallMat]);
    mesh.castShadow = engine.renderSettings.shadows;
    mesh.receiveShadow = engine.renderSettings.shadows;
    group.add(mesh);

    // Roof
    const roofMesh = buildGabledRoof(engine, shapePts, h);
    if (roofMesh) {
      if (engine.params.useProceduralTex) {
        const roofTex = createRoofTileTexture({ anisotropy: engine.renderer?.capabilities.getMaxAnisotropy() || 1 });
        roofTex.repeat.set(engine.params.roofScale, engine.params.roofScale);
        (roofMesh.material as THREE.MeshStandardMaterial).map = roofTex;
        (roofMesh.material as THREE.MeshStandardMaterial).color = new THREE.Color(0xffffff);
      }
      roofMesh.renderOrder = 1;
      roofMesh.castShadow = engine.renderSettings.shadows;
      roofMesh.receiveShadow = engine.renderSettings.shadows;
      group.add(roofMesh);

      const skirt = buildRoofSkirt(engine, shapePts, h, roofMesh);
      if (skirt) {
        if (engine.params.useProceduralTex) {
          const skirtTex = createRoofTileTexture({ anisotropy: engine.renderer?.capabilities.getMaxAnisotropy() || 1 });
          skirtTex.repeat.set(engine.params.roofScale, engine.params.roofScale);
          (skirt.material as THREE.MeshStandardMaterial).map = skirtTex;
          (skirt.material as THREE.MeshStandardMaterial).color = new THREE.Color(0xffffff);
        }
        skirt.castShadow = engine.renderSettings.shadows;
        skirt.receiveShadow = engine.renderSettings.shadows;
        group.add(skirt);
      }
    }

    // Facade Generation
    try {
      const nPts = shapePts.length;
      const center = new THREE.Vector2(0, 0);
      for (const p of shapePts) { center.x += p.x; center.y += p.y; }
      center.multiplyScalar(1 / Math.max(1, nPts));

      for (let i = 0; i < nPts; i++) {
        const a = shapePts[i];
        const b = shapePts[(i + 1) % nPts];
        const edge = new THREE.Vector2().subVectors(b, a);
        const L = edge.length();
        if (L < 2.0) continue;

        const edgeDir = edge.clone().multiplyScalar(1 / L);
        const nCand = new THREE.Vector2(-edgeDir.y, edgeDir.x);
        const mid = new THREE.Vector2((a.x + b.x) / 2, (a.y + b.y) / 2);
        const toOut = new THREE.Vector2().subVectors(mid, center);
        const outward = (toOut.dot(nCand) > 0) ? nCand : nCand.multiplyScalar(-1);

        let tex: THREE.Texture | null = null;
        if (engine.params.useProceduralTex) {
          const style = (engine.params as any).facadeStyle ?? 'residential';
          const wwr = (engine.params as any).facadeWWR ?? 0.5;
          const windowColor = WINDOW_COLORS[engine.params.windowTex] ?? '#7aa7d9';
          const wallOpts = WALL_COLORS[engine.params.wallTex] || WALL_COLORS.brick;
          const wwrKey = Math.round(wwr * 20) / 20;
          const tileKey = `facade_${style}_${wwrKey}_${engine.params.wallTex}_${engine.params.windowTex}`;

          if (!engine.textureCache[tileKey]) {
            engine.textureCache[tileKey] = createFacadeTexture(engine.params.moduleW, lvlH, {
              levels: 1, levelH: lvlH, moduleW: engine.params.moduleW, style, wwr: wwrKey,
              wallColor: wallOpts.colorA, windowColor, anisotropy: engine.renderer?.capabilities.getMaxAnisotropy() || 1,
            });
          }
          tex = engine.textureCache[tileKey];
        }

        const eps = 0.15;
        const pos = new Float32Array([0, 0, 0, L, 0, 0, L, 0, h, 0, 0, h]);
        const idx = new Uint16Array([0, 2, 1, 0, 3, 2]);
        const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setIndex(new THREE.BufferAttribute(idx, 1));
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        geo.computeVertexNormals();

        const m = new THREE.MeshStandardMaterial({
          color: 0xffffff, metalness: 0.0, roughness: 0.95, side: THREE.DoubleSide,
          polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
        });
        if (tex) {
          const facadeTex = tex.clone();
          facadeTex.needsUpdate = true;
          facadeTex.wrapS = THREE.RepeatWrapping;
          facadeTex.wrapT = THREE.RepeatWrapping;
          facadeTex.repeat.set(L / engine.params.moduleW, Math.max(1, Math.round(h / lvlH)));
          m.map = facadeTex;
        }
        const facade = new THREE.Mesh(geo, m);
        facade.renderOrder = 10;
        const rot = Math.atan2(edgeDir.y, edgeDir.x);
        facade.position.set(a.x + outward.x * eps, a.y + outward.y * eps, 0);
        facade.rotation.set(0, 0, rot);
        group.add(facade);
      }
    } catch (e) { }

    // Z轴翻转（倒挂）
    if (engine.params.flipBuilding) {
      group.scale.z = -1;
    }

    engine.threeScene!.add(group);
    engine.extrudedProps.set(group, props);
    return group;
  };

  let result: THREE.Object3D | null = null;
  if (geom.type === 'Polygon') {
    result = extrudeOnePolygon(geom.coordinates as number[][][]);
  } else if (geom.type === 'MultiPolygon') {
    const container = new THREE.Group();
    for (const poly of geom.coordinates as number[][][][]) {
      const g = extrudeOnePolygon(poly);
      if (g) container.add(g);
    }
    if (container.children.length > 0) {
      engine.threeScene!.add(container);
      result = container;
    }
  }
  return result;
}

export function buildGabledRoof(engine: FakeCityEngine, shapePts: THREE.Vector2[], height: number): THREE.Mesh | null {
  if (engine.params.roofStyle === 'flat') return null;
  const rp = Utils.computeRoofParams(shapePts, height, engine.params.roofRatio);
  const nx = Math.max(6, Math.min(12, Math.round((rp.widthX > rp.widthY ? 10 : 8))));
  const ny = Math.max(6, Math.min(12, Math.round((rp.widthY >= rp.widthX ? 10 : 8))));
  const dx = (rp.maxX - rp.minX) / nx;
  const dy = (rp.maxY - rp.minY) / ny;
  const positions: number[] = [];
  const uvs: number[] = [];

  function roofZ(x: number, y: number) {
    const d = Math.abs((x - rp.cx) * rp.perp.x + (y - rp.cy) * rp.perp.y);
    const t = Math.min(1, d / rp.halfPerp);
    return height + (1 - t) * rp.roofH + rp.baseLift;
  }

  for (let ix = 0; ix < nx; ix++) {
    for (let iy = 0; iy < ny; iy++) {
      const x0 = rp.minX + ix * dx, x1 = x0 + dx;
      const y0 = rp.minY + iy * dy, y1 = y0 + dy;
      const tri1 = [new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y0), new THREE.Vector2(x1, y1)];
      const tri2 = [new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y1), new THREE.Vector2(x0, y1)];
      const c1 = new THREE.Vector2((x0 + x1) / 2, (y0 + y1) / 2);
      if (Utils.pointInPolygon(c1, shapePts)) {
        for (const v of tri1) { positions.push(v.x, v.y, roofZ(v.x, v.y)); uvs.push(0, 0); }
        for (const v of tri2) { positions.push(v.x, v.y, roofZ(v.x, v.y)); uvs.push(0, 0); }
      }
    }
  }
  if (positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(engine.params.color).offsetHSL(0, 0, -0.2),
    metalness: 0.1, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
  });
  const mesh = new THREE.Mesh(geo, mat);
  (mesh.userData as any).roofParams = rp;
  return mesh;
}

export function buildRoofSkirt(engine: FakeCityEngine, shapePts: THREE.Vector2[], height: number, roofMesh: THREE.Mesh): THREE.Mesh | null {
  const rp = (roofMesh.userData as any)?.roofParams;
  if (!rp) return null;
  function roofZ(x: number, y: number) {
    const d = Math.abs((x - rp.cx) * rp.perp.x + (y - rp.cy) * rp.perp.y);
    const t = Math.min(1, d / rp.halfPerp);
    return height + (1 - t) * rp.roofH + rp.baseLift;
  }
  const positions: number[] = [];
  const n = shapePts.length;
  const stepBase = Math.max(rp.widthX, rp.widthY) / 40;
  for (let i = 0; i < n; i++) {
    const a = shapePts[i];
    const b = shapePts[(i + 1) % n];
    const seg = b.clone().sub(a);
    const segLen = seg.length();
    const steps = Math.max(1, Math.ceil(segLen / stepBase));
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps, t1 = (s + 1) / steps;
      const p0 = new THREE.Vector2(a.x + seg.x * t0, a.y + seg.y * t0);
      const p1 = new THREE.Vector2(a.x + seg.x * t1, a.y + seg.y * t1);
      const z0t = roofZ(p0.x, p0.y), z1t = roofZ(p1.x, p1.y);
      const z0b = height, z1b = height;
      positions.push(p0.x, p0.y, z0t, p0.x, p0.y, z0b, p1.x, p1.y, z1t, p0.x, p0.y, z0b, p1.x, p1.y, z1b, p1.x, p1.y, z1t);
    }
  }
  if (positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(engine.params.color).offsetHSL(0, 0, -0.25),
    metalness: 0.1, roughness: 0.85, side: THREE.DoubleSide
  });
  return new THREE.Mesh(geo, mat);
}

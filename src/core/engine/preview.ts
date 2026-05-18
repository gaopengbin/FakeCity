import * as Cesium from 'cesium';
import * as THREE from 'three';
import type { FakeCityEngine } from '../FakeCityEngine';

export function addLineString(coords: [number, number][], positions: number[], centerLon: number, centerLat: number) {
  for (let i = 0; i < coords.length - 1; i++) {
    const p1 = geoToCartesian(coords[i][0], coords[i][1], centerLon, centerLat);
    const p2 = geoToCartesian(coords[i + 1][0], coords[i + 1][1], centerLon, centerLat);
    positions.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
  }
}

export function geoToCartesian(lon: number, lat: number, centerLon: number, centerLat: number): THREE.Vector3 {
  // 简化计算：以中心点为原点的局部坐标（米）
  const metersPerDegLon = 111320 * Math.cos(centerLat * Math.PI / 180);
  const metersPerDegLat = 110540;
  const x = (lon - centerLon) * metersPerDegLon;
  const y = (lat - centerLat) * metersPerDegLat;
  return new THREE.Vector3(x, y, 0.5); // 稍微抬高避免和地面重叠
}

export function extractCoords(geometry: any): [number, number][] {
  const coords: [number, number][] = [];
  if (!geometry) return coords;

  if (geometry.type === 'Point') {
    coords.push(geometry.coordinates as [number, number]);
  } else if (geometry.type === 'MultiPoint' || geometry.type === 'LineString') {
    coords.push(...(geometry.coordinates as [number, number][]));
  } else if (geometry.type === 'MultiLineString' || geometry.type === 'Polygon') {
    for (const ring of geometry.coordinates as [number, number][][]) {
      coords.push(...ring);
    }
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates as [number, number][][][]) {
      for (const ring of poly) {
        coords.push(...ring);
      }
    }
  }
  return coords;
}

export function renderGeoJSONPreview(engine: FakeCityEngine, geojson: GeoJSON.FeatureCollection) {
  if (!engine.threeScene) return;

  // 清除旧的预览
  if (engine._previewGroup) {
    engine._disposeObject3D(engine._previewGroup);
    engine.threeScene.remove(engine._previewGroup);
  }

  engine._previewGroup = new THREE.Group();
  engine._previewGroup.name = 'geojson_preview';
  engine._previewFeatures = geojson.features;

  // 计算中心点
  let sumLon = 0, sumLat = 0, count = 0;
  for (const feature of geojson.features) {
    const coords = extractCoords(feature.geometry);
    for (const [lon, lat] of coords) {
      sumLon += lon;
      sumLat += lat;
      count++;
    }
  }
  const centerLon = count > 0 ? sumLon / count : 0;
  const centerLat = count > 0 ? sumLat / count : 0;
  engine._previewCenter = { lon: centerLon, lat: centerLat };

  // 为每个 feature 创建独立的对象（支持点击选择）
  const lineMaterial = new THREE.LineBasicMaterial({ color: 0xffff00, opacity: 0.8, transparent: true });
  const polygonMaterial = new THREE.LineBasicMaterial({ color: 0x3b82f6, opacity: 0.8, transparent: true });

  for (let i = 0; i < geojson.features.length; i++) {
    const feature = geojson.features[i];
    const geom = feature.geometry;
    if (!geom) continue;

    const positions: number[] = [];

    if (geom.type === 'Point') {
      const [lon, lat] = geom.coordinates as [number, number];
      const pos = geoToCartesian(lon, lat, centerLon, centerLat);
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(2, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0x00ff00 })
      );
      sphere.position.copy(pos);
      sphere.userData.featureIndex = i;
      engine._previewGroup.add(sphere);
    } else if (geom.type === 'MultiPoint') {
      for (const coord of geom.coordinates as [number, number][]) {
        const pos = geoToCartesian(coord[0], coord[1], centerLon, centerLat);
        const sphere = new THREE.Mesh(
          new THREE.SphereGeometry(2, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0x00ff00 })
        );
        sphere.position.copy(pos);
        sphere.userData.featureIndex = i;
        engine._previewGroup.add(sphere);
      }
    } else if (geom.type === 'LineString') {
      addLineString(geom.coordinates as [number, number][], positions, centerLon, centerLat);
    } else if (geom.type === 'MultiLineString') {
      for (const line of geom.coordinates as [number, number][][]) {
        addLineString(line, positions, centerLon, centerLat);
      }
    } else if (geom.type === 'Polygon') {
      for (const ring of geom.coordinates as [number, number][][]) {
        addLineString(ring, positions, centerLon, centerLat);
      }
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates as [number, number][][][]) {
        for (const ring of poly) {
          addLineString(ring, positions, centerLon, centerLat);
        }
      }
    }

    if (positions.length > 0) {
      const bufferGeom = new THREE.BufferGeometry();
      bufferGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      const isPolygon = geom.type === 'Polygon' || geom.type === 'MultiPolygon';
      const line = new THREE.LineSegments(bufferGeom, isPolygon ? polygonMaterial.clone() : lineMaterial.clone());
      line.userData.featureIndex = i;
      engine._previewGroup.add(line);
    }
  }

  // 放置到中心点的 Cesium 位置
  const cartesian = Cesium.Cartesian3.fromDegrees(centerLon, centerLat, 0);
  engine._previewGroup.position.set(cartesian.x, cartesian.y, cartesian.z);

  // 旋转到地球切面
  const transform = Cesium.Transforms.eastNorthUpToFixedFrame(cartesian);
  const rotation = new THREE.Matrix4().fromArray(Cesium.Matrix4.toArray(transform));
  rotation.setPosition(0, 0, 0);
  engine._previewGroup.setRotationFromMatrix(rotation);

  engine.threeScene.add(engine._previewGroup);
}

export function pickPreviewFeature(engine: FakeCityEngine, screenX: number, screenY: number): GeoJSON.Feature | null {
  if (!engine._previewGroup || !engine.camera || !engine.renderer) return null;

  const rect = engine.renderer.domElement.getBoundingClientRect();
  engine._mouse.x = ((screenX - rect.left) / rect.width) * 2 - 1;
  engine._mouse.y = -((screenY - rect.top) / rect.height) * 2 + 1;

  engine._raycaster.setFromCamera(engine._mouse, engine.camera);
  engine._raycaster.params.Line = { threshold: 5 }; // 线条拾取容差

  const intersects = engine._raycaster.intersectObjects(engine._previewGroup.children, true);
  if (intersects.length > 0) {
    const hit = intersects[0].object;
    const featureIndex = hit.userData.featureIndex;
    if (featureIndex !== undefined && engine._previewFeatures[featureIndex]) {
      return engine._previewFeatures[featureIndex];
    }
  }
  return null;
}

export function highlightPreviewFeature(engine: FakeCityEngine, featureIndex: number) {
  // 恢复之前的高亮
  if (engine._highlightedPreview) {
    const mat = (engine._highlightedPreview as any).material;
    if (mat) mat.color?.setHex(mat.userData?.originalColor || 0xffff00);
  }

  if (!engine._previewGroup) return;

  // 查找并高亮
  for (const child of engine._previewGroup.children) {
    if (child.userData.featureIndex === featureIndex) {
      const mat = (child as any).material;
      if (mat && mat.color) {
        mat.userData = mat.userData || {};
        mat.userData.originalColor = mat.color.getHex();
        mat.color.setHex(0xff0000); // 红色高亮
      }
      engine._highlightedPreview = child;
      break;
    }
  }
}

import * as Cesium from 'cesium';
import * as THREE from 'three';
import type { FakeCityEngine } from '../FakeCityEngine';

export function selectBuilding(engine: FakeCityEngine, building: THREE.Object3D | null) {
  if (engine._selectionHelper) {
    engine.threeScene?.remove(engine._selectionHelper);
    engine._selectionHelper.traverse((o: any) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    engine._selectionHelper = null;
  }

  engine.selectedBuilding = building;
  engine.selectedFeature = building ? engine.buildingFeatureMap.get(building) : null;
  engine.selectedAttrs = {};

  if (building && engine.threeScene) {
    engine._selectionHelper = new THREE.Group();

    building.traverse((child) => {
      if (child instanceof THREE.Mesh && child.geometry) {
        const edges = new THREE.EdgesGeometry(child.geometry, 30);
        const lineMat = new THREE.LineBasicMaterial({
          color: 0x00ffff,
          linewidth: 2,
          transparent: true,
          opacity: 0.9,
          depthTest: true,
        });
        const wireframe = new THREE.LineSegments(edges, lineMat);

        child.getWorldPosition(wireframe.position);
        child.getWorldQuaternion(wireframe.quaternion);
        child.getWorldScale(wireframe.scale);

        engine._selectionHelper!.add(wireframe);
      }
    });

    engine.threeScene.add(engine._selectionHelper);
  }

  engine.onBuildingSelect?.(building, engine.selectedFeature);
}

export function syncCamera(engine: FakeCityEngine) {
  if (!engine.viewer || !engine.camera) return;
  const cv = engine.viewer.camera;
  const frustum = cv.frustum as Cesium.PerspectiveFrustum;

  if (frustum.aspectRatio !== undefined) {
    engine.camera.aspect = frustum.aspectRatio;
  }

  engine.camera.near = frustum.near;
  engine.camera.far = frustum.far;

  if (frustum.fovy !== undefined) {
    engine.camera.fov = Cesium.Math.toDegrees(frustum.fovy);
  }
  engine.camera.updateProjectionMatrix();

  const pos = cv.positionWC;
  const dir = cv.directionWC;
  const up = cv.upWC;
  engine.camera.position.set(pos.x, pos.y, pos.z);
  const target = new Cesium.Cartesian3(pos.x + dir.x, pos.y + dir.y, pos.z + dir.z);
  engine.camera.up.set(up.x, up.y, up.z);
  engine.camera.lookAt(target.x, target.y, target.z);
}

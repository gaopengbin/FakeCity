import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { FakeCityEngine } from '../FakeCityEngine';
import { type LayerType } from '../LayerManager';

export async function exportGLB(engine: FakeCityEngine) {
  const allObjects: THREE.Object3D[] = [];
  const types: LayerType[] = ['building', 'road', 'facility', 'vegetation', 'pipeline', 'pipePoint'];
  for (const type of types) {
    allObjects.push(...(engine.generatedObjects[type] ?? []));
  }

  if (allObjects.length === 0) {
    throw new Error('没有可导出的模型，请先生成');
  }

  engine.onStatusChange?.('正在导出 GLB...');

  const exportGroup = new THREE.Group();
  exportGroup.name = 'FakeCity_Export';

  for (const obj of allObjects) {
    if (obj.visible) {
      exportGroup.add(obj.clone());
    }
  }

  const exporter = new GLTFExporter();

  return new Promise<void>((resolve, reject) => {
    exporter.parse(
      exportGroup,
      (result) => {
        let blob: Blob;
        if (result instanceof ArrayBuffer) {
          blob = new Blob([result], { type: 'application/octet-stream' });
        } else {
          const json = JSON.stringify(result, null, 2);
          blob = new Blob([json], { type: 'application/json' });
        }

        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `fakecity_export_${Date.now()}.glb`;
        a.click();
        URL.revokeObjectURL(url);

        engine.onStatusChange?.('导出完成');
        setTimeout(() => engine.onStatusChange?.(''), 2000);
        resolve();
      },
      (error) => {
        engine.onStatusChange?.('导出失败');
        reject(error);
      },
      { binary: true }
    );
  });
}

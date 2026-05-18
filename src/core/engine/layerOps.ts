import * as THREE from 'three';
import type { FakeCityEngine } from '../FakeCityEngine';
import { type LayerType } from '../LayerManager';

export function disposeObject3D(_engine: FakeCityEngine, obj: THREE.Object3D) {
  obj.traverse((o: any) => {
    if (o.geometry) { o.geometry.dispose?.(); }
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.map) m.map.dispose?.();
        m.dispose?.();
      }
    }
  });
}

export function clearByType(engine: FakeCityEngine, type: LayerType) {
  if (!engine.threeScene) return;
  const objects = engine.generatedObjects[type] ?? [];
  for (const obj of objects) {
    disposeObject3D(engine, obj);
    engine.threeScene.remove(obj);
  }
  engine.generatedObjects[type] = [];
  for (const layer of engine.layerManager.getLayersByType(type)) {
    engine.layerManager.setLayerGenerated(layer.id, false);
  }
}

export function removeLayer(engine: FakeCityEngine, layerId: string) {
  const layer = engine.layerManager.getLayer(layerId);
  if (!layer) return;

  if (layer.type === 'model') {
    const allLayers = engine.layerManager.getAllLayers();
    const sourceLayer = allLayers.find(l => l.name === layer.name && l.type !== 'model');
    const sourceType = sourceLayer?.type ?? 'building';
    clearByType(engine, sourceType);
  } else if (layer.generated) {
    const sameTypeLayers = engine.layerManager.getLayersByType(layer.type).filter(l => l.generated);
    if (sameTypeLayers.length === 1) {
      clearByType(engine, layer.type);
    }
    const modelLayers = engine.layerManager.getLayersByType('model').filter(l => l.name === layer.name);
    for (const ml of modelLayers) {
      engine.layerManager.removeLayer(ml.id);
    }
  }

  const ds = engine.layerDataSources.get(layerId);
  if (ds) {
    engine.viewer?.dataSources.remove(ds, true);
    engine.layerDataSources.delete(layerId);
  }

  engine.layerManager.removeLayer(layerId);
  engine.onLayerChange?.();
}

export function removeLayersByType(engine: FakeCityEngine, type: LayerType) {
  clearByType(engine, type);
  const layers = engine.layerManager.getLayersByType(type);
  for (const layer of layers) {
    engine.layerManager.removeLayer(layer.id);
  }
  engine.onLayerChange?.();
}

export function setTypeVisibility(engine: FakeCityEngine, type: LayerType, visible: boolean) {
  const objects = engine.generatedObjects[type] ?? [];
  for (const obj of objects) {
    obj.visible = visible;
  }
}

export function setVectorPreviewVisibility(engine: FakeCityEngine, visible: boolean) {
  for (const ds of engine.dataSources) {
    ds.show = visible;
  }
  for (const ds of engine.layerDataSources.values()) {
    ds.show = visible;
  }
  if (engine._previewGroup) {
    engine._previewGroup.visible = visible;
  }
}

export function setLayerPreviewVisibility(engine: FakeCityEngine, layerId: string, visible: boolean) {
  const ds = engine.layerDataSources.get(layerId);
  if (ds) {
    ds.show = visible;
  }
}

export function getVectorPreviewVisibility(engine: FakeCityEngine): boolean {
  const dsVisible = engine.dataSources.some(ds => ds.show);
  const layerDsVisible = Array.from(engine.layerDataSources.values()).some(ds => ds.show);
  const previewVisible = engine._previewGroup?.visible ?? false;
  return dsVisible || layerDsVisible || previewVisible;
}

export function clearAll(engine: FakeCityEngine) {
  const types: LayerType[] = ['building', 'road', 'facility', 'vegetation', 'pipeline', 'pipePoint', 'model', 'unknown'];
  for (const type of types) {
    clearByType(engine, type);
  }
  engine.extrudedProps.clear();
  engine.buildingFeatureMap.clear();
  engine.buildingAttrsMap.clear();
  engine.buildingSeedMap.clear();
  engine.selectBuilding(null);
}

export function resetAll(engine: FakeCityEngine) {
  clearAll(engine);
  engine.layerManager.clearAll();
  for (const ds of engine.dataSources) {
    engine.viewer?.dataSources.remove(ds, true);
  }
  engine.dataSources = [];
  for (const ds of engine.layerDataSources.values()) {
    engine.viewer?.dataSources.remove(ds, true);
  }
  engine.layerDataSources.clear();

  if (engine._previewGroup && engine.threeScene) {
    disposeObject3D(engine, engine._previewGroup);
    engine.threeScene.remove(engine._previewGroup);
    engine._previewGroup = null;
  }
}

export async function stopGeneration(engine: FakeCityEngine) {
  try {
    await fetch(`${engine.backendUrl}/cancel`, { method: 'POST' });
  } catch (e) {
    console.warn('Failed to cancel backend:', e);
  }

  if (engine._abortController) {
    engine._abortController.abort();
    engine._abortController = null;
  }
  engine._isGenerating = false;
  engine.onGeneratingChange?.(false);
  engine.clearOutlineEffects();
  engine.onStatusChange?.('已停止');
  setTimeout(() => engine.onStatusChange?.(''), 2000);
}

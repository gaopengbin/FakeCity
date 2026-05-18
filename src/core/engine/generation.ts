import * as Cesium from 'cesium';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { FakeCityEngine } from '../FakeCityEngine';
import * as Utils from '../utils';
import { type LayerType } from '../LayerManager';
import { processRoads } from '../roads';
import { runRules } from '../../rules/engine';
import {
  renderPipelines, type PipelineFeature,
  createGateValve, createBallValve, createButterflyValve,
  createManhole, createFireHydrant, createFlowMeter,
  createStreetLamp, createElectricalBox,
  PIPE_DEFAULTS, preprocessPipelines, diagnosePipelines,
} from '../pipeline';
import { extrudeFromFeature } from './buildingExtrude';

export async function generateByType(engine: FakeCityEngine, type: LayerType) {
  if (!engine.threeScene) return;
  if (engine._isGenerating) {
    engine.onStatusChange?.('正在生成中，请稍候...');
    return;
  }

  const features = engine.layerManager.getFeaturesByType(type);
  if (features.length === 0) {
    engine.onStatusChange?.(`没有${engine.layerManager.getTypeLabel(type)}数据`);
    setTimeout(() => engine.onStatusChange?.(''), 2000);
    return;
  }

  const fieldMapping = engine._getFieldMappingForType(type);

  engine._isGenerating = true;
  engine.onGeneratingChange?.(true);
  engine._abortController = new AbortController();

  try {
    engine.clearByType(type);

    engine.showOutlineEffects(features);
    engine.onStatusChange?.(`生成${engine.layerManager.getTypeLabel(type)}中...`);
    await new Promise(r => setTimeout(r, 300));

    const rpkId = engine.rpkByType[type] || '';

    if (type === 'building') {
      if (rpkId) {
        fetch(`${engine.backendUrl}/resume`, { method: 'POST' }).catch(() => { });
        const buildingLayers = engine.layerManager.getLayersByType('building');
        const layerName = buildingLayers.length > 0 ? buildingLayers[0].name : 'building';
        await generateWithBackend(engine, features, fieldMapping, layerName, type, rpkId);
      } else {
        for (const f of features) {
          if (engine._abortController?.signal.aborted) break;
          let featureOverride: any = null;
          if (engine.compiledRule) {
            featureOverride = runRules(engine.compiledRule, { props: f.properties || {} });
          }
          const mappedAttrs = engine._extractMappedAttrs(f, fieldMapping);
          if (mappedAttrs.height && featureOverride) {
            featureOverride.height = mappedAttrs.height;
          }
          const group = extrudeFromFeature(engine, f, featureOverride);
          if (group) {
            engine.generatedObjects.building.push(group);
            engine.buildingFeatureMap.set(group, f);
          }
        }
      }
    } else if (type === 'vegetation' || type === 'facility' || type === 'unknown') {
      if (rpkId) {
        fetch(`${engine.backendUrl}/resume`, { method: 'POST' }).catch(() => { });
        const layers = engine.layerManager.getLayersByType(type);
        const layerName = layers.length > 0 ? layers[0].name : type;
        await generateWithBackend(engine, features, fieldMapping, layerName, type, rpkId);
      } else {
        engine.onStatusChange?.(`${engine.layerManager.getTypeLabel(type)}需要选择 RPK 规则生成`);
      }
    } else if (type === 'road') {
      let roadWidth = engine.params.roadWidth;
      if (fieldMapping.widthField) {
        const firstWidth = engine._extractMappedAttrs(features[0], fieldMapping).width;
        if (firstWidth) roadWidth = firstWidth;
      }
      const roadObjects: THREE.Object3D[] = [];
      processRoads(features, engine.threeScene!, roadObjects, {
        road: engine._getRoadMat(),
        sidewalk: engine._getSidewalkMat(),
        line: engine._getLaneLineMat()
      }, roadWidth);
      engine.generatedObjects.road.push(...roadObjects);
    } else if (type === 'pipeline') {
      const mappedFeatures = features.map(f => {
        const mapped = engine._extractMappedAttrs(f, fieldMapping);
        return {
          ...f,
          properties: {
            ...f.properties,
            ...(mapped.diameter ? { diameter: mapped.diameter } : {}),
            ...(mapped.depth ? { depth: mapped.depth } : {}),
            ...(mapped.material ? { material: mapped.material } : {}),
            ...(mapped.type ? { pipeType: mapped.type } : {}),
          }
        };
      });
      const pipelineObjects = generatePipelines(engine, mappedFeatures);
      engine.generatedObjects.pipeline.push(...pipelineObjects);
    } else if (type === 'pipePoint') {
      const pipePointObjects = generatePipePoints(engine, features);
      engine.generatedObjects.pipePoint.push(...pipePointObjects);
    }

    if (!engine._abortController?.signal.aborted) {
      for (const layer of engine.layerManager.getLayersByType(type)) {
        engine.layerManager.setLayerGenerated(layer.id, true);
      }
      engine.onStatusChange?.(`${engine.layerManager.getTypeLabel(type)}生成完成`);
    }
  } catch (e: any) {
    if (e.name !== 'AbortError') {
      console.error('Generation error:', e);
      engine.onStatusChange?.(`生成失败: ${e.message}`);
    }
  } finally {
    engine._isGenerating = false;
    engine.onGeneratingChange?.(false);
    engine._abortController = null;
    engine.clearOutlineEffects(true);
    setTimeout(() => {
      if (!engine._isGenerating) engine.onStatusChange?.('');
    }, 3000);
  }
}

export async function fetchWithTimeout(engine: FakeCityEngine, url: string, options: RequestInit, timeout: number): Promise<Response> {
  if (engine._abortController?.signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const timeoutId = setTimeout(() => {
    engine._abortController?.abort();
  }, timeout);

  try {
    const response = await fetch(url, {
      ...options,
      signal: engine._abortController?.signal,
    });
    return response;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function generateWithBackend(engine: FakeCityEngine, features: any[], fieldMapping: import('../LayerManager').FieldMapping = {}, layerName: string, type: LayerType, rpkId: string) {
  const loader = new GLTFLoader();

  const tasks: Array<{
    footprint: number[][];
    originLon: number;
    originLat: number;
    feature: any;
    mappedAttrs: Record<string, any>;
  }> = [];

  for (const f of features) {
    const geom = f?.geometry;
    if (!geom) continue;

    const polygons = geom.type === 'Polygon' ? [geom.coordinates]
      : geom.type === 'MultiPolygon' ? geom.coordinates : [];

    for (const polyCoords of polygons) {
      const outer = polyCoords[0];
      if (!outer || outer.length < 3) continue;

      let lonSum = 0, latSum = 0;
      for (const [lon, lat] of outer) { lonSum += lon; latSum += lat; }
      const originLon = lonSum / outer.length;
      const originLat = latSum / outer.length;

      const { inv } = Utils.makeEnuGroup(originLon, originLat, 0);
      const footprint: number[][] = [];
      for (const [lon, lat] of outer) {
        const p = Cesium.Cartesian3.fromDegrees(lon, lat, 0);
        const v4 = new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(inv);
        footprint.push([v4.x, v4.y]);
      }

      tasks.push({ footprint, originLon, originLat, feature: f, mappedAttrs: engine._extractMappedAttrs(f, fieldMapping) });
    }
  }

  if (tasks.length === 0) return;

  let completed = 0, success = 0, failed = 0;
  const glbUrls: string[] = [];

  for (const task of tasks) {
    if (engine._abortController?.signal.aborted) {
      engine.onStatusChange?.(`已停止: ${success}成功, ${failed}失败`);
      return;
    }

    try {
      engine.onStatusChange?.(`生成${engine.layerManager.getTypeLabel(type)} ${completed + 1}/${tasks.length}...`);

      const seed = Math.floor(Math.random() * 10000);
      const attrs = task.mappedAttrs || {};

      const resp = await fetchWithTimeout(engine,
        `${engine.backendUrl}/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            footprint: task.footprint,
            rpkId: rpkId,
            startRule: 'Lot',
            attrs,
            seed,
            origin: { lon: task.originLon, lat: task.originLat, h: 0 },
          })
        },
        engine.REQUEST_TIMEOUT
      );

      if (!resp.ok) {
        if (resp.status === 499) {
          throw new Error('499 cancelled');
        }
        throw new Error(await resp.text());
      }

      const result = await resp.json();
      const glbUrl = `${engine.backendUrl}${result.glbUrl}`;

      if (engine._abortController?.signal.aborted) {
        engine.onStatusChange?.(`已停止: ${success}成功, ${failed}失败`);
        return;
      }

      const gltf = await new Promise<any>((resolve, reject) => {
        loader.load(glbUrl, resolve, undefined, reject);
      });

      if (engine._abortController?.signal.aborted) {
        engine.onStatusChange?.(`已停止: ${success}成功, ${failed}失败`);
        return;
      }

      const { group } = Utils.makeEnuGroup(task.originLon, task.originLat, 0);
      gltf.scene.rotation.x = engine.params.flipGlbModel ? Math.PI / 2 : -Math.PI / 2;
      group.add(gltf.scene);
      gltf.scene.scale.z = -1;
      gltf.scene.rotation.y = engine.params.glbRotationY ?? 0;

      engine.threeScene!.add(group);
      engine.generatedObjects[type].push(group);
      engine.buildingFeatureMap.set(group, task.feature);
      engine.buildingAttrsMap.set(group, attrs);
      engine.buildingSeedMap.set(group, seed);
      glbUrls.push(glbUrl);
      success++;

      engine.removeOutlineEffect(completed);
    } catch (e: any) {
      if (e.name === 'AbortError') {
        engine.onStatusChange?.(`已停止: ${success}成功, ${failed}失败`);
        return;
      }
      if (e.message?.includes('499') || e.message?.includes('cancelled')) {
        engine.onStatusChange?.(`已停止: ${success}成功, ${failed}失败`);
        return;
      }
      console.error('Backend generation failed:', e);
      failed++;
      engine.removeOutlineEffect(completed);
    }
    completed++;
  }

  engine.onStatusChange?.(`${engine.layerManager.getTypeLabel(type)}生成完成: ${success}成功, ${failed}失败`);

  if (glbUrls.length > 0 && layerName) {
    engine.layerManager.addModelLayer(layerName, glbUrls);
  }
}

export function generatePipelines(engine: FakeCityEngine, features: any[]): THREE.Object3D[] {
  if (!engine.threeScene) return [];

  console.log('[Pipeline] 开始生成管线, 特征数:', features.length);

  let processedFeatures = features;
  if (engine.enablePipelinePreprocess) {
    const diagnostic = diagnosePipelines(features as PipelineFeature[]);
    console.log('[Pipeline] 数据诊断:', diagnostic.summary);
    if (diagnostic.issues.length > 0) {
      console.log('[Pipeline] 发现问题:', diagnostic.issues.length, '个');
      diagnostic.issues.slice(0, 10).forEach(issue => {
        console.log(`  - [${issue.severity}] ${issue.message}`);
      });
      if (diagnostic.issues.length > 10) {
        console.log(`  ... 和 ${diagnostic.issues.length - 10} 个其他问题`);
      }
    }

    const { features: preprocessed, stats } = preprocessPipelines(
      features as PipelineFeature[],
      engine.pipelinePreprocessOptions
    );
    processedFeatures = preprocessed;

    engine.onStatusChange?.(`管线预处理: 移除 ${stats.pointsRemoved} 个点, 对齐 ${stats.endpointsSnapped} 个端点, 修复 ${stats.attrsFixed} 个属性`);
  }

  let minLng = Infinity, maxLng = -Infinity;
  let minLat = Infinity, maxLat = -Infinity;

  for (const f of processedFeatures) {
    const geom = f.geometry;
    if (!geom) continue;
    const coords = geom.type === 'MultiLineString'
      ? geom.coordinates.flat()
      : geom.coordinates;
    for (const c of coords) {
      minLng = Math.min(minLng, c[0]);
      maxLng = Math.max(maxLng, c[0]);
      minLat = Math.min(minLat, c[1]);
      maxLat = Math.max(maxLat, c[1]);
    }
  }

  if (!isFinite(minLng) || !isFinite(minLat)) {
    console.warn('[Pipeline] 无有效坐标');
    return [];
  }

  const originLng = (minLng + maxLng) / 2;
  const originLat = (minLat + maxLat) / 2;

  console.log('[Pipeline] 原点:', originLng, originLat);

  const pipelineObjects = renderPipelines(processedFeatures as PipelineFeature[], {
    originLng,
    originLat,
  });

  console.log('[Pipeline] 生成对象数:', pipelineObjects.length);

  const { group } = Utils.makeEnuGroup(originLng, originLat, 0);
  for (const obj of pipelineObjects) {
    group.add(obj);
    console.log('[Pipeline] 添加到 ENU group:', obj.name, obj.children.length, '子对象');
  }

  engine.threeScene.add(group);
  return [group];
}

export function generatePipePoints(engine: FakeCityEngine, features: any[]): THREE.Object3D[] {
  if (!engine.threeScene) return [];

  console.log('[PipePoint] 开始生成管点附属物, 特征数:', features.length);

  let minLng = Infinity, maxLng = -Infinity;
  let minLat = Infinity, maxLat = -Infinity;

  for (const f of features) {
    const geom = f.geometry;
    if (!geom || geom.type !== 'Point') continue;
    const [lng, lat] = geom.coordinates;
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }

  if (!isFinite(minLng) || !isFinite(minLat)) {
    console.warn('[PipePoint] 无有效坐标');
    return [];
  }

  const originLng = (minLng + maxLng) / 2;
  const originLat = (minLat + maxLat) / 2;

  const { group } = Utils.makeEnuGroup(originLng, originLat, 0);

  const lngLatToLocal = (lng: number, lat: number, alt: number): THREE.Vector3 => {
    const originCartesian = Cesium.Cartesian3.fromDegrees(originLng, originLat, 0);
    const targetCartesian = Cesium.Cartesian3.fromDegrees(lng, lat, alt);
    const transform = Cesium.Transforms.eastNorthUpToFixedFrame(originCartesian);
    const inverseTransform = Cesium.Matrix4.inverse(transform, new Cesium.Matrix4());
    const localCartesian = Cesium.Matrix4.multiplyByPoint(inverseTransform, targetCartesian, new Cesium.Cartesian3());
    return new THREE.Vector3(localCartesian.x, localCartesian.y, localCartesian.z);
  };

  const radius = PIPE_DEFAULTS.diameter / 2;
  const depth = PIPE_DEFAULTS.depth;

  for (const f of features) {
    const geom = f.geometry;
    if (!geom || geom.type !== 'Point') continue;

    const props = f.properties || {};
    const [lng, lat] = geom.coordinates;
    const alt = geom.coordinates[2] ?? depth;
    const pos = lngLatToLocal(lng, lat, alt);

    const nodeType = (props.nodeType || props.amenity || props.type || '').toLowerCase();

    let accessory: THREE.Group | null = null;
    let actualType = nodeType;

    if (nodeType.includes('gate') || nodeType.includes('valve')) {
      accessory = createGateValve(radius);
      actualType = 'gate_valve';
    } else if (nodeType.includes('ball')) {
      accessory = createBallValve(radius);
      actualType = 'ball_valve';
    } else if (nodeType.includes('butterfly')) {
      accessory = createButterflyValve(radius);
      actualType = 'butterfly_valve';
    } else if (nodeType.includes('manhole') || nodeType.includes('well') || nodeType.includes('drain')) {
      accessory = createManhole(radius, 2);
      actualType = 'manhole';
    } else if (nodeType.includes('hydrant') || nodeType.includes('fire')) {
      accessory = createFireHydrant();
      actualType = 'hydrant';
    } else if (nodeType.includes('meter') || nodeType.includes('flow')) {
      accessory = createFlowMeter(radius);
      actualType = 'flow_meter';
    } else if (nodeType.includes('lamp') || nodeType.includes('light') || nodeType.includes('street_lamp')) {
      accessory = createStreetLamp(6);
      actualType = 'street_lamp';
    } else if (nodeType.includes('electric') || nodeType.includes('power') || nodeType.includes('transformer')) {
      accessory = createElectricalBox();
      actualType = 'electrical_box';
    } else {
      const types = ['gate_valve', 'ball_valve', 'butterfly_valve', 'manhole', 'hydrant', 'flow_meter', 'street_lamp', 'electrical_box'];
      const randomType = types[Math.floor(Math.random() * types.length)];
      actualType = randomType;
      switch (randomType) {
        case 'gate_valve': accessory = createGateValve(radius); break;
        case 'ball_valve': accessory = createBallValve(radius); break;
        case 'butterfly_valve': accessory = createButterflyValve(radius); break;
        case 'manhole': accessory = createManhole(radius, 2); break;
        case 'hydrant': accessory = createFireHydrant(); break;
        case 'flow_meter': accessory = createFlowMeter(radius); break;
        case 'street_lamp': accessory = createStreetLamp(6); break;
        case 'electrical_box': accessory = createElectricalBox(); break;
      }
    }

    if (accessory) {
      accessory.position.copy(pos);
      accessory.rotation.x = Math.PI / 2;
      accessory.userData = { ...props, featureType: 'pipePoint', accessoryType: actualType };
      group.add(accessory);
      console.log('[PipePoint] 添加附属物:', actualType, 'at', pos.toArray());
    }
  }

  if (group.children.length > 0) {
    engine.threeScene.add(group);
    console.log('[PipePoint] 生成完成, 共', group.children.length, '个附属物');
    return [group];
  }

  return [];
}

export async function generateAll(engine: FakeCityEngine) {
  const types: LayerType[] = ['building', 'road', 'facility', 'vegetation', 'pipeline', 'pipePoint'];
  for (const type of types) {
    const features = engine.layerManager.getFeaturesByType(type);
    if (features.length > 0) {
      await engine.generateByType(type);
    }
  }
}

export async function regenerateSelectedBuilding(engine: FakeCityEngine, attrs: Record<string, any>): Promise<boolean> {
  if (!engine.selectedBuilding || !engine.selectedFeature || !engine.currentRpkId) {
    engine.onStatusChange?.('无法重新生成：未选中建筑或未使用后端规则');
    return false;
  }

  const feature = engine.selectedFeature;
  const oldGroup = engine.selectedBuilding;

  engine.onStatusChange?.('正在重新生成建筑...');

  try {
    const geom = feature?.geometry;
    if (!geom) throw new Error('无效的几何数据');

    const polygons = geom.type === 'Polygon' ? [geom.coordinates]
      : geom.type === 'MultiPolygon' ? geom.coordinates : [];

    if (polygons.length === 0) throw new Error('无有效多边形');

    const polyCoords = polygons[0];
    const outer = polyCoords[0];
    if (!outer || outer.length < 3) throw new Error('多边形顶点不足');

    let lonSum = 0, latSum = 0;
    for (const [lon, lat] of outer) { lonSum += lon; latSum += lat; }
    const originLon = lonSum / outer.length;
    const originLat = latSum / outer.length;

    const { inv } = Utils.makeEnuGroup(originLon, originLat, 0);
    const footprint: number[][] = [];
    for (const [lon, lat] of outer) {
      const p = Cesium.Cartesian3.fromDegrees(lon, lat, 0);
      const v4 = new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(inv);
      footprint.push([v4.x, v4.y]);
    }

    const seed = Math.floor(Math.random() * 10000);
    const resp = await fetch(`${engine.backendUrl}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        footprint,
        rpkId: engine.currentRpkId,
        startRule: 'Lot',
        attrs,
        seed,
        origin: { lon: originLon, lat: originLat, h: 0 },
      })
    });

    if (!resp.ok) {
      throw new Error(await resp.text());
    }

    const result = await resp.json();
    const glbUrl = `${engine.backendUrl}${result.glbUrl}`;

    const loader = new GLTFLoader();
    const gltf = await new Promise<any>((resolve, reject) => {
      loader.load(glbUrl, resolve, undefined, reject);
    });

    engine.threeScene?.remove(oldGroup);
    const idx = engine.generatedObjects.building.indexOf(oldGroup);
    if (idx >= 0) engine.generatedObjects.building.splice(idx, 1);
    engine.buildingFeatureMap.delete(oldGroup);
    engine.buildingAttrsMap.delete(oldGroup);
    engine.buildingSeedMap.delete(oldGroup);

    const { group } = Utils.makeEnuGroup(originLon, originLat, 0);
    gltf.scene.rotation.x = engine.params.flipGlbModel ? Math.PI / 2 : -Math.PI / 2;
    group.add(gltf.scene);
    gltf.scene.scale.z = -1;
    gltf.scene.rotation.y = engine.params.glbRotationY ?? 0;

    engine.threeScene!.add(group);
    engine.generatedObjects.building.push(group);
    engine.buildingFeatureMap.set(group, feature);
    engine.buildingAttrsMap.set(group, attrs);
    engine.buildingSeedMap.set(group, seed);

    engine.selectBuilding(group);

    engine.onStatusChange?.('建筑重新生成完成');
    setTimeout(() => engine.onStatusChange?.(''), 2000);
    return true;

  } catch (e: any) {
    console.error('Regenerate building failed:', e);
    engine.onStatusChange?.(`重新生成失败: ${e.message}`);
    return false;
  }
}

import * as Cesium from 'cesium';
import type { FakeCityEngine } from '../FakeCityEngine';
import { loadShapefile } from '../ShapefileLoader';
import { extractCoords, renderGeoJSONPreview } from './preview';

// 为指定图层创建独立的 DataSource
export async function createLayerDataSources(engine: FakeCityEngine, layerIds: string[], flyToFirst: boolean = true) {
  let firstDs: Cesium.DataSource | null = null;

  for (const layerId of layerIds) {
    const layer = engine.layerManager.getLayer(layerId);
    if (!layer || layer.features.length === 0) continue;

    const geojson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: layer.features,
    };

    const ds = await Cesium.GeoJsonDataSource.load(geojson, {
      clampToGround: false,
      stroke: Cesium.Color.YELLOW,
      fill: Cesium.Color.WHITE.withAlpha(0.0),
      strokeWidth: 2,
    });
    ds.name = `layer_${layerId}`;

    engine.layerDataSources.set(layerId, ds);
    await engine.viewer?.dataSources.add(ds);

    if (!firstDs) firstDs = ds;
  }

  if (flyToFirst && firstDs) {
    await engine.viewer?.flyTo(firstDs);
  }
}

export async function loadGeoJSON(engine: FakeCityEngine, urlOrFile: string | File) {
  let data: any = null;
  let sourceName = '';

  if (urlOrFile instanceof File) {
    const url = URL.createObjectURL(urlOrFile);
    data = await fetch(url).then(r => r.json());
    sourceName = urlOrFile.name.replace(/\.(geo)?json$/i, '');
  } else {
    data = await fetch(urlOrFile).then(r => r.json());
    sourceName = urlOrFile.split('/').pop()?.replace(/\.(geo)?json$/i, '') || 'data';
  }

  engine.onStatusChange?.('加载中...');

  try {
    const { stats, layerIds } = engine.layerManager.importGeoJSON(data, sourceName);

    await createLayerDataSources(engine, layerIds);

    const summary = [
      stats.building > 0 ? `建筑 ${stats.building}` : '',
      stats.road > 0 ? `道路 ${stats.road}` : '',
      stats.facility > 0 ? `设施 ${stats.facility}` : '',
      stats.vegetation > 0 ? `植被 ${stats.vegetation}` : '',
    ].filter(Boolean).join(', ');

    engine.onStatusChange?.(`已导入: ${summary}`);
    engine.onLayerChange?.();
  } catch (e) {
    console.error(e);
    engine.onStatusChange?.('加载失败');
  }
}

export async function loadGeoJSONData(engine: FakeCityEngine, data: any, sourceName: string = 'data') {
  engine.onStatusChange?.('加载中...');

  try {
    const { stats, layerIds } = engine.layerManager.importGeoJSON(data, sourceName);

    await createLayerDataSources(engine, layerIds);

    const summary = [
      stats.building > 0 ? `建筑 ${stats.building}` : '',
      stats.road > 0 ? `道路 ${stats.road}` : '',
      stats.facility > 0 ? `设施 ${stats.facility}` : '',
      stats.vegetation > 0 ? `植被 ${stats.vegetation}` : '',
    ].filter(Boolean).join(', ');

    engine.onStatusChange?.(`已导入: ${summary}`);
    engine.onLayerChange?.();
  } catch (e) {
    console.error(e);
    engine.onStatusChange?.('加载失败');
  }
}

export async function loadGDBFromPath(engine: FakeCityEngine, gdbPath: string, layerName?: string) {
  engine.onStatusChange?.('读取 GDB...');

  try {
    const url = `${engine.backendUrl}/convert/gdb/read?path=${encodeURIComponent(gdbPath)}${layerName ? `&layer=${encodeURIComponent(layerName)}` : ''}`;
    const res = await fetch(url);

    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(err.detail || 'GDB 读取失败');
    }

    const data = await res.json();
    const geojson = data as GeoJSON.FeatureCollection;
    const meta = (data as any)._meta || {};
    const sourceName = gdbPath.split(/[\\/]/).pop()?.replace(/\.gdb$/i, '') || 'GDB';

    const featureCount = geojson.features?.length || 0;
    engine.onStatusChange?.(`导入图层: ${featureCount} 个要素...`);

    const { stats, layerIds } = engine.layerManager.importGeoJSON(geojson, sourceName);

    const CESIUM_LIMIT = 5000;
    if (featureCount <= CESIUM_LIMIT) {
      await createLayerDataSources(engine, layerIds);
    } else {
      renderGeoJSONPreview(engine, geojson);
      await createLayerDataSources(engine, layerIds, false);
      if (geojson.features.length > 0) {
        let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
        for (const f of geojson.features) {
          const coords = extractCoords(f.geometry);
          for (const [lon, lat] of coords) {
            minLon = Math.min(minLon, lon);
            maxLon = Math.max(maxLon, lon);
            minLat = Math.min(minLat, lat);
            maxLat = Math.max(maxLat, lat);
          }
        }
        if (engine.viewer && minLon < maxLon && minLat < maxLat) {
          engine.viewer.camera.flyTo({
            destination: Cesium.Rectangle.fromDegrees(minLon, minLat, maxLon, maxLat),
            duration: 1.5,
          });
        }
      }
    }

    const summary = [
      stats.building > 0 ? `建筑 ${stats.building}` : '',
      stats.road > 0 ? `道路 ${stats.road}` : '',
      stats.facility > 0 ? `设施 ${stats.facility}` : '',
      stats.vegetation > 0 ? `植被 ${stats.vegetation}` : '',
      stats.pipeline > 0 ? `管线 ${stats.pipeline}` : '',
      stats.pipePoint > 0 ? `管点 ${stats.pipePoint}` : '',
    ].filter(Boolean).join(', ');

    const layerInfo = meta.layers?.length > 1 ? ` (图层: ${meta.layer}, 共${meta.layers.length}个)` : '';
    engine.onStatusChange?.(`已导入 ${sourceName}${layerInfo}: ${summary || '无有效数据'}`);
    engine.onLayerChange?.();
  } catch (e) {
    console.error('GDB 加载失败:', e);
    engine.onStatusChange?.(`加载失败: ${(e as Error).message}`);
  }
}

export async function loadGDBFile(engine: FakeCityEngine, file: File) {
  engine.onStatusChange?.('上传 GDB...');

  try {
    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch(`${engine.backendUrl}/convert/gdb`, {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(err.detail || 'GDB 转换失败');
    }

    const data = await res.json();
    const geojson = data as GeoJSON.FeatureCollection;
    const meta = (data as any)._meta || {};
    const sourceName = file.name.replace(/\.zip$/i, '');

    const featureCount = geojson.features?.length || 0;
    engine.onStatusChange?.(`导入图层: ${featureCount} 个要素...`);

    const { stats, layerIds } = engine.layerManager.importGeoJSON(geojson, sourceName);

    const CESIUM_LIMIT = 5000;
    if (featureCount <= CESIUM_LIMIT) {
      await createLayerDataSources(engine, layerIds);
    } else {
      renderGeoJSONPreview(engine, geojson);
      await createLayerDataSources(engine, layerIds, false);
      if (geojson.features.length > 0) {
        let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
        for (const f of geojson.features) {
          const coords = extractCoords(f.geometry);
          for (const [lon, lat] of coords) {
            minLon = Math.min(minLon, lon);
            maxLon = Math.max(maxLon, lon);
            minLat = Math.min(minLat, lat);
            maxLat = Math.max(maxLat, lat);
          }
        }
        if (engine.viewer && minLon < maxLon && minLat < maxLat) {
          engine.viewer.camera.flyTo({
            destination: Cesium.Rectangle.fromDegrees(minLon, minLat, maxLon, maxLat),
            duration: 1.5,
          });
        }
      }
    }

    const summary = [
      stats.building > 0 ? `建筑 ${stats.building}` : '',
      stats.road > 0 ? `道路 ${stats.road}` : '',
      stats.facility > 0 ? `设施 ${stats.facility}` : '',
      stats.vegetation > 0 ? `植被 ${stats.vegetation}` : '',
      stats.pipeline > 0 ? `管线 ${stats.pipeline}` : '',
      stats.pipePoint > 0 ? `管点 ${stats.pipePoint}` : '',
    ].filter(Boolean).join(', ');

    const layerInfo = meta.layers?.length > 1 ? ` (图层: ${meta.layer})` : '';
    engine.onStatusChange?.(`已导入 ${sourceName}${layerInfo}: ${summary || '无有效数据'}`);
    engine.onLayerChange?.();
  } catch (e) {
    console.error('GDB 加载失败:', e);
    engine.onStatusChange?.(`加载失败: ${(e as Error).message}`);
  }
}

export async function loadShapefileFiles(engine: FakeCityEngine, files: FileList | File[]) {
  engine.onStatusChange?.('解析 Shapefile...');

  try {
    const fileArray = Array.from(files);
    const shpFile = fileArray.find(f => f.name.toLowerCase().endsWith('.shp'));
    const sourceName = shpFile?.name.replace(/\.shp$/i, '') || 'shapefile';

    let result: { geojson: GeoJSON.FeatureCollection; sourceName: string; bbox?: [number, number, number, number]; transformed?: boolean };

    try {
      engine.onStatusChange?.('上传并转换坐标...');
      const formData = new FormData();
      for (const f of fileArray) {
        formData.append('files', f);
      }

      const resp = await fetch(`${engine.backendUrl}/convert/shp`, {
        method: 'POST',
        body: formData,
      });

      if (!resp.ok) {
        throw new Error(await resp.text());
      }

      const data = await resp.json();
      const meta = data._meta || {};

      result = {
        geojson: { type: 'FeatureCollection', features: data.features },
        sourceName,
        transformed: meta.transformed,
      };

      if (meta.transformed) {
        console.log(`[SHP] 坐标已从 ${meta.srcSrs} 转换到 WGS84`);
      }
    } catch (backendErr) {
      console.warn('[SHP] 后端转换失败，回退到前端解析:', backendErr);
      engine.onStatusChange?.('使用前端解析...');
      const fallbackResult = await loadShapefile(files, (progress) => {
        engine.onStatusChange?.(`读取 ${progress.sourceName}: ${progress.loaded} 条...`);
      });
      result = fallbackResult;
    }

    const featureCount = result.geojson.features?.length || 0;
    engine.onStatusChange?.(`导入图层: ${featureCount} 个要素...`);

    const { stats, layerIds } = engine.layerManager.importGeoJSON(result.geojson, result.sourceName);

    const CESIUM_LIMIT = 5000;
    if (featureCount <= CESIUM_LIMIT) {
      await createLayerDataSources(engine, layerIds);
    } else {
      engine.onStatusChange?.(`渲染预览: ${featureCount} 个要素...`);
      renderGeoJSONPreview(engine, result.geojson);
      await createLayerDataSources(engine, layerIds, false);

      if (result.bbox && engine.viewer) {
        const [west, south, east, north] = result.bbox;
        engine.viewer.camera.flyTo({
          destination: Cesium.Rectangle.fromDegrees(west, south, east, north),
          duration: 1.5,
        });
      }
    }

    const summary = [
      stats.building > 0 ? `建筑 ${stats.building}` : '',
      stats.road > 0 ? `道路 ${stats.road}` : '',
      stats.facility > 0 ? `设施 ${stats.facility}` : '',
      stats.vegetation > 0 ? `植被 ${stats.vegetation}` : '',
      stats.pipeline > 0 ? `管线 ${stats.pipeline}` : '',
      stats.pipePoint > 0 ? `管点 ${stats.pipePoint}` : '',
    ].filter(Boolean).join(', ');

    engine.onStatusChange?.(`已导入 ${result.sourceName}: ${summary || '无有效数据'}`);
    engine.onLayerChange?.();
  } catch (e) {
    console.error('Shapefile 加载失败:', e);
    engine.onStatusChange?.(`加载失败: ${(e as Error).message}`);
  }
}

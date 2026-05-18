/**
 * OSM数据获取器
 * 使用Overpass API获取指定区域的建筑和道路数据
 */

// GeoJSON类型定义
interface GeoJSONFeature {
  type: 'Feature';
  geometry: {
    type: string;
    coordinates: any;
  };
  properties: Record<string, any>;
}

interface GeoJSONFeatureCollection {
  type: 'FeatureCollection';
  features: GeoJSONFeature[];
}

export interface BoundingBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface OSMFetchOptions {
  includeBuildings?: boolean;
  includeRoads?: boolean;
  includeAmenities?: boolean;
  includeVegetation?: boolean;
  timeout?: number;
  // 简化类型选择
  types?: string[]; // ['building', 'road', 'amenity', 'vegetation']
}

// Overpass API端点
const OVERPASS_API = 'https://overpass-api.de/api/interpreter';

/**
 * 构建Overpass QL查询
 */
function buildOverpassQuery(bbox: BoundingBox, options: OSMFetchOptions): string {
  const { south, west, north, east } = bbox;
  const bboxStr = `${south},${west},${north},${east}`;
  
  const queries: string[] = [];
  const types = options.types || [];
  
  // 使用types数组或单独的选项
  const includeBuilding = types.length > 0 ? types.includes('building') : options.includeBuildings !== false;
  const includeRoad = types.length > 0 ? types.includes('road') : options.includeRoads !== false;
  const includeAmenity = types.length > 0 ? types.includes('amenity') : !!options.includeAmenities;
  const includeVegetation = types.length > 0 ? types.includes('vegetation') : !!options.includeVegetation;
  
  if (includeBuilding) {
    queries.push(`way["building"](${bboxStr});`);
    queries.push(`relation["building"](${bboxStr});`);
  }
  
  if (includeRoad) {
    queries.push(`way["highway"](${bboxStr});`);
  }
  
  if (includeAmenity) {
    queries.push(`node["amenity"](${bboxStr});`);
    queries.push(`way["amenity"](${bboxStr});`);
  }
  
  if (includeVegetation) {
    queries.push(`way["natural"~"wood|tree_row|scrub|grassland"](${bboxStr});`);
    queries.push(`way["landuse"~"forest|grass|meadow"](${bboxStr});`);
  }
  
  const timeout = options.timeout ?? 30;
  
  return `
    [out:json][timeout:${timeout}];
    (
      ${queries.join('\n      ')}
    );
    out body;
    >;
    out skel qt;
  `;
}

/**
 * OSM数据转GeoJSON
 */
function osmToGeoJSON(osmData: any): GeoJSONFeatureCollection {
  const features: GeoJSONFeature[] = [];
  
  // 构建节点索引
  const nodes: Map<number, [number, number]> = new Map();
  for (const el of osmData.elements) {
    if (el.type === 'node') {
      nodes.set(el.id, [el.lon, el.lat]);
    }
  }
  
  // 处理 nodes (Point)
  for (const el of osmData.elements) {
    if (el.type === 'node' && el.tags && Object.keys(el.tags).length > 0) {
      // 有标签的节点转为 Point
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [el.lon, el.lat]
        },
        properties: {
          ...el.tags,
          _osm_id: el.id,
          _osm_type: 'node'
        }
      });
    }
  }
  
  // 处理 ways
  for (const el of osmData.elements) {
    if (el.type === 'way' && el.nodes) {
      const coords: [number, number][] = [];
      let valid = true;
      
      for (const nodeId of el.nodes) {
        const coord = nodes.get(nodeId);
        if (coord) {
          coords.push(coord);
        } else {
          valid = false;
          break;
        }
      }
      
      if (!valid || coords.length < 2) continue;
      
      const tags = el.tags || {};
      
      // 判断是否闭合多边形
      const isClosed = el.nodes[0] === el.nodes[el.nodes.length - 1] && coords.length >= 4;
      
      if (tags.building && isClosed) {
        // 建筑 -> Polygon
        features.push({
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [coords]
          },
          properties: {
            ...tags,
            _osm_id: el.id,
            _osm_type: 'way'
          }
        });
      } else if (tags.highway) {
        // 道路 -> LineString
        features.push({
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: coords
          },
          properties: {
            ...tags,
            _osm_id: el.id,
            _osm_type: 'way'
          }
        });
      } else if (isClosed && (tags.landuse || tags.leisure || tags.natural)) {
        // 其他闭合区域
        features.push({
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [coords]
          },
          properties: {
            ...tags,
            _osm_id: el.id,
            _osm_type: 'way'
          }
        });
      }
    }
  }
  
  // 处理relations (简化处理，只处理简单的multipolygon)
  for (const el of osmData.elements) {
    if (el.type === 'relation' && el.tags?.building) {
      // 简化：跳过复杂的relation，大多数建筑是way
      // 完整实现需要处理multipolygon的outer/inner成员
    }
  }
  
  return {
    type: 'FeatureCollection',
    features
  };
}

/**
 * 估算区域内的数据量
 */
export function estimateDataSize(bbox: BoundingBox): { area: number; warning: string | null } {
  const R = 6371; // 地球半径 km
  const lat1 = bbox.south * Math.PI / 180;
  const lat2 = bbox.north * Math.PI / 180;
  const dLat = (bbox.north - bbox.south) * Math.PI / 180;
  const dLon = (bbox.east - bbox.west) * Math.PI / 180;
  
  // 近似面积计算 (km²)
  const area = Math.abs(dLat) * Math.abs(dLon) * R * R * Math.cos((lat1 + lat2) / 2);
  
  let warning: string | null = null;
  if (area > 10) {
    warning = '区域较大，数据量可能较多，请耐心等待';
  }
  if (area > 50) {
    warning = '区域过大，可能导致请求超时，建议缩小范围';
  }
  
  return { area, warning };
}

/**
 * 从Overpass API获取OSM数据
 */
export async function fetchOSMData(
  bbox: BoundingBox, 
  options: OSMFetchOptions = {},
  onProgress?: (msg: string) => void
): Promise<GeoJSONFeatureCollection> {
  const query = buildOverpassQuery(bbox, options);
  
  onProgress?.('正在查询OSM数据...');
  
  const response = await fetch(OVERPASS_API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: `data=${encodeURIComponent(query)}`,
  });
  
  if (!response.ok) {
    throw new Error(`Overpass API请求失败: ${response.status} ${response.statusText}`);
  }
  
  onProgress?.('正在解析数据...');
  
  const osmData = await response.json();
  
  if (osmData.remark) {
    // Overpass返回了警告或错误
    console.warn('Overpass remark:', osmData.remark);
  }
  
  onProgress?.('正在转换为GeoJSON...');
  
  const geojson = osmToGeoJSON(osmData);
  
  onProgress?.(`获取到 ${geojson.features.length} 个要素`);
  
  return geojson;
}

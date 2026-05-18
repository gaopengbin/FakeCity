/**
 * 图层管理器 - 管理不同类型的GeoJSON数据
 */

export type LayerType = 'building' | 'road' | 'facility' | 'vegetation' | 'pipeline' | 'pipePoint' | 'model' | 'unknown';

// 属性字段到规则参数的映射
export interface FieldMapping {
  heightField?: string;     // 高度字段 (building)
  floorsField?: string;     // 层数字段 (building)
  widthField?: string;      // 宽度字段 (road)
  diameterField?: string;   // 管径字段 (pipeline)
  depthField?: string;      // 埋深字段 (pipeline)
  materialField?: string;   // 材质字段 (pipeline)
  nameField?: string;       // 名称字段
  typeField?: string;       // 类型字段
  // 单位配置
  diameterUnit?: 'mm' | 'cm' | 'm';  // 管径单位
  depthUnit?: 'mm' | 'cm' | 'm';     // 埋深单位
  heightUnit?: 'mm' | 'cm' | 'm';    // 高度单位
  widthUnit?: 'mm' | 'cm' | 'm';     // 宽度单位
}

export interface LayerData {
  id: string;
  name: string;
  type: LayerType;
  features: any[];
  visible: boolean;
  generated: boolean;
  color: string;
  sourceFields?: string[];      // 数据源的字段列表
  fieldMapping?: FieldMapping;  // 属性映射配置
  // 模型图层特有
  glbUrls?: string[];           // GLB URL 列表
  primitiveIds?: string[];      // Cesium primitive ID 列表
  // 矢量预览关联
  dataSourceId?: string;        // Cesium DataSource ID
}

export interface LayerStats {
  building: number;
  road: number;
  facility: number;
  vegetation: number;
  pipeline: number;
  pipePoint: number;
  unknown: number;
}

export interface ImportResult {
  stats: LayerStats;
  layerIds: string[];  // 新创建的图层 ID 列表
}

// 根据GeoJSON Feature判断图层类型
function classifyFeature(feature: any): LayerType {
  const geomType = feature?.geometry?.type;
  const props = feature?.properties || {};
  
  // === OSM 标签优先识别 ===
  // 建筑
  if (props.building) return 'building';
  // 道路
  if (props.highway) return 'road';
  // 设施
  if (props.amenity || props.shop) return 'facility';
  // 植被/自然
  if (props.natural) {
    const nat = String(props.natural).toLowerCase();
    if (['wood', 'tree_row', 'scrub', 'grassland', 'tree', 'forest', 'grass', 'heath', 'wetland'].includes(nat)) {
      return 'vegetation';
    }
  }
  // 用地类型
  if (props.landuse) {
    const lu = String(props.landuse).toLowerCase();
    if (['forest', 'grass', 'meadow', 'orchard', 'vineyard', 'farmland', 'greenfield', 'village_green', 'recreation_ground'].includes(lu)) {
      return 'vegetation';
    }
  }
  // 休闲设施
  if (props.leisure) {
    const ls = String(props.leisure).toLowerCase();
    if (['park', 'garden', 'nature_reserve', 'golf_course'].includes(ls)) {
      return 'vegetation';
    }
    return 'facility'; // 其他休闲设施
  }
  // 水系
  if (props.waterway) return 'unknown'; // 水系暂时归为其他
  // 铁路
  if (props.railway) return 'road';
  // 电力/人工设施
  if (props.power || props.man_made) return 'facility';
  // 围栅/屏障
  if (props.barrier) return 'facility';
  
  // === 通用属性标记 ===
  const typeHint = (props.type || props.layer || props.class || props.pipeType || '').toLowerCase();
  
  if (typeHint.includes('building') || typeHint.includes('house')) return 'building';
  if (typeHint.includes('road') || typeHint.includes('highway') || typeHint.includes('street')) return 'road';
  if (typeHint.includes('tree') || typeHint.includes('vegetation') || typeHint.includes('green') || typeHint.includes('forest') || typeHint.includes('natural')) return 'vegetation';
  if (typeHint.includes('facility') || typeHint.includes('amenity') || typeHint.includes('poi')) return 'facility';
  // 管线识别
  if (props.pipeType || typeHint.includes('pipe')) {
    return 'pipeline';
  }
  
  // === 基于几何类型推断（最后备选） ===
  if (geomType === 'Polygon' || geomType === 'MultiPolygon') {
    return 'building';
  }
  if (geomType === 'LineString' || geomType === 'MultiLineString') {
    return 'road';
  }
  if (geomType === 'Point' || geomType === 'MultiPoint') {
    return 'facility';
  }
  
  return 'unknown';
}

// 图层颜色映射
const LAYER_COLORS: Record<LayerType, string> = {
  building: '#3b82f6',   // blue
  road: '#f59e0b',       // amber
  facility: '#10b981',   // emerald
  vegetation: '#22c55e', // green
  pipeline: '#0ea5e9',   // sky blue (管线)
  pipePoint: '#f97316',  // orange (管点/附属物)
  model: '#a855f7',      // purple (模型)
  unknown: '#6b7280',    // gray
};

// 从 features 中提取所有字段名
function extractFields(features: any[]): string[] {
  const fieldSet = new Set<string>();
  for (const f of features.slice(0, 100)) { // 取前100个采样
    const props = f?.properties;
    if (props && typeof props === 'object') {
      for (const key of Object.keys(props)) {
        fieldSet.add(key);
      }
    }
  }
  return Array.from(fieldSet).sort();
}

export class LayerManager {
  private layers: Map<string, LayerData> = new Map();
  private idCounter = 0;
  
  onChange?: () => void;

  /**
   * 导入GeoJSON数据，自动分类到不同图层
   */
  importGeoJSON(data: any, sourceName: string): ImportResult {
    let features: any[];
    
    // 避免使用展开运算符，防止大数据量时堆栈溢出
    if (data?.type === 'FeatureCollection') {
      features = data.features || [];
    } else if (data?.type === 'Feature') {
      features = [data];
    } else if (Array.isArray(data)) {
      features = data;
    } else {
      features = [];
    }

    const stats: LayerStats = { building: 0, road: 0, facility: 0, vegetation: 0, pipeline: 0, pipePoint: 0, unknown: 0 };
    const categorized: Partial<Record<LayerType, any[]>> = {
      building: [], road: [], facility: [], vegetation: [], pipeline: [], pipePoint: [], unknown: []
    };
    const layerIds: string[] = [];

    // 分类每个feature
    for (const f of features) {
      const type = classifyFeature(f);
      if (categorized[type] && type !== 'model') {
        categorized[type]!.push(f);
        (stats as any)[type]++;
      }
    }

    // 为每种非空类型创建图层
    for (const [type, feats] of Object.entries(categorized)) {
      if (feats.length > 0) {
        const layerType = type as LayerType;
        const id = `layer_${++this.idCounter}`;
        const sourceFields = extractFields(feats);
        this.layers.set(id, {
          id,
          name: sourceName,
          type: layerType,
          features: feats,
          visible: true,
          generated: false,
          color: LAYER_COLORS[layerType],
          sourceFields,
          fieldMapping: {},
        });
        layerIds.push(id);
      }
    }

    this.onChange?.();
    return { stats, layerIds };
  }

  getTypeLabel(type: LayerType): string {
    const labels: Record<LayerType, string> = {
      building: '建筑',
      road: '道路',
      facility: '设施',
      vegetation: '植被',
      pipeline: '管线',
      pipePoint: '管点',
      model: '模型',
      unknown: '其他',
    };
    return labels[type] || type;
  }

  getTypeLabelEn(type: LayerType): string {
    const labels: Record<LayerType, string> = {
      building: 'Buildings',
      road: 'Roads',
      facility: 'Facilities',
      vegetation: 'Vegetation',
      pipeline: 'Pipelines',
      pipePoint: 'PipePoints',
      model: 'Models',
      unknown: 'Other',
    };
    return labels[type] || type;
  }

  /**
   * 设置图层的字段映射配置
   */
  setFieldMapping(id: string, mapping: FieldMapping) {
    const layer = this.layers.get(id);
    if (layer) {
      layer.fieldMapping = { ...layer.fieldMapping, ...mapping };
      this.onChange?.();
    }
  }

  /**
   * 获取图层的字段映射配置
   */
  getFieldMapping(id: string): FieldMapping | undefined {
    return this.layers.get(id)?.fieldMapping;
  }

  /**
   * 添加模型图层
   */
  addModelLayer(name: string, glbUrls: string[], primitiveIds?: string[]): string {
    const id = `model_${++this.idCounter}`;
    this.layers.set(id, {
      id,
      name,
      type: 'model',
      features: [],
      visible: true,
      generated: true,
      color: LAYER_COLORS.model,
      glbUrls,
      primitiveIds: primitiveIds ?? [],
    });
    this.onChange?.();
    return id;
  }

  getAllLayers(): LayerData[] {
    return Array.from(this.layers.values());
  }

  getLayersByType(type: LayerType): LayerData[] {
    return this.getAllLayers().filter(l => l.type === type);
  }

  getLayer(id: string): LayerData | undefined {
    return this.layers.get(id);
  }

  setLayerVisibility(id: string, visible: boolean) {
    const layer = this.layers.get(id);
    if (layer) {
      layer.visible = visible;
      this.onChange?.();
    }
  }

  setLayerGenerated(id: string, generated: boolean) {
    const layer = this.layers.get(id);
    if (layer) {
      layer.generated = generated;
      this.onChange?.();
    }
  }

  /**
   * 更改图层类型（用于手动切换道路/管线等）
   */
  setLayerType(id: string, newType: LayerType) {
    const layer = this.layers.get(id);
    if (layer && layer.type !== newType) {
      layer.type = newType;
      layer.color = LAYER_COLORS[newType];
      layer.generated = false; // 重置生成状态
      this.onChange?.();
    }
  }

  removeLayer(id: string) {
    this.layers.delete(id);
    this.onChange?.();
  }

  clearAll() {
    this.layers.clear();
    this.onChange?.();
  }

  getFeaturesByType(type: LayerType): any[] {
    return this.getLayersByType(type)
      .filter(l => l.visible)
      .flatMap(l => l.features);
  }

  getStats(): Record<LayerType, { total: number; generated: number }> {
    const stats: Record<LayerType, { total: number; generated: number }> = {
      building: { total: 0, generated: 0 },
      road: { total: 0, generated: 0 },
      facility: { total: 0, generated: 0 },
      vegetation: { total: 0, generated: 0 },
      pipeline: { total: 0, generated: 0 },
      pipePoint: { total: 0, generated: 0 },
      model: { total: 0, generated: 0 },
      unknown: { total: 0, generated: 0 },
    };

    for (const layer of this.layers.values()) {
      stats[layer.type].total += layer.features.length;
      if (layer.generated) {
        stats[layer.type].generated += layer.features.length;
      }
    }

    return stats;
  }
}

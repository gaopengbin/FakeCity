import React, { useState } from 'react';
import { FakeCityEngine } from '../../core/FakeCityEngine';
import type { LayerType, LayerData, FieldMapping } from '../../core/LayerManager';
import { 
  Building2, Route, Trees, MapPin, Layers, ChevronDown, ChevronRight,
  Play, Trash2, Check, Eye, EyeOff, Loader2, Pipette, ArrowRightLeft,
  Shapes, Tags, Circle, Minus, Square, Settings2, Box, StopCircle
} from 'lucide-react';
import LayerConfigDialog from './LayerConfigDialog';

// 分组模式
type GroupMode = 'layerType' | 'geometryType' | 'osmCategory';

// 几何类型配置
const GEOMETRY_CONFIG: Record<string, { icon: typeof Circle; label: string; color: string }> = {
  Point: { icon: Circle, label: '点', color: 'text-emerald-400' },
  LineString: { icon: Minus, label: '线', color: 'text-amber-400' },
  Polygon: { icon: Square, label: '面', color: 'text-blue-400' },
  MultiPoint: { icon: Circle, label: '多点', color: 'text-emerald-400' },
  MultiLineString: { icon: Minus, label: '多线', color: 'text-amber-400' },
  MultiPolygon: { icon: Square, label: '多面', color: 'text-blue-400' },
};

// OSM 主要类别配置
const OSM_CATEGORY_CONFIG: Record<string, { label: string; color: string }> = {
  building: { label: '建筑', color: 'text-blue-400' },
  highway: { label: '道路', color: 'text-amber-400' },
  amenity: { label: '设施', color: 'text-emerald-400' },
  natural: { label: '自然', color: 'text-green-400' },
  landuse: { label: '用地', color: 'text-lime-400' },
  leisure: { label: '休闲', color: 'text-pink-400' },
  shop: { label: '商业', color: 'text-orange-400' },
  waterway: { label: '水系', color: 'text-cyan-400' },
  railway: { label: '铁路', color: 'text-slate-400' },
  barrier: { label: '围栏', color: 'text-stone-400' },
  boundary: { label: '边界', color: 'text-violet-400' },
  other: { label: '其他', color: 'text-zinc-400' },
};

interface LeftPanelProps {
  engine: FakeCityEngine | null;
  osmLoading?: boolean;
  isGenerating?: boolean;
  onUpdate: () => void;
}

const LAYER_CONFIG: Record<LayerType, { icon: typeof Building2; label: string; color: string }> = {
  building: { icon: Building2, label: '建筑', color: 'text-blue-400' },
  road: { icon: Route, label: '道路', color: 'text-amber-400' },
  facility: { icon: MapPin, label: '设施', color: 'text-emerald-400' },
  vegetation: { icon: Trees, label: '植被', color: 'text-green-400' },
  pipeline: { icon: Pipette, label: '管线', color: 'text-sky-400' },
  pipePoint: { icon: Circle, label: '管点', color: 'text-orange-400' },
  model: { icon: Box, label: '模型', color: 'text-purple-400' },
  unknown: { icon: Layers, label: '其他', color: 'text-zinc-400' },
};

// 可互相切换的类型组（线类型）
const SWITCHABLE_LINE_TYPES: LayerType[] = ['road', 'pipeline'];
// 可互相切换的类型组（点类型）
const SWITCHABLE_POINT_TYPES: LayerType[] = ['facility', 'pipePoint'];

// 单个图层项
function LayerItem({ 
  layer, 
  engine,
  onUpdate,
  onConfig,
  onDelete,
}: { 
  layer: LayerData; 
  engine: FakeCityEngine | null;
  onUpdate: () => void;
  onConfig?: (layer: LayerData) => void;
  onDelete?: (layer: LayerData) => void;
}) {
  const [showTypeMenu, setShowTypeMenu] = useState(false);
  const config = LAYER_CONFIG[layer.type];
  const Icon = config.icon;
  // 判断可切换类型
  const isLineSwitchable = SWITCHABLE_LINE_TYPES.includes(layer.type);
  const isPointSwitchable = SWITCHABLE_POINT_TYPES.includes(layer.type);
  const canSwitch = isLineSwitchable || isPointSwitchable;
  const switchableTypes = isLineSwitchable ? SWITCHABLE_LINE_TYPES : SWITCHABLE_POINT_TYPES;

  const toggleVisibility = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newVisible = !layer.visible;
    engine?.layerManager.setLayerVisibility(layer.id, newVisible);
    
    if (layer.type === 'model') {
      // 模型图层控制生成的 3D 对象
      const allLayers = engine?.layerManager.getAllLayers() ?? [];
      const sourceLayer = allLayers.find(l => l.name === layer.name && l.type !== 'model');
      const targetType = sourceLayer?.type ?? 'building';
      engine?.setTypeVisibility(targetType, newVisible);
    } else {
      // 矢量图层控制该图层的预览（独立控制）
      engine?.setLayerPreviewVisibility(layer.id, newVisible);
      // 如果已生成，也控制生成对象的显隐
      if (layer.generated) {
        engine?.setTypeVisibility(layer.type, newVisible);
      }
    }
    onUpdate();
  };

  const switchType = (newType: LayerType) => {
    engine?.layerManager.setLayerType(layer.id, newType);
    setShowTypeMenu(false);
    onUpdate();
  };

  return (
    <div className={`flex items-center gap-1.5 px-2 py-1.5 text-xs ${!layer.visible ? 'opacity-50' : ''}`}>
      <button
        onClick={toggleVisibility}
        className="text-zinc-400 hover:text-zinc-200 transition-colors p-0.5"
        title={layer.visible ? '点击隐藏' : '点击显示'}
      >
        {layer.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
      </button>
      <Icon className={`w-4 h-4 ${config.color}`} />
      <span className="flex-1 truncate text-zinc-300" title={layer.name}>
        {layer.name}
      </span>
      <span className="text-[10px] text-zinc-500 tabular-nums">{layer.features.length}</span>
      {layer.generated && <Check className="w-4 h-4 text-emerald-400" />}
      {/* 配置按钮 */}
      {layer.type !== 'model' && onConfig && (
        <button
          onClick={(e) => { e.stopPropagation(); onConfig(layer); }}
          className="text-zinc-500 hover:text-zinc-300 transition-colors p-0.5"
          title="配置字段映射"
        >
          <Settings2 className="w-4 h-4" />
        </button>
      )}
      {/* 类型切换按钮 */}
      {canSwitch && (
        <div className="relative">
          <button
            onClick={(e) => { e.stopPropagation(); setShowTypeMenu(!showTypeMenu); }}
            className="text-zinc-500 hover:text-zinc-300 transition-colors p-0.5"
            title="切换类型"
          >
            <ArrowRightLeft className="w-4 h-4" />
          </button>
          {showTypeMenu && (
            <div className="absolute right-0 top-5 z-50 bg-zinc-800 border border-zinc-600 rounded shadow-lg py-1 min-w-20">
              {switchableTypes.filter(t => t !== layer.type).map(t => {
                const tc = LAYER_CONFIG[t];
                const TIcon = tc.icon;
                return (
                  <button
                    key={t}
                    className="flex items-center gap-2 w-full px-2 py-1 hover:bg-zinc-700 text-left"
                    onClick={(e) => { e.stopPropagation(); switchType(t); }}
                  >
                    <TIcon className={`w-4 h-4 ${tc.color}`} />
                    <span className="text-[11px]">转为{tc.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {/* 删除按钮 */}
      {onDelete && (
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(layer); }}
          className="text-zinc-500 hover:text-red-400 transition-colors p-0.5"
          title="删除图层"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

// 规则选项配置
// 前端规则选项（仅道路和管线使用）
const FRONTEND_RULE_OPTIONS: Partial<Record<LayerType, { id: string; label: string }[]>> = {
  road: [
    { id: 'default', label: '默认道路' },
    { id: 'highway', label: '高速公路' },
    { id: 'urban', label: '城市道路' },
  ],
  pipeline: [
    { id: 'default', label: '默认管线' },
    { id: 'water', label: '给水管线' },
    { id: 'gas', label: '燃气管线' },
    { id: 'power', label: '电力管线' },
  ],
  pipePoint: [
    { id: 'default', label: '默认管点' },
    { id: 'valve', label: '阀门' },
    { id: 'manhole', label: '检查井' },
  ],
};

// 是否使用前端规则（而非 RPK）
const USE_FRONTEND_RULES: LayerType[] = ['road', 'pipeline', 'pipePoint'];

function LayerGroup({ 
  type, 
  layers,
  engine,
  onUpdate,
  onConfig,
  onDeleteLayer,
  isGenerating,
}: { 
  type: LayerType; 
  layers: LayerData[];
  engine: FakeCityEngine | null;
  onUpdate: () => void;
  onConfig?: (layer: LayerData) => void;
  onDeleteLayer?: (layer: LayerData) => void;
  isGenerating?: boolean;
}) {
  const [expanded, setExpanded] = useState(true);
  const [selectedRule, setSelectedRule] = useState('default');
  const config = LAYER_CONFIG[type];
  const Icon = config.icon;
  
  const count = layers.reduce((sum, l) => sum + l.features.length, 0);
  const generated = layers.some(l => l.generated);
  const allVisible = layers.every(l => l.visible);
  
  // 获取规则选项
  const ruleOptions = USE_FRONTEND_RULES.includes(type)
    ? FRONTEND_RULE_OPTIONS[type] || []
    : [{ id: '', label: '前端规则' }, ...(engine?.getRpksForType(type)?.map(r => ({ id: r.id, label: r.name })) || [])];
  
  if (layers.length === 0) return null;

  const toggleAllVisibility = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newVisible = !allVisible;
    for (const layer of layers) {
      engine?.layerManager.setLayerVisibility(layer.id, newVisible);
    }
    
    if (type === 'model') {
      // 模型图层组控制所有生成的 3D 对象
      const allLayers = engine?.layerManager.getAllLayers() ?? [];
      // 查找所有模型图层对应的源类型
      const sourceTypes = new Set<LayerType>();
      for (const layer of layers) {
        const sourceLayer = allLayers.find(l => l.name === layer.name && l.type !== 'model');
        if (sourceLayer) sourceTypes.add(sourceLayer.type);
      }
      // 默认控制 building
      if (sourceTypes.size === 0) sourceTypes.add('building');
      for (const t of sourceTypes) {
        engine?.setTypeVisibility(t, newVisible);
      }
    } else {
      // 矢量图层组控制矢量预览
      const allLayers = engine?.layerManager.getAllLayers() ?? [];
      const anyVectorVisible = allLayers.some(l => {
        if (l.type === 'model') return false;
        // 当前组内的图层用新状态，其他图层用当前状态
        if (layers.some(gl => gl.id === l.id)) return newVisible;
        return l.visible;
      });
      engine?.setVectorPreviewVisibility(anyVectorVisible);
    }
    onUpdate();
  };

  const handleGenerate = () => {
    // 如果不是使用前端规则的类型，设置选中的 RPK
    if (!USE_FRONTEND_RULES.includes(type) && engine) {
      engine.setRpkForType(type, selectedRule);
    }
    engine?.generateByType(type).then(onUpdate);
  };

  const handleStop = () => {
    engine?.stopGeneration();
    onUpdate();
  };

  const handleDeleteType = () => {
    engine?.removeLayersByType(type);
    onUpdate();
  };

  return (
    <div className="border-b border-zinc-700">
      {/* 组头 */}
      <div 
        className="flex items-center gap-2 px-2 py-1.5 hover:bg-zinc-700/50 cursor-pointer"
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? (
          <ChevronDown className="w-4 h-4 text-zinc-500" />
        ) : (
          <ChevronRight className="w-4 h-4 text-zinc-500" />
        )}
        <button
          onClick={toggleAllVisibility}
          className="text-zinc-400 hover:text-zinc-200 transition-colors p-0.5"
          title={allVisible ? '隐藏全部' : '显示全部'}
        >
          {allVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
        </button>
        <Icon className={`w-4 h-4 ${config.color}`} />
        <span className="flex-1 text-xs font-medium">{config.label}</span>
        <span className="text-[10px] text-zinc-500 tabular-nums">{count}</span>
        {generated && <Check className="w-4 h-4 text-emerald-400" />}
        {/* 删除整个类型 */}
        <button
          onClick={(e) => { e.stopPropagation(); handleDeleteType(); }}
          className="text-zinc-500 hover:text-red-400 transition-colors p-0.5"
          title="删除所有图层"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
      
      {/* 展开内容 */}
      {expanded && (
        <div className="pb-2">
          {/* 图层列表 */}
          <div className="pl-5 space-y-0">
            {layers.map(layer => (
              <LayerItem 
                key={layer.id} 
                layer={layer} 
                engine={engine} 
                onUpdate={onUpdate} 
                onConfig={onConfig}
                onDelete={onDeleteLayer}
              />
            ))}
          </div>
          {/* 规则选择和操作按钮 */}
          <div className="flex gap-1 px-2 mt-2 pl-7">
            {/* 规则下拉框 */}
            {ruleOptions.length > 0 && (
              <select
                value={selectedRule}
                onChange={(e) => setSelectedRule(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                className="bg-zinc-700 border border-zinc-600 rounded px-1.5 py-1 text-[10px] text-zinc-300 focus:outline-none focus:border-blue-500 max-w-24 truncate"
                title="选择生成规则"
              >
                {ruleOptions.map(opt => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            )}
            {isGenerating ? (
              <button
                className="flex-1 flex items-center justify-center gap-1 px-2 py-1 bg-red-700 hover:bg-red-600 rounded text-[10px] transition-colors"
                onClick={handleStop}
              >
                <StopCircle className="w-3.5 h-3.5" /> 停止
              </button>
            ) : (
              <button
                className="flex-1 flex items-center justify-center gap-1 px-2 py-1 bg-zinc-700 hover:bg-zinc-600 rounded text-[10px] transition-colors"
                onClick={handleGenerate}
              >
                <Play className="w-3.5 h-3.5" /> 生成
              </button>
            )}
            <button
              className="px-2 py-1 bg-zinc-700 hover:bg-zinc-600 rounded text-[10px] text-zinc-400 transition-colors disabled:opacity-50"
              onClick={() => { engine?.clearByType(type); onUpdate(); }}
              disabled={!generated}
              title="清除生成结果"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// 图层组内容组件（无标题栏）
function LayerGroupContent({ 
  type, 
  layers,
  engine,
  onUpdate 
}: { 
  type: LayerType; 
  layers: LayerData[];
  engine: FakeCityEngine | null;
  onUpdate: () => void;
}) {
  const config = LAYER_CONFIG[type];
  const generated = layers.some(l => l.generated);
  const allVisible = layers.every(l => l.visible);

  const toggleAllVisibility = (e: React.MouseEvent) => {
    e.stopPropagation();
    for (const layer of layers) {
      engine?.layerManager.setLayerVisibility(layer.id, !allVisible);
    }
    onUpdate();
  };

  if (layers.length === 0) return null;

  return (
    <div className="p-2">
      {/* 图层列表 */}
      <div className="space-y-0.5 mb-2">
        {layers.map(layer => (
          <LayerItem key={layer.id} layer={layer} engine={engine} onUpdate={onUpdate} />
        ))}
      </div>
      {/* 操作按钮 */}
      <div className="flex gap-1">
        <button
          onClick={toggleAllVisibility}
          className="px-2 py-1 bg-zinc-700 hover:bg-zinc-600 rounded text-[10px] text-zinc-400 transition-colors"
          title={allVisible ? '隐藏全部' : '显示全部'}
        >
          {allVisible ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
        </button>
        <button
          className="flex-1 flex items-center justify-center gap-1 px-2 py-1 bg-zinc-700 hover:bg-zinc-600 rounded text-[10px] transition-colors"
          onClick={() => engine?.generateByType(type).then(onUpdate)}
        >
          <Play className="w-3 h-3" /> 生成
        </button>
        <button
          className="px-2 py-1 bg-zinc-700 hover:bg-zinc-600 rounded text-[10px] text-zinc-400 transition-colors disabled:opacity-50"
          onClick={() => { engine?.clearByType(type); onUpdate(); }}
          disabled={!generated}
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}

// 从 features 中提取 OSM 主类别
function getOsmCategory(feature: any): string {
  const props = feature?.properties || {};
  // OSM 主要标签优先级
  const osmKeys = ['building', 'highway', 'amenity', 'natural', 'landuse', 'leisure', 'shop', 'waterway', 'railway', 'barrier', 'boundary'];
  for (const key of osmKeys) {
    if (props[key]) return key;
  }
  return 'other';
}

// 按几何类型分组组件
function GeometryGroup({
  geomType,
  features,
  engine,
  onUpdate,
}: {
  geomType: string;
  features: { feature: any; layer: LayerData }[];
  engine: FakeCityEngine | null;
  onUpdate: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const config = GEOMETRY_CONFIG[geomType] || { icon: Layers, label: geomType, color: 'text-zinc-400' };
  const Icon = config.icon;

  if (features.length === 0) return null;

  return (
    <div className="border-b border-zinc-700">
      <div
        className="flex items-center gap-2 px-2 py-1.5 hover:bg-zinc-700/50 cursor-pointer"
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? (
          <ChevronDown className="w-3 h-3 text-zinc-500" />
        ) : (
          <ChevronRight className="w-3 h-3 text-zinc-500" />
        )}
        <Icon className={`w-4 h-4 ${config.color}`} />
        <span className="flex-1 text-xs font-medium">{config.label}</span>
        <span className="text-[10px] text-zinc-500 tabular-nums">{features.length}</span>
      </div>
      {expanded && (
        <div className="pl-6 pb-2 space-y-0.5">
          {features.slice(0, 50).map(({ feature, layer }, idx) => (
            <div key={idx} className="flex items-center gap-2 px-2 py-0.5 text-[10px] text-zinc-400">
              <span className="truncate flex-1" title={feature.properties?.name || layer.name}>
                {feature.properties?.name || `${layer.name} #${idx + 1}`}
              </span>
            </div>
          ))}
          {features.length > 50 && (
            <div className="px-2 text-[10px] text-zinc-500">... 还有 {features.length - 50} 个</div>
          )}
        </div>
      )}
    </div>
  );
}

// 按 OSM 类别分组组件
function OsmCategoryGroup({
  category,
  features,
  engine,
  onUpdate,
}: {
  category: string;
  features: { feature: any; layer: LayerData }[];
  engine: FakeCityEngine | null;
  onUpdate: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const config = OSM_CATEGORY_CONFIG[category] || { label: category, color: 'text-zinc-400' };

  if (features.length === 0) return null;

  return (
    <div className="border-b border-zinc-700">
      <div
        className="flex items-center gap-2 px-2 py-1.5 hover:bg-zinc-700/50 cursor-pointer"
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? (
          <ChevronDown className="w-3 h-3 text-zinc-500" />
        ) : (
          <ChevronRight className="w-3 h-3 text-zinc-500" />
        )}
        <Tags className={`w-4 h-4 ${config.color}`} />
        <span className="flex-1 text-xs font-medium">{config.label}</span>
        <span className="text-[10px] text-zinc-500 tabular-nums">{features.length}</span>
      </div>
      {expanded && (
        <div className="pl-6 pb-2 space-y-0.5">
          {features.slice(0, 50).map(({ feature, layer }, idx) => (
            <div key={idx} className="flex items-center gap-2 px-2 py-0.5 text-[10px] text-zinc-400">
              <span className="truncate flex-1" title={feature.properties?.name || layer.name}>
                {feature.properties?.name || `${layer.name} #${idx + 1}`}
              </span>
            </div>
          ))}
          {features.length > 50 && (
            <div className="px-2 text-[10px] text-zinc-500">... 还有 {features.length - 50} 个</div>
          )}
        </div>
      )}
    </div>
  );
}

export default function LeftPanel({ engine, osmLoading, onUpdate }: LeftPanelProps) {
  const [groupMode, setGroupMode] = useState<GroupMode>('layerType');
  const [configLayer, setConfigLayer] = useState<LayerData | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  // 轮询生成状态
  React.useEffect(() => {
    const interval = setInterval(() => {
      setIsGenerating(engine?.isGenerating ?? false);
    }, 200);
    return () => clearInterval(interval);
  }, [engine]);

  const handleSaveMapping = (layerId: string, mapping: FieldMapping) => {
    engine?.layerManager.setFieldMapping(layerId, mapping);
    onUpdate();
  };

  const handleDeleteLayer = (layer: LayerData) => {
    engine?.removeLayer(layer.id);
    onUpdate();
  };

  // 按类型分组获取图层
  const layersByType: Record<LayerType, LayerData[]> = {
    building: engine?.layerManager.getLayersByType('building') ?? [],
    road: engine?.layerManager.getLayersByType('road') ?? [],
    facility: engine?.layerManager.getLayersByType('facility') ?? [],
    vegetation: engine?.layerManager.getLayersByType('vegetation') ?? [],
    pipeline: engine?.layerManager.getLayersByType('pipeline') ?? [],
    pipePoint: engine?.layerManager.getLayersByType('pipePoint') ?? [],
    model: engine?.layerManager.getLayersByType('model') ?? [],
    unknown: engine?.layerManager.getLayersByType('unknown') ?? [],
  };

  const allLayers = engine?.layerManager.getAllLayers() ?? [];
  const hasData = allLayers.length > 0;
  const stats = engine?.layerManager.getStats();
  const hasGenerated = stats && Object.values(stats).some(s => s.generated > 0);

  // 获取有数据的图层类型
  const activeTypes = (['building', 'road', 'facility', 'vegetation', 'pipeline', 'pipePoint', 'model'] as LayerType[])
    .filter(type => layersByType[type].length > 0);

  // 按几何类型分组
  const featuresByGeometry: Record<string, { feature: any; layer: LayerData }[]> = {};
  for (const layer of allLayers) {
    for (const feature of layer.features) {
      const geomType = feature?.geometry?.type || 'unknown';
      if (!featuresByGeometry[geomType]) featuresByGeometry[geomType] = [];
      featuresByGeometry[geomType].push({ feature, layer });
    }
  }

  // 按 OSM 类别分组
  const featuresByOsmCategory: Record<string, { feature: any; layer: LayerData }[]> = {};
  for (const layer of allLayers) {
    for (const feature of layer.features) {
      const cat = getOsmCategory(feature);
      if (!featuresByOsmCategory[cat]) featuresByOsmCategory[cat] = [];
      featuresByOsmCategory[cat].push({ feature, layer });
    }
  }

  const groupModes: { mode: GroupMode; icon: typeof Layers; label: string }[] = [
    { mode: 'layerType', icon: Layers, label: '图层类型' },
    { mode: 'geometryType', icon: Shapes, label: '几何类型' },
    { mode: 'osmCategory', icon: Tags, label: 'OSM类别' },
  ];

  return (
    <div className="flex flex-col h-full">
      {/* 面板标题 */}
      <div className="h-7 flex items-center px-3 border-b border-zinc-700 bg-zinc-800/50 flex-shrink-0">
        <Layers className="w-3.5 h-3.5 text-zinc-400 mr-2" />
        <span className="text-xs font-medium text-zinc-300">图层</span>
        {osmLoading && (
          <div className="ml-auto flex items-center gap-1 text-blue-400">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span className="text-[10px]">加载中...</span>
          </div>
        )}
      </div>

      {/* 分组模式切换 */}
      {hasData && (
        <div className="flex items-center gap-1 px-2 py-1.5 border-b border-zinc-700 bg-zinc-800/30">
          {groupModes.map(({ mode, icon: MIcon, label }) => (
            <button
              key={mode}
              onClick={() => setGroupMode(mode)}
              className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] transition-colors ${
                groupMode === mode
                  ? 'bg-zinc-600 text-zinc-100'
                  : 'text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200'
              }`}
              title={label}
            >
              <MIcon className="w-3 h-3" />
              {label}
            </button>
          ))}
        </div>
      )}

      {/* 图层列表 */}
      <div className="flex-1 overflow-y-auto">
        {osmLoading && !hasData ? (
          <div className="flex flex-col items-center justify-center h-full text-zinc-500 text-xs p-4">
            <Loader2 className="w-8 h-8 mb-2 animate-spin text-blue-400" />
            <p className="text-blue-400">正在获取OSM数据...</p>
            <p className="text-[10px] mt-1 text-zinc-500">请稍候</p>
          </div>
        ) : !hasData ? (
          <div className="flex flex-col items-center justify-center h-full text-zinc-500 text-xs p-4">
            <Layers className="w-8 h-8 mb-2 opacity-30" />
            <p>暂无数据</p>
            <p className="text-[10px] mt-1">通过菜单导入GeoJSON</p>
            <p className="text-[10px]">或框选获取OSM数据</p>
          </div>
        ) : groupMode === 'layerType' ? (
          <div className="divide-y divide-zinc-700">
            {activeTypes.map(type => (
              <LayerGroup
                key={type}
                type={type}
                layers={layersByType[type]}
                engine={engine}
                onUpdate={onUpdate}
                onConfig={setConfigLayer}
                onDeleteLayer={handleDeleteLayer}
                isGenerating={isGenerating}
              />
            ))}
          </div>
        ) : groupMode === 'geometryType' ? (
          <div>
            {['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']
              .filter(g => featuresByGeometry[g]?.length > 0)
              .map(geomType => (
                <GeometryGroup
                  key={geomType}
                  geomType={geomType}
                  features={featuresByGeometry[geomType]}
                  engine={engine}
                  onUpdate={onUpdate}
                />
              ))}
          </div>
        ) : (
          <div>
            {Object.keys(OSM_CATEGORY_CONFIG)
              .filter(cat => featuresByOsmCategory[cat]?.length > 0)
              .map(category => (
                <OsmCategoryGroup
                  key={category}
                  category={category}
                  features={featuresByOsmCategory[category]}
                  engine={engine}
                  onUpdate={onUpdate}
                />
              ))}
          </div>
        )}
      </div>

      {/* 底部操作按钮 */}
      {hasData && (
        <div className="p-2 border-t border-zinc-700 flex gap-2">
          <button
            className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded text-xs font-medium transition-colors
              ${!isGenerating
                ? 'bg-blue-600 hover:bg-blue-500' 
                : 'bg-zinc-700 text-zinc-500 cursor-not-allowed'}`}
            disabled={isGenerating}
            onClick={() => engine?.generateAll().then(onUpdate)}
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            全部生成
          </button>
          
          <button
            className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded text-xs transition-colors
              ${hasGenerated && !isGenerating
                ? 'bg-zinc-700 hover:bg-zinc-600' 
                : 'bg-zinc-700/50 text-zinc-500 cursor-not-allowed'}`}
            disabled={!hasGenerated || isGenerating}
            onClick={() => { engine?.clearAll(); onUpdate(); }}
          >
            <Trash2 className="w-3.5 h-3.5" /> 清除生成
          </button>
        </div>
      )}

      {/* 图层配置对话框 */}
      <LayerConfigDialog
        isOpen={configLayer !== null}
        onClose={() => setConfigLayer(null)}
        layer={configLayer}
        onSave={handleSaveMapping}
      />
    </div>
  );
}

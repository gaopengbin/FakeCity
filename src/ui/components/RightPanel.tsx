import React, { useState } from 'react';
import { FakeCityEngine } from '../../core/FakeCityEngine';
import type { LayerType } from '../../core/LayerManager';
import { 
  Settings, FileCode,
  Building2, Route, Trees, MapPin, Pipette
} from 'lucide-react';
import BuildingEditor from './BuildingEditor';
import ResizablePanelGroup from './ResizablePanelGroup';

interface RightPanelProps {
  engine: FakeCityEngine | null;
  onUpdate: () => void;
  selectedPreviewFeature?: GeoJSON.Feature | null;
}

const TYPE_CONFIG: Record<LayerType, { icon: typeof Building2; label: string; color: string }> = {
  building: { icon: Building2, label: '建筑', color: 'text-blue-400' },
  road: { icon: Route, label: '道路', color: 'text-amber-400' },
  facility: { icon: MapPin, label: '设施', color: 'text-emerald-400' },
  vegetation: { icon: Trees, label: '植被', color: 'text-green-400' },
  pipeline: { icon: Pipette, label: '管线', color: 'text-sky-400' },
  pipePoint: { icon: MapPin, label: '管点', color: 'text-cyan-400' },
  model: { icon: Building2, label: '模型', color: 'text-violet-400' },
  unknown: { icon: Settings, label: '其他', color: 'text-zinc-400' },
};

// 单个类型的规则选择器
function TypeRuleSelector({ 
  type, 
  engine, 
  onUpdate 
}: { 
  type: LayerType; 
  engine: FakeCityEngine;
  onUpdate: () => void;
}) {
  const config = TYPE_CONFIG[type];
  const Icon = config.icon;
  const rpks = engine.getRpksForType(type);
  const currentRpk = engine.rpkByType[type];
  const stats = engine.layerManager.getStats();
  const hasData = stats[type].total > 0;
  
  // 没有数据或没有可用规则则不显示
  if (!hasData) return null;

  return (
    <div className="mb-3">
      <div className="flex items-center gap-2 mb-1.5">
        <Icon className={`w-3.5 h-3.5 ${config.color}`} />
        <span className="text-xs font-medium text-zinc-300">{config.label}</span>
        <span className="text-[10px] text-zinc-500">({stats[type].total})</span>
      </div>
      
      {rpks.length > 0 ? (
        <select
          className="w-full bg-zinc-700 border border-zinc-600 rounded px-2 py-1.5 text-xs focus:outline-none focus:border-blue-500"
          value={currentRpk}
          onChange={e => { engine.setRpkForType(type, e.target.value); onUpdate(); }}
        >
          <option value="">前端默认规则</option>
          {rpks.map(rpk => (
            <option key={rpk.id} value={rpk.id}>
              {rpk.name.replace('.rpk', '')}
            </option>
          ))}
        </select>
      ) : (
        <div className="text-[10px] text-zinc-500 bg-zinc-700/50 rounded px-2 py-1.5">
          {type === 'building' ? '后端未连接，使用前端规则' : '暂无可用规则'}
        </div>
      )}
    </div>
  );
}

export default function RightPanel({ engine, onUpdate, selectedPreviewFeature }: RightPanelProps) {
  const [isGenerating, setIsGenerating] = useState(false);
  
  // 轮询生成状态
  React.useEffect(() => {
    const interval = setInterval(() => {
      setIsGenerating(engine?.isGenerating ?? false);
    }, 200);
    return () => clearInterval(interval);
  }, [engine]);

  const stats = engine?.layerManager.getStats();
  const hasData = stats && Object.values(stats).some(s => s.total > 0);
  const hasGenerated = stats && Object.values(stats).some(s => s.generated > 0);

  // 生成规则内容
  const rulesContent = (
    <div className="p-3">
      {engine && hasData ? (
        <div className="space-y-0">
          {(['building', 'vegetation'] as LayerType[]).map(type => (
            <TypeRuleSelector 
              key={type} 
              type={type} 
              engine={engine} 
              onUpdate={onUpdate} 
            />
          ))}
        </div>
      ) : (
        <div className="text-[10px] text-zinc-500 bg-zinc-700/50 rounded px-2 py-1.5">
          {engine ? '导入数据后可选择规则' : '等待引擎初始化...'}
        </div>
      )}
      
    </div>
  );

  // 建筑属性编辑器内容
  const buildingEditorContent = engine?.selectedBuilding ? (
    <BuildingEditor engine={engine} onUpdate={onUpdate} />
  ) : null;
  
  // 预览要素属性内容
  const previewFeatureContent = selectedPreviewFeature ? (
    <div className="p-3 text-xs space-y-2 max-h-full overflow-auto">
      <div className="text-zinc-400 mb-2">
        <span className="text-zinc-500">类型: </span>
        <span className="text-zinc-300">{selectedPreviewFeature.geometry?.type || '未知'}</span>
      </div>
      {selectedPreviewFeature.properties && Object.keys(selectedPreviewFeature.properties).length > 0 ? (
        <div className="space-y-1">
          {Object.entries(selectedPreviewFeature.properties).map(([key, value]) => (
            <div key={key} className="flex gap-2">
              <span className="text-zinc-500 flex-shrink-0 truncate" style={{ maxWidth: '40%' }}>{key}:</span>
              <span className="text-zinc-300 truncate flex-1" title={String(value ?? '')}>
                {value === null || value === undefined ? <span className="text-zinc-600">null</span> : String(value)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-zinc-500">无属性数据</div>
      )}
    </div>
  ) : null;

  return (
    <div className="flex flex-col h-full">
      {/* 面板标题 */}
      <div className="h-7 flex items-center px-3 border-b border-zinc-700 bg-zinc-800/50 flex-shrink-0">
        <Settings className="w-3.5 h-3.5 text-zinc-400 mr-2" />
        <span className="text-xs font-medium text-zinc-300">属性</span>
      </div>
      
      {/* 可调整大小的面板组 */}
      <div className="flex-1 overflow-hidden">
        <ResizablePanelGroup
          className="h-full"
          sections={[
            ...(previewFeatureContent ? [{
              id: 'preview-feature',
              title: '要素属性',
              icon: <MapPin className="w-3.5 h-3.5 text-yellow-400" />,
              content: previewFeatureContent,
              minHeight: 80,
              defaultHeight: 200,
            }] : []),
            ...(buildingEditorContent ? [{
              id: 'building-editor',
              title: '建筑属性',
              icon: <Building2 className="w-3.5 h-3.5 text-blue-400" />,
              content: buildingEditorContent,
              minHeight: 100,
              defaultHeight: 280,
            }] : []),
            {
              id: 'rules',
              title: '生成规则',
              icon: <FileCode className="w-3.5 h-3.5 text-zinc-400" />,
              content: rulesContent,
              minHeight: 80,
              defaultHeight: 200,
            },
          ]}
        />
      </div>
      
    </div>
  );
}

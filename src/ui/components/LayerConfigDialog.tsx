import React, { useState, useEffect } from 'react';
import { X, Settings2 } from 'lucide-react';
import type { LayerData, FieldMapping, LayerType } from '../../core/LayerManager';

interface LayerConfigDialogProps {
  isOpen: boolean;
  onClose: () => void;
  layer: LayerData | null;
  onSave: (layerId: string, mapping: FieldMapping) => void;
}

// 需要单位选择的字段
const FIELDS_WITH_UNIT: Record<string, { unitKey: keyof FieldMapping; label: string }> = {
  heightField: { unitKey: 'heightUnit', label: '高度单位' },
  widthField: { unitKey: 'widthUnit', label: '宽度单位' },
  diameterField: { unitKey: 'diameterUnit', label: '管径单位' },
  depthField: { unitKey: 'depthUnit', label: '埋深单位' },
};

const UNIT_OPTIONS = [
  { value: 'mm', label: '毫米 (mm)' },
  { value: 'cm', label: '厘米 (cm)' },
  { value: 'm', label: '米 (m)' },
];

// 不同图层类型可用的映射字段
const MAPPING_OPTIONS: Record<LayerType, { key: keyof FieldMapping; label: string }[]> = {
  building: [
    { key: 'heightField', label: '高度字段' },
    { key: 'floorsField', label: '层数字段' },
    { key: 'nameField', label: '名称字段' },
    { key: 'typeField', label: '类型字段' },
  ],
  road: [
    { key: 'widthField', label: '宽度字段' },
    { key: 'nameField', label: '名称字段' },
    { key: 'typeField', label: '类型字段' },
  ],
  pipeline: [
    { key: 'diameterField', label: '管径字段' },
    { key: 'depthField', label: '埋深字段' },
    { key: 'materialField', label: '管材字段' },
    { key: 'nameField', label: '名称字段' },
    { key: 'typeField', label: '类型字段' },
  ],
  facility: [
    { key: 'nameField', label: '名称字段' },
    { key: 'typeField', label: '类型字段' },
  ],
  vegetation: [
    { key: 'heightField', label: '高度字段' },
    { key: 'nameField', label: '名称字段' },
    { key: 'typeField', label: '类型字段' },
  ],
  pipePoint: [
    { key: 'nameField', label: '名称字段' },
    { key: 'typeField', label: '类型字段' },
  ],
  model: [],
  unknown: [
    { key: 'nameField', label: '名称字段' },
    { key: 'typeField', label: '类型字段' },
  ],
};

// 建模规则使用的类型名称枚举
const TYPE_ENUMS: Record<LayerType, { label: string; values: string[] }[]> = {
  building: [
    { label: '建筑类型', values: ['residential', 'commercial', 'industrial', 'office', 'retail', 'apartments', 'house', 'school', 'hospital', 'hotel', 'warehouse'] },
    { label: '屋顶类型', values: ['flat', 'gabled', 'hipped', 'pyramidal', 'dome', 'mansard'] },
  ],
  road: [
    { label: '道路类型', values: ['primary', 'secondary', 'tertiary', 'residential', 'service', 'footway', 'cycleway', 'path'] },
    { label: '路面材质', values: ['asphalt', 'concrete', 'paved', 'gravel', 'dirt'] },
  ],
  pipeline: [
    { label: '管线类型', values: ['给水', '排水', '雨水', '污水', '燃气', '热力', '电力', '通信'] },
    { label: '管材', values: ['钢管', '铸铁', 'PE', 'PVC', '混凝土'] },
  ],
  pipePoint: [
    { label: '管点类型', values: ['阀门', '消火栓', '检查井', '排气阀', '泄压阀', '三通', '四通', '弯头', '变径'] },
  ],
  facility: [
    { label: '设施类型', values: ['bench', 'lamp', 'trash_can', 'tree', 'bus_stop', 'parking', 'fountain'] },
  ],
  vegetation: [
    { label: '植被类型', values: ['tree', 'hedge', 'grass', 'shrub', 'flower'] },
    { label: '树种', values: ['oak', 'pine', 'maple', 'birch', 'palm'] },
  ],
  model: [],
  unknown: [],
};

export default function LayerConfigDialog({ isOpen, onClose, layer, onSave }: LayerConfigDialogProps) {
  const [mapping, setMapping] = useState<FieldMapping>({});

  useEffect(() => {
    if (layer) {
      setMapping(layer.fieldMapping || {});
    }
  }, [layer]);

  if (!isOpen || !layer) return null;

  const options = MAPPING_OPTIONS[layer.type] || [];
  const fields = layer.sourceFields || [];

  const handleChange = (key: keyof FieldMapping, value: string) => {
    setMapping(prev => ({
      ...prev,
      [key]: value || undefined,
    }));
  };

  const handleSave = () => {
    onSave(layer.id, mapping);
    onClose();
  };

  // 获取字段的示例值
  const getSampleValue = (fieldName: string): string => {
    for (const f of layer.features.slice(0, 5)) {
      const val = f?.properties?.[fieldName];
      if (val !== undefined && val !== null) {
        return String(val).slice(0, 30);
      }
    }
    return '-';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-zinc-800 rounded-lg shadow-xl w-[500px] max-h-[80vh] flex flex-col border border-zinc-600">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-700">
          <div className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-zinc-400" />
            <h2 className="text-sm font-semibold text-white">图层配置 - {layer.name}</h2>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-4">
          {options.length === 0 ? (
            <div className="text-center text-zinc-500 py-8">
              此类型图层暂无可配置的字段映射
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-zinc-400 mb-4">
                配置数据字段到生成规则参数的映射关系
              </p>
              
              {options.map(({ key, label }) => {
                const unitConfig = FIELDS_WITH_UNIT[key];
                const hasUnit = unitConfig && mapping[key]; // 只有选了字段才显示单位
                return (
                  <div key={key} className="space-y-1">
                    <label className="text-xs text-zinc-300">{label}</label>
                    <div className={hasUnit ? "flex gap-2" : ""}>
                      <select
                        value={mapping[key] || ''}
                        onChange={(e) => handleChange(key, e.target.value)}
                        className={`bg-zinc-700 border border-zinc-600 rounded px-3 py-1.5 text-sm text-zinc-200 focus:outline-none focus:border-blue-500 ${hasUnit ? 'flex-1' : 'w-full'}`}
                      >
                        <option value="">-- 不映射 --</option>
                        {fields.map(field => (
                          <option key={field} value={field}>
                            {field} (示例: {getSampleValue(field)})
                          </option>
                        ))}
                      </select>
                      {hasUnit && (
                        <select
                          value={mapping[unitConfig.unitKey] || 'm'}
                          onChange={(e) => handleChange(unitConfig.unitKey, e.target.value)}
                          className="w-28 bg-zinc-700 border border-zinc-600 rounded px-2 py-1.5 text-sm text-zinc-200 focus:outline-none focus:border-blue-500"
                        >
                          {UNIT_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* 字段列表预览 */}
              <div className="mt-6 pt-4 border-t border-zinc-700">
                <p className="text-xs text-zinc-400 mb-2">数据源字段 ({fields.length})</p>
                <div className="max-h-32 overflow-auto bg-zinc-900 rounded p-2">
                  {fields.length === 0 ? (
                    <span className="text-zinc-500 text-xs">无字段</span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {fields.map(field => (
                        <span 
                          key={field} 
                          className="px-2 py-0.5 bg-zinc-700 rounded text-xs text-zinc-300"
                        >
                          {field}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* 类型匹配名称枚举 */}
              {TYPE_ENUMS[layer.type]?.length > 0 && (
                <div className="mt-4 pt-4 border-t border-zinc-700">
                  <p className="text-xs text-zinc-400 mb-2">建模规则可识别的类型名称</p>
                  <div className="space-y-2">
                    {TYPE_ENUMS[layer.type].map(({ label, values }) => (
                      <div key={label}>
                        <p className="text-[10px] text-zinc-500 mb-1">{label}:</p>
                        <div className="flex flex-wrap gap-1">
                          {values.map(v => (
                            <span key={v} className="px-1.5 py-0.5 bg-zinc-700/50 rounded text-[10px] text-zinc-400">
                              {v}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-zinc-700 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-sm text-zinc-300 hover:text-white hover:bg-zinc-700 rounded"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            className="px-4 py-1.5 text-sm bg-blue-600 hover:bg-blue-500 text-white rounded"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
}

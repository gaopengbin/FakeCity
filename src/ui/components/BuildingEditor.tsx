import React, { useState, useEffect } from 'react';
import { FakeCityEngine } from '../../core/FakeCityEngine';
import { X, RefreshCw, RotateCcw, Building2 } from 'lucide-react';

interface RpkAttribute {
  type: string;
  annotations?: any[][];
}

interface CgaParam {
  name: string;
  default: string;
  group: string | null;
  description: string | null;
  range: { type: 'enum'; options: string[] } | { type: 'number'; min: number; max: number } | null;
  order: number | null;
  color: boolean;
  file: boolean;
  source: string;
}

interface ParsedAttribute {
  name: string;
  type: string;
  description?: string;
  group?: string;
  order?: number;
  range?: any[];
  file?: boolean;
  isColor?: boolean;  // @Color annotation
  value: any;
  cgaDefault?: string; // CGA 源码中的默认值
}

// 解析注解信息
function parseAnnotations(annotations: any[][] | undefined): {
  description?: string;
  group?: string;
  order?: number;
  range?: any[];
  file?: boolean;
  isColor?: boolean;
} {
  if (!annotations) return {};
  const result: any = {};
  
  for (const ann of annotations) {
    if (!ann || ann.length < 1) continue;
    const annType = ann[0];
    
    if (annType === '@Description' || annType === '@Decription') {
      result.description = ann.find((v, i) => i > 0 && typeof v === 'string' && v !== '#NULL#');
    } else if (annType === '@Group') {
      result.group = ann.find((v, i) => i > 0 && typeof v === 'string' && v !== '#NULL#');
    } else if (annType === '@Order') {
      const orderVal = ann.find((v, i) => i > 0 && typeof v === 'number');
      if (orderVal !== undefined) result.order = orderVal;
    } else if (annType === '@Range') {
      const rangeVals = ann.filter((v, i) => i > 0 && v !== '#NULL#');
      if (rangeVals.length > 0) {
        result.range = rangeVals;
      }
    } else if (annType === '@File') {
      result.file = true;
    } else if (annType === '@Color') {
      result.isColor = true;
    }
  }
  return result;
}

// 获取默认值
function getDefaultValue(attr: RpkAttribute, parsed: ReturnType<typeof parseAnnotations>, cgaDefault?: any): any {
  // 优先使用 CGA 的默认值
  if (cgaDefault !== undefined && cgaDefault !== null) {
    return cgaDefault;
  }
  
  if (attr.type === 'float') {
    if (parsed.range && parsed.range.length >= 2 && typeof parsed.range[0] === 'number') {
      return (parsed.range[0] + parsed.range[1]) / 2;
    }
    return 0;
  }
  if (attr.type === 'bool') return false;
  if (attr.type === 'string') {
    if (parsed.range && parsed.range.length > 0) {
      return parsed.range[0];
    }
    return '';
  }
  return '';
}

interface BuildingEditorProps {
  engine: FakeCityEngine | null;
  onUpdate: () => void;
}

export default function BuildingEditor({ engine, onUpdate }: BuildingEditorProps) {
  const [attributes, setAttributes] = useState<ParsedAttribute[]>([]);
  const [values, setValues] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  // 加载 RPK 属性
  useEffect(() => {
    const loadAttributes = async () => {
      if (!engine?.selectedBuilding || !engine.currentRpkId) {
        setAttributes([]);
        setValues({});
        return;
      }

      setLoading(true);
      try {
        // 并行加载 pyprt 属性信息和 CGA 参数信息
        const [rpkAttrs, cgaParamsRes] = await Promise.all([
          engine.getRpkAttributes(engine.currentRpkId),
          fetch(`${engine.backendUrl}/rpk/${encodeURIComponent(engine.currentRpkId)}/params`)
            .then(r => r.ok ? r.json() : null)
            .catch(() => null)
        ]);
        
        // 将 CGA 参数转为查找表
        const cgaParamsMap: Record<string, CgaParam> = {};
        if (cgaParamsRes?.params) {
          for (const p of cgaParamsRes.params) {
            cgaParamsMap[p.name] = p;
          }
        }
        
        // 获取该建筑生成时使用的属性
        const savedAttrs = engine.buildingAttrsMap.get(engine.selectedBuilding) || {};
        
        const parsed: ParsedAttribute[] = [];
        for (const [name, attr] of Object.entries(rpkAttrs) as [string, RpkAttribute][]) {
          const annot = parseAnnotations(attr.annotations);
          const cgaParam = cgaParamsMap[name];
          
          // 合并 CGA 参数信息
          if (cgaParam) {
            if (!annot.description && cgaParam.description) {
              annot.description = cgaParam.description;
            }
            if (!annot.group && cgaParam.group) {
              annot.group = cgaParam.group;
            }
            // 对于枚举类型，优先使用 CGA 的选项（通常更完整）
            if (cgaParam.range) {
              if (cgaParam.range.type === 'enum') {
                annot.range = cgaParam.range.options;
              } else if (cgaParam.range.type === 'number' && !annot.range) {
                annot.range = [cgaParam.range.min, cgaParam.range.max];
              }
            }
            if (annot.order === undefined && cgaParam.order !== null) {
              annot.order = cgaParam.order;
            }
            if (!annot.isColor && cgaParam.color) {
              annot.isColor = true;
            }
            if (!annot.file && cgaParam.file) {
              annot.file = true;
            }
          }
          
          const defaultVal = getDefaultValue(attr, annot, cgaParam?.default);
          parsed.push({
            name,
            type: attr.type,
            ...annot,
            value: defaultVal,
            cgaDefault: cgaParam?.default,
          });
        }
        
        // 按组和顺序排序
        parsed.sort((a, b) => {
          const groupA = a.group || 'zzz';
          const groupB = b.group || 'zzz';
          if (groupA !== groupB) return groupA.localeCompare(groupB);
          return (a.order || 999) - (b.order || 999);
        });
        
        setAttributes(parsed);
        
        // 使用已保存的属性值，如果没有则用默认值
        const initialValues: Record<string, any> = {};
        for (const attr of parsed) {
          // 优先使用已保存的值
          if (savedAttrs.hasOwnProperty(attr.name)) {
            initialValues[attr.name] = savedAttrs[attr.name];
          } else {
            initialValues[attr.name] = attr.value;
          }
        }
        setValues(initialValues);
        
      } catch (e) {
        console.error('Failed to load RPK attributes:', e);
      }
      setLoading(false);
    };

    loadAttributes();
  }, [engine?.selectedBuilding, engine?.currentRpkId]);

  // 更新值
  const updateValue = (name: string, value: any) => {
    setValues(prev => ({ ...prev, [name]: value }));
  };

  // 重置为默认值
  const resetToDefaults = () => {
    const defaultValues: Record<string, any> = {};
    for (const attr of attributes) {
      defaultValues[attr.name] = attr.value;
    }
    setValues(defaultValues);
  };

  // 重新生成建筑
  const regenerateBuilding = async () => {
    if (!engine?.selectedBuilding || !engine.selectedFeature) return;
    
    setRegenerating(true);
    try {
      // 根据属性类型过滤和转换值
      const typedAttrs: Record<string, any> = {};
      for (const attr of attributes) {
        const val = values[attr.name];
        if (val === undefined || val === null || val === '') continue;
        
        if (attr.type === 'float') {
          const num = Number(val);
          if (!isNaN(num)) typedAttrs[attr.name] = num;
        } else if (attr.type === 'bool') {
          typedAttrs[attr.name] = Boolean(val);
        } else if (attr.type === 'string') {
          typedAttrs[attr.name] = String(val);
        }
      }
      
      await engine.regenerateSelectedBuilding(typedAttrs);
      onUpdate();
    } catch (e) {
      console.error('Regeneration failed:', e);
    }
    setRegenerating(false);
  };

  if (!engine?.selectedBuilding) {
    return null;
  }

  const feature = engine.selectedFeature;
  const props = feature?.properties || {};

  // 按组分类
  const grouped: Record<string, ParsedAttribute[]> = {};
  for (const attr of attributes) {
    const group = attr.group || '其他';
    if (!grouped[group]) grouped[group] = [];
    grouped[group].push(attr);
  }

  return (
    <div className="p-3">
      {/* 取消选择按钮 */}
      <div className="flex items-center justify-end mb-2">
        <button
          onClick={() => engine.selectBuilding(null)}
          className="p-1 hover:bg-zinc-700 rounded transition-colors text-zinc-500 hover:text-zinc-300"
          title="取消选择"
        >
          <X className="w-3 h-3" />
        </button>
      </div>

      {/* 原始属性 */}
      {Object.keys(props).length > 0 && (
        <div className="mb-3 p-2 bg-zinc-900 rounded text-[10px]">
          <div className="text-zinc-500 mb-1">GeoJSON 属性</div>
          {Object.entries(props).slice(0, 5).map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <span className="text-zinc-500">{k}:</span>
              <span className="text-zinc-300">{String(v)}</span>
            </div>
          ))}
          {Object.keys(props).length > 5 && (
            <div className="text-zinc-500">... +{Object.keys(props).length - 5} more</div>
          )}
        </div>
      )}

      {/* RPK 属性编辑器 */}
      {engine.currentRpkId ? (
        loading ? (
          <div className="text-center py-4 text-zinc-500 text-xs">
            <RefreshCw className="w-4 h-4 animate-spin mx-auto mb-1" />
            加载属性...
          </div>
        ) : attributes.length > 0 ? (
          <>
            <div className="space-y-3 overflow-y-auto pr-1">
              {Object.entries(grouped).map(([groupName, attrs]) => (
                <div key={groupName}>
                  <div className="text-[10px] text-blue-400 mb-1.5 font-medium">{groupName}</div>
                  <div className="space-y-2">
                    {attrs.map(attr => (
                      <AttributeControl
                        key={attr.name}
                        attr={attr}
                        value={values[attr.name]}
                        onChange={(v) => updateValue(attr.name, v)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* 操作按钮 */}
            <div className="flex gap-2 mt-3">
              <button
                onClick={resetToDefaults}
                className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-[10px] bg-zinc-700 hover:bg-zinc-600 rounded transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                重置
              </button>
              <button
                onClick={regenerateBuilding}
                disabled={regenerating}
                className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-[10px] bg-blue-600 hover:bg-blue-500 rounded transition-colors disabled:opacity-50"
              >
                {regenerating ? (
                  <RefreshCw className="w-3 h-3 animate-spin" />
                ) : (
                  <RefreshCw className="w-3 h-3" />
                )}
                重新生成
              </button>
            </div>
          </>
        ) : (
          <div className="text-center py-4 text-zinc-500 text-[10px]">
            该 RPK 没有可编辑的属性
          </div>
        )
      ) : (
        <div className="text-center py-4 text-zinc-500 text-[10px]">
          使用前端规则，无 CGA 属性可编辑
        </div>
      )}
    </div>
  );
}


// 单个属性控件
function AttributeControl({ 
  attr, 
  value, 
  onChange 
}: { 
  attr: ParsedAttribute; 
  value: any; 
  onChange: (v: any) => void;
}) {
  const isEnum = attr.type === 'string' && attr.range && attr.range.length > 0 && typeof attr.range[0] === 'string';
  const isNumericRange = attr.type === 'float' && attr.range && attr.range.length >= 2 && typeof attr.range[0] === 'number';
  // 使用 @Color 注解或属性名检测颜色属性（仅 string 类型）
  const isColor = attr.type === 'string' && (attr.isColor || 
    attr.name.toLowerCase().includes('color') || 
    attr.name.toLowerCase().includes('colour'));

  // 颜色值转换：确保是 #RRGGBB 格式
  const normalizeColor = (v: string): string => {
    if (!v) return '#888888';
    if (v.startsWith('#')) return v;
    // 尝试解析常见颜色名
    const colors: Record<string, string> = {
      red: '#ff0000', green: '#00ff00', blue: '#0000ff',
      white: '#ffffff', black: '#000000', gray: '#888888',
      yellow: '#ffff00', orange: '#ff8800', purple: '#8800ff',
      cyan: '#00ffff', magenta: '#ff00ff', brown: '#8b4513',
    };
    return colors[v.toLowerCase()] || '#888888';
  };

  return (
    <div className="text-[11px]">
      <div className="flex items-center gap-1 mb-0.5">
        <span className="text-zinc-400">{attr.name}</span>
        {attr.description && (
          <span className="text-zinc-500 text-[9px] cursor-help" title={attr.description}>ⓘ</span>
        )}
        {attr.cgaDefault && (
          <span className="text-zinc-600 text-[9px] ml-auto" title={`CGA 默认: ${attr.cgaDefault}`}>
            [{attr.cgaDefault.length > 15 ? attr.cgaDefault.slice(0, 15) + '...' : attr.cgaDefault}]
          </span>
        )}
      </div>
      {attr.description && (
        <div className="text-zinc-500 text-[9px] mb-1 leading-tight">{attr.description}</div>
      )}
      
      {attr.type === 'bool' ? (
        <label className="flex items-center gap-2 text-zinc-300">
          <input
            type="checkbox"
            checked={Boolean(value)}
            onChange={e => onChange(e.target.checked)}
          />
          <span>{value ? '是' : '否'}</span>
        </label>
      ) : isColor ? (
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={normalizeColor(String(value))}
            onChange={e => onChange(e.target.value)}
            className="w-8 h-6 rounded border border-zinc-600 cursor-pointer bg-transparent"
          />
          <input
            type="text"
            value={String(value || '')}
            onChange={e => onChange(e.target.value)}
            placeholder="#RRGGBB"
            className="flex-1 bg-zinc-800 border border-zinc-600 rounded px-2 py-1 text-zinc-300 text-[10px]"
          />
        </div>
      ) : isEnum ? (
        <select
          value={String(value)}
          onChange={e => onChange(e.target.value)}
          className="w-full bg-zinc-800 border border-zinc-600 rounded px-2 py-1.5 text-zinc-300 text-[10px] cursor-pointer"
        >
          {/* 如果当前值不在选项中，添加一个禁用选项 */}
          {value && !attr.range!.includes(String(value)) && (
            <option value={value} disabled className="text-zinc-500">
              {value} (当前值)
            </option>
          )}
          {attr.range!.map((opt: string) => (
            <option key={opt} value={opt}>{opt}</option>
          ))}
        </select>
      ) : isNumericRange ? (
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={attr.range![0]}
            max={attr.range![1]}
            step={(attr.range![1] - attr.range![0]) / 100}
            value={Number(value) || 0}
            onChange={e => onChange(Number(e.target.value))}
            className="flex-1"
          />
          <span className="w-12 text-right text-zinc-400 text-[10px]">
            {Number(value).toFixed(1)}
          </span>
        </div>
      ) : attr.type === 'float' ? (
        <input
          type="number"
          value={Number(value) || 0}
          onChange={e => onChange(Number(e.target.value))}
          className="w-full bg-zinc-800 border border-zinc-600 rounded px-2 py-1 text-zinc-300 text-[10px]"
        />
      ) : (
        <input
          type="text"
          value={String(value || '')}
          onChange={e => onChange(e.target.value)}
          className="w-full bg-zinc-800 border border-zinc-600 rounded px-2 py-1 text-zinc-300 text-[10px]"
        />
      )}
    </div>
  );
}

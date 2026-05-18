import React, { useState } from 'react';
import { X, Download, Building2, Route, MapPin, Trees, Droplets, Train, ShoppingBag, Landmark, ParkingSquare, Fence, Zap, Mountain } from 'lucide-react';
import type { BoundingBox } from '../../core/OSMFetcher';

interface OSMDataType {
  id: string;
  label: string;
  icon: typeof Building2;
  color: string;
  overpassKey: string;
}

const OSM_DATA_TYPES: OSMDataType[] = [
  { id: 'building', label: '建筑', icon: Building2, color: 'text-blue-400', overpassKey: 'building' },
  { id: 'road', label: '道路', icon: Route, color: 'text-amber-400', overpassKey: 'highway' },
  { id: 'amenity', label: '设施', icon: MapPin, color: 'text-emerald-400', overpassKey: 'amenity' },
  { id: 'vegetation', label: '自然', icon: Trees, color: 'text-green-400', overpassKey: 'natural' },
  { id: 'landuse', label: '用地', icon: ParkingSquare, color: 'text-lime-400', overpassKey: 'landuse' },
  { id: 'waterway', label: '水系', icon: Droplets, color: 'text-cyan-400', overpassKey: 'waterway' },
  { id: 'railway', label: '铁路', icon: Train, color: 'text-slate-400', overpassKey: 'railway' },
  { id: 'leisure', label: '休闲', icon: Landmark, color: 'text-pink-400', overpassKey: 'leisure' },
  { id: 'shop', label: '商业', icon: ShoppingBag, color: 'text-orange-400', overpassKey: 'shop' },
  { id: 'barrier', label: '围栏', icon: Fence, color: 'text-stone-400', overpassKey: 'barrier' },
  { id: 'power', label: '电力', icon: Zap, color: 'text-yellow-400', overpassKey: 'power' },
  { id: 'man_made', label: '人造物', icon: Mountain, color: 'text-violet-400', overpassKey: 'man_made' },
];

interface OSMSelectDialogProps {
  bbox: BoundingBox;
  onConfirm: (types: string[]) => void;
  onCancel: () => void;
}

export default function OSMSelectDialog({ bbox, onConfirm, onCancel }: OSMSelectDialogProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set(['building', 'road']));

  const toggleType = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectAll = () => {
    setSelected(new Set(OSM_DATA_TYPES.map(t => t.id)));
  };

  const selectNone = () => {
    setSelected(new Set());
  };

  // 计算大致面积
  const R = 6371;
  const lat1 = bbox.south * Math.PI / 180;
  const lat2 = bbox.north * Math.PI / 180;
  const dLat = (bbox.north - bbox.south) * Math.PI / 180;
  const dLon = (bbox.east - bbox.west) * Math.PI / 180;
  const area = Math.abs(dLat) * Math.abs(dLon) * R * R * Math.cos((lat1 + lat2) / 2);

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[100]">
      <div className="bg-zinc-800 rounded-lg shadow-2xl border border-zinc-700 w-80 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-700 bg-zinc-800/80">
          <h3 className="text-sm font-medium text-zinc-100">获取 OSM 数据</h3>
          <button
            onClick={onCancel}
            className="text-zinc-400 hover:text-zinc-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Area info */}
        <div className="px-4 py-2 bg-zinc-900/50 border-b border-zinc-700">
          <div className="text-[10px] text-zinc-500 space-y-0.5">
            <div>范围: {bbox.west.toFixed(4)}° ~ {bbox.east.toFixed(4)}° E</div>
            <div className="ml-[38px]">{bbox.south.toFixed(4)}° ~ {bbox.north.toFixed(4)}° N</div>
            <div>面积: 约 {area.toFixed(2)} km²</div>
          </div>
          {area > 10 && (
            <div className="mt-1 text-[10px] text-amber-400">
              ⚠ 区域较大，可能需要较长时间
            </div>
          )}
        </div>

        {/* Data type selection */}
        <div className="p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-zinc-400">选择数据类型</span>
            <div className="flex gap-2">
              <button
                onClick={selectAll}
                className="text-[10px] text-blue-400 hover:text-blue-300"
              >
                全选
              </button>
              <button
                onClick={selectNone}
                className="text-[10px] text-zinc-400 hover:text-zinc-300"
              >
                清空
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 max-h-64 overflow-y-auto">
            {OSM_DATA_TYPES.map(type => {
              const Icon = type.icon;
              const isSelected = selected.has(type.id);
              return (
                <label
                  key={type.id}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors ${
                    isSelected ? 'bg-zinc-700' : 'hover:bg-zinc-700/50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleType(type.id)}
                    className="w-3.5 h-3.5 rounded border-zinc-600 bg-zinc-700 text-blue-500 focus:ring-blue-500 focus:ring-offset-0"
                  />
                  <Icon className={`w-3.5 h-3.5 ${type.color}`} />
                  <span className="text-xs text-zinc-200">{type.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex gap-2 px-4 py-3 border-t border-zinc-700 bg-zinc-800/50">
          <button
            onClick={onCancel}
            className="flex-1 px-3 py-1.5 text-sm text-zinc-300 bg-zinc-700 hover:bg-zinc-600 rounded transition-colors"
          >
            取消
          </button>
          <button
            onClick={() => onConfirm(Array.from(selected))}
            disabled={selected.size === 0}
            className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-sm text-white bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-600 disabled:text-zinc-400 rounded transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            获取数据
          </button>
        </div>
      </div>
    </div>
  );
}

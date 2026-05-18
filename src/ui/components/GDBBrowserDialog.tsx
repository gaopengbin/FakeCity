import React, { useState, useEffect } from 'react';
import { Folder, Database, ChevronRight, ArrowUp, X, Loader2, ChevronLeft, Layers, Check, MapPin, Minus, Square, Box, Table2 } from 'lucide-react';

interface BrowseItem {
  name: string;
  path: string;
  isGDB: boolean;
  isDir: boolean;
}

interface BrowseResult {
  path: string;
  items: BrowseItem[];
  parent: string | null;
}

interface LayerInfo {
  name: string;
  featureCount: number;
  geomType: string;
}

interface GDBBrowserDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (path: string, layers: string[]) => void;
  backendUrl: string;
}

export default function GDBBrowserDialog({ isOpen, onClose, onSelect, backendUrl }: GDBBrowserDialogProps) {
  // Browse state
  const [currentPath, setCurrentPath] = useState('');
  const [items, setItems] = useState<BrowseItem[]>([]);
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Layer selection state
  const [selectedGDB, setSelectedGDB] = useState<string | null>(null);
  const [layers, setLayers] = useState<LayerInfo[]>([]);
  const [selectedLayers, setSelectedLayers] = useState<Set<string>>(new Set());
  const [loadingLayers, setLoadingLayers] = useState(false);

  const browse = async (path: string) => {
    setLoading(true);
    setError(null);
    try {
      const url = path 
        ? `${backendUrl}/browse?path=${encodeURIComponent(path)}`
        : `${backendUrl}/browse`;
      const res = await fetch(url);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.detail || 'Failed to browse');
      }
      const data: BrowseResult = await res.json();
      setCurrentPath(data.path);
      setItems(data.items);
      setParentPath(data.parent);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchLayers = async (gdbPath: string) => {
    setLoadingLayers(true);
    setError(null);
    try {
      const res = await fetch(`${backendUrl}/convert/gdb/layers?path=${encodeURIComponent(gdbPath)}`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.detail || 'Failed to get layers');
      }
      const data = await res.json();
      setLayers(data.layers || []);
      // Default select all layers with geometry
      const withGeom = (data.layers || []).filter((l: LayerInfo) => l.geomType !== 'None');
      setSelectedLayers(new Set(withGeom.map((l: LayerInfo) => l.name)));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoadingLayers(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setSelectedGDB(null);
      setLayers([]);
      setSelectedLayers(new Set());
      browse('');
    }
  }, [isOpen]);

  const handleItemClick = (item: BrowseItem) => {
    if (item.isGDB) {
      setSelectedGDB(item.path);
      fetchLayers(item.path);
    } else {
      browse(item.path);
    }
  };

  const handleGoUp = () => {
    if (parentPath !== null) {
      browse(parentPath);
    }
  };

  const handleBack = () => {
    setSelectedGDB(null);
    setLayers([]);
    setSelectedLayers(new Set());
  };

  const toggleLayer = (name: string) => {
    setSelectedLayers(prev => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedLayers.size === layers.length) {
      setSelectedLayers(new Set());
    } else {
      setSelectedLayers(new Set(layers.map(l => l.name)));
    }
  };

  const handleConfirm = () => {
    if (selectedGDB && selectedLayers.size > 0) {
      onSelect(selectedGDB, Array.from(selectedLayers));
      onClose();
    }
  };

  if (!isOpen) return null;

  // Layer selection view
  if (selectedGDB) {
    const gdbName = selectedGDB.split(/[\\/]/).pop() || 'GDB';
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
        <div className="bg-zinc-800 rounded-lg shadow-xl w-[600px] max-h-[80vh] flex flex-col border border-zinc-600">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-700">
            <div className="flex items-center gap-2">
              <button onClick={handleBack} className="text-zinc-400 hover:text-white p-1 rounded hover:bg-zinc-700">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <Database className="w-4 h-4 text-blue-400" />
              <h2 className="text-sm font-semibold text-white">{gdbName}</h2>
            </div>
            <button onClick={onClose} className="text-zinc-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Layer list header */}
          <div className="px-4 py-2 border-b border-zinc-700 flex items-center justify-between">
            <span className="text-xs text-zinc-400">
              <Layers className="w-3.5 h-3.5 inline mr-1" />
              {layers.length} 个图层
            </span>
            <button 
              onClick={toggleAll}
              className="text-xs text-blue-400 hover:text-blue-300"
            >
              {selectedLayers.size === layers.length ? '取消全选' : '全选'}
            </button>
          </div>

          {/* Layer list */}
          <div className="flex-1 overflow-auto p-2 min-h-[300px]">
            {loadingLayers ? (
              <div className="flex items-center justify-center h-full text-zinc-400">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : error ? (
              <div className="flex items-center justify-center h-full text-red-400 text-sm">
                {error}
              </div>
            ) : layers.length === 0 ? (
              <div className="flex items-center justify-center h-full text-zinc-500 text-sm">
                没有图层
              </div>
            ) : (
            <div className="grid gap-1">
                {layers.map((layer) => {
                  const isSelected = selectedLayers.has(layer.name);
                  const hasGeom = layer.geomType !== 'None';
                  // Geometry type icon
                  const geomLower = layer.geomType.toLowerCase();
                  let GeomIcon = Table2;
                  let geomColor = 'text-zinc-500';
                  if (geomLower.includes('point')) {
                    GeomIcon = MapPin;
                    geomColor = 'text-green-400';
                  } else if (geomLower.includes('line') || geomLower.includes('curve')) {
                    GeomIcon = Minus;
                    geomColor = 'text-yellow-400';
                  } else if (geomLower.includes('polygon') || geomLower.includes('surface')) {
                    GeomIcon = Square;
                    geomColor = 'text-blue-400';
                  } else if (geomLower.includes('multi')) {
                    GeomIcon = Box;
                    geomColor = 'text-purple-400';
                  }
                  return (
                    <button
                      key={layer.name}
                      onClick={() => toggleLayer(layer.name)}
                      className={`flex items-center gap-3 px-3 py-2 rounded text-left transition-colors
                        ${isSelected ? 'bg-blue-900/40 border border-blue-600/50' : 'hover:bg-zinc-700 border border-transparent'}
                        ${!hasGeom ? 'opacity-50' : ''}`}
                    >
                      <div className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0
                        ${isSelected ? 'bg-blue-600 border-blue-600' : 'border-zinc-500'}`}
                      >
                        {isSelected && <Check className="w-3 h-3 text-white" />}
                      </div>
                      <GeomIcon className={`w-4 h-4 flex-shrink-0 ${geomColor}`} />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm text-zinc-200 truncate">{layer.name}</div>
                        <div className="text-xs text-zinc-500">
                          {layer.geomType} · {layer.featureCount.toLocaleString()} 个要素
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-3 border-t border-zinc-700 flex items-center justify-between">
            <span className="text-xs text-zinc-500">
              已选择 {selectedLayers.size} 个图层
            </span>
            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="px-4 py-1.5 text-sm text-zinc-300 hover:text-white hover:bg-zinc-700 rounded"
              >
                取消
              </button>
              <button
                onClick={handleConfirm}
                disabled={selectedLayers.size === 0}
                className="px-4 py-1.5 text-sm bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-600 disabled:text-zinc-400 text-white rounded"
              >
                导入
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Browse view
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-zinc-800 rounded-lg shadow-xl w-[600px] max-h-[80vh] flex flex-col border border-zinc-600">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-700">
          <h2 className="text-sm font-semibold text-white">选择 GDB 文件夹</h2>
          <button onClick={onClose} className="text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Path bar */}
        <div className="px-4 py-2 border-b border-zinc-700 flex items-center gap-2">
          <button 
            onClick={handleGoUp}
            disabled={parentPath === null}
            className={`p-1 rounded ${parentPath === null ? 'text-zinc-600' : 'text-zinc-400 hover:text-white hover:bg-zinc-700'}`}
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <span className="text-xs text-zinc-400 truncate flex-1">
            {currentPath || '我的电脑'}
          </span>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-2 min-h-[300px]">
          {loading ? (
            <div className="flex items-center justify-center h-full text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          ) : error ? (
            <div className="flex items-center justify-center h-full text-red-400 text-sm">
              {error}
            </div>
          ) : items.length === 0 ? (
            <div className="flex items-center justify-center h-full text-zinc-500 text-sm">
              没有文件夹
            </div>
          ) : (
            <div className="grid gap-1">
              {items.map((item) => (
                <button
                  key={item.path}
                  onClick={() => handleItemClick(item)}
                  className={`flex items-center gap-3 px-3 py-2 rounded text-left transition-colors
                    ${item.isGDB 
                      ? 'bg-blue-900/30 hover:bg-blue-900/50 border border-blue-600/50' 
                      : 'hover:bg-zinc-700'}`}
                >
                  {item.isGDB ? (
                    <Database className="w-5 h-5 text-blue-400 flex-shrink-0" />
                  ) : (
                    <Folder className="w-5 h-5 text-yellow-500 flex-shrink-0" />
                  )}
                  <span className={`text-sm truncate flex-1 ${item.isGDB ? 'text-blue-300 font-medium' : 'text-zinc-300'}`}>
                    {item.name}
                  </span>
                  {!item.isGDB && (
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  )}
                </button>
              ))}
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
        </div>
      </div>
    </div>
  );
}

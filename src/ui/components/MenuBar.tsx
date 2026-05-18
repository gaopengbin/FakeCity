import React, { useState, useRef, useEffect } from 'react';
import { FakeCityEngine } from '../../core/FakeCityEngine';
import { 
  FolderOpen, Download, Trash2, RotateCcw, Map, Square, 
  HelpCircle, Info, Keyboard, ChevronDown, Settings, Code, Database
} from 'lucide-react';
import DevToolsDialog from './DevToolsDialog';
import GDBBrowserDialog from './GDBBrowserDialog';
import { useToast } from './Toast';

interface MenuBarProps {
  engine: FakeCityEngine | null;
  onBoxSelect: () => void;
  onUpdate: () => void;
  onOpenSettings: () => void;
}

interface MenuItem {
  label?: string;
  icon?: React.ReactNode;
  shortcut?: string;
  action?: () => void;
  disabled?: boolean;
  divider?: boolean;
}

interface Menu {
  label: string;
  items: MenuItem[];
}

function DropdownMenu({ menu, isOpen, onClose }: { menu: Menu; isOpen: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div 
      ref={ref}
      className="absolute top-full left-0 mt-0.5 bg-zinc-800 border border-zinc-600 rounded shadow-xl min-w-48 py-1 z-50"
    >
      {menu.items.map((item, i) => (
        item.divider ? (
          <div key={i} className="h-px bg-zinc-600 my-1" />
        ) : (
          <button
            key={i}
            className={`w-full px-3 py-1.5 text-left flex items-center gap-3 text-xs
              ${item.disabled 
                ? 'text-zinc-500 cursor-not-allowed' 
                : 'text-zinc-200 hover:bg-zinc-700'}`}
            onClick={() => {
              if (!item.disabled && item.action) {
                item.action();
                onClose();
              }
            }}
            disabled={item.disabled}
          >
            <span className="w-4 h-4 flex items-center justify-center text-zinc-400">
              {item.icon}
            </span>
            <span className="flex-1">{item.label}</span>
            {item.shortcut && (
              <span className="text-zinc-500 text-[10px]">{item.shortcut}</span>
            )}
          </button>
        )
      ))}
    </div>
  );
}

export default function MenuBar({ engine, onBoxSelect, onUpdate, onOpenSettings }: MenuBarProps) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [devToolsOpen, setDevToolsOpen] = useState(false);
  const [gdbBrowserOpen, setGdbBrowserOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const shpInputRef = useRef<HTMLInputElement>(null);
  const { alert: showAlert } = useToast();

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0] && engine) {
      await engine.loadGeoJSON(e.target.files[0]);
      onUpdate();
    }
    e.target.value = '';
  };

  const handleImportShapefile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0 && engine) {
      await engine.loadShapefileFiles(e.target.files);
      onUpdate();
    }
    e.target.value = '';
  };

  const handleGDBSelect = async (path: string, layers: string[]) => {
    if (path && engine && layers.length > 0) {
      // Load each selected layer
      for (const layerName of layers) {
        await engine.loadGDBFromPath(path, layerName);
      }
      onUpdate();
    }
  };

  const menus: Menu[] = [
    {
      label: '文件',
      items: [
        { 
          label: '导入 GeoJSON...', 
          icon: <FolderOpen className="w-3.5 h-3.5" />,
          shortcut: 'Ctrl+O',
          action: () => fileInputRef.current?.click()
        },
        { 
          label: '导入 Shapefile...', 
          icon: <FolderOpen className="w-3.5 h-3.5" />,
          action: () => shpInputRef.current?.click()
        },
        { 
          label: '导入 GDB...', 
          icon: <Database className="w-3.5 h-3.5" />,
          action: () => setGdbBrowserOpen(true)
        },
        { divider: true },
        { 
          label: '导出 GLB...', 
          icon: <Download className="w-3.5 h-3.5" />,
          shortcut: 'Ctrl+E',
          action: async () => {
            if (engine) {
              try {
                await engine.exportGLB();
              } catch (e: any) {
                showAlert(e.message || '导出失败', 'error');
              }
            }
          }
        },
        { divider: true },
        { 
          label: '清除所有数据', 
          icon: <Trash2 className="w-3.5 h-3.5" />,
          action: () => { engine?.resetAll(); onUpdate(); }
        },
      ]
    },
    {
      label: '视图',
      items: [
        { 
          label: '重置视角', 
          icon: <RotateCcw className="w-3.5 h-3.5" />,
          shortcut: 'Home',
          action: () => {
            if (engine?.viewer) {
              const Cesium = (window as any).Cesium;
              engine.viewer.camera.setView({
                destination: Cesium.Cartesian3.fromDegrees(116.391, 39.907, 1500),
              });
            }
          }
        },
        { divider: true },
        { 
          label: '切换底图', 
          icon: <Map className="w-3.5 h-3.5" />,
          disabled: true
        },
      ]
    },
    {
      label: '工具',
      items: [
        { 
          label: '框选 OSM 数据', 
          icon: <Square className="w-3.5 h-3.5" />,
          shortcut: 'B',
          action: onBoxSelect
        },
      ]
    },
    {
      label: '设置',
      items: [
        {
          label: '打开设置...',
          icon: <Settings className="w-3.5 h-3.5" />,
          shortcut: 'Ctrl+,',
          action: onOpenSettings,
        },
      ]
    },
    {
      label: '帮助',
      items: [
        { 
          label: '快捷键', 
          icon: <Keyboard className="w-3.5 h-3.5" />,
          disabled: true
        },
        { divider: true },
        { 
          label: '开发者工具', 
          icon: <Code className="w-3.5 h-3.5" />,
          shortcut: 'F12',
          action: () => setDevToolsOpen(true)
        },
        { divider: true },
        { 
          label: '关于 FakeCity', 
          icon: <Info className="w-3.5 h-3.5" />,
          action: () => showAlert('FakeCity v0.1.0\n\n基于 Cesium + Three.js 的程序化城市生成工具', '关于')
        },
      ]
    },
  ];

  return (
    <div className="h-8 bg-zinc-800 border-b border-zinc-700 flex items-center px-2 gap-1">
      {/* Logo */}
      <div className="flex items-center gap-2 px-2 mr-2">
        <img src="/icon.svg" alt="Logo" className="w-5 h-5" />
        <span className="font-semibold text-xs text-zinc-300">FakeCity</span>
      </div>
      
      {/* 菜单项 */}
      {menus.map(menu => (
        <div key={menu.label} className="relative">
          <button
            className={`px-3 py-1 text-xs rounded transition-colors
              ${openMenu === menu.label 
                ? 'bg-zinc-700 text-white' 
                : 'text-zinc-300 hover:bg-zinc-700 hover:text-white'}`}
            onClick={() => setOpenMenu(openMenu === menu.label ? null : menu.label)}
            onMouseEnter={() => openMenu && setOpenMenu(menu.label)}
          >
            {menu.label}
          </button>
          <DropdownMenu 
            menu={menu} 
            isOpen={openMenu === menu.label}
            onClose={() => setOpenMenu(null)}
          />
        </div>
      ))}
      
      {/* 隐藏的文件输入 */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.geojson"
        onChange={handleImportFile}
        className="hidden"
      />
      <input
        ref={shpInputRef}
        type="file"
        accept=".shp,.dbf,.prj,.shx"
        multiple
        onChange={handleImportShapefile}
        className="hidden"
      />
      {/* 开发者工具弹框 */}
      <DevToolsDialog
        isOpen={devToolsOpen}
        onClose={() => setDevToolsOpen(false)}
        backendUrl={engine?.backendUrl || 'http://localhost:8000'}
      />

      {/* GDB 文件夹浏览器 */}
      <GDBBrowserDialog
        isOpen={gdbBrowserOpen}
        onClose={() => setGdbBrowserOpen(false)}
        onSelect={handleGDBSelect}
        backendUrl={engine?.backendUrl || 'http://localhost:8000'}
      />
    </div>
  );
}

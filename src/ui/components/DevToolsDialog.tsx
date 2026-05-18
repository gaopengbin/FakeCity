import React, { useState, useEffect, useRef } from 'react';
import { X, Package, RefreshCw, ChevronDown, ChevronRight, Copy, Check, Table, Code, Image, Box, FileText, File, Eye, Settings2 } from 'lucide-react';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

interface RpkAttribute {
  type: string;
  annotations?: any[][];
}

interface RpkAssetEntry {
  path: string;
  size: number;
}

interface RpkAssets {
  textures: RpkAssetEntry[];
  models: RpkAssetEntry[];
  rules: RpkAssetEntry[];
  other: RpkAssetEntry[];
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

interface RpkInfo {
  id: string;
  name: string;
  attributes?: Record<string, RpkAttribute>;
  assets?: RpkAssets;
  cgaParams?: Record<string, CgaParam[]>;
  error?: string;
  loading?: boolean;
}

// 解析注解信息
function parseAnnotations(annotations: any[][] | undefined): {
  description?: string;
  group?: string;
  order?: number;
  range?: string[];
  file?: boolean;
} {
  if (!annotations) return {};
  const result: any = {};
  
  for (const ann of annotations) {
    if (!ann || ann.length < 1) continue;
    const annType = ann[0];
    
    if (annType === '@Description' || annType === '@Decription') {
      // 描述通常在第二个元素
      result.description = ann.find((v, i) => i > 0 && typeof v === 'string' && v !== '#NULL#');
    } else if (annType === '@Group') {
      result.group = ann.find((v, i) => i > 0 && typeof v === 'string' && v !== '#NULL#');
    } else if (annType === '@Order') {
      const orderVal = ann.find((v, i) => i > 0 && typeof v === 'number');
      if (orderVal !== undefined) result.order = orderVal;
    } else if (annType === '@Range') {
      // Range 可以是数字范围或枚举值
      const rangeVals = ann.filter((v, i) => i > 0 && v !== '#NULL#');
      if (rangeVals.length > 0) {
        result.range = rangeVals;
      }
    } else if (annType === '@File') {
      result.file = true;
    }
  }
  return result;
}

// 格式化文件大小
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// OBJ 模型预览组件
function ObjModelPreview({ url, onClose }: { url: string; onClose: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  useEffect(() => {
    if (!containerRef.current) return;
    
    const container = containerRef.current;
    const width = 500;
    const height = 400;
    
    // Setup scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1a1a);
    
    // Setup camera
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(5, 5, 5);
    camera.lookAt(0, 0, 0);
    
    // Setup renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);
    
    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);
    const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
    directionalLight.position.set(5, 10, 7);
    scene.add(directionalLight);
    
    // Grid helper
    const gridHelper = new THREE.GridHelper(10, 10, 0x444444, 0x222222);
    scene.add(gridHelper);
    
    // Load OBJ
    const loader = new OBJLoader();
    loader.load(
      url,
      (obj) => {
        // Center and scale the model
        const box = new THREE.Box3().setFromObject(obj);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z);
        const scale = 3 / maxDim;
        
        obj.position.sub(center);
        obj.scale.setScalar(scale);
        
        // Apply default material
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.material = new THREE.MeshStandardMaterial({
              color: 0x888888,
              roughness: 0.7,
              metalness: 0.1,
            });
          }
        });
        
        scene.add(obj);
        setLoading(false);
      },
      undefined,
      (err) => {
        setError('加载失败');
        setLoading(false);
      }
    );
    
    // Animation and mouse rotation
    let isDragging = false;
    let previousMousePosition = { x: 0, y: 0 };
    let rotationY = 0;
    let rotationX = 0;
    
    const onMouseDown = (e: MouseEvent) => {
      isDragging = true;
      previousMousePosition = { x: e.clientX, y: e.clientY };
    };
    const onMouseUp = () => { isDragging = false; };
    const onMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const deltaX = e.clientX - previousMousePosition.x;
      const deltaY = e.clientY - previousMousePosition.y;
      rotationY += deltaX * 0.01;
      rotationX += deltaY * 0.01;
      rotationX = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, rotationX));
      previousMousePosition = { x: e.clientX, y: e.clientY };
    };
    
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    
    // Render loop
    let animationId: number;
    const animate = () => {
      animationId = requestAnimationFrame(animate);
      
      const radius = 7;
      camera.position.x = radius * Math.sin(rotationY) * Math.cos(rotationX);
      camera.position.y = radius * Math.sin(rotationX) + 2;
      camera.position.z = radius * Math.cos(rotationY) * Math.cos(rotationX);
      camera.lookAt(0, 0, 0);
      
      renderer.render(scene, camera);
    };
    animate();
    
    return () => {
      cancelAnimationFrame(animationId);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      renderer.dispose();
      container.removeChild(renderer.domElement);
    };
  }, [url]);
  
  return (
    <div 
      className="fixed inset-0 bg-black/80 flex items-center justify-center z-[60]"
      onClick={onClose}
    >
      <div 
        className="bg-zinc-900 rounded-lg overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3 py-2 bg-zinc-800 flex items-center justify-between">
          <span className="text-xs text-zinc-400">拖拽旋转模型</span>
          <button onClick={onClose} className="text-zinc-500 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div ref={containerRef} style={{ width: 500, height: 400 }} className="relative">
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-zinc-900">
              <RefreshCw className="w-6 h-6 text-zinc-500 animate-spin" />
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center bg-zinc-900 text-red-400 text-sm">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// 纹理缩略图组件
function TextureThumbnail({ rpkId, assetPath, backendUrl }: { rpkId: string; assetPath: string; backendUrl: string }) {
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  
  const ext = assetPath.split('.').pop()?.toLowerCase();
  const isPreviewable = ['png', 'jpg', 'jpeg', 'gif', 'bmp'].includes(ext || '');
  
  if (!isPreviewable) {
    return <div className="w-8 h-8 bg-zinc-800 rounded flex items-center justify-center text-zinc-600 text-[9px]">{ext}</div>;
  }
  
  const url = `${backendUrl}/rpk/${encodeURIComponent(rpkId)}/asset/${encodeURIComponent(assetPath)}`;
  
  if (error) {
    return <div className="w-8 h-8 bg-zinc-800 rounded flex items-center justify-center text-red-500 text-[9px]">ERR</div>;
  }
  
  return (
    <div className="w-8 h-8 bg-zinc-800 rounded overflow-hidden flex-shrink-0 relative">
      {loading && <div className="absolute inset-0 bg-zinc-700 animate-pulse" />}
      <img
        src={url}
        alt={assetPath}
        className="w-full h-full object-cover"
        onLoad={() => setLoading(false)}
        onError={() => { setError(true); setLoading(false); }}
      />
    </div>
  );
}

// CGA 源码查看组件
function CgaSourceViewer({ url, filename, onClose }: { url: string; filename: string; onClose: () => void }) {
  const [source, setSource] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  
  useEffect(() => {
    fetch(url)
      .then(res => {
        if (!res.ok) throw new Error('Failed to load');
        return res.text();
      })
      .then(text => {
        setSource(text);
        setLoading(false);
      })
      .catch(err => {
        setError(err.message);
        setLoading(false);
      });
  }, [url]);
  
  // 简单的语法高亮
  const highlightSyntax = (code: string) => {
    // CGA 关键字
    const keywords = ['attr', 'const', 'func', 'rule', 'case', 'else', 'if', 'NIL', 'true', 'false', 'import', 'version'];
    const builtins = ['extrude', 'split', 'comp', 'texture', 'setupProjection', 'projectUV', 'color', 'set', 'print', 'report', 'scatter', 'roofGable', 'roofHip', 'roofShed', 'envelope', 'alignScopeToAxes', 'alignScopeToGeometry', 's', 't', 'r', 'center', 'primitiveCube', 'primitiveSphere', 'i', 'offset'];
    
    return code.split('\n').map((line, lineIdx) => {
      // 处理注释
      const commentIdx = line.indexOf('//');
      let codePart = commentIdx >= 0 ? line.slice(0, commentIdx) : line;
      let commentPart = commentIdx >= 0 ? line.slice(commentIdx) : '';
      
      // 高亮关键字
      let highlighted = codePart;
      keywords.forEach(kw => {
        const regex = new RegExp(`\\b(${kw})\\b`, 'g');
        highlighted = highlighted.replace(regex, `<span class="text-purple-400">$1</span>`);
      });
      builtins.forEach(fn => {
        const regex = new RegExp(`\\b(${fn})\\b`, 'g');
        highlighted = highlighted.replace(regex, `<span class="text-cyan-400">$1</span>`);
      });
      // 字符串
      highlighted = highlighted.replace(/("[^"]*")/g, '<span class="text-green-400">$1</span>');
      // 数字
      highlighted = highlighted.replace(/\b(\d+\.?\d*)\b/g, '<span class="text-orange-300">$1</span>');
      // 注解 @xxx
      highlighted = highlighted.replace(/(@\w+)/g, '<span class="text-yellow-400">$1</span>');
      
      // 注释部分
      if (commentPart) {
        commentPart = `<span class="text-zinc-500">${commentPart}</span>`;
      }
      
      // 搜索高亮
      let finalLine = highlighted + commentPart;
      if (searchTerm && line.toLowerCase().includes(searchTerm.toLowerCase())) {
        return `<span class="bg-yellow-900/50">${finalLine}</span>`;
      }
      
      return finalLine;
    }).join('\n');
  };
  
  return (
    <div 
      className="fixed inset-0 bg-black/80 flex items-center justify-center z-[60]"
      onClick={onClose}
    >
      <div 
        className="bg-zinc-900 rounded-lg overflow-hidden shadow-2xl w-[800px] max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3 py-2 bg-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-orange-400" />
            <span className="text-xs text-zinc-300 font-mono">{filename}</span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="搜索属性名..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="px-2 py-1 text-xs bg-zinc-700 border border-zinc-600 rounded text-zinc-200 w-40"
              onClick={(e) => e.stopPropagation()}
            />
            <button onClick={onClose} className="text-zinc-500 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-3 bg-zinc-950">
          {loading && (
            <div className="flex items-center justify-center py-8">
              <RefreshCw className="w-5 h-5 text-zinc-500 animate-spin" />
            </div>
          )}
          {error && (
            <div className="text-red-400 text-sm text-center py-8">{error}</div>
          )}
          {source && (
            <pre 
              className="text-[11px] font-mono text-zinc-300 leading-relaxed"
              dangerouslySetInnerHTML={{ __html: highlightSyntax(source) }}
            />
          )}
        </div>
        <div className="px-3 py-2 bg-zinc-800 text-[10px] text-zinc-500">
          提示: attr 定义的是可调整的属性参数，@Group 指定分组，@Range 指定取值范围
        </div>
      </div>
    </div>
  );
}

// 资源列表组件
function AssetList({ assets, rpkId, backendUrl }: { assets: RpkAssets; rpkId: string; backendUrl: string }) {
  const [expandedCategory, setExpandedCategory] = useState<string | null>('textures');
  const [previewAsset, setPreviewAsset] = useState<{ path: string; type: 'image' | 'model' | 'cga' } | null>(null);
  
  const categories = [
    { key: 'textures', label: '纹理', icon: Image, color: 'text-green-400', bg: 'bg-green-900/30' },
    { key: 'models', label: '模型', icon: Box, color: 'text-blue-400', bg: 'bg-blue-900/30' },
    { key: 'rules', label: '规则', icon: FileText, color: 'text-orange-400', bg: 'bg-orange-900/30' },
    { key: 'other', label: '其他', icon: File, color: 'text-zinc-400', bg: 'bg-zinc-700/30' },
  ] as const;
  
  const previewableImageExts = ['png', 'jpg', 'jpeg', 'gif', 'bmp'];
  const previewableModelExts = ['obj'];
  
  return (
    <div className="space-y-2">
      {/* 图片预览模态框 */}
      {previewAsset?.type === 'image' && (
        <div 
          className="fixed inset-0 bg-black/80 flex items-center justify-center z-[60]"
          onClick={() => setPreviewAsset(null)}
        >
          <div className="max-w-[80vw] max-h-[80vh] relative">
            <img
              src={`${backendUrl}/rpk/${encodeURIComponent(rpkId)}/asset/${encodeURIComponent(previewAsset.path)}`}
              alt={previewAsset.path}
              className="max-w-full max-h-[80vh] object-contain rounded shadow-2xl"
            />
            <div className="absolute bottom-0 left-0 right-0 bg-black/70 text-zinc-300 text-xs p-2 rounded-b">
              {previewAsset.path}
            </div>
          </div>
        </div>
      )}
      
      {/* OBJ 模型预览 */}
      {previewAsset?.type === 'model' && (
        <ObjModelPreview
          url={`${backendUrl}/rpk/${encodeURIComponent(rpkId)}/asset/${encodeURIComponent(previewAsset.path)}`}
          onClose={() => setPreviewAsset(null)}
        />
      )}
      
      {/* CGA 源码查看 */}
      {previewAsset?.type === 'cga' && (
        <CgaSourceViewer
          url={`${backendUrl}/rpk/${encodeURIComponent(rpkId)}/asset/${encodeURIComponent(previewAsset.path)}`}
          filename={previewAsset.path.split('/').pop() || ''}
          onClose={() => setPreviewAsset(null)}
        />
      )}
      
      {categories.map(({ key, label, icon: Icon, color, bg }) => {
        const items = assets[key as keyof RpkAssets];
        if (items.length === 0) return null;
        
        const isExpanded = expandedCategory === key;
        const totalSize = items.reduce((sum, item) => sum + item.size, 0);
        const isTextures = key === 'textures';
        
        return (
          <div key={key} className="border border-zinc-700 rounded overflow-hidden">
            <button
              onClick={() => setExpandedCategory(isExpanded ? null : key)}
              className={`w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-zinc-800 transition-colors ${bg}`}
            >
              {isExpanded ? (
                <ChevronDown className="w-3 h-3 text-zinc-500" />
              ) : (
                <ChevronRight className="w-3 h-3 text-zinc-500" />
              )}
              <Icon className={`w-4 h-4 ${color}`} />
              <span className={`text-xs font-medium ${color}`}>{label}</span>
              <span className="text-[10px] text-zinc-500 ml-1">({items.length})</span>
              <span className="text-[10px] text-zinc-600 ml-auto">{formatSize(totalSize)}</span>
            </button>
            
            {isExpanded && (
              <div className={`max-h-64 overflow-y-auto bg-zinc-950 ${isTextures ? 'p-2' : ''}`}>
                {isTextures ? (
                  // 纹理网格视图
                  <div className="grid grid-cols-6 gap-2">
                    {items.map((item, idx) => {
                      const ext = item.path.split('.').pop()?.toLowerCase();
                      const canPreview = previewableImageExts.includes(ext || '');
                      return (
                        <div
                          key={idx}
                          className={`relative group ${canPreview ? 'cursor-pointer' : ''}`}
                          onClick={() => canPreview && setPreviewAsset({ path: item.path, type: 'image' })}
                          title={`${item.path}\n${formatSize(item.size)}`}
                        >
                          <TextureThumbnail rpkId={rpkId} assetPath={item.path} backendUrl={backendUrl} />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/50 transition-colors rounded flex items-center justify-center">
                            <span className="text-white text-[8px] opacity-0 group-hover:opacity-100 truncate px-0.5">
                              {item.path.split('/').pop()}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  // 列表视图
                  items.map((item, idx) => {
                    const ext = item.path.split('.').pop()?.toLowerCase();
                    const canPreviewModel = key === 'models' && previewableModelExts.includes(ext || '');
                    const canPreviewCga = key === 'rules' && ext === 'cga';
                    return (
                      <div
                        key={idx}
                        className="flex items-center gap-2 px-3 py-1.5 text-[11px] border-t border-zinc-800 hover:bg-zinc-900 first:border-t-0"
                      >
                        <span className="text-zinc-300 font-mono flex-1 truncate" title={item.path}>
                          {item.path}
                        </span>
                        <span className="text-zinc-600 text-[10px] whitespace-nowrap">
                          {formatSize(item.size)}
                        </span>
                        {canPreviewModel && (
                          <button
                            onClick={() => setPreviewAsset({ path: item.path, type: 'model' })}
                            className="p-1 hover:bg-zinc-700 rounded text-blue-400 hover:text-blue-300"
                            title="预览模型"
                          >
                            <Eye className="w-3 h-3" />
                          </button>
                        )}
                        {canPreviewCga && (
                          <button
                            onClick={() => setPreviewAsset({ path: item.path, type: 'cga' })}
                            className="p-1 hover:bg-zinc-700 rounded text-orange-400 hover:text-orange-300"
                            title="查看源码"
                          >
                            <Code className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// 属性表格组件
function AttributeTable({ attributes }: { attributes: Record<string, RpkAttribute> }) {
  // 按组分类
  const grouped: Record<string, Array<{ name: string; attr: RpkAttribute; parsed: ReturnType<typeof parseAnnotations> }>> = {};
  
  for (const [name, attr] of Object.entries(attributes)) {
    const parsed = parseAnnotations(attr.annotations);
    const group = parsed.group || '未分组';
    if (!grouped[group]) grouped[group] = [];
    grouped[group].push({ name, attr, parsed });
  }
  
  // 每组按 order 排序
  for (const group of Object.values(grouped)) {
    group.sort((a, b) => (a.parsed.order || 999) - (b.parsed.order || 999));
  }
  
  // 组名排序
  const sortedGroups = Object.entries(grouped).sort((a, b) => {
    const orderA = Math.min(...a[1].map(x => x.parsed.order || 999));
    const orderB = Math.min(...b[1].map(x => x.parsed.order || 999));
    return orderA - orderB;
  });
  
  return (
    <div className="space-y-4">
      {sortedGroups.map(([groupName, items]) => (
        <div key={groupName}>
          <h4 className="text-xs font-medium text-blue-400 mb-2 flex items-center gap-1">
            <span className="w-2 h-2 bg-blue-400 rounded-full"></span>
            {groupName}
          </h4>
          <table className="w-full text-[11px]">
            <thead>
              <tr className="text-zinc-500 border-b border-zinc-700">
                <th className="text-left py-1 px-2 w-1/4">属性名</th>
                <th className="text-left py-1 px-2 w-16">类型</th>
                <th className="text-left py-1 px-2">描述 / 取值范围</th>
              </tr>
            </thead>
            <tbody>
              {items.map(({ name, attr, parsed }) => (
                <tr key={name} className="border-b border-zinc-800 hover:bg-zinc-800/50">
                  <td className="py-1.5 px-2 text-orange-300 font-mono">{name}</td>
                  <td className="py-1.5 px-2">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] ${
                      attr.type === 'string' ? 'bg-green-900/50 text-green-400' :
                      attr.type === 'float' ? 'bg-blue-900/50 text-blue-400' :
                      attr.type === 'bool' ? 'bg-purple-900/50 text-purple-400' :
                      'bg-zinc-700 text-zinc-400'
                    }`}>
                      {attr.type}
                    </span>
                    {parsed.file && (
                      <span className="ml-1 px-1 py-0.5 rounded text-[10px] bg-yellow-900/50 text-yellow-400">
                        文件
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 px-2 text-zinc-400">
                    {parsed.description && (
                      <div className="text-zinc-300 mb-1">{parsed.description}</div>
                    )}
                    {parsed.range && parsed.range.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {typeof parsed.range[0] === 'number' && parsed.range.length === 2 ? (
                          <span className="text-[10px] text-cyan-400">
                            [{parsed.range[0]} ~ {parsed.range[1]}]
                          </span>
                        ) : (
                          parsed.range.map((v, i) => (
                            <span key={i} className="px-1.5 py-0.5 bg-zinc-700 rounded text-[10px] text-zinc-300">
                              {String(v)}
                            </span>
                          ))
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

interface DevToolsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  backendUrl: string;
}

export default function DevToolsDialog({ isOpen, onClose, backendUrl }: DevToolsDialogProps) {
  const [rpkList, setRpkList] = useState<RpkInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedRpk, setExpandedRpk] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'json'>('table');
  const [activeTab, setActiveTab] = useState<'attrs' | 'assets' | 'params'>('attrs');

  // 加载 RPK 列表
  const loadRpkList = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${backendUrl}/rpk`);
      if (res.ok) {
        const list = await res.json();
        setRpkList(list.map((r: any) => ({ ...r, loading: false })));
      } else {
        setRpkList([]);
      }
    } catch (e) {
      setRpkList([]);
    }
    setLoading(false);
  };

  // 加载单个 RPK 的详细信息（属性、资源和 CGA 参数）
  const loadRpkInfo = async (rpkId: string) => {
    setRpkList(prev => prev.map(r => 
      r.id === rpkId ? { ...r, loading: true } : r
    ));
    
    try {
      // 并行加载属性、资源和 CGA 参数信息
      const [infoRes, assetsRes, paramsRes] = await Promise.all([
        fetch(`${backendUrl}/rpk/${encodeURIComponent(rpkId)}/info`),
        fetch(`${backendUrl}/rpk/${encodeURIComponent(rpkId)}/assets`),
        fetch(`${backendUrl}/rpk/${encodeURIComponent(rpkId)}/params`),
      ]);
      
      let attributes: Record<string, RpkAttribute> | undefined;
      let assets: RpkAssets | undefined;
      let cgaParams: Record<string, CgaParam[]> | undefined;
      let error: string | undefined;
      
      if (infoRes.ok) {
        const info = await infoRes.json();
        attributes = info.attributes;
        error = info.error;
      }
      
      if (assetsRes.ok) {
        const assetsData = await assetsRes.json();
        assets = assetsData.assets;
      }
      
      if (paramsRes.ok) {
        const paramsData = await paramsRes.json();
        cgaParams = paramsData.groups;
      }
      
      setRpkList(prev => prev.map(r => 
        r.id === rpkId ? { ...r, attributes, assets, cgaParams, error, loading: false } : r
      ));
    } catch (e: any) {
      setRpkList(prev => prev.map(r => 
        r.id === rpkId ? { ...r, error: e.message, loading: false } : r
      ));
    }
  };

  // 切换展开/折叠
  const toggleExpand = (rpkId: string) => {
    if (expandedRpk === rpkId) {
      setExpandedRpk(null);
    } else {
      setExpandedRpk(rpkId);
      // 如果还没有加载信息，就加载
      const rpk = rpkList.find(r => r.id === rpkId);
      if (rpk && !rpk.attributes && !rpk.error) {
        loadRpkInfo(rpkId);
      }
    }
  };

  // 复制 JSON
  const copyJson = (rpkId: string, data: any) => {
    navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    setCopiedId(rpkId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  useEffect(() => {
    if (isOpen) {
      loadRpkList();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-zinc-800 rounded-lg shadow-2xl w-[700px] max-h-[80vh] flex flex-col border border-zinc-600">
        {/* 标题栏 */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-700">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-blue-400" />
            <span className="text-sm font-medium text-zinc-200">开发者工具</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-zinc-700 rounded transition-colors"
          >
            <X className="w-4 h-4 text-zinc-400" />
          </button>
        </div>

        {/* 工具栏 */}
        <div className="px-4 py-2 border-b border-zinc-700 flex items-center gap-2">
          <span className="text-xs text-zinc-400">后端地址:</span>
          <code className="text-xs text-blue-400 bg-zinc-900 px-2 py-0.5 rounded">{backendUrl}</code>
          <button
            onClick={loadRpkList}
            disabled={loading}
            className="ml-auto flex items-center gap-1 px-2 py-1 text-xs bg-zinc-700 hover:bg-zinc-600 rounded transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>

        {/* RPK 列表 */}
        <div className="flex-1 overflow-y-auto p-4">
          <h3 className="text-xs font-medium text-zinc-400 mb-2">
            RPK 规则包 ({rpkList.length})
          </h3>
          
          {rpkList.length === 0 ? (
            <div className="text-center py-8 text-zinc-500 text-sm">
              {loading ? '加载中...' : '没有找到 RPK 文件，请将 .rpk 文件放到 server/assets/rpk/ 目录'}
            </div>
          ) : (
            <div className="space-y-2">
              {rpkList.map(rpk => (
                <div key={rpk.id} className="bg-zinc-900 rounded border border-zinc-700">
                  {/* RPK 头部 */}
                  <button
                    onClick={() => toggleExpand(rpk.id)}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-zinc-800 transition-colors rounded-t"
                  >
                    {expandedRpk === rpk.id ? (
                      <ChevronDown className="w-4 h-4 text-zinc-500" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-zinc-500" />
                    )}
                    <Package className="w-4 h-4 text-orange-400" />
                    <span className="text-sm text-zinc-200 flex-1">{rpk.name}</span>
                    {rpk.loading && (
                      <RefreshCw className="w-3 h-3 text-zinc-500 animate-spin" />
                    )}
                  </button>

                  {/* RPK 详情 */}
                  {expandedRpk === rpk.id && (
                    <div className="px-3 pb-3 border-t border-zinc-700">
                      {rpk.error ? (
                        <div className="mt-2 text-xs text-red-400 bg-red-900/20 p-2 rounded">
                          错误: {rpk.error}
                        </div>
                      ) : (rpk.attributes || rpk.assets || rpk.cgaParams) ? (
                        <div className="mt-2">
                          {/* Tab 切换 */}
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex bg-zinc-800 rounded overflow-hidden">
                              <button
                                onClick={() => setActiveTab('params')}
                                className={`px-3 py-1 text-[11px] flex items-center gap-1.5 ${
                                  activeTab === 'params' ? 'bg-blue-600 text-white' : 'text-zinc-400 hover:text-white'
                                }`}
                              >
                                <Settings2 className="w-3 h-3" />
                                参数 {rpk.cgaParams && `(${Object.values(rpk.cgaParams).flat().length})`}
                              </button>
                              <button
                                onClick={() => setActiveTab('attrs')}
                                className={`px-3 py-1 text-[11px] flex items-center gap-1.5 ${
                                  activeTab === 'attrs' ? 'bg-blue-600 text-white' : 'text-zinc-400 hover:text-white'
                                }`}
                              >
                                <Table className="w-3 h-3" />
                                属性
                              </button>
                              <button
                                onClick={() => setActiveTab('assets')}
                                className={`px-3 py-1 text-[11px] flex items-center gap-1.5 ${
                                  activeTab === 'assets' ? 'bg-blue-600 text-white' : 'text-zinc-400 hover:text-white'
                                }`}
                              >
                                <Image className="w-3 h-3" />
                                资源
                              </button>
                            </div>
                            
                            {activeTab === 'attrs' && rpk.attributes && (
                              <div className="flex items-center gap-2">
                                {/* 视图切换 */}
                                <div className="flex bg-zinc-800 rounded overflow-hidden">
                                  <button
                                    onClick={() => setViewMode('table')}
                                    className={`px-2 py-0.5 text-[10px] flex items-center gap-1 ${
                                      viewMode === 'table' ? 'bg-zinc-600 text-white' : 'text-zinc-400 hover:text-white'
                                    }`}
                                  >
                                    <Table className="w-3 h-3" />
                                  </button>
                                  <button
                                    onClick={() => setViewMode('json')}
                                    className={`px-2 py-0.5 text-[10px] flex items-center gap-1 ${
                                      viewMode === 'json' ? 'bg-zinc-600 text-white' : 'text-zinc-400 hover:text-white'
                                    }`}
                                  >
                                    <Code className="w-3 h-3" />
                                  </button>
                                </div>
                                <button
                                  onClick={() => copyJson(rpk.id, rpk.attributes)}
                                  className="flex items-center gap-1 px-2 py-0.5 text-[10px] bg-zinc-700 hover:bg-zinc-600 rounded transition-colors"
                                >
                                  {copiedId === rpk.id ? (
                                    <Check className="w-3 h-3 text-green-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                          
                          {/* 属性标签页 */}
                          {activeTab === 'attrs' && rpk.attributes && (
                            viewMode === 'table' ? (
                              <div className="max-h-80 overflow-y-auto bg-zinc-950 rounded p-2">
                                <AttributeTable attributes={rpk.attributes} />
                              </div>
                            ) : (
                              <pre className="text-[11px] text-zinc-300 bg-zinc-950 p-3 rounded overflow-x-auto max-h-80 overflow-y-auto font-mono">
                                {JSON.stringify(rpk.attributes, null, 2)}
                              </pre>
                            )
                          )}
                          
                          {/* 资源标签页 */}
                          {activeTab === 'assets' && rpk.assets && (
                            <div className="bg-zinc-950 rounded p-2">
                              <AssetList assets={rpk.assets} rpkId={rpk.id} backendUrl={backendUrl} />
                            </div>
                          )}
                          
                          {/* CGA 参数标签页 */}
                          {activeTab === 'params' && rpk.cgaParams && (
                            <div className="bg-zinc-950 rounded p-2 max-h-96 overflow-y-auto">
                              {Object.entries(rpk.cgaParams).map(([groupName, params]) => (
                                <div key={groupName} className="mb-4 last:mb-0">
                                  <h4 className="text-xs font-medium text-blue-400 mb-2 flex items-center gap-1 sticky top-0 bg-zinc-950 py-1">
                                    <span className="w-2 h-2 bg-blue-400 rounded-full"></span>
                                    {groupName}
                                    <span className="text-zinc-600 font-normal">({params.length})</span>
                                  </h4>
                                  <div className="space-y-2">
                                    {params.map((p: CgaParam) => (
                                      <div key={p.name} className="bg-zinc-900 rounded p-2 text-[11px]">
                                        <div className="flex items-start gap-2">
                                          <span className="text-orange-300 font-mono font-medium">{p.name}</span>
                                          {p.color && <span className="px-1 py-0.5 bg-pink-900/50 text-pink-400 rounded text-[9px]">颜色</span>}
                                          {p.file && <span className="px-1 py-0.5 bg-yellow-900/50 text-yellow-400 rounded text-[9px]">文件</span>}
                                        </div>
                                        {p.description && (
                                          <div className="text-zinc-400 mt-1">{p.description}</div>
                                        )}
                                        <div className="flex items-center gap-2 mt-1.5">
                                          <span className="text-zinc-500">默认:</span>
                                          <code className="text-cyan-400 bg-zinc-800 px-1.5 py-0.5 rounded text-[10px]">
                                            {p.default.length > 50 ? p.default.slice(0, 50) + '...' : p.default}
                                          </code>
                                        </div>
                                        {p.range && (
                                          <div className="mt-1.5">
                                            {p.range.type === 'enum' ? (
                                              <div className="flex flex-wrap gap-1">
                                                <span className="text-zinc-500 mr-1">可选:</span>
                                                {p.range.options.map((opt, i) => (
                                                  <span key={i} className="px-1.5 py-0.5 bg-zinc-700 text-zinc-300 rounded text-[10px]">
                                                    {opt}
                                                  </span>
                                                ))}
                                              </div>
                                            ) : (
                                              <div className="text-zinc-400">
                                                <span className="text-zinc-500">范围:</span>
                                                <span className="text-cyan-400 ml-1">{p.range.min} ~ {p.range.max}</span>
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          
                          {activeTab === 'attrs' && !rpk.attributes && (
                            <div className="text-xs text-zinc-500 py-4 text-center">无属性信息</div>
                          )}
                          {activeTab === 'assets' && !rpk.assets && (
                            <div className="text-xs text-zinc-500 py-4 text-center">无资源信息</div>
                          )}
                          {activeTab === 'params' && !rpk.cgaParams && (
                            <div className="text-xs text-zinc-500 py-4 text-center">无 CGA 参数信息</div>
                          )}
                        </div>
                      ) : (
                        <div className="mt-2 text-xs text-zinc-500">
                          加载中...
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 底部 */}
        <div className="px-4 py-3 border-t border-zinc-700 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs bg-zinc-700 hover:bg-zinc-600 rounded transition-colors"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}

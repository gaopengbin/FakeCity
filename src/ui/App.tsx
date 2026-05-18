import React, { useEffect, useRef, useState, useCallback } from 'react';
import { FakeCityEngine } from '../core/FakeCityEngine';
import MenuBar from './components/MenuBar';
import LeftPanel from './components/LeftPanel';
import RightPanel from './components/RightPanel';
import StatusBar from './components/StatusBar';
import OSMSelectDialog from './components/OSMSelectDialog';
import SettingsDialog, { type FontSize, type Theme } from './components/SettingsDialog';
import { fetchOSMData, estimateDataSize, type BoundingBox } from '../core/OSMFetcher';
import { PersonStanding, X } from 'lucide-react';
import * as Cesium from 'cesium';

export default function App() {
  const cesiumRef = useRef<HTMLDivElement>(null);
  const threeRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<FakeCityEngine | null>(null);
  
  const [status, setStatus] = useState('就绪');
  const [ready, setReady] = useState(false);
  const [mouseCoords, setMouseCoords] = useState<{ lon: number; lat: number } | null>(null);
  const [leftPanelWidth, setLeftPanelWidth] = useState(240);
  const [rightPanelWidth, setRightPanelWidth] = useState(280);
  const [, forceUpdate] = useState(0);

  // 框选模式
  const [boxSelectMode, setBoxSelectMode] = useState(false);
  const boxStartRef = useRef<{ lon: number; lat: number } | null>(null);
  const boxEntityRef = useRef<Cesium.Entity | null>(null);
  const boxRectRef = useRef<{ west: number; south: number; east: number; north: number } | null>(null);
  
  // 预览要素选中
  const [selectedPreviewFeature, setSelectedPreviewFeature] = useState<GeoJSON.Feature | null>(null);
  
  // OSM选择对话框
  const [osmDialogBbox, setOsmDialogBbox] = useState<BoundingBox | null>(null);
  const [osmLoading, setOsmLoading] = useState(false);
  
  // 字号设置
  const [fontSize, setFontSize] = useState<FontSize>(() => {
    return (localStorage.getItem('fakecity-fontsize') as FontSize) || 'small';
  });
  
  const handleFontSizeChange = useCallback((size: FontSize) => {
    setFontSize(size);
    localStorage.setItem('fakecity-fontsize', size);
  }, []);
  
  // 设置对话框
  const [settingsOpen, setSettingsOpen] = useState(false);
  
  // 漫游模式
  const [walkMode, setWalkMode] = useState(false);
  
  // 主题设置
  const [theme, setTheme] = useState<Theme>(() => {
    return (localStorage.getItem('fakecity-theme') as Theme) || 'dark';
  });
  
  const handleThemeChange = useCallback((t: Theme) => {
    setTheme(t);
    localStorage.setItem('fakecity-theme', t);
  }, []);

  useEffect(() => {
    if (cesiumRef.current && threeRef.current && !engineRef.current) {
      const engine = new FakeCityEngine();
      engine.onStatusChange = setStatus;
      engine.onLayerChange = () => forceUpdate(n => n + 1);
      engine.onBuildingSelect = () => forceUpdate(n => n + 1);
      engine.mount(cesiumRef.current, threeRef.current).then(() => {
        setReady(true);
        
        // 监听漫游模式变化
        engine.onWalkModeChange = setWalkMode;
        
        // 监听预览要素选中
        engine.onPreviewFeatureSelect = setSelectedPreviewFeature;
        
        // 隐藏Cesium底部credits和全屏按钮
        const viewer = engine.viewer!;
        (viewer.cesiumWidget.creditContainer as HTMLElement).style.display = 'none';
        // 隐藏全屏按钮
        if (viewer.fullscreenButton) {
          (viewer.fullscreenButton.container as HTMLElement).style.display = 'none';
        }
        
        // Cesium渲染优化
        viewer.scene.postProcessStages.fxaa.enabled = true; // 抗锯齿
        viewer.scene.globe.depthTestAgainstTerrain = true;
        viewer.scene.highDynamicRange = false;
        viewer.scene.globe.enableLighting = false;
        // 提高渲染质量
        viewer.resolutionScale = window.devicePixelRatio || 1;
        
        // 监听鼠标移动获取坐标
        const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
        handler.setInputAction((movement: any) => {
          const cartesian = engine.viewer!.camera.pickEllipsoid(
            movement.endPosition,
            engine.viewer!.scene.globe.ellipsoid
          );
          if (cartesian) {
            const carto = Cesium.Cartographic.fromCartesian(cartesian);
            setMouseCoords({
              lon: Cesium.Math.toDegrees(carto.longitude),
              lat: Cesium.Math.toDegrees(carto.latitude),
            });
          }
        }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
      });
      engineRef.current = engine;
      (window as any).engine = engine;
    }
  }, []);

  // 框选工具逻辑
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine?.viewer || !boxSelectMode) return;

    const viewer = engine.viewer;
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);

    // 禁用相机控制
    viewer.scene.screenSpaceCameraController.enableRotate = false;
    viewer.scene.screenSpaceCameraController.enableTranslate = false;
    viewer.scene.screenSpaceCameraController.enableZoom = false;
    viewer.scene.screenSpaceCameraController.enableTilt = false;
    viewer.scene.screenSpaceCameraController.enableLook = false;

    // 初始化
    boxStartRef.current = null;
    boxRectRef.current = null;

    // 创建矩形实体（只创建一次）
    boxEntityRef.current = viewer.entities.add({
      rectangle: {
        coordinates: new Cesium.CallbackProperty(() => {
          if (!boxRectRef.current) return Cesium.Rectangle.fromDegrees(0, 0, 0, 0);
          const { west, south, east, north } = boxRectRef.current;
          return Cesium.Rectangle.fromDegrees(west, south, east, north);
        }, false),
        material: Cesium.Color.CYAN.withAlpha(0.3),
        outline: true,
        outlineColor: Cesium.Color.CYAN,
        outlineWidth: 2,
      },
    });

    // 清理函数
    const cleanup = () => {
      if (boxEntityRef.current) {
        viewer.entities.remove(boxEntityRef.current);
        boxEntityRef.current = null;
      }
      boxStartRef.current = null;
      boxRectRef.current = null;
    };

    // ESC取消
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cleanup();
        setBoxSelectMode(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);

    // 开始拖拽
    handler.setInputAction((click: any) => {
      const cartesian = viewer.camera.pickEllipsoid(click.position, viewer.scene.globe.ellipsoid);
      if (cartesian) {
        const carto = Cesium.Cartographic.fromCartesian(cartesian);
        boxStartRef.current = {
          lon: Cesium.Math.toDegrees(carto.longitude),
          lat: Cesium.Math.toDegrees(carto.latitude),
        };
        // 初始化矩形为点
        boxRectRef.current = {
          west: boxStartRef.current.lon,
          east: boxStartRef.current.lon,
          south: boxStartRef.current.lat,
          north: boxStartRef.current.lat,
        };
      }
    }, Cesium.ScreenSpaceEventType.LEFT_DOWN);

    // 拖拽中更新矩形
    handler.setInputAction((movement: any) => {
      if (!boxStartRef.current) return;
      const cartesian = viewer.camera.pickEllipsoid(movement.endPosition, viewer.scene.globe.ellipsoid);
      if (!cartesian) return;
      const carto = Cesium.Cartographic.fromCartesian(cartesian);
      const endLon = Cesium.Math.toDegrees(carto.longitude);
      const endLat = Cesium.Math.toDegrees(carto.latitude);

      // 更新矩形范围
      boxRectRef.current = {
        west: Math.min(boxStartRef.current.lon, endLon),
        east: Math.max(boxStartRef.current.lon, endLon),
        south: Math.min(boxStartRef.current.lat, endLat),
        north: Math.max(boxStartRef.current.lat, endLat),
      };
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    // 结束拖拽 - 显示选择对话框
    handler.setInputAction(async (click: any) => {
      if (!boxStartRef.current || !boxRectRef.current) return;
      
      const bbox: BoundingBox = { ...boxRectRef.current };
      
      // 检查是否有有效范围
      if (bbox.west === bbox.east || bbox.south === bbox.north) {
        setStatus('请拖拽绘制一个矩形区域');
        return;
      }

      // 清理框选状态
      cleanup();
      setBoxSelectMode(false);

      // 显示OSM选择对话框
      setOsmDialogBbox(bbox);
    }, Cesium.ScreenSpaceEventType.LEFT_UP);

    // 恢复相机控制
    const restoreCameraControls = () => {
      viewer.scene.screenSpaceCameraController.enableRotate = true;
      viewer.scene.screenSpaceCameraController.enableTranslate = true;
      viewer.scene.screenSpaceCameraController.enableZoom = true;
      viewer.scene.screenSpaceCameraController.enableTilt = true;
      viewer.scene.screenSpaceCameraController.enableLook = true;
    };

    return () => {
      handler.destroy();
      document.removeEventListener('keydown', onKeyDown);
      restoreCameraControls();
      cleanup();
    };
  }, [boxSelectMode]);

  // OSM数据获取确认
  const handleOsmConfirm = useCallback(async (types: string[]) => {
    const engine = engineRef.current;
    const bbox = osmDialogBbox;
    if (!engine || !bbox) return;

    setOsmDialogBbox(null);
    setOsmLoading(true);

    try {
      setStatus(`正在获取OSM数据...`);
      const geojson = await fetchOSMData(bbox, { types }, setStatus);
      if (geojson.features.length > 0) {
        await engine.loadGeoJSONData(geojson, 'OSM Data');
        forceUpdate(n => n + 1);
        setStatus(`已加载 ${geojson.features.length} 个OSM要素`);
      } else {
        setStatus('该区域没有找到OSM数据');
      }
    } catch (e: any) {
      setStatus(`获取OSM数据失败: ${e.message}`);
    } finally {
      setOsmLoading(false);
    }
  }, [osmDialogBbox]);

  // 面板拖拽调整宽度
  const handleLeftResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = leftPanelWidth;
    
    const onMouseMove = (e: MouseEvent) => {
      const delta = e.clientX - startX;
      setLeftPanelWidth(Math.max(180, Math.min(400, startWidth + delta)));
    };
    
    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
    
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }, [leftPanelWidth]);

  const handleRightResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = rightPanelWidth;
    
    const onMouseMove = (e: MouseEvent) => {
      const delta = startX - e.clientX;
      setRightPanelWidth(Math.max(200, Math.min(400, startWidth + delta)));
    };
    
    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
    
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }, [rightPanelWidth]);

  const engine = engineRef.current;

  // 主题样式
  const themeClasses = 
    theme === 'light' ? 'bg-zinc-100 text-zinc-900' 
    : theme === 'classic' ? 'bg-slate-200 text-slate-900'
    : 'bg-zinc-900 text-zinc-100';

  return (
    <div 
      className={`flex flex-col h-screen w-screen overflow-hidden select-none ${themeClasses}`}
      data-fontsize={fontSize}
      data-theme={theme}
    >
      {/* 顶部菜单栏 */}
      <MenuBar 
        engine={engine} 
        onBoxSelect={() => setBoxSelectMode(true)}
        onUpdate={() => forceUpdate(n => n + 1)}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      
      {/* 主内容区 */}
      <div className="flex flex-1 overflow-hidden">
        {/* 左侧面板 */}
        <div 
          className={`flex-shrink-0 border-r flex flex-col ${
            theme === 'classic' 
              ? 'bg-white border-blue-300' 
              : theme === 'light'
                ? 'bg-zinc-100 border-zinc-300'
                : 'bg-zinc-800 border-zinc-700'
          }`}
          style={{ width: leftPanelWidth }}
        >
          <LeftPanel 
            engine={engine}
            osmLoading={osmLoading}
            onUpdate={() => forceUpdate(n => n + 1)}
          />
        </div>
        
        {/* 左侧拖拽条 */}
        <div 
          className={`w-1 cursor-col-resize transition-colors ${
            theme === 'classic'
              ? 'bg-blue-300 hover:bg-blue-500'
              : 'bg-zinc-700 hover:bg-blue-500'
          }`}
          onMouseDown={handleLeftResize}
        />
        
        {/* 3D视口 */}
        <div className="flex-1 relative bg-black">
          <div ref={cesiumRef} className="absolute inset-0" />
          <div ref={threeRef} className="absolute inset-0 pointer-events-none" />
          
          {/* 框选模式提示 */}
          {boxSelectMode && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-blue-600 px-4 py-2 rounded text-white text-sm shadow-lg z-50">
              拖拽绘制矩形框选OSM数据区域，按ESC取消
            </div>
          )}
          
          {/* 漫游模式HUD */}
          {walkMode && (
            <>
              {/* 十字准星 */}
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-40">
                <div className="w-6 h-6 relative opacity-50">
                  <div className="absolute top-1/2 left-0 w-full h-px bg-white" />
                  <div className="absolute left-1/2 top-0 h-full w-px bg-white" />
                </div>
              </div>
              {/* 操作提示 */}
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-black/60 backdrop-blur px-4 py-2 rounded-lg text-white text-xs z-40">
                <div className="flex items-center gap-4">
                  <span>点击画面开始控制</span>
                  <span className="text-zinc-400">|</span>
                  <span><kbd className="px-1 bg-zinc-700 rounded">W</kbd><kbd className="px-1 bg-zinc-700 rounded">A</kbd><kbd className="px-1 bg-zinc-700 rounded">S</kbd><kbd className="px-1 bg-zinc-700 rounded">D</kbd> 移动</span>
                  <span><kbd className="px-1 bg-zinc-700 rounded">Shift</kbd> 加速</span>
                  <span><kbd className="px-1 bg-zinc-700 rounded">ESC</kbd> 退出</span>
                </div>
              </div>
              {/* 退出按钮 - 右下角 */}
              <button
                onClick={() => engine?.firstPersonController?.exit()}
                className="absolute bottom-4 right-4 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 px-3 py-2 rounded-lg flex items-center gap-2 text-xs shadow-lg backdrop-blur z-50 transition-colors"
              >
                <X className="w-4 h-4" />
                退出漫游
              </button>
            </>
          )}
          
          {/* 漫游模式入口按钮 - 右下角 */}
          {!walkMode && !boxSelectMode && (
            <button
              onClick={() => engine?.firstPersonController?.enter()}
              className="absolute bottom-4 right-4 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 px-3 py-2 rounded-lg flex items-center gap-2 text-xs shadow-lg backdrop-blur z-40 transition-colors"
              title="进入第一人称漫游模式"
            >
              <PersonStanding className="w-4 h-4" />
              漫游
            </button>
          )}
        </div>
        
        {/* 右侧拖拽条 */}
        <div 
          className={`w-1 cursor-col-resize transition-colors ${
            theme === 'classic'
              ? 'bg-blue-300 hover:bg-blue-500'
              : 'bg-zinc-700 hover:bg-blue-500'
          }`}
          onMouseDown={handleRightResize}
        />
        
        {/* 右侧面板 */}
        <div 
          className={`flex-shrink-0 border-l flex flex-col ${
            theme === 'classic' 
              ? 'bg-white border-blue-300' 
              : theme === 'light'
                ? 'bg-zinc-100 border-zinc-300'
                : 'bg-zinc-800 border-zinc-700'
          }`}
          style={{ width: rightPanelWidth }}
        >
          <RightPanel 
            engine={engine}
            onUpdate={() => forceUpdate(n => n + 1)}
            selectedPreviewFeature={selectedPreviewFeature}
          />
        </div>
      </div>
      
      {/* 底部状态栏 */}
      <StatusBar 
        status={status}
        mouseCoords={mouseCoords}
        engine={engine}
      />

      {/* OSM选择对话框 */}
      {osmDialogBbox && (
        <OSMSelectDialog
          bbox={osmDialogBbox}
          onConfirm={handleOsmConfirm}
          onCancel={() => setOsmDialogBbox(null)}
        />
      )}
      
      {/* 设置对话框 */}
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        fontSize={fontSize}
        onFontSizeChange={handleFontSizeChange}
        theme={theme}
        onThemeChange={handleThemeChange}
      />
    </div>
  );
}

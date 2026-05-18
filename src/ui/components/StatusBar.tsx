import React, { useState, useEffect } from 'react';
import { FakeCityEngine } from '../../core/FakeCityEngine';
import { MapPin, Layers, Loader2, Activity, Sun, Moon, Sunrise, CloudSun, Cloud } from 'lucide-react';
import type { SkyBoxScene } from '../../core/DayNightSkyBox';

interface StatusBarProps {
  status: string;
  mouseCoords: { lon: number; lat: number } | null;
  engine: FakeCityEngine | null;
}

export default function StatusBar({ status, mouseCoords, engine }: StatusBarProps) {
  const [fps, setFps] = useState(0);
  
  // FPS计算
  useEffect(() => {
    if (!engine?.viewer) return;
    
    let frameCount = 0;
    let lastTime = performance.now();
    
    const updateFps = () => {
      frameCount++;
      const now = performance.now();
      if (now - lastTime >= 1000) {
        setFps(Math.round(frameCount * 1000 / (now - lastTime)));
        frameCount = 0;
        lastTime = now;
      }
    };
    
    engine.viewer.scene.postRender.addEventListener(updateFps);
    return () => {
      engine.viewer?.scene.postRender.removeEventListener(updateFps);
    };
  }, [engine?.viewer]);

  const stats = engine?.layerManager.getStats();
  const totalFeatures = stats 
    ? Object.values(stats).reduce((sum, s) => sum + s.total, 0)
    : 0;
  const generatedFeatures = stats
    ? Object.values(stats).reduce((sum, s) => sum + s.generated, 0)
    : 0;

  // 时间控制
  const [timeOfDay, setTimeOfDay] = useState(engine?.timeOfDay ?? 12);
  const [skyScene, setSkyScene] = useState<SkyBoxScene>(engine?.getSkyBoxScene() ?? 'auto');

  // 同步引擎状态
  useEffect(() => {
    if (engine) {
      setTimeOfDay(engine.timeOfDay);
      setSkyScene(engine.getSkyBoxScene());
    }
  }, [engine]);

  // 获取时间图标
  const getTimeIcon = () => {
    if (timeOfDay >= 5 && timeOfDay < 7) return <Sunrise className="w-3 h-3 text-orange-400" />;
    if (timeOfDay >= 7 && timeOfDay < 17) return <Sun className="w-3 h-3 text-yellow-400" />;
    if (timeOfDay >= 17 && timeOfDay < 19) return <CloudSun className="w-3 h-3 text-orange-400" />;
    return <Moon className="w-3 h-3 text-blue-300" />;
  };

  // 格式化时间
  const formatTime = (hour: number) => {
    const h = Math.floor(hour);
    const m = Math.floor((hour - h) * 60);
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  };

  return (
    <div className="h-6 bg-zinc-800 border-t border-zinc-700 flex items-center px-3 text-[11px] text-zinc-400">
      {/* 状态消息 */}
      <div className="flex items-center gap-2 flex-1 min-w-0">
        {status && status !== '就绪' && (
          <Loader2 className="w-3 h-3 animate-spin text-blue-400 flex-shrink-0" />
        )}
        <span className="truncate">{status || '就绪'}</span>
      </div>
      
      {/* 分隔符 */}
      <div className="w-px h-3 bg-zinc-600 mx-3" />
      
      {/* 要素统计 */}
      <div className="flex items-center gap-1.5 text-zinc-500">
        <Layers className="w-3 h-3" />
        <span className="tabular-nums">
          {generatedFeatures}/{totalFeatures}
        </span>
      </div>
      
      {/* 分隔符 */}
      <div className="w-px h-3 bg-zinc-600 mx-3" />
      
      {/* 鼠标坐标 */}
      <div className="flex items-center gap-1.5 text-zinc-500 min-w-[180px]">
        <MapPin className="w-3 h-3" />
        {mouseCoords ? (
          <span className="tabular-nums font-mono text-[10px]">
            {mouseCoords.lon.toFixed(5)}, {mouseCoords.lat.toFixed(5)}
          </span>
        ) : (
          <span className="text-zinc-600">--</span>
        )}
      </div>
      
      {/* 分隔符 */}
      <div className="w-px h-3 bg-zinc-600 mx-3" />
      
      {/* FPS */}
      <div className="flex items-center gap-1.5 text-zinc-500 min-w-[50px]">
        <Activity className="w-3 h-3" />
        <span className={`tabular-nums ${fps < 30 ? 'text-amber-400' : fps < 15 ? 'text-orange-400' : ''}`}>
          {fps} FPS
        </span>
      </div>
      
      {/* 分隔符 */}
      <div className="w-px h-3 bg-zinc-600 mx-3" />
      
      {/* 场景快捷切换 */}
      <div className="flex items-center gap-1">
        {[
          { id: 'auto' as SkyBoxScene, icon: <CloudSun className="w-3 h-3" />, label: '自动' },
          { id: 'sunny' as SkyBoxScene, icon: <Sun className="w-3 h-3" />, label: '晴天' },
          { id: 'bluesky' as SkyBoxScene, icon: <Cloud className="w-3 h-3" />, label: '蓝天' },
          { id: 'sunset' as SkyBoxScene, icon: <Sunrise className="w-3 h-3" />, label: '晚霞' },
          { id: 'night' as SkyBoxScene, icon: <Moon className="w-3 h-3" />, label: '夜晚' },
        ].map(({ id, icon, label }) => (
          <button
            key={id}
            onClick={() => {
              setSkyScene(id);
              engine?.setSkyBoxScene(id);
            }}
            className={`p-1 rounded transition-colors ${
              skyScene === id
                ? 'bg-blue-600 text-white'
                : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-700'
            }`}
            title={label}
          >
            {icon}
          </button>
        ))}
      </div>
      
      {/* 时间滑块（仅在自动模式下显示） */}
      {skyScene === 'auto' && (
        <>
          <div className="w-px h-3 bg-zinc-600 mx-2" />
          <div className="flex items-center gap-1.5">
            {getTimeIcon()}
            <input
              type="range"
              min="0"
              max="24"
              step="0.25"
              value={timeOfDay}
              onChange={e => {
                const val = parseFloat(e.target.value);
                setTimeOfDay(val);
                engine?.setTimeOfDay(val);
              }}
              className="w-16 h-1 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
              title={`时间: ${formatTime(timeOfDay)}`}
            />
            <span className="text-[10px] text-zinc-500 tabular-nums w-10">
              {formatTime(timeOfDay)}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

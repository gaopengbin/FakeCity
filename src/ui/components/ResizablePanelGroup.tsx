import React, { useState, useRef, useCallback, useEffect } from 'react';

interface PanelSection {
  id: string;
  title: string;
  icon?: React.ReactNode;
  content: React.ReactNode;
  minHeight?: number;
  defaultHeight?: number;
}

interface ResizablePanelGroupProps {
  sections: PanelSection[];
  className?: string;
}

export default function ResizablePanelGroup({ sections, className = '' }: ResizablePanelGroupProps) {
  // 初始化高度：平均分配或使用默认值
  const [heights, setHeights] = useState<number[]>(() => 
    sections.map(s => s.defaultHeight || 200)
  );
  
  const containerRef = useRef<HTMLDivElement>(null);
  const dragState = useRef<{
    index: number;
    startY: number;
    startHeightAbove: number;
    startHeightBelow: number;
  } | null>(null);

  // 开始拖拽
  const startDrag = useCallback((index: number, e: React.MouseEvent) => {
    e.preventDefault();
    dragState.current = {
      index,
      startY: e.clientY,
      startHeightAbove: heights[index],
      startHeightBelow: heights[index + 1],
    };
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
  }, [heights]);

  // 拖拽中
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!dragState.current) return;
      
      const { index, startY, startHeightAbove, startHeightBelow } = dragState.current;
      const deltaY = e.clientY - startY;
      
      const minHeight = sections[index].minHeight || 50;
      const minHeightBelow = sections[index + 1]?.minHeight || 50;
      
      // 计算新高度，确保不小于最小值
      let newHeightAbove = Math.max(minHeight, startHeightAbove + deltaY);
      let newHeightBelow = Math.max(minHeightBelow, startHeightBelow - deltaY);
      
      // 如果下方面板达到最小值，限制上方增长
      if (startHeightBelow - deltaY < minHeightBelow) {
        newHeightAbove = startHeightAbove + startHeightBelow - minHeightBelow;
        newHeightBelow = minHeightBelow;
      }
      // 如果上方面板达到最小值，限制下方增长
      if (startHeightAbove + deltaY < minHeight) {
        newHeightAbove = minHeight;
        newHeightBelow = startHeightAbove + startHeightBelow - minHeight;
      }
      
      setHeights(prev => {
        const newHeights = [...prev];
        newHeights[index] = newHeightAbove;
        newHeights[index + 1] = newHeightBelow;
        return newHeights;
      });
    };

    const handleMouseUp = () => {
      dragState.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [sections]);

  // 过滤掉没有内容的 section
  const visibleSections = sections.filter(s => s.content !== null);
  
  if (visibleSections.length === 0) {
    return null;
  }

  return (
    <div ref={containerRef} className={`flex flex-col ${className}`}>
      {visibleSections.map((section, idx) => (
        <React.Fragment key={section.id}>
          {/* 面板区域 */}
          <div 
            className="flex flex-col border-b border-zinc-700 overflow-hidden"
            style={{ height: heights[idx], minHeight: section.minHeight || 50 }}
          >
            {/* 标题栏 */}
            {section.title && (
              <div className="h-7 flex items-center px-3 bg-zinc-800/50 flex-shrink-0">
                {section.icon}
                <span className="text-xs font-medium text-zinc-300 ml-2">{section.title}</span>
              </div>
            )}
            {/* 内容 */}
            <div className="flex-1 overflow-y-auto">
              {section.content}
            </div>
          </div>
          
          {/* 分割线（最后一个不显示） */}
          {idx < visibleSections.length - 1 && (
            <div
              className="h-1 bg-zinc-700 hover:bg-blue-500 cursor-row-resize flex-shrink-0 transition-colors group relative"
              onMouseDown={(e) => startDrag(idx, e)}
            >
              {/* 拖拽指示器 */}
              <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-center">
                <div className="w-8 h-0.5 bg-zinc-500 group-hover:bg-blue-400 rounded-full transition-colors" />
              </div>
            </div>
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

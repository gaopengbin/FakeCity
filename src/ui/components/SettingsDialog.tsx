import React from 'react';
import { X, Type, Monitor, Sun, Moon, Palette } from 'lucide-react';

export type FontSize = 'small' | 'medium' | 'large' | 'xlarge';
export type Theme = 'dark' | 'light' | 'classic';

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  fontSize: FontSize;
  onFontSizeChange: (size: FontSize) => void;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}

const FONT_SIZE_OPTIONS: { label: string; value: FontSize; desc: string }[] = [
  { label: '小', value: 'small', desc: '紧凑布局' },
  { label: '中', value: 'medium', desc: '默认大小' },
  { label: '大', value: 'large', desc: '较大字体' },
  { label: '更大', value: 'xlarge', desc: '最大字体' },
];

export default function SettingsDialog({ 
  open, 
  onClose, 
  fontSize, 
  onFontSizeChange,
  theme,
  onThemeChange,
}: SettingsDialogProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[100]">
      <div className="bg-zinc-800 rounded-lg shadow-2xl border border-zinc-700 w-96 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-700 bg-zinc-800/80">
          <h3 className="font-medium">设置</h3>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-4">
          {/* 字体设置 */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Type className="w-4 h-4 text-zinc-400" />
              <span className="font-medium">字体大小</span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {FONT_SIZE_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => onFontSizeChange(opt.value)}
                  className={`px-3 py-2 rounded border transition-colors ${
                    fontSize === opt.value
                      ? 'bg-blue-600 border-blue-500 text-white'
                      : 'bg-zinc-700 border-zinc-600 hover:border-zinc-500'
                  }`}
                >
                  <div className="font-medium">{opt.label}</div>
                  <div className={`text-[10px] mt-0.5 ${fontSize === opt.value ? 'text-blue-200' : 'text-zinc-500'}`}>
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* 主题设置 */}
          <div className="pt-2 border-t border-zinc-700">
            <div className="flex items-center gap-2 mb-3">
              <Monitor className="w-4 h-4 text-zinc-400" />
              <span className="font-medium">主题</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => onThemeChange('dark')}
                className={`flex items-center justify-center gap-2 px-3 py-2 rounded border transition-colors ${
                  theme === 'dark'
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'bg-zinc-700 border-zinc-600 hover:border-zinc-500'
                }`}
              >
                <Moon className="w-4 h-4" />
                <span>深色</span>
              </button>
              <button
                onClick={() => onThemeChange('light')}
                className={`flex items-center justify-center gap-2 px-3 py-2 rounded border transition-colors ${
                  theme === 'light'
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'bg-zinc-700 border-zinc-600 hover:border-zinc-500'
                }`}
              >
                <Sun className="w-4 h-4" />
                <span>浅色</span>
              </button>
              <button
                onClick={() => onThemeChange('classic')}
                className={`flex items-center justify-center gap-2 px-3 py-2 rounded border transition-colors ${
                  theme === 'classic'
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'bg-zinc-700 border-zinc-600 hover:border-zinc-500'
                }`}
              >
                <Palette className="w-4 h-4" />
                <span>蓝白</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-zinc-700 bg-zinc-800/50 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-zinc-700 hover:bg-zinc-600 rounded transition-colors"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}

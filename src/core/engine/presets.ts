import type { RenderPreset } from './types';

// 预设定义
export const RENDER_PRESETS: Record<string, RenderPreset> = {
  realistic: {
    label: '写实',
    icon: '🌄',
    desc: '自然光照，平衡的真实感效果',
    settings: {
      exposure: 1.0,
      bloom: { enabled: true, strength: 0.25, threshold: 0.85, radius: 0.4 },
      ssao: { enabled: true, kernelRadius: 14, minDistance: 0.001, maxDistance: 0.2 },
      fog: { enabled: true, density: 0.002, color: 0x0a0a0a },
      environmentIntensity: 1.0,
      shadows: true,
    },
  },
  night: {
    label: '夜景',
    icon: '🌃',
    desc: '低曝光高辉光，霓虹灯光效果',
    settings: {
      exposure: 0.85,
      bloom: { enabled: true, strength: 0.65, threshold: 0.65, radius: 0.55 },
      ssao: { enabled: true, kernelRadius: 18, minDistance: 0.001, maxDistance: 0.25 },
      fog: { enabled: true, density: 0.003, color: 0x050510 },
      environmentIntensity: 0.6,
      shadows: false,
    },
  },
  cinematic: {
    label: '电影',
    icon: '🎬',
    desc: '戏剧化光影，强烈的明暗对比',
    settings: {
      exposure: 1.15,
      bloom: { enabled: true, strength: 0.4, threshold: 0.75, radius: 0.5 },
      ssao: { enabled: true, kernelRadius: 20, minDistance: 0.0015, maxDistance: 0.18 },
      fog: { enabled: true, density: 0.0025, color: 0x0c0c12 },
      environmentIntensity: 1.2,
      shadows: true,
    },
  },
  lowpoly: {
    label: '低配',
    icon: '⚡',
    desc: '关闭后处理，最大化性能',
    settings: {
      exposure: 1.0,
      bloom: { enabled: false, strength: 0, threshold: 1, radius: 0 },
      ssao: { enabled: false, kernelRadius: 8, minDistance: 0.001, maxDistance: 0.1 },
      fog: { enabled: false, density: 0, color: 0x000000 },
      environmentIntensity: 0.8,
      shadows: false,
    },
  },
  foggy: {
    label: '雾霾',
    icon: '🌫️',
    desc: '浓雾大气，朦胧的城市感',
    settings: {
      exposure: 0.95,
      bloom: { enabled: true, strength: 0.2, threshold: 0.9, radius: 0.6 },
      ssao: { enabled: true, kernelRadius: 24, minDistance: 0.002, maxDistance: 0.3 },
      fog: { enabled: true, density: 0.006, color: 0x1a1a20 },
      environmentIntensity: 0.7,
      shadows: false,
    },
  },
  golden: {
    label: '黄昏',
    icon: '🌅',
    desc: '暖色调金色时刻，柔和光线',
    settings: {
      exposure: 1.1,
      bloom: { enabled: true, strength: 0.35, threshold: 0.8, radius: 0.45 },
      ssao: { enabled: true, kernelRadius: 16, minDistance: 0.001, maxDistance: 0.15 },
      fog: { enabled: true, density: 0.002, color: 0x1a1008 },
      environmentIntensity: 1.1,
      shadows: true,
    },
  },
};

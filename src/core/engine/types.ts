// 渲染设置类型
export interface RenderSettings {
  exposure: number;
  bloom: { enabled: boolean; strength: number; threshold: number; radius: number };
  ssao: { enabled: boolean; kernelRadius: number; minDistance: number; maxDistance: number };
  fog: { enabled: boolean; density: number; color: number };
  environmentIntensity: number;
  shadows: boolean;
}

// 渲染预设类型
export interface RenderPreset {
  label: string;
  icon: string;
  desc: string;
  settings: RenderSettings;
}

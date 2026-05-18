export const ROOF_COLORS: Record<string, number> = {
  gray: 0xc8c8c8,
  darkgray: 0x666666,
  green: 0x4a7c4e,
  blue: 0x4a6a8c,
  red: 0x8c4a4a,
  tile: 0x8a0f0f,
};

export const WALL_COLORS: Record<string, {colorA: string; colorB: string; lineColor: string}> = {
  brick: { colorA: '#b45a3c', colorB: '#c56a46', lineColor: '#333333' },
  whitebrick: { colorA: '#e8e4dc', colorB: '#d9d5cc', lineColor: '#999999' },
  concrete: { colorA: '#8a8a8a', colorB: '#7a7a7a', lineColor: '#666666' },
  plaster: { colorA: '#e8e0d0', colorB: '#ddd5c5', lineColor: '#ccc5b5' },
};

export const WINDOW_COLORS: Record<string, string> = {
  blue: '#7aa7d9',
  cyan: '#7ac9d9',
  gray: '#a0a0a8',
  gold: '#c9a857',
  mirror: '#d8dce0',
};

export const DEFAULT_PARAMS = {
  defaultLevelHeight: 3.2,
  defaultHeight: 20,
  minHeight: 3,
  maxHeight: 200,
  color: '#4aa3ff',
  wireframe: false,
  roofStyle: 'flat',
  roofRatio: 0.2,
  roadWidth: 10,
  moduleW: 3.0,
  useProceduralTex: true,
  wallScale: 1,
  roofScale: 1,
  roadScale: 1,
  append: true,
  roofTex: 'gray',
  wallTex: 'brick',
  windowTex: 'blue',
  facadeStyle: 'residential',
  facadeWWR: 0.5,
  flipGlbModel: true, // 翻转后端生成的GLB模型
  flipBuilding: false, // 建筑Z轴翻转（倒挂）
  glbRotationY: 0, // 后端模型 Y轴旋转
};

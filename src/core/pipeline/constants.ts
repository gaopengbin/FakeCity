/**
 * 管线系统常量配置
 */

// 管线类型
export type PipeType = 'water' | 'gas' | 'sewer' | 'electric' | 'telecom' | 'unknown';

// 管线类型颜色映射
export const PIPE_COLORS: Record<PipeType, number> = {
  water: 0x0066cc,    // 蓝色 - 给水
  gas: 0xffcc00,      // 黄色 - 燃气
  sewer: 0x666666,    // 灰色 - 排水
  electric: 0xcc0000, // 红色 - 电力
  telecom: 0x00cc66,  // 绿色 - 通信
  unknown: 0x888888,  // 默认灰色
};

// 默认参数
export const PIPE_DEFAULTS = {
  diameter: 0.5,      // 默认管径（米）
  depth: 0.5,         // 默认高度（米，正值表示地上，便于测试）
  segments: 16,       // 管道圆周分段数
  radialSegments: 8,  // 径向分段数
  material: 'steel',  // 默认材质
};

// 管线材质类型
export type PipeMaterial = 'steel' | 'pvc' | 'concrete' | 'hdpe' | 'cast_iron';

// 材质物理属性
export const PIPE_MATERIAL_PROPS: Record<PipeMaterial, { metalness: number; roughness: number }> = {
  steel: { metalness: 0.9, roughness: 0.3 },
  pvc: { metalness: 0.0, roughness: 0.4 },
  concrete: { metalness: 0.0, roughness: 0.8 },
  hdpe: { metalness: 0.0, roughness: 0.35 },
  cast_iron: { metalness: 0.85, roughness: 0.5 },
};

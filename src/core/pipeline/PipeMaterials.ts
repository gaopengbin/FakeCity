/**
 * 管线材质系统 - 按类型和材质返回 PBR 材质
 */

import * as THREE from 'three';
import { PipeType, PipeMaterial, PIPE_COLORS, PIPE_MATERIAL_PROPS } from './constants';

// 材质缓存
const materialCache = new Map<string, THREE.MeshStandardMaterial>();

/**
 * 获取管线材质
 * @param pipeType 管线类型（决定颜色）
 * @param pipeMaterial 管线材质（决定物理属性）
 */
export function getPipeMaterial(
  pipeType: PipeType = 'unknown',
  pipeMaterial: PipeMaterial = 'steel'
): THREE.MeshStandardMaterial {
  const cacheKey = `${pipeType}_${pipeMaterial}`;
  
  if (materialCache.has(cacheKey)) {
    return materialCache.get(cacheKey)!;
  }

  const color = PIPE_COLORS[pipeType] ?? PIPE_COLORS.unknown;
  const props = PIPE_MATERIAL_PROPS[pipeMaterial] ?? PIPE_MATERIAL_PROPS.steel;

  const material = new THREE.MeshStandardMaterial({
    color,
    metalness: props.metalness,
    roughness: props.roughness,
    side: THREE.DoubleSide,
  });

  materialCache.set(cacheKey, material);
  return material;
}

/**
 * 解析管线类型字符串
 */
export function parsePipeType(typeStr: string | undefined): PipeType {
  if (!typeStr) return 'unknown';
  const lower = typeStr.toLowerCase();
  if (lower.includes('water') || lower === '给水' || lower === '供水') return 'water';
  if (lower.includes('gas') || lower === '燃气' || lower === '天然气') return 'gas';
  if (lower.includes('sewer') || lower.includes('drain') || lower === '排水' || lower === '污水' || lower === '雨水') return 'sewer';
  if (lower.includes('electric') || lower.includes('power') || lower === '电力' || lower === '电缆') return 'electric';
  if (lower.includes('telecom') || lower.includes('comm') || lower === '通信' || lower === '电信') return 'telecom';
  return 'unknown';
}

/**
 * 解析管线材质字符串
 */
export function parsePipeMaterial(materialStr: string | undefined): PipeMaterial {
  if (!materialStr) return 'steel';
  const lower = materialStr.toLowerCase();
  if (lower.includes('pvc') || lower.includes('塑料')) return 'pvc';
  if (lower.includes('concrete') || lower.includes('混凝土')) return 'concrete';
  if (lower.includes('hdpe') || lower.includes('pe')) return 'hdpe';
  if (lower.includes('cast') || lower.includes('铸铁')) return 'cast_iron';
  return 'steel';
}

/**
 * 清理材质缓存
 */
export function clearMaterialCache() {
  for (const mat of materialCache.values()) {
    mat.dispose();
  }
  materialCache.clear();
}

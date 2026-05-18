/**
 * 管线数据预处理器
 * 在渲染前对 GeoJSON 数据进行清洗和优化，提升建模效果
 */

import { PIPE_DEFAULTS } from './constants';
import type { PipelineFeature } from './PipelineRenderer';

export interface PreprocessOptions {
  /** 点简化容差（米），小于此距离的连续点会被合并，默认 0.5 */
  simplifyTolerance?: number;
  /** 端点对齐容差（米），小于此距离的端点会被合并，默认 1.0 */
  snapTolerance?: number;
  /** 最小管段长度（米），过短的管线会被过滤，默认 0.5 */
  minSegmentLength?: number;
  /** 最小折角（度），小于此角度的拐点会被移除，默认 5 */
  minBendAngle?: number;
  /** 最大折角（度），大于此角度的拐点会被移除（接近折返），默认 170 */
  maxBendAngle?: number;
  /** 弯头安全最小段长（米），相邻段太短的拐点会被简化，默认 1.0 */
  minSegmentForElbow?: number;
  /** 是否自动补全属性，默认 true */
  fillMissingAttrs?: boolean;
  /** 默认管径（米），默认 0.3 */
  defaultDiameter?: number;
  /** 默认埋深（米），默认 -1.5 */
  defaultDepth?: number;
  /** 是否启用深度平滑，默认 true */
  smoothDepth?: boolean;
  /** 深度突变阈值（米），超过此值会被平滑，默认 2.0 */
  depthJumpThreshold?: number;
}

export interface PreprocessResult {
  features: PipelineFeature[];
  stats: {
    inputCount: number;
    outputCount: number;
    pointsRemoved: number;
    featuresFiltered: number;
    endpointsSnapped: number;
    attrsFixed: number;
  };
}

/**
 * 计算两点间的近似距离（米）
 * 使用简化的平面近似，适用于小范围数据
 */
function approxDistance(coord1: number[], coord2: number[]): number {
  const lon1 = coord1[0], lat1 = coord1[1];
  const lon2 = coord2[0], lat2 = coord2[1];
  
  // 平面近似：1度纬度约111km，1度经度约111km*cos(lat)
  const latMid = (lat1 + lat2) / 2;
  const cosLat = Math.cos(latMid * Math.PI / 180);
  
  const dx = (lon2 - lon1) * 111320 * cosLat;
  const dy = (lat2 - lat1) * 110540;
  const dz = (coord2[2] ?? 0) - (coord1[2] ?? 0);
  
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * 计算三点形成的角度（度）
 * 返回在 p1 处的转角
 */
function computeAngle(p0: number[], p1: number[], p2: number[]): number {
  const latMid = p1[1];
  const cosLat = Math.cos(latMid * Math.PI / 180);
  
  // 转换为局部坐标
  const ax = (p0[0] - p1[0]) * 111320 * cosLat;
  const ay = (p0[1] - p1[1]) * 110540;
  const bx = (p2[0] - p1[0]) * 111320 * cosLat;
  const by = (p2[1] - p1[1]) * 110540;
  
  // 计算向量夹角
  const dot = ax * bx + ay * by;
  const la = Math.sqrt(ax * ax + ay * ay);
  const lb = Math.sqrt(bx * bx + by * by);
  
  if (la < 1e-9 || lb < 1e-9) return 180;
  
  const cosAngle = Math.max(-1, Math.min(1, dot / (la * lb)));
  const angle = Math.acos(cosAngle) * 180 / Math.PI;
  
  // 返回转角（180 - 夹角）
  return 180 - angle;
}

/**
 * 移除连续重复点和过于密集的点
 */
function simplifyPoints(
  coords: number[][],
  tolerance: number
): number[][] {
  if (coords.length < 2) return coords;
  
  const result: number[][] = [coords[0]];
  
  for (let i = 1; i < coords.length; i++) {
    const last = result[result.length - 1];
    const curr = coords[i];
    
    // 检查是否是最后一个点（终点必须保留）
    const isLast = i === coords.length - 1;
    
    // 计算距离
    const dist = approxDistance(last, curr);
    
    if (dist >= tolerance || isLast) {
      // 如果是最后一个点且距离太近，替换前一个点
      if (isLast && dist < tolerance && result.length > 1) {
        result[result.length - 1] = curr;
      } else {
        result.push(curr);
      }
    }
  }
  
  return result;
}

/**
 * 移除角度过小或过大的折点
 * - 过小：几乎直线，不需要弯头
 * - 过大：接近折返，弯头无法正常生成
 */
function removeProblematicBends(
  coords: number[][],
  minAngle: number,
  maxAngle: number
): number[][] {
  if (coords.length < 3) return coords;
  
  const result: number[][] = [coords[0]];
  
  for (let i = 1; i < coords.length - 1; i++) {
    const angle = computeAngle(result[result.length - 1], coords[i], coords[i + 1]);
    
    // 保留角度在合理范围内的点
    // 过小的角度（接近直线）和过大的角度（接近折返）都会被移除
    if (angle >= minAngle && angle <= maxAngle) {
      result.push(coords[i]);
    }
  }
  
  // 终点必须保留
  result.push(coords[coords.length - 1]);
  
  return result;
}

/**
 * 确保相邻段有足够长度来容纳弯头
 * 如果某个拐点两侧的段都太短，则移除该拐点
 */
function ensureElbowSpace(
  coords: number[][],
  minSegmentLen: number
): number[][] {
  if (coords.length < 3) return coords;
  
  // 多次迭代，直到没有问题点
  let result = [...coords];
  let changed = true;
  let iterations = 0;
  const maxIterations = 10;
  
  while (changed && iterations < maxIterations) {
    changed = false;
    iterations++;
    const newResult: number[][] = [result[0]];
    
    for (let i = 1; i < result.length - 1; i++) {
      const prev = newResult[newResult.length - 1];
      const curr = result[i];
      const next = result[i + 1];
      
      const distPrev = approxDistance(prev, curr);
      const distNext = approxDistance(curr, next);
      
      // 如果两侧段长都小于阈值，移除这个点
      // 或者任一侧段长极短（小于阈值的一半）
      if ((distPrev < minSegmentLen && distNext < minSegmentLen) ||
          distPrev < minSegmentLen * 0.5 ||
          distNext < minSegmentLen * 0.5) {
        changed = true;
        // 跳过这个点
        continue;
      }
      
      newResult.push(curr);
    }
    
    newResult.push(result[result.length - 1]);
    result = newResult;
    
    // 如果只剩2个点，停止
    if (result.length < 3) break;
  }
  
  return result;
}

/**
 * Douglas-Peucker 算法简化线段
 */
function douglasPeucker(
  coords: number[][],
  tolerance: number
): number[][] {
  if (coords.length < 3) return coords;
  
  // 找到距离首尾连线最远的点
  const first = coords[0];
  const last = coords[coords.length - 1];
  
  let maxDist = 0;
  let maxIdx = 0;
  
  for (let i = 1; i < coords.length - 1; i++) {
    const dist = pointToLineDistance(coords[i], first, last);
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }
  
  // 如果最大距离大于容差，递归简化
  if (maxDist > tolerance) {
    const left = douglasPeucker(coords.slice(0, maxIdx + 1), tolerance);
    const right = douglasPeucker(coords.slice(maxIdx), tolerance);
    
    return left.slice(0, -1).concat(right);
  } else {
    return [first, last];
  }
}

/**
 * 计算点到线段的距离（米）
 */
function pointToLineDistance(point: number[], lineStart: number[], lineEnd: number[]): number {
  const latMid = point[1];
  const cosLat = Math.cos(latMid * Math.PI / 180);
  
  const px = (point[0] - lineStart[0]) * 111320 * cosLat;
  const py = (point[1] - lineStart[1]) * 110540;
  
  const lx = (lineEnd[0] - lineStart[0]) * 111320 * cosLat;
  const ly = (lineEnd[1] - lineStart[1]) * 110540;
  
  const lineLen = Math.sqrt(lx * lx + ly * ly);
  if (lineLen < 1e-9) return Math.sqrt(px * px + py * py);
  
  // 点到线的垂直距离
  const cross = Math.abs(px * ly - py * lx);
  return cross / lineLen;
}

/**
 * 收集所有管线端点
 */
function collectEndpoints(features: PipelineFeature[]): Map<string, { coord: number[]; indices: { featureIdx: number; lineIdx: number; isStart: boolean }[] }> {
  const endpoints = new Map<string, { coord: number[]; indices: { featureIdx: number; lineIdx: number; isStart: boolean }[] }>();
  
  features.forEach((feature, featureIdx) => {
    const geom = feature.geometry;
    if (!geom) return;
    
    const lineStrings = geom.type === 'MultiLineString'
      ? (geom.coordinates as number[][][])
      : [geom.coordinates as number[][]];
    
    lineStrings.forEach((coords, lineIdx) => {
      if (coords.length < 2) return;
      
      // 起点
      const start = coords[0];
      const startKey = `${start[0].toFixed(7)}_${start[1].toFixed(7)}`;
      if (!endpoints.has(startKey)) {
        endpoints.set(startKey, { coord: start, indices: [] });
      }
      endpoints.get(startKey)!.indices.push({ featureIdx, lineIdx, isStart: true });
      
      // 终点
      const end = coords[coords.length - 1];
      const endKey = `${end[0].toFixed(7)}_${end[1].toFixed(7)}`;
      if (!endpoints.has(endKey)) {
        endpoints.set(endKey, { coord: end, indices: [] });
      }
      endpoints.get(endKey)!.indices.push({ featureIdx, lineIdx, isStart: false });
    });
  });
  
  return endpoints;
}

/**
 * 端点对齐（Snap）
 * 将相近的端点合并到同一位置
 */
function snapEndpoints(
  features: PipelineFeature[],
  tolerance: number
): { features: PipelineFeature[]; snappedCount: number } {
  // 深拷贝
  const result: PipelineFeature[] = JSON.parse(JSON.stringify(features));
  let snappedCount = 0;
  
  const endpoints = collectEndpoints(result);
  const endpointList = Array.from(endpoints.values());
  
  // 合并相近端点
  const merged = new Map<number, number[]>(); // 主端点索引 -> 被合并的端点索引
  const used = new Set<number>();
  
  for (let i = 0; i < endpointList.length; i++) {
    if (used.has(i)) continue;
    
    const group = [i];
    used.add(i);
    
    for (let j = i + 1; j < endpointList.length; j++) {
      if (used.has(j)) continue;
      
      const dist = approxDistance(endpointList[i].coord, endpointList[j].coord);
      if (dist < tolerance) {
        group.push(j);
        used.add(j);
      }
    }
    
    if (group.length > 1) {
      merged.set(i, group);
    }
  }
  
  // 应用合并
  for (const [mainIdx, groupIndices] of merged.entries()) {
    // 计算平均位置
    let sumLon = 0, sumLat = 0, sumAlt = 0, count = 0;
    for (const idx of groupIndices) {
      const coord = endpointList[idx].coord;
      sumLon += coord[0];
      sumLat += coord[1];
      sumAlt += coord[2] ?? 0;
      count++;
    }
    const avgCoord = [sumLon / count, sumLat / count, sumAlt / count];
    
    // 更新所有相关端点
    for (const idx of groupIndices) {
      const ep = endpointList[idx];
      for (const ref of ep.indices) {
        const feature = result[ref.featureIdx];
        const coords = feature.geometry.type === 'MultiLineString'
          ? (feature.geometry.coordinates as number[][][])[ref.lineIdx]
          : (feature.geometry.coordinates as number[][]);
        
        if (ref.isStart) {
          coords[0] = [...avgCoord];
        } else {
          coords[coords.length - 1] = [...avgCoord];
        }
        snappedCount++;
      }
    }
  }
  
  return { features: result, snappedCount };
}

/**
 * 深度平滑
 * 修复深度突变问题
 */
function smoothDepthValues(
  coords: number[][],
  threshold: number
): number[][] {
  if (coords.length < 2) return coords;
  
  const result: number[][] = coords.map(c => [...c]);
  
  // 确保所有点都有深度值
  for (let i = 0; i < result.length; i++) {
    if (result[i].length < 3) {
      result[i].push(0);
    }
  }
  
  // 检测和修复深度突变
  for (let i = 1; i < result.length - 1; i++) {
    const prevDepth = result[i - 1][2];
    const currDepth = result[i][2];
    const nextDepth = result[i + 1][2];
    
    const jumpPrev = Math.abs(currDepth - prevDepth);
    const jumpNext = Math.abs(currDepth - nextDepth);
    
    // 如果当前点的深度与前后都有较大差异，进行平滑
    if (jumpPrev > threshold && jumpNext > threshold) {
      result[i][2] = (prevDepth + nextDepth) / 2;
    }
  }
  
  return result;
}

/**
 * 补全缺失属性
 */
function fillAttributes(
  feature: PipelineFeature,
  defaultDiameter: number,
  defaultDepth: number
): { feature: PipelineFeature; fixed: boolean } {
  const props = { ...feature.properties };
  let fixed = false;
  
  // 补全管径
  if (props.diameter === undefined || props.diameter === null || props.diameter <= 0) {
    props.diameter = defaultDiameter;
    fixed = true;
  } else if (typeof props.diameter === 'string') {
    const parsed = parseFloat(props.diameter);
    props.diameter = isNaN(parsed) || parsed <= 0 ? defaultDiameter : parsed;
    fixed = true;
  }
  
  // 补全埋深
  if (props.depth === undefined || props.depth === null) {
    props.depth = defaultDepth;
    fixed = true;
  } else if (typeof props.depth === 'string') {
    const parsed = parseFloat(props.depth);
    props.depth = isNaN(parsed) ? defaultDepth : parsed;
    fixed = true;
  }
  
  // 规范化管线类型
  if (!props.pipeType && props.type) {
    props.pipeType = props.type;
    fixed = true;
  }
  
  // 规范化材质
  if (!props.material && props.mat) {
    props.material = props.mat;
    fixed = true;
  }
  
  return {
    feature: { ...feature, properties: props },
    fixed
  };
}

/**
 * 过滤过短的管线
 */
function filterShortSegments(
  coords: number[][],
  minLength: number
): number[][] | null {
  if (coords.length < 2) return null;
  
  // 计算总长度
  let totalLength = 0;
  for (let i = 1; i < coords.length; i++) {
    totalLength += approxDistance(coords[i - 1], coords[i]);
  }
  
  if (totalLength < minLength) {
    return null;
  }
  
  return coords;
}

/**
 * 预处理单个管线要素
 */
function preprocessFeature(
  feature: PipelineFeature,
  options: Required<PreprocessOptions>
): { feature: PipelineFeature | null; pointsRemoved: number; attrsFixed: boolean } {
  const geom = feature.geometry;
  if (!geom || (geom.type !== 'LineString' && geom.type !== 'MultiLineString')) {
    return { feature: null, pointsRemoved: 0, attrsFixed: false };
  }
  
  let pointsRemoved = 0;
  const lineStrings = geom.type === 'MultiLineString'
    ? (geom.coordinates as number[][][])
    : [geom.coordinates as number[][]];
  
  const processedLines: number[][][] = [];
  
  for (let coords of lineStrings) {
    const originalCount = coords.length;
    
    // 1. 移除重复点和过密点
    coords = simplifyPoints(coords, options.simplifyTolerance);
    
    // 2. 移除角度过小或过大的折点（避免弯头生成问题）
    coords = removeProblematicBends(coords, options.minBendAngle, options.maxBendAngle);
    
    // 3. Douglas-Peucker 简化
    if (coords.length > 3) {
      coords = douglasPeucker(coords, options.simplifyTolerance * 0.5);
    }
    
    // 4. 确保相邻段有足够空间容纳弯头
    coords = ensureElbowSpace(coords, options.minSegmentForElbow);
    
    // 5. 深度平滑
    if (options.smoothDepth) {
      coords = smoothDepthValues(coords, options.depthJumpThreshold);
    }
    
    // 5. 过滤过短管线
    const filtered = filterShortSegments(coords, options.minSegmentLength);
    if (filtered) {
      processedLines.push(filtered);
      pointsRemoved += originalCount - filtered.length;
    } else {
      pointsRemoved += originalCount;
    }
  }
  
  if (processedLines.length === 0) {
    return { feature: null, pointsRemoved, attrsFixed: false };
  }
  
  // 补全属性
  let attrsFixed = false;
  let resultFeature: PipelineFeature = {
    geometry: geom.type === 'MultiLineString' || processedLines.length > 1
      ? { type: 'MultiLineString', coordinates: processedLines }
      : { type: 'LineString', coordinates: processedLines[0] },
    properties: feature.properties
  };
  
  if (options.fillMissingAttrs) {
    const { feature: fixedFeature, fixed } = fillAttributes(
      resultFeature,
      options.defaultDiameter,
      options.defaultDepth
    );
    resultFeature = fixedFeature;
    attrsFixed = fixed;
  }
  
  return { feature: resultFeature, pointsRemoved, attrsFixed };
}

/**
 * 主预处理函数
 * 对管线数据进行全面清洗和优化
 */
export function preprocessPipelines(
  features: PipelineFeature[],
  options: PreprocessOptions = {}
): PreprocessResult {
  // 合并默认选项
  const opts: Required<PreprocessOptions> = {
    simplifyTolerance: options.simplifyTolerance ?? 0.5,
    snapTolerance: options.snapTolerance ?? 1.0,
    minSegmentLength: options.minSegmentLength ?? 0.5,
    minBendAngle: options.minBendAngle ?? 5,
    maxBendAngle: options.maxBendAngle ?? 170,
    minSegmentForElbow: options.minSegmentForElbow ?? 1.0,
    fillMissingAttrs: options.fillMissingAttrs ?? true,
    defaultDiameter: options.defaultDiameter ?? PIPE_DEFAULTS.diameter,
    defaultDepth: options.defaultDepth ?? PIPE_DEFAULTS.depth,
    smoothDepth: options.smoothDepth ?? true,
    depthJumpThreshold: options.depthJumpThreshold ?? 2.0,
  };
  
  const stats = {
    inputCount: features.length,
    outputCount: 0,
    pointsRemoved: 0,
    featuresFiltered: 0,
    endpointsSnapped: 0,
    attrsFixed: 0,
  };
  
  // 第一步：单独处理每个要素
  let processedFeatures: PipelineFeature[] = [];
  
  for (const feature of features) {
    const { feature: processed, pointsRemoved, attrsFixed } = preprocessFeature(feature, opts);
    
    stats.pointsRemoved += pointsRemoved;
    if (attrsFixed) stats.attrsFixed++;
    
    if (processed) {
      processedFeatures.push(processed);
    } else {
      stats.featuresFiltered++;
    }
  }
  
  // 第二步：端点对齐
  if (opts.snapTolerance > 0) {
    const { features: snapped, snappedCount } = snapEndpoints(processedFeatures, opts.snapTolerance);
    processedFeatures = snapped;
    stats.endpointsSnapped = snappedCount;
  }
  
  stats.outputCount = processedFeatures.length;
  
  console.log('[PipelinePreprocessor] 预处理完成:', stats);
  
  return {
    features: processedFeatures,
    stats,
  };
}

/**
 * 诊断管线数据质量问题
 */
export interface DiagnosticResult {
  issues: {
    type: 'short_segment' | 'dense_points' | 'sharp_bend' | 'missing_attr' | 'depth_jump' | 'disconnected';
    featureIndex: number;
    message: string;
    severity: 'warning' | 'error';
  }[];
  summary: {
    totalFeatures: number;
    totalPoints: number;
    avgPointsPerFeature: number;
    minSegmentLength: number;
    maxSegmentLength: number;
    disconnectedEndpoints: number;
  };
}

export function diagnosePipelines(features: PipelineFeature[]): DiagnosticResult {
  const issues: DiagnosticResult['issues'] = [];
  let totalPoints = 0;
  let minSegLen = Infinity;
  let maxSegLen = 0;
  
  // 收集端点用于检测断开
  const endpointMap = new Map<string, number[]>();
  
  features.forEach((feature, idx) => {
    const geom = feature.geometry;
    if (!geom) return;
    
    const lineStrings = geom.type === 'MultiLineString'
      ? (geom.coordinates as number[][][])
      : [geom.coordinates as number[][]];
    
    for (const coords of lineStrings) {
      totalPoints += coords.length;
      
      // 检查密集点
      let denseCount = 0;
      for (let i = 1; i < coords.length; i++) {
        const dist = approxDistance(coords[i - 1], coords[i]);
        minSegLen = Math.min(minSegLen, dist);
        maxSegLen = Math.max(maxSegLen, dist);
        
        if (dist < 0.1) denseCount++;
      }
      if (denseCount > coords.length * 0.3) {
        issues.push({
          type: 'dense_points',
          featureIndex: idx,
          message: `管线 ${idx} 有 ${denseCount} 个过密点（间距<0.1m）`,
          severity: 'warning'
        });
      }
      
      // 检查尖锐折角
      for (let i = 1; i < coords.length - 1; i++) {
        const angle = computeAngle(coords[i - 1], coords[i], coords[i + 1]);
        if (angle > 0 && angle < 3) {
          issues.push({
            type: 'sharp_bend',
            featureIndex: idx,
            message: `管线 ${idx} 在点 ${i} 处有尖锐折角（${angle.toFixed(1)}°）`,
            severity: 'warning'
          });
        }
      }
      
      // 检查深度突变
      for (let i = 1; i < coords.length; i++) {
        if (coords[i].length > 2 && coords[i - 1].length > 2) {
          const depthJump = Math.abs(coords[i][2] - coords[i - 1][2]);
          if (depthJump > 3) {
            issues.push({
              type: 'depth_jump',
              featureIndex: idx,
              message: `管线 ${idx} 在点 ${i} 处深度突变 ${depthJump.toFixed(1)}m`,
              severity: 'warning'
            });
          }
        }
      }
      
      // 收集端点
      const startKey = coords[0].slice(0, 2).map(v => v.toFixed(6)).join('_');
      const endKey = coords[coords.length - 1].slice(0, 2).map(v => v.toFixed(6)).join('_');
      
      if (!endpointMap.has(startKey)) endpointMap.set(startKey, []);
      if (!endpointMap.has(endKey)) endpointMap.set(endKey, []);
      endpointMap.get(startKey)!.push(idx);
      endpointMap.get(endKey)!.push(idx);
    }
    
    // 检查缺失属性
    const props = feature.properties || {};
    if (!props.diameter && !props.width) {
      issues.push({
        type: 'missing_attr',
        featureIndex: idx,
        message: `管线 ${idx} 缺少管径属性`,
        severity: 'warning'
      });
    }
  });
  
  // 统计断开的端点（只被一条管线使用的端点）
  let disconnectedCount = 0;
  for (const [_, indices] of endpointMap.entries()) {
    if (indices.length === 1) {
      disconnectedCount++;
    }
  }
  
  return {
    issues,
    summary: {
      totalFeatures: features.length,
      totalPoints,
      avgPointsPerFeature: features.length > 0 ? totalPoints / features.length : 0,
      minSegmentLength: minSegLen === Infinity ? 0 : minSegLen,
      maxSegmentLength: maxSegLen,
      disconnectedEndpoints: disconnectedCount
    }
  };
}

/**
 * 管道渲染器 - 使用 PipeBuilder 生成空心管道、弯头、接头
 */

import * as THREE from 'three';
import * as Cesium from 'cesium';
import { PIPE_DEFAULTS } from './constants';
import { getPipeMaterial, parsePipeType, parsePipeMaterial } from './PipeMaterials';
import { PipeBuilder, PipeParams, JunctionParams } from './PipeBuilder';

export interface PipelineFeature {
  geometry: {
    type: 'LineString' | 'MultiLineString';
    coordinates: number[][] | number[][][];
  };
  properties?: {
    id?: string;
    pipeType?: string;
    diameter?: number;
    depth?: number;
    material?: string;
    flowDirection?: number;
    [key: string]: any;
  };
}

export interface PipelineRenderOptions {
  /** 场景原点（经度） */
  originLng: number;
  /** 场景原点（纬度） */
  originLat: number;
  /** 全局深度偏移（米） */
  globalDepthOffset?: number;
  /** 全局直径缩放 */
  diameterScale?: number;
  /** 壁厚比例（相对于半径） */
  wallThicknessRatio?: number;
  /** 弯曲半径倍数 */
  bendRadiusMultiplier?: number;
  /** 弯头分段数 */
  bendSegments?: number;
}

/**
 * 将经纬度坐标转换为 ENU 局部坐标
 * 返回 ENU 坐标 (x=East, y=North, z=Up)以配合 makeEnuGroup
 */
function lngLatToLocal(
  lng: number,
  lat: number,
  alt: number,
  originLng: number,
  originLat: number
): THREE.Vector3 {
  const originCartesian = Cesium.Cartesian3.fromDegrees(originLng, originLat, 0);
  const targetCartesian = Cesium.Cartesian3.fromDegrees(lng, lat, alt);

  // 创建局部坐标系（ENU）
  const transform = Cesium.Transforms.eastNorthUpToFixedFrame(originCartesian);
  const inverseTransform = Cesium.Matrix4.inverse(transform, new Cesium.Matrix4());

  // 转换到局部坐标
  const localCartesian = Cesium.Matrix4.multiplyByPoint(
    inverseTransform,
    targetCartesian,
    new Cesium.Cartesian3()
  );

  // 返回 ENU 坐标: x=East, y=North, z=Up
  return new THREE.Vector3(localCartesian.x, localCartesian.y, localCartesian.z);
}

// 全局 PipeBuilder 实例
const pipeBuilder = new PipeBuilder();

/**
 * 从 LineString 坐标创建路径点
 */
function createPathFromCoords(
  coords: number[][],
  depth: number,
  originLng: number,
  originLat: number
): THREE.Vector3[] {
  return coords.map(coord => {
    const lng = coord[0];
    const lat = coord[1];
    // 如果有高程则使用，否则使用深度
    const alt = coord.length > 2 ? coord[2] + depth : depth;
    return lngLatToLocal(lng, lat, alt, originLng, originLat);
  });
}

/**
 * 将圆柱体从 Y 轴旋转到目标方向
 */
function alignCylinderToDirection(mesh: THREE.Mesh, direction: THREE.Vector3) {
  const up = new THREE.Vector3(0, 1, 0);
  const dir = direction.clone().normalize();
  const dot = up.dot(dir);
  
  if (Math.abs(dot) > 0.9999) {
    if (dot > 0) {
      mesh.quaternion.identity();
    } else {
      mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    }
  } else {
    mesh.quaternion.setFromUnitVectors(up, dir);
  }
}

/**
 * 计算弯头参数（弯曲角度和自适应半径）
 */
function computeElbowParams(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  pipeRadius: number,
  bendRadiusMultiplier: number = 2
): { bendAngle: number; R: number; s: number; inDir: THREE.Vector3; outDir: THREE.Vector3 } | null {
  const d1 = new THREE.Vector3().subVectors(p1, p0).normalize();
  const d2 = new THREE.Vector3().subVectors(p2, p1).normalize();

  const dot = THREE.MathUtils.clamp(d1.dot(d2), -1, 1);
  if (dot > 0.999) return null; // 几乎直线

  const bendAngle = Math.acos(dot);
  if (bendAngle < 0.01) return null;

  const L1 = p1.distanceTo(p0);
  const L2 = p2.distanceTo(p1);

  const halfBend = bendAngle / 2;
  const tanHalf = Math.tan(halfBend);
  const maxS = Math.min(L1, L2) * 0.45;
  const maxRByLen = maxS * tanHalf;
  const targetR = pipeRadius * bendRadiusMultiplier;
  const R = Math.max(pipeRadius * 0.8, Math.min(targetR, maxRByLen));
  const s = R / tanHalf;

  return { bendAngle, R, s, inDir: d1, outDir: d2 };
}

/**
 * 渲染单条管道 - 使用 PipeBuilder 生成空心管道和弯头
 */
export function renderPipeline(
  feature: PipelineFeature,
  options: PipelineRenderOptions
): THREE.Object3D | null {
  const props = feature.properties || {};
  const geom = feature.geometry;

  // 解析属性
  const pipeType = parsePipeType(props.pipeType);
  const pipeMaterial = parsePipeMaterial(props.material);
  const diameter = (props.diameter ?? PIPE_DEFAULTS.diameter) * (options.diameterScale ?? 1);
  const depth = (props.depth ?? PIPE_DEFAULTS.depth) + (options.globalDepthOffset ?? 0);
  const radius = diameter / 2;
  const wallThickness = radius * (options.wallThicknessRatio ?? 0.1);
  const bendRadiusMultiplier = options.bendRadiusMultiplier ?? 2;
  const bendSegments = options.bendSegments ?? 12;

  // 获取材质
  const material = getPipeMaterial(pipeType, pipeMaterial);

  // PipeBuilder 参数
  const pipeParams: PipeParams = {
    outerRadius: radius,
    wallThickness,
    radialSegments: PIPE_DEFAULTS.radialSegments,
  };

  // 处理 MultiLineString
  const lineStrings: number[][][] =
    geom.type === 'MultiLineString'
      ? (geom.coordinates as number[][][])
      : [geom.coordinates as number[][]];

  const group = new THREE.Group();
  group.name = props.id ?? 'pipeline';
  group.userData = { ...props, featureType: 'pipeline' };

  for (const coords of lineStrings) {
    if (coords.length < 2) continue;

    // 创建路径点
    const points = createPathFromCoords(coords, depth, options.originLng, options.originLat);
    if (points.length < 2) continue;

    // 分析每个点的类型（端点/直通/弯头）
    interface NodeInfo {
      type: 'endpoint' | 'straight' | 'elbow';
      elbowOffset?: number;
      elbowParams?: { R: number; inDir: THREE.Vector3; outDir: THREE.Vector3 };
    }
    const nodeInfos: NodeInfo[] = points.map((_, i) => {
      if (i === 0 || i === points.length - 1) {
        return { type: 'endpoint' };
      }
      const params = computeElbowParams(points[i - 1], points[i], points[i + 1], radius, bendRadiusMultiplier);
      if (!params) {
        return { type: 'straight' };
      }
      return {
        type: 'elbow',
        elbowOffset: params.s,
        elbowParams: { R: params.R, inDir: params.inDir, outDir: params.outDir }
      };
    });

    // 生成每段直管
    for (let i = 0; i < points.length - 1; i++) {
      const p1 = points[i];
      const p2 = points[i + 1];
      const info1 = nodeInfos[i];
      const info2 = nodeInfos[i + 1];

      const direction = new THREE.Vector3().subVectors(p2, p1).normalize();
      let pipeStart = p1.clone();
      let pipeEnd = p2.clone();

      // 根据节点类型调整管道起点
      if (info1.type === 'elbow' && info1.elbowOffset) {
        pipeStart.add(direction.clone().multiplyScalar(info1.elbowOffset));
      }
      if (info2.type === 'elbow' && info2.elbowOffset) {
        pipeEnd.sub(direction.clone().multiplyScalar(info2.elbowOffset));
      }

      const segLen = pipeStart.distanceTo(pipeEnd);
      if (segLen > 0.01) {
        const pipe = pipeBuilder.createStraightPipe(pipeStart, pipeEnd, pipeParams, material);
        group.add(pipe);
      }
    }

    // 生成弯头
    for (let i = 1; i < points.length - 1; i++) {
      const info = nodeInfos[i];
      if (info.type === 'elbow' && info.elbowParams) {
        const p = info.elbowParams;
        // 弯头入口点
        const elbowStart = points[i].clone().sub(p.inDir.clone().multiplyScalar(info.elbowOffset!));
        const elbow = pipeBuilder.createElbow(
          elbowStart,
          p.inDir,
          p.outDir,
          p.R,
          bendSegments,
          pipeParams,
          material
        );
        group.add(elbow);
      }
    }
  }

  return group.children.length > 0 ? group : null;
}

/**
 * 检测管线交汇点（用于生成三通/四通）
 * 改进：
 * 1. 检测所有顶点（不仅仅是端点）
 * 2. 动态容差：基于管径计算
 * 3. 更准确的方向计算
 */
interface JunctionBranch {
  direction: THREE.Vector3;
  radius: number;
}

interface JunctionData {
  point: THREE.Vector3;
  branches: JunctionBranch[];  // 每个分支的方向和对应管径
  material: THREE.Material;
}

function detectJunctions(
  features: PipelineFeature[],
  options: PipelineRenderOptions
): Map<string, JunctionData> {
  const junctions = new Map<string, JunctionData>();
  
  // 收集所有管线的所有顶点（不仅仅是端点）
  interface VertexInfo {
    point: THREE.Vector3;
    prevPoint: THREE.Vector3 | null;  // 前一个点
    nextPoint: THREE.Vector3 | null;  // 后一个点
    radius: number;
    material: THREE.Material;
    isEndpoint: boolean;  // 是否是端点
  }
  const vertices: VertexInfo[] = [];
  
  for (const feature of features) {
    if (!feature.geometry) continue;
    const geom = feature.geometry;
    if (geom.type !== 'LineString' && geom.type !== 'MultiLineString') continue;
    
    const props = feature.properties || {};
    const pipeType = parsePipeType(props.pipeType);
    const pipeMaterial = parsePipeMaterial(props.material);
    const diameter = props.diameter ?? PIPE_DEFAULTS.diameter;
    const depth = props.depth ?? PIPE_DEFAULTS.depth;
    const radius = diameter / 2;
    const material = getPipeMaterial(pipeType, pipeMaterial);
    
    const lineStrings = geom.type === 'MultiLineString'
      ? (geom.coordinates as number[][][])
      : [geom.coordinates as number[][]];
    
    for (const coords of lineStrings) {
      if (coords.length < 2) continue;
      
      // 转换坐标
      const points = coords.map(c => {
        const alt = c.length > 2 ? c[2] + depth : depth;
        return lngLatToLocal(c[0], c[1], alt, options.originLng, options.originLat);
      });
      
      // 收集所有顶点
      for (let i = 0; i < points.length; i++) {
        vertices.push({
          point: points[i].clone(),
          prevPoint: i > 0 ? points[i - 1].clone() : null,
          nextPoint: i < points.length - 1 ? points[i + 1].clone() : null,
          radius,
          material,
          isEndpoint: i === 0 || i === points.length - 1
        });
      }
    }
  }
  
  // 找出重合的顶点
  const used = new Set<number>();
  for (let i = 0; i < vertices.length; i++) {
    if (used.has(i)) continue;
    
    const v = vertices[i];
    // 动态容差：基于管径，最小 0.5 米，最大 3 米
    const tolerance = Math.max(0.5, Math.min(3, v.radius * 4));
    
    const nearby: VertexInfo[] = [v];
    used.add(i);
    
    for (let j = i + 1; j < vertices.length; j++) {
      if (used.has(j)) continue;
      if (v.point.distanceTo(vertices[j].point) < tolerance) {
        nearby.push(vertices[j]);
        used.add(j);
      }
    }
    
    // 统计连接方向和对应管径
    const branches: JunctionBranch[] = [];
    const center = new THREE.Vector3();
    let refMaterial = nearby[0].material;
    let endpointCount = 0; // 端点数量（用于区分两条管线端点对接 vs 单条折点）
    
    for (const n of nearby) {
      center.add(n.point);
      if (n.isEndpoint) endpointCount++;
    }
    center.divideScalar(nearby.length);
    
    // 收集所有方向和对应管径
    for (const n of nearby) {
      if (n.prevPoint) {
        const dir = new THREE.Vector3().subVectors(n.prevPoint, center).normalize();
        // 检查是否已有相似方向
        const existingIdx = branches.findIndex(b => b.direction.dot(dir) > 0.95);
        if (existingIdx === -1) {
          branches.push({ direction: dir, radius: n.radius });
        } else {
          // 如果已有相似方向，取较大的管径
        	branches[existingIdx].radius = Math.max(branches[existingIdx].radius, n.radius);
        }
      }
      if (n.nextPoint) {
        const dir = new THREE.Vector3().subVectors(n.nextPoint, center).normalize();
        const existingIdx = branches.findIndex(b => b.direction.dot(dir) > 0.95);
        if (existingIdx === -1) {
          branches.push({ direction: dir, radius: n.radius });
        } else {
          branches[existingIdx].radius = Math.max(branches[existingIdx].radius, n.radius);
        }
      }
    }
    
    // 仅当：
    // - 三条及以上方向 -> 三通/四通
    // - 两条方向且至少有两个端点 -> 两条管线端点对接
    const isMultiWay = branches.length >= 3;
    const isTwoWayJoint = branches.length === 2 && endpointCount >= 2;
    
    if (isMultiWay || isTwoWayJoint) {
      const key = `${Math.round(center.x * 10)}_${Math.round(center.y * 10)}_${Math.round(center.z * 10)}`;
      
      junctions.set(key, {
        point: center,
        branches,
        material: refMaterial
      });
      
      const typeLabel = isMultiWay ? (branches.length === 3 ? '三通' : '四通') : '两通端点对接';
      console.log(`[Pipeline] 发现${typeLabel}:`, branches.length, '个方向 于', center.toArray().map(v => v.toFixed(2)));
    }
  }
  
  return junctions;
}

/**
 * 创建带法兰的短管（端口有凸起圆环）
 */
function createFlangedStub(
  position: THREE.Vector3,
  direction: THREE.Vector3,
  radius: number,
  length: number,
  material: THREE.Material
): THREE.Group {
  const stub = new THREE.Group();
  
  // 主管体
  const pipeGeom = new THREE.CylinderGeometry(radius, radius, length, 16);
  const pipe = new THREE.Mesh(pipeGeom, material);
  pipe.castShadow = true;
  pipe.receiveShadow = true;
  stub.add(pipe);
  
  // 法兰圆环（端口凸起）
  const flangeOuterRadius = radius * 1.35;
  const flangeInnerRadius = radius * 0.98;
  const flangeThickness = radius * 0.25;
  
  // 使用 LatheGeometry 创建法兰截面
  const flangeShape = [
    new THREE.Vector2(flangeInnerRadius, -flangeThickness / 2),
    new THREE.Vector2(flangeOuterRadius, -flangeThickness / 2),
    new THREE.Vector2(flangeOuterRadius * 1.02, 0),  // 略微向外鼓出
    new THREE.Vector2(flangeOuterRadius, flangeThickness / 2),
    new THREE.Vector2(flangeInnerRadius, flangeThickness / 2),
  ];
  const flangeGeom = new THREE.LatheGeometry(flangeShape, 16);
  const flange = new THREE.Mesh(flangeGeom, material);
  flange.position.y = length / 2;  // 放在管子末端
  flange.castShadow = true;
  flange.receiveShadow = true;
  stub.add(flange);
  
  // 定位整个 stub
  stub.position.copy(position);
  
  // 旋转对齐方向（处理 Y 轴平行的奇异情况）
  const up = new THREE.Vector3(0, 1, 0);
  const dir = direction.clone().normalize();
  const dot = up.dot(dir);
  
  if (Math.abs(dot) > 0.9999) {
    if (dot > 0) {
      stub.quaternion.identity();
    } else {
      stub.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    }
  } else {
    stub.quaternion.setFromUnitVectors(up, dir);
  }
  
  return stub;
}

/**
 * 创建管件（弯头/三通/四通）
 * 2个分支 = 弯头，3个分支 = 三通，4个分支 = 四通
 */
function createJunction(
  center: THREE.Vector3,
  branches: JunctionBranch[],
  material: THREE.Material
): THREE.Group {
  // 如果只有2个分支，创建弯头
  if (branches.length === 2) {
    return createTwoWayJoint(center, branches, material);
  }
  
  // 3个或以上分支，创建三通/四通
  const group = new THREE.Group();
  group.name = 'junction';
  group.userData = { featureType: 'junction', branchCount: branches.length };
  
  // 取所有分支中最大的管径
  const maxRadius = Math.max(...branches.map(b => b.radius)) * 1.1;
  
  // 创建中心连接体（球体）
  const coreGeom = new THREE.SphereGeometry(maxRadius, 16, 12);
  const core = new THREE.Mesh(coreGeom, material);
  core.position.copy(center);
  core.castShadow = true;
  core.receiveShadow = true;
  group.add(core);
  
  // 为每个分支添加连接短管（从球体延伸出去与管道套合）
  for (const branch of branches) {
    const stubLength = branch.radius * 2;    // 短管长度
    const stubRadius = branch.radius * 1.05; // 略大于管道半径
    
    // 短管从球体表面开始，向外延伸
    // 起点在球体表面
    const stubStart = center.clone().add(branch.direction.clone().multiplyScalar(maxRadius * 0.7));
    // 终点向外
    const stubEnd = stubStart.clone().add(branch.direction.clone().multiplyScalar(stubLength));
    const stubMid = stubStart.clone().add(stubEnd).multiplyScalar(0.5);
    
    // 创建短管（空心）
    const stubGeom = new THREE.CylinderGeometry(stubRadius, stubRadius, stubLength, 16, 1, true);
    const stub = new THREE.Mesh(stubGeom, material);
    stub.position.copy(stubMid);
    alignCylinderToDirection(stub, branch.direction);
    stub.castShadow = true;
    stub.receiveShadow = true;
    group.add(stub);
    
    // 在短管外端添加法兰环（加强环）
    // 法兰环需要垂直于管道方向，用 alignCylinderToDirection 的逻辑
    const flange = createFlange(stubRadius * 0.85, stubRadius * 1.3, stubRadius * 0.2, material);
    flange.position.copy(stubEnd);
    // LatheGeometry 默认围绕 Y 轴，需要旋转使 Y 轴对齐到管道方向
    const up = new THREE.Vector3(0, 1, 0);
    const dir = branch.direction.clone().normalize();
    const dot = up.dot(dir);
    if (Math.abs(dot) > 0.9999) {
      if (dot < 0) {
        flange.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
      }
    } else {
      flange.quaternion.setFromUnitVectors(up, dir);
    }
    group.add(flange);
  }
  
  return group;
}

/**
 * 创建两通接头（弯头）
 */
function createTwoWayJoint(
  center: THREE.Vector3,
  branches: JunctionBranch[],
  material: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'elbow';
  group.userData = { featureType: 'elbow' };
  
  const branch1 = branches[0];
  const branch2 = branches[1];
  const dir1 = branch1.direction;  // 第一根管指向中心的方向
  const dir2 = branch2.direction;  // 第二根管指向中心的方向
  const radius = Math.max(branch1.radius, branch2.radius);
  
  // 计算两方向的夹角
  const dot = dir1.dot(dir2);
  const theta = Math.acos(Math.max(-1, Math.min(1, dot)));  // 夹角
  const bendAngle = Math.PI - theta;  // 弯曲角度
  
  // 弯曲平面的法向量
  const normal = new THREE.Vector3().crossVectors(dir1, dir2);
  
  // 如果几乎共线（弯曲角度 < 10°），用简单圆柱连接
  if (normal.length() < 0.01 || bendAngle < Math.PI / 18) {
    const avgDir = dir1.clone().add(dir2).normalize();
    const stubGeom = new THREE.CylinderGeometry(radius, radius, radius * 2, 12);
    const stub = new THREE.Mesh(stubGeom, material);
    stub.position.copy(center);
    alignCylinderToDirection(stub, avgDir);
    stub.castShadow = true;
    group.add(stub);
    return group;
  }
  normal.normalize();
  
  // 弯曲半径
  const bendRadius = radius * 3;
  
  // 角平分线方向
  const bisector = new THREE.Vector3().addVectors(dir1, dir2).normalize();
  
  // 弧形圆心位置：在角平分线方向，距离 = R / sin(θ/2)
  const halfTheta = theta / 2;
  const centerDist = bendRadius / Math.sin(halfTheta);
  const arcCenter = center.clone().add(bisector.clone().multiplyScalar(centerDist));
  
  // 弧形端点到 center 的距离 = R * cos(θ/2) / sin(θ/2) = R * cot(θ/2)
  const endpointDist = bendRadius / Math.tan(halfTheta);
  
  // 弧形起点和终点
  const arcStart = center.clone().add(dir1.clone().multiplyScalar(endpointDist));
  const arcEnd = center.clone().add(dir2.clone().multiplyScalar(endpointDist));
  
  // 用多段圆柱拟合弧形
  const segments = Math.max(6, Math.ceil(bendAngle / (Math.PI / 12)));  // 每 15° 一段
  const points: THREE.Vector3[] = [];
  
  // 从圆心指向起点的方向
  const startDir = new THREE.Vector3().subVectors(arcStart, arcCenter).normalize();
  
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const angle = t * bendAngle;
    
    // 绕法线旋转
    const rotated = startDir.clone().applyAxisAngle(normal, -angle).multiplyScalar(bendRadius);
    const point = arcCenter.clone().add(rotated);
    points.push(point);
  }
  
  // 用圆柱连接这些点
  for (let i = 0; i < points.length - 1; i++) {
    const pa = points[i];
    const pb = points[i + 1];
    
    const segDir = new THREE.Vector3().subVectors(pb, pa);
    const segLength = segDir.length();
    if (segLength < 0.001) continue;
    segDir.normalize();
    
    const cylinder = new THREE.CylinderGeometry(radius, radius, segLength * 1.02, 12);  // 略长一点避免接缝
    const mesh = new THREE.Mesh(cylinder, material);
    mesh.position.copy(pa).add(pb).multiplyScalar(0.5);
    alignCylinderToDirection(mesh, segDir);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  
  return group;
}

/**
 * 创建法兰圆环
 */
function createFlange(
  innerRadius: number,
  outerRadius: number,
  thickness: number,
  material: THREE.Material
): THREE.Mesh {
  const shape = [
    new THREE.Vector2(innerRadius, -thickness / 2),
    new THREE.Vector2(outerRadius * 0.95, -thickness / 2),
    new THREE.Vector2(outerRadius, -thickness / 4),
    new THREE.Vector2(outerRadius, thickness / 4),
    new THREE.Vector2(outerRadius * 0.95, thickness / 2),
    new THREE.Vector2(innerRadius, thickness / 2),
  ];
  const geom = new THREE.LatheGeometry(shape, 24);
  const mesh = new THREE.Mesh(geom, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * 批量渲染管道
 */
export function renderPipelines(
  features: PipelineFeature[],
  options: PipelineRenderOptions
): THREE.Object3D[] {
  const results: THREE.Object3D[] = [];
  
  // 检测交汇点（三通/四通）
  const junctions = detectJunctions(features, options);
  console.log('[Pipeline] 检测到交汇点:', junctions.size, '个');
  
  // 渲染每条管线
  for (const feature of features) {
    if (!feature.geometry) continue;
    const type = feature.geometry.type;
    if (type !== 'LineString' && type !== 'MultiLineString') continue;

    const obj = renderPipeline(feature, options);
    if (obj) {
      results.push(obj);
    }
  }
  
  // 添加接头/弯头 - 使用 PipeBuilder
  const bendRadiusMultiplier = options.bendRadiusMultiplier ?? 2;
  const bendSegments = options.bendSegments ?? 12;
  
  for (const junction of junctions.values()) {
    const maxRadius = Math.max(...junction.branches.map(b => b.radius));
    const wallThickness = maxRadius * (options.wallThicknessRatio ?? 0.1);
    
    const pipeParams: PipeParams = {
      outerRadius: maxRadius,
      wallThickness,
      radialSegments: PIPE_DEFAULTS.radialSegments,
    };
    
    if (junction.branches.length === 2) {
      // 两通弯头 - 两条管线端点相遇
      const dir1 = junction.branches[0].direction;
      const dir2 = junction.branches[1].direction;
      
      // 检查是否几乎共线（不需要弯头）
      const dot = dir1.dot(dir2);
      if (dot > -0.95) {  // 不是几乎共线，需要弯头
        // 计算弯头参数
        const bendAngle = Math.acos(Math.max(-1, Math.min(1, -dot)));  // 补角
        const bendRadius = maxRadius * bendRadiusMultiplier;
        
        // 弯头入口点：从交汇点沿 dir1 方向向外一点
        // dir1 是指向交汇点的，所以入口方向是 dir1
        const inDir = dir1.clone();
        const outDir = dir2.clone().negate();  // 出口方向是 dir2 的反方向
        
        const elbow = pipeBuilder.createElbow(
          junction.point,
          inDir,
          outDir,
          bendRadius,
          bendSegments,
          pipeParams,
          junction.material
        );
        elbow.userData = { featureType: 'elbow' };
        results.push(elbow);
      }
    } else if (junction.branches.length >= 3) {
      // 三通/四通
      const junctionParams: JunctionParams = {
        sphereRadiusMultiplier: 1.2,
        stubLengthMultiplier: 2,
      };
      
      const directions = junction.branches.map(b => b.direction);
      const junctionObj = pipeBuilder.createJunction(
        junction.point,
        directions,
        pipeParams,
        junctionParams,
        junction.material
      );
      junctionObj.userData = { featureType: 'junction', branchCount: directions.length };
      results.push(junctionObj);
    }
  }

  return results;
}

/**
 * 清理管道对象
 */
export function disposePipeline(obj: THREE.Object3D) {
  obj.traverse(child => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      // 材质由缓存管理，不在此处 dispose
    }
  });
}

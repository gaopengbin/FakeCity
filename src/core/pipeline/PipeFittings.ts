/**
 * 管件生成器 - 程序化生成弯头、三通、变径等管件
 */

import * as THREE from 'three';

/**
 * 计算两个向量之间的夹角（弧度）
 */
export function angleBetweenVectors(v1: THREE.Vector3, v2: THREE.Vector3): number {
  const dot = v1.dot(v2);
  // 防止浮点误差导致 acos 参数超出 [-1, 1]
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}

/**
 * 创建弯头管件
 * @param radius 管道半径
 * @param bendAngle 弯曲角度（弧度），0 = 直管，PI/2 = 90度弯头
 * @param bendRadius 弯曲半径（弯头中心线的曲率半径），默认为管道直径的2倍
 * @param segments 圆环分段数
 * @param radialSegments 径向分段数
 */
export function createElbow(
  radius: number,
  bendAngle: number,
  bendRadius: number = radius * 4,
  segments: number = 16,
  radialSegments: number = 8
): THREE.BufferGeometry {
  // 使用 TorusGeometry 并只取需要的角度部分
  // TorusGeometry(radius, tube, radialSegments, tubularSegments, arc)
  // radius: 圆环主半径（弯曲半径）
  // tube: 管道半径
  const torus = new THREE.TorusGeometry(
    bendRadius,
    radius,
    radialSegments,
    segments,
    bendAngle
  );
  
  return torus;
}

/**
 * 用多段圆柱创建弯头（更可靠的定位）
 * @param p1 前一个点
 * @param p2 当前拐点
 * @param p3 下一个点
 * @param radius 管道半径
 * @param material 材质
 * @param segments 弯头分段数
 * @returns 弯头 Group
 */
export function createElbowSegmented(
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  segments: number = 6
): THREE.Group {
  const group = new THREE.Group();
  
  // 计算两段管道的方向
  const dir1 = new THREE.Vector3().subVectors(p2, p1).normalize();
  const dir2 = new THREE.Vector3().subVectors(p3, p2).normalize();
  
  // 计算弯曲角度
  const angle = angleBetweenVectors(dir1, dir2);
  const bendAngle = Math.PI - angle;
  
  // 弯曲半径
  const bendRadius = radius * 2.5;
  
  // 计算弯曲平面的法向量
  const normal = new THREE.Vector3().crossVectors(dir1, dir2);
  if (normal.length() < 0.001) {
    // 几乎共线，返回空 group
    return group;
  }
  normal.normalize();
  
  // 计算弯头圆心位置（在拐点内侧）
  // 圆心在拐点沿角平分线的内侧方向
  const bisector = new THREE.Vector3().addVectors(dir1, dir2).normalize().negate();
  const center = p2.clone().add(bisector.clone().multiplyScalar(bendRadius / Math.cos(bendAngle / 2)));
  
  // 生成弯头上的点
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const currentAngle = -bendAngle / 2 + t * bendAngle;
    
    // 在弯曲平面上旋转
    const rotAxis = normal;
    const rotatedDir = dir1.clone().applyAxisAngle(rotAxis, -currentAngle - bendAngle / 2 + Math.PI);
    const point = center.clone().add(rotatedDir.multiplyScalar(bendRadius));
    points.push(point);
  }
  
  // 用圆柱连接这些点
  for (let i = 0; i < points.length - 1; i++) {
    const pa = points[i];
    const pb = points[i + 1];
    
    const segDir = new THREE.Vector3().subVectors(pb, pa);
    const segLength = segDir.length();
    segDir.normalize();
    
    const cylinder = new THREE.CylinderGeometry(radius, radius, segLength, 8);
    const mesh = new THREE.Mesh(cylinder, material);
    
    // 定位到中点
    mesh.position.copy(pa).add(pb).multiplyScalar(0.5);
    
    // 旋转对齐（处理 Y 轴平行的奇异情况）
    const up = new THREE.Vector3(0, 1, 0);
    const dot = up.dot(segDir);
    if (Math.abs(dot) > 0.9999) {
      if (dot > 0) {
        mesh.quaternion.identity();
      } else {
        mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
      }
    } else {
      mesh.quaternion.setFromUnitVectors(up, segDir);
    }
    
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    
    // 在连接处添加小球
    if (i > 0) {
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 1.02, 6, 4),
        material
      );
      sphere.position.copy(pa);
      group.add(sphere);
    }
  }
  
  return group;
}

/**
 * 创建三通管件（T形接头）
 * @param radius 管道半径
 * @param material 材质
 */
export function createTee(
  radius: number,
  material: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  const length = radius * 4;
  
  // 主管（水平）
  const mainPipe = new THREE.CylinderGeometry(radius, radius, length * 2, 8);
  const mainMesh = new THREE.Mesh(mainPipe, material);
  mainMesh.rotation.z = Math.PI / 2; // 水平放置
  group.add(mainMesh);
  
  // 支管（垂直向上）
  const branchPipe = new THREE.CylinderGeometry(radius, radius, length, 8);
  const branchMesh = new THREE.Mesh(branchPipe, material);
  branchMesh.position.y = length / 2;
  group.add(branchMesh);
  
  // 中心球形连接
  const sphere = new THREE.SphereGeometry(radius * 1.1, 8, 6);
  const sphereMesh = new THREE.Mesh(sphere, material);
  group.add(sphereMesh);
  
  return group;
}

/**
 * 创建四通管件（十字接头）
 * @param radius 管道半径
 * @param material 材质
 */
export function createCross(
  radius: number,
  material: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  const length = radius * 4;
  
  // 水平主管
  const mainPipe = new THREE.CylinderGeometry(radius, radius, length * 2, 8);
  const mainMesh = new THREE.Mesh(mainPipe, material);
  mainMesh.rotation.z = Math.PI / 2;
  group.add(mainMesh);
  
  // 垂直管
  const vertPipe = new THREE.CylinderGeometry(radius, radius, length * 2, 8);
  const vertMesh = new THREE.Mesh(vertPipe, material);
  group.add(vertMesh);
  
  // 中心球形连接
  const sphere = new THREE.SphereGeometry(radius * 1.1, 8, 6);
  const sphereMesh = new THREE.Mesh(sphere, material);
  group.add(sphereMesh);
  
  return group;
}

/**
 * 创建变径管件（大小头）
 * @param radius1 入口半径
 * @param radius2 出口半径
 * @param length 变径段长度
 * @param material 材质
 */
export function createReducer(
  radius1: number,
  radius2: number,
  length: number,
  material: THREE.Material
): THREE.Mesh {
  const geometry = new THREE.CylinderGeometry(radius2, radius1, length, 8);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

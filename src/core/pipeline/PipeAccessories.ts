/**
 * 管线附属物生成器 - 阀门、检查井、泵站等
 */

import * as THREE from 'three';

/**
 * 创建闸阀模型
 * @param radius 管道半径
 * @param material 材质（可选，默认红色）
 */
export function createGateValve(
  radius: number,
  material?: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  
  const valveMat = material || new THREE.MeshStandardMaterial({
    color: 0xcc3333,
    metalness: 0.7,
    roughness: 0.3,
  });
  
  const bodyHeight = radius * 3;
  const bodyRadius = radius * 1.5;
  
  // 阀体（主体圆柱）
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(bodyRadius, bodyRadius, bodyHeight, 16),
    valveMat
  );
  group.add(body);
  
  // 阀杆（向上伸出的细杆）
  const stemHeight = radius * 4;
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, stemHeight, 8),
    valveMat
  );
  stem.position.y = bodyHeight / 2 + stemHeight / 2;
  group.add(stem);
  
  // 手轮（圆环）
  const handwheel = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 1.2, radius * 0.15, 8, 16),
    valveMat
  );
  handwheel.position.y = bodyHeight / 2 + stemHeight;
  handwheel.rotation.x = Math.PI / 2;
  group.add(handwheel);
  
  // 手轮辐条
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.1, radius * 0.1, radius * 2.4, 6),
      valveMat
    );
    spoke.position.y = handwheel.position.y;
    spoke.rotation.x = Math.PI / 2;
    spoke.rotation.z = (i * Math.PI) / 2;
    group.add(spoke);
  }
  
  // 两侧连接法兰
  const flangeRadius = radius * 1.8;
  const flangeThickness = radius * 0.3;
  
  const flange1 = new THREE.Mesh(
    new THREE.CylinderGeometry(flangeRadius, flangeRadius, flangeThickness, 16),
    valveMat
  );
  flange1.rotation.x = Math.PI / 2;
  flange1.position.z = bodyRadius;
  group.add(flange1);
  
  const flange2 = flange1.clone();
  flange2.position.z = -bodyRadius;
  group.add(flange2);
  
  group.userData = { type: 'valve', subType: 'gate' };
  return group;
}

/**
 * 创建球阀模型
 */
export function createBallValve(
  radius: number,
  material?: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  
  const valveMat = material || new THREE.MeshStandardMaterial({
    color: 0x3366cc,
    metalness: 0.7,
    roughness: 0.3,
  });
  
  // 球形阀体
  const bodyRadius = radius * 2;
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(bodyRadius, 16, 12),
    valveMat
  );
  group.add(body);
  
  // 操作手柄
  const handleLength = radius * 4;
  const handle = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 0.4, handleLength, radius * 0.3),
    valveMat
  );
  handle.position.y = bodyRadius + handleLength / 2 - radius;
  group.add(handle);
  
  // 两侧连接短管
  const pipeLength = radius * 2;
  const pipe1 = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, pipeLength, 12),
    valveMat
  );
  pipe1.rotation.x = Math.PI / 2;
  pipe1.position.z = bodyRadius + pipeLength / 2 - radius * 0.5;
  group.add(pipe1);
  
  const pipe2 = pipe1.clone();
  pipe2.position.z = -(bodyRadius + pipeLength / 2 - radius * 0.5);
  group.add(pipe2);
  
  group.userData = { type: 'valve', subType: 'ball' };
  return group;
}

/**
 * 创建蝶阀模型
 */
export function createButterflyValve(
  radius: number,
  material?: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  
  const valveMat = material || new THREE.MeshStandardMaterial({
    color: 0x33cc66,
    metalness: 0.6,
    roughness: 0.4,
  });
  
  // 薄圆盘阀体
  const bodyRadius = radius * 2;
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(bodyRadius, bodyRadius, radius * 0.8, 16),
    valveMat
  );
  body.rotation.x = Math.PI / 2;
  group.add(body);
  
  // 阀杆
  const stemHeight = radius * 3;
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, stemHeight, 8),
    valveMat
  );
  stem.position.y = stemHeight / 2;
  group.add(stem);
  
  // 操作手柄
  const handleLength = radius * 3;
  const handle = new THREE.Mesh(
    new THREE.BoxGeometry(handleLength, radius * 0.3, radius * 0.4),
    valveMat
  );
  handle.position.y = stemHeight;
  group.add(handle);
  
  group.userData = { type: 'valve', subType: 'butterfly' };
  return group;
}

/**
 * 生成井盖文字纹理
 */
function createManholeTextTexture(text: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  
  // 背景 - 深灰色井盖
  ctx.fillStyle = '#333333';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.fill();
  
  // 同心圆纹理
  ctx.strokeStyle = '#444444';
  ctx.lineWidth = 2;
  for (let r = 30; r < size / 2 - 10; r += 20) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  
  // 文字
  ctx.fillStyle = '#666666';
  ctx.font = 'bold 80px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, size / 2, size / 2);
  
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

/**
 * 创建检查井/窘井模型
 * @param label 井盖文字（如 "污", "雨", "电", "电信", "燃气"）
 */
export function createManhole(
  radius: number = 0.5,
  depth: number = 2,
  label?: string,
  material?: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  
  const wellMat = material || new THREE.MeshStandardMaterial({
    color: 0x555555,
    metalness: 0.3,
    roughness: 0.8,
  });
  
  const wellRadius = radius * 2;
  const outerRadius = wellRadius;
  const innerRadius = wellRadius * 0.85;
  
  // 井筒（空心圆柱）
  const wellShape = new THREE.Shape();
  wellShape.absarc(0, 0, outerRadius, 0, Math.PI * 2, false);
  const holePath = new THREE.Path();
  holePath.absarc(0, 0, innerRadius, 0, Math.PI * 2, true);
  wellShape.holes.push(holePath);
  
  const wellGeom = new THREE.ExtrudeGeometry(wellShape, {
    depth: depth,
    bevelEnabled: false,
  });
  const well = new THREE.Mesh(wellGeom, wellMat);
  well.rotation.x = -Math.PI / 2;
  well.position.y = -depth;
  group.add(well);
  
  // 井盖 - 带文字纹理
  const coverThickness = 0.1;
  const actualLabel = label || ['污', '雨', '电', '电信', '燃气', '给水'][Math.floor(Math.random() * 6)];
  const coverTexture = createManholeTextTexture(actualLabel);
  
  const coverMat = new THREE.MeshStandardMaterial({
    map: coverTexture,
    metalness: 0.5,
    roughness: 0.6,
  });
  
  const cover = new THREE.Mesh(
    new THREE.CylinderGeometry(outerRadius * 1.1, outerRadius * 1.1, coverThickness, 24),
    coverMat
  );
  cover.position.y = coverThickness / 2;
  group.add(cover);
  
  group.userData = { type: 'manhole', label: actualLabel };
  return group;
}

/**
 * 创建消防栓模型
 */
export function createFireHydrant(
  material?: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  
  const hydrantMat = material || new THREE.MeshStandardMaterial({
    color: 0xff0000,
    metalness: 0.5,
    roughness: 0.4,
  });
  
  // 主体
  const bodyHeight = 0.8;
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.15, bodyHeight, 12),
    hydrantMat
  );
  body.position.y = bodyHeight / 2;
  group.add(body);
  
  // 顶盖
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    hydrantMat
  );
  cap.position.y = bodyHeight;
  group.add(cap);
  
  // 出水口（两侧）
  const outletRadius = 0.06;
  const outlet1 = new THREE.Mesh(
    new THREE.CylinderGeometry(outletRadius, outletRadius, 0.15, 8),
    hydrantMat
  );
  outlet1.rotation.z = Math.PI / 2;
  outlet1.position.set(0.18, bodyHeight * 0.7, 0);
  group.add(outlet1);
  
  const outlet2 = outlet1.clone();
  outlet2.position.x = -0.18;
  group.add(outlet2);
  
  // 底座
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.2, 0.1, 12),
    hydrantMat
  );
  base.position.y = 0.05;
  group.add(base);
  
  group.userData = { type: 'hydrant' };
  return group;
}

/**
 * 创建流量计模型
 */
export function createFlowMeter(
  radius: number,
  material?: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  
  const meterMat = material || new THREE.MeshStandardMaterial({
    color: 0x666699,
    metalness: 0.6,
    roughness: 0.4,
  });
  
  // 主体（扁圆柱）
  const bodyRadius = radius * 2.5;
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(bodyRadius, bodyRadius, radius * 2, 16),
    meterMat
  );
  group.add(body);
  
  // 显示屏
  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x111111,
    metalness: 0.9,
    roughness: 0.1,
  });
  const screen = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 2, radius * 1.2, 0.1),
    screenMat
  );
  screen.position.set(0, radius * 1.5, bodyRadius);
  group.add(screen);
  
  // 两侧连接
  const pipe1 = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, radius * 2, 12),
    meterMat
  );
  pipe1.rotation.x = Math.PI / 2;
  pipe1.position.z = bodyRadius + radius;
  group.add(pipe1);
  
  const pipe2 = pipe1.clone();
  pipe2.position.z = -(bodyRadius + radius);
  group.add(pipe2);
  
  group.userData = { type: 'flowmeter' };
  return group;
}

/**
 * 创建路灯模型
 */
export function createStreetLamp(
  height: number = 6,
  material?: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  
  const poleMat = material || new THREE.MeshStandardMaterial({
    color: 0x444444,
    metalness: 0.7,
    roughness: 0.3,
  });
  
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xffffee,
    emissive: 0xffffaa,
    emissiveIntensity: 0.5,
    metalness: 0.3,
    roughness: 0.2,
  });
  
  // 底座
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.25, 0.3, 8),
    poleMat
  );
  base.position.y = 0.15;
  group.add(base);
  
  // 灯杆 - 下粗上细
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.1, height - 0.3, 8),
    poleMat
  );
  pole.position.y = 0.3 + (height - 0.3) / 2;
  group.add(pole);
  
  // 悬臂
  const armLength = 1.5;
  const arm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.04, armLength, 6),
    poleMat
  );
  arm.rotation.z = Math.PI / 2;
  arm.position.set(armLength / 2, height, 0);
  group.add(arm);
  
  // 弯曲连接处
  const curve = new THREE.Mesh(
    new THREE.TorusGeometry(0.2, 0.04, 8, 8, Math.PI / 2),
    poleMat
  );
  curve.rotation.x = Math.PI / 2;
  curve.rotation.z = -Math.PI / 2;
  curve.position.set(0, height - 0.2, 0);
  group.add(curve);
  
  // 灯罩
  const lampShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.25, 0.3, 8),
    poleMat
  );
  lampShade.position.set(armLength, height - 0.15, 0);
  group.add(lampShade);
  
  // 灯泡（发光）
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 12, 8),
    lampMat
  );
  bulb.position.set(armLength, height - 0.35, 0);
  group.add(bulb);
  
  // 添加点光源
  const light = new THREE.PointLight(0xffffcc, 1, 15, 2);
  light.position.set(armLength, height - 0.4, 0);
  group.add(light);
  
  group.userData = { type: 'streetlamp' };
  return group;
}

/**
 * 创建电力箱/变压器箱模型
 */
export function createElectricalBox(
  material?: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  
  const boxMat = material || new THREE.MeshStandardMaterial({
    color: 0x336633,
    metalness: 0.4,
    roughness: 0.6,
  });
  
  // 主体
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 1.2, 0.4),
    boxMat
  );
  body.position.y = 0.6;
  group.add(body);
  
  // 门板纹理
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x2a552a,
    metalness: 0.5,
    roughness: 0.5,
  });
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 0.9, 0.02),
    doorMat
  );
  door.position.set(0, 0.55, 0.21);
  group.add(door);
  
  // 门把手
  const handle = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.15, 0.03),
    new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8 })
  );
  handle.position.set(0.2, 0.55, 0.23);
  group.add(handle);
  
  // 通风口
  for (let i = 0; i < 3; i++) {
    const vent = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.03, 0.02),
      new THREE.MeshStandardMaterial({ color: 0x111111 })
    );
    vent.position.set(0, 1.0 + i * 0.05, 0.21);
    group.add(vent);
  }
  
  // 底座
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(0.9, 0.1, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x555555 })
  );
  base.position.y = 0.05;
  group.add(base);
  
  group.userData = { type: 'electrical_box' };
  return group;
}

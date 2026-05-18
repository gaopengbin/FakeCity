import * as THREE from 'three';

export interface PipeParams {
  outerRadius: number;
  wallThickness: number;
  radialSegments: number;
}

export interface JunctionParams {
  sphereRadiusMultiplier: number;
  stubLengthMultiplier: number;
}

/**
 * 管道构建器
 * 负责创建各种管道几何体
 */
export class PipeBuilder {
  private defaultMaterial: THREE.MeshStandardMaterial;

  constructor() {
    this.defaultMaterial = new THREE.MeshStandardMaterial({
      color: 0xf5f5f5,
      metalness: 0.0,
      roughness: 0.4,
      side: THREE.DoubleSide,
    });
  }

  /**
   * 获取材质（优先使用传入的，否则用默认）
   */
  private getMaterial(material?: THREE.Material): THREE.Material {
    return material ?? this.defaultMaterial;
  }

  /**
   * 创建直管段
   */
  createStraightPipe(
    start: THREE.Vector3,
    end: THREE.Vector3,
    params: PipeParams,
    material?: THREE.Material
  ): THREE.Group {
    const group = new THREE.Group();
    group.name = 'straight-pipe';
    const mat = this.getMaterial(material);

    const direction = new THREE.Vector3().subVectors(end, start);
    const length = direction.length();
    direction.normalize();

    // 外管壁（空心圆柱）
    const outerGeom = new THREE.CylinderGeometry(
      params.outerRadius,
      params.outerRadius,
      length,
      params.radialSegments,
      1,
      true  // openEnded
    );
    const outerMesh = new THREE.Mesh(outerGeom, mat);
    outerMesh.castShadow = true;
    outerMesh.receiveShadow = true;

    // 内管壁（如果有壁厚）
    const innerRadius = params.outerRadius - params.wallThickness;
    if (innerRadius > 0) {
      const innerGeom = new THREE.CylinderGeometry(
        innerRadius,
        innerRadius,
        length,
        params.radialSegments,
        1,
        true
      );
      const innerMesh = new THREE.Mesh(innerGeom, mat);
      group.add(innerMesh);

      // 两端的环形端面
      const ringGeom = new THREE.RingGeometry(
        innerRadius,
        params.outerRadius,
        params.radialSegments
      );
      
      // 起始端面
      const startRing = new THREE.Mesh(ringGeom, mat);
      startRing.position.y = -length / 2;
      startRing.rotation.x = Math.PI / 2;
      group.add(startRing);

      // 末端端面
      const endRing = new THREE.Mesh(ringGeom.clone(), mat);
      endRing.position.y = length / 2;
      endRing.rotation.x = -Math.PI / 2;
      group.add(endRing);
    }

    group.add(outerMesh);

    // 定位和旋转
    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    group.position.copy(mid);
    this.alignToDirection(group, direction);

    return group;
  }

  /**
   * 创建弯头
   * @param center 弯头中心点（弧线圆心在此基础上偏移）
   * @param inDirection 入口管道方向（单位向量，指向弯头）
   * @param outDirection 出口管道方向（单位向量，从弯头指出）
   * @param bendRadius 弯曲半径
   * @param segments 分段数
   * @param params 管道参数
   */
  createElbow(
    center: THREE.Vector3,
    inDirection: THREE.Vector3,
    outDirection: THREE.Vector3,
    bendRadius: number,
    segments: number,
    params: PipeParams,
    material?: THREE.Material
  ): THREE.Group {
    const group = new THREE.Group();
    group.name = 'elbow';
    const mat = this.getMaterial(material);

    const inDir = inDirection.clone().normalize();
    const outDir = outDirection.clone().normalize();
    
    // 计算弯曲角度（入口和出口方向之间的夹角）
    const bendAngle = Math.acos(Math.max(-1, Math.min(1, inDir.dot(outDir))));
    
    // 弯曲平面的法向量（垂直于入口和出口方向）
    const normal = new THREE.Vector3().crossVectors(inDir, outDir).normalize();
    
    // 弯曲的内侧方向（指向弧心，垂直于入口方向，在弯曲平面内）
    const inward = new THREE.Vector3().crossVectors(normal, inDir).normalize();
    
    // 弧线圆心位置
    const arcCenter = center.clone().add(inward.clone().multiplyScalar(bendRadius));
    
    // 使用 TubeGeometry + CatmullRomCurve3 来创建弯管
    // 生成弧线上的点
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const angle = t * bendAngle;
      
      // 从圆心出发，旋转得到弧线上的点
      const radiusVec = inward.clone().negate().multiplyScalar(bendRadius);
      radiusVec.applyAxisAngle(normal, angle);
      const point = arcCenter.clone().add(radiusVec);
      points.push(point);
    }
    
    // 创建曲线
    const curve = new THREE.CatmullRomCurve3(points);
    
    // 外管壁
    const outerGeom = new THREE.TubeGeometry(
      curve,
      segments,
      params.outerRadius,
      params.radialSegments,
      false  // 不闭合
    );
    const outerMesh = new THREE.Mesh(outerGeom, mat);
    outerMesh.castShadow = true;
    outerMesh.receiveShadow = true;
    group.add(outerMesh);
    
    // 内管壁
    const innerRadius = params.outerRadius - params.wallThickness;
    if (innerRadius > 0) {
      const innerGeom = new THREE.TubeGeometry(
        curve,
        segments,
        innerRadius,
        params.radialSegments,
        false
      );
      const innerMesh = new THREE.Mesh(innerGeom, mat);
      group.add(innerMesh);
    }

    return group;
  }

  /**
   * 创建接头（三通、四通等）- 整体式设计
   */
  createJunction(
    center: THREE.Vector3,
    directions: THREE.Vector3[],
    pipeParams: PipeParams,
    junctionParams: JunctionParams,
    material?: THREE.Material
  ): THREE.Group {
    const group = new THREE.Group();
    group.name = `junction-${directions.length}way`;
    const mat = this.getMaterial(material);

    const pipeRadius = pipeParams.outerRadius;
    // 接头的大小基于管径
    const junctionRadius = pipeRadius * junctionParams.sphereRadiusMultiplier;
    const stubLength = pipeRadius * junctionParams.stubLengthMultiplier;
    const totalLength = junctionRadius + stubLength;
    
    // 为每个方向创建管段（从中心向外延伸）
    for (const dir of directions) {
      const normalizedDir = dir.clone().normalize();
      
      // 创建管段（比普通管道略粗，方便套接）
      const stubRadius = pipeRadius * 1.15;
      const geom = new THREE.CylinderGeometry(
        stubRadius,
        stubRadius,
        totalLength,
        pipeParams.radialSegments,
        1,
        false
      );
      
      const mesh = new THREE.Mesh(geom, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      
      // 定位：中点在 center 和 stubEnd 之间
      const mid = center.clone().add(normalizedDir.clone().multiplyScalar(totalLength / 2));
      mesh.position.copy(mid);
      this.alignToDirection(mesh, normalizedDir);
      group.add(mesh);
      
      // 在末端添加法兰环
      const flangePos = center.clone().add(normalizedDir.clone().multiplyScalar(totalLength));
      const flange = this.createFlange(flangePos, normalizedDir, pipeRadius, mat);
      group.add(flange);
    }
    
    // 中心球体覆盖接缝（提高精度）
    const sphereGeom = new THREE.SphereGeometry(pipeRadius * 1.15, 32, 24);
    const sphereMesh = new THREE.Mesh(sphereGeom, mat);
    sphereMesh.position.copy(center);
    sphereMesh.castShadow = true;
    sphereMesh.receiveShadow = true;
    group.add(sphereMesh);

    return group;
  }

  /**
   * 创建法兰环（扁平圆环柱）
   */
  private createFlange(
    position: THREE.Vector3,
    direction: THREE.Vector3,
    pipeRadius: number,
    material: THREE.Material
  ): THREE.Group {
    const group = new THREE.Group();
    const innerRadius = pipeRadius * 1.15;
    const outerRadius = pipeRadius * 1.25;
    const thickness = pipeRadius * 0.15;

    // 前端面
    const ringGeom = new THREE.RingGeometry(innerRadius, outerRadius, 32);
    const frontRing = new THREE.Mesh(ringGeom, material);
    frontRing.position.y = thickness / 2;
    frontRing.rotation.x = -Math.PI / 2;
    group.add(frontRing);
    
    // 后端面
    const backRing = new THREE.Mesh(ringGeom.clone(), material);
    backRing.position.y = -thickness / 2;
    backRing.rotation.x = Math.PI / 2;
    group.add(backRing);
    
    // 外壁
    const outerWallGeom = new THREE.CylinderGeometry(
      outerRadius, outerRadius, thickness, 32, 1, true
    );
    const outerWall = new THREE.Mesh(outerWallGeom, material);
    group.add(outerWall);
    
    // 内壁
    const innerWallGeom = new THREE.CylinderGeometry(
      innerRadius, innerRadius, thickness, 32, 1, true
    );
    const innerWall = new THREE.Mesh(innerWallGeom, material);
    group.add(innerWall);
    
    group.position.copy(position);
    this.alignToDirection(group, direction);

    return group;
  }

  /**
   * 将对象从默认 Y 轴方向旋转到目标方向
   */
  private alignToDirection(obj: THREE.Object3D, direction: THREE.Vector3) {
    const up = new THREE.Vector3(0, 1, 0);
    const dir = direction.clone().normalize();
    const dot = up.dot(dir);

    if (Math.abs(dot) > 0.9999) {
      // 平行于 Y 轴
      if (dot < 0) {
        obj.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
      }
      // dot > 0 时不需要旋转
    } else {
      obj.quaternion.setFromUnitVectors(up, dir);
    }
  }
}

import * as Cesium from 'cesium';
import * as THREE from 'three';

export interface FirstPersonOptions {
  moveSpeed?: number;      // 移动速度 (米/秒)
  lookSpeed?: number;      // 鼠标灵敏度
  eyeHeight?: number;      // 眼睛高度 (米)
  sprintMultiplier?: number; // 加速倍数
}

/**
 * 第一人称漫游控制器
 * 支持 WASD 移动、鼠标看向、Shift 加速
 */
export class FirstPersonController {
  private viewer: Cesium.Viewer;
  private threeCamera: THREE.PerspectiveCamera;
  private canvas: HTMLCanvasElement;
  
  // 配置
  moveSpeed = 5;           // 米/秒
  lookSpeed = 0.002;       // 鼠标灵敏度
  eyeHeight = 5;           // 眼睛高度（调高以避免场景分离）
  sprintMultiplier = 3;    // Shift加速倍数
  
  // 状态
  private _enabled = false;
  private _keys: Record<string, boolean> = {};
  private _yaw = 0;        // 水平旋转 (弧度)
  private _pitch = 0;      // 垂直旋转 (弧度)
  private _position: Cesium.Cartesian3 | null = null;
  
  // 事件处理器引用（用于移除）
  private _boundKeyDown: (e: KeyboardEvent) => void;
  private _boundKeyUp: (e: KeyboardEvent) => void;
  private _boundMouseMove: (e: MouseEvent) => void;
  private _boundMouseDown: (e: MouseEvent) => void;
  private _boundPointerLockChange: () => void;
  
  // 动画
  private _animationId: number | null = null;
  private _lastTime = 0;
  
  // 鼠标控制
  private _skipMouseMoveCount = 0;  // 跳过的鼠标移动次数（用于避免指针锁定时的跳变）
  private readonly SKIP_MOUSE_EVENTS = 3;  // 指针锁定后跳过的事件数
  private readonly MAX_MOUSE_MOVEMENT = 50;  // 最大鼠标移动量（像素）
  
  // 回调
  onEnter?: () => void;
  onExit?: () => void;
  
  constructor(
    viewer: Cesium.Viewer,
    threeCamera: THREE.PerspectiveCamera,
    options: FirstPersonOptions = {}
  ) {
    this.viewer = viewer;
    this.threeCamera = threeCamera;
    // 使用 scene.canvas 而不是 viewer.canvas，因为前者才是实际的 WebGL canvas
    this.canvas = viewer.scene.canvas as HTMLCanvasElement;
    
    if (options.moveSpeed !== undefined) this.moveSpeed = options.moveSpeed;
    if (options.lookSpeed !== undefined) this.lookSpeed = options.lookSpeed;
    if (options.eyeHeight !== undefined) this.eyeHeight = options.eyeHeight;
    if (options.sprintMultiplier !== undefined) this.sprintMultiplier = options.sprintMultiplier;
    
    // 绑定事件处理器
    this._boundKeyDown = this._onKeyDown.bind(this);
    this._boundKeyUp = this._onKeyUp.bind(this);
    this._boundMouseMove = this._onMouseMove.bind(this);
    this._boundMouseDown = this._onMouseDown.bind(this);
    this._boundPointerLockChange = this._onPointerLockChange.bind(this);
  }
  
  get enabled() {
    return this._enabled;
  }
  
  /**
   * 进入第一人称模式
   * @param transition 是否平滑过渡（默认 true）
   * @param duration 过渡时间（秒，默认 1.5）
   */
  enter(transition: boolean = true, duration: number = 1.5) {
    if (this._enabled) return;
    
    // 获取当前相机位置
    const camPos = this.viewer.camera.positionCartographic;
    // 目标高度为地面 + 眼睛高度
    const groundHeight = this.viewer.scene.globe.getHeight(camPos) ?? 0;
    const targetHeight = groundHeight + this.eyeHeight;
    
    // 目标位置
    const targetPosition = Cesium.Cartesian3.fromRadians(
      camPos.longitude,
      camPos.latitude,
      targetHeight
    );
    
    // 获取当前朝向，保持 heading，pitch 设为 0（平视）
    const heading = this.viewer.camera.heading;
    const targetPitch = 0; // 平行于地面
    
    if (transition) {
      // 平滑过渡到漫游视角
      this.viewer.camera.flyTo({
        destination: targetPosition,
        orientation: {
          heading: heading,
          pitch: targetPitch,
          roll: 0,
        },
        duration: duration,
        complete: () => {
          this._startFirstPersonMode(targetPosition, heading, targetPitch);
        },
        cancel: () => {
          // 用户取消了过渡，不进入漫游模式
        },
      });
    } else {
      // 直接进入，无过渡
      this._startFirstPersonMode(targetPosition, heading, targetPitch);
    }
  }
  
  /**
   * 实际启动第一人称模式
   */
  private _startFirstPersonMode(position: Cesium.Cartesian3, heading: number, pitch: number) {
    this._enabled = true;
    this._position = position;
    this._yaw = heading;
    this._pitch = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, pitch));
    
    // 禁用 Cesium 默认相机控制
    this.viewer.scene.screenSpaceCameraController.enableRotate = false;
    this.viewer.scene.screenSpaceCameraController.enableTranslate = false;
    this.viewer.scene.screenSpaceCameraController.enableZoom = false;
    this.viewer.scene.screenSpaceCameraController.enableTilt = false;
    this.viewer.scene.screenSpaceCameraController.enableLook = false;
    
    // 添加事件监听
    document.addEventListener('keydown', this._boundKeyDown);
    document.addEventListener('keyup', this._boundKeyUp);
    this.canvas.addEventListener('click', this._boundMouseDown);
    document.addEventListener('mousemove', this._boundMouseMove);
    document.addEventListener('pointerlockchange', this._boundPointerLockChange);
    
    // 开始更新循环
    this._lastTime = performance.now();
    this._animate();
    
    this.onEnter?.();
  }
  
  /**
   * 退出第一人称模式
   */
  exit() {
    if (!this._enabled) return;
    this._enabled = false;
    
    // 恢复 Cesium 相机控制
    this.viewer.scene.screenSpaceCameraController.enableRotate = true;
    this.viewer.scene.screenSpaceCameraController.enableTranslate = true;
    this.viewer.scene.screenSpaceCameraController.enableZoom = true;
    this.viewer.scene.screenSpaceCameraController.enableTilt = true;
    this.viewer.scene.screenSpaceCameraController.enableLook = true;
    
    // 移除事件监听
    document.removeEventListener('keydown', this._boundKeyDown);
    document.removeEventListener('keyup', this._boundKeyUp);
    this.canvas.removeEventListener('click', this._boundMouseDown);
    document.removeEventListener('mousemove', this._boundMouseMove);
    document.removeEventListener('pointerlockchange', this._boundPointerLockChange);
    
    // 退出指针锁定
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
    
    // 停止动画
    if (this._animationId !== null) {
      cancelAnimationFrame(this._animationId);
      this._animationId = null;
    }
    
    // 清除按键状态
    this._keys = {};
    
    this.onExit?.();
  }
  
  /**
   * 切换模式
   */
  toggle() {
    if (this._enabled) {
      this.exit();
    } else {
      this.enter();
    }
  }
  
  /**
   * 传送到指定位置
   */
  teleportTo(lon: number, lat: number, height?: number) {
    const groundHeight = height ?? 
      (this.viewer.scene.globe.getHeight(Cesium.Cartographic.fromDegrees(lon, lat)) ?? 0);
    this._position = Cesium.Cartesian3.fromDegrees(lon, lat, groundHeight + this.eyeHeight);
    this._updateCamera();
  }
  
  private _onKeyDown(e: KeyboardEvent) {
    // ESC 退出漫游模式
    if (e.key === 'Escape') {
      this.exit();
      return;
    }
    this._keys[e.key.toLowerCase()] = true;
  }
  
  private _onKeyUp(e: KeyboardEvent) {
    this._keys[e.key.toLowerCase()] = false;
  }
  
  private _onMouseDown(e: MouseEvent) {
    // 点击画布时请求指针锁定
    if (!document.pointerLockElement) {
      this._skipMouseMoveCount = this.SKIP_MOUSE_EVENTS;
      this.canvas.requestPointerLock();
    }
  }
  
  private _onMouseMove(e: MouseEvent) {
    // 只在指针锁定时处理
    if (!document.pointerLockElement) return;
    
    // 跳过指针锁定后的前几次移动（可能有异常大的值）
    if (this._skipMouseMoveCount > 0) {
      this._skipMouseMoveCount--;
      return;
    }
    
    // 限制鼠标移动量，防止异常大的值导致视角跳变
    const movementX = Math.max(-this.MAX_MOUSE_MOVEMENT, Math.min(this.MAX_MOUSE_MOVEMENT, e.movementX));
    const movementY = Math.max(-this.MAX_MOUSE_MOVEMENT, Math.min(this.MAX_MOUSE_MOVEMENT, e.movementY));
    
    this._yaw += movementX * this.lookSpeed;
    this._pitch -= movementY * this.lookSpeed;
    
    // 归一化 yaw 到 [0, 2π) 范围
    const TWO_PI = Math.PI * 2;
    this._yaw = ((this._yaw % TWO_PI) + TWO_PI) % TWO_PI;
    
    // 限制仰角
    this._pitch = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, this._pitch));
  }
  
  private _onPointerLockChange() {
    if (document.pointerLockElement === this.canvas) {
      // 刚获取指针锁定，跳过前几次 mousemove
      this._skipMouseMoveCount = this.SKIP_MOUSE_EVENTS;
    } else if (this._enabled) {
      // 指针锁定被取消
    }
  }
  
  private _animate = () => {
    if (!this._enabled) return;
    
    const now = performance.now();
    const dt = Math.min((now - this._lastTime) / 1000, 0.1); // 最大0.1秒，防止卡顿后跳跃
    this._lastTime = now;
    
    this._update(dt);
    
    this._animationId = requestAnimationFrame(this._animate);
  };
  
  private _update(dt: number) {
    if (!this._position) return;
    
    // 计算移动方向（基于当前朝向）
    let moveX = 0, moveY = 0, moveZ = 0;
    
    if (this._keys['w']) moveY += 1;
    if (this._keys['s']) moveY -= 1;
    if (this._keys['a']) moveX -= 1;
    if (this._keys['d']) moveX += 1;
    if (this._keys['e']) moveZ += 1;  // E上升
    if (this._keys['q']) moveZ -= 1;  // Q下降
    
    // 如果有移动输入
    if (moveX !== 0 || moveY !== 0 || moveZ !== 0) {
      // 计算速度（Shift加速）
      let speed = this.moveSpeed;
      if (this._keys['shift']) speed *= this.sprintMultiplier;
      
      // 水平移动归一化
      if (moveX !== 0 || moveY !== 0) {
        const len = Math.sqrt(moveX * moveX + moveY * moveY);
        moveX /= len;
        moveY /= len;
      }
      
      // 计算世界坐标系中的移动方向
      // 前进方向 = yaw 角度对应的水平方向
      const forwardX = Math.sin(this._yaw);
      const forwardY = Math.cos(this._yaw);
      // 右方向
      const rightX = Math.cos(this._yaw);
      const rightY = -Math.sin(this._yaw);
      
      // 计算 ENU 坐标系中的位移（包含垂直移动）
      const dx = (forwardX * moveY + rightX * moveX) * speed * dt;
      const dy = (forwardY * moveY + rightY * moveX) * speed * dt;
      const dz = moveZ * speed * dt;  // 垂直移动
      
      // 计算 ENU 到 ECEF 的转换矩阵
      const enuTransform = Cesium.Transforms.eastNorthUpToFixedFrame(this._position);
      
      // ENU 位移向量（包含 Z 分量）
      const enuDisplacement = new Cesium.Cartesian3(dx, dy, dz);
      
      // 转换到 ECEF
      const rotation = Cesium.Matrix4.getRotation(enuTransform, new Cesium.Matrix3());
      const ecefDisplacement = Cesium.Matrix3.multiplyByVector(rotation, enuDisplacement, new Cesium.Cartesian3());
      
      // 更新位置
      Cesium.Cartesian3.add(this._position, ecefDisplacement, this._position);
    }
    
    this._updateCamera();
  }
  
  private _updateCamera() {
    if (!this._position) return;
    
    // 使用 Cesium 的 setView 方法，直接传入 heading/pitch/roll
    // 这样可以避免 ENU -> ECEF 转换可能带来的数值问题
    this.viewer.camera.setView({
      destination: this._position,
      orientation: {
        heading: this._yaw,
        pitch: this._pitch,
        roll: 0,
      },
    });
  }
  
  dispose() {
    this.exit();
  }
}

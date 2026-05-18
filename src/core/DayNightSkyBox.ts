/**
 * 昼夜天空盒系统
 * 支持近地天空盒，在地面附近也能正确显示
 * 支持多个天空盒之间的切换，模拟一天时间变化
 */

import * as Cesium from 'cesium';

// 天空盒配置
export interface SkyBoxConfig {
  name: string;
  sources: {
    positiveX: string;
    negativeX: string;
    positiveY: string;
    negativeY: string;
    positiveZ: string;
    negativeZ: string;
  };
  // 时间范围 (0-24小时)
  startHour: number;
  endHour: number;
}

// 场景预设枚举
export type SkyBoxScene = 'sunny' | 'bluesky' | 'sunset' | 'night' | 'auto';

// 场景预设配置
export const SKYBOX_SCENE_PRESETS: Record<Exclude<SkyBoxScene, 'auto'>, SkyBoxConfig['sources']> = {
  sunny: {
    positiveX: '/assets/skybox/qingtian/rightav9.jpg',
    negativeX: '/assets/skybox/qingtian/leftav9.jpg',
    positiveY: '/assets/skybox/qingtian/frontav9.jpg',
    negativeY: '/assets/skybox/qingtian/backav9.jpg',
    positiveZ: '/assets/skybox/qingtian/topav9.jpg',
    negativeZ: '/assets/skybox/qingtian/bottomav9.jpg',
  },
  bluesky: {
    positiveX: '/assets/skybox/lantian/Right.jpg',
    negativeX: '/assets/skybox/lantian/Left.jpg',
    positiveY: '/assets/skybox/lantian/Front.jpg',
    negativeY: '/assets/skybox/lantian/Back.jpg',
    positiveZ: '/assets/skybox/lantian/Up.jpg',
    negativeZ: '/assets/skybox/lantian/Down.jpg',
  },
  sunset: {
    positiveX: '/assets/skybox/wanxia/SunSetRight.png',
    negativeX: '/assets/skybox/wanxia/SunSetLeft.png',
    positiveY: '/assets/skybox/wanxia/SunSetFront.png',
    negativeY: '/assets/skybox/wanxia/SunSetBack.png',
    positiveZ: '/assets/skybox/wanxia/SunSetUp.png',
    negativeZ: '/assets/skybox/wanxia/SunSetDown.png',
  },
  night: {
    positiveX: '/assets/skybox/wanshang/tycho2t3_80_px.jpg',
    negativeX: '/assets/skybox/wanshang/tycho2t3_80_mx.jpg',
    positiveY: '/assets/skybox/wanshang/tycho2t3_80_py.jpg',
    negativeY: '/assets/skybox/wanshang/tycho2t3_80_my.jpg',
    positiveZ: '/assets/skybox/wanshang/tycho2t3_80_pz.jpg',
    negativeZ: '/assets/skybox/wanshang/tycho2t3_80_mz.jpg',
  },
};

// 默认天空盒配置
const DEFAULT_SKYBOX_CONFIGS: SkyBoxConfig[] = [
  {
    name: 'night',
    sources: {
      positiveX: '/assets/skybox/wanshang/tycho2t3_80_px.jpg',
      negativeX: '/assets/skybox/wanshang/tycho2t3_80_mx.jpg',
      positiveY: '/assets/skybox/wanshang/tycho2t3_80_py.jpg',
      negativeY: '/assets/skybox/wanshang/tycho2t3_80_my.jpg',
      positiveZ: '/assets/skybox/wanshang/tycho2t3_80_pz.jpg',
      negativeZ: '/assets/skybox/wanshang/tycho2t3_80_mz.jpg',
    },
    startHour: 0,
    endHour: 5,
  },
  {
    name: 'sunrise',
    sources: {
      positiveX: '/assets/skybox/wanxia/SunSetRight.png',
      negativeX: '/assets/skybox/wanxia/SunSetLeft.png',
      positiveY: '/assets/skybox/wanxia/SunSetFront.png',
      negativeY: '/assets/skybox/wanxia/SunSetBack.png',
      positiveZ: '/assets/skybox/wanxia/SunSetUp.png',
      negativeZ: '/assets/skybox/wanxia/SunSetDown.png',
    },
    startHour: 5,
    endHour: 7,
  },
  {
    name: 'day',
    sources: {
      positiveX: '/assets/skybox/qingtian/rightav9.jpg',
      negativeX: '/assets/skybox/qingtian/leftav9.jpg',
      positiveY: '/assets/skybox/qingtian/frontav9.jpg',
      negativeY: '/assets/skybox/qingtian/backav9.jpg',
      positiveZ: '/assets/skybox/qingtian/topav9.jpg',
      negativeZ: '/assets/skybox/qingtian/bottomav9.jpg',
    },
    startHour: 7,
    endHour: 17,
  },
  {
    name: 'sunset',
    sources: {
      positiveX: '/assets/skybox/wanxia/SunSetRight.png',
      negativeX: '/assets/skybox/wanxia/SunSetLeft.png',
      positiveY: '/assets/skybox/wanxia/SunSetFront.png',
      negativeY: '/assets/skybox/wanxia/SunSetBack.png',
      positiveZ: '/assets/skybox/wanxia/SunSetUp.png',
      negativeZ: '/assets/skybox/wanxia/SunSetDown.png',
    },
    startHour: 17,
    endHour: 19,
  },
  {
    name: 'night2',
    sources: {
      positiveX: '/assets/skybox/wanshang/tycho2t3_80_px.jpg',
      negativeX: '/assets/skybox/wanshang/tycho2t3_80_mx.jpg',
      positiveY: '/assets/skybox/wanshang/tycho2t3_80_py.jpg',
      negativeY: '/assets/skybox/wanshang/tycho2t3_80_my.jpg',
      positiveZ: '/assets/skybox/wanshang/tycho2t3_80_pz.jpg',
      negativeZ: '/assets/skybox/wanshang/tycho2t3_80_mz.jpg',
    },
    startHour: 19,
    endHour: 24,
  },
];

// 近地天空盒顶点着色器 - 基于 Cesium 原生 SkyBoxVS 修改
// 关键：u_rotateMatrix 从相机位置的东北天坐标系中提取
const GroundSkyBoxVS = `
in vec3 position;
out vec3 v_texCoord;
uniform mat3 u_rotateMatrix;

void main()
{
    vec3 p = czm_viewRotation * u_rotateMatrix * (czm_temeToPseudoFixed * (czm_entireFrustum.y * position));
    gl_Position = czm_projection * vec4(p, 1.0);
    v_texCoord = position;
}
`;

// 近地天空盒片元着色器 - 支持两个 CubeMap 混合
const GroundSkyBoxFS = `
uniform samplerCube u_cubeMap;
uniform samplerCube u_cubeMap2;
uniform float u_blendFactor;
in vec3 v_texCoord;

void main()
{
    vec3 texCoord = normalize(v_texCoord);
    vec4 color1 = czm_textureCube(u_cubeMap, texCoord);
    vec4 color2 = czm_textureCube(u_cubeMap2, texCoord);
    vec4 color = mix(color1, color2, u_blendFactor);
    out_FragColor = vec4(czm_gammaCorrect(color).rgb, czm_morphTime);
}
`;

// 用于提取旋转矩阵的临时变量
const skyboxMatrix3 = new Cesium.Matrix3();

/**
 * 近地天空盒
 * 基于 Cesium SkyBox 源码修改，支持在地面附近正确显示
 * 支持两个 CubeMap 混合实现平滑过渡
 */
export class GroundSkyBox {
  public show: boolean = true;
  public sources: SkyBoxConfig['sources'];
  public sources2: SkyBoxConfig['sources'] | null = null;
  public blendFactor: number = 0; // 0-1，0=完全显示 sources，1=完全显示 sources2
  
  private _sourcesKey: string = '';
  private _sources2Key: string = '';
  private _command: any = new (Cesium as any).DrawCommand({
    modelMatrix: Cesium.Matrix4.clone(Cesium.Matrix4.IDENTITY),
    owner: this,
  });
  private _cubeMap: any = undefined;
  private _cubeMap2: any = undefined;
  private _attributeLocations: any = undefined;
  private _useHdr: boolean | undefined = undefined;
  private _context: any = null;

  constructor(options: { sources: SkyBoxConfig['sources'] }) {
    this.sources = options.sources;
  }

  /**
   * 设置第二个天空盒用于混合
   */
  setBlendTarget(sources2: SkyBoxConfig['sources'] | null, blendFactor: number) {
    this.sources2 = sources2;
    this.blendFactor = Math.max(0, Math.min(1, blendFactor));
  }

  /**
   * Cesium 内部调用的 update 方法
   */
  update(frameState: any, useHdr?: boolean) {
    const that = this;

    // 为了兼容高版本的 Cesium，因为新版 cesium 中 getRotation 被移除
    if (!(Cesium as any).Matrix4.getRotation) {
      (Cesium as any).Matrix4.getRotation = (Cesium as any).Matrix4.getMatrix3;
    }

    if (!this.show) {
      return undefined;
    }

    if (frameState.mode !== Cesium.SceneMode.SCENE3D && 
        frameState.mode !== Cesium.SceneMode.MORPHING) {
      return undefined;
    }

    if (!frameState.passes.render) {
      return undefined;
    }

    const context = frameState.context;
    this._context = context;

    // 如果 sources 变化了，重新加载
    const sourcesKey = JSON.stringify(this.sources);
    if (this._sourcesKey !== sourcesKey) {
      this._sourcesKey = sourcesKey;
      const sources = this.sources;

      (Cesium as any).loadCubeMap(context, sources)
        .then((cubeMap: any) => {
          that._cubeMap = that._cubeMap && that._cubeMap.destroy();
          that._cubeMap = cubeMap;
        })
        .catch((error: any) => {
          console.error('Failed to load skybox cubeMap:', error);
        });
    }

    // 加载第二个 CubeMap
    const sources2Key = this.sources2 ? JSON.stringify(this.sources2) : '';
    if (this._sources2Key !== sources2Key) {
      this._sources2Key = sources2Key;
      if (this.sources2) {
        (Cesium as any).loadCubeMap(context, this.sources2)
          .then((cubeMap: any) => {
            that._cubeMap2 = that._cubeMap2 && that._cubeMap2.destroy();
            that._cubeMap2 = cubeMap;
          })
          .catch((error: any) => {
            console.error('Failed to load skybox cubeMap2:', error);
          });
      }
    }

    const command = this._command;

    // 关键：设置 modelMatrix 为相机位置的东北天坐标系
    command.modelMatrix = Cesium.Transforms.eastNorthUpToFixedFrame(
      frameState.camera.positionWC
    );

    // 创建顶点数组
    if (!command.vertexArray) {
      command.uniformMap = {
        u_cubeMap: function () {
          return that._cubeMap;
        },
        u_cubeMap2: function () {
          // 如果没有第二个 CubeMap，使用第一个
          return that._cubeMap2 || that._cubeMap;
        },
        u_blendFactor: function () {
          return that.blendFactor;
        },
        u_rotateMatrix: function () {
          return (Cesium as any).Matrix4.getRotation(command.modelMatrix, skyboxMatrix3);
        },
      };

      const geometry = (Cesium as any).BoxGeometry.createGeometry(
        (Cesium as any).BoxGeometry.fromDimensions({
          dimensions: new Cesium.Cartesian3(2.0, 2.0, 2.0),
          vertexFormat: (Cesium as any).VertexFormat.POSITION_ONLY,
        })
      );
      
      this._attributeLocations = (Cesium as any).GeometryPipeline.createAttributeLocations(geometry);

      command.vertexArray = (Cesium as any).VertexArray.fromGeometry({
        context: context,
        geometry: geometry,
        attributeLocations: this._attributeLocations,
        bufferUsage: (Cesium as any).BufferUsage.STATIC_DRAW,
      });

      command.renderState = (Cesium as any).RenderState.fromCache({
        blending: (Cesium as any).BlendingState.ALPHA_BLEND,
      });
    }

    // 创建着色器
    if (!command.shaderProgram || this._useHdr !== useHdr) {
      const fs = new (Cesium as any).ShaderSource({
        defines: [useHdr ? 'HDR' : ''],
        sources: [GroundSkyBoxFS],
      });
      command.shaderProgram = (Cesium as any).ShaderProgram.fromCache({
        context: context,
        vertexShaderSource: GroundSkyBoxVS,
        fragmentShaderSource: fs,
        attributeLocations: this._attributeLocations,
      });
      this._useHdr = useHdr;
    }

    if (!this._cubeMap) {
      return undefined;
    }

    return command;
  }

  /**
   * 是否已销毁
   */
  isDestroyed(): boolean {
    return false;
  }

  /**
   * 销毁
   */
  destroy() {
    const command = this._command;
    command.vertexArray = command.vertexArray && command.vertexArray.destroy();
    command.shaderProgram = command.shaderProgram && command.shaderProgram.destroy();
    this._cubeMap = this._cubeMap && this._cubeMap.destroy();
    this._cubeMap2 = this._cubeMap2 && this._cubeMap2.destroy();
    return (Cesium as any).destroyObject(this);
  }
}

/**
 * 昼夜天空盒管理器
 * 创建后自动生效，根据视高自动切换近地天空盒和原始天空盒
 * 支持时间段之间的平滑渐变过渡
 */
export class DayNightSkyBox {
  private _viewer: Cesium.Viewer;
  private _configs: SkyBoxConfig[];
  // 单个近地天空盒实例（支持混合）
  private _groundSkyBox: GroundSkyBox | null = null;
  private _currentHour: number = 12;
  private _originalSkyBox: any = undefined;
  private _originalSkyAtmosphere: boolean = true;
  private _postRenderHandler: any = null;
  private _heightThreshold: number = 200000; // 20万米切换阈值
  private _isNearGround: boolean = true;
  private _destroyed: boolean = false;
  private _transitionDuration: number = 1; // 过渡时长（小时）
  private _currentScene: SkyBoxScene = 'auto'; // 当前场景模式

  constructor(viewer: Cesium.Viewer, configs?: SkyBoxConfig[]) {
    this._viewer = viewer;
    this._configs = configs || DEFAULT_SKYBOX_CONFIGS;
    
    // 保存原始天空盒
    this._originalSkyBox = this._viewer.scene.skyBox;
    this._originalSkyAtmosphere = this._viewer.scene.skyAtmosphere?.show ?? true;
    
    // 创建单个近地天空盒实例
    const initialConfig = this._getConfigForHour(this._currentHour);
    this._groundSkyBox = new GroundSkyBox({
      sources: initialConfig.sources,
    });
    
    // 检查当前高度
    const cameraPosition = this._viewer.camera.position;
    const cartographic = Cesium.Cartographic.fromCartesian(cameraPosition);
    const height = cartographic.height;
    this._isNearGround = height < this._heightThreshold;
    
    // 初始化天空盒
    this._updateSkyBoxWithBlend();
    
    // 自动启动高度监听
    this._setupHeightListener();
  }

  /**
   * 检查高度并更新天空盒
   */
  private _checkHeightAndUpdate() {
    const cameraPosition = this._viewer.camera.position;
    const cartographic = Cesium.Cartographic.fromCartesian(cameraPosition);
    const height = cartographic.height;
    
    const wasNearGround = this._isNearGround;
    this._isNearGround = height < this._heightThreshold;
    
    // 高度状态变化时，切换天空盒
    if (wasNearGround !== this._isNearGround) {
      if (this._viewer.scene.skyAtmosphere) {
        this._viewer.scene.skyAtmosphere.show = !this._isNearGround;
      }
      this._updateSkyBoxWithBlend();
    }
  }

  /**
   * 设置高度监听器
   */
  private _setupHeightListener() {
    const that = this;
    this._postRenderHandler = this._viewer.scene.postRender.addEventListener(() => {
      if (that._destroyed) return;
      that._checkHeightAndUpdate();
    });
  }

  /**
   * 更新天空盒（带混合过渡）
   */
  private _updateSkyBoxWithBlend() {
    if (this._destroyed || !this._groundSkyBox) return;
    
    if (this._isNearGround) {
      // 近地：使用近地天空盒
      if (this._currentScene === 'auto') {
        // 自动模式：根据时间切换
        const { current, next, blendFactor } = this._getBlendInfo(this._currentHour);
        this._groundSkyBox.sources = current.sources;
        if (next && blendFactor > 0) {
          this._groundSkyBox.setBlendTarget(next.sources, blendFactor);
        } else {
          this._groundSkyBox.setBlendTarget(null, 0);
        }
      }
      // 固定场景模式在 setScene 中已经设置好 sources
      
      (this._viewer.scene as any).skyBox = this._groundSkyBox;
      
      if (this._viewer.scene.skyAtmosphere) {
        this._viewer.scene.skyAtmosphere.show = false;
      }
    } else {
      // 太空：恢复原始天空盒
      (this._viewer.scene as any).skyBox = this._originalSkyBox;
      if (this._viewer.scene.skyAtmosphere) {
        this._viewer.scene.skyAtmosphere.show = this._originalSkyAtmosphere;
      }
    }
  }

  /**
   * 获取当前时间的混合信息
   */
  private _getBlendInfo(hour: number): {
    current: SkyBoxConfig;
    next: SkyBoxConfig | null;
    blendFactor: number;
  } {
    // 找到当前时间所在的配置
    let currentIdx = 0;
    for (let i = 0; i < this._configs.length; i++) {
      const config = this._configs[i];
      if (hour >= config.startHour && hour < config.endHour) {
        currentIdx = i;
        break;
      }
    }

    const current = this._configs[currentIdx];
    const nextIdx = (currentIdx + 1) % this._configs.length;
    const next = this._configs[nextIdx];

    // 计算混合因子（在时间段末尾开始渐变）
    const transitionStart = current.endHour - this._transitionDuration;
    
    let blendFactor = 0;
    if (hour >= transitionStart && hour < current.endHour) {
      // 在过渡区间内
      blendFactor = (hour - transitionStart) / this._transitionDuration;
    }

    return {
      current,
      next: blendFactor > 0 ? next : null,
      blendFactor,
    };
  }

  /**
   * 设置当前小时 (0-24)
   */
  setHour(hour: number) {
    this._currentHour = hour % 24;
    this._updateSkyBoxWithBlend();
  }

  /**
   * 获取当前小时
   */
  getHour(): number {
    return this._currentHour;
  }

  /**
   * 根据小时获取天空盒配置
   */
  private _getConfigForHour(hour: number): SkyBoxConfig {
    for (const config of this._configs) {
      if (hour >= config.startHour && hour < config.endHour) {
        return config;
      }
    }
    return this._configs[0];
  }

  /**
   * 设置场景预设
   */
  setScene(scene: SkyBoxScene) {
    this._currentScene = scene;
    
    if (this._destroyed || !this._groundSkyBox) return;
    
    if (scene === 'auto') {
      // 自动模式：根据时间切换
      this._updateSkyBoxWithBlend();
    } else {
      // 固定场景模式
      const sources = SKYBOX_SCENE_PRESETS[scene];
      this._groundSkyBox.sources = sources;
      this._groundSkyBox.setBlendTarget(null, 0);
      
      if (this._isNearGround) {
        (this._viewer.scene as any).skyBox = this._groundSkyBox;
        if (this._viewer.scene.skyAtmosphere) {
          this._viewer.scene.skyAtmosphere.show = false;
        }
      }
    }
  }

  /**
   * 获取当前场景
   */
  getScene(): SkyBoxScene {
    return this._currentScene;
  }

  /**
   * 销毁
   */
  destroy() {
    this._destroyed = true;
    
    // 移除高度监听器
    if (this._postRenderHandler) {
      this._postRenderHandler();
      this._postRenderHandler = null;
    }
    
    // 恢复原始天空盒
    (this._viewer.scene as any).skyBox = this._originalSkyBox;
    
    // 恢复天空大气
    if (this._viewer.scene.skyAtmosphere) {
      this._viewer.scene.skyAtmosphere.show = this._originalSkyAtmosphere;
    }
    
    // 销毁近地天空盒
    if (this._groundSkyBox && !this._groundSkyBox.isDestroyed()) {
      this._groundSkyBox.destroy();
    }
    this._groundSkyBox = null;
  }
}

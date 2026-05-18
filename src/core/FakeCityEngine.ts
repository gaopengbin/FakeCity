import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js';
import { OutlinePass } from 'three/examples/jsm/postprocessing/OutlinePass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { createBrickTexture, createRoofTileTexture, createAsphaltTexture, createPavementTexture, createFacadeTexture } from '../materials/procedural';
import { compileRule, runRules, type Overrides } from '../rules/engine';
import { DEFAULT_PARAMS, ROOF_COLORS, WALL_COLORS, WINDOW_COLORS } from './constants';
import * as Utils from './utils';
import { processRoads } from './roads';
import { LayerManager, type LayerType, type ImportResult } from './LayerManager';
import { renderPipelines, disposePipeline, type PipelineFeature, createGateValve, createBallValve, createButterflyValve, createManhole, createFireHydrant, createFlowMeter, createStreetLamp, createElectricalBox, PIPE_DEFAULTS, preprocessPipelines, diagnosePipelines, type PreprocessOptions } from './pipeline';
import { createAmapImageryProvider, createTiandituImageryProvider, createGoogleImageryProvider } from './GCJ02ImageryProvider';
import { FirstPersonController } from './FirstPersonController';
import { loadShapefile } from './ShapefileLoader';
import { DayNightSkyBox, type SkyBoxScene } from './DayNightSkyBox';

// 渲染设置类型
export interface RenderSettings {
  exposure: number;
  bloom: { enabled: boolean; strength: number; threshold: number; radius: number };
  ssao: { enabled: boolean; kernelRadius: number; minDistance: number; maxDistance: number };
  fog: { enabled: boolean; density: number; color: number };
  environmentIntensity: number;
  shadows: boolean;
}

// 渲染预设类型
export interface RenderPreset {
  label: string;
  icon: string;
  desc: string;
  settings: RenderSettings;
}

// 预设定义
const RENDER_PRESETS: Record<string, RenderPreset> = {
  realistic: {
    label: '写实',
    icon: '🌄',
    desc: '自然光照，平衡的真实感效果',
    settings: {
      exposure: 1.0,
      bloom: { enabled: true, strength: 0.25, threshold: 0.85, radius: 0.4 },
      ssao: { enabled: true, kernelRadius: 14, minDistance: 0.001, maxDistance: 0.2 },
      fog: { enabled: true, density: 0.002, color: 0x0a0a0a },
      environmentIntensity: 1.0,
      shadows: true,
    },
  },
  night: {
    label: '夜景',
    icon: '🌃',
    desc: '低曝光高辉光，霓虹灯光效果',
    settings: {
      exposure: 0.85,
      bloom: { enabled: true, strength: 0.65, threshold: 0.65, radius: 0.55 },
      ssao: { enabled: true, kernelRadius: 18, minDistance: 0.001, maxDistance: 0.25 },
      fog: { enabled: true, density: 0.003, color: 0x050510 },
      environmentIntensity: 0.6,
      shadows: false,
    },
  },
  cinematic: {
    label: '电影',
    icon: '🎬',
    desc: '戏剧化光影，强烈的明暗对比',
    settings: {
      exposure: 1.15,
      bloom: { enabled: true, strength: 0.4, threshold: 0.75, radius: 0.5 },
      ssao: { enabled: true, kernelRadius: 20, minDistance: 0.0015, maxDistance: 0.18 },
      fog: { enabled: true, density: 0.0025, color: 0x0c0c12 },
      environmentIntensity: 1.2,
      shadows: true,
    },
  },
  lowpoly: {
    label: '低配',
    icon: '⚡',
    desc: '关闭后处理，最大化性能',
    settings: {
      exposure: 1.0,
      bloom: { enabled: false, strength: 0, threshold: 1, radius: 0 },
      ssao: { enabled: false, kernelRadius: 8, minDistance: 0.001, maxDistance: 0.1 },
      fog: { enabled: false, density: 0, color: 0x000000 },
      environmentIntensity: 0.8,
      shadows: false,
    },
  },
  foggy: {
    label: '雾霾',
    icon: '🌫️',
    desc: '浓雾大气，朦胧的城市感',
    settings: {
      exposure: 0.95,
      bloom: { enabled: true, strength: 0.2, threshold: 0.9, radius: 0.6 },
      ssao: { enabled: true, kernelRadius: 24, minDistance: 0.002, maxDistance: 0.3 },
      fog: { enabled: true, density: 0.006, color: 0x1a1a20 },
      environmentIntensity: 0.7,
      shadows: false,
    },
  },
  golden: {
    label: '黄昏',
    icon: '🌅',
    desc: '暖色调金色时刻，柔和光线',
    settings: {
      exposure: 1.1,
      bloom: { enabled: true, strength: 0.35, threshold: 0.8, radius: 0.45 },
      ssao: { enabled: true, kernelRadius: 16, minDistance: 0.001, maxDistance: 0.15 },
      fog: { enabled: true, density: 0.002, color: 0x1a1008 },
      environmentIntensity: 1.1,
      shadows: true,
    },
  },
};

export class FakeCityEngine {
  viewer: Cesium.Viewer | null = null;
  threeScene: THREE.Scene | null = null;
  renderer: THREE.WebGLRenderer | null = null;
  camera: THREE.PerspectiveCamera | null = null;
  composer: EffectComposer | null = null;
  renderPass: RenderPass | null = null;
  bloomPass: UnrealBloomPass | null = null;
  ssaoPass: SSAOPass | null = null;
  outlinePass: OutlinePass | null = null;
  
  // 按类型存储生成的对象
  generatedObjects: Record<LayerType, THREE.Object3D[]> = {
    building: [], road: [], facility: [], vegetation: [], pipeline: [], pipePoint: [], model: [], unknown: []
  };
  extrudedProps: Map<THREE.Object3D, any> = new Map();
  
  // 图层管理器
  layerManager = new LayerManager();
  dataSources: Cesium.DataSource[] = [];
  layerDataSources: Map<string, Cesium.DataSource> = new Map(); // 图层ID -> DataSource
  compiledRule: ReturnType<typeof compileRule> | null = null;
  
  // 后端RPK规则
  availableRpks: { id: string; name: string; category?: string }[] = [];
  // 按类型存储RPK选择
  rpkByType: Record<LayerType, string> = {
    building: '',
    road: '',
    facility: '',
    vegetation: '',
    pipeline: '',
    pipePoint: '',
    unknown: '',
  };
  backendUrl: string = 'http://localhost:8000';
  
  params = { ...DEFAULT_PARAMS };
  materialCache: Record<string, THREE.Material> = {};
  textureCache: Record<string, THREE.Texture> = {};

  // 渲染设置
  currentPreset: string = 'realistic';
  renderSettings: RenderSettings = {
    exposure: 1.0,
    bloom: { enabled: true, strength: 0.25, threshold: 0.85, radius: 0.4 },
    ssao: { enabled: true, kernelRadius: 14, minDistance: 0.001, maxDistance: 0.2 },
    fog: { enabled: false, density: 0, color: 0x000000 },
    environmentIntensity: 1.0,
    shadows: true,
  };

  outlineEffects: THREE.Object3D[] = [];
  outlineAnimationId: number | null = null;
  outlineStartTime = 0;

  // 天空和太阳
  sky: Sky | null = null;
  sunPosition = new THREE.Vector3();
  timeOfDay = 12; // 0-24小时

  // 生成控制
  private _abortController: AbortController | null = null;
  private _isGenerating = false;
  readonly REQUEST_TIMEOUT = 30000; // 30秒超时

  // 建筑选择系统
  private _raycaster = new THREE.Raycaster();
  private _mouse = new THREE.Vector2();
  selectedBuilding: THREE.Object3D | null = null;
  selectedFeature: any = null;
  selectedAttrs: Record<string, any> = {};
  private _selectionHelper: THREE.Group | null = null;  // 选中效果辅助对象
  // 建筑 -> feature 映射
  buildingFeatureMap: Map<THREE.Object3D, any> = new Map();
  // 建筑 -> 生成时使用的属性
  buildingAttrsMap: Map<THREE.Object3D, Record<string, any>> = new Map();
  // 建筑 -> 生成时使用的 seed
  buildingSeedMap: Map<THREE.Object3D, number> = new Map();
  // RPK 属性缓存
  rpkAttributesCache: Map<string, Record<string, any>> = new Map();

  // 第一人称漫游控制器
  firstPersonController: FirstPersonController | null = null;

  // 昼夜天空盒系统
  dayNightSkyBox: DayNightSkyBox | null = null;

  onStatusChange?: (status: string) => void;
  onWalkModeChange?: (enabled: boolean) => void;
  onLayerChange?: () => void;
  onBuildingSelect?: (building: THREE.Object3D | null, feature: any) => void;
  onPreviewFeatureSelect?: (feature: GeoJSON.Feature | null) => void;
  onGeneratingChange?: (generating: boolean) => void;

  constructor() {
    this.layerManager.onChange = () => this.onLayerChange?.();
  }

  async mount(cesiumContainer: HTMLElement, threeContainer: HTMLElement) {
    // 生成简单的图标SVG
    const makeIcon = (color: string) => 'data:image/svg+xml,' + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect fill="${color}" width="64" height="64"/></svg>`
    );

    const imageryViewModels: Cesium.ProviderViewModel[] = [];
    
    // === CartoDB 系列 ===
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: 'CartoDB 暗色',
        iconUrl: makeIcon('#1a1a2e'),
        tooltip: 'CartoDB Dark Matter',
        creationFunction: () => new Cesium.UrlTemplateImageryProvider({
            url: 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
            credit: '© CartoDB',
        }),
    }));
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: 'CartoDB 浅色',
        iconUrl: makeIcon('#f0f0f0'),
        tooltip: 'CartoDB Positron',
        creationFunction: () => new Cesium.UrlTemplateImageryProvider({
            url: 'https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
            credit: '© CartoDB',
        }),
    }));
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: 'CartoDB Voyager',
        iconUrl: makeIcon('#e8e4d8'),
        tooltip: 'CartoDB Voyager',
        creationFunction: () => new Cesium.UrlTemplateImageryProvider({
            url: 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
            credit: '© CartoDB',
        }),
    }));

    // === OpenStreetMap ===
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: 'OpenStreetMap',
        iconUrl: Cesium.buildModuleUrl('Widgets/Images/ImageryProviders/openStreetMap.png'),
        tooltip: 'OpenStreetMap',
        creationFunction: () => new Cesium.UrlTemplateImageryProvider({
            url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            credit: '© OpenStreetMap contributors',
        }),
    }));

    // === 高德地图（带纠偏） ===
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: '高德地图',
        iconUrl: makeIcon('#0084ff'),
        tooltip: '高德地图（已纠偏）',
        creationFunction: () => createAmapImageryProvider('map'),
    }));
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: '高德卫星',
        iconUrl: makeIcon('#2d5a27'),
        tooltip: '高德卫星图（已纠偏）',
        creationFunction: () => createAmapImageryProvider('satellite'),
    }));

    // === 天地图（矢量图带纠偏，卫星图无需纠偏） ===
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: '天地图 地图',
        iconUrl: makeIcon('#4a90d9'),
        tooltip: '天地图矢量（已纠偏）',
        creationFunction: () => createTiandituImageryProvider('vec'),
    }));
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: '天地图 卫星',
        iconUrl: makeIcon('#1a3d1a'),
        tooltip: '天地图卫星（WGS84）',
        creationFunction: () => createTiandituImageryProvider('img'),
    }));

    // === 谷歌地图（地图/地形带纠偏，卫星无需纠偏） ===
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: '谷歌地图',
        iconUrl: makeIcon('#34a853'),
        tooltip: '谷歌地图（已纠偏）',
        creationFunction: () => createGoogleImageryProvider('map'),
    }));
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: '谷歌卫星',
        iconUrl: makeIcon('#1e4620'),
        tooltip: '谷歌卫星（WGS84）',
        creationFunction: () => createGoogleImageryProvider('satellite'),
    }));
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: '谷歌地形',
        iconUrl: makeIcon('#a5d6a7'),
        tooltip: '谷歌地形（已纠偏）',
        creationFunction: () => createGoogleImageryProvider('terrain'),
    }));

    // === ESRI ===
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: 'ESRI 卫星',
        iconUrl: makeIcon('#2b5329'),
        tooltip: 'ESRI World Imagery',
        creationFunction: () => new Cesium.UrlTemplateImageryProvider({
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            credit: '© ESRI',
        }),
    }));
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: 'ESRI 街道',
        iconUrl: makeIcon('#ffd54f'),
        tooltip: 'ESRI World Street Map',
        creationFunction: () => new Cesium.UrlTemplateImageryProvider({
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
            credit: '© ESRI',
        }),
    }));

    // === Stadia Maps ===
    imageryViewModels.push(new Cesium.ProviderViewModel({
        name: 'Stadia 暗色',
        iconUrl: makeIcon('#242424'),
        tooltip: 'Stadia Alidade Smooth Dark',
        creationFunction: () => new Cesium.UrlTemplateImageryProvider({
            url: 'https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}.png',
            credit: '© Stadia Maps',
        }),
    }));
    
    const defaultProvider = new Cesium.UrlTemplateImageryProvider({
        url: 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
        credit: '© CartoDB',
    });

    this.viewer = new Cesium.Viewer(cesiumContainer, {
        baseLayerPicker: true,
        baseLayer: new Cesium.ImageryLayer(defaultProvider),
        imageryProviderViewModels: imageryViewModels,
        geocoder: true,
        sceneModePicker: true,
        navigationHelpButton: false,
        animation: false,
        timeline: false,
        infoBox: false,
        selectionIndicator: false,
    });
    // FPS在状态栏显示，不使用Cesium自带的
    this.viewer.scene.debugShowFramesPerSecond = false;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    // Filmic基础设置
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.renderSettings.exposure;
    // 关闭物理正确光照，避免距离衰减问题
    (this.renderer as any).physicallyCorrectLights = false;
    this.renderer.shadowMap.enabled = this.renderSettings.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.position = 'absolute';
    this.renderer.domElement.style.top = '0';
    this.renderer.domElement.style.left = '0';
    this.renderer.domElement.style.pointerEvents = 'none';
    threeContainer.appendChild(this.renderer.domElement);

    this.threeScene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, threeContainer.clientWidth / threeContainer.clientHeight, 0.1, 1e7);

    // 环境光 + 直射光（支持阴影）
    const ambient = new THREE.AmbientLight(0xffffff, 0.6); // 提高环境光确保远处可见
    this.threeScene.add(ambient);
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.5); // 直射光
    dirLight.position.set(3000, 2000, 4000);
    dirLight.castShadow = this.renderSettings.shadows;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.near = 1;
    dirLight.shadow.camera.far = 1e7;
    dirLight.shadow.bias = -1e-5;
    this.threeScene.add(dirLight);
    this.threeScene.add(dirLight.target); // target也要加入场景才能生效


    // 雾效
    if (this.renderSettings.fog.enabled) {
      const fogColor = new THREE.Color(this.renderSettings.fog.color);
      this.threeScene.fog = new THREE.FogExp2(fogColor.getHex(), this.renderSettings.fog.density);
    }

    // IBL环境贴图
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.threeScene.environment = env;

    // 初始化太阳位置（天空由Cesium提供，这里只控制光照）
    this.setTimeOfDay(12);

    const sync = () => {
        if (!this.viewer || !this.camera || !this.renderer) return;
        this.syncCamera();
        // 平行光始终从相机的"上方+前方"照向相机看的地方
        // 这样无论相机在哪里，建筑都能被正确照亮
        const camPos = this.camera.position;
        const camDir = new THREE.Vector3();
        this.camera.getWorldDirection(camDir);
        const camUp = this.camera.up.clone();
        // 光源位置 = 相机位置 + 上方偏移 + 后方偏移
        const lightOffset = camUp.multiplyScalar(5000).add(camDir.clone().multiplyScalar(-3000));
        dirLight.position.copy(camPos).add(lightOffset);
        // target设为相机前方一段距离（建筑所在区域）
        dirLight.target.position.copy(camPos).add(camDir.clone().multiplyScalar(1000));
        // 直接渲染
        this.renderer.render(this.threeScene!, this.camera);
    };
    this.viewer.scene.postRender.addEventListener(sync);

    let lastWidth = 0, lastHeight = 0;
    const handleResize = () => {
        if (!this.renderer || !this.viewer) return;
        const cesiumCanvas = this.viewer.canvas;
        // 使用Cesium canvas的实际绘制缓冲区大小
        const w = cesiumCanvas.width;
        const h = cesiumCanvas.height;
        if (w === lastWidth && h === lastHeight || w === 0 || h === 0) return;
        lastWidth = w;
        lastHeight = h;
        // 直接设置Three.js canvas的绘制缓冲区大小，跳过pixelRatio计算
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(w, h, false);
        this.composer?.setSize(w, h);
        // 更新后处理尺寸
        if (this.bloomPass) this.bloomPass.setSize(w, h);
        if (this.ssaoPass) this.ssaoPass.setSize(w, h);
        if (this.outlinePass) this.outlinePass.setSize(w, h);
        // CSS尺寸与Cesium保持一致
        const cssW = cesiumCanvas.style.width || cesiumCanvas.clientWidth + 'px';
        const cssH = cesiumCanvas.style.height || cesiumCanvas.clientHeight + 'px';
        this.renderer.domElement.style.width = cssW;
        this.renderer.domElement.style.height = cssH;
    };
    
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(cesiumContainer);
    window.addEventListener('resize', handleResize);
    // 初始化尺寸
    handleResize();

    // 加载后端RPK规则列表
    await this.loadAvailableRpks();
    
    // 加载前端默认规则
    try {
      const res = await fetch('/rules/residential.json');
      if (res.ok) {
        const json = await res.json();
        this.compiledRule = compileRule(json);
      }
    } catch(e) {}
    
    this.viewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(116.391, 39.907, 1500),
    });

    // 点击选择建筑 - 使用Cesium的事件系统
    const clickHandler = new Cesium.ScreenSpaceEventHandler(this.viewer.scene.canvas);
    clickHandler.setInputAction((click: any) => {
      // 漫游模式下不处理点击选择
      if (this.firstPersonController?.enabled) return;
      this._handleClick(click.position);
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    
    // 初始化第一人称漫游控制器
    this.firstPersonController = new FirstPersonController(this.viewer, this.camera, {
      moveSpeed: 5,
      eyeHeight: 5,
    });
    this.firstPersonController.onEnter = () => {
      this.onStatusChange?.('🚶 漫游模式 - WASD移动, Q下降/E上升, Shift加速, ESC退出');
      this.onWalkModeChange?.(true);
    };
    this.firstPersonController.onExit = () => {
      this.onStatusChange?.('已退出漫游模式');
      setTimeout(() => this.onStatusChange?.(''), 2000);
      this.onWalkModeChange?.(false);
    };

    // 初始化昼夜天空盒系统
    this.dayNightSkyBox = new DayNightSkyBox(this.viewer);
  }

  // 点击事件处理
  private _handleClick(screenPosition: { x: number; y: number }) {
    if (!this.renderer || !this.camera || !this.threeScene) return;
    
    const rect = this.renderer.domElement.getBoundingClientRect();
    this._mouse.x = (screenPosition.x / rect.width) * 2 - 1;
    this._mouse.y = -(screenPosition.y / rect.height) * 2 + 1;
    
    this._raycaster.setFromCamera(this._mouse, this.camera);
    
    // 先检测预览要素
    if (this._previewGroup && this._previewFeatures.length > 0) {
      this._raycaster.params.Line = { threshold: 10 };
      const previewIntersects = this._raycaster.intersectObjects(this._previewGroup.children, true);
      if (previewIntersects.length > 0) {
        const hit = previewIntersects[0].object;
        const featureIndex = hit.userData.featureIndex;
        if (featureIndex !== undefined && this._previewFeatures[featureIndex]) {
          this.highlightPreviewFeature(featureIndex);
          this.onPreviewFeatureSelect?.(this._previewFeatures[featureIndex]);
          return;
        }
      }
    }
    
    // 检测建筑对象
    const buildingMeshes: THREE.Object3D[] = [];
    for (const group of this.generatedObjects.building) {
      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          buildingMeshes.push(child);
        }
      });
    }
    
    // 检测管线对象
    const pipelineMeshes: THREE.Object3D[] = [];
    for (const group of this.generatedObjects.pipeline) {
      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          pipelineMeshes.push(child);
        }
      });
    }
    
    // 先检测建筑
    const buildingIntersects = this._raycaster.intersectObjects(buildingMeshes, false);
    
    if (buildingIntersects.length > 0) {
      const hit = buildingIntersects[0].object;
      let buildingGroup: THREE.Object3D | null = hit;
      while (buildingGroup && !this.buildingFeatureMap.has(buildingGroup)) {
        buildingGroup = buildingGroup.parent;
      }
      
      if (buildingGroup && buildingGroup !== this.selectedBuilding) {
        this.selectBuilding(buildingGroup);
      }
      return;
    }
    
    // 再检测管线
    const pipelineIntersects = this._raycaster.intersectObjects(pipelineMeshes, false);
    
    if (pipelineIntersects.length > 0) {
      const hit = pipelineIntersects[0].object as THREE.Mesh;
      
      // 收集层级信息
      const hierarchy: string[] = [];
      let current: THREE.Object3D | null = hit;
      while (current) {
        const info = `${current.type}${current.name ? '(' + current.name + ')' : ''}`;
        hierarchy.unshift(info);
        current = current.parent;
      }
      
      // 获取几何信息
      const geomType = hit.geometry?.type || 'unknown';
      const geomParams = (hit.geometry as any)?.parameters || {};
      
      // 找到所属的顶层 group
      let pipeGroup: THREE.Object3D | null = hit;
      while (pipeGroup && pipeGroup.parent && pipeGroup.parent.type !== 'Scene') {
        pipeGroup = pipeGroup.parent;
      }
      
      const groupData = pipeGroup?.userData || {};
      const hitData = hit.userData || {};
      
      console.log('========== 管线点击详情 ==========');
      console.log('层级:', hierarchy.join(' > '));
      console.log('点击对象:', hit.name || hit.type);
      console.log('几何类型:', geomType);
      console.log('几何参数:', geomParams);
      console.log('对象 userData:', hitData);
      console.log('父组 userData:', groupData);
      console.log('=====================================');
      
      const displayName = hit.name || pipeGroup?.name || geomType;
      this.onStatusChange?.(`点击: ${displayName} | 几何: ${geomType}`);
      
      this.selectBuilding(null);
      return;
    }
    
    // 点击空白处取消选择
    this.selectBuilding(null);
    this.onPreviewFeatureSelect?.(null);
  }

  // 选择建筑
  selectBuilding(building: THREE.Object3D | null) {
    // 移除之前的选中效果
    if (this._selectionHelper) {
      this.threeScene?.remove(this._selectionHelper);
      this._selectionHelper.traverse((o: any) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      this._selectionHelper = null;
    }
    
    this.selectedBuilding = building;
    this.selectedFeature = building ? this.buildingFeatureMap.get(building) : null;
    this.selectedAttrs = {};
    
    // 创建新的选中效果 - 线框
    if (building && this.threeScene) {
      this._selectionHelper = new THREE.Group();
      
      building.traverse((child) => {
        if (child instanceof THREE.Mesh && child.geometry) {
          // 创建线框
          const edges = new THREE.EdgesGeometry(child.geometry, 30);
          const lineMat = new THREE.LineBasicMaterial({ 
            color: 0x00ffff, 
            linewidth: 2,
            transparent: true,
            opacity: 0.9,
            depthTest: true,
          });
          const wireframe = new THREE.LineSegments(edges, lineMat);
          
          // 复制位置和旋转
          child.getWorldPosition(wireframe.position);
          child.getWorldQuaternion(wireframe.quaternion);
          child.getWorldScale(wireframe.scale);
          
          this._selectionHelper!.add(wireframe);
        }
      });
      
      this.threeScene.add(this._selectionHelper);
    }
    
    this.onBuildingSelect?.(building, this.selectedFeature);
  }

  // 获取 RPK 属性信息
  async getRpkAttributes(rpkId: string): Promise<Record<string, any>> {
    if (!rpkId) return {};
    
    // 检查缓存
    if (this.rpkAttributesCache.has(rpkId)) {
      return this.rpkAttributesCache.get(rpkId)!;
    }
    
    try {
      const res = await fetch(`${this.backendUrl}/rpk/${encodeURIComponent(rpkId)}/info`);
      if (res.ok) {
        const info = await res.json();
        const attrs = info.attributes || {};
        this.rpkAttributesCache.set(rpkId, attrs);
        return attrs;
      }
    } catch (e) {
      console.warn('Failed to load RPK attributes:', e);
    }
    return {};
  }

  // 从后端加载可用RPK规则列表
  async loadAvailableRpks() {
    try {
      const res = await fetch(`${this.backendUrl}/rpk`);
      if (res.ok) {
        const list = await res.json();
        // 分类RPK：建筑类、街道类等
        this.availableRpks = list.filter((r: any) => 
          r.id.toLowerCase().endsWith('.rpk')
        ).map((r: any) => {
          const id = r.id.toLowerCase();
          let category: string = 'building';
          if (id.includes('street') || id.includes('road')) category = 'road';
          else if (id.includes('tree') || id.includes('vegetation') || id.includes('plant')) category = 'vegetation';
          return { ...r, category };
        });
        // 为每种类型设置默认RPK
        for (const rpk of this.availableRpks) {
          const cat = rpk.category as LayerType;
          if (!this.rpkByType[cat]) {
            this.rpkByType[cat] = rpk.id;
          }
        }
      }
    } catch(e) {
      console.warn('Backend not available, using frontend rules only');
    }
  }

  // 获取指定类型的可用RPK
  getRpksForType(type: LayerType): { id: string; name: string }[] {
    // 道路和管线使用前端规则，不返回 RPK
    if (type === 'road' || type === 'pipeline' || type === 'pipePoint') {
      return [];
    }
    // 其他类型返回所有可用 RPK
    return this.availableRpks;
  }

  // 设置指定类型的RPK
  setRpkForType(type: LayerType, rpkId: string) {
    this.rpkByType[type] = rpkId;
    this.onStatusChange?.(`${this.layerManager.getTypeLabel(type)} RPK: ${rpkId}`);
  }

  // 兼容旧接口
  get currentRpkId() {
    return this.rpkByType.building;
  }
  set currentRpkId(val: string) {
    this.rpkByType.building = val;
  }
  setRpk(rpkId: string) {
    this.rpkByType.building = rpkId;
    this.onStatusChange?.(`RPK: ${rpkId}`);
  }

  syncCamera() {
      if (!this.viewer || !this.camera) return;
      const cv = this.viewer.camera;
      const frustum = cv.frustum as Cesium.PerspectiveFrustum;
      
      // 同步相机参数，包括宽高比
      if (frustum.aspectRatio !== undefined) {
        this.camera.aspect = frustum.aspectRatio;
      }
      
      this.camera.near = frustum.near;
      this.camera.far = frustum.far;
      
      if (frustum.fovy !== undefined) {
        this.camera.fov = Cesium.Math.toDegrees(frustum.fovy);
      }
      this.camera.updateProjectionMatrix();

      const pos = cv.positionWC;
      const dir = cv.directionWC;
      const up = cv.upWC;
      this.camera.position.set(pos.x, pos.y, pos.z);
      const target = new Cesium.Cartesian3(pos.x + dir.x, pos.y + dir.y, pos.z + dir.z);
      this.camera.up.set(up.x, up.y, up.z);
      this.camera.lookAt(target.x, target.y, target.z);
  }

  async loadGeoJSON(urlOrFile: string | File) {
    let data: any = null;
    let sourceName = '';
    
    if (urlOrFile instanceof File) {
        const url = URL.createObjectURL(urlOrFile);
        data = await fetch(url).then(r => r.json());
        sourceName = urlOrFile.name.replace(/\.(geo)?json$/i, '');
    } else {
        data = await fetch(urlOrFile).then(r => r.json());
        sourceName = urlOrFile.split('/').pop()?.replace(/\.(geo)?json$/i, '') || 'data';
    }

    this.onStatusChange?.('加载中...');
    
    try {
        // 使用LayerManager导入并分类
        const { stats, layerIds } = this.layerManager.importGeoJSON(data, sourceName);
        
        // 为每个图层创建独立的 DataSource
        await this._createLayerDataSources(layerIds);
        
        const summary = [
          stats.building > 0 ? `建筑 ${stats.building}` : '',
          stats.road > 0 ? `道路 ${stats.road}` : '',
          stats.facility > 0 ? `设施 ${stats.facility}` : '',
          stats.vegetation > 0 ? `植被 ${stats.vegetation}` : '',
        ].filter(Boolean).join(', ');
        
        this.onStatusChange?.(`已导入: ${summary}`);
        this.onLayerChange?.();
    } catch(e) {
        console.error(e);
        this.onStatusChange?.('加载失败');
    }
  }

  // 为指定图层创建独立的 DataSource
  private async _createLayerDataSources(layerIds: string[], flyToFirst: boolean = true) {
    let firstDs: Cesium.DataSource | null = null;
    
    for (const layerId of layerIds) {
      const layer = this.layerManager.getLayer(layerId);
      if (!layer || layer.features.length === 0) continue;
      
      // 为该图层的 features 创建 GeoJSON
      const geojson: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: layer.features,
      };
      
      // 创建独立的 DataSource
      const ds = await Cesium.GeoJsonDataSource.load(geojson, {
        clampToGround: false,
        stroke: Cesium.Color.YELLOW,
        fill: Cesium.Color.WHITE.withAlpha(0.0),
        strokeWidth: 2,
      });
      ds.name = `layer_${layerId}`;
      
      // 关联图层和 DataSource
      this.layerDataSources.set(layerId, ds);
      await this.viewer?.dataSources.add(ds);
      
      if (!firstDs) firstDs = ds;
    }
    
    // 飞到第一个 DataSource
    if (flyToFirst && firstDs) {
      await this.viewer?.flyTo(firstDs);
    }
  }

  // 直接加载GeoJSON数据对象
  async loadGeoJSONData(data: any, sourceName: string = 'data') {
    this.onStatusChange?.('加载中...');
    
    try {
        // 使用LayerManager导入并分类
        const { stats, layerIds } = this.layerManager.importGeoJSON(data, sourceName);
        
        // 为每个图层创建独立的 DataSource
        await this._createLayerDataSources(layerIds);
        
        const summary = [
          stats.building > 0 ? `建筑 ${stats.building}` : '',
          stats.road > 0 ? `道路 ${stats.road}` : '',
          stats.facility > 0 ? `设施 ${stats.facility}` : '',
          stats.vegetation > 0 ? `植被 ${stats.vegetation}` : '',
        ].filter(Boolean).join(', ');
        
        this.onStatusChange?.(`已导入: ${summary}`);
        this.onLayerChange?.();
    } catch(e) {
        console.error(e);
        this.onStatusChange?.('加载失败');
    }
  }

  // 加载 GDB（本地路径）
  async loadGDBFromPath(gdbPath: string, layerName?: string) {
    this.onStatusChange?.('读取 GDB...');
    
    try {
      const url = `${this.backendUrl}/convert/gdb/read?path=${encodeURIComponent(gdbPath)}${layerName ? `&layer=${encodeURIComponent(layerName)}` : ''}`;
      const res = await fetch(url);
      
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }));
        throw new Error(err.detail || 'GDB 读取失败');
      }
      
      const data = await res.json();
      const geojson = data as GeoJSON.FeatureCollection;
      const meta = (data as any)._meta || {};
      const sourceName = gdbPath.split(/[\\/]/).pop()?.replace(/\.gdb$/i, '') || 'GDB';
      
      const featureCount = geojson.features?.length || 0;
      this.onStatusChange?.(`导入图层: ${featureCount} 个要素...`);
      
      const { stats, layerIds } = this.layerManager.importGeoJSON(geojson, sourceName);
      
      const CESIUM_LIMIT = 5000;
      if (featureCount <= CESIUM_LIMIT) {
        // 为每个图层创建独立的 DataSource
        await this._createLayerDataSources(layerIds);
      } else {
        this._renderGeoJSONPreview(geojson);
        // 大数据量时仍然创建 DataSource（但不用于可视化）
        await this._createLayerDataSources(layerIds, false);
        if (geojson.features.length > 0) {
          let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
          for (const f of geojson.features) {
            const coords = this._extractCoords(f.geometry);
            for (const [lon, lat] of coords) {
              minLon = Math.min(minLon, lon);
              maxLon = Math.max(maxLon, lon);
              minLat = Math.min(minLat, lat);
              maxLat = Math.max(maxLat, lat);
            }
          }
          if (this.viewer && minLon < maxLon && minLat < maxLat) {
            this.viewer.camera.flyTo({
              destination: Cesium.Rectangle.fromDegrees(minLon, minLat, maxLon, maxLat),
              duration: 1.5,
            });
          }
        }
      }
      
      const summary = [
        stats.building > 0 ? `建筑 ${stats.building}` : '',
        stats.road > 0 ? `道路 ${stats.road}` : '',
        stats.facility > 0 ? `设施 ${stats.facility}` : '',
        stats.vegetation > 0 ? `植被 ${stats.vegetation}` : '',
        stats.pipeline > 0 ? `管线 ${stats.pipeline}` : '',
        stats.pipePoint > 0 ? `管点 ${stats.pipePoint}` : '',
      ].filter(Boolean).join(', ');
      
      const layerInfo = meta.layers?.length > 1 ? ` (图层: ${meta.layer}, 共${meta.layers.length}个)` : '';
      this.onStatusChange?.(`已导入 ${sourceName}${layerInfo}: ${summary || '无有效数据'}`);
      this.onLayerChange?.();
    } catch(e) {
      console.error('GDB 加载失败:', e);
      this.onStatusChange?.(`加载失败: ${(e as Error).message}`);
    }
  }

  // 加载 GDB 文件（zip 压缩包）
  async loadGDBFile(file: File) {
    this.onStatusChange?.('上传 GDB...');
    
    try {
      const formData = new FormData();
      formData.append('file', file);
      
      const res = await fetch(`${this.backendUrl}/convert/gdb`, {
        method: 'POST',
        body: formData,
      });
      
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }));
        throw new Error(err.detail || 'GDB 转换失败');
      }
      
      const data = await res.json();
      const geojson = data as GeoJSON.FeatureCollection;
      const meta = (data as any)._meta || {};
      const sourceName = file.name.replace(/\.zip$/i, '');
      
      const featureCount = geojson.features?.length || 0;
      this.onStatusChange?.(`导入图层: ${featureCount} 个要素...`);
      
      // 使用 LayerManager 导入并分类
      const { stats, layerIds } = this.layerManager.importGeoJSON(geojson, sourceName);
      
      // 大数据量时用 Three.js 预览
      const CESIUM_LIMIT = 5000;
      if (featureCount <= CESIUM_LIMIT) {
        // 为每个图层创建独立的 DataSource
        await this._createLayerDataSources(layerIds);
      } else {
        this._renderGeoJSONPreview(geojson);
        // 大数据量时仍然创建 DataSource
        await this._createLayerDataSources(layerIds, false);
        // 计算 bbox 并定位
        if (geojson.features.length > 0) {
          let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
          for (const f of geojson.features) {
            const coords = this._extractCoords(f.geometry);
            for (const [lon, lat] of coords) {
              minLon = Math.min(minLon, lon);
              maxLon = Math.max(maxLon, lon);
              minLat = Math.min(minLat, lat);
              maxLat = Math.max(maxLat, lat);
            }
          }
          if (this.viewer && minLon < maxLon && minLat < maxLat) {
            this.viewer.camera.flyTo({
              destination: Cesium.Rectangle.fromDegrees(minLon, minLat, maxLon, maxLat),
              duration: 1.5,
            });
          }
        }
      }
      
      const summary = [
        stats.building > 0 ? `建筑 ${stats.building}` : '',
        stats.road > 0 ? `道路 ${stats.road}` : '',
        stats.facility > 0 ? `设施 ${stats.facility}` : '',
        stats.vegetation > 0 ? `植被 ${stats.vegetation}` : '',
        stats.pipeline > 0 ? `管线 ${stats.pipeline}` : '',
        stats.pipePoint > 0 ? `管点 ${stats.pipePoint}` : '',
      ].filter(Boolean).join(', ');
      
      const layerInfo = meta.layers?.length > 1 ? ` (图层: ${meta.layer})` : '';
      this.onStatusChange?.(`已导入 ${sourceName}${layerInfo}: ${summary || '无有效数据'}`);
      this.onLayerChange?.();
    } catch(e) {
      console.error('GDB 加载失败:', e);
      this.onStatusChange?.(`加载失败: ${(e as Error).message}`);
    }
  }

  // 加载 Shapefile 文件（.shp + .dbf）
  async loadShapefileFiles(files: FileList | File[]) {
    this.onStatusChange?.('解析 Shapefile...');
    
    try {
      // 尝试使用后端 API 进行坐标转换
      const fileArray = Array.from(files);
      const shpFile = fileArray.find(f => f.name.toLowerCase().endsWith('.shp'));
      const sourceName = shpFile?.name.replace(/\.shp$/i, '') || 'shapefile';
      
      let result: { geojson: GeoJSON.FeatureCollection; sourceName: string; bbox?: [number, number, number, number]; transformed?: boolean };
      
      try {
        // 使用后端 GDAL 进行坐标转换
        this.onStatusChange?.('上传并转换坐标...');
        const formData = new FormData();
        for (const f of fileArray) {
          formData.append('files', f);
        }
        
        const resp = await fetch(`${this.backendUrl}/convert/shp`, {
          method: 'POST',
          body: formData,
        });
        
        if (!resp.ok) {
          throw new Error(await resp.text());
        }
        
        const data = await resp.json();
        const meta = data._meta || {};
        
        result = {
          geojson: { type: 'FeatureCollection', features: data.features },
          sourceName,
          transformed: meta.transformed,
        };
        
        if (meta.transformed) {
          console.log(`[SHP] 坐标已从 ${meta.srcSrs} 转换到 WGS84`);
        }
      } catch (backendErr) {
        // 后端不可用时回退到前端解析（无坐标转换）
        console.warn('[SHP] 后端转换失败，回退到前端解析:', backendErr);
        this.onStatusChange?.('使用前端解析...');
        const fallbackResult = await loadShapefile(files, (progress) => {
          this.onStatusChange?.(`读取 ${progress.sourceName}: ${progress.loaded} 条...`);
        });
        result = fallbackResult;
      }
      
      const featureCount = result.geojson.features?.length || 0;
      this.onStatusChange?.(`导入图层: ${featureCount} 个要素...`);
      
      // 使用 LayerManager 导入并分类
      const { stats, layerIds } = this.layerManager.importGeoJSON(result.geojson, result.sourceName);
      
      // 大数据量时用 Three.js 预览代替 Cesium
      const CESIUM_LIMIT = 5000;
      if (featureCount <= CESIUM_LIMIT) {
        // 为每个图层创建独立的 DataSource
        await this._createLayerDataSources(layerIds);
      } else {
        // 大数据量：用 Three.js 线框预览
        this.onStatusChange?.(`渲染预览: ${featureCount} 个要素...`);
        this._renderGeoJSONPreview(result.geojson);
        // 大数据量时仍然创建 DataSource
        await this._createLayerDataSources(layerIds, false);
        
        // 用 bbox 定位
        if (result.bbox && this.viewer) {
          const [west, south, east, north] = result.bbox;
          this.viewer.camera.flyTo({
            destination: Cesium.Rectangle.fromDegrees(west, south, east, north),
            duration: 1.5,
          });
        }
      }
      
      const summary = [
        stats.building > 0 ? `建筑 ${stats.building}` : '',
        stats.road > 0 ? `道路 ${stats.road}` : '',
        stats.facility > 0 ? `设施 ${stats.facility}` : '',
        stats.vegetation > 0 ? `植被 ${stats.vegetation}` : '',
        stats.pipeline > 0 ? `管线 ${stats.pipeline}` : '',
        stats.pipePoint > 0 ? `管点 ${stats.pipePoint}` : '',
      ].filter(Boolean).join(', ');
      
      this.onStatusChange?.(`已导入 ${result.sourceName}: ${summary || '无有效数据'}`);
      this.onLayerChange?.();
    } catch(e) {
      console.error('Shapefile 加载失败:', e);
      this.onStatusChange?.(`加载失败: ${(e as Error).message}`);
    }
  }

  // Three.js GeoJSON 预览（用于大数据量）
  private _previewGroup: THREE.Group | null = null;
  private _previewFeatures: GeoJSON.Feature[] = [];  // 保存原始 features 用于查询属性
  private _previewCenter: { lon: number; lat: number } = { lon: 0, lat: 0 };
  
  private _renderGeoJSONPreview(geojson: GeoJSON.FeatureCollection) {
    if (!this.threeScene) return;
    
    // 清除旧的预览
    if (this._previewGroup) {
      this._disposeObject3D(this._previewGroup);
      this.threeScene.remove(this._previewGroup);
    }
    
    this._previewGroup = new THREE.Group();
    this._previewGroup.name = 'geojson_preview';
    this._previewFeatures = geojson.features;
    
    // 计算中心点
    let sumLon = 0, sumLat = 0, count = 0;
    for (const feature of geojson.features) {
      const coords = this._extractCoords(feature.geometry);
      for (const [lon, lat] of coords) {
        sumLon += lon;
        sumLat += lat;
        count++;
      }
    }
    const centerLon = count > 0 ? sumLon / count : 0;
    const centerLat = count > 0 ? sumLat / count : 0;
    this._previewCenter = { lon: centerLon, lat: centerLat };
    
    // 为每个 feature 创建独立的对象（支持点击选择）
    const lineMaterial = new THREE.LineBasicMaterial({ color: 0xffff00, opacity: 0.8, transparent: true });
    const polygonMaterial = new THREE.LineBasicMaterial({ color: 0x3b82f6, opacity: 0.8, transparent: true });
    
    for (let i = 0; i < geojson.features.length; i++) {
      const feature = geojson.features[i];
      const geom = feature.geometry;
      if (!geom) continue;
      
      const positions: number[] = [];
      
      if (geom.type === 'Point') {
        // 点用小球体表示
        const [lon, lat] = geom.coordinates as [number, number];
        const pos = this._geoToCartesian(lon, lat, centerLon, centerLat);
        const sphere = new THREE.Mesh(
          new THREE.SphereGeometry(2, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0x00ff00 })
        );
        sphere.position.copy(pos);
        sphere.userData.featureIndex = i;
        this._previewGroup.add(sphere);
      } else if (geom.type === 'MultiPoint') {
        for (const coord of geom.coordinates as [number, number][]) {
          const pos = this._geoToCartesian(coord[0], coord[1], centerLon, centerLat);
          const sphere = new THREE.Mesh(
            new THREE.SphereGeometry(2, 8, 8),
            new THREE.MeshBasicMaterial({ color: 0x00ff00 })
          );
          sphere.position.copy(pos);
          sphere.userData.featureIndex = i;
          this._previewGroup.add(sphere);
        }
      } else if (geom.type === 'LineString') {
        this._addLineString(geom.coordinates as [number, number][], positions, centerLon, centerLat);
      } else if (geom.type === 'MultiLineString') {
        for (const line of geom.coordinates as [number, number][][]) {
          this._addLineString(line, positions, centerLon, centerLat);
        }
      } else if (geom.type === 'Polygon') {
        for (const ring of geom.coordinates as [number, number][][]) {
          this._addLineString(ring, positions, centerLon, centerLat);
        }
      } else if (geom.type === 'MultiPolygon') {
        for (const poly of geom.coordinates as [number, number][][][]) {
          for (const ring of poly) {
            this._addLineString(ring, positions, centerLon, centerLat);
          }
        }
      }
      
      // 创建线条对象
      if (positions.length > 0) {
        const bufferGeom = new THREE.BufferGeometry();
        bufferGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        const isPolygon = geom.type === 'Polygon' || geom.type === 'MultiPolygon';
        const line = new THREE.LineSegments(bufferGeom, isPolygon ? polygonMaterial.clone() : lineMaterial.clone());
        line.userData.featureIndex = i;
        this._previewGroup.add(line);
      }
    }
    
    // 放置到中心点的 Cesium 位置
    const cartesian = Cesium.Cartesian3.fromDegrees(centerLon, centerLat, 0);
    this._previewGroup.position.set(cartesian.x, cartesian.y, cartesian.z);
    
    // 旋转到地球切面
    const transform = Cesium.Transforms.eastNorthUpToFixedFrame(cartesian);
    const rotation = new THREE.Matrix4().fromArray(Cesium.Matrix4.toArray(transform));
    rotation.setPosition(0, 0, 0);
    this._previewGroup.setRotationFromMatrix(rotation);
    
    this.threeScene.add(this._previewGroup);
  }
  
  // 点击预览要素获取属性
  pickPreviewFeature(screenX: number, screenY: number): GeoJSON.Feature | null {
    if (!this._previewGroup || !this.camera || !this.renderer) return null;
    
    const rect = this.renderer.domElement.getBoundingClientRect();
    this._mouse.x = ((screenX - rect.left) / rect.width) * 2 - 1;
    this._mouse.y = -((screenY - rect.top) / rect.height) * 2 + 1;
    
    this._raycaster.setFromCamera(this._mouse, this.camera);
    this._raycaster.params.Line = { threshold: 5 }; // 线条拾取容差
    
    const intersects = this._raycaster.intersectObjects(this._previewGroup.children, true);
    if (intersects.length > 0) {
      const hit = intersects[0].object;
      const featureIndex = hit.userData.featureIndex;
      if (featureIndex !== undefined && this._previewFeatures[featureIndex]) {
        return this._previewFeatures[featureIndex];
      }
    }
    return null;
  }
  
  // 高亮预览要素
  private _highlightedPreview: THREE.Object3D | null = null;
  
  highlightPreviewFeature(featureIndex: number) {
    // 恢复之前的高亮
    if (this._highlightedPreview) {
      const mat = (this._highlightedPreview as any).material;
      if (mat) mat.color?.setHex(mat.userData?.originalColor || 0xffff00);
    }
    
    if (!this._previewGroup) return;
    
    // 查找并高亮
    for (const child of this._previewGroup.children) {
      if (child.userData.featureIndex === featureIndex) {
        const mat = (child as any).material;
        if (mat && mat.color) {
          mat.userData = mat.userData || {};
          mat.userData.originalColor = mat.color.getHex();
          mat.color.setHex(0xff0000); // 红色高亮
        }
        this._highlightedPreview = child;
        break;
      }
    }
  }
  
  private _addLineString(coords: [number, number][], positions: number[], centerLon: number, centerLat: number) {
    for (let i = 0; i < coords.length - 1; i++) {
      const p1 = this._geoToCartesian(coords[i][0], coords[i][1], centerLon, centerLat);
      const p2 = this._geoToCartesian(coords[i + 1][0], coords[i + 1][1], centerLon, centerLat);
      positions.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    }
  }
  
  private _geoToCartesian(lon: number, lat: number, centerLon: number, centerLat: number): THREE.Vector3 {
    // 简化计算：以中心点为原点的局部坐标（米）
    const metersPerDegLon = 111320 * Math.cos(centerLat * Math.PI / 180);
    const metersPerDegLat = 110540;
    const x = (lon - centerLon) * metersPerDegLon;
    const y = (lat - centerLat) * metersPerDegLat;
    return new THREE.Vector3(x, y, 0.5); // 稍微抬高避免和地面重叠
  }
  
  private _extractCoords(geometry: any): [number, number][] {
    const coords: [number, number][] = [];
    if (!geometry) return coords;
    
    if (geometry.type === 'Point') {
      coords.push(geometry.coordinates as [number, number]);
    } else if (geometry.type === 'MultiPoint' || geometry.type === 'LineString') {
      coords.push(...(geometry.coordinates as [number, number][]));
    } else if (geometry.type === 'MultiLineString' || geometry.type === 'Polygon') {
      for (const ring of geometry.coordinates as [number, number][][]) {
        coords.push(...ring);
      }
    } else if (geometry.type === 'MultiPolygon') {
      for (const poly of geometry.coordinates as [number, number][][][]) {
        for (const ring of poly) {
          coords.push(...ring);
        }
      }
    }
    return coords;
  }

  // 清除指定类型的生成结果
  clearByType(type: LayerType) {
    if (!this.threeScene) return;
    const objects = this.generatedObjects[type] ?? [];
    for (const obj of objects) {
      this._disposeObject3D(obj);
      this.threeScene.remove(obj);
    }
    this.generatedObjects[type] = [];
    
    // 更新图层生成状态
    for (const layer of this.layerManager.getLayersByType(type)) {
      this.layerManager.setLayerGenerated(layer.id, false);
    }
  }

  // 删除指定图层及其数据
  removeLayer(layerId: string) {
    const layer = this.layerManager.getLayer(layerId);
    if (!layer) return;
    
    // model 类型图层需要清除对应的生成模型
    if (layer.type === 'model') {
      // 查找同名的源图层，确定要清除哪种类型的生成对象
      const allLayers = this.layerManager.getAllLayers();
      const sourceLayer = allLayers.find(l => l.name === layer.name && l.type !== 'model');
      const sourceType = sourceLayer?.type ?? 'building';
      this.clearByType(sourceType);
    } else if (layer.generated) {
      // 对于已生成的矢量图层，清除对应类型的生成结果
      const sameTypeLayers = this.layerManager.getLayersByType(layer.type).filter(l => l.generated);
      if (sameTypeLayers.length === 1) {
        // 只有这一个已生成的图层，清除该类型的所有生成结果
        this.clearByType(layer.type);
      }
      // 同时删除对应的 model 图层
      const modelLayers = this.layerManager.getLayersByType('model').filter(l => l.name === layer.name);
      for (const ml of modelLayers) {
        this.layerManager.removeLayer(ml.id);
      }
    }
    
    // 删除图层关联的 DataSource
    const ds = this.layerDataSources.get(layerId);
    if (ds) {
      this.viewer?.dataSources.remove(ds, true);
      this.layerDataSources.delete(layerId);
    }
    
    this.layerManager.removeLayer(layerId);
    this.onLayerChange?.();
  }

  // 删除指定类型的所有图层
  removeLayersByType(type: LayerType) {
    this.clearByType(type);
    const layers = this.layerManager.getLayersByType(type);
    for (const layer of layers) {
      this.layerManager.removeLayer(layer.id);
    }
    this.onLayerChange?.();
  }

  // 控制指定类型生成结果的显隐
  setTypeVisibility(type: LayerType, visible: boolean) {
    const objects = this.generatedObjects[type] ?? [];
    for (const obj of objects) {
      obj.visible = visible;
    }
  }

  // 控制矢量预览的显隐（DataSource + Three.js preview）- 全局
  setVectorPreviewVisibility(visible: boolean) {
    // 控制 Cesium DataSource
    for (const ds of this.dataSources) {
      ds.show = visible;
    }
    // 控制图层关联的 DataSource
    for (const ds of this.layerDataSources.values()) {
      ds.show = visible;
    }
    // 控制 Three.js 预览组
    if (this._previewGroup) {
      this._previewGroup.visible = visible;
    }
  }

  // 控制指定图层的预览显隐
  setLayerPreviewVisibility(layerId: string, visible: boolean) {
    const ds = this.layerDataSources.get(layerId);
    if (ds) {
      ds.show = visible;
    }
  }

  // 获取矢量预览的当前可见性
  getVectorPreviewVisibility(): boolean {
    // 检查是否有任何可见的预览
    const dsVisible = this.dataSources.some(ds => ds.show);
    const layerDsVisible = Array.from(this.layerDataSources.values()).some(ds => ds.show);
    const previewVisible = this._previewGroup?.visible ?? false;
    return dsVisible || layerDsVisible || previewVisible;
  }

  // 清除所有生成结果
  clearAll() {
    const types: LayerType[] = ['building', 'road', 'facility', 'vegetation', 'pipeline', 'pipePoint', 'model', 'unknown'];
    for (const type of types) {
      this.clearByType(type);
    }
    this.extrudedProps.clear();
    this.buildingFeatureMap.clear();
    this.buildingAttrsMap.clear();
    this.buildingSeedMap.clear();
    this.selectBuilding(null);
  }

  // 清除所有数据和生成结果
  resetAll() {
    this.clearAll();
    this.layerManager.clearAll();
    for (const ds of this.dataSources) {
      this.viewer?.dataSources.remove(ds, true);
    }
    this.dataSources = [];
    // 清除图层关联的 DataSource
    for (const ds of this.layerDataSources.values()) {
      this.viewer?.dataSources.remove(ds, true);
    }
    this.layerDataSources.clear();
    
    // 清除 GeoJSON 预览
    if (this._previewGroup && this.threeScene) {
      this._disposeObject3D(this._previewGroup);
      this.threeScene.remove(this._previewGroup);
      this._previewGroup = null;
    }
  }

  // 导出生成的模型为 GLB 文件
  async exportGLB() {
    // 收集所有生成的对象
    const allObjects: THREE.Object3D[] = [];
    const types: LayerType[] = ['building', 'road', 'facility', 'vegetation', 'pipeline', 'pipePoint'];
    for (const type of types) {
      allObjects.push(...(this.generatedObjects[type] ?? []));
    }
    
    if (allObjects.length === 0) {
      throw new Error('没有可导出的模型，请先生成');
    }
    
    this.onStatusChange?.('正在导出 GLB...');
    
    // 创建一个临时 Group 来包含所有对象
    const exportGroup = new THREE.Group();
    exportGroup.name = 'FakeCity_Export';
    
    // 克隆对象以避免影响原场景
    for (const obj of allObjects) {
      if (obj.visible) {
        exportGroup.add(obj.clone());
      }
    }
    
    // 使用 GLTFExporter 导出
    const exporter = new GLTFExporter();
    
    return new Promise<void>((resolve, reject) => {
      exporter.parse(
        exportGroup,
        (result) => {
          // 生成下载
          let blob: Blob;
          if (result instanceof ArrayBuffer) {
            blob = new Blob([result], { type: 'application/octet-stream' });
          } else {
            const json = JSON.stringify(result, null, 2);
            blob = new Blob([json], { type: 'application/json' });
          }
          
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `fakecity_export_${Date.now()}.glb`;
          a.click();
          URL.revokeObjectURL(url);
          
          this.onStatusChange?.('导出完成');
          setTimeout(() => this.onStatusChange?.(''), 2000);
          resolve();
        },
        (error) => {
          this.onStatusChange?.('导出失败');
          reject(error);
        },
        { binary: true }
      );
    });
  }

  _disposeObject3D(obj: THREE.Object3D) {
    obj.traverse((o: any) => {
      if (o.geometry) { o.geometry.dispose?.(); }
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m.map) m.map.dispose?.();
          m.dispose?.();
        }
      }
    });
  }

  // 停止生成
  async stopGeneration() {
    // 调用后端取消接口
    try {
      await fetch(`${this.backendUrl}/cancel`, { method: 'POST' });
    } catch(e) {
      console.warn('Failed to cancel backend:', e);
    }
    
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
    this._isGenerating = false;
    this.onGeneratingChange?.(false);
    this.clearOutlineEffects();
    this.onStatusChange?.('已停止');
    setTimeout(() => this.onStatusChange?.(''), 2000);
  }

  get isGenerating() {
    return this._isGenerating;
  }

  // 获取图层的字段映射配置
  private _getFieldMappingForType(type: LayerType): import('./LayerManager').FieldMapping {
    const layers = this.layerManager.getLayersByType(type);
    // 合并所有同类型图层的映射配置
    const merged: import('./LayerManager').FieldMapping = {};
    for (const layer of layers) {
      if (layer.fieldMapping) {
        Object.assign(merged, layer.fieldMapping);
      }
    }
    return merged;
  }

  // 单位转换到米
  private _convertToMeters(value: number, unit: 'mm' | 'cm' | 'm' | undefined): number {
    if (!unit || unit === 'm') return value;
    if (unit === 'cm') return value / 100;
    if (unit === 'mm') return value / 1000;
    return value;
  }

  // 根据字段映射从 feature 提取属性值
  private _extractMappedAttrs(feature: any, mapping: import('./LayerManager').FieldMapping): Record<string, any> {
    const props = feature?.properties || {};
    const attrs: Record<string, any> = {};
    
    if (mapping.heightField && props[mapping.heightField] !== undefined) {
      const rawValue = Number(props[mapping.heightField]) || 0;
      attrs.height = this._convertToMeters(rawValue, mapping.heightUnit);
    }
    if (mapping.floorsField && props[mapping.floorsField] !== undefined) {
      attrs.floors = Number(props[mapping.floorsField]) || 1;
    }
    if (mapping.widthField && props[mapping.widthField] !== undefined) {
      const rawValue = Number(props[mapping.widthField]) || 0;
      attrs.width = this._convertToMeters(rawValue, mapping.widthUnit);
    }
    // 管线特有字段
    if (mapping.diameterField && props[mapping.diameterField] !== undefined) {
      const rawValue = Number(props[mapping.diameterField]) || 0;
      attrs.diameter = this._convertToMeters(rawValue, mapping.diameterUnit);
    }
    if (mapping.depthField && props[mapping.depthField] !== undefined) {
      const rawValue = Number(props[mapping.depthField]) || 0;
      attrs.depth = this._convertToMeters(rawValue, mapping.depthUnit);
    }
    if (mapping.materialField && props[mapping.materialField] !== undefined) {
      attrs.material = String(props[mapping.materialField]);
    }
    if (mapping.nameField && props[mapping.nameField] !== undefined) {
      attrs.name = String(props[mapping.nameField]);
    }
    if (mapping.typeField && props[mapping.typeField] !== undefined) {
      attrs.type = String(props[mapping.typeField]);
    }
    
    return attrs;
  }

  // 生成指定类型
  async generateByType(type: LayerType) {
    if (!this.threeScene) return;
    if (this._isGenerating) {
      this.onStatusChange?.('正在生成中，请稍候...');
      return;
    }
    
    const features = this.layerManager.getFeaturesByType(type);
    if (features.length === 0) {
      this.onStatusChange?.(`没有${this.layerManager.getTypeLabel(type)}数据`);
      setTimeout(() => this.onStatusChange?.(''), 2000);
      return;
    }

    // 获取字段映射配置
    const fieldMapping = this._getFieldMappingForType(type);

    this._isGenerating = true;
    this.onGeneratingChange?.(true);
    this._abortController = new AbortController();

    try {
      // 先清除该类型已有的生成结果
      this.clearByType(type);

      this.showOutlineEffects(features);
      this.onStatusChange?.(`生成${this.layerManager.getTypeLabel(type)}中...`);
      await new Promise(r => setTimeout(r, 300));

      // 获取当前类型选中的 RPK
      const rpkId = this.rpkByType[type] || '';
      
      if (type === 'building') {
        // 如果选择了RPK，使用后端生成
        if (rpkId) {
          // 恢复后端生成状态
          fetch(`${this.backendUrl}/resume`, { method: 'POST' }).catch(() => {});
          // 获取第一个建筑图层的名称作为模型图层前缀
          const buildingLayers = this.layerManager.getLayersByType('building');
          const layerName = buildingLayers.length > 0 ? buildingLayers[0].name : 'building';
          await this._generateWithBackend(features, fieldMapping, layerName, type, rpkId);
        } else {
        // 前端生成
          for (const f of features) {
            if (this._abortController?.signal.aborted) break;
            let featureOverride: Overrides | null = null;
            if (this.compiledRule) {
              featureOverride = runRules(this.compiledRule, { props: f.properties || {} });
            }
            // 应用字段映射
            const mappedAttrs = this._extractMappedAttrs(f, fieldMapping);
            if (mappedAttrs.height && featureOverride) {
              featureOverride.height = mappedAttrs.height;
            }
            const group = this._extrudeFromFeature(f, featureOverride);
            if (group) {
              this.generatedObjects.building.push(group);
              this.buildingFeatureMap.set(group, f); // 保存映射
            }
          }
        }
      } else if (type === 'vegetation' || type === 'facility' || type === 'unknown') {
        // 植被/设施/其他类型支持 RPK 后端生成
        if (rpkId) {
          fetch(`${this.backendUrl}/resume`, { method: 'POST' }).catch(() => {});
          const layers = this.layerManager.getLayersByType(type);
          const layerName = layers.length > 0 ? layers[0].name : type;
          await this._generateWithBackend(features, fieldMapping, layerName, type, rpkId);
        } else {
          // 前端暂无生成规则，提示用户选择 RPK
          this.onStatusChange?.(`${this.layerManager.getTypeLabel(type)}需要选择 RPK 规则生成`);
        }
      } else if (type === 'road') {
        // 应用字段映射的宽度
        let roadWidth = this.params.roadWidth;
        if (fieldMapping.widthField) {
          // 使用第一个要素的宽度作为默认值
          const firstWidth = this._extractMappedAttrs(features[0], fieldMapping).width;
          if (firstWidth) roadWidth = firstWidth;
        }
        const roadObjects: THREE.Object3D[] = [];
        processRoads(features, this.threeScene!, roadObjects, {
          road: this._getRoadMat(),
          sidewalk: this._getSidewalkMat(),
          line: this._getLaneLineMat()
        }, roadWidth);
        this.generatedObjects.road.push(...roadObjects);
      } else if (type === 'pipeline') {
        // 管线生成 - 应用字段映射
        const mappedFeatures = features.map(f => {
          const mapped = this._extractMappedAttrs(f, fieldMapping);
          // 将映射的属性合并到 feature.properties
          return {
            ...f,
            properties: {
              ...f.properties,
              ...(mapped.diameter ? { diameter: mapped.diameter } : {}),
              ...(mapped.depth ? { depth: mapped.depth } : {}),
              ...(mapped.material ? { material: mapped.material } : {}),
              ...(mapped.type ? { pipeType: mapped.type } : {}),
            }
          };
        });
        const pipelineObjects = this._generatePipelines(mappedFeatures);
        this.generatedObjects.pipeline.push(...pipelineObjects);
      } else if (type === 'pipePoint') {
        // 管点附属物生成
        const pipePointObjects = this._generatePipePoints(features);
        this.generatedObjects.pipePoint.push(...pipePointObjects);
      }

      // 更新图层生成状态
      if (!this._abortController?.signal.aborted) {
        for (const layer of this.layerManager.getLayersByType(type)) {
          this.layerManager.setLayerGenerated(layer.id, true);
        }
        this.onStatusChange?.(`${this.layerManager.getTypeLabel(type)}生成完成`);
      }
    } catch (e: any) {
      if (e.name !== 'AbortError') {
        console.error('Generation error:', e);
        this.onStatusChange?.(`生成失败: ${e.message}`);
      }
    } finally {
      this._isGenerating = false;
      this.onGeneratingChange?.(false);
      this._abortController = null;
      this.clearOutlineEffects(true);
      // 清除状态
      setTimeout(() => {
        if (!this._isGenerating) this.onStatusChange?.('');
      }, 3000);
    }
  }

  // 带超时的fetch
  private async _fetchWithTimeout(url: string, options: RequestInit, timeout: number): Promise<Response> {
    // 如果已经取消，立即抛出
    if (this._abortController?.signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    
    const timeoutId = setTimeout(() => {
      this._abortController?.abort();
    }, timeout);
    
    try {
      const response = await fetch(url, {
        ...options,
        signal: this._abortController?.signal,
      });
      return response;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // 使用后端生成（支持建筑/植被/设施等类型）
  private async _generateWithBackend(features: any[], fieldMapping: import('./LayerManager').FieldMapping = {}, layerName: string, type: LayerType, rpkId: string) {
    const loader = new GLTFLoader();
    
    // 收集所有待生成的任务
    const tasks: Array<{
      footprint: number[][];
      originLon: number;
      originLat: number;
      feature: any; // 保存原始 feature
      mappedAttrs: Record<string, any>; // 映射后的属性
    }> = [];
    
    for (const f of features) {
      const geom = f?.geometry;
      if (!geom) continue;
      
      const polygons = geom.type === 'Polygon' ? [geom.coordinates] 
        : geom.type === 'MultiPolygon' ? geom.coordinates : [];
      
      for (const polyCoords of polygons) {
        const outer = polyCoords[0];
        if (!outer || outer.length < 3) continue;
        
        let lonSum = 0, latSum = 0;
        for (const [lon, lat] of outer) { lonSum += lon; latSum += lat; }
        const originLon = lonSum / outer.length;
        const originLat = latSum / outer.length;
        
        const { inv } = Utils.makeEnuGroup(originLon, originLat, 0);
        const footprint: number[][] = [];
        for (const [lon, lat] of outer) {
          const p = Cesium.Cartesian3.fromDegrees(lon, lat, 0);
          const v4 = new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(inv);
          footprint.push([v4.x, v4.y]);
        }
        
        tasks.push({ footprint, originLon, originLat, feature: f, mappedAttrs: this._extractMappedAttrs(f, fieldMapping) });
      }
    }
    
    if (tasks.length === 0) return;
    
    let completed = 0, success = 0, failed = 0;
    const glbUrls: string[] = [];
    
    // 串行执行任务
    for (const task of tasks) {
      // 检查是否已取消
      if (this._abortController?.signal.aborted) {
        this.onStatusChange?.(`已停止: ${success}成功, ${failed}失败`);
        return;
      }
      
      try {
        this.onStatusChange?.(`生成${this.layerManager.getTypeLabel(type)} ${completed + 1}/${tasks.length}...`);
        
        const seed = Math.floor(Math.random() * 10000);
        const attrs = task.mappedAttrs || {};  // 使用映射的属性
        
        const resp = await this._fetchWithTimeout(
          `${this.backendUrl}/generate`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              footprint: task.footprint,
              rpkId: rpkId,
              startRule: 'Lot',
              attrs,
              seed,
              origin: { lon: task.originLon, lat: task.originLat, h: 0 },
            })
          },
          this.REQUEST_TIMEOUT
        );
        
        if (!resp.ok) {
          if (resp.status === 499) {
            throw new Error('499 cancelled');
          }
          throw new Error(await resp.text());
        }
        
        const result = await resp.json();
        const glbUrl = `${this.backendUrl}${result.glbUrl}`;
        
        // 加载GLB前再次检查取消状态
        if (this._abortController?.signal.aborted) {
          this.onStatusChange?.(`已停止: ${success}成功, ${failed}失败`);
          return;
        }
        
        const gltf = await new Promise<any>((resolve, reject) => {
          loader.load(glbUrl, resolve, undefined, reject);
        });
        
        // 加载完成后再次检查
        if (this._abortController?.signal.aborted) {
          this.onStatusChange?.(`已停止: ${success}成功, ${failed}失败`);
          return;
        }
        
        const { group } = Utils.makeEnuGroup(task.originLon, task.originLat, 0);
        // Y-up 转 Z-up
        gltf.scene.rotation.x = this.params.flipGlbModel ? Math.PI / 2 : -Math.PI / 2;
        group.add(gltf.scene);
        // Z轴镜像修复纹理方向
        gltf.scene.scale.z = -1;
        // Y轴旋转
        gltf.scene.rotation.y = this.params.glbRotationY ?? 0;
        
        this.threeScene!.add(group);
        this.generatedObjects[type].push(group);
        this.buildingFeatureMap.set(group, task.feature); // 保存映射
        this.buildingAttrsMap.set(group, attrs);  // 保存属性
        this.buildingSeedMap.set(group, seed);    // 保存 seed
        glbUrls.push(glbUrl);  // 收集GLB URL
        success++;
        
        // 移除对应的光效
        this.removeOutlineEffect(completed);
      } catch(e: any) {
        if (e.name === 'AbortError') {
          this.onStatusChange?.(`已停止: ${success}成功, ${failed}失败`);
          return;
        }
        // 499 是后端取消状态码
        if (e.message?.includes('499') || e.message?.includes('cancelled')) {
          this.onStatusChange?.(`已停止: ${success}成功, ${failed}失败`);
          return;
        }
        console.error('Backend generation failed:', e);
        failed++;
        // 失败也移除光效
        this.removeOutlineEffect(completed);
      }
      completed++;
    }
    
    this.onStatusChange?.(`${this.layerManager.getTypeLabel(type)}生成完成: ${success}成功, ${failed}失败`);
    
    // 创建模型图层（与矢量图层同名，但类型为 model）
    if (glbUrls.length > 0 && layerName) {
      this.layerManager.addModelLayer(layerName, glbUrls);
    }
  }

  // 管线预处理配置
  pipelinePreprocessOptions: PreprocessOptions = {
    simplifyTolerance: 0.5,     // 点简化容差（米）
    snapTolerance: 1.0,         // 端点对齐容差（米）
    minSegmentLength: 0.5,      // 最小管段长度（米）
    minBendAngle: 10,           // 最小折角（度）- 接近直线的拐点会被移除
    maxBendAngle: 160,          // 最大折角（度）- 接近折返的拐点会被移除
    minSegmentForElbow: 1.5,    // 弯头安全段长（米）- 太短的段无法生成弯头
    fillMissingAttrs: true,     // 自动补全属性
    smoothDepth: true,          // 深度平滑
    depthJumpThreshold: 2.0,    // 深度突变阈值（米）
  };
  
  // 是否启用管线预处理
  enablePipelinePreprocess = true;

  // 生成管线
  private _generatePipelines(features: any[]): THREE.Object3D[] {
    if (!this.threeScene) return [];

    console.log('[Pipeline] 开始生成管线, 特征数:', features.length);

    // 数据预处理
    let processedFeatures = features;
    if (this.enablePipelinePreprocess) {
      // 先进行诊断
      const diagnostic = diagnosePipelines(features as PipelineFeature[]);
      console.log('[Pipeline] 数据诊断:', diagnostic.summary);
      if (diagnostic.issues.length > 0) {
        console.log('[Pipeline] 发现问题:', diagnostic.issues.length, '个');
        diagnostic.issues.slice(0, 10).forEach(issue => {
          console.log(`  - [${issue.severity}] ${issue.message}`);
        });
        if (diagnostic.issues.length > 10) {
          console.log(`  ... 和 ${diagnostic.issues.length - 10} 个其他问题`);
        }
      }
      
      // 执行预处理
      const { features: preprocessed, stats } = preprocessPipelines(
        features as PipelineFeature[],
        this.pipelinePreprocessOptions
      );
      processedFeatures = preprocessed;
      
      this.onStatusChange?.(`管线预处理: 移除 ${stats.pointsRemoved} 个点, 对齐 ${stats.endpointsSnapped} 个端点, 修复 ${stats.attrsFixed} 个属性`);
    }

    // 计算原点（使用所有特征的范围中心）
    let minLng = Infinity, maxLng = -Infinity;
    let minLat = Infinity, maxLat = -Infinity;

    for (const f of processedFeatures) {
      const geom = f.geometry;
      if (!geom) continue;
      const coords = geom.type === 'MultiLineString'
        ? geom.coordinates.flat()
        : geom.coordinates;
      for (const c of coords) {
        minLng = Math.min(minLng, c[0]);
        maxLng = Math.max(maxLng, c[0]);
        minLat = Math.min(minLat, c[1]);
        maxLat = Math.max(maxLat, c[1]);
      }
    }

    if (!isFinite(minLng) || !isFinite(minLat)) {
      console.warn('[Pipeline] 无有效坐标');
      return [];
    }

    const originLng = (minLng + maxLng) / 2;
    const originLat = (minLat + maxLat) / 2;

    console.log('[Pipeline] 原点:', originLng, originLat);

    // 调用管线渲染器
    const pipelineObjects = renderPipelines(processedFeatures as PipelineFeature[], {
      originLng,
      originLat,
    });

    console.log('[Pipeline] 生成对象数:', pipelineObjects.length);

    // 创建 ENU group 并添加到场景
    const { group } = Utils.makeEnuGroup(originLng, originLat, 0);
    for (const obj of pipelineObjects) {
      group.add(obj);
      console.log('[Pipeline] 添加到 ENU group:', obj.name, obj.children.length, '子对象');
    }
    
    this.threeScene.add(group);
    return [group];
  }

  // 生成管点附属物
  private _generatePipePoints(features: any[]): THREE.Object3D[] {
    if (!this.threeScene) return [];

    console.log('[PipePoint] 开始生成管点附属物, 特征数:', features.length);

    // 计算原点
    let minLng = Infinity, maxLng = -Infinity;
    let minLat = Infinity, maxLat = -Infinity;

    for (const f of features) {
      const geom = f.geometry;
      if (!geom || geom.type !== 'Point') continue;
      const [lng, lat] = geom.coordinates;
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }

    if (!isFinite(minLng) || !isFinite(minLat)) {
      console.warn('[PipePoint] 无有效坐标');
      return [];
    }

    const originLng = (minLng + maxLng) / 2;
    const originLat = (minLat + maxLat) / 2;

    // 创建 ENU group
    const { group } = Utils.makeEnuGroup(originLng, originLat, 0);

    // 坐标转换函数
    const lngLatToLocal = (lng: number, lat: number, alt: number): THREE.Vector3 => {
      const originCartesian = Cesium.Cartesian3.fromDegrees(originLng, originLat, 0);
      const targetCartesian = Cesium.Cartesian3.fromDegrees(lng, lat, alt);
      const transform = Cesium.Transforms.eastNorthUpToFixedFrame(originCartesian);
      const inverseTransform = Cesium.Matrix4.inverse(transform, new Cesium.Matrix4());
      const localCartesian = Cesium.Matrix4.multiplyByPoint(inverseTransform, targetCartesian, new Cesium.Cartesian3());
      return new THREE.Vector3(localCartesian.x, localCartesian.y, localCartesian.z);
    };

    const radius = PIPE_DEFAULTS.diameter / 2;
    const depth = PIPE_DEFAULTS.depth;

    for (const f of features) {
      const geom = f.geometry;
      if (!geom || geom.type !== 'Point') continue;

      const props = f.properties || {};
      const [lng, lat] = geom.coordinates;
      const alt = geom.coordinates[2] ?? depth;
      const pos = lngLatToLocal(lng, lat, alt);

      // 根据 nodeType 或 amenity 属性选择附属物类型
      const nodeType = (props.nodeType || props.amenity || props.type || '').toLowerCase();
      
      let accessory: THREE.Group | null = null;
      let actualType = nodeType;

      if (nodeType.includes('gate') || nodeType.includes('valve')) {
        accessory = createGateValve(radius);
        actualType = 'gate_valve';
      } else if (nodeType.includes('ball')) {
        accessory = createBallValve(radius);
        actualType = 'ball_valve';
      } else if (nodeType.includes('butterfly')) {
        accessory = createButterflyValve(radius);
        actualType = 'butterfly_valve';
      } else if (nodeType.includes('manhole') || nodeType.includes('well') || nodeType.includes('drain')) {
        accessory = createManhole(radius, 2);
        actualType = 'manhole';
      } else if (nodeType.includes('hydrant') || nodeType.includes('fire')) {
        accessory = createFireHydrant();
        actualType = 'hydrant';
      } else if (nodeType.includes('meter') || nodeType.includes('flow')) {
        accessory = createFlowMeter(radius);
        actualType = 'flow_meter';
      } else if (nodeType.includes('lamp') || nodeType.includes('light') || nodeType.includes('street_lamp')) {
        accessory = createStreetLamp(6);
        actualType = 'street_lamp';
      } else if (nodeType.includes('electric') || nodeType.includes('power') || nodeType.includes('transformer')) {
        accessory = createElectricalBox();
        actualType = 'electrical_box';
      } else {
        // 无类型时随机分配
        const types = ['gate_valve', 'ball_valve', 'butterfly_valve', 'manhole', 'hydrant', 'flow_meter', 'street_lamp', 'electrical_box'];
        const randomType = types[Math.floor(Math.random() * types.length)];
        actualType = randomType;
        switch (randomType) {
          case 'gate_valve': accessory = createGateValve(radius); break;
          case 'ball_valve': accessory = createBallValve(radius); break;
          case 'butterfly_valve': accessory = createButterflyValve(radius); break;
          case 'manhole': accessory = createManhole(radius, 2); break;
          case 'hydrant': accessory = createFireHydrant(); break;
          case 'flow_meter': accessory = createFlowMeter(radius); break;
          case 'street_lamp': accessory = createStreetLamp(6); break;
          case 'electrical_box': accessory = createElectricalBox(); break;
        }
      }

      if (accessory) {
        accessory.position.copy(pos);
        // Y-up -> Z-up（向上为 +Z）
        accessory.rotation.x = Math.PI / 2;
        accessory.userData = { ...props, featureType: 'pipePoint', accessoryType: actualType };
        group.add(accessory);
        console.log('[PipePoint] 添加附属物:', actualType, 'at', pos.toArray());
      }
    }

    if (group.children.length > 0) {
      this.threeScene.add(group);
      console.log('[PipePoint] 生成完成, 共', group.children.length, '个附属物');
      return [group];
    }

    return [];
  }

  // 生成所有类型
  async generateAll() {
    const types: LayerType[] = ['building', 'road', 'facility', 'vegetation', 'pipeline', 'pipePoint'];
    for (const type of types) {
      const features = this.layerManager.getFeaturesByType(type);
      if (features.length > 0) {
        await this.generateByType(type);
      }
    }
  }

  _getWallMat(type: string) {
    const key = `wall_${type}`;
    if (!this.materialCache[key]) {
      const conf = WALL_COLORS[type] || WALL_COLORS.brick;
      const tex = createBrickTexture({ 
          colorA: conf.colorA, 
          colorB: conf.colorB, 
          lineColor: conf.lineColor, 
          anisotropy: this.renderer?.capabilities.getMaxAnisotropy() || 1 
      });
      this.textureCache[key] = tex;
      this.materialCache[key] = new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, metalness: 0.0, roughness: 0.95 });
    }
    return this.materialCache[key] as THREE.MeshStandardMaterial;
  }

  _getRoadMat() {
    const key = 'road_asphalt';
    if (!this.materialCache[key]) {
      const tex = createAsphaltTexture({ anisotropy: this.renderer?.capabilities.getMaxAnisotropy() || 1 });
      this.textureCache[key] = tex;
      this.materialCache[key] = new THREE.MeshStandardMaterial({
        map: tex, color: 0xffffff, metalness: 0.0, roughness: 1.0,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
      });
    }
    return this.materialCache[key] as THREE.MeshStandardMaterial;
  }

  _getSidewalkMat() {
    const key = 'sidewalk_pavement';
    if (!this.materialCache[key]) {
      const tex = createPavementTexture({ anisotropy: this.renderer?.capabilities.getMaxAnisotropy() || 1 });
      this.textureCache[key] = tex;
      this.materialCache[key] = new THREE.MeshStandardMaterial({
        map: tex, color: 0xffffff, metalness: 0.0, roughness: 0.95,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
      });
    }
    return this.materialCache[key] as THREE.MeshStandardMaterial;
  }

  _getLaneLineMat() {
    const key = 'lane_line';
    if (!this.materialCache[key]) {
      this.materialCache[key] = new THREE.MeshBasicMaterial({
        color: 0xffffff, side: THREE.DoubleSide, depthWrite: true,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
      });
    }
    return this.materialCache[key] as THREE.MeshBasicMaterial;
  }

  // 创建立体发光墙材质
  createGlowWallMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0x0088aa) },      // 更柔和的蓝色
        uGlowColor: { value: new THREE.Color(0x00aacc) },  // 降低亮度
        uOpacity: { value: 0.6 },                          // 降低整体透明度
        uMaxHeight: { value: 50.0 },
      },
      vertexShader: `
        attribute float lineDistance;
        attribute float vertexHeight;
        varying float vLineDistance;
        varying float vHeight;
        varying float vNormalizedHeight;
        uniform float uTime;
        uniform float uMaxHeight;
        void main() {
          vLineDistance = lineDistance;
          vHeight = vertexHeight;
          // 呼吸效果 - 高度随时间脉动
          float breathe = 0.6 + 0.4 * sin(uTime * 2.0);
          float animatedHeight = vertexHeight * breathe;
          vNormalizedHeight = animatedHeight / (uMaxHeight * breathe);
          vec3 pos = position;
          pos.z = animatedHeight;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec3 uGlowColor;
        uniform float uOpacity;
        varying float vLineDistance;
        varying float vHeight;
        varying float vNormalizedHeight;
        void main() {
          // 垂直渐变 - 底部亮，顶部淡
          float heightFade = 1.0 - vNormalizedHeight * 0.9;
          // 流动光波
          float flow = fract(vLineDistance * 0.015 - uTime * 1.0);
          float flowGlow = smoothstep(0.0, 0.2, flow) * smoothstep(0.5, 0.2, flow);
          // 垂直扫描光波
          float scanWave = fract(vNormalizedHeight * 2.0 - uTime * 0.6);
          float scanGlow = smoothstep(0.0, 0.15, scanWave) * smoothstep(0.3, 0.15, scanWave);
          // 边缘发光 - 降低强度
          float edgeGlow = pow(1.0 - vNormalizedHeight, 2.0) * 0.25;
          // 混合颜色
          vec3 finalColor = mix(uColor, uGlowColor, flowGlow * 0.4 + scanGlow * 0.3);
          finalColor += uGlowColor * edgeGlow * 0.5;
          // 最终透明度 - 降低整体亮度
          float alpha = uOpacity * heightFade * (0.25 + flowGlow * 0.25 + scanGlow * 0.15 + edgeGlow);
          gl_FragColor = vec4(finalColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  }

  showOutlineEffects(features: any[]) {
    if (!this.threeScene) return;
    this.clearOutlineEffects();

    let lonSum = 0, latSum = 0, count = 0;
    for (const feat of features) {
      const geom = feat?.geometry;
      if (!geom) continue;
      const collectCoords = (coords: number[][]) => {
        for (const [lon, lat] of coords) {
          lonSum += lon; latSum += lat; count++;
        }
      };
      if (geom.type === 'Polygon') collectCoords(geom.coordinates[0]);
      else if (geom.type === 'MultiPolygon') {
        for (const poly of geom.coordinates) collectCoords(poly[0]);
      } else if (geom.type === 'LineString') collectCoords(geom.coordinates);
      else if (geom.type === 'MultiLineString') {
        for (const line of geom.coordinates) collectCoords(line);
      }
    }

    if (count === 0) return;
    const origin = { lon: lonSum / count, lat: latSum / count };

    const wallHeight = 50; // 光墙高度
    
    const createPoly = (ring: number[][]) => {
        const { group, inv } = Utils.makeEnuGroup(origin.lon, origin.lat, 0);
        const pts = Utils.ringToLocalXY(ring, inv);
        if (pts.length < 3) return;
        
        // 创建立体墙面几何体
        const positions: number[] = [];
        const lineDistances: number[] = [];
        const vertexHeights: number[] = [];
        const indices: number[] = [];
        
        let totalDist = 0;
        const n = pts.length;
        
        for (let i = 0; i <= n; i++) {
            const p = pts[i % n];
            const prevP = pts[(i - 1 + n) % n];
            if (i > 0) {
                totalDist += Math.hypot(p.x - prevP.x, p.y - prevP.y);
            }
            
            // 每个点创建底部和顶部两个顶点
            // 底部顶点
            positions.push(p.x, p.y, 0);
            lineDistances.push(totalDist);
            vertexHeights.push(0);
            // 顶部顶点
            positions.push(p.x, p.y, wallHeight);
            lineDistances.push(totalDist);
            vertexHeights.push(wallHeight);
            
            // 创建三角形面
            if (i > 0) {
                const base = (i - 1) * 2;
                // 两个三角形组成一个矩形面
                indices.push(base, base + 2, base + 1);
                indices.push(base + 1, base + 2, base + 3);
            }
        }
        
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('lineDistance', new THREE.Float32BufferAttribute(lineDistances, 1));
        geo.setAttribute('vertexHeight', new THREE.Float32BufferAttribute(vertexHeights, 1));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        
        const mat = this.createGlowWallMaterial();
        mat.uniforms.uMaxHeight.value = wallHeight;
        const mesh = new THREE.Mesh(geo, mat);
        group.add(mesh);
        this.threeScene?.add(group);
        this.outlineEffects.push(group);
    };

    const createLine = (coords: number[][]) => {
        const { group, inv } = Utils.makeEnuGroup(origin.lon, origin.lat, 0);
        const positions: number[] = [];
        const lineDistances: number[] = [];
        const vertexHeights: number[] = [];
        const indices: number[] = [];
        
        let totalDist = 0;
        const pts: THREE.Vector2[] = [];
        
        for (let i = 0; i < coords.length; i++) {
            const [lon, lat, h=0] = coords[i];
            const p = Cesium.Cartesian3.fromDegrees(lon, lat, h);
            const v4 = new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(inv);
            pts.push(new THREE.Vector2(v4.x, v4.y));
            
            if (i > 0) {
                totalDist += pts[i].distanceTo(pts[i-1]);
            }
            
            // 底部和顶部顶点
            positions.push(v4.x, v4.y, 0);
            lineDistances.push(totalDist);
            vertexHeights.push(0);
            positions.push(v4.x, v4.y, wallHeight);
            lineDistances.push(totalDist);
            vertexHeights.push(wallHeight);
            
            if (i > 0) {
                const base = (i - 1) * 2;
                indices.push(base, base + 2, base + 1);
                indices.push(base + 1, base + 2, base + 3);
            }
        }
        
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('lineDistance', new THREE.Float32BufferAttribute(lineDistances, 1));
        geo.setAttribute('vertexHeight', new THREE.Float32BufferAttribute(vertexHeights, 1));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        
        const mat = this.createGlowWallMaterial();
        mat.uniforms.uMaxHeight.value = wallHeight;
        const mesh = new THREE.Mesh(geo, mat);
        group.add(mesh);
        this.threeScene?.add(group);
        this.outlineEffects.push(group);
    };

    for (const feat of features) {
        const geom = feat?.geometry;
        if (!geom) continue;
        if (geom.type === 'Polygon') createPoly(geom.coordinates[0]);
        else if (geom.type === 'MultiPolygon') for(const p of geom.coordinates) createPoly(p[0]);
        else if (geom.type === 'LineString') createLine(geom.coordinates);
        else if (geom.type === 'MultiLineString') for(const l of geom.coordinates) createLine(l);
    }

    this.outlineStartTime = performance.now();
    this._animateOutlines();
  }

  _animateOutlines = () => {
      if (this.outlineEffects.length === 0) return;
      const elapsed = (performance.now() - this.outlineStartTime) / 1000;
      for (const group of this.outlineEffects) {
          if (!group) continue;
          group.traverse((obj: any) => {
              if (obj.material && obj.material.uniforms) {
                  obj.material.uniforms.uTime.value = elapsed;
              }
          });
      }
      this.outlineAnimationId = requestAnimationFrame(this._animateOutlines);
  }

  // 移除单个光效
  removeOutlineEffect(index: number) {
      if (!this.threeScene || index < 0 || index >= this.outlineEffects.length) return;
      const group = this.outlineEffects[index];
      if (group) {
          this._disposeObject3D(group);
          this.threeScene.remove(group);
          this.outlineEffects[index] = null as any; // 标记为已移除
      }
  }

  clearOutlineEffects(fadeOut = false) {
      if (this.outlineAnimationId) {
          cancelAnimationFrame(this.outlineAnimationId);
          this.outlineAnimationId = null;
      }
      if (fadeOut && this.outlineEffects.length > 0) {
          const fadeStart = performance.now();
          const fadeDuration = 500;
          const fadeStep = () => {
              const progress = Math.min(1, (performance.now() - fadeStart) / fadeDuration);
              const alpha = 1 - progress;
              for (const group of this.outlineEffects) {
                  if (!group) continue;
                  group.traverse((obj: any) => {
                      if (obj.material && obj.material.uniforms) obj.material.uniforms.uOpacity.value = alpha;
                  });
              }
              if (progress < 1) requestAnimationFrame(fadeStep);
              else this._removeOutlineObjects();
          };
          fadeStep();
      } else {
          this._removeOutlineObjects();
      }
  }

  _removeOutlineObjects() {
      if (!this.threeScene) return;
      for (const group of this.outlineEffects) {
          if (!group) continue; // 跳过已移除的null项
          this._disposeObject3D(group);
          this.threeScene.remove(group);
      }
      this.outlineEffects = [];
  }

  _extrudeFromFeature(feat: any, featureOverride: Overrides | null): THREE.Object3D | null {
    if (!this.threeScene) return null;
    const geom = feat?.geometry;
    if (!geom) return null;
    const props = feat?.properties || {};
    
    let lvlH = Number(featureOverride?.levelH);
    if (!isFinite(lvlH)) lvlH = Number(this.params.defaultLevelHeight);
    if (!isFinite(lvlH)) lvlH = 2.8 + Math.random() * 0.7;

    let h = Number(props?.height);
    if (!isFinite(h)) h = Number(featureOverride?.height);
    let levels = Number(props?.levels);
    if (!isFinite(levels)) levels = Number(featureOverride?.levels);
    
    if (!isFinite(h) && isFinite(levels)) h = levels * lvlH;
    if (!isFinite(h)) {
        const rndLv = 4 + Math.floor(Math.random() * 6);
        h = rndLv * lvlH;
    }
    if (!isFinite(h)) h = ((featureOverride?.height ?? Number(this.params.defaultHeight)) || 20);
    const minH = Number(this.params.minHeight) || 0;
    const maxH = Number(this.params.maxHeight) || 1e6;
    h = Math.min(Math.max(h, minH), maxH);
    
    const minBase = Number(props?.min_height);
    if (isFinite(minBase) && minBase > 0) h = Math.max(0, h - minBase);

    // Apply rule overrides to params temporarily for this feature (simplified)
    // Ideally we should pass specific params to generation functions
    
    const extrudeOnePolygon = (polyCoords: number[][][]): THREE.Object3D | null => {
      const outer = polyCoords[0];
      if (!outer || outer.length < 3) return null;
      let lonSum = 0, latSum = 0;
      for (const [lon, lat] of outer) { lonSum += lon; latSum += lat; }
      const lon0 = lonSum / outer.length;
      const lat0 = latSum / outer.length;

      const { group, inv } = Utils.makeEnuGroup(lon0, lat0, 0);
      const shapePts = Utils.ringToLocalXY(outer, inv);
      const shape = new THREE.Shape(shapePts);
      for (let i = 1; i < polyCoords.length; i++) {
        const holeRing = polyCoords[i];
        const holePts = Utils.ringToLocalXY(holeRing, inv);
        const hole = new THREE.Path(holePts);
        shape.holes.push(hole);
      }

      const extrudeGeom = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      
      let wallMat: THREE.MeshStandardMaterial;
      if (this.params.useProceduralTex) {
        wallMat = this._getWallMat(this.params.wallTex);
        (wallMat.map as THREE.Texture).repeat.set(this.params.wallScale, this.params.wallScale);
      } else {
        wallMat = new THREE.MeshStandardMaterial({ 
            color: new THREE.Color(this.params.color), 
            wireframe: this.params.wireframe, metalness: 0.1, roughness: 0.9 
        });
      }
      
      const roofColor = ROOF_COLORS[this.params.roofTex] ?? 0xc8c8c8;
      const capMat = new THREE.MeshStandardMaterial({ color: roofColor, metalness: 0.0, roughness: 0.9 });
      const mesh = new THREE.Mesh(extrudeGeom, [capMat, wallMat]);
      mesh.castShadow = this.renderSettings.shadows;
      mesh.receiveShadow = this.renderSettings.shadows;
      group.add(mesh);

      // Roof
      const roofMesh = this._buildGabledRoof(shapePts, h);
      if (roofMesh) {
          if (this.params.useProceduralTex) {
             const roofTex = createRoofTileTexture({ anisotropy: this.renderer?.capabilities.getMaxAnisotropy() || 1 });
             roofTex.repeat.set(this.params.roofScale, this.params.roofScale);
             (roofMesh.material as THREE.MeshStandardMaterial).map = roofTex;
             (roofMesh.material as THREE.MeshStandardMaterial).color = new THREE.Color(0xffffff);
          }
          roofMesh.renderOrder = 1;
          roofMesh.castShadow = this.renderSettings.shadows;
          roofMesh.receiveShadow = this.renderSettings.shadows;
          group.add(roofMesh);
          
          const skirt = this._buildRoofSkirt(shapePts, h, roofMesh);
          if (skirt) {
              if (this.params.useProceduralTex) {
                  const skirtTex = createRoofTileTexture({ anisotropy: this.renderer?.capabilities.getMaxAnisotropy() || 1 });
                  skirtTex.repeat.set(this.params.roofScale, this.params.roofScale);
                  (skirt.material as THREE.MeshStandardMaterial).map = skirtTex;
                  (skirt.material as THREE.MeshStandardMaterial).color = new THREE.Color(0xffffff);
              }
              skirt.castShadow = this.renderSettings.shadows;
              skirt.receiveShadow = this.renderSettings.shadows;
              group.add(skirt);
          }
      }

      // Facade Generation
      try {
        const nPts = shapePts.length;
        const center = new THREE.Vector2(0,0);
        for (const p of shapePts) { center.x+=p.x; center.y+=p.y; }
        center.multiplyScalar(1/Math.max(1,nPts));
        
        for (let i=0;i<nPts;i++){
          const a = shapePts[i];
          const b = shapePts[(i+1)%nPts];
          const edge = new THREE.Vector2().subVectors(b,a);
          const L = edge.length();
          if (L < 2.0) continue;
          
          const edgeDir = edge.clone().multiplyScalar(1/L);
          const nCand = new THREE.Vector2(-edgeDir.y, edgeDir.x);
          const mid = new THREE.Vector2((a.x+b.x)/2, (a.y+b.y)/2);
          const toOut = new THREE.Vector2().subVectors(mid, center);
          const outward = (toOut.dot(nCand) > 0) ? nCand : nCand.multiplyScalar(-1);

          let tex: THREE.Texture | null = null;
          if (this.params.useProceduralTex) {
            const style = (this.params as any).facadeStyle ?? 'residential';
            const wwr = (this.params as any).facadeWWR ?? 0.5;
            const windowColor = WINDOW_COLORS[this.params.windowTex] ?? '#7aa7d9';
            const wallOpts = WALL_COLORS[this.params.wallTex] || WALL_COLORS.brick;
            const wwrKey = Math.round(wwr * 20) / 20;
            const tileKey = `facade_${style}_${wwrKey}_${this.params.wallTex}_${this.params.windowTex}`;
            
            if (!this.textureCache[tileKey]) {
              this.textureCache[tileKey] = createFacadeTexture(this.params.moduleW, lvlH, {
                levels: 1, levelH: lvlH, moduleW: this.params.moduleW, style, wwr: wwrKey,
                wallColor: wallOpts.colorA, windowColor, anisotropy: this.renderer?.capabilities.getMaxAnisotropy() || 1,
              });
            }
            tex = this.textureCache[tileKey];
          }

          const eps = 0.15;
          const pos = new Float32Array([0, 0, 0, L, 0, 0, L, 0, h, 0, 0, h]);
          const idx = new Uint16Array([0,2,1, 0,3,2]);
          const uv = new Float32Array([0,0, 1,0, 1,1, 0,1]);
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(pos,3));
          geo.setIndex(new THREE.BufferAttribute(idx,1));
          geo.setAttribute('uv', new THREE.BufferAttribute(uv,2));
          geo.computeVertexNormals();
          
          const m = new THREE.MeshStandardMaterial({
            color: 0xffffff, metalness: 0.0, roughness: 0.95, side: THREE.DoubleSide,
            polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
          });
          if (tex) {
            const facadeTex = tex.clone();
            facadeTex.needsUpdate = true;
            facadeTex.wrapS = THREE.RepeatWrapping;
            facadeTex.wrapT = THREE.RepeatWrapping;
            facadeTex.repeat.set(L / this.params.moduleW, Math.max(1, Math.round(h / lvlH)));
            m.map = facadeTex;
          }
          const facade = new THREE.Mesh(geo, m);
          facade.renderOrder = 10;
          const rot = Math.atan2(edgeDir.y, edgeDir.x);
          facade.position.set(a.x + outward.x*eps, a.y + outward.y*eps, 0);
          facade.rotation.set(0,0,rot);
          group.add(facade);
        }
      } catch(e) {}

      // Z轴翻转（倒挂）
      if (this.params.flipBuilding) {
        group.scale.z = -1;
      }
      
      this.threeScene!.add(group);
      this.extrudedProps.set(group, props);
      return group;
    };

    let result: THREE.Object3D | null = null;
    if (geom.type === 'Polygon') {
      result = extrudeOnePolygon(geom.coordinates as number[][][]);
    } else if (geom.type === 'MultiPolygon') {
      // For MultiPolygon, create a container group
      const container = new THREE.Group();
      for (const poly of geom.coordinates as number[][][][]) {
        const g = extrudeOnePolygon(poly);
        if (g) container.add(g);
      }
      if (container.children.length > 0) {
        this.threeScene!.add(container);
        result = container;
      }
    }
    return result;
  }

  _buildGabledRoof(shapePts: THREE.Vector2[], height: number): THREE.Mesh | null {
    if (this.params.roofStyle === 'flat') return null;
    const rp = Utils.computeRoofParams(shapePts, height, this.params.roofRatio);
    const nx = Math.max(6, Math.min(12, Math.round((rp.widthX>rp.widthY? 10: 8))));
    const ny = Math.max(6, Math.min(12, Math.round((rp.widthY>=rp.widthX? 10: 8))));
    const dx = (rp.maxX - rp.minX) / nx;
    const dy = (rp.maxY - rp.minY) / ny;
    const positions: number[] = [];
    const uvs: number[] = [];

    function roofZ(x: number, y: number) {
      const d = Math.abs((x - rp.cx) * rp.perp.x + (y - rp.cy) * rp.perp.y);
      const t = Math.min(1, d / rp.halfPerp);
      return height + (1 - t) * rp.roofH + rp.baseLift;
    }

    for (let ix = 0; ix < nx; ix++) {
      for (let iy = 0; iy < ny; iy++) {
        const x0 = rp.minX + ix * dx, x1 = x0 + dx;
        const y0 = rp.minY + iy * dy, y1 = y0 + dy;
        const tri1 = [new THREE.Vector2(x0,y0), new THREE.Vector2(x1,y0), new THREE.Vector2(x1,y1)];
        const tri2 = [new THREE.Vector2(x0,y0), new THREE.Vector2(x1,y1), new THREE.Vector2(x0,y1)];
        const c1 = new THREE.Vector2((x0+x1)/2, (y0+y1)/2);
        if (Utils.pointInPolygon(c1, shapePts)) {
          for (const v of tri1) { positions.push(v.x, v.y, roofZ(v.x, v.y)); uvs.push(0,0); }
          for (const v of tri2) { positions.push(v.x, v.y, roofZ(v.x, v.y)); uvs.push(0,0); }
        }
      }
    }
    if (positions.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ 
        color: new THREE.Color(this.params.color).offsetHSL(0,0,-0.2), 
        metalness:0.1, roughness:0.8, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1 
    });
    const mesh = new THREE.Mesh(geo, mat);
    (mesh.userData as any).roofParams = rp;
    return mesh;
  }

  _buildRoofSkirt(shapePts: THREE.Vector2[], height: number, roofMesh: THREE.Mesh): THREE.Mesh | null {
    const rp = (roofMesh.userData as any)?.roofParams;
    if (!rp) return null;
    function roofZ(x:number,y:number){
      const d = Math.abs((x - rp.cx) * rp.perp.x + (y - rp.cy) * rp.perp.y);
      const t = Math.min(1, d / rp.halfPerp);
      return height + (1 - t) * rp.roofH + rp.baseLift;
    }
    const positions: number[] = [];
    const n = shapePts.length;
    const stepBase = Math.max(rp.widthX, rp.widthY) / 40;
    for (let i=0;i<n;i++){
      const a = shapePts[i];
      const b = shapePts[(i+1)%n];
      const seg = b.clone().sub(a);
      const segLen = seg.length();
      const steps = Math.max(1, Math.ceil(segLen / stepBase));
      for (let s=0;s<steps;s++){
        const t0 = s/steps, t1 = (s+1)/steps;
        const p0 = new THREE.Vector2(a.x + seg.x*t0, a.y + seg.y*t0);
        const p1 = new THREE.Vector2(a.x + seg.x*t1, a.y + seg.y*t1);
        const z0t = roofZ(p0.x,p0.y), z1t = roofZ(p1.x,p1.y);
        const z0b = height,       z1b = height;
        positions.push(p0.x, p0.y, z0t, p0.x, p0.y, z0b, p1.x, p1.y, z1t, p0.x, p0.y, z0b, p1.x, p1.y, z1b, p1.x, p1.y, z1t);
      }
    }
    if (positions.length===0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ 
        color: new THREE.Color(this.params.color).offsetHSL(0,0,-0.25), 
        metalness:0.1, roughness:0.85, side: THREE.DoubleSide 
    });
    return new THREE.Mesh(geo, mat);
  }

  // 更新渲染设置
  setRenderSettings(partial: Partial<typeof this.renderSettings>) {
    this.renderSettings = { ...this.renderSettings, ...partial };
    if (!this.renderer || !this.threeScene) return;
    this.renderer.toneMappingExposure = this.renderSettings.exposure;
    
    // 更新雾效
    if (this.renderSettings.fog.enabled) {
      if (!this.threeScene.fog) {
        this.threeScene.fog = new THREE.FogExp2(this.renderSettings.fog.color, this.renderSettings.fog.density);
      } else if ('density' in this.threeScene.fog) {
        (this.threeScene.fog as THREE.FogExp2).density = this.renderSettings.fog.density;
        (this.threeScene.fog as THREE.FogExp2).color.setHex(this.renderSettings.fog.color);
      }
    } else {
      this.threeScene.fog = null;
    }
    
    // 更新阴影
    this.renderer.shadowMap.enabled = this.renderSettings.shadows;
    
    if (this.bloomPass) {
      this.bloomPass.enabled = this.renderSettings.bloom.enabled;
      this.bloomPass.strength = this.renderSettings.bloom.strength;
      this.bloomPass.threshold = this.renderSettings.bloom.threshold;
      this.bloomPass.radius = this.renderSettings.bloom.radius;
    }
    if (this.ssaoPass) {
      this.ssaoPass.enabled = this.renderSettings.ssao.enabled;
      this.ssaoPass.kernelRadius = this.renderSettings.ssao.kernelRadius;
      this.ssaoPass.minDistance = this.renderSettings.ssao.minDistance;
      this.ssaoPass.maxDistance = this.renderSettings.ssao.maxDistance;
    }
  }

  // 应用渲染预设
  applyPreset(presetId: string) {
    const preset = RENDER_PRESETS[presetId];
    if (!preset) return;
    this.currentPreset = presetId;
    // 深拷贝预设设置
    this.renderSettings = JSON.parse(JSON.stringify(preset.settings));
    this.setRenderSettings(this.renderSettings);
    this.onStatusChange?.(`渲染预设: ${preset.label}`);
  }

  // 获取所有预设
  getPresets() {
    return Object.entries(RENDER_PRESETS).map(([id, preset]) => ({
      id,
      ...preset,
    }));
  }

  // 设置时间（0-24小时）
  setTimeOfDay(hour: number) {
    this.timeOfDay = hour;
    
    // 同步更新昼夜天空盒
    this.dayNightSkyBox?.setHour(hour);
    
    if (!this.sky) return;
    
    // 太阳位置计算
    // 6点日出，12点正午，18点日落
    const phi = THREE.MathUtils.degToRad(90 - ((hour - 6) / 12) * 180); // 垂直角度
    const theta = THREE.MathUtils.degToRad(180); // 水平方向
    
    this.sunPosition.setFromSphericalCoords(1, phi, theta);
    this.sky.material.uniforms['sunPosition'].value.copy(this.sunPosition);
    
    // 根据时间调整光照颜色和强度
    const sunHeight = Math.sin(Math.PI / 2 - phi); // -1 到 1
    
    // 查找场景中的平行光
    let dirLight: THREE.DirectionalLight | null = null;
    let ambient: THREE.AmbientLight | null = null;
    this.threeScene?.traverse((obj) => {
      if (obj instanceof THREE.DirectionalLight) dirLight = obj;
      if (obj instanceof THREE.AmbientLight) ambient = obj;
    });
    
    if (dirLight) {
      // 太阳在地平线以下时，强度为0
      const intensity = Math.max(0, sunHeight) * 2.0;
      dirLight.intensity = intensity;
      
      // 颜色：日出/日落时偏橙，正午时白
      if (sunHeight > 0) {
        const warmth = 1 - Math.pow(sunHeight, 0.5); // 太阳越低越暖
        const r = 1;
        const g = 1 - warmth * 0.3;
        const b = 1 - warmth * 0.5;
        dirLight.color.setRGB(r, g, b);
      }
    }
    
    if (ambient) {
      // 夜晚环境光更暗，带蓝色
      if (sunHeight < 0) {
        ambient.intensity = 0.05;
        ambient.color.setHex(0x4466aa); // 蓝色月光
      } else {
        ambient.intensity = 0.1 + sunHeight * 0.1;
        ambient.color.setHex(0xffffff);
      }
    }
  }

  // 昼夜天空盒是否已初始化
  get dayNightSkyBoxEnabled(): boolean {
    return this.dayNightSkyBox !== null;
  }

  // 设置天空盒场景预设
  setSkyBoxScene(scene: SkyBoxScene) {
    this.dayNightSkyBox?.setScene(scene);
  }

  // 获取当前天空盒场景
  getSkyBoxScene(): SkyBoxScene {
    return this.dayNightSkyBox?.getScene() ?? 'auto';
  }

  // 翻转所有已生成的建筑（Z轴镜像）
  flipAllBuildings(flip: boolean) {
    const scaleZ = flip ? -1 : 1;
    // 遍历所有建筑类型的对象
    for (const group of this.generatedObjects.building) {
      if (!group) continue;
      // ENU group 的 matrixAutoUpdate = false，所以需要翻转内部子对象
      group.traverse((child) => {
        if (child !== group && child instanceof THREE.Mesh) {
          child.scale.z = scaleZ;
        }
      });
    }
    this.onStatusChange?.(`建筑已${flip ? '翻转' : '恢复'}`);
  }

  // 设置后端模型的 Y 轴旋转
  setGlbRotationY(rotY: number) {
    for (const group of this.generatedObjects.building) {
      if (!group) continue;
      // 后端模型是 group 的第一个子对象 (gltf.scene)
      if (group.children.length > 0) {
        group.children[0].rotation.y = rotY;
      }
    }
  }

  // 重新生成选中的建筑（使用新属性）
  async regenerateSelectedBuilding(attrs: Record<string, any>): Promise<boolean> {
    if (!this.selectedBuilding || !this.selectedFeature || !this.currentRpkId) {
      this.onStatusChange?.('无法重新生成：未选中建筑或未使用后端规则');
      return false;
    }

    const feature = this.selectedFeature;
    const oldGroup = this.selectedBuilding;

    this.onStatusChange?.('正在重新生成建筑...');

    try {
      // 计算 footprint
      const geom = feature?.geometry;
      if (!geom) throw new Error('无效的几何数据');

      const polygons = geom.type === 'Polygon' ? [geom.coordinates]
        : geom.type === 'MultiPolygon' ? geom.coordinates : [];

      if (polygons.length === 0) throw new Error('无有效多边形');

      const polyCoords = polygons[0];
      const outer = polyCoords[0];
      if (!outer || outer.length < 3) throw new Error('多边形顶点不足');

      // 计算中心点
      let lonSum = 0, latSum = 0;
      for (const [lon, lat] of outer) { lonSum += lon; latSum += lat; }
      const originLon = lonSum / outer.length;
      const originLat = latSum / outer.length;

      // 转换为本地坐标
      const { inv } = Utils.makeEnuGroup(originLon, originLat, 0);
      const footprint: number[][] = [];
      for (const [lon, lat] of outer) {
        const p = Cesium.Cartesian3.fromDegrees(lon, lat, 0);
        const v4 = new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(inv);
        footprint.push([v4.x, v4.y]);
      }

      // 调用后端生成
      const seed = Math.floor(Math.random() * 10000);
      const resp = await fetch(`${this.backendUrl}/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          footprint,
          rpkId: this.currentRpkId,
          startRule: 'Lot',
          attrs,
          seed,
          origin: { lon: originLon, lat: originLat, h: 0 },
        })
      });

      if (!resp.ok) {
        throw new Error(await resp.text());
      }

      const result = await resp.json();
      const glbUrl = `${this.backendUrl}${result.glbUrl}`;

      // 加载新模型
      const loader = new GLTFLoader();
      const gltf = await new Promise<any>((resolve, reject) => {
        loader.load(glbUrl, resolve, undefined, reject);
      });

      // 移除旧建筑
      this.threeScene?.remove(oldGroup);
      const idx = this.generatedObjects.building.indexOf(oldGroup);
      if (idx >= 0) this.generatedObjects.building.splice(idx, 1);
      this.buildingFeatureMap.delete(oldGroup);
      this.buildingAttrsMap.delete(oldGroup);
      this.buildingSeedMap.delete(oldGroup);

      // 添加新建筑
      const { group } = Utils.makeEnuGroup(originLon, originLat, 0);
      // Y-up 转 Z-up
      gltf.scene.rotation.x = this.params.flipGlbModel ? Math.PI / 2 : -Math.PI / 2;
      group.add(gltf.scene);
      // Z轴镜像修复纹理方向
      gltf.scene.scale.z = -1;
      // Y轴旋转
      gltf.scene.rotation.y = this.params.glbRotationY ?? 0;

      this.threeScene!.add(group);
      this.generatedObjects.building.push(group);
      this.buildingFeatureMap.set(group, feature);
      this.buildingAttrsMap.set(group, attrs);  // 保存新属性
      this.buildingSeedMap.set(group, seed);    // 保存新 seed

      // 选中新建筑
      this.selectBuilding(group);

      this.onStatusChange?.('建筑重新生成完成');
      setTimeout(() => this.onStatusChange?.(''), 2000);
      return true;

    } catch (e: any) {
      console.error('Regenerate building failed:', e);
      this.onStatusChange?.(`重新生成失败: ${e.message}`);
      return false;
    }
  }
}

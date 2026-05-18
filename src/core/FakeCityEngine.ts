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
import type { RenderSettings, RenderPreset } from './engine/types';
import { getWallMat as _eGetWallMat, getRoadMat as _eGetRoadMat, getSidewalkMat as _eGetSidewalkMat, getLaneLineMat as _eGetLaneLineMat, createGlowWallMaterial as _eCreateGlowWallMaterial } from './engine/materials';
import { showOutlineEffects as _eShowOutlineEffects, removeOutlineEffect as _eRemoveOutlineEffect, clearOutlineEffects as _eClearOutlineEffects, removeOutlineObjects as _eRemoveOutlineObjects } from './engine/outlineFx';
import { setRenderSettings as _eSetRenderSettings, applyPreset as _eApplyPreset, getPresets as _eGetPresets, setTimeOfDay as _eSetTimeOfDay, setSkyBoxScene as _eSetSkyBoxScene, getSkyBoxScene as _eGetSkyBoxScene, flipAllBuildings as _eFlipAllBuildings, setGlbRotationY as _eSetGlbRotationY } from './engine/settings';
import { loadGeoJSON as _eLoadGeoJSON, loadGeoJSONData as _eLoadGeoJSONData, loadGDBFromPath as _eLoadGDBFromPath, loadGDBFile as _eLoadGDBFile, loadShapefileFiles as _eLoadShapefileFiles, createLayerDataSources as _eCreateLayerDataSources } from './engine/loaders';
import { renderGeoJSONPreview as _eRenderGeoJSONPreview, pickPreviewFeature as _ePickPreviewFeature, highlightPreviewFeature as _eHighlightPreviewFeature, addLineString as _eAddLineString, geoToCartesian as _eGeoToCartesian, extractCoords as _eExtractCoords } from './engine/preview';
import { generateByType as _eGenerateByType, generateAll as _eGenerateAll, fetchWithTimeout as _eFetchWithTimeout, generateWithBackend as _eGenerateWithBackend, generatePipelines as _eGeneratePipelines, generatePipePoints as _eGeneratePipePoints } from './engine/generation';
import { extrudeFromFeature as _eExtrudeFromFeature, buildGabledRoof as _eBuildGabledRoof, buildRoofSkirt as _eBuildRoofSkirt } from './engine/buildingExtrude';

export type { RenderSettings, RenderPreset } from './engine/types';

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
  _abortController: AbortController | null = null;
  _isGenerating = false;
  readonly REQUEST_TIMEOUT = 30000; // 30秒超时

  // 建筑选择系统
  _raycaster = new THREE.Raycaster();
  _mouse = new THREE.Vector2();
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

  async loadGeoJSON(urlOrFile: string | File) { return _eLoadGeoJSON(this, urlOrFile); }
  async loadGeoJSONData(data: any, sourceName: string = 'data') { return _eLoadGeoJSONData(this, data, sourceName); }
  async _createLayerDataSources(layerIds: string[], flyToFirst: boolean = true) { return _eCreateLayerDataSources(this, layerIds, flyToFirst); }
  async loadGDBFromPath(gdbPath: string, layerName?: string) { return _eLoadGDBFromPath(this, gdbPath, layerName); }
  async loadGDBFile(file: File) { return _eLoadGDBFile(this, file); }
  async loadShapefileFiles(files: FileList | File[]) { return _eLoadShapefileFiles(this, files); }

  // Three.js GeoJSON 预览（用于大数据量）
  _previewGroup: THREE.Group | null = null;
  _previewFeatures: GeoJSON.Feature[] = [];
  _previewCenter: { lon: number; lat: number } = { lon: 0, lat: 0 };
  _highlightedPreview: THREE.Object3D | null = null;

  _renderGeoJSONPreview(geojson: GeoJSON.FeatureCollection) { _eRenderGeoJSONPreview(this, geojson); }
  pickPreviewFeature(screenX: number, screenY: number): GeoJSON.Feature | null { return _ePickPreviewFeature(this, screenX, screenY); }
  highlightPreviewFeature(featureIndex: number) { _eHighlightPreviewFeature(this, featureIndex); }
  _addLineString(coords: [number, number][], positions: number[], centerLon: number, centerLat: number) { _eAddLineString(coords, positions, centerLon, centerLat); }
  _geoToCartesian(lon: number, lat: number, centerLon: number, centerLat: number): THREE.Vector3 { return _eGeoToCartesian(lon, lat, centerLon, centerLat); }
  _extractCoords(geometry: any): [number, number][] { return _eExtractCoords(geometry); }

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
  _getFieldMappingForType(type: LayerType): import('./LayerManager').FieldMapping {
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
  _extractMappedAttrs(feature: any, mapping: import('./LayerManager').FieldMapping): Record<string, any> {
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
  async generateByType(type: LayerType) { return _eGenerateByType(this, type); }

  // 带超时的fetch
  async _fetchWithTimeout(url: string, options: RequestInit, timeout: number): Promise<Response> { return _eFetchWithTimeout(this, url, options, timeout); }

  // 使用后端生成（支持建筑/植被/设施等类型）
  async _generateWithBackend(features: any[], fieldMapping: import('./LayerManager').FieldMapping = {}, layerName: string, type: LayerType, rpkId: string) { return _eGenerateWithBackend(this, features, fieldMapping, layerName, type, rpkId); }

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
  _generatePipelines(features: any[]): THREE.Object3D[] { return _eGeneratePipelines(this, features); }

  // 生成管点附属物
  _generatePipePoints(features: any[]): THREE.Object3D[] { return _eGeneratePipePoints(this, features); }

  // 生成所有类型
  async generateAll() { return _eGenerateAll(this); }

  _getWallMat(type: string) { return _eGetWallMat(this, type); }
  _getRoadMat() { return _eGetRoadMat(this); }
  _getSidewalkMat() { return _eGetSidewalkMat(this); }
  _getLaneLineMat() { return _eGetLaneLineMat(this); }

  createGlowWallMaterial(): THREE.ShaderMaterial { return _eCreateGlowWallMaterial(); }

  showOutlineEffects(features: any[]) { _eShowOutlineEffects(this, features); }
  removeOutlineEffect(index: number) { _eRemoveOutlineEffect(this, index); }
  clearOutlineEffects(fadeOut = false) { _eClearOutlineEffects(this, fadeOut); }

  _extrudeFromFeature(feat: any, featureOverride: Overrides | null): THREE.Object3D | null { return _eExtrudeFromFeature(this, feat, featureOverride); }

  _buildGabledRoof(shapePts: THREE.Vector2[], height: number): THREE.Mesh | null { return _eBuildGabledRoof(this, shapePts, height); }

  _buildRoofSkirt(shapePts: THREE.Vector2[], height: number, roofMesh: THREE.Mesh): THREE.Mesh | null { return _eBuildRoofSkirt(this, shapePts, height, roofMesh); }

  // 更新渲染设置
  setRenderSettings(partial: Partial<RenderSettings>) { _eSetRenderSettings(this, partial); }

  // 应用渲染预设
  applyPreset(presetId: string) { _eApplyPreset(this, presetId); }

  // 获取所有预设
  getPresets() { return _eGetPresets(); }

  // 设置时间（0-24小时）
  setTimeOfDay(hour: number) { _eSetTimeOfDay(this, hour); }

  // 昼夜天空盒是否已初始化
  get dayNightSkyBoxEnabled(): boolean {
    return this.dayNightSkyBox !== null;
  }

  // 设置天空盒场景预设
  setSkyBoxScene(scene: SkyBoxScene) { _eSetSkyBoxScene(this, scene); }

  // 获取当前天空盒场景
  getSkyBoxScene(): SkyBoxScene { return _eGetSkyBoxScene(this); }

  // 翻转所有已生成的建筑（Z轴镜像）
  flipAllBuildings(flip: boolean) { _eFlipAllBuildings(this, flip); }

  // 设置后端模型的 Y 轴旋转
  setGlbRotationY(rotY: number) { _eSetGlbRotationY(this, rotY); }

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

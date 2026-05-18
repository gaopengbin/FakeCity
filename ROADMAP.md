# FakeCity 规划与里程碑
目标
构建一个“Web 端轻量版 CityEngine”：以 GIS 数据驱动，在 CesiumJS 地球底图上叠加 Three.js 程序化生成的城市几何（建筑、道路等），支持参数化与基础导出。
技术路线
- 引擎：CesiumJS（底图/地形/坐标）+ Three.js（程序化模型）
- 语言与构建：TypeScript + Vite
- GIS/几何工具：turf.js、proj4、GeoJSON（首选）
- 可选库：lil-gui（参数面板）
架构概览
- 渲染与同步：以 Cesium 为主循环（postRender），Three 同步相机与矩阵
- 数据层：加载/解析 GeoJSON → 坐标转换（WGS84↔局部） → 特征过滤与规范化
- 生成层：建筑挤出、道路面/带生成、材质与 LoD
- 交互层：参数面板、数据源切换、导出
- 工具层：日志、性能监控（stats、帧率与内存）
数据流程
GeoJSON → 解析 → 坐标转换 → 规则参数应用 → 三维网格 → 叠加渲染 → 导出
MVP 范围与里程碑
M0 双引擎叠加（基础运行态）
- 目标：Cesium + Three 叠加成功，三维对象能锚定指定经纬高
- 验收：
  - 启动项目后可见地球与一个立方体锚定在给定坐标
  - 相机飞行/缩放时立方体位置稳定，无明显漂移
  - 相机与渲染循环统一由 Cesium 驱动（postRender）
M1 GIS 数据读入与可视化（2D footprint）
- 目标：加载 GeoJSON（Polygon/MultiPolygon/LineString），在场景中以线框或半透明面展示
- 验收：
  - 支持拖拽/URL 载入示例 GeoJSON
  - 正确投影到 WGS84 并对齐底图
  - 基于属性的基本过滤（如按要素类型/行政区）
M2 建筑挤出（基础屋顶）
- 目标：将建筑轮廓挤出为体块，支持 height/levels 属性及默认值
- 验收：
  - Polygon → 立方体式体块；可选简单屋顶（平屋顶/人字顶）
  - 属性映射：height 优先，其次 levels×层高（默认 3.2m）
  - 可在面板调整默认层高、最小/最大高度钳制
M3 道路生成（简化）
- 目标：将 LineString 生成路面网格（带宽度），可选中心线/左右车道带
- 验收：
  - 支持按属性或默认宽度（如 10m）生成路面
  - 转角圆角/斜接可配置（简化处理）
  - 与建筑体块无显著 z-fighting（轻微抬高或 polygonOffset）
M4 规则与参数化 UI（基础）
- 目标：在面板中实时调整全局规则与分类规则（建筑高度、道路宽度、材质 LoD）
- 验收：
  - 全局参数实时生效
  - 可对特定分类（如 landuse 或 road class）设置覆盖参数
  - 参数可导入/导出为 JSON
M5 导出
- 目标：导出当前 Three.js 模型集合为 glTF/GLB（局部坐标）
- 验收：
  - 可选择导出全部或选中要素
  - 导出后在常见查看器中可正确查看，比例与单位一致（米）
M6 性能与稳定性（基础）
- 目标：在中等规模数据集上保持流畅
- 验收：
  - 典型数据（1–5 万建筑、数千道路段）下，45+ FPS（1080p，常规笔记本独显）
  - 使用网格合批/实例化（同材质体块）与视锥裁剪
非目标（V1 暂不做）
- 深度缓冲共享级别的精确遮挡融合（与地形/3D Tiles 双向遮挡）
- 完整 CGA 规则语言与复杂屋顶（LoD2+）
- 大规模 3D Tiles 流式加载与编辑
- 真实光照/阴影/反射等高保真渲染
目录结构建议
- src/main.ts：入口，创建 Viewer 与集成器
- src/viewer/cesium.ts：Cesium 初始化与视图控制
- src/viewer/three-integration.ts：Three 场景、相机同步、对象锚定
- src/geo/loaders.ts：GeoJSON 加载与解析
- src/geo/coords.ts：坐标转换与局部原点管理
- src/gen/buildings.ts：建筑挤出与材质
- src/gen/roads.ts：道路网格生成
- src/ui/panel.ts：参数面板与状态管理
- src/utils/*：通用工具与类型
配置与环境
- 环境变量：VITE_CESIUM_ION_TOKEN（可选，用于在线地形/影像）
- 单位：米；坐标：WGS84（Cesium）+ 局部 ENU（Three）
- 层高默认：3.2m（可调）
数据约定（初版）
- 建筑（Polygon/MultiPolygon）：properties.height（米）或 properties.levels（层）
- 道路（LineString/MultiLineString）：properties.width（米）；若无则用默认
- 分类字段（可选）：landuse、highway、building 等
后续扩展方向
- 遮挡融合：读取 Cesium 深度贴图或共用深度策略
- 3D Tiles 输出：将生成结果切片为 3D Tiles（后续）
- 规则系统：最小规则 DSL（基于特征与属性），可视化编辑
- 材质与 LoD：基于距离切换简化网格与贴图
里程碑推进方式
- 每个里程碑提交 PR/变更说明与演示数据
- 通过“验收”条目逐条验证；必要时录屏与截图
- 遗留问题统一记录在 TODO 区，并在下个里程碑处理
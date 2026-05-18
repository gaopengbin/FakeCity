# CityEngine PRT( pyprt ) → GLB 后端集成计划
目标
- 在不改变现有 Cesium+Three 渲染管线的前提下，新增后端服务，执行官方 RPK（CGA 规则包），产出 GLB，并在前端按地理原点放置。
范围
- 后端: Python 3.10+、FastAPI、pyprt、本地磁盘缓存
- 前端: 现有 FakeCity 前端新增“选择 RPK → 提交 → 加载 GLB”的 UI 与逻辑
- 资产: 仅使用官方或示例 RPK，不制作自定义 RPK
- 输出格式: GLB 二进制，短期启用贴图内嵌，必要时可启用 Draco 压缩
不在范围
- 浏览器侧运行 PRT/WASM
- 自研 CGA 解析器与完整编辑器
- 公网对外服务与商业部署
架构
- 前端提交: GeoJSON footprints + rpkId + startRule + attrs + seed + encoderOptions + origin(lon,lat,h)
- 后端处理: pyprt 加载 RPK → 构建 initial shapes → 选择 GLTF/GLB 编码器 → 导出 {jobId}.glb → 记录 origin 与放置矩阵
- 存储与缓存: 以内容哈希作为 key 缓存 GLB 文件与元数据，重复请求命中缓存
- 交付: 前端通过 GLTFLoader 或 Cesium.Model.fromGltf 拉取 {jobId}.glb，放置于 ENU 组
目录结构建议
- server/
  - app.py: FastAPI 入口
  - prt_runner.py: 与 pyprt 的最小包装
  - models.py: Pydantic 请求/响应模型
  - cache/: GLB 缓存目录
  - assets/
    - rpk/: 放置 RPK 文件
- web 前端保持原结构，仅新增调用后端的 API 模块与 UI
API 设计
- GET /rpk
  - 返回可用 RPK 清单: [{id,name,description,startRules}]
- POST /generate
  - 请求: {footprints, rpkId, startRule, attrs, seed, encoderOptions, origin}
  - 响应: {jobId, status}
- GET /jobs/{id}
  - 响应: {status: queued|running|done|error, glbUrl, origin:{lon,lat,h}, enuToEcefMatrix?: number[16], error?:string}
- GET /assets/{id}.glb
  - 直接返回 GLB 二进制
GLTF 编码器参数建议
- binary=true（GLB）
- embedTextures=true（小规模便于传输；后续可改为外链贴图+HTTP 缓存）
- dracoCompression=true（如可用；需评估解码开销）
- coordinateSystem=ZUp + 米制单位
- textureMaxSize=1024 或 2048（按需要控制体积）
后端实现要点
- pyprt 初始化与 PRT 动态库路径设置（Windows: 将 PRT bin 加入 PATH；设置 PRT_ROOT 或 codecs 搜索路径）
- initial shapes: 支持 Polygon 与 MultiPolygon；如足够简单可在 ENU 局部平面直接使用 XY 米制；亦可后端完成投影
- 任务执行: 先同步执行（简化），后续加 ThreadPool 与 in-memory 队列
- 缓存: key = hash(rpkId, startRule, attrs, seed, normalizedFootprints, encoderOptions)，命中直接返回现有 GLB
- 安全: 禁止任意路径访问；rpkId 仅允许 server/assets/rpk 内的白名单
前端改动要点
- 新增“RPK 选择器 + 参数面板 + 生成并加载”区域
- 调用流程: 选择 RPK → 传当前选中地块或绘制的 footprint → POST /generate → 轮询 /jobs/{id} → done 后加载 glbUrl → group 放置到 makeEnuGroup(origin)
- 放置规范: 后端返回的 GLB 坐标为局部 ENU，Z=Up，单位米；前端按 origin 创建 ENU 组后将 GLB 场景加入组
运行与部署
- 本地开发: uvicorn server.app:app --reload，前端 dev 服务器通过同域或代理转发 /api
- 依赖体积: PRT 运行库 + codecs 数百 MB；GLB 缓存按需清理（LRU 或最大空间）
许可与合规
- 个人/教育/非商业用途免费；不得对外提供公共 Web 服务；不得再分发 PRT/SDK 文件
- 仅使用官方示例 RPK；不制作自定义 RPK（避免 CityEngine 许可需求）
里程碑
- M0 环境打通: 安装 PRT 与 pyprt，示例 RPK 本地可生成 GLB
- M1 后端 MVP: /generate 端到端产出 GLB，支持单 Polygon，内嵌贴图
- M2 前端对接: 选择 RPK → 生成 → 加载 → 放置；基础错误提示与重试
- M3 缓存与参数化: attrs 可控（高度、屋顶、立面），内容哈希缓存
- M4 体积与性能: 贴图体积控制、Draco、并发队列
风险与应对
- PRT 路径与 codec 发现失败: 提供启动自检与详细报错；README 写明环境变量
- GLB 体积过大: 贴图下采样、Draco、合并材质、实例化
- 规则兼容性: 仅列入官方通过验证的 RPK；前端面板按规则能力做可见性控制
验收标准
- 使用至少两套官方 RPK 对同一地块生成 GLB，前端成功加载并贴地放置
- 单次生成在普通 PC 上 1–10 秒级（视 RPK）
- GLB 体积默认小于 10–20 MB（中等体量），可配置压缩

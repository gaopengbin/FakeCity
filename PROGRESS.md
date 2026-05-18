# FakeCity 开发进度文档

## 当前版本功能

### 已完成功能

#### 1. 核心架构 (M0-M2)
- ✅ Cesium + Three.js 双引擎叠加渲染
- ✅ 相机同步与 ENU 坐标转换
- ✅ GeoJSON 加载与解析（Polygon/MultiPolygon/LineString）
- ✅ 建筑挤出生成（支持 height/levels 属性）
- ✅ 屋顶样式（平顶/人字顶）
- ✅ 程序化纹理（砖墙、玻璃幕墙、屋顶瓦片）

#### 2. 道路系统 (M3)
- ✅ 道路面生成（可配置宽度）
- ✅ 人行道生成（两侧）
- ✅ 车道标线系统：
  - 中心虚线（3m 实线 + 3m 间隙）
  - 边缘实线（15cm 宽度）
- ✅ 交叉口检测与处理：
  - 自动检测道路交叉点
  - 车道标线在交叉口前裁剪
  - 人行道在交叉口处裁剪
  - 路面保持连续

#### 3. 科技蓝呼吸轮廓效果
- ✅ 自定义 GLSL ShaderMaterial
- ✅ 呼吸脉冲效果（sin 函数驱动）
- ✅ 流动光点沿轮廓移动
- ✅ 科技蓝配色（#00d4ff 主色 + #00ffff 辉光）
- ✅ Additive 混合模式产生发光效果
- ✅ 淡出动画（生成完成后渐隐）

#### 4. 生成流程优化 (最新)
- ✅ 加载与生成分离：
  - 加载 GeoJSON 时仅显示 Cesium 黄色描边
  - 点击"生成/重载"按钮时触发 3D 生成
- ✅ 生成时序：
  1. 显示科技蓝呼吸轮廓
  2. 延迟 800ms 展示效果
  3. 生成建筑和道路 3D 模型
  4. 轮廓效果淡出
- ✅ 实现 `reloadExtrusions()` 函数整合生成逻辑

#### 5. 导出与交互 (M5)
- ✅ glTF/GLB 导出
- ✅ 点击建筑显示属性信息面板
- ✅ 参数化 UI 面板

#### 6. 管网系统 (M6)
- ✅ 管道基础渲染 (`src/core/pipeline/`)
  - TubeGeometry 沿 LineString 路径生成管道
  - 支持埋深、管径、材质属性
  - 按类型着色：给水蓝/燃气黄/排水灰/电力红/通信绿
- ✅ 管件自动生成 (`PipeFittings.ts`)
  - 弯头（TorusGeometry 分段）
  - 三通/四通（T形/十字接头）
  - 变径（大小头）
  - 球形连接处理拐点
- ✅ 管线附属物 (`PipeAccessories.ts`)
  - 闸阀、球阀、蝶阀（程序化生成）
  - 检查井（带文字井盖纹理）
  - 消火栓、流量计、路灯、电箱
- ✅ 管线材质系统 (`PipeMaterials.ts`)
  - PBR 金属材质：steel/cast_iron
  - 非金属材质：pvc/hdpe/concrete

#### 7. 图层管理系统
- ✅ 多图层类型支持 (`LayerManager.ts`)
  - building/road/facility/vegetation/pipeline/pipePoint/model/unknown
  - 每个图层可独立显示/隐藏/删除
- ✅ 图层字段映射 (`FieldMapping`)
  - 自动识别常见字段名（height/floors/levels等）
  - 支持类型枚举映射（LayerType enum）
  - UI 下拉框选择字段映射
- ✅ SHP/GDB 文件导入
  - GDAL 后端转换 + 坐标转换 (GCJ-02/CGCS2000)
  - 支持字段属性读取
- ✅ 图层统计信息
  - 总要素数/已生成数
  - 状态栏显示

#### 8. 昼夜天空盒系统
- ✅ 近地天空盒 (`GroundSkyBox`)
- ✅ 自动时间段切换 + 平滑渐变
- ✅ 场景预设快捷切换（晴天/蓝天/晚霞/夜晚）

---

## 技术实现细节

### 科技蓝轮廓效果
**文件位置**: `src/main.ts` (约 213-444 行)

关键函数：
- `createGlowLineMaterial()`: 创建发光 ShaderMaterial
- `createPolygonOutline()`: 为多边形创建轮廓
- `createLineOutline()`: 为线要素创建轮廓
- `showOutlineEffects()`: 显示所有轮廓效果
- `animateOutlines()`: 更新 shader uniform 驱动动画
- `clearOutlineEffects()`: 清除轮廓（支持淡出）

Shader 特性：
```glsl
// 呼吸效果
float pulse = 0.6 + 0.4 * sin(uTime * 2.0);
// 流动光点
float flow = fract(vLineProgress - uTime * 0.3);
float flowGlow = smoothstep(0.0, 0.1, flow) * smoothstep(0.2, 0.1, flow);
```

### 交叉口检测
**文件位置**: `src/main.ts` (约 1200-1400 行)

关键函数：
- `lineSegmentIntersection()`: 线段相交检测
- `findRoadIntersections()`: 查找道路交叉点
- `mergeIntervals()`: 合并重叠的排除区间
- `buildDashedLineGeoWithExclusion()`: 带排除区的虚线生成
- `buildSolidLineGeoWithExclusion()`: 带排除区的实线生成
- `buildStripWithExclusion()`: 带排除区的人行道生成

交叉口半径计算：`Math.max(5.0, roadWidth * 0.6)` 米

### 重载生成函数
**文件位置**: `src/main.ts` (约 2122-2186 行)

`reloadExtrusions()` 流程：
1. 从 `loadedEntries` 收集所有 features
2. 分类为建筑（Polygon）和道路（LineString）
3. 显示科技蓝轮廓效果
4. 等待 800ms
5. 生成建筑（应用规则覆盖）
6. 生成道路（带交叉口处理）
7. 淡出轮廓效果

---

## 里程碑状态

| 里程碑 | 状态 | 说明 |
|--------|------|------|
| M0 双引擎叠加 | ✅ 完成 | Cesium + Three.js 稳定运行 |
| M1 GIS 数据读入 | ✅ 完成 | GeoJSON 加载与可视化 |
| M2 建筑挤出 | ✅ 完成 | 支持多种屋顶与纹理 |
| M3 道路生成 | ✅ 完成 | 含车道线与交叉口处理 |
| M4 规则与参数化 | ⏳ 部分完成 | 基础 UI 可用，规则系统简化 |
| M5 导出 | ✅ 完成 | glTF/GLB 导出可用 |
| M6 管网系统 | ✅ 完成 | 管道渲染 + 管件自动生成 + 附属物 |
| M7 图层管理 | ✅ 完成 | 多图层类型 + 字段映射 + SHP/GDB导入 |
| M8 昼夜天空盒 | ✅ 完成 | 近地天空盒 + 时间渐变 + 场景预设 |
| M9 性能优化 | ⏳ 进行中 | 视锥裁剪已实现 |

---

## 待办事项

### 近期
- [ ] 测试大规模数据集性能
- [ ] 优化轮廓效果在复杂数据下的性能

### 中期
- [ ] 规则系统增强（支持更多条件判断）
- [ ] LOD 系统（距离自适应简化）
- [ ] 材质预设库

### 远期
- [ ] 3D Tiles 输出
- [ ] 深度缓冲融合（与地形遮挡）
- [ ] 简化版 CGA 规则语言

---

## 更新日志

### 2024-12-17 - 昼夜天空盒系统

#### 近地天空盒 (GroundSkyBox)
- **文件**: `src/core/DayNightSkyBox.ts`
- **问题**: Cesium 默认 SkyBox 在近地面视角时会变形/歪斜
- **解决方案**: 基于 Cesium SkyBox 源码修改，使用相机位置的东北天坐标系 (ENU) 纠正方向
- **技术实现**:
  - 自定义顶点着色器: 使用 `u_rotateMatrix` 从 `eastNorthUpToFixedFrame` 提取旋转矩阵
  - 自定义片元着色器: 支持双 CubeMap 混合 (`u_cubeMap`, `u_cubeMap2`, `u_blendFactor`)
  - 兼容高版本 Cesium: `Matrix4.getRotation = Matrix4.getMatrix3`
- **参考实现**: jiawanlong/Cesium-Examples/skyBoxOnGround.js

#### 昼夜天空盒管理器 (DayNightSkyBox)
- **自动高度切换**:
  - 阈值: 200,000 米
  - 近地: 使用自定义 GroundSkyBox，隐藏 skyAtmosphere
  - 太空: 恢复原始 Cesium SkyBox，显示 skyAtmosphere
- **时间段配置** (`DEFAULT_SKYBOX_CONFIGS`):
  - 0-5h: 夜晚 (wanshang)
  - 5-7h: 日出 (wanxia)
  - 7-17h: 白天 (qingtian)
  - 17-19h: 晚霞 (wanxia)
  - 19-24h: 夜晚 (wanshang)
- **平滑渐变过渡**:
  - 过渡时长: 1 小时
  - 在时间段末尾开始混合，通过 `blendFactor` 控制混合比例
  - 片元着色器 `mix(color1, color2, u_blendFactor)` 实现

#### 场景预设快捷切换
- **场景类型** (`SkyBoxScene`):
  - `auto`: 自动模式（根据时间切换）
  - `sunny`: 晴天 (qingtian)
  - `bluesky`: 蓝天 (lantian) - 新增素材
  - `sunset`: 晚霞 (wanxia)
  - `night`: 夜晚 (wanshang)
- **UI 集成** (`StatusBar.tsx`):
  - 5 个图标按钮快捷切换
  - 选中状态高亮显示
  - 时间滑块仅在"自动"模式下显示
- **API**:
  - `engine.setSkyBoxScene(scene)`: 设置场景
  - `engine.getSkyBoxScene()`: 获取当前场景
  - `engine.setTimeOfDay(hour)`: 设置时间（0-24）

#### 天空盒素材
- **目录**: `public/assets/skybox/`
  - `qingtian/`: 晴天素材 (rightav9.jpg, leftav9.jpg, ...)
  - `lantian/`: 蓝天素材 (Right.jpg, Left.jpg, ...) - 新增
  - `wanxia/`: 晚霞素材 (SunSetRight.png, SunSetLeft.png, ...)
  - `wanshang/`: 夜晚星空素材 (tycho2t3_80_px.jpg, ...)

---

### 2024-12-16 - GLB 纹理方向修复与第一人称漫游

#### GLB 纹理方向修复
- **问题**: PyPRT/CityEngine 生成的 GLB 模型纹理上下颠倒
- **根因**: glTF 2.0 规范 UV 原点在左上角，与 CityEngine 的坐标系统存在差异
- **解决方案**:
  - 后端 (`server/app.py`): 使用 CW (顺时针) 顶点顺序生成建筑
  - 前端 (`FakeCityEngine.ts`): 加载 GLB 后应用 `scale.z = -1` 镜像变换
  - 添加 Y 轴旋转滑动条用于微调模型方向
- **新增参数**:
  - `glbRotationY`: 后端模型 Y 轴旋转角度 (默认 0)
  - 右侧面板添加"模型 Y 旋转"滑动条 (0°-360°)
- **新增方法**:
  - `setGlbRotationY(rotY)`: 实时调整已生成建筑的 Y 轴旋转

#### 第一人称漫游模式
- 新建 `src/core/FirstPersonController.ts` (~320 行)
- **功能**:
  - WASD 移动控制
  - 鼠标视角控制 (Pointer Lock API)
  - Shift 加速 (3x 速度)
  - ESC 退出漫游模式
- **参数**:
  - 眼睑高度: 1.7m
  - 移动速度: 5 m/s
  - 冲刺速度: 15 m/s
- **UI 集成**:
  - 左下角添加漫游模式按钮 (小人图标)
  - 漫游模式 HUD: 十字准心 + 控制提示
  - 右上角退出按钮
- **技术实现**:
  - 使用 ENU (East-North-Up) 坐标变换确保地球上正确定位
  - 相机位置保持在地面 + 眼睑高度

#### 其他优化
- `flipGlbModel` 默认值改为 `true`
- 后端添加 `frontEdgeIndex` 参数控制建筑正面方向 (默认自动检测最长边)
- 缓存键包含 `frontEdgeIndex`

---

### 2024-12-15 (下午) - 渲染增强与 UI 优化

#### 地图纹偏修复
- 创建坐标转换工具 `src/core/coordTransform.ts` (WGS-84 <-> GCJ-02)
- 创建纰偏影像提供者 `src/core/GCJ02ImageryProvider.ts`
- 修复高德地图/天地图/谷歌地图的纹偏问题

#### 渲染预设系统
- 添加 6 种渲染预设：写实/夜景/电影/低配/雾霾/黄昏
- 定义 `RenderSettings` 和 `RenderPreset` 接口
- 右侧面板添加预设选择器（图标+标签）
- 预设参数包括：曝光/Bloom/SSAO/雾效/阴影

#### 渲染参数控制
- 曝光调节 slider
- Bloom 开关 + 强度/阈值/半径
- SSAO 开关 + 半径/近距/远距
- 雾效开关 + 浓度
- 阴影开关
- 子选项折叠：关闭效果时隐藏详细参数

#### 后处理管线
- 集成 EffectComposer + RenderPass
- 添加 UnrealBloomPass 辉光效果
- 添加 SSAOPass 环境光遮蔽
- **注意**: 后处理当前存在问题，已临时禁用，回退到基础 renderer.render()

#### GLB 模型翻转
- 添加 `flipGlbModel` 参数解决部分 RPK 生成模型上下颠倒问题
- 右侧面板添加"翻转后端模型"开关

#### Bug 修复
- 修复后端不在线时 `fetch /resume` 导致生成卡死的问题
- 将后端调用移至仅在需要时执行

#### 设置对话框
- 新建 `SettingsDialog.tsx`
- 字体大小设置（小/中/大/更大）
- 主题切换（亮色/暗色）
- 设置持久化到 localStorage

#### 底图扩展
- 添加多种底图：CartoDB/OSM/高德/天地图/谷歌/ESRI/Stadia

---

### 2024-12-15 (上午)
- 实现加载与生成分离
- 创建 `reloadExtrusions()` 函数
- 科技蓝轮廓效果集成到生成流程
- 加载 GeoJSON 不再自动生成，需点击按钮触发

### 此前
- 完成道路车道线系统
- 实现交叉口检测与裁剪
- 添加科技蓝呼吸轮廓效果
- 基础功能 M0-M5 完成

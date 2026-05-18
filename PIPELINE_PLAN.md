# FakeCity 管网系统开发计划

## 目标

在 FakeCity 中实现完整的地下管网可视化与分析功能，支持传入 LineString 数据即可渲染，同时提供可选的高级功能。

## 设计原则

- **开箱即用**：传入线数据立即看到管道效果
- **渐进增强**：用户可通过添加属性字段优化显示
- **全程序化**：管件自动生成，无需外部模型
- **开源方案**：不依赖商业工具

---

## 第一阶段：基础管道渲染（P0）

### 1.1 核心渲染器

- 新建 `src/core/pipeline/PipelineRenderer.ts`
- 实现 TubeGeometry 沿 LineString 路径生成管道
- 支持地下深度（Z 偏移）
- 默认值兜底：diameter=0.3m, depth=-1.5m

### 1.2 材质系统

- 新建 `src/core/pipeline/PipeMaterials.ts`
- PBR 金属材质
- 按类型着色：
  - water = 蓝色 `#0066cc`
  - gas = 黄色 `#ffcc00`
  - sewer = 灰色 `#666666`
  - electric = 红色 `#cc0000`
  - telecom = 绿色 `#00cc66`

### 1.3 数据加载

- 扩展 `LayerManager.ts` 支持 `pipeline` 图层类型
- GeoJSON LineString/MultiLineString 解析
- 属性字段可选读取：diameter, depth, pipeType, material

### 1.4 UI 集成

- `RightPanel.tsx` 添加管网图层控制
- 加载完成提示优化建议

---

## 第二阶段：管件自动生成（P1）

### 2.1 管件生成器

新建 `src/core/pipeline/PipeFittings.ts`，程序化生成：

| 管件 | 实现方式 | 触发条件 |
|------|----------|----------|
| 弯头 | TorusGeometry 切片 | 路径拐点角度 > 15° |
| 三通 | 圆柱组合或 CSG | 3条管线交汇 |
| 四通 | 圆柱组合或 CSG | 4条管线交汇 |
| 变径 | ConeGeometry | 相邻管径不同 |
| 法兰 | RingGeometry | 管段连接处（可选） |

### 2.2 自动组装

新建 `src/core/pipeline/PipeAssembler.ts`：

- 检测路径拐点自动插入弯头
- 检测交汇点自动放置三通/四通
- 检测管径变化自动插入变径

### 2.3 节点设备

根据 `properties.nodeType` 自动放置：

- 阀门（闸阀、球阀、蝶阀）
- 检查井/窨井
- 泵站符号

---

## 第三阶段：可视化增强（P1）

### 3.1 地下透视模式

- 地面半透明显示
- 管线穿透可见
- 深度着色（越深颜色越暗）

### 3.2 流向显示

- 箭头纹理或几何沿管道
- 可选动画效果

### 3.3 剖面视图

- 横断面：指定位置切割显示
- 纵断面：沿管线展开高程图

### 3.4 标注系统

- 管径、材质、埋深标注
- 距离测量
- 悬停信息面板

---

## 第四阶段：网络分析（P2）

### 4.1 后端分析服务

新建 `server/network_analysis.py`，使用 NetworkX 构建图结构：

```python
# API 端点
POST /pipeline/trace      # 上下游追踪
POST /pipeline/isolate    # 隔离分析（关阀方案）
POST /pipeline/path       # 最短路径
POST /pipeline/connected  # 连通性检测
```

### 4.2 前端交互

- 点击管段/节点触发分析
- 分析结果高亮显示
- 上游/下游不同颜色

### 4.3 模拟功能

- 阀门开关状态切换
- 爆管影响范围计算
- 受影响用户统计

---

## 第五阶段：性能优化（可选）

数据量超过 10 万条管线时再考虑：

- 实例化渲染（InstancedMesh）
- LOD 多层次细节
- 视锥裁剪

---

## 数据格式规范

### 最简格式（必须）

传入即可渲染，无需任何属性：

```json
{
  "type": "Feature",
  "geometry": {
    "type": "LineString",
    "coordinates": [[lon, lat], [lon, lat], ...]
  }
}
```

### 完整格式（可选增强）

添加属性可优化显示效果：

```json
{
  "type": "Feature",
  "geometry": {
    "type": "LineString",
    "coordinates": [[lon, lat, z], ...]
  },
  "properties": {
    "id": "pipe_001",
    "pipeType": "water",
    "diameter": 0.5,
    "depth": -2.0,
    "material": "steel",
    "flowDirection": 1,
    "pressure": 0.4,
    "installDate": "2020-01-01"
  }
}
```

### 属性字段说明

| 字段 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| pipeType | string | "unknown" | 管线类型：water/gas/sewer/electric/telecom |
| diameter | number | 0.3 | 管径（米） |
| depth | number | -1.5 | 埋深（米，负值表示地下） |
| material | string | "steel" | 材质：steel/pvc/concrete/hdpe/cast_iron |
| flowDirection | number | 0 | 流向：1=正向, -1=反向, 0=未知 |

### 节点格式（可选）

```json
{
  "type": "Feature",
  "geometry": {
    "type": "Point",
    "coordinates": [lon, lat, z]
  },
  "properties": {
    "nodeType": "valve",
    "valveType": "gate",
    "status": "open"
  }
}
```

---

## 文件结构

```
src/core/pipeline/
  ├── index.ts              # 导出
  ├── PipelineRenderer.ts   # 核心渲染
  ├── PipeFittings.ts       # 管件生成
  ├── PipeAssembler.ts      # 自动组装
  ├── PipeMaterials.ts      # 材质定义
  ├── PipelineAnalysis.ts   # 前端分析交互
  └── constants.ts          # 默认值配置

server/
  └── network_analysis.py   # 后端分析服务
```

---

## 里程碑

| 阶段 | 目标 | 预估时间 |
|------|------|----------|
| M1 | 基础渲染 - 传入线数据显示管道 | 1 周 |
| M2 | 管件生成 - 自动弯头、三通 | 1 周 |
| M3 | 可视化增强 - 透视、流向、剖面 | 1 周 |
| M4 | 网络分析 - 追踪、隔离、路径 | 1 周 |

---

## 技术栈

- **可视化**：Three.js + Cesium（复用现有架构）
- **网络分析**：NetworkX（Python）
- **数据格式**：GeoJSON
- **后端**：FastAPI（复用现有）

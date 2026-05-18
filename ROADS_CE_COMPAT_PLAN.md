# CE 风格道路（pyprt 兼容）自研生成计划

## 背景与结论
我们尝试过让后端直接驱动 CityEngine 2024.1 来生成 street graph + 套用官方街道规则，但现阶段卡在：
- CityEngine 2024.1 的“automation app”入口不可用/不稳定；
- `-pythonfile` 执行链路受 workspace `startup.py`、项目导入、脚本执行方式等影响，工程化成本高且难以稳定上线。

结论：短期内不把“跑 CityEngine 本体”作为主路径，回到 **自研道路几何 + 一套 pyprt 兼容的 CGA**，以获得稳定、可控、可迭代的道路生成效果。

## 目标
1) 输入 GeoJSON/折线路径，生成与路径严格对齐的道路几何（路面+人行道）。
2) 外观尽量贴近 CityEngine Tour 的街道风格：贴图尺度、材质、常见街具（路灯/树/公交站等）。
3) pyprt 可稳定运行：不依赖多 UV set / `uvSpace` split（避免 uvset1/2 的历史坑）。
4) 支持连续贴图（整条道路纹理不会“每段重置”）。

## 非目标（第一阶段不追）
- 完整复刻官方 `Street_Modern_Standard_WithFurniture` 的所有拓扑语义（Junction/Roundabout/Valency 等）。
- 完整、正确的路口拓扑建模（先做“看起来合理”的简化）。
- 后端直接启动 CityEngine GUI/无头批处理作为生产依赖。

## 现状（已有基础）
- 后端 `server/app.py` 已支持把 polyline 拆成 **每段一个 canonical rectangle** 的 `InitialShape`，并返回 `transforms`（平移 + 旋转）。
- 已有一份“pyprt 兼容改造版”的街道规则文件雏形：`Street_Modern_Standard_WithFurniture_UV.cga`（但其中仍含大量官方规则逻辑，包含 `uvSpace` 分支，后续会逐步剥离为“pyprt 友好版本”）。

## 总体思路（推荐）
1) **几何由我们生成**：按每条 polyline 拆 segment，生成矩形带（X=长度, Y=Up, Z=宽度）。
2) **CGA 只做外观与摆放**：
   - 只使用米制 `split(x/z)`、`setupProjection/projectUV`、`repeat()` 等稳定算子；
   - 避免 `split(u,uvSpace,*)`、避免依赖 uvset1/2；
   - 贴图尺度与 CityEngine 资产库对齐（14m 车道、2m 人行道等）。
3) **纹理连续性靠 attribute**：后端计算每段在整条道路上的累计距离 `uOffsetM`，传给 CGA 做 `translateUV`，让纹理 U 在段间连续。

---

## 阶段拆分

### Phase 1：直路/折线路的视觉闭环（先把 80% 做像）
交付：折线路径 → 输出道路 GLB（路面+左右人行道），贴图比例正确，段间贴图连续。

工作项：
- 后端：给每个 segment 计算累计里程 `uOffsetM`（单位：米）。
- CGA：
  - `Street` startRule：`split(z)` → `SidewalkLeft | RoadSurface | SidewalkRight`。
  - `RoadSurface`：
    - `setupProjection(0, world.xz, 14, <laneWidth or computed>)` + `projectUV(0)`
    - `translateUV(0, uOffsetM/14, 0)`（核心：段间连续）
    - `texture(...)` 选择与车道数匹配的贴图（先固定 4 lanes 也可）。
  - `Sidewalk*`：`setupProjection(0, world.xz, 2, 2)` + `projectUV(0)` + sidewalk texture。

验收标准：
- 道路沿输入折线逐段贴合（位置与角度正确）。
- 人行道宽度固定可控（如 2.5m）。
- 车道贴图在折线转折处允许断几何，但 **U 不重置**（不会“每段重新开始画箭头/条纹”）。

### Phase 1.1：基础街具（外观加分项）
交付：道路两侧按固定间距摆放路灯/树（先不做路口逻辑）。

工作项：
- 在 `SidewalkLeft/Right` 内按长度 `repeat(x)` 摆放：
  - 路灯：从 `ESRI.lib/assets/Webstyles/StreetScene/...` 选一个轻量模型 `i()`。
  - 树：从 `ESRI.lib/assets/Webstyles/Vegetation/...` 选一个轻量模型。
- 提供属性控制：
  - `attr StreetLights = "Yes/No"`
  - `attr TreeInterval = 12`（米）

验收标准：
- 资产朝向正确（随道路方向旋转），不“横着躺”。
- 密度可调且性能可接受。

### Phase 2：路口/端部贴花（先做“看起来对”）
交付：每段起止端可选 stop line / crosswalk 的贴花（不依赖真实拓扑）。

建议策略：
- 对每段 segment：
  - 起点/终点各切一小段（例如 3–5m）做贴花；
  - 或者由后端标记“是路口端点/普通端点”。

### Phase 3：合并与性能（工程化）
交付：可选将同一路径/同一类道路合并输出，减少 drawcall 与段缝。

注意：
- 纹理连续性已经由 `uOffsetM` 解决一半；合并主要解决几何缝与性能。

---

## 数据与接口设计（建议）
以现有 `/generate_roads` 为基础，不走 `cityengineMode`。

### Request 增补建议
对后端内部每个 segment 生成 shape attribute：
- `uOffsetM`：从道路起点到当前 segment 起点的累计距离（米）。
- `segLenM`：当前段长度（米，可选）。
- `roadWidthM`：道路宽度（米，已有 `p.width`）。
- `laneWidthM` / `laneCount`：用于选贴图或计算分割。

### Response
沿用：
- `glbUrls[]`
- `transforms[]`（每段平移 + 旋转）

---

## 关键算法（后端）

### 1) polyline → segments
对每条 `coords`：
- 相邻点组成 segment；
- `segLen = hypot(dx,dy)`；
- `angle = atan2(dy,dx)`；
- `uOffsetM` 累计：`u += segLen`。

### 2) canonical geometry
每段用矩形：
- local 坐标：X=0..segLen，Z=±width/2（或相反但要统一）；
- 由 `transform` 把段放回世界。

### 3) 纹理连续（核心）
段内 `setupProjection/projectUV` 后，按 `uOffsetM` 做 `translateUV`：
- 如果 14m 为纹理周期：`translateUV(0, uOffsetM/14, 0)`
- 如果你改成 `tileUV` 等操作，也要保证 offset 的单位换算一致。

---

## CGA 编写原则（pyprt 友好）
1) 不使用 `uvSpace` split，不依赖 uvset1/2。
2) 只使用 uvset0：我们自己 `setupProjection(0, ...)`。
3) 尺度统一米制：
   - 车道贴图：14m 模块（与 `lanes_*_14x14m.jpg` 对齐）。
   - 人行道贴图：2x2m。
4) 参数化：宽度、人行道宽度、车道数、摆件间距都作为 `attr`。

---

## 风险与应对
- 段与段之间几何仍可能有“缝”：先用 `zLift`/轻微 overlap/合并策略缓解。
- 资产摆放在转角处可能穿插：Phase 1 先只在 segment 中段摆放，靠端点留空。
- 车道数与贴图选择：第一阶段先固定 2/4 lane 贴图，后续再扩展选择逻辑。

---

## 明日建议的第一件事（最小闭环）
1) 在后端给每个 segment 增加并传入 `uOffsetM` attribute。
2) 新建一份干净的规则文件（建议命名）：
   - `server/assets/rpk/` 对应的 RPK 内规则，或在现有 RPK 内替换/新增一个 “pyprt_road_v1.cga”。
3) CGA 里只做三段 split（左人行道/路面/右人行道）+ 两张贴图，确认：
   - `scope.sx` 是长度、`scope.sz` 是宽度；
   - `translateUV` 能让多段贴图连续。

---

## 需要你最终拍板的 3 个问题（明天再答也行）
1) 第一阶段优先级：贴图像官方 vs 街具像官方？
2) 输出形态：每段一个 GLB（轻量/好并行）还是合并一个 GLB（观感/性能更好）？
3) 路口是否必须第一阶段就做？还是先接受简化贴花方案？

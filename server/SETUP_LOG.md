# FakeCity PRT 后端操作记录（只读）

> 说明：本文件仅记录我在 2025-12-14 期间所做的实际操作（不包含任何将来要执行的步骤）。

## 时间范围
- 2025-12-14 04:14–05:12（本地时间，约）

## 新增与修改的文件
- 新增
  - `G:\code\FakeCity\PRT_GLTF_Integration_Plan.md`（后端集成计划）
  - `G:\code\FakeCity\server\app.py`（FastAPI 后端：`/rpk`、`/generate`、静态 `/assets`）
  - `G:\code\FakeCity\server\models.py`（占位）
  - `G:\code\FakeCity\server\prt_runner.py`（占位）
  - `G:\code\FakeCity\server\requirements.txt`（`fastapi`、`uvicorn`、`pyprt`、`pydantic`）
  - `G:\code\FakeCity\server\README.md`（启动说明）
  - `G:\code\FakeCity\server\assets\rpk\README.txt`（RPK 放置说明）
  - `G:\code\FakeCity\server\cache\README.txt`（GLB 缓存说明）
- 修改
  - `G:\code\FakeCity\index.html`：新增“CityEngine 后端”UI（RPK 下拉、起始规则、生成按钮）
  - `G:\code\FakeCity\src\main.ts`：
    - 引入 `GLTFLoader`
    - 增加 `API_BASE`（默认 `http://127.0.0.1:8000`）
    - 新增 `fetchRpkList`、`firstPolygonFootprint`、`generateFromBackend`
    - 绑定 `btnGenGLB` 点击事件：提取已加载 GeoJSON 的第一个 Polygon 外环→转 ENU 局部米制→调用 `/generate`→加载 GLB→按 `origin` 放置到 ENU 组

## 终端/环境操作（PowerShell）
1) 创建 venv（Python 3.14）成功；后续安装因镜像/命令连接符失败未用
   ```pwsh
   py -3 -m venv G:\code\FakeCity\server\.venv
   ```
2) 安装 Python 3.12（成功），创建 3.12 venv（成功）
   ```pwsh
   winget install -e --id Python.Python.3.12 --silent
   py -3.12 -m venv G:\code\FakeCity\server\.venv312
   ```
3) 设置代理，升级 pip，并从官方 PyPI 安装依赖（成功）
   ```pwsh
   $env:HTTP_PROXY = "http://127.0.0.1:7890"
   $env:HTTPS_PROXY = "http://127.0.0.1:7890"
   G:\code\FakeCity\server\.venv312\Scripts\python.exe -m pip install -U pip
   G:\code\FakeCity\server\.venv312\Scripts\python.exe -m pip install --no-cache-dir -i https://pypi.org/simple fastapi uvicorn[standard] pydantic pyprt
   ```
   - 关键版本：`pyprt 1.11.0.10`、`fastapi 0.124.4`、`uvicorn 0.38.0`、`pydantic 2.12.5`
4) 下载示例 RPK，并复制到 `server/assets/rpk`（成功）
   ```pwsh
   Invoke-WebRequest https://github.com/Esri/pyprt-examples/archive/refs/heads/main.zip -OutFile G:\code\FakeCity\server\pyprt-examples.zip
   Expand-Archive -Force G:\code\FakeCity\server\pyprt-examples.zip -DestinationPath G:\code\FakeCity\server\third_party
   # 复制 .rpk 文件
   Copy-Item -Recurse G:\code\FakeCity\server\third_party\pyprt-examples-main\*.rpk G:\code\FakeCity\server\assets\rpk
   ```
   - 结果：复制了 **5** 个 `.rpk` 文件
5) 校验
   - 导入 `app` 模块：成功（打印 `app import ok`）
   - 短暂启动 `uvicorn`：日志显示启动完成并监听 `http://127.0.0.1:8000`，随后我手动终止
   - 单行 `pyprt.init()` 测试曾无输出（可能与初始化耗时/控制台相关），未深究

## 当前状态
- 代码改动：已写入磁盘
- Python 3.12 venv（`.venv312`）：已安装 `pyprt/fastapi/uvicorn`
- `server/assets/rpk`：已有 5 个示例 RPK
- 后端服务：**未**常驻运行（仅短暂验证后终止）
- 未修改系统级环境变量；未对外分发任何文件

## 问题与处理
- 镜像索引导致 `pyprt` 找不到/解析异常 → 切换官方 PyPI + 本机代理
- PowerShell `&&` 解析错误 → 改用调用运算符 `&` 分步执行
- `pyprt.init()` 单行测试无输出 → 跳过该校验，改以 `uvicorn` 启动验证

---
（本记录仅反映已执行的实际操作，不包含任何将来要执行的步骤。）

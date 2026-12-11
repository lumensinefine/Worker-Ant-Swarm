# Worker Ant Swarm · 项目架构索引 (ARCHITECTURE)

本文档为工蚁系统（Worker Ant Swarm）的唯一结构导航基线，用于约束目录粒度、明确端云边界，并指导后续代码摸底清洗、TypeScript 同构微内核迁移与跨端打包。

---

## 1. 终极架构目标与端云边界

### 1.1 目标架构定位
- **同构微内核（Core Microkernel）**：纯 TypeScript 实现，零全局单例、无 DOM 依赖、严格事件驱动，可在浏览器、Node.js 与服务端同构运行。
- **可插拔三适配器（Pluggable Adapters）**：将环境相关能力收口为标准接口：
  - **Storage Adapter（存储适配器）**：已落地三态自动适配——Tauri v2 容器内默认使用 SQLite 事务存储（`TauriStorageAdapter`，WAL 模式 + 原子 UPSERT + 首次启动自动无损迁移旧 `localStorage` 与 4 个 IndexedDB 命名空间），Web 与 Capacitor 容器内保持 `BrowserStorageAdapter`（IndexedDB / localStorage），Node.js 无头环境使用 `MemoryStorageAdapter`。
  - **Transport Adapter（通信适配器）**：已落地原生免 CORS 多端适配——Tauri v2 走 `@tauri-apps/plugin-http`（`TauriTransportAdapter`，支持流式读取与本机 `127.0.0.1`），Capacitor 走 `CapacitorHttp`，Web / Node 走标准 `fetch`，并已预置 `CloudBridgeAdapter`（默认关闭、零开销的远端上云通信口）。
  - **File Adapter（文件适配器）**：Tauri 桌面端走系统原生另存对话框（`@tauri-apps/plugin-dialog` + `@tauri-apps/plugin-fs`），Tauri 安卓端走下载/文档目录写入与分享回退，Capacitor 走 Filesystem + Share，Web 走浏览器下载。
- **薄 UI 客户端与跨端容器**：前端采用 Vite 构建轻量薄视图层，已通过 **Tauri v2** 统一一套前端与 `src-tauri/` 原生壳层，安卓 APK 已接入 GitHub Actions 云端自动构建，Windows / macOS / Linux 桌面端配置与云端构建开关已全部就绪（同时保留既有 Capacitor 通道作为备用）。

### 1.2 端云切分原则
- **当前阶段（全本地闭环）**：所有核心引擎与 UI 运行于本地客户端，支持零后端离线调试与端侧直连模型。
- **目标演进（平滑迁云）**：核心大脑（`WorkerAntOrchestrator` 编排引擎、提示词配方、记忆提炼、API 密钥与配额治理）可零重写平滑迁移至云端服务；本地客户端仅保留薄 UI 壳、流式渲染与本地文件读写能力。

### 1.3 明确排除项
- **不引入游戏引擎专用架构**：不引入 DOD / ECS、WebGL / WebGPU 3D 渲染器等重型图形栈。
- **暂缓过度工程化拆分**：暂缓前端硬拆多线程 Worker 调度架构及前端插件物理隔离沙箱。

---

## 2. 一人 + AI 极简文件结构规范（硬约束）

为兼顾单人维护与 AI 上下文直读效率，主体源码严格收敛为 **11 个核心源文件**（根目录 `index.html` + `worker-ant-catalog.js` + `src/` 下 **9 个核心 `.ts` 模块**），严禁无故碎裂为几十上百个微小文件；所有环境相关能力统一经由 `RuntimeAdapters` 依赖注入，彻底消除核心层对浏览器全局对象的隐式耦合。

### 现行架构：11 个核心源文件映射与单向无环依赖表

| 依赖层级 | 文件路径 | 核心职责与导出符号 | 适配器边界 / 端云归属 |
| :---: | :--- | :--- | :--- |
| 0 | `index.html` | 页面骨架、Tailwind 深色布局、13 个模态框 DOM 容器与 `<script type="module" src="/src/ui-hubs.ts">` 入口 | 客户端壳层（端侧保留） |
| 0 | `worker-ant-catalog.js` | 外置预制积木源码、权威成熟包白名单与 MCP 预设插件目录（`window.WORKER_ANT_CATALOG`，先于应用模块加载） | 同构共享数据（可下发/可云托管） |
| 1 | `src/adapters.ts` | 核心共享域类型、`IStorageAdapter` / `ITransportAdapter` / `IFileAdapter` 接口、Browser/Capacitor、Memory/Headless 与 Tauri v2 实现（`TauriStorageAdapter`、`TauriTransportAdapter`、`TauriFileAdapter`、`CloudBridgeAdapter`、`detectRuntimePlatform`、`createTauriAdapters`、`createRuntimeAdapters`） | 适配器契约定义与多端实现层 |
| 2 | `src/config-i18n.ts` | `I18nManager`、`getLanguageOutputDirective`、`DIMENSION_SPECS`、`getDimensionSpec`、`MODEL_CATALOG` | 纯同构配置，零适配器依赖 |
| 3 | `src/stores.ts` | `ApiBatchImporter`、`SwarmCheckpointStore`、`SkillHubStore`、`BrickQuarantineGate`、`BrickRegistryStore`、`McpClientManager`、`CollectiveMemoryStore`、`createStores` | 注入 `storage` / `transport` / `files` |
| 4 | `src/analysis-patch.ts` | `BabelProtocolEngine`、`FileOutlineAnalyzer`、`AutoSegmenter`、`DecoherenceVerifier`、`PrecisionPatchApplier` | 核心大脑（纯同构分析，沙箱能力按需注入） |
| 5 | `src/runtime-debate.ts` | `DopamineRewardLedger`、`TheaterScriptEngine`、`ShiftSchedulerPool`、`RelayContinuationEngine`、`ConsensusDebateEngine`、`AuditArchiveExporter` | 核心大脑（注入 `storage` / `transport` / `files`） |
| 6 | `src/simulation.ts` | `SimulationFactory`（免真实 API Key 的全流程高仿真演练工厂） | 同构测试与演练层 |
| 7 | `src/orchestrator.ts` | `WorkerAntOrchestrator`（金字塔并发流水线、里程碑筑巢、双工作室赛马与全链路编排总控） | 核心大脑（接收 `RuntimeAdapters` 并向下透传） |
| 8 | `src/ui-main.ts` | 前端全局状态（`appState`）、主工作台渲染、核心弹窗控制器、运行生命周期、`UiHubHooks` / `registerUiHubHooks` 与独立源码导出 | 客户端薄壳，装配 `createRuntimeAdapters()`（自动识别 Web / Capacitor / Tauri 安卓 / Tauri 桌面） |
| 9 | `src/ui-hubs.ts` | 内置双语说明书与 FAQ、技能/积木/MCP/集体记忆中心交互及唯一前端 ESM 启动入口 `bootstrapApp()` | 客户端薄壳，注册反向钩子并启动应用 |

### 原生壳层与云端构建入口（严格极简）

| 路径 / 通道 | 核心组成与职责 | 产物与并存约定 |
| :--- | :--- | :--- |
| `src-tauri/` | 严格收敛为 6 个极简必需文件（`Cargo.toml`、`build.rs`、`tauri.conf.json`、`capabilities/default.json`、`src/lib.rs`、`src/main.rs`），一套代码同时覆盖 Android `cdylib` 与桌面端主窗口 | 包名 `com.workerant.swarm.tauri`，统一接入 SQLite / HTTP / FS / Dialog 4 个官方插件 |
| `scripts/prepare-tauri.mjs` | 零外部依赖脚本：生成 512×512 PNG 应用图标，并在初始化后幂等注入 Tauri Android 明文 HTTP、`WAKE_LOCK` 与中文应用名 `工蚁系统` | 供本地与 GitHub Actions 云端流水线共用 |
| `.github/workflows/build-tauri.yml` | Tauri v2 云端自动构建工作流：默认推送构建安卓 Debug APK，手动 `workflow_dispatch` 可勾选 `build_desktop` 一键构建 Windows / macOS / Linux 桌面安装包 | 安卓产物 `工蚁系统-tauri.apk`，桌面产物按平台矩阵自动归档 |
| Capacitor 备用通道 | `capacitor.config.json` / `scripts/prepare-apk.mjs` / `.github/workflows/build-apk.yml` | 包名 `com.workerant.swarm`，产物 `工蚁系统.apk`，与 Tauri 版手机端并存互不冲突 |

### 模块依赖与构建约定
- **严格单向无环依赖 DAG**：`adapters` ➔ `config-i18n` ➔ `stores` ➔ `analysis-patch` ➔ `runtime-debate` ➔ `simulation` ➔ `orchestrator` ➔ `ui-main` ➔ `ui-hubs`。
- **薄 UI 依赖倒置解耦**：`ui-main.ts` 与 `ui-hubs.ts` 通过 `UiHubHooks` / `registerUiHubHooks()` 实现反向钩子解耦，避免任何循环依赖；`src/ui-hubs.ts` 导出的 `bootstrapApp()` 为唯一前端 ESM 启动入口。
- **Vite 生产构建与分包输出**：Vite 构建自动将 `adapters` 至 `orchestrator` 共 7 个同构微内核模块打包为独立 `core-kernel` chunk 输出至 `www/`，供 Web 预览、Tauri v2 与 Capacitor Android APK 共享；4 个 `@tauri-apps/plugin-*` 均通过字面量动态 `import()` 由 Vite 自动拆为懒加载分包（严禁使用 `/* @vite-ignore */`），Web 与 Capacitor 环境首屏零加载开销，Tauri 离线 WebView 可 100% 正常解析。ES Modules 须经本地 HTTP 服务、Tauri WebView 或 Capacitor WebView 加载，不再支持 `file://` 直接双击打开。

---

## 3. 四阶段重构路线与逐文件摸底五项标准

### 3.1 四阶段重构路线
1. **阶段 1 · 无损物理拆包（已完成基线）**：通过确定性脚本将单文件 `index.html` 字节无损拆分为 `index.html` + `js/` 下 8 个经典脚本，通过 SHA-256 闭环校验与 `node --check` 语法体检。
2. **阶段 2 · 打包对齐与逐文件深度摸底清洗（2A~2E，已完成基线）**：对齐构建入口与静态资源路径，完成全库 10 个核心源文件的逐文件深度摸底清洗、边界加固与配置收口。
3. **阶段 3 · ESM + TypeScript 强类型与三适配器抽离（已完成基线）**：已完成 3A~3E 全量迁移，落地 `src/` 下 9 个严格 TypeScript 模块、`RuntimeAdapters` 依赖注入、Node.js 无头仿真闭环验证、Vite 生产构建（`core-kernel` 物理分包输出 `www/`）以及旧 `js/` 经典脚本清理。
4. **阶段 4 · Tauri v2 + SQLite 打包与上云迁出口（已完成基线）**：已完成 4A（Tauri 三适配器、SQLite WAL 事务存储与旧数据首次自动迁移、`CloudBridgeAdapter` 上云通信口）、4B（6 文件双端 `src-tauri/` 壳层、GitHub Actions 云端安卓 APK 出包与三端桌面构建就绪）与 4C（文档基线封版）。

### 3.2 逐文件摸底五项标准
在阶段 2 对每个文件执行深度清洗时，必须逐项核验以下五条标准：
1. **排雷修 Bug**：排查边界空值、异步竞态、异常中断、状态残留与类型隐式转换隐患。
2. **清除冗余与僵尸代码**：删除不可达分支、废弃兼容逻辑、重复工具函数与无用变量。
3. **剥离核心层隐蔽耦合**：彻底切断第 1~5 层核心逻辑对 `window`、`document`、`localStorage` 或 UI 全局变量的直接访问，统一改为参数注入或回调通信。
4. **提示词与魔法参数集中收口**：将散落的提示词模板、阈值常量与超时配置收口至明确的配置对象或静态常量区，避免硬编码漂移。
5. **逻辑重排与规范注释**：按“常量/配置 ➔ 数据规范化 ➔ 核心主流程 ➔ 辅助方法”顺序重排成员，补全简洁准确的 JSDoc 与职责注释。

---

## 4. 文档维护约定

- **同步更新铁律**：凡涉及核心文件增删、类或核心入口符号迁移、脚本加载顺序调整、适配器接口变更或打包路径调整，必须在同一变更批次内同步更新本 `ARCHITECTURE.md`。
- **结构审计基线**：任何新增能力在落地前须先核对第 2 节文件映射表，优先归入既有职责边界内的模块，前端核心严守 11 个源文件上限（`index.html` + `worker-ant-catalog.js` + `src/` 下 9 个核心 `.ts` 模块），原生壳严守 `src-tauri/` 6 文件极简结构。
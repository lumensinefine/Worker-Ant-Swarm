/* ============================================================================
 * 模块 8：内置说明书、技能库、积木与成熟包、MCP 插件、集体记忆中心交互控制器与应用启动引导
 * ============================================================================ */

import type {
  ApprovedPackageEntry,
  BrickEntry,
  CollectiveMemoryProfile,
  LangCode,
  McpServerConfig,
  MemoryTrait,
  SkillEntry
} from './adapters';
import { DIMENSION_SPECS, getDimensionSpec } from './config-i18n';
import {
  BrickQuarantineGate,
  CollectiveMemoryStore,
  SkillHubStore,
  type BrickImportInput,
  type BrickQuarantineReport,
  type RelayExecutorLike
} from './stores';
import { DecoherenceVerifier } from './analysis-patch';
import {
  appState,
  checkAndOfferCheckpointRestore,
  copyTextSafe,
  escapeHtml,
  getButtonEl,
  getDetailsEl,
  getEl,
  getInputEl,
  getSelectEl,
  getTextareaEl,
  hydrateAndBindPersistedControls,
  i18n,
  initMainUiEvents,
  loadSavedConfig,
  populateProviderPresets,
  readZipTextEntries,
  refreshAllWorkspaceViews,
  registerUiHubHooks,
  saveConfigToStorage,
  setModalVisible,
  setSwarmRunningUI,
  showToast,
  stores,
  triggerDownload,
  validateLiveApiReadiness
} from './ui-main';

/* ----------------------------------------------------------------------------
 * 1. 内置《使用说明书与常见问题答疑》数据与交互渲染器
 * ---------------------------------------------------------------------------- */

export interface ManualCardItem {
  heading: string;
  body: string;
}

export interface ManualSectionItem {
  tab: 'quickstart' | 'team' | 'workflow';
  icon: string;
  title: string;
  cards: ManualCardItem[];
}

export interface ManualFaqItem {
  q: string;
  a: string;
}

export interface ManualLangContent {
  sections: ManualSectionItem[];
  faqs: ManualFaqItem[];
}

export const MANUAL_CONTENT: Readonly<Record<LangCode, ManualLangContent>> = {
  'zh-CN': {
    sections: [
      {
        tab: 'quickstart',
        icon: '🚀',
        title: '一、3 分钟快速上手指南',
        cards: [
          {
            heading: '1. 先跑一遍「🧪 模拟体验」',
            body: '首次打开软件处于「🧪 模拟体验」模式，系统会临时挂载 6 名内置演练成员，无需填任何 API Key。直接点顶部「⚡ 一键模拟体验」，即可完整观摩：产品经理拆活 ➔ 异构评审团辩论 ➔ 甲方拍板台追问与锁定共识 ➔ 普通员工并行成稿与长文接力 ➔ 终审精准补丁 ➔ 纯净打包交付。'
          },
          {
            heading: '2. 切入「🌐 真实开工」配置自己的团队',
            body: '点左侧卡片 1 右上角切到「🌐 真实开工」，再点顶部「👥 团队成员管理」。真实花名册默认清空不混入任何假成员，你可以通过「📥 批量导入团队成员」一次贴入多个 API Key，或通过「➕ 添加新团队成员」逐个录用。'
          },
          {
            heading: '3. 下达需求与红线 → 验收带走',
            body: '不会写需求时可直接从下拉框选行业模板自动填充；把绝对不能突破的底线（例如“必须纯前端单文件”“必须包含 index.html”）一行一条写进「🔒 甲方核心红线」。交付完成后，点「📦 打包纯净成品」带走零过程痕迹的业务文件，需要复盘时再点「📑 导出全流程档案」。'
          }
        ]
      },
      {
        tab: 'team',
        icon: '👥',
        title: '二、团队成员管理、批量导入与全局模型范围',
        cards: [
          {
            heading: '1. 任意符号批量导入（api1 [任意符号] api2 ... apiN）',
            body: '在「📥 批量导入团队成员」文本框中，无论你的 API Key 之间隔着空格、逗号、换行、斜杠、括号、星号、井号、横杠还是中文注释（如 AIzaSyAAA###AIzaSyBBB---sk-111|||sk-222），点「⚡ 极速入职」都会自动提取并去重入职；遇到极度杂乱的表格或备忘录，也可点「🤖 AI识别API」。'
          },
          {
            heading: '2. 允许自动分配的大模型版本范围全局设置',
            body: '在「🛡️ 允许自动分配的大模型版本范围全局设置」中，开启「强制仅在范围内分配」后，系统只允许调用列表中的模型版本（防误用昂贵模型或高幻觉模型）。若某成员显示「⚙️ 选择允许使用的模型」，直接点击该按钮即可一键跳转并勾选放开对应模型；你也可以在成员行内直接填写多个逗号分隔模型（如 gemini-4-argon, gemini-3.5-flash-lite），系统会自动按任务难度匹配档位。'
          },
          {
            heading: '3. 全员干完即忘与轮岗防限流',
            body: '所有成员默认勾选全部 4 个岗位（产品经理 / 评审团 / 部门主管 / 普通员工），每次只接当前工单，干完立刻清空记忆并可自由升岗/降岗顶班；系统自动按人数分班轮休回血，大幅降低免费或低配额 API 的 429 限流概率。也可以点「✨ 按实力锁定分岗」让强模型专职统筹与终审、轻量模型专职一线写稿。'
          }
        ]
      },
      {
        tab: 'workflow',
        icon: '🔺',
        title: '三、金字塔协作、共识拍板与全链路自动分段',
        cards: [
          {
            heading: '1. 金字塔四层流水线与「部门主管」自由开关',
            body: '简单任务由产品经理直派普通员工秒出；复杂多模块板块先经「部门主管」细化工单并初审打补丁。你可以随时在左侧卡片或金字塔面板关闭「部门主管」精简层级、省额度提速。'
          },
          {
            heading: '2. 异构盲审 × 甲方拍板台多轮答疑',
            body: '开工前（蓝图）与交货前（终审）可触发「异构评审团」自动优先挑选不同模型/平台的成员盲审挑刺或提构想。在「⚖️ 甲方拍板台」里，你可以对看不懂的术语、预算或工期取舍直接向产品经理或评审团多轮追问，把认可的建议一键加入补充设定，最后拍板提炼纯执行指令单，中间争议过程绝不污染下游写稿。'
          },
          {
            heading: '3. 大型项目防缩水、自动接力与动态新建文件',
            body: '勾选「🧩 全链路智能自动分段」后：超长需求书自动分段提炼；上传的数百 KB 旧源码/参考资料自动生成行段地图，普通员工可自主按需调阅或并行分片改写；长代码输出触发接力暗号、长度上限或括号/HTML 未闭合时自动换棒续写（最高弹性扩至 20 棒）；大型 3D/网页项目自动补齐缺失的 index.html，终审和打回修改均支持动态新建文件。'
          },
          {
            heading: '4. 里程碑增量筑巢与导演试玩验收台',
            body: '系统采用统一里程碑增量筑巢引擎：简单任务自动以 1 个里程碑快出，大型/3D 游戏等复杂项目自动拆解为多里程碑逐步构建；每完成一个里程碑自动冻结已验收核心文件并固化浏览器回归断言。开启导演试玩暂停后，可在「🎬 里程碑导演试玩验收台」现场试玩 HTML/Canvas 成品、核查视觉与回归绿灯，并随时打回精修或无限动态追加新里程碑；需要通宵挂机时取消勾选即可自动连跑到底。'
          },
          {
            heading: '5. 三档一键场景预设与手机小模型防爆窗',
            body: '卡片 1 顶部提供「⚡ 极速单兵 / 🏢 标准团队 / 🏗️ 重型筑巢」三档预设：极速单兵关闭主管与辩论并单阶段直出，最适合短文、小脚本与本机小模型；标准团队兼顾蓝图共识与速度；重型筑巢全开双阶段辩论与多里程碑导演试玩。底层单文件直读上限自动按模型能力适配（主流/强力本地 16K~45K，触发上下文溢出自动降维保护），同时保留 2K / 4K 极简档位供小模型手动锁定。'
          },
          {
            heading: '6. 报错/断网自动重连与原地断点续跑',
            body: '运行中若遇网络瞬断或网关 502/503/504，引擎会自动挂起等待网络恢复或指数退避重连；若发生上下文溢出或长时间断网导致中断，系统会自动规范现场并落盘断点，同时保留直播间「▶️ 继续干活」按钮与顶部断点横幅。无需重启应用，网络恢复或调整档位、直读上限、挂载技能后直接点击「▶️ 继续干活」，即可按最新配置原地无缝续跑。'
          },
          {
            heading: '7. 安卓 APK 安装与直连本机模型',
            body: '打包为安卓 APK 运行时，网络层自动走原生通道绕过浏览器 CORS 跨域限制，并支持直连手机本机或局域网 OpenAI 兼容模型（如 Termux / llama.cpp 的 http://127.0.0.1:8080/v1，免填 API Key 且自动探测模型）；长时间任务自动启用防息屏唤醒锁，成品与审计 ZIP 直接调起系统原生保存与分享。'
          },
          {
            heading: '8. 实验性功能总览（默认全关零消耗）',
            body: '卡片 1 提供 9 项独立可自由组合的实验开关：多巴胺奖惩机制、红白脸机制、盲写双蓝图、双工作室赛马机制（甲组稳健工程 vs 乙组创新探索匿名 PK 与跨队缝合）、末位淘汰与清盘重生、3A 四道阶段门控、公司职场剧情剧场、👑 外挂总脑交接桥（默认仅蓝图节点暂停交接，支持按需勾选赛马与终审）以及🗼 巴别语引擎（用确定性 § 符号方言压缩内部交接上下文，默认仅作用于管理层并开启出库纯净防泄露守卫）。实验面板顶部内置安全与稳定提醒、动态开启计数徽章及「🛡️ 一键全部关闭」按钮，默认全关零消耗，异常时可一键恢复安全基线。'
          },
          {
            heading: '9. 多巴胺奖惩机制与理论默认参数',
            body: '多巴胺奖惩引擎内置归一化 UCB1（探索系数 C=1.414）与 EMA（α=0.30）动态路由、冷启动 82 分/领先 12% 的动态幽灵标杆，以及前景理论损失厌恶比约 2.2 的两级奖惩矩阵（如沙箱通过 +10、补丁首中 +15、空壳摸鱼 -35、阶段验收 +80、甲方打回 -50）。默认开启「🧠 有界数学自适应控制」：在数学最优区间内自动执行 UCB1 经验方差收缩、EMA 残差变步长、失败阶梯升温、停滞驱动变异与剩余空间幽灵标杆调节，并支持在开发者选项中随时关闭以开展静态参数 A/B 对比。看板支持老板实时点赞发奖或手动扣分并沉淀红线墓碑。'
          },
          {
            heading: '10. 开发者选项说明',
            body: '卡片 1 底部折叠的「🛠️ 开发者选项」集中收纳数学路由超参、奖惩分值矩阵、剧场解说员节点绑定以及原底层工程内核参数（强制 SEARCH/REPLACE、隔离沙箱、自动分段与单文件直读上限）。普通用户无需改动，高阶用户可按实验需求微调或一键点击「🔄 恢复理论最优默认值」。'
          },
          {
            heading: '11. 外置包与模块化积木组装（0 Token 粘贴）',
            body: '点击顶部「🧱 积木与成熟包」或卡片 1 组装条可管理预制积木与权威成熟包白名单。内置目录由同级 worker-ant-catalog.js 提供（缺失时温和降级，仍支持手动导入）。产品经理拆单时声明 useBrick 即可由程序 0 Token 原样粘贴并确定性注入顶部 CONFIG 参数，严禁重抄源码；导入外部积木必须经过四道安全检疫（协议/体积、毒理后门、耦合度、断网沙箱真跑），高危项自动拦截禁止入库。'
          },
          {
            heading: '12. MCP 插件桥接（默认关闭 · 按需查证）',
            body: '点击顶部「🔌 MCP 插件」可按需添加精选或自定义 MCP 服务器（支持 Streamable HTTP 与 SSE，本机 stdio 版 MCP 可一键复制 supergateway 桥接命令）。总开关默认关闭零消耗；开启并拉取工具清单后，可细粒度勾选单工具白名单，供评审与终审阶段按需查证官方文档、外部仓库或实时状态。'
          },
          {
            heading: '13. 多媒体导演全能模板（音/视/图制作与编辑）与插件联动',
            body: '需求模板下拉框内置 6 大多媒体导演模板（视频编辑、视频制作、音乐编辑、音乐制作、图片编辑、图片制作）。选中后会自动勾选对应的 0 Token 离线预制积木与成熟包（支持浏览器实时预览与 WebM/WAV/PNG 导出），并温和提示可前往「🔌 MCP 插件」按需挂载 FFmpeg、ImageMagick/Sharp、AI 绘图、音频 DSP 或视频生成插件，由产品经理总导演直接编排一线员工实操调用。'
          },
          {
            heading: '14. 工蚁集体记忆（老管家偏好档案）与科学三步立项分发',
            body: '点击顶部「🧠 集体记忆」可管理独立本地持久化的偏好与避坑档案（支持导出/导入 .json 与 .md 迁移，或在卡片 1 取消勾选实现“本次免记忆”）。系统在点赞、扣分、拍板、赛马与打回时以 0 Token 静默采集反馈信号，经 AI 剥离单次业务专有名词后抽象沉淀为跨项目可复用规则；开工时严格执行三步链路：先物理隔离记忆锁定当次硬要求 ➔ 再叠加老管家偏好并自动豁免冲突项（当次需求永远优先）➔ 再拆解蓝图派发工单，云端大模型与本机模型一视同仁。'
          }
        ]
      }
    ],
    faqs: [
      {
        q: 'Q1：为什么切到「🌐 真实开工」后，花名册是空的？默认成员去哪了？',
        a: '内置的 6 名演练成员仅用于「🧪 模拟体验」演示全流程，真实开工模式下绝不混入无密钥的假成员。请点击「👥 团队成员管理」批量粘贴或手动添加你自己的真实 API Key，即可立刻使用。'
      },
      {
        q: 'Q2：成员卡片上出现「⚙️ 选择允许使用的模型」提示怎么办？',
        a: '说明你开启了「允许自动分配的大模型版本范围全局设置」，但该成员配置的模型 ID 还没被放进允许列表。直接点击卡片上的「⚙️ 选择允许使用的模型」按钮，系统会自动跳转到全局设置区并展开模型库，点击勾选对应模型或点「📥 同步花名册」即可解除限制。'
      },
      {
        q: 'Q3：真实开工时报错 Failed to fetch 或网络被拦截（CORS）怎么解决？',
        a: '因为本工具是纯前端单文件网页，部分官方 API 端点出于浏览器安全策略不允许直接跨域访问。解决方法：① 换用支持浏览器 CORS 直连的官方端点（如 Google Gemini OpenAI 兼容端点、DeepSeek、OpenRouter 等）；② 或在接口地址处填入你自己的支持 CORS 的反向代理 / 中转站 URL。'
      },
      {
        q: 'Q4：批量导入 API Key 支持哪些格式？',
        a: '支持几乎任意格式：用任意多个符号、空格、换行、逗号、斜杠、括号分隔的纯密钥（如 api1###api2---api3）；标准 JSON 数组；.env 文件（KEY=VALUE）；三段式 key|https://endpoint|model；或者直接上传备忘录点「🤖 AI识别API」智能解析。'
      },
      {
        q: 'Q5：遇到 429 限流 / 配额不足怎么办？',
        a: '① 多导入几个不同平台或账号的 API Key，选择「自动轮班防限流」策略；② 适当调低「⚡ 同时干活人数」（如改 2 人稳妥并行）；③ 在「团队成员管理」中调低单个成员的“单轮接活上限”并拉长“回血秒数”；系统遇到 429 也会自动退避并换人顶班。'
      },
      {
        q: 'Q6：如何让团队做出体量充实、可直接打开玩的大型 3D 游戏或网页工具？',
        a: '① 选择「🎮 游戏与互动创意设计」或「💻 软件 / 网页工具开发」模板；② 在需求和红线中明确写出核心玩法、模块清单以及“必须生成可直接运行的 index.html”；③ 确保开启「🧩 全链路智能自动分段」并将接力上限设为 10 次或 20 次，同时为团队配备至少 1 名均衡/强脑力模型成员。'
      },
      {
        q: 'Q7：交货后发现漏了某个文件（比如忘了生成 index.html），打回有用吗？',
        a: '有用！点击「🔁 不满意打回」，直接用大白话写“请补建 index.html 入口并串联所有模块”，系统会通过动态新建工单通道实际生成该文件并落盘到「📦 交付成品」，不再只是口头答应。'
      },
      {
        q: 'Q8：上传几百 KB 的超大旧源码让团队改造，会不会超出上下文被截断？',
        a: '不会。保持「🧩 全链路智能自动分段」开启后，系统会自动对超大参考文件切分并建立行号分段地图，产品经理可按行段派活，普通员工支持自主检索/调阅原文或整文件并行分片改写并无缝缝合。'
      },
      {
        q: 'Q9：我的 API Key 安全吗？断网、报错或刷新页面后干了一半的项目会丢吗？',
        a: '① API Key 仅保存在你本机浏览器的 localStorage，请求直接从客户端发往你配置的接口地址，不经过任何第三方中间服务器。② 每次工单完工及异常中断都会自动写入 IndexedDB 断点存档；报错或断网后无需重启应用，调整网络或参数后直接在直播间点「▶️ 继续干活」或顶部「🔄 断点续跑」横幅即可原地恢复。'
      },
      {
        q: 'Q10：「📦 打包纯净成品」和「📑 导出全流程档案」有什么区别？',
        a: '「打包纯净成品」只包含最终业务代码/文档（零 AI 痕迹、零过程废话），可直接发给客户或上线；「导出全流程档案」则把纯净成品与需求、红线、共识辩论、答疑记录、程序重算的标准 Unified Diff 和调度日志分目录归档，便于复盘审计。'
      }
    ]
  },
  'en-US': {
    sections: [
      {
        tab: 'quickstart',
        icon: '🚀',
        title: '1. Quick Start in 3 Minutes',
        cards: [
          {
            heading: '1. Try Simulation Mode First',
            body: 'The app opens in Simulation Mode with 6 temporary built-in demo members—no API keys needed. Click "Quick Simulation" to watch the entire flow: PM task breakdown → cross-model consensus debate → Client Sign-off & Q&A → parallel drafting & relay → deterministic patching → clean delivery.'
          },
          {
            heading: '2. Switch to Live API & Add Your Real Team',
            body: 'Toggle to "Live API" in Card 1, then open "Team Roster". The real roster starts completely clean with zero fake placeholder nodes. Batch-import multiple API keys at once or add members individually.'
          },
          {
            heading: '3. Submit Brief + Redlines → Ship Clean Deliverables',
            body: 'Pick a starter brief template if needed, list non-negotiable constraints in Core Redlines (one per line), and launch. Export "Clean Delivery ZIP" for spotless business files, or "Full Audit Archive" for full debate, diff, and telemetry records.'
          }
        ]
      },
      {
        tab: 'team',
        icon: '👥',
        title: '2. Team Roster, Any-Symbol Batch Import & Global Model Scope',
        cards: [
          {
            heading: '1. Universal Batch Import (api1 [any symbols] api2 ... apiN)',
            body: 'Paste any number of API keys separated by any symbols, spaces, commas, slashes, brackets, dashes, or newlines (e.g., AIzaSyAAA###AIzaSyBBB---sk-111|||sk-222) and click "Quick Import". For messy tables or notes, click "AI Extract APIs".'
          },
          {
            heading: '2. Global Allowed LLM Versions Scope',
            body: 'Enable "Enforce Strict Allowlist" to lock auto-allocation strictly to approved model IDs. If a member shows "Select Allowed Model", click the badge to jump straight to the global model catalog and toggle allowed versions.'
          },
          {
            heading: '3. Stateless Rotation & Anti-429 Shifts',
            body: 'Every agent is stateless (Brief → Output only) and automatically rotates shifts with cooldown recovery to avoid 429 rate limits. You can either allow free any-role rotation or lock roles by model strength.'
          }
        ]
      },
      {
        tab: 'workflow',
        icon: '🔺',
        title: '3. Pyramid Pipeline, Consensus Q&A & Auto-Segmentation',
        cards: [
          {
            heading: '1. Pyramid Routing & Supervisor Toggle',
            body: 'Simple tasks go straight from PM to workers; complex tracks pass through Department Supervisors for fine-grained breakdown and first-pass QA. Toggle Supervisors on/off anytime.'
          },
          {
            heading: '2. Cross-Model Blind Review & Client Sign-off Q&A',
            body: 'Reviewers automatically prefer different models/hosts from the drafter. In the Client Sign-off modal, ask follow-up questions in plain language before locking a pure, noise-free Consensus Directive.'
          },
          {
            heading: '3. Anti-Stub Relay, Auto-Segmentation & Dynamic File Creation',
            body: 'With Full-Pipeline Auto-Segmentation enabled, huge briefs and large reference files are segmented automatically, workers can pre-read sections on demand, long code extends relay batons up to 20 rounds, and missing entry files like index.html can be created dynamically.'
          },
          {
            heading: '4. Milestone Incremental Nesting & Director Playtest Modal',
            body: 'Simple briefs run in a single milestone while large/3D projects automatically break into progressive milestones. Completed core files are frozen with accumulated browser regression assertions. In the Director Playtest modal, interact with the live HTML/Canvas build, inspect visual & regression status, rework the current stage, or append unlimited new milestones; uncheck pause for unattended overnight runs.'
          },
          {
            heading: '5. Three One-Click Scene Presets & Local Small-Model Protection',
            body: 'Card 1 includes "⚡ Solo Express / 🏢 Standard Team / 🏗️ Heavy Nesting" presets: Solo Express disables supervisors and debates for single-pass speed (ideal for short briefs, scripts, and local models); Standard Team balances blueprint alignment and velocity; Heavy Nesting enables full dual debates and multi-milestone playtesting. Auto direct-read limits adapt by model capability (16K–45K for standard/strong local models with automatic context-overflow downscaling), while preserving manual 2K / 4K minimal presets for small local models.'
          },
          {
            heading: '6. Auto-Reconnect & In-Place Checkpoint Resume on Errors',
            body: 'If connectivity drops or transient 502/503/504 gateway errors occur, the engine pauses until online or retries with exponential backoff. If a run still stops due to prolonged outage or context limits, the state is normalized and saved automatically while keeping the live monitor "▶️ Resume Work" button and top checkpoint banner ready. Adjust presets, read limits, or mounted skills and click "▶️ Resume Work" to continue in place without restarting.'
          },
          {
            heading: '7. Android APK & Local On-Device Model Support',
            body: 'When packaged as an Android APK, requests use the native HTTP bridge to bypass browser CORS limits and connect directly to local OpenAI-compatible servers (e.g. http://127.0.0.1:8080/v1 with no API key required). Screen wake-lock stays active during long runs, and exports invoke native file save/share sheets.'
          },
          {
            heading: '8. Experimental Features Overview (Zero Cost When Off)',
            body: 'Card 1 includes 9 independent experimental toggles: Dopamine Reward System, Red/White-Face Audit, Blind Dual Blueprint, Dual-Studio Horse Racing (Studio Alpha vs Studio Beta anonymous PK & per-file stitching), Elimination & Rebirth, 3A Four-Stage Gate, Workplace Drama Theater, 👑 External Brain Bridge (pauses at Blueprint by default, with optional Race Verdict & Final QA toggles), and 🗼 Babel Engine (deterministic § symbolic dialect for compact internal handoffs, management-only by default with an output purity guard). The panel features a safety & stability notice, live active-count badge, and a one-click "🛡️ Disable All" reset to the zero-cost safe baseline.'
          },
          {
            heading: '9. Dopamine Reward System & Theoretical Defaults',
            body: 'The reward ledger uses normalized UCB1 (C=1.414) / EMA (α=0.30) routing, a dynamic Ghost Rival benchmark (+12% lead, 82 cold-start, capped at 95), and a ~2.2 loss-aversion matrix (sandbox pass +10, first-hit patch +15, lazy stub -35, gate acceptance +80, client rework -50). Bounded Adaptive Math Control is enabled by default—applying UCB1 empirical-variance shrinkage, residual-driven EMA step sizing, failure-stepped temperature ramping, stagnation-driven mutation, and remaining-headroom ghost benchmarking within optimal bounds, and can be toggled off in Developer Options for static A/B comparison. Live board controls allow executive bonus awards and manual penalties with automatic tombstone logging.'
          },
          {
            heading: '10. Developer Options Guide',
            body: 'The collapsible "🛠️ Developer Options" drawer consolidates math hyperparams, reward/penalty weights, theater commentator node binding, and core kernel controls (strict SEARCH/REPLACE, sandbox probes, auto-segmentation, direct-read limits), plus a one-click "Reset to Optimal Defaults" button.'
          },
          {
            heading: '11. Modular Prefab Bricks & Approved Packages (0-Token Paste)',
            body: 'Open "🧱 Bricks & Packages" to manage quarantined prefab bricks and approved package allowlists (loaded from sibling worker-ant-catalog.js with graceful fallback). When the PM declares useBrick, the engine pastes verified code at 0 tokens with deterministic CONFIG injection; custom imports must pass 4-gate quarantine (license/size, malware scan, coupling check, offline sandbox).'
          },
          {
            heading: '12. MCP Plugin Bridge (Off by Default · On-Demand)',
            body: 'Open "🔌 MCP Plugins" to add curated or custom Streamable HTTP / SSE MCP servers (copy built-in supergateway commands for stdio MCPs). Zero cost when disabled; once enabled and tools are fetched, toggle per-tool allowlists for on-demand documentation or external verification during review.'
          },
          {
            heading: '13. Multimedia Director Templates (Video / Audio / Image) & Plugin Orchestration',
            body: 'The brief selector includes 6 multimedia templates (Video Edit/Prod, Music Edit/Prod, Image Edit/Prod). Selecting one automatically mounts matching offline 0-token bricks and approved packages (with browser preview and WebM/WAV/PNG export) and gently suggests optional MCP plugins (FFmpeg, Image Ops, Image Gen, Audio DSP, Video Gen) for real external processing when enabled.'
          },
          {
            heading: '14. Collective Memory (Preference & Pitfall Archive) & 3-Step Dispatch',
            body: 'Open "🧠 Memory" to manage your standalone local preference and pitfall archive (export/import .json or .md anytime, or uncheck it in Card 1 for a memory-free run). Feedback signals from bonuses, penalties, sign-offs, race choices, and reworks are captured silently at 0 tokens and distilled into project-agnostic rules. At launch, the PM runs a strict 3-step pipeline: isolate current hard requirements ➔ fuse preferences with conflict arbitration (current brief always wins) ➔ dispatch tasks equally across cloud and local models.'
          }
        ]
      }
    ],
    faqs: [
      {
        q: 'Q1: Why is my roster empty when I switch to Live API mode?',
        a: 'Built-in demo members are shown only in Simulation Mode so they never pollute your production roster. Open "Team Roster" to batch-import or add your real API keys.'
      },
      {
        q: 'Q2: What does the "Select Allowed Model" badge mean?',
        a: 'Strict model allowlist is active and that member\'s model ID is not yet enabled in the global scope. Click the badge to jump to the Global Allowed LLM Versions Scope and select it or click "Sync Roster".'
      },
      {
        q: 'Q3: How do I fix CORS / Failed to fetch errors in Live API mode?',
        a: 'Some official API endpoints block browser direct requests. Use a CORS-friendly endpoint (such as Gemini OpenAI-compatible, DeepSeek, or OpenRouter) or point the endpoint URL to your CORS-enabled proxy.'
      },
      {
        q: 'Q4: How do I prevent 429 rate-limit failures?',
        a: 'Import multiple keys across providers, keep "Auto Shift Rotation" enabled, reduce parallel workers to 2–4, and adjust per-shift call caps and cooldown seconds.'
      },
      {
        q: 'Q5: Are my API keys safe, and can I resume after errors, disconnects, or reloads?',
        a: 'Keys stay strictly inside localStorage and never pass through any third-party backend. Progress snapshots save automatically to IndexedDB on every milestone and unexpected error—after fixing network issues or adjusting presets/read limits/skills, click "▶️ Resume Work" in the Live Monitor or "🔄 Resume Run" in the top banner without restarting.'
      }
    ]
  }
};

export function initManualModalUI(): void {
  let currentTab = 'all';
  let keyword = '';

  const renderManual = (): void => {
    const body = getEl('manualContentBody');
    if (!body) return;
    const langKey: LangCode = i18n.isEnglish() ? 'en-US' : 'zh-CN';
    const data = MANUAL_CONTENT[langKey] || MANUAL_CONTENT['zh-CN'];
    const q = keyword.trim().toLowerCase();

    document.querySelectorAll('.manual-tab-btn').forEach(btn => {
      const active = btn.getAttribute('data-manual-tab') === currentTab;
      btn.className = active
        ? 'manual-tab-btn px-2.5 py-1.5 rounded-lg font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 whitespace-nowrap shrink-0'
        : 'manual-tab-btn px-2.5 py-1.5 rounded-lg font-medium bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800 whitespace-nowrap shrink-0';
    });

    const blocks: string[] = [];
    for (const sec of data.sections) {
      if (currentTab !== 'all' && currentTab !== sec.tab) continue;
      const cards = sec.cards.filter(
        c =>
          !q ||
          c.heading.toLowerCase().includes(q) ||
          c.body.toLowerCase().includes(q) ||
          sec.title.toLowerCase().includes(q)
      );
      if (cards.length === 0) continue;
      blocks.push(`
        <div class="rounded-2xl border border-slate-800 bg-slate-950/85 overflow-hidden">
          <div class="px-3.5 py-2.5 bg-slate-900/90 border-b border-slate-800 font-bold text-emerald-200 text-xs flex items-center gap-1.5">
            <span>${sec.icon}</span>
            <span>${escapeHtml(sec.title)}</span>
          </div>
          <div class="p-3 space-y-2.5">
            ${cards
              .map(
                c => `
                <div class="p-3 rounded-xl bg-slate-900/80 border border-slate-800/90 space-y-1">
                  <div class="font-semibold text-white leading-snug">${escapeHtml(c.heading)}</div>
                  <p class="text-[11px] text-slate-300 leading-relaxed break-words">${escapeHtml(c.body)}</p>
                </div>
              `
              )
              .join('')}
          </div>
        </div>
      `);
    }

    if (currentTab === 'all' || currentTab === 'faq') {
      const faqs = data.faqs.filter(f => !q || f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q));
      if (faqs.length > 0) {
        const faqTitle = i18n.isEnglish() ? 'Frequently Asked Questions (FAQ)' : '四、常见问题答疑（FAQ）';
        blocks.push(`
          <div class="rounded-2xl border border-amber-500/35 bg-slate-950/85 overflow-hidden">
            <div class="px-3.5 py-2.5 bg-amber-950/30 border-b border-slate-800 font-bold text-amber-200 text-xs flex items-center gap-1.5">
              <span>❓</span>
              <span>${escapeHtml(faqTitle)}</span>
            </div>
            <div class="p-3 space-y-2">
              ${faqs
                .map(
                  (f, idx) => `
                  <details ${idx < 3 || q ? 'open' : ''} class="rounded-xl bg-slate-900/85 border border-slate-800 p-2.5">
                    <summary class="cursor-pointer select-none font-semibold text-amber-100 leading-snug break-words">${escapeHtml(
                      f.q
                    )}</summary>
                    <p class="mt-2 pt-2 border-t border-slate-800/80 text-[11px] text-slate-300 leading-relaxed break-words">${escapeHtml(
                      f.a
                    )}</p>
                  </details>
                `
                )
                .join('')}
            </div>
          </div>
        `);
      }
    }

    body.innerHTML =
      blocks.length > 0
        ? blocks.join('')
        : `<div class="py-12 text-center text-slate-500">${escapeHtml(i18n.t('manual.noMatch'))}</div>`;
  };

  getButtonEl('btnOpenManual')?.addEventListener('click', () => {
    renderManual();
    setModalVisible('manualModal', true);
  });
  getButtonEl('btnCloseManual')?.addEventListener('click', () => setModalVisible('manualModal', false));
  document.querySelectorAll('.manual-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      currentTab = btn.getAttribute('data-manual-tab') || 'all';
      renderManual();
    });
  });
  getInputEl('manualSearchInput')?.addEventListener('input', e => {
    keyword = (e.currentTarget as HTMLInputElement).value || '';
    renderManual();
  });
  i18n.onChange(() => {
    const m = getEl('manualModal');
    if (m && !m.classList.contains('hidden')) renderManual();
  });
}

/* ----------------------------------------------------------------------------
 * 2. 开源 Skill 技能与资源库中心交互控制器
 * ---------------------------------------------------------------------------- */

export function getSelectedSkillsList(): SkillEntry[] {
  const selectedSet = new Set(appState.selectedSkillIds || []);
  return (appState.installedSkills || []).filter(s => selectedSet.has(s.id));
}

export function renderTaskSkillSelector(): void {
  const container = getEl('taskSkillOptionsContainer');
  const badge = getEl('taskActiveSkillsBadge');
  const headerBadge = getEl('headerSkillCountBadge');
  const installed = appState.installedSkills || [];
  const selectedSet = new Set(appState.selectedSkillIds || []);

  if (headerBadge) headerBadge.textContent = String(installed.length);
  if (badge) badge.textContent = i18n.t('skillHub.selectedBadge', { count: selectedSet.size });
  if (!container) return;

  if (installed.length === 0) {
    container.innerHTML = `<span class="text-[10px] text-slate-400">${escapeHtml(
      i18n.t('skillHub.taskEmptyHint')
    )}</span>`;
    return;
  }

  container.innerHTML = installed
    .map(sk => {
      const active = selectedSet.has(sk.id);
      const chars = Number(sk.charCount) || String(sk.content || '').length;
      const microBadge = sk.isDistilled
        ? `<span class="text-[9px] px-1 py-0.5 rounded bg-cyan-500/25 text-cyan-200 border border-cyan-400/40 whitespace-nowrap shrink-0">${escapeHtml(
            i18n.t('skillHub.distillBadge', { chars })
          )}</span>`
        : '';
      return `
        <button
          type="button"
          data-toggle-task-skill="${escapeHtml(sk.id)}"
          title="${escapeHtml(sk.description || sk.name)}"
          class="px-2 py-1 rounded-lg text-[11px] transition border inline-flex items-center gap-1 max-w-full text-left ${
            active
              ? 'bg-fuchsia-500/25 text-fuchsia-100 border-fuchsia-400/60 font-semibold'
              : 'bg-slate-900 text-slate-300 hover:text-white border-slate-700'
          }"
        >
          <span>${active ? '✓' : '+'}</span>
          <span class="truncate max-w-[160px]">${escapeHtml(sk.name)}</span>
          ${microBadge}
        </button>
      `;
    })
    .join('');

  container.querySelectorAll('[data-toggle-task-skill]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-toggle-task-skill');
      if (!id) return;
      const set = new Set(appState.selectedSkillIds || []);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      appState.selectedSkillIds = Array.from(set);
      renderTaskSkillSelector();
    });
  });
}

export function renderSkillHubModal(): void {
  const featuredBox = getEl('featuredSkillReposContainer');
  const installedBox = getEl('installedSkillsListContainer');
  const installedTitle = getEl('installedSkillsTitle');
  const installed = appState.installedSkills || [];
  const installedRepos = new Set(installed.map(s => s.repo));
  const selectedSet = new Set(appState.selectedSkillIds || []);

  if (installedTitle) {
    installedTitle.textContent = i18n.t('skillHub.installedTitle', { count: installed.length });
  }

  if (featuredBox) {
    featuredBox.innerHTML = SkillHubStore.FEATURED_REPOS.map(item => {
      const already = installedRepos.has(item.repo);
      return `
        <div class="p-3 rounded-xl bg-slate-950/90 border ${
          already ? 'border-emerald-500/40' : 'border-slate-800'
        } flex flex-col justify-between gap-2">
          <div class="space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="font-semibold text-white leading-snug">${escapeHtml(item.title)}</span>
              <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-fuchsia-300 border border-fuchsia-500/30 whitespace-nowrap shrink-0">${escapeHtml(
                item.category
              )}</span>
            </div>
            <div class="text-[10px] code-font text-slate-400 break-all">${escapeHtml(item.repo)}</div>
            <p class="text-[11px] text-slate-300 leading-relaxed">${escapeHtml(item.desc)}</p>
          </div>
          <div class="flex items-center justify-end pt-1">
            <button
              type="button"
              data-download-skill-repo="${escapeHtml(item.repo)}"
              data-download-skill-branch="${escapeHtml(item.branch || 'main')}"
              class="px-3 py-1 rounded-lg text-[11px] font-semibold transition ${
                already
                  ? 'bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 border border-emerald-500/40'
                  : 'bg-fuchsia-600 hover:bg-fuchsia-500 text-white'
              }"
            >${escapeHtml(already ? i18n.t('skillHub.btnRedownload') : i18n.t('skillHub.btnDownload'))}</button>
          </div>
        </div>
      `;
    }).join('');

    featuredBox.querySelectorAll<HTMLButtonElement>('[data-download-skill-repo]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const repo = btn.getAttribute('data-download-skill-repo') || '';
        const branch = btn.getAttribute('data-download-skill-branch') || 'main';
        const oldTxt = btn.textContent;
        btn.disabled = true;
        btn.textContent = i18n.t('skillHub.downloading');
        try {
          const items = await stores.skills.downloadFromGitHubRepo(repo, branch);
          await reloadInstalledSkills();
          showToast(i18n.t('skillHub.downloadedToast', { repo, count: items.length }), 'success');
        } catch (err) {
          showToast(
            i18n.t('skillHub.downloadFailed', { repo, msg: err instanceof Error ? err.message : String(err) }),
            'error'
          );
        } finally {
          btn.disabled = false;
          btn.textContent = oldTxt;
        }
      });
    });
  }

  if (installedBox) {
    if (installed.length === 0) {
      installedBox.innerHTML = `<div class="p-4 rounded-xl bg-slate-950/70 border border-dashed border-slate-700 text-center text-[11px] text-slate-400">${escapeHtml(
        i18n.t('skillHub.installedEmpty')
      )}</div>`;
    } else {
      installedBox.innerHTML = installed
        .map(sk => {
          const checked = selectedSet.has(sk.id);
          const chars = Number(sk.charCount) || String(sk.content || '').length;
          const microTag = sk.isDistilled
            ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 whitespace-nowrap">${escapeHtml(
                i18n.t('skillHub.distillBadge', { chars })
              )}</span>`
            : `<span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800 whitespace-nowrap">${chars}字</span>`;
          return `
            <div class="p-2.5 rounded-xl bg-slate-950 border ${
              checked ? 'border-fuchsia-500/50' : 'border-slate-800'
            } flex items-start justify-between gap-2.5">
              <label class="flex items-start gap-2 min-w-0 flex-1 cursor-pointer">
                <input type="checkbox" data-hub-select-skill="${escapeHtml(sk.id)}" ${
            checked ? 'checked' : ''
          } class="mt-0.5 accent-fuchsia-500 shrink-0" />
                <div class="min-w-0 flex-1 space-y-0.5">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-semibold text-white">${escapeHtml(sk.name)}</span>
                    ${microTag}
                    <span class="text-[10px] code-font px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800">${escapeHtml(
                      sk.repo
                    )}</span>
                  </div>
                  <p class="text-[11px] text-slate-400 leading-snug break-words">${escapeHtml(sk.description || '')}</p>
                </div>
              </label>
              <button type="button" data-del-skill="${escapeHtml(
                sk.id
              )}" class="px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/50 text-[10px] shrink-0">✕</button>
            </div>
          `;
        })
        .join('');

      installedBox.querySelectorAll<HTMLInputElement>('[data-hub-select-skill]').forEach(chk => {
        chk.addEventListener('change', () => {
          const id = chk.getAttribute('data-hub-select-skill');
          if (!id) return;
          const set = new Set(appState.selectedSkillIds || []);
          if (chk.checked) set.add(id);
          else set.delete(id);
          appState.selectedSkillIds = Array.from(set);
          renderTaskSkillSelector();
          renderSkillHubModal();
        });
      });
      installedBox.querySelectorAll('[data-del-skill]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-del-skill');
          if (!id) return;
          try {
            await stores.skills.remove(id);
            appState.selectedSkillIds = (appState.selectedSkillIds || []).filter(x => x !== id);
            await reloadInstalledSkills();
          } catch (err) {
            showToast(err instanceof Error ? err.message : String(err), 'error');
          }
        });
      });
    }
  }
}

export async function reloadInstalledSkills(): Promise<void> {
  try {
    appState.installedSkills = await stores.skills.getAll();
  } catch {
    appState.installedSkills = [];
  }
  const validIds = new Set(appState.installedSkills.map(s => s.id));
  appState.selectedSkillIds = (appState.selectedSkillIds || []).filter(id => validIds.has(id));
  renderTaskSkillSelector();
  const m = getEl('skillHubModal');
  if (m && !m.classList.contains('hidden')) renderSkillHubModal();
}

export function initSkillHubUI(): void {
  const openHub = (): void => {
    renderSkillHubModal();
    setModalVisible('skillHubModal', true);
  };
  getButtonEl('btnOpenSkillHub')?.addEventListener('click', openHub);
  getButtonEl('btnOpenSkillHubInline')?.addEventListener('click', openHub);
  getButtonEl('btnCloseSkillHub')?.addEventListener('click', () => setModalVisible('skillHubModal', false));

  getButtonEl('btnDownloadCustomSkillRepo')?.addEventListener('click', async e => {
    const input = getInputEl('customSkillRepoInput');
    const raw = (input?.value || '').trim();
    if (!raw) {
      input?.focus();
      return;
    }
    const btn = e.currentTarget as HTMLButtonElement;
    const oldTxt = btn.textContent;
    btn.disabled = true;
    btn.textContent = i18n.t('skillHub.downloading');
    try {
      const items = await stores.skills.downloadFromGitHubRepo(raw);
      if (input) input.value = '';
      await reloadInstalledSkills();
      showToast(i18n.t('skillHub.downloadedToast', { repo: raw, count: items.length }), 'success');
    } catch (err) {
      showToast(
        i18n.t('skillHub.downloadFailed', { repo: raw, msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    } finally {
      btn.disabled = false;
      btn.textContent = oldTxt;
    }
  });

  getInputEl('skillLocalFileInput')?.addEventListener('change', async e => {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files || []);
    const imported: SkillEntry[] = [];
    try {
      for (const f of files) {
        if (f.name.toLowerCase().endsWith('.zip')) {
          try {
            const entries = await readZipTextEntries(f);
            for (const entry of entries) {
              if (!/\.(?:md|txt)$/i.test(entry.path)) continue;
              imported.push(
                SkillHubStore.parseSkillMarkdown(
                  entry.content,
                  entry.path.split('/').pop() || 'Skill',
                  'local-zip',
                  entry.path
                )
              );
            }
          } catch (zipErr) {
            showToast(zipErr instanceof Error ? zipErr.message : String(zipErr), 'error');
          }
        } else {
          const text = await f.text();
          imported.push(
            SkillHubStore.parseSkillMarkdown(text, f.name.replace(/\.(?:md|txt)$/i, ''), 'local', f.name)
          );
        }
      }
      if (imported.length > 0) {
        await stores.skills.saveMany(imported);
        await reloadInstalledSkills();
        showToast(i18n.t('skillHub.localImportedToast', { count: imported.length }), 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      input.value = '';
    }
  });

  getButtonEl('btnClearAllSkills')?.addEventListener('click', async () => {
    try {
      await stores.skills.clearAll();
      appState.selectedSkillIds = [];
      await reloadInstalledSkills();
      showToast(i18n.t('skillHub.clearedToast'), 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  });

  getButtonEl('btnDistillSelectedApi')?.addEventListener('click', async e => {
    const picked = getSelectedSkillsList();
    if (picked.length === 0) {
      showToast(i18n.t('skillHub.distillNeedSelect'), 'warning');
      return;
    }
    if (!appState.isSimulation && !validateLiveApiReadiness()) return;
    const btn = e.currentTarget as HTMLButtonElement;
    const oldTxt = btn.textContent;
    btn.disabled = true;
    btn.textContent = i18n.t('skillHub.distillRunning');
    try {
      const cards = await stores.skills.distillWithBuiltInApi({
        skills: picked,
        relayEngine: appState.relayEngine as unknown as RelayExecutorLike,
        isSimulation: appState.isSimulation,
        lang: i18n.getLang()
      });
      await reloadInstalledSkills();
      for (const c of cards) {
        if (!appState.selectedSkillIds.includes(c.id)) appState.selectedSkillIds.push(c.id);
      }
      renderTaskSkillSelector();
      renderSkillHubModal();
      showToast(i18n.t('skillHub.distillSuccessToast', { count: cards.length }), 'success');
    } catch (err) {
      showToast(
        i18n.t('skillHub.distillFailedToast', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    } finally {
      btn.disabled = false;
      btn.textContent = oldTxt;
    }
  });

  getButtonEl('btnCopyDistillPkg')?.addEventListener('click', () => {
    const picked = getSelectedSkillsList();
    if (picked.length === 0) {
      showToast(i18n.t('skillHub.distillNeedSelect'), 'warning');
      return;
    }
    const pkg = SkillHubStore.buildDistillHandoffPackage(picked, i18n.getLang());
    copyTextSafe(pkg);
    const det = getDetailsEl('skillDistillManualDetails');
    if (det) det.open = true;
    showToast(i18n.t('skillHub.distillCopiedToast', { count: picked.length }), 'success');
  });

  getButtonEl('btnParseDistillResult')?.addEventListener('click', async () => {
    const ta = getTextareaEl('skillDistillPasteInput');
    const raw = (ta?.value || '').trim();
    if (!raw) {
      showToast(i18n.t('extBrain.errEmpty'), 'warning');
      ta?.focus();
      return;
    }
    try {
      const cards = SkillHubStore.parseDistilledCardsResponse(raw, getSelectedSkillsList());
      await stores.skills.saveMany(cards);
      if (ta) ta.value = '';
      await reloadInstalledSkills();
      for (const c of cards) {
        if (!appState.selectedSkillIds.includes(c.id)) appState.selectedSkillIds.push(c.id);
      }
      renderTaskSkillSelector();
      renderSkillHubModal();
      showToast(i18n.t('skillHub.distillSuccessToast', { count: cards.length }), 'success');
    } catch (err) {
      showToast(
        i18n.t('skillHub.distillFailedToast', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    }
  });

  void reloadInstalledSkills();
}

/* ----------------------------------------------------------------------------
 * 3. 预制积木与权威成熟包白名单中心交互控制器
 * ---------------------------------------------------------------------------- */

export function getSelectedBricksList(): BrickEntry[] {
  const selectedSet = new Set(appState.selectedBrickIds || []);
  return (appState.installedBricks || []).filter(b => b && selectedSet.has(b.id));
}

export function getSelectedPackagesList(): ApprovedPackageEntry[] {
  const selectedSet = new Set(appState.selectedPackageIds || []);
  return (appState.approvedPackages || []).filter(p => p && selectedSet.has(p.id));
}

export function renderTaskBrickSelector(): void {
  const container = getEl('taskBrickOptionsContainer');
  const badge = getEl('taskActiveBricksBadge');
  const headerBadge = getEl('headerBrickCountBadge');
  const enabled = getInputEl('chkEnableModularAssembly')?.checked !== false;
  const bricks = appState.installedBricks || [];
  const pkgs = appState.approvedPackages || [];
  const selectedBricks = new Set(appState.selectedBrickIds || []);
  const selectedPkgs = new Set(appState.selectedPackageIds || []);

  if (headerBadge) headerBadge.textContent = String(bricks.length + pkgs.length);
  if (badge) {
    badge.textContent = enabled
      ? i18n.t('brickHub.activeBadge', { bricks: selectedBricks.size, pkgs: selectedPkgs.size })
      : i18n.t('brickHub.disabledBadge');
  }
  if (!container) return;

  container.classList.toggle('opacity-50', !enabled);
  if (bricks.length === 0) {
    container.innerHTML = `<span class="text-[10px] text-slate-400">${escapeHtml(
      i18n.t('brickHub.taskEmptyHint')
    )}</span>`;
    return;
  }

  const overflowCount = Math.max(0, bricks.length - 12);
  const moreBtnHtml =
    overflowCount > 0
      ? `<button type="button" data-open-brick-hub-more="1" class="px-2 py-1 rounded-lg text-[11px] transition border bg-slate-900/90 text-teal-300 hover:text-teal-200 border-teal-500/40 font-semibold">+${overflowCount}</button>`
      : '';

  container.innerHTML =
    bricks
      .slice(0, 12)
      .map(b => {
        const active = selectedBricks.has(b.id);
        return `
        <button
          type="button"
          data-toggle-task-brick="${escapeHtml(b.id)}"
          title="${escapeHtml(b.description || b.name)}"
          class="px-2 py-1 rounded-lg text-[11px] transition border inline-flex items-center gap-1 max-w-full text-left ${
            active
              ? 'bg-teal-500/25 text-teal-100 border-teal-400/60 font-semibold'
              : 'bg-slate-900 text-slate-300 hover:text-white border-slate-700'
          }"
        >
          <span>${active ? '✓' : '+'}</span>
          <span class="truncate max-w-[150px]">${escapeHtml(b.name)}</span>
        </button>
      `;
      })
      .join('') + moreBtnHtml;

  container.querySelectorAll('[data-toggle-task-brick]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-toggle-task-brick');
      if (!id) return;
      const set = new Set(appState.selectedBrickIds || []);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      appState.selectedBrickIds = Array.from(set);
      appState.config.selectedBrickIds = [...appState.selectedBrickIds];
      saveConfigToStorage();
      renderTaskBrickSelector();
    });
  });

  container.querySelector('[data-open-brick-hub-more]')?.addEventListener('click', () => {
    switchBrickHubTab('bricks');
    renderBrickHubModal();
    setModalVisible('brickHubModal', true);
  });
}

let currentBrickHubTab: 'bricks' | 'packages' | 'import' = 'bricks';
let lastBrickQuarantineState: { payload: BrickImportInput; report: BrickQuarantineReport } | null = null;

export function switchBrickHubTab(tabName: string | null): void {
  currentBrickHubTab = tabName === 'packages' || tabName === 'import' ? tabName : 'bricks';
  document.querySelectorAll('.brick-hub-tab').forEach(btn => {
    const active = btn.getAttribute('data-brick-tab') === currentBrickHubTab;
    btn.className = active
      ? 'brick-hub-tab px-3 py-1.5 rounded-lg font-semibold bg-teal-500/20 text-teal-200 border border-teal-500/45 whitespace-nowrap shrink-0'
      : 'brick-hub-tab px-3 py-1.5 rounded-lg font-medium bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800 whitespace-nowrap shrink-0';
  });
  getEl('brickTabPanelBricks')?.classList.toggle('hidden', currentBrickHubTab !== 'bricks');
  getEl('brickTabPanelPackages')?.classList.toggle('hidden', currentBrickHubTab !== 'packages');
  getEl('brickTabPanelImport')?.classList.toggle('hidden', currentBrickHubTab !== 'import');
}

export function renderQuarantineReportBox(report: BrickQuarantineReport | null): void {
  const box = getEl('brickQuarantineReportBox');
  const saveBtn = getButtonEl('btnSaveQuarantinedBrick');
  if (!box) return;
  if (!report) {
    box.classList.add('hidden');
    box.innerHTML = '';
    if (saveBtn) saveBtn.disabled = true;
    return;
  }

  const isBlocked = report.riskLevel === 'blocked';
  const isWarn = report.riskLevel === 'warn';
  box.classList.remove('hidden');
  box.className = isBlocked
    ? 'p-3 rounded-xl border border-rose-500/60 bg-rose-950/35 space-y-2.5'
    : isWarn
    ? 'p-3 rounded-xl border border-amber-500/50 bg-amber-950/30 space-y-2.5'
    : 'p-3 rounded-xl border border-emerald-500/50 bg-emerald-950/25 space-y-2.5';

  if (saveBtn) saveBtn.disabled = isBlocked;

  const titleText = isBlocked
    ? i18n.t('brickHub.quarantineTitleBlocked', { score: report.score })
    : isWarn
    ? i18n.t('brickHub.quarantineTitleWarn', { count: (report.warnings || []).length, score: report.score })
    : i18n.t('brickHub.quarantineTitleSafe', { score: report.score });

  const gateLabelMap: Record<string, string> = {
    meta_license: i18n.t('brickHub.gateMeta'),
    malware_scan: i18n.t('brickHub.gateMalware'),
    coupling_complexity: i18n.t('brickHub.gateCoupling'),
    sandbox_exec: i18n.t('brickHub.gateSandbox')
  };

  const checksHtml = (report.checks || [])
    .map(chk => {
      const stClass =
        chk.status === 'blocked'
          ? 'text-rose-300 bg-rose-950/60 border-rose-500/45'
          : chk.status === 'warn'
          ? 'text-amber-200 bg-amber-950/40 border-amber-500/40'
          : 'text-emerald-200 bg-emerald-950/35 border-emerald-500/35';
      const icon = chk.status === 'blocked' ? '🚫' : chk.status === 'warn' ? '⚠️' : '✅';
      return `
        <div class="p-2 rounded-lg border ${stClass} space-y-0.5 text-[11px]">
          <div class="font-semibold">${icon} ${escapeHtml(gateLabelMap[chk.gate] || chk.gate)}</div>
          <div class="text-[10px] opacity-90 break-words leading-snug">${escapeHtml(chk.detail || '')}</div>
        </div>
      `;
    })
    .join('');

  box.innerHTML = `
    <div class="font-bold text-xs ${
      isBlocked ? 'text-rose-200' : isWarn ? 'text-amber-200' : 'text-emerald-200'
    }">${escapeHtml(titleText)}</div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${checksHtml}</div>
  `;
}

export function renderBrickHubModal(): void {
  const missingBanner = getEl('brickCatalogMissingBanner');
  if (missingBanner) {
    missingBanner.classList.toggle('hidden', stores.bricks.isCatalogLoaded());
  }

  const bricks = appState.installedBricks || [];
  const pkgs = appState.approvedPackages || [];
  const selectedBricks = new Set(appState.selectedBrickIds || []);
  const selectedPkgs = new Set(appState.selectedPackageIds || []);

  const summaryEl = getEl('brickListSummaryText');
  if (summaryEl) {
    summaryEl.textContent = i18n.t('brickHub.bricksSummary', { total: bricks.length, selected: selectedBricks.size });
  }

  const bricksBox = getEl('brickCardsContainer');
  if (bricksBox) {
    if (bricks.length === 0) {
      bricksBox.innerHTML = `<div class="sm:col-span-2 p-6 rounded-xl bg-slate-950/70 border border-dashed border-slate-700 text-center text-[11px] text-slate-400">${escapeHtml(
        i18n.t('brickHub.bricksEmpty')
      )}</div>`;
    } else {
      bricksBox.innerHTML = bricks
        .map(b => {
          const checked = selectedBricks.has(b.id);
          const chars = String(b.code || '').length;
          const risk = String(b.quarantineReport?.riskLevel || 'safe');
          const riskBadge =
            risk === 'blocked'
              ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 border border-rose-500/40">${escapeHtml(
                  i18n.t('brickHub.badgeBlocked')
                )}</span>`
              : risk === 'warn'
              ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/40">${escapeHtml(
                  i18n.t('brickHub.badgeWarn')
                )}</span>`
              : `<span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/40">${escapeHtml(
                  i18n.t('brickHub.badgeSafe')
                )}</span>`;
          const keys = (b.configSchema || []).map(c => c.key).join(', ');
          return `
            <div class="p-3 rounded-xl bg-slate-950/90 border ${
              checked ? 'border-teal-400/60' : 'border-slate-800'
            } space-y-2 flex flex-col justify-between">
              <div class="space-y-1.5">
                <div class="flex items-start justify-between gap-2">
                  <label class="flex items-start gap-2 cursor-pointer min-w-0 flex-1">
                    <input type="checkbox" data-hub-select-brick="${escapeHtml(b.id)}" ${
            checked ? 'checked' : ''
          } class="mt-0.5 accent-teal-500 shrink-0" />
                    <span class="font-semibold text-white leading-snug break-words">${escapeHtml(b.name)}</span>
                  </label>
                  ${
                    !b.builtin
                      ? `<button type="button" data-del-brick="${escapeHtml(
                          b.id
                        )}" class="px-1.5 py-0.5 rounded bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/50 text-[10px] shrink-0">✕</button>`
                      : ''
                  }
                </div>
                <div class="flex flex-wrap items-center gap-1 text-[10px]">
                  <span class="px-1.5 py-0.5 rounded bg-slate-900 text-teal-300 border border-teal-500/30">${escapeHtml(
                    b.category || 'Core'
                  )}</span>
                  <span class="px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-800">${escapeHtml(
                    b.license || 'MIT'
                  )}</span>
                  <span class="px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800">${chars} ch</span>
                  ${riskBadge}
                  <span class="px-1.5 py-0.5 rounded bg-slate-900 text-indigo-300 border border-slate-800">${escapeHtml(
                    b.builtin ? i18n.t('brickHub.badgeBuiltin') : i18n.t('brickHub.badgeCustom')
                  )}</span>
                </div>
                <div class="text-[10px] code-font text-indigo-300 break-all">📄 ${escapeHtml(
                  b.defaultPath || 'modules/brick.js'
                )}</div>
                ${
                  keys
                    ? `<div class="text-[10px] text-amber-200/90 break-words"><span class="text-slate-400">${escapeHtml(
                        i18n.t('brickHub.configKeysLabel')
                      )}</span><code class="code-font">${escapeHtml(keys)}</code></div>`
                    : ''
                }
                <p class="text-[11px] text-slate-400 leading-snug break-words">${escapeHtml(b.description || '')}</p>
              </div>
              <details class="pt-1 border-t border-slate-800/80 text-[10px]">
                <summary class="cursor-pointer select-none text-teal-300 hover:text-teal-200">${escapeHtml(
                  i18n.t('brickHub.viewSource')
                )}</summary>
                <pre class="mt-1.5 p-2 rounded-lg bg-slate-900 border border-slate-800 code-font text-[10px] text-slate-200 whitespace-pre-wrap break-words max-h-40 overflow-auto">${escapeHtml(
                  String(b.code || '').slice(0, 2600)
                )}</pre>
              </details>
            </div>
          `;
        })
        .join('');

      bricksBox.querySelectorAll<HTMLInputElement>('[data-hub-select-brick]').forEach(chk => {
        chk.addEventListener('change', () => {
          const id = chk.getAttribute('data-hub-select-brick');
          if (!id) return;
          const set = new Set(appState.selectedBrickIds || []);
          if (chk.checked) set.add(id);
          else set.delete(id);
          appState.selectedBrickIds = Array.from(set);
          appState.config.selectedBrickIds = [...appState.selectedBrickIds];
          saveConfigToStorage();
          renderTaskBrickSelector();
          renderBrickHubModal();
        });
      });

      bricksBox.querySelectorAll('[data-del-brick]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-del-brick');
          if (!id) return;
          await stores.bricks.removeBrick(id);
          appState.selectedBrickIds = (appState.selectedBrickIds || []).filter(x => x !== id);
          appState.config.selectedBrickIds = [...appState.selectedBrickIds];
          saveConfigToStorage();
          await reloadBrickRegistry();
          showToast(i18n.t('brickHub.removedBrickToast'), 'info');
        });
      });
    }
  }

  const pkgsBox = getEl('approvedPackagesContainer');
  if (pkgsBox) {
    if (pkgs.length === 0) {
      pkgsBox.innerHTML = `<div class="p-6 rounded-xl bg-slate-950/70 border border-dashed border-slate-700 text-center text-[11px] text-slate-400">${escapeHtml(
        i18n.t('brickHub.packagesEmpty')
      )}</div>`;
    } else {
      const grouped = new Map<string, ApprovedPackageEntry[]>();
      for (const p of pkgs) {
        const cat = String(p.category || 'General');
        const bucket = grouped.get(cat) || [];
        bucket.push(p);
        grouped.set(cat, bucket);
      }
      pkgsBox.innerHTML = Array.from(grouped.entries())
        .map(([cat, list]) => {
          const cards = list
            .map(p => {
              const checked = selectedPkgs.has(p.id);
              return `
                <div class="p-2.5 rounded-xl bg-slate-950 border ${
                  checked ? 'border-teal-400/55' : 'border-slate-800'
                } flex items-start justify-between gap-2">
                  <label class="flex items-start gap-2 cursor-pointer min-w-0 flex-1">
                    <input type="checkbox" data-hub-select-pkg="${escapeHtml(p.id)}" ${
                checked ? 'checked' : ''
              } class="mt-0.5 accent-teal-500 shrink-0" />
                    <div class="min-w-0 flex-1 space-y-0.5">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="font-semibold text-white">${escapeHtml(p.name)}</span>
                        <span class="text-[10px] code-font px-1.5 py-0.5 rounded bg-slate-900 text-amber-300 border border-slate-800">v${escapeHtml(
                          p.version
                        )}</span>
                        <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800">${escapeHtml(
                          p.license || 'MIT'
                        )}</span>
                      </div>
                      <p class="text-[11px] text-slate-400 leading-snug break-words">${escapeHtml(p.summary || '')}</p>
                      ${
                        p.cdnUrl
                          ? `<div class="text-[10px] code-font text-emerald-300/85 break-all">${escapeHtml(
                              p.cdnUrl
                            )}</div>`
                          : ''
                      }
                    </div>
                  </label>
                  ${
                    !p.builtin
                      ? `<button type="button" data-del-pkg="${escapeHtml(
                          p.id
                        )}" class="px-1.5 py-0.5 rounded bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/50 text-[10px] shrink-0">✕</button>`
                      : ''
                  }
                </div>
              `;
            })
            .join('');
          return `
            <div class="space-y-1.5">
              <div class="text-[11px] font-bold text-teal-200">${escapeHtml(cat)} (${list.length})</div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${cards}</div>
            </div>
          `;
        })
        .join('');

      pkgsBox.querySelectorAll<HTMLInputElement>('[data-hub-select-pkg]').forEach(chk => {
        chk.addEventListener('change', () => {
          const id = chk.getAttribute('data-hub-select-pkg');
          if (!id) return;
          const set = new Set(appState.selectedPackageIds || []);
          if (chk.checked) set.add(id);
          else set.delete(id);
          appState.selectedPackageIds = Array.from(set);
          appState.config.selectedPackageIds = [...appState.selectedPackageIds];
          saveConfigToStorage();
          renderTaskBrickSelector();
          renderBrickHubModal();
        });
      });

      pkgsBox.querySelectorAll('[data-del-pkg]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-del-pkg');
          if (!id) return;
          stores.bricks.removeCustomPackage(id);
          appState.selectedPackageIds = (appState.selectedPackageIds || []).filter(x => x !== id);
          appState.config.selectedPackageIds = [...appState.selectedPackageIds];
          saveConfigToStorage();
          await reloadBrickRegistry();
        });
      });
    }
  }
}

export async function reloadBrickRegistry(): Promise<void> {
  try {
    appState.installedBricks = await stores.bricks.getAllBricks();
  } catch {
    appState.installedBricks = [];
  }
  try {
    appState.approvedPackages = stores.bricks.getAllPackages();
  } catch {
    appState.approvedPackages = [];
  }

  const validBrickIds = new Set(appState.installedBricks.map(b => b.id));
  const validPkgIds = new Set(appState.approvedPackages.map(p => p.id));

  if (appState.config.selectedBrickIds === null || appState.config.selectedBrickIds === undefined) {
    appState.selectedBrickIds = appState.installedBricks.map(b => b.id);
    appState.config.selectedBrickIds = [...appState.selectedBrickIds];
  } else {
    appState.selectedBrickIds = (Array.isArray(appState.selectedBrickIds) ? appState.selectedBrickIds : []).filter(id =>
      validBrickIds.has(id)
    );
    appState.config.selectedBrickIds = [...appState.selectedBrickIds];
  }
  if (appState.config.selectedPackageIds === null || appState.config.selectedPackageIds === undefined) {
    appState.selectedPackageIds = appState.approvedPackages.map(p => p.id);
    appState.config.selectedPackageIds = [...appState.selectedPackageIds];
  } else {
    appState.selectedPackageIds = (
      Array.isArray(appState.selectedPackageIds) ? appState.selectedPackageIds : []
    ).filter(id => validPkgIds.has(id));
    appState.config.selectedPackageIds = [...appState.selectedPackageIds];
  }

  renderTaskBrickSelector();
  const m = getEl('brickHubModal');
  if (m && !m.classList.contains('hidden')) renderBrickHubModal();
}

export function initBrickHubUI(): void {
  const openHub = (): void => {
    switchBrickHubTab(currentBrickHubTab);
    renderBrickHubModal();
    setModalVisible('brickHubModal', true);
  };
  getButtonEl('btnOpenBrickHub')?.addEventListener('click', openHub);
  getButtonEl('btnOpenBrickHubInline')?.addEventListener('click', openHub);
  getButtonEl('btnCloseBrickHub')?.addEventListener('click', () => setModalVisible('brickHubModal', false));

  document.querySelectorAll('.brick-hub-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      switchBrickHubTab(btn.getAttribute('data-brick-tab'));
      renderBrickHubModal();
    });
  });

  getButtonEl('btnSelectAllBricks')?.addEventListener('click', () => {
    appState.selectedBrickIds = (appState.installedBricks || []).map(b => b.id);
    appState.config.selectedBrickIds = [...appState.selectedBrickIds];
    saveConfigToStorage();
    renderTaskBrickSelector();
    renderBrickHubModal();
  });

  getButtonEl('btnClearSelectedBricks')?.addEventListener('click', () => {
    appState.selectedBrickIds = [];
    appState.config.selectedBrickIds = [];
    saveConfigToStorage();
    renderTaskBrickSelector();
    renderBrickHubModal();
  });

  getButtonEl('btnAddCustomPackage')?.addEventListener('click', async () => {
    const name = (getInputEl('newPkgName')?.value || '').trim();
    if (!name) {
      showToast(i18n.t('brickHub.pkgNeedName'), 'warning');
      return;
    }
    const cdnUrl = (getInputEl('newPkgCdnUrl')?.value || '').trim();
    if (cdnUrl && !/^https?:\/\//i.test(cdnUrl)) {
      showToast(i18n.t('brickHub.invalidCdnUrlToast'), 'warning');
      getInputEl('newPkgCdnUrl')?.focus();
      return;
    }
    try {
      const saved = stores.bricks.saveCustomPackage({
        name,
        version: (getInputEl('newPkgVersion')?.value || 'latest').trim(),
        category: (getInputEl('newPkgCategory')?.value || 'Custom').trim(),
        cdnUrl,
        globalOrImport: (getInputEl('newPkgImport')?.value || '').trim(),
        summary: (getInputEl('newPkgSummary')?.value || '').trim()
      });
      ['newPkgName', 'newPkgVersion', 'newPkgCategory', 'newPkgCdnUrl', 'newPkgImport', 'newPkgSummary'].forEach(id => {
        const el = getInputEl(id);
        if (el) el.value = '';
      });
      if (!appState.selectedPackageIds.includes(saved.id)) {
        appState.selectedPackageIds.push(saved.id);
        appState.config.selectedPackageIds = [...appState.selectedPackageIds];
        saveConfigToStorage();
      }
      await reloadBrickRegistry();
      showToast(i18n.t('brickHub.pkgAddedToast', { name: saved.name }), 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  });

  getInputEl('brickLocalFileInput')?.addEventListener('change', async e => {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    if (!f) return;
    try {
      const code = await f.text();
      const codeEl = getTextareaEl('importBrickCodeInput');
      const nameEl = getInputEl('importBrickName');
      const pathEl = getInputEl('importBrickPath');
      if (codeEl) codeEl.value = code;
      if (nameEl && !nameEl.value.trim()) {
        nameEl.value = f.name.replace(/\.[^.]+$/, '');
      }
      if (pathEl && !pathEl.value.trim()) {
        pathEl.value = `modules/${f.name}`;
      }
      lastBrickQuarantineState = null;
      renderQuarantineReportBox(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      input.value = '';
    }
  });

  const invalidateBrickQuarantine = (): void => {
    if (!lastBrickQuarantineState) return;
    lastBrickQuarantineState = null;
    renderQuarantineReportBox(null);
  };
  ['importBrickCodeInput', 'importBrickName', 'importBrickPath', 'importBrickLicense'].forEach(id => {
    getEl(id)?.addEventListener('input', invalidateBrickQuarantine);
  });
  getInputEl('chkImportBrickAllowNet')?.addEventListener('change', invalidateBrickQuarantine);

  getButtonEl('btnRunBrickQuarantine')?.addEventListener('click', async e => {
    const code = getTextareaEl('importBrickCodeInput')?.value || '';
    if (!code.trim()) {
      showToast(i18n.t('brickHub.needCodeToast'), 'warning');
      return;
    }
    const btn = e.currentTarget as HTMLButtonElement;
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const payload: BrickImportInput = {
        name: (getInputEl('importBrickName')?.value || '').trim(),
        filePath: (getInputEl('importBrickPath')?.value || 'modules/customBrick.js').trim(),
        license: (getInputEl('importBrickLicense')?.value || 'MIT').trim(),
        allowNetwork: Boolean(getInputEl('chkImportBrickAllowNet')?.checked),
        code
      };
      const report = await BrickQuarantineGate.inspectBrick(payload, {
        sandboxSelfCheck: (fp, src) => DecoherenceVerifier.sandboxSelfCheck(fp, src),
        runInWorkerSandbox: (fp, src, ms) => DecoherenceVerifier.runInWorkerSandbox(fp, src, ms)
      });
      lastBrickQuarantineState = { payload, report };
      renderQuarantineReportBox(report);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      btn.disabled = false;
    }
  });

  getButtonEl('btnSaveQuarantinedBrick')?.addEventListener('click', async e => {
    if (!lastBrickQuarantineState || lastBrickQuarantineState.report?.riskLevel === 'blocked') return;
    const btn = e.currentTarget as HTMLButtonElement;
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const res = await stores.bricks.importAndQuarantineBrick(lastBrickQuarantineState.payload);
      if (!res.accepted) {
        renderQuarantineReportBox(res.quarantineReport);
        return;
      }
      if (res.brick?.id && !appState.selectedBrickIds.includes(res.brick.id)) {
        appState.selectedBrickIds.push(res.brick.id);
        appState.config.selectedBrickIds = [...appState.selectedBrickIds];
        saveConfigToStorage();
      }
      const codeEl = getTextareaEl('importBrickCodeInput');
      const nameEl = getInputEl('importBrickName');
      const pathEl = getInputEl('importBrickPath');
      if (codeEl) codeEl.value = '';
      if (nameEl) nameEl.value = '';
      if (pathEl) pathEl.value = '';
      lastBrickQuarantineState = null;
      renderQuarantineReportBox(null);
      await reloadBrickRegistry();
      switchBrickHubTab('bricks');
      renderBrickHubModal();
      showToast(i18n.t('brickHub.savedBrickToast', { name: res.brick?.name || '' }), 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      btn.disabled = !lastBrickQuarantineState || lastBrickQuarantineState.report?.riskLevel === 'blocked';
    }
  });

  getButtonEl('btnFetchGithubBrick')?.addEventListener('click', async e => {
    const urlInput = getInputEl('brickGithubUrlInput');
    const url = (urlInput?.value || '').trim();
    if (!url) {
      urlInput?.focus();
      return;
    }
    const btn = e.currentTarget as HTMLButtonElement;
    const oldTxt = btn.textContent;
    btn.disabled = true;
    btn.textContent = i18n.t('brickHub.fetchingGh');
    try {
      const customName = (getInputEl('importBrickName')?.value || '').trim();
      const customPath = (getInputEl('importBrickPath')?.value || '').trim();
      const res = await stores.bricks.fetchGitHubFileAsBrick(url, {
        ...(customName ? { name: customName } : {}),
        ...(customPath ? { filePath: customPath } : {}),
        allowNetwork: Boolean(getInputEl('chkImportBrickAllowNet')?.checked),
        license: (getInputEl('importBrickLicense')?.value || 'MIT').trim()
      });
      renderQuarantineReportBox(res.quarantineReport);
      lastBrickQuarantineState = null;
      const saveBtn = getButtonEl('btnSaveQuarantinedBrick');
      if (saveBtn) saveBtn.disabled = true;
      if (res.accepted && res.brick) {
        if (!appState.selectedBrickIds.includes(res.brick.id)) {
          appState.selectedBrickIds.push(res.brick.id);
          appState.config.selectedBrickIds = [...appState.selectedBrickIds];
          saveConfigToStorage();
        }
        if (urlInput) urlInput.value = '';
        await reloadBrickRegistry();
        showToast(i18n.t('brickHub.savedBrickToast', { name: res.brick.name }), 'success');
      }
    } catch (err) {
      showToast(
        i18n.t('brickHub.ghFetchFailed', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    } finally {
      btn.disabled = false;
      btn.textContent = oldTxt;
    }
  });

  void reloadBrickRegistry();
}

/* ----------------------------------------------------------------------------
 * 4. MCP 服务器与插件中心交互控制器
 * ---------------------------------------------------------------------------- */

export function getActiveMcpServersList(): McpServerConfig[] {
  return (appState.mcpServers || []).filter(s => s && s.enabled !== false);
}

export function renderTaskMcpStatus(): void {
  const badge = getEl('taskActiveMcpBadge');
  const headerBadge = getEl('headerMcpCountBadge');
  const enabled = Boolean(getInputEl('chkEnableMcpTools')?.checked);
  const servers = appState.mcpServers || [];
  const activeServers = servers.filter(s => s && s.enabled !== false);
  const connectedCount = activeServers.filter(s => s.status === 'connected').length;
  const enabledToolsCount = activeServers.reduce((acc, s) => {
    const disabledSet = new Set(s.disabledTools || []);
    return acc + (s.tools || []).filter(t => t && t.name && !disabledSet.has(t.name)).length;
  }, 0);

  if (headerBadge) headerBadge.textContent = String(connectedCount || activeServers.length);
  if (badge) {
    badge.textContent = enabled
      ? i18n.t('mcpHub.badgeOn', { servers: activeServers.length, tools: enabledToolsCount })
      : i18n.t('mcpHub.badgeOff', { servers: servers.length });
  }
}

export function resetMcpServerForm(): void {
  const setVal = (id: string, val: string): void => {
    const el = getInputEl(id) || getSelectEl(id);
    if (el) el.value = val;
  };
  setVal('mcpEditServerId', '');
  setVal('mcpEditPresetId', '');
  setVal('mcpEditBridgeCmd', '');
  setVal('mcpFormName', '');
  setVal('mcpFormTransport', 'streamable_http');
  setVal('mcpFormMaxChars', '4000');
  setVal('mcpFormEndpoint', '');
  setVal('mcpFormHeaders', '');
}

export function renderMcpHubModal(): void {
  const marketBox = getEl('mcpPresetMarketContainer');
  const listBox = getEl('mcpServersListContainer');
  const listTitle = getEl('mcpServersListTitle');
  const presets = stores.mcp.getPresetPlugins();
  const servers = appState.mcpServers || [];

  if (listTitle) {
    listTitle.textContent = i18n.t('mcpHub.listTitle', { count: servers.length });
  }

  if (marketBox) {
    if (presets.length === 0) {
      marketBox.innerHTML = `<div class="sm:col-span-2 p-4 rounded-xl bg-slate-950/70 border border-dashed border-slate-700 text-center text-[11px] text-slate-400">${escapeHtml(
        i18n.t('mcpHub.marketEmpty')
      )}</div>`;
    } else {
      const isEn = i18n.isEnglish();
      marketBox.innerHTML = presets
        .map(p => {
          const pName = String(isEn ? p.nameEn || p.name || '' : p.name || '');
          const pDesc = String(
            isEn ? p.descEn || p.desc || p.description || '' : p.desc || p.description || p.valueNote || ''
          );
          const pBenefit = String(isEn ? p.benefitEn || p.benefit || '' : p.benefit || '');
          const presetId = String(p.presetId || '');
          const bridgeCmd = String(p.bridgeCmd || '');
          return `
          <div class="p-3 rounded-xl bg-slate-950/90 border border-slate-800 hover:border-cyan-500/40 transition flex flex-col justify-between gap-2">
            <div class="space-y-1">
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold text-white leading-snug">${escapeHtml(pName)}</span>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-cyan-300 border border-cyan-500/30 whitespace-nowrap shrink-0">${escapeHtml(
                  p.category || 'MCP'
                )}</span>
              </div>
              ${pDesc ? `<p class="text-[11px] text-slate-300 leading-relaxed break-words">${escapeHtml(pDesc)}</p>` : ''}
              ${
                pBenefit
                  ? `<p class="text-[10px] text-emerald-300/90 leading-snug break-words">✨ ${escapeHtml(pBenefit)}</p>`
                  : ''
              }
            </div>
            <div class="flex flex-wrap items-center justify-end gap-1.5 pt-1">
              ${
                bridgeCmd
                  ? `<button type="button" data-copy-mcp-bridge="${escapeHtml(
                      presetId
                    )}" class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-200 border border-slate-700 text-[10px] transition">${escapeHtml(
                      i18n.t('mcpHub.btnCopyBridge')
                    )}</button>`
                  : ''
              }
              <button type="button" data-fill-mcp-preset="${escapeHtml(
                presetId
              )}" class="px-2.5 py-1 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-100 border border-cyan-500/45 text-[11px] font-semibold transition">${escapeHtml(
            i18n.t('mcpHub.btnPickPreset')
          )}</button>
            </div>
          </div>
        `;
        })
        .join('');

      marketBox.querySelectorAll('[data-copy-mcp-bridge]').forEach(btn => {
        btn.addEventListener('click', () => {
          const pid = btn.getAttribute('data-copy-mcp-bridge');
          const preset = presets.find(x => String(x.presetId || '') === pid);
          if (preset?.bridgeCmd) {
            copyTextSafe(String(preset.bridgeCmd));
            showToast(i18n.t('mcpHub.copiedBridgeToast'), 'success');
          }
        });
      });

      marketBox.querySelectorAll('[data-fill-mcp-preset]').forEach(btn => {
        btn.addEventListener('click', () => {
          const pid = btn.getAttribute('data-fill-mcp-preset');
          const preset = presets.find(x => String(x.presetId || '') === pid);
          if (!preset) return;
          const filledName = String(i18n.isEnglish() ? preset.nameEn || preset.name || '' : preset.name || '');
          const setVal = (id: string, val: string): void => {
            const el = getInputEl(id) || getSelectEl(id);
            if (el) el.value = val;
          };
          setVal('mcpEditServerId', '');
          setVal('mcpEditPresetId', String(preset.presetId || ''));
          setVal('mcpEditBridgeCmd', String(preset.bridgeCmd || ''));
          setVal('mcpFormName', filledName);
          setVal('mcpFormTransport', preset.transport === 'sse' ? 'sse' : 'streamable_http');
          setVal('mcpFormEndpoint', String(preset.defaultEndpoint || ''));
          setVal('mcpFormMaxChars', String(preset.maxResultChars || 4000));
          getInputEl('mcpFormEndpoint')?.focus();
          showToast(i18n.t('mcpHub.presetFilledToast', { name: filledName }), 'info');
        });
      });
    }
  }

  if (listBox) {
    if (servers.length === 0) {
      listBox.innerHTML = `<div class="p-4 rounded-xl bg-slate-950/70 border border-dashed border-slate-700 text-center text-[11px] text-slate-400">${escapeHtml(
        i18n.t('mcpHub.listEmpty')
      )}</div>`;
    } else {
      listBox.innerHTML = servers
        .map(srv => {
          const tools = Array.isArray(srv.tools) ? srv.tools : [];
          const disabledSet = new Set(srv.disabledTools || []);
          const statusBadge =
            srv.status === 'connected'
              ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 whitespace-nowrap">${escapeHtml(
                  i18n.t('mcpHub.statusConnected', { count: tools.length })
                )}</span>`
              : srv.status === 'error'
              ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 border border-rose-500/40 whitespace-nowrap">${escapeHtml(
                  i18n.t('mcpHub.statusError')
                )}</span>`
              : `<span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 whitespace-nowrap">${escapeHtml(
                  i18n.t('mcpHub.statusIdle')
                )}</span>`;

          const toolsChipsHtml =
            tools.length > 0
              ? `<div class="pt-2 border-t border-slate-800/80 space-y-1.5">
                  <div class="text-[10px] text-slate-400">${escapeHtml(i18n.t('mcpHub.toolsWhitelistHint'))}</div>
                  <div class="flex flex-wrap gap-1.5">
                    ${tools
                      .map(t => {
                        const on = !disabledSet.has(t.name);
                        return `
                          <label class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] cursor-pointer select-none ${
                            on
                              ? 'bg-emerald-950/50 border-emerald-500/45 text-emerald-100'
                              : 'bg-slate-900 border-slate-800 text-slate-500 line-through'
                          }" title="${escapeHtml(t.description || t.name)}">
                            <input type="checkbox" data-mcp-toggle-tool="1" data-mcp-srv-id="${escapeHtml(
                              srv.id
                            )}" data-mcp-tool-name="${escapeHtml(t.name)}" ${
                          on ? 'checked' : ''
                        } class="accent-emerald-500" />
                            <span class="code-font">${escapeHtml(t.name)}</span>
                          </label>
                        `;
                      })
                      .join('')}
                  </div>
                </div>`
              : `<div class="text-[10px] text-slate-500 pt-1">${escapeHtml(i18n.t('mcpHub.noToolsYet'))}</div>`;

          return `
            <div class="p-3 rounded-xl bg-slate-950 border ${
              srv.enabled ? 'border-cyan-500/40' : 'border-slate-800 opacity-75'
            } space-y-2">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <label class="inline-flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" data-mcp-toggle-srv="${escapeHtml(srv.id)}" ${
            srv.enabled ? 'checked' : ''
          } class="accent-cyan-500" />
                      <span class="font-semibold text-white">${escapeHtml(srv.name)}</span>
                    </label>
                    ${statusBadge}
                  </div>
                  <div class="text-[10px] code-font text-emerald-300/85 break-all">${escapeHtml(srv.endpoint)}</div>
                  ${srv.lastError ? `<div class="text-[10px] text-rose-300 break-words">${escapeHtml(srv.lastError)}</div>` : ''}
                </div>
                <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button type="button" data-mcp-edit-srv="${escapeHtml(
                    srv.id
                  )}" class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-200 border border-slate-700 text-[11px] transition">${escapeHtml(
            i18n.isEnglish() ? '✏️ Edit' : '✏️ 编辑'
          )}</button>
                  <button type="button" data-mcp-test-srv="${escapeHtml(
                    srv.id
                  )}" class="px-2.5 py-1 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-200 border border-cyan-500/40 text-[11px] font-semibold transition">${escapeHtml(
            i18n.t('mcpHub.btnTestConnect')
          )}</button>
                  <button type="button" data-mcp-del-srv="${escapeHtml(
                    srv.id
                  )}" class="px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/50 text-[11px] transition">${escapeHtml(
            i18n.t('mcpHub.btnRemoveServer')
          )}</button>
                </div>
              </div>
              ${toolsChipsHtml}
            </div>
          `;
        })
        .join('');

      listBox.querySelectorAll<HTMLInputElement>('[data-mcp-toggle-srv]').forEach(chk => {
        chk.addEventListener('change', () => {
          const id = chk.getAttribute('data-mcp-toggle-srv');
          if (!id) return;
          stores.mcp.toggleServer(id, chk.checked);
          reloadMcpServers();
        });
      });

      listBox.querySelectorAll<HTMLInputElement>('[data-mcp-toggle-tool]').forEach(chk => {
        chk.addEventListener('change', () => {
          const srvId = chk.getAttribute('data-mcp-srv-id') || '';
          const toolName = chk.getAttribute('data-mcp-tool-name') || '';
          if (srvId && toolName) {
            stores.mcp.toggleTool(srvId, toolName, chk.checked);
            reloadMcpServers();
          }
        });
      });

      listBox.querySelectorAll('[data-mcp-edit-srv]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-mcp-edit-srv');
          const srv = (appState.mcpServers || []).find(s => s.id === id);
          if (!srv) return;
          const setVal = (elId: string, val: string): void => {
            const el = getInputEl(elId) || getSelectEl(elId);
            if (el) el.value = val;
          };
          setVal('mcpEditServerId', srv.id || '');
          setVal('mcpEditPresetId', srv.presetId || '');
          setVal('mcpEditBridgeCmd', srv.bridgeCmd || '');
          setVal('mcpFormName', srv.name || '');
          setVal('mcpFormTransport', srv.transport === 'sse' ? 'sse' : 'streamable_http');
          setVal('mcpFormMaxChars', String(srv.maxResultChars || 4000));
          setVal('mcpFormEndpoint', srv.endpoint || '');
          setVal('mcpFormHeaders', srv.authHeader || srv.apiKey || '');
          const nameEl = getInputEl('mcpFormName');
          nameEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          nameEl?.focus();
        });
      });

      listBox.querySelectorAll('[data-mcp-del-srv]').forEach(btn => {
        btn.addEventListener('click', () => {
          const removedId = btn.getAttribute('data-mcp-del-srv');
          if (!removedId) return;
          stores.mcp.removeServer(removedId);
          if (getInputEl('mcpEditServerId')?.value === removedId) {
            resetMcpServerForm();
          }
          reloadMcpServers();
          showToast(i18n.t('mcpHub.removedServerToast'), 'info');
        });
      });

      listBox.querySelectorAll<HTMLButtonElement>('[data-mcp-test-srv]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-mcp-test-srv');
          const srv = (appState.mcpServers || []).find(s => s.id === id);
          if (!srv || !id) return;
          const oldTxt = btn.textContent;
          btn.disabled = true;
          btn.textContent = i18n.t('mcpHub.testingConnect');
          try {
            const { tools } = await stores.mcp.connectAndListTools(id);
            reloadMcpServers();
            showToast(i18n.t('mcpHub.connectOkToast', { name: srv.name, count: tools.length }), 'success');
          } catch (err) {
            reloadMcpServers();
            showToast(
              i18n.t('mcpHub.connectFailToast', {
                name: srv.name,
                msg: err instanceof Error ? err.message : String(err)
              }),
              'error'
            );
          } finally {
            btn.disabled = false;
            btn.textContent = oldTxt;
          }
        });
      });
    }
  }
}

export function reloadMcpServers(): void {
  appState.mcpServers = stores.mcp.loadServers();
  renderTaskMcpStatus();
  const m = getEl('mcpHubModal');
  if (m && !m.classList.contains('hidden')) renderMcpHubModal();
}

export function initMcpHubUI(): void {
  const openHub = (): void => {
    reloadMcpServers();
    renderMcpHubModal();
    setModalVisible('mcpHubModal', true);
  };
  getButtonEl('btnOpenMcpHub')?.addEventListener('click', openHub);
  getButtonEl('btnOpenMcpHubInline')?.addEventListener('click', openHub);
  getButtonEl('btnCloseMcpHub')?.addEventListener('click', () => setModalVisible('mcpHubModal', false));
  getButtonEl('btnResetMcpForm')?.addEventListener('click', resetMcpServerForm);

  getButtonEl('btnSaveMcpServer')?.addEventListener('click', () => {
    const endpoint = (getInputEl('mcpFormEndpoint')?.value || '').trim();
    if (!endpoint) {
      showToast(i18n.t('mcpHub.needEndpointToast'), 'warning');
      getInputEl('mcpFormEndpoint')?.focus();
      return;
    }
    if (!/^https?:\/\//i.test(endpoint)) {
      showToast(i18n.t('mcpHub.invalidEndpointToast'), 'warning');
      getInputEl('mcpFormEndpoint')?.focus();
      return;
    }
    const editId = (getInputEl('mcpEditServerId')?.value || '').trim();
    const name = (getInputEl('mcpFormName')?.value || endpoint).trim();
    const transport = getSelectEl('mcpFormTransport')?.value === 'sse' ? 'sse' : 'streamable_http';
    const maxResultChars = Math.max(
      500,
      Math.min(30000, parseInt(getInputEl('mcpFormMaxChars')?.value || '4000', 10) || 4000)
    );
    const rawHeader = (getInputEl('mcpFormHeaders')?.value || '').trim();
    const presetId = (getInputEl('mcpEditPresetId')?.value || '').trim();
    const bridgeCmd = (getInputEl('mcpEditBridgeCmd')?.value || '').trim();

    try {
      const created = stores.mcp.addCustomServer({
        id: editId || undefined,
        presetId,
        name,
        endpoint,
        transport,
        maxResultChars,
        bridgeCmd,
        clearAuth: Boolean(editId) && rawHeader === '',
        authHeader: rawHeader.includes(':') ? rawHeader : '',
        apiKey: rawHeader && !rawHeader.includes(':') ? rawHeader.replace(/^Bearer\s+/i, '').trim() : ''
      });
      resetMcpServerForm();
      reloadMcpServers();
      showToast(i18n.t('mcpHub.savedServerToast', { name: created.name }), 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  });

  reloadMcpServers();
}

/* ----------------------------------------------------------------------------
 * 5. 工蚁集体记忆中心（老管家偏好档案）交互控制器与 0 Token 信号采集器
 * ---------------------------------------------------------------------------- */

let currentMemoryFilter = 'all';
let memoryOpQueue: Promise<void> = Promise.resolve();

export function runSerializedMemoryOp<T>(opFn: () => Promise<T>): Promise<T> {
  const run = memoryOpQueue.then(() => opFn());
  memoryOpQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function captureCollectiveMemorySignal({
  source = 'manual',
  polarity = 'prefer',
  text = '',
  contextTag = ''
}: {
  source?: string;
  polarity?: 'prefer' | 'avoid';
  text?: string;
  contextTag?: string;
} = {}): Promise<CollectiveMemoryProfile | null> {
  const cleanText = String(text || '').trim();
  if (!cleanText) return null;
  const domain = appState.orchestrator?.dimensionKey || getSelectEl('dimensionSpecSelect')?.value || 'custom';
  return await runSerializedMemoryOp(async () => {
    try {
      const updated = await stores.memory.recordSignal({
        source,
        polarity,
        domain,
        text: cleanText,
        contextTag
      });
      appState.collectiveMemory = updated;
      renderTaskMemoryStatus();
      const modal = getEl('memoryHubModal');
      if (modal && !modal.classList.contains('hidden')) {
        renderMemoryHubModal();
      }
      return updated;
    } catch {
      return null;
    }
  });
}

export function renderTaskMemoryStatus(): void {
  const headerBadge = getEl('headerMemoryCountBadge');
  const taskBadge = getEl('taskActiveMemoryBadge');
  const enabled = getInputEl('chkEnableCollectiveMemory')?.checked !== false;
  const profile = appState.collectiveMemory || { traits: [], signals: [] };
  const traitsCount = Array.isArray(profile.traits) ? profile.traits.length : 0;
  const pendingCount = Array.isArray(profile.signals) ? profile.signals.filter(s => s && !s.distilled).length : 0;

  if (headerBadge) headerBadge.textContent = String(traitsCount);
  if (taskBadge) {
    taskBadge.textContent = enabled
      ? i18n.t('memoryHub.badgeOn', { traits: traitsCount, pending: pendingCount })
      : i18n.t('memoryHub.badgeOff', { traits: traitsCount });
  }
}

export function syncMemoryScopeSelectOptions(): void {
  const sel = getSelectEl('memoryFormScope');
  if (!sel) return;
  const prev = sel.value || 'global';
  const curLang = i18n.getLang();
  const opts = [`<option value="global">${escapeHtml(i18n.t('memoryHub.scopeGlobal'))}</option>`];
  for (const key of Object.keys(DIMENSION_SPECS)) {
    const spec = getDimensionSpec(key, curLang);
    opts.push(`<option value="${escapeHtml(key)}">${escapeHtml(spec.name)} (${escapeHtml(key)})</option>`);
  }
  sel.innerHTML = opts.join('');
  sel.value = prev === 'global' || DIMENSION_SPECS[prev] ? prev : 'global';
}

export function renderMemoryHubModal(): void {
  syncMemoryScopeSelectOptions();
  const profile = appState.collectiveMemory || { traits: [], signals: [], distilledBrief: '' };
  const signals = Array.isArray(profile.signals) ? profile.signals : [];
  const traits = Array.isArray(profile.traits) ? profile.traits : [];
  const pendingSignals = signals.filter(s => s && !s.distilled);

  const pendingTitle = getEl('memoryPendingSignalsTitle');
  if (pendingTitle) {
    pendingTitle.textContent = i18n.t('memoryHub.pendingTitle', {
      count: pendingSignals.length,
      total: signals.length
    });
  }

  const pendingBox = getEl('memoryPendingSignalsContainer');
  if (pendingBox) {
    if (signals.length === 0) {
      pendingBox.innerHTML = `<div class="p-3 rounded-xl bg-slate-950/70 border border-dashed border-slate-700 text-center text-[11px] text-slate-400">${escapeHtml(
        i18n.t('memoryHub.pendingEmpty')
      )}</div>`;
    } else {
      pendingBox.innerHTML = signals
        .slice()
        .reverse()
        .map(s => {
          const isAvoid = s.polarity === 'avoid';
          return `
            <div class="p-2 rounded-lg bg-slate-950 border ${
              s.distilled ? 'border-slate-800 opacity-65' : isAvoid ? 'border-rose-500/40' : 'border-emerald-500/35'
            } flex items-start justify-between gap-2 text-[11px]">
              <div class="min-w-0 flex-1 space-y-0.5">
                <div class="flex flex-wrap items-center gap-1 text-[10px]">
                  <span class="px-1.5 py-0.5 rounded ${
                    isAvoid ? 'bg-rose-500/20 text-rose-200' : 'bg-emerald-500/20 text-emerald-200'
                  }">${isAvoid ? '👎 avoid' : '👍 prefer'}</span>
                  <span class="px-1.5 py-0.5 rounded bg-slate-900 text-cyan-300 border border-slate-800 code-font">${escapeHtml(
                    s.source
                  )}</span>
                  <span class="px-1.5 py-0.5 rounded bg-slate-900 text-amber-200 border border-slate-800">${escapeHtml(
                    s.domain || 'global'
                  )}</span>
                  ${
                    s.distilled
                      ? `<span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">${escapeHtml(
                          i18n.isEnglish() ? 'Distilled' : '已提炼'
                        )}</span>`
                      : ''
                  }
                </div>
                <div class="text-slate-200 leading-snug break-words">${escapeHtml(s.text)}</div>
              </div>
              <button type="button" data-del-memory-signal="${escapeHtml(
                s.id
              )}" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-rose-900 text-slate-300 hover:text-rose-200 text-[10px] shrink-0">✕</button>
            </div>
          `;
        })
        .join('');

      pendingBox.querySelectorAll('[data-del-memory-signal]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-del-memory-signal');
          if (!id) return;
          try {
            await runSerializedMemoryOp(async () => {
              appState.collectiveMemory = await stores.memory.removeSignal(id);
              renderTaskMemoryStatus();
              renderMemoryHubModal();
            });
          } catch (err) {
            showToast(err instanceof Error ? err.message : String(err), 'error');
          }
        });
      });
    }
  }

  document.querySelectorAll('.memory-filter-btn').forEach(btn => {
    const f = btn.getAttribute('data-memory-filter');
    const active = f === currentMemoryFilter;
    btn.className = active
      ? 'memory-filter-btn px-2 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/50 font-semibold'
      : 'memory-filter-btn px-2 py-0.5 rounded bg-slate-950 text-slate-300 hover:text-white border border-slate-800';
  });

  const filteredTraits = traits.filter(t => {
    if (currentMemoryFilter === 'global') return t.scope === 'global';
    if (currentMemoryFilter === 'avoid') return t.polarity === 'avoid';
    if (currentMemoryFilter === 'prefer') return t.polarity !== 'avoid';
    return true;
  });

  const traitsTitle = getEl('memoryTraitsListTitle');
  if (traitsTitle) {
    traitsTitle.textContent = i18n.t('memoryHub.traitsTitle', { count: traits.length });
  }

  const traitsBox = getEl('memoryTraitsListContainer');
  if (traitsBox) {
    if (filteredTraits.length === 0) {
      traitsBox.innerHTML = `<div class="p-4 rounded-xl bg-slate-950/70 border border-dashed border-slate-700 text-center text-[11px] text-slate-400">${escapeHtml(
        i18n.t('memoryHub.traitsEmpty')
      )}</div>`;
    } else {
      traitsBox.innerHTML = filteredTraits
        .map(t => {
          const isAvoid = t.polarity === 'avoid';
          const scopeLabel = t.scope === 'global' ? 'global' : t.scope;
          return `
            <div class="p-2.5 rounded-xl bg-slate-950 border ${
              t.pinned ? 'border-amber-400/65' : isAvoid ? 'border-rose-500/40' : 'border-emerald-500/35'
            } flex items-start justify-between gap-2.5">
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
                  ${
                    t.pinned
                      ? '<span class="px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/50 font-semibold">📌</span>'
                      : ''
                  }
                  <span class="px-1.5 py-0.5 rounded font-semibold ${
                    isAvoid
                      ? 'bg-rose-500/20 text-rose-200 border border-rose-500/40'
                      : 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                  }">${isAvoid ? '🚫 avoid' : '👍 prefer'}</span>
                  <span class="px-1.5 py-0.5 rounded bg-slate-900 text-amber-200 border border-slate-800">${escapeHtml(
                    scopeLabel
                  )}</span>
                  <span class="px-1.5 py-0.5 rounded bg-slate-900 text-indigo-300 border border-slate-800">${escapeHtml(
                    t.category
                  )}</span>
                  <span class="px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-800 code-font">★ ${escapeHtml(
                    t.weight
                  )}/10 · ×${escapeHtml(t.hits || 1)}</span>
                </div>
                <div class="text-xs text-slate-100 leading-snug break-words">${escapeHtml(t.rule)}</div>
                ${t.rationale ? `<div class="text-[10px] text-slate-400 break-words">${escapeHtml(t.rationale)}</div>` : ''}
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button type="button" data-pin-memory-trait="${escapeHtml(
                  t.id
                )}" class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-200 border border-slate-700 text-[10px] transition">${escapeHtml(
            t.pinned ? i18n.t('memoryHub.btnUnpin') : i18n.t('memoryHub.btnPin')
          )}</button>
                <button type="button" data-del-memory-trait="${escapeHtml(
                  t.id
                )}" class="px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/50 text-[10px] transition">✕</button>
              </div>
            </div>
          `;
        })
        .join('');

      traitsBox.querySelectorAll('[data-pin-memory-trait]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-pin-memory-trait');
          if (!id) return;
          try {
            await runSerializedMemoryOp(async () => {
              const target = (appState.collectiveMemory?.traits || []).find(x => x.id === id);
              if (!target) return;
              appState.collectiveMemory = await stores.memory.updateTrait(id, { pinned: !target.pinned });
              renderTaskMemoryStatus();
              renderMemoryHubModal();
            });
          } catch (err) {
            showToast(err instanceof Error ? err.message : String(err), 'error');
          }
        });
      });

      traitsBox.querySelectorAll('[data-del-memory-trait]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-del-memory-trait');
          if (!id) return;
          try {
            await runSerializedMemoryOp(async () => {
              appState.collectiveMemory = await stores.memory.removeTrait(id);
              renderTaskMemoryStatus();
              renderMemoryHubModal();
            });
          } catch (err) {
            showToast(err instanceof Error ? err.message : String(err), 'error');
          }
        });
      });
    }
  }

  const briefEl = getTextareaEl('memoryDistilledBriefInput');
  if (briefEl && document.activeElement !== briefEl) {
    briefEl.value = String(profile.distilledBrief || '');
  }
}

export async function reloadCollectiveMemory(): Promise<void> {
  try {
    appState.collectiveMemory = await stores.memory.loadProfile();
  } catch {
    appState.collectiveMemory = appState.collectiveMemory || {
      version: 1,
      updatedAt: Date.now(),
      traits: [],
      signals: [],
      distilledBrief: ''
    };
  }
  renderTaskMemoryStatus();
  const modal = getEl('memoryHubModal');
  if (modal && !modal.classList.contains('hidden')) {
    renderMemoryHubModal();
  }
}

export function initMemoryHubUI(): void {
  const openHub = async (): Promise<void> => {
    await reloadCollectiveMemory();
    renderMemoryHubModal();
    setModalVisible('memoryHubModal', true);
  };
  getButtonEl('btnOpenMemoryHub')?.addEventListener('click', () => {
    void openHub();
  });
  getButtonEl('btnOpenMemoryHubInline')?.addEventListener('click', () => {
    void openHub();
  });
  getButtonEl('btnCloseMemoryHub')?.addEventListener('click', () => setModalVisible('memoryHubModal', false));

  document.querySelectorAll('.memory-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      currentMemoryFilter = btn.getAttribute('data-memory-filter') || 'all';
      renderMemoryHubModal();
    });
  });

  getButtonEl('btnAddManualMemoryTrait')?.addEventListener('click', async () => {
    const ruleEl = getInputEl('memoryFormRule') || getTextareaEl('memoryFormRule');
    const rule = (ruleEl?.value || '').trim();
    if (!rule) {
      showToast(i18n.t('memoryHub.traitNeedRuleToast'), 'warning');
      ruleEl?.focus();
      return;
    }
    const scope = getSelectEl('memoryFormScope')?.value || 'global';
    const polarity: 'prefer' | 'avoid' = getSelectEl('memoryFormPolarity')?.value === 'avoid' ? 'avoid' : 'prefer';
    const rawCat = getSelectEl('memoryFormCategory')?.value || 'workflow';
    const category: MemoryTrait['category'] =
      rawCat === 'style' || rawCat === 'architecture' || rawCat === 'content' || rawCat === 'interaction'
        ? rawCat
        : 'workflow';
    try {
      await runSerializedMemoryOp(async () => {
        appState.collectiveMemory = await stores.memory.addTrait({
          scope,
          polarity,
          category,
          rule,
          rationale: i18n.isEnglish() ? 'Added manually by client' : '老板手动写入',
          weight: polarity === 'avoid' ? 8 : 6,
          pinned: true
        });
        if (ruleEl) ruleEl.value = '';
        renderTaskMemoryStatus();
        renderMemoryHubModal();
      });
      showToast(i18n.t('memoryHub.traitAddedToast'), 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  });

  getButtonEl('btnDistillMemoryApi')?.addEventListener('click', async e => {
    const profile = appState.collectiveMemory || (await stores.memory.loadProfile());
    const hasPending = (profile.signals || []).some(s => s && !s.distilled);
    const hasTraits = (profile.traits || []).length > 0;
    if (!hasPending && !hasTraits) {
      showToast(i18n.t('memoryHub.pendingEmpty'), 'warning');
      return;
    }
    if (!appState.isSimulation && !validateLiveApiReadiness()) return;
    const btn = e.currentTarget as HTMLButtonElement;
    const oldTxt = btn.textContent;
    btn.disabled = true;
    btn.textContent = i18n.t('memoryHub.distillingApi');
    try {
      const res = await runSerializedMemoryOp(async () => {
        const latestProfile = await stores.memory.loadProfile();
        const distilled = await stores.memory.distillWithBuiltInApi({
          profile: latestProfile,
          relayEngine: appState.relayEngine as unknown as RelayExecutorLike,
          isSimulation: appState.isSimulation,
          lang: i18n.getLang()
        });
        appState.collectiveMemory = distilled.profile;
        renderTaskMemoryStatus();
        renderMemoryHubModal();
        return distilled;
      });
      showToast(i18n.t('memoryHub.distillOkToast', { added: res.addedCount, updated: res.updatedCount }), 'success');
    } catch (err) {
      showToast(
        i18n.t('memoryHub.distillFailToast', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    } finally {
      btn.disabled = false;
      btn.textContent = oldTxt;
    }
  });

  getButtonEl('btnCopyMemoryDistillPkg')?.addEventListener('click', async () => {
    const profile = appState.collectiveMemory || (await stores.memory.loadProfile());
    const pkg = CollectiveMemoryStore.buildDistillHandoffPackage(profile, i18n.getLang());
    copyTextSafe(pkg);
    const det = getDetailsEl('memoryDistillManualDetails');
    if (det) det.open = true;
    showToast(i18n.t('memoryHub.distillCopiedToast'), 'success');
  });

  getButtonEl('btnParseMemoryDistill')?.addEventListener('click', async () => {
    const ta = getTextareaEl('memoryDistillPasteInput');
    const raw = (ta?.value || '').trim();
    if (!raw) {
      showToast(i18n.t('extBrain.errEmpty'), 'warning');
      ta?.focus();
      return;
    }
    try {
      const parsed = CollectiveMemoryStore.parseDistillResponse(raw);
      const res = await runSerializedMemoryOp(async () => {
        const curProfile = await stores.memory.loadProfile();
        const merged = await stores.memory.mergeDistilledIntoProfile(curProfile, parsed);
        appState.collectiveMemory = merged.profile;
        if (ta) ta.value = '';
        renderTaskMemoryStatus();
        renderMemoryHubModal();
        return merged;
      });
      showToast(i18n.t('memoryHub.distillOkToast', { added: res.addedCount, updated: res.updatedCount }), 'success');
    } catch (err) {
      showToast(
        i18n.t('memoryHub.distillFailToast', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    }
  });

  getButtonEl('btnExportMemoryJson')?.addEventListener('click', async () => {
    try {
      const profile = appState.collectiveMemory || (await stores.memory.loadProfile());
      const json = CollectiveMemoryStore.exportAsJson(profile);
      await triggerDownload(
        new Blob([json], { type: 'application/json;charset=utf-8' }),
        'worker-ant-collective-memory.json'
      );
      showToast(i18n.t('memoryHub.exportedJsonToast'), 'success');
    } catch (err) {
      showToast(
        i18n.t('toast.exportFailed', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    }
  });

  getButtonEl('btnExportMemoryMd')?.addEventListener('click', async () => {
    try {
      const profile = appState.collectiveMemory || (await stores.memory.loadProfile());
      const md = CollectiveMemoryStore.exportAsMarkdown(profile, i18n.getLang());
      await triggerDownload(
        new Blob([md], { type: 'text/markdown;charset=utf-8' }),
        'worker-ant-collective-memory.md'
      );
      showToast(i18n.t('memoryHub.exportedMdToast'), 'success');
    } catch (err) {
      showToast(
        i18n.t('toast.exportFailed', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    }
  });

  getInputEl('memoryImportFileInput')?.addEventListener('change', async e => {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    if (!f) return;
    try {
      const text = await f.text();
      await runSerializedMemoryOp(async () => {
        appState.collectiveMemory = await stores.memory.importFromJson(text, { merge: true });
        renderTaskMemoryStatus();
        renderMemoryHubModal();
      });
      showToast(
        i18n.t('memoryHub.importedToast', { count: (appState.collectiveMemory?.traits || []).length }),
        'success'
      );
    } catch (err) {
      showToast(
        i18n.t('memoryHub.importFailToast', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    } finally {
      input.value = '';
    }
  });

  getButtonEl('btnSaveMemoryBrief')?.addEventListener('click', async () => {
    const nextBrief = String(getTextareaEl('memoryDistilledBriefInput')?.value || '')
      .trim()
      .slice(0, 360);
    try {
      await runSerializedMemoryOp(async () => {
        const profile = await stores.memory.loadProfile();
        profile.distilledBrief = nextBrief;
        appState.collectiveMemory = await stores.memory.saveProfile(profile);
        renderTaskMemoryStatus();
        renderMemoryHubModal();
      });
      showToast(i18n.t('memoryHub.briefSavedToast'), 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  });

  getButtonEl('btnClearPendingSignals')?.addEventListener('click', async () => {
    try {
      await runSerializedMemoryOp(async () => {
        appState.collectiveMemory = await stores.memory.clearSignals(false);
        renderTaskMemoryStatus();
        renderMemoryHubModal();
      });
      showToast(i18n.t('memoryHub.clearedSignalsToast'), 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  });

  getButtonEl('btnClearCollectiveMemory')?.addEventListener('click', async () => {
    try {
      await runSerializedMemoryOp(async () => {
        appState.collectiveMemory = await stores.memory.clearAll();
        renderTaskMemoryStatus();
        renderMemoryHubModal();
      });
      showToast(i18n.t('memoryHub.clearedAllToast'), 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  });

  const handleDeliverableTasteFeedback = (isLike: boolean): void => {
    const noteEl = getInputEl('delivTasteNoteInput') || getTextareaEl('delivTasteNoteInput');
    const customNote = (noteEl?.value || '').trim();
    const fileTag = appState.selectedDeliverablePath || appState.orchestrator?.blueprint?.projectTitle || '';
    const text =
      customNote ||
      (isLike
        ? i18n.isEnglish()
          ? `Client liked the style and structure of deliverable (${fileTag || 'current output'})`
          : `老板认可本次交付成品的整体风格、排版与实现质量（${fileTag || '当前成品'}）`
        : i18n.isEnglish()
        ? `Client flagged style or quality pitfall in deliverable (${fileTag || 'current output'})`
        : `老板反馈本次交付成品存在风格或质量踩雷点需后续规避（${fileTag || '当前成品'}）`);
    captureCollectiveMemorySignal({
      source: isLike ? 'deliverable_like' : 'deliverable_dislike',
      polarity: isLike ? 'prefer' : 'avoid',
      text,
      contextTag: fileTag
    }).catch(() => {});
    if (noteEl) noteEl.value = '';
    showToast(
      i18n.t(isLike ? 'memoryHub.likeRecordedToast' : 'memoryHub.dislikeRecordedToast'),
      isLike ? 'success' : 'info'
    );
  };

  getButtonEl('btnDelivLikeStyle')?.addEventListener('click', () => handleDeliverableTasteFeedback(true));
  getButtonEl('btnDelivDislikeStyle')?.addEventListener('click', () => handleDeliverableTasteFeedback(false));

  void reloadCollectiveMemory();
}

/* ----------------------------------------------------------------------------
 * 6. 唯一应用启动引导入口（依赖倒置注册 + 严格顺序初始化）
 * ---------------------------------------------------------------------------- */

let appBootstrapped = false;

export function bootstrapApp(): void {
  if (appBootstrapped) return;
  appBootstrapped = true;

  registerUiHubHooks({
    getSelectedSkillsList,
    getSelectedBricksList,
    getSelectedPackagesList,
    getActiveMcpServersList,
    renderTaskSkillSelector,
    renderTaskBrickSelector,
    renderTaskMcpStatus,
    renderTaskMemoryStatus,
    renderSkillHubModal,
    renderBrickHubModal,
    renderMcpHubModal,
    renderMemoryHubModal,
    captureCollectiveMemorySignal
  });

  initMainUiEvents();
  loadSavedConfig();
  populateProviderPresets();
  hydrateAndBindPersistedControls();
  initSkillHubUI();
  initBrickHubUI();
  initMcpHubUI();
  initMemoryHubUI();
  initManualModalUI();

  i18n.onChange(nextLang => {
    if (appState.orchestrator) {
      appState.orchestrator.lang = nextLang;
    }
    refreshAllWorkspaceViews();
    renderTaskSkillSelector();
    renderTaskBrickSelector();
    renderTaskMcpStatus();
    renderTaskMemoryStatus();
    const skillModal = getEl('skillHubModal');
    if (skillModal && !skillModal.classList.contains('hidden')) renderSkillHubModal();
    const brickModal = getEl('brickHubModal');
    if (brickModal && !brickModal.classList.contains('hidden')) renderBrickHubModal();
    const mcpModal = getEl('mcpHubModal');
    if (mcpModal && !mcpModal.classList.contains('hidden')) renderMcpHubModal();
    const memoryModal = getEl('memoryHubModal');
    if (memoryModal && !memoryModal.classList.contains('hidden')) renderMemoryHubModal();
  });

  getButtonEl('btnToggleLang')?.addEventListener('click', () => {
    const nextLang: LangCode = i18n.isEnglish() ? 'zh-CN' : 'en-US';
    appState.config.lang = nextLang;
    saveConfigToStorage();
    i18n.setLang(nextLang);
    showToast(i18n.t('toast.langSwitched'), 'info');
  });

  i18n.setLang(appState.config.lang, { silent: true });
  setSwarmRunningUI(false);
  refreshAllWorkspaceViews();
  void checkAndOfferCheckpointRestore();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => bootstrapApp(), { once: true });
  } else {
    bootstrapApp();
  }
}
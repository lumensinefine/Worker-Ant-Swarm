/* ============================================================================
 * 模块 7：前端主工作台状态、核心弹窗控制器、运行生命周期与独立源码导出
 * ============================================================================ */

import {
  BrowserFileAdapter,
  BrowserStorageAdapter,
  BrowserTransportAdapter,
  createBrowserAdapters,
  type ApiNodeConfig,
  type ApprovedPackageEntry,
  type BrickEntry,
  type CollectiveMemoryProfile,
  type DebateLedgerData,
  type LangCode,
  type McpServerConfig,
  type RoleKey,
  type RuntimeAdapters,
  type SkillEntry,
  type SwarmLogCategory
} from './adapters';
import {
  DIMENSION_SPECS,
  I18nManager,
  MODEL_CATALOG,
  getDimensionSpec,
  getLanguageOutputDirective,
  type ModelCatalogGroup
} from './config-i18n';
import {
  ApiBatchImporter,
  BrickQuarantineGate,
  BrickRegistryStore,
  CollectiveMemoryStore,
  McpClientManager,
  SkillHubStore,
  SwarmCheckpointStore,
  createStores,
  type ImportedApiNodeDraft,
  type SwarmCheckpointSnapshot,
  type SwarmStores
} from './stores';
import {
  AutoSegmenter,
  BabelProtocolEngine,
  DecoherenceVerifier,
  FileOutlineAnalyzer,
  PrecisionPatchApplier,
  type IframeSandboxResult,
  type RegressionAssertionSpec
} from './analysis-patch';
import {
  AuditArchiveExporter,
  ConsensusDebateEngine,
  DopamineRewardLedger,
  RelayContinuationEngine,
  ShiftSchedulerPool,
  TheaterScriptEngine,
  type ApiNodeRuntime,
  type ShiftStrategy,
  type UserApprovalDecision
} from './runtime-debate';
import {
  WorkerAntOrchestrator,
  type ExternalBrainDecision,
  type MilestoneDecision,
  type MilestoneMode,
  type OrchestratorOptions,
  type PipelineRunParams,
  type QaReportData,
  type ScenePreset,
  type StudioRaceReportData
} from './orchestrator';
import { SimulationFactory } from './simulation';

/* ----------------------------------------------------------------------------
 * 1. 浏览器运行时核心装配与依赖倒置注册表（零循环依赖）
 * ---------------------------------------------------------------------------- */

export const adapters: RuntimeAdapters = createBrowserAdapters();

export const stores: SwarmStores = createStores(adapters, {
  sandboxHooks: {
    sandboxSelfCheck: (fp, code) => DecoherenceVerifier.sandboxSelfCheck(fp, code),
    runInWorkerSandbox: (fp, code, ms) => DecoherenceVerifier.runInWorkerSandbox(fp, code, ms)
  },
  extractInterfaceSummary: (fp, code) => FileOutlineAnalyzer.extractInterfaceSummary(fp, code)
});

export const i18n = new I18nManager('zh-CN');

export interface UiHubHooks {
  getSelectedSkillsList: () => SkillEntry[];
  getSelectedBricksList: () => BrickEntry[];
  getSelectedPackagesList: () => ApprovedPackageEntry[];
  getActiveMcpServersList: () => McpServerConfig[];
  renderTaskSkillSelector: () => void;
  renderTaskBrickSelector: () => void;
  renderTaskMcpStatus: () => void;
  renderTaskMemoryStatus: () => void;
  renderSkillHubModal: () => void;
  renderBrickHubModal: () => void;
  renderMcpHubModal: () => void;
  renderMemoryHubModal: () => void;
  captureCollectiveMemorySignal: (params?: {
    source?: string;
    polarity?: 'prefer' | 'avoid';
    text?: string;
    contextTag?: string;
  }) => Promise<CollectiveMemoryProfile | null>;
}

export const hubHooks: UiHubHooks = {
  getSelectedSkillsList: () => [],
  getSelectedBricksList: () => [],
  getSelectedPackagesList: () => [],
  getActiveMcpServersList: () => [],
  renderTaskSkillSelector: () => {},
  renderTaskBrickSelector: () => {},
  renderTaskMcpStatus: () => {},
  renderTaskMemoryStatus: () => {},
  renderSkillHubModal: () => {},
  renderBrickHubModal: () => {},
  renderMcpHubModal: () => {},
  renderMemoryHubModal: () => {},
  captureCollectiveMemorySignal: async () => null
};

export function registerUiHubHooks(hooks: Partial<UiHubHooks>): void {
  Object.assign(hubHooks, hooks);
}

/* ----------------------------------------------------------------------------
 * 2. 强类型 DOM 与 ZIP 读取辅助函数
 * ---------------------------------------------------------------------------- */

export function getEl<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

export function getInputEl(id: string): HTMLInputElement | null {
  return document.getElementById(id) as HTMLInputElement | null;
}

export function getSelectEl(id: string): HTMLSelectElement | null {
  return document.getElementById(id) as HTMLSelectElement | null;
}

export function getTextareaEl(id: string): HTMLTextAreaElement | null {
  return document.getElementById(id) as HTMLTextAreaElement | null;
}

export function getButtonEl(id: string): HTMLButtonElement | null {
  return document.getElementById(id) as HTMLButtonElement | null;
}

export function getDetailsEl(id: string): HTMLDetailsElement | null {
  return document.getElementById(id) as HTMLDetailsElement | null;
}

export async function readZipTextEntries(file: File): Promise<Array<{ path: string; content: string }>> {
  const rawEntries = await adapters.files.readZipTextEntries(file);
  const normalized: Array<{ path: string; content: string }> = [];
  for (const entry of rawEntries) {
    if (!entry || !entry.path || entry.path.startsWith('__MACOSX/')) continue;
    const safePath = DecoherenceVerifier.normalizeVirtualPath(entry.path);
    if (!safePath) continue;
    normalized.push({ path: safePath, content: entry.content });
  }
  return normalized;
}

/* ----------------------------------------------------------------------------
 * 3. 核心状态、预设常量与配置管理
 * ---------------------------------------------------------------------------- */

export const STORAGE_KEY_CONFIG = 'worker_ant_swarm_pool_v1';

/** 仅在「模拟体验」模式下临时展示与调度的演练成员（绝不写入用户真实花名册） */
export function getSimulationDemoNodes(): ApiNodeConfig[] {
  return [
    {
      id: 'sim_demo_1',
      name: '1号演练成员(Gemini 4 Neon)',
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      apiKey: '',
      model: 'gemini-4-neon',
      roles: ['architect', 'supervisor', 'reviewer', 'ant'],
      shiftIndex: 1,
      maxCallsPerShift: 3,
      cooldownSec: 20,
      enabled: true,
      isSimDemo: true
    },
    {
      id: 'sim_demo_2',
      name: '2号演练成员(Gemini 3.5 Lite)',
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      apiKey: '',
      model: 'gemini-3.5-flash-lite',
      roles: ['architect', 'supervisor', 'reviewer', 'ant'],
      shiftIndex: 1,
      maxCallsPerShift: 3,
      cooldownSec: 20,
      enabled: true,
      isSimDemo: true
    },
    {
      id: 'sim_demo_3',
      name: '3号演练成员(DeepSeek)',
      endpoint: 'https://api.deepseek.com/v1/chat/completions',
      apiKey: '',
      model: 'deepseek-chat',
      roles: ['architect', 'supervisor', 'reviewer', 'ant'],
      shiftIndex: 2,
      maxCallsPerShift: 3,
      cooldownSec: 20,
      enabled: true,
      isSimDemo: true
    },
    {
      id: 'sim_demo_4',
      name: '4号演练成员(Gemini 4 Hydrogen)',
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      apiKey: '',
      model: 'gemini-4-hydrogen',
      roles: ['architect', 'supervisor', 'reviewer', 'ant'],
      shiftIndex: 2,
      maxCallsPerShift: 3,
      cooldownSec: 20,
      enabled: true,
      isSimDemo: true
    },
    {
      id: 'sim_demo_5',
      name: '5号演练成员(OpenAI)',
      endpoint: 'https://api.openai.com/v1/chat/completions',
      apiKey: '',
      model: 'gpt-4o',
      roles: ['architect', 'supervisor', 'reviewer', 'ant'],
      shiftIndex: 3,
      maxCallsPerShift: 3,
      cooldownSec: 20,
      enabled: true,
      isSimDemo: true
    },
    {
      id: 'sim_demo_6',
      name: '6号演练成员(Gemini 4 Argon)',
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      apiKey: '',
      model: 'gemini-4-argon',
      roles: ['architect', 'supervisor', 'reviewer', 'ant'],
      shiftIndex: 3,
      maxCallsPerShift: 3,
      cooldownSec: 20,
      enabled: true,
      isSimDemo: true
    }
  ];
}

export const DEV_PARAM_DEFAULTS = {
  expFuseThreshold: 60,
  devAdaptiveMath: true,
  devKpiAlgorithm: 'ucb1' as 'ucb1' | 'ema',
  devUcbC: 1.414,
  devEmaAlpha: 0.30,
  devGhostLeadPct: 12,
  devMutationRate: 20,
  devTempDelta: 0.35,
  devTopP: 0.95,
  devCrossModelMutation: true,
  devTombstoneKeep: 3,
  devRewSandboxPass: 10,
  devRewPatchFirstHit: 15,
  devRewReviewPass: 15,
  devRewPatchMiss: -20,
  devRewRollback: -30,
  devRewLazyStub: -35,
  devRewGateAccept: 80,
  devRewClientRework: -50,
  devRewManualPenalty: -25,
  devCommentatorNodeId: 'auto'
};

export interface AppConfigState {
  lang: LangCode;
  scenePreset: ScenePreset;
  enableSupervisor: boolean;
  shiftStrategy: ShiftStrategy;
  concurrencyLimit: number;
  decoherencePaths: number;
  maxIterations: number;
  maxRelayBatons: number;
  contSymbol: string;
  doneSymbol: string;
  maxTokensPerBaton: number;
  directReadLimit: number;
  strictSearchReplace: boolean;
  enableWorkerSandbox: boolean;
  autoSegment: boolean;
  debateMode: 'co_create' | 'critique_only';
  enableBlueprintDebate: boolean;
  enableFinalDebate: boolean;
  requireUserApproval: boolean;
  userRedlinesText: string;
  milestoneMode: MilestoneMode;
  targetMilestones: number;
  pauseBetweenMilestones: boolean;
  expDopamine: boolean;
  expRedWhiteFace: boolean;
  expBlindBlueprint: boolean;
  expHorseRacing: boolean;
  expElimination: boolean;
  expStageGate3A: boolean;
  expDramaScript: boolean;
  expExternalBrain: boolean;
  expBabelEngine: boolean;
  babelMode: 'symbolic_lite' | 'ultra_dense';
  babelApplyToWorkers: boolean;
  babelAutoGlossary: boolean;
  babelStrictPurity: boolean;
  extBrainBlueprint: boolean;
  extBrainRace: boolean;
  extBrainFinalQa: boolean;
  dramaTheaterMode: 'template' | 'commentator';
  expFuseThreshold: number;
  devAdaptiveMath: boolean;
  devKpiAlgorithm: 'ucb1' | 'ema';
  devUcbC: number;
  devEmaAlpha: number;
  devGhostLeadPct: number;
  devMutationRate: number;
  devTempDelta: number;
  devTopP: number;
  devCrossModelMutation: boolean;
  devTombstoneKeep: number;
  devRewSandboxPass: number;
  devRewPatchFirstHit: number;
  devRewReviewPass: number;
  devRewPatchMiss: number;
  devRewRollback: number;
  devRewLazyStub: number;
  devRewGateAccept: number;
  devRewClientRework: number;
  devRewManualPenalty: number;
  devCommentatorNodeId: string;
  enforceModelWhitelist: boolean;
  allowedModels: string[];
  enableModularAssembly: boolean;
  enableMcpTools: boolean;
  enableCollectiveMemory: boolean;
  selectedBrickIds: string[] | null;
  selectedPackageIds: string[] | null;
  [key: string]: unknown;
}

export interface AppLogEntry {
  time: string;
  category: SwarmLogCategory | string;
  message: string;
}

export interface AppStateRuntime {
  isSimulation: boolean;
  enableSupervisor: boolean;
  running: boolean;
  pausedByUser: boolean;
  bossPenaltyFormOpen: boolean;
  activeTab: 'board' | 'debate' | 'relay' | 'deliverables';
  logFilter: string;
  logs: AppLogEntry[];
  refFiles: Map<string, string>;
  selectedDeliverablePath: string | null;
  activeDebateLedger: DebateLedgerData | null;
  currentStep: string;
  headlineKey: string;
  headlineVars: Record<string, string | number | boolean | null | undefined>;
  runningLabelKey: string;
  config: AppConfigState;
  installedSkills: SkillEntry[];
  selectedSkillIds: string[];
  installedBricks: BrickEntry[];
  selectedBrickIds: string[];
  approvedPackages: ApprovedPackageEntry[];
  selectedPackageIds: string[];
  mcpServers: McpServerConfig[];
  collectiveMemory: CollectiveMemoryProfile | null;
  realPool: ShiftSchedulerPool | null;
  simPool: ShiftSchedulerPool | null;
  pool: ShiftSchedulerPool | null;
  relayEngine: RelayContinuationEngine | null;
  orchestrator: WorkerAntOrchestrator | null;
}

export const appState: AppStateRuntime = {
  isSimulation: true,
  enableSupervisor: true,
  running: false,
  pausedByUser: false,
  bossPenaltyFormOpen: false,
  activeTab: 'board',
  logFilter: 'all',
  logs: [],
  refFiles: new Map(),
  selectedDeliverablePath: null,
  activeDebateLedger: null,
  currentStep: '',
  headlineKey: 'console.idleHeadline',
  headlineVars: {},
  runningLabelKey: '',
  config: {
    lang: 'zh-CN',
    scenePreset: 'standard',
    enableSupervisor: true,
    shiftStrategy: 'shift_rotate',
    concurrencyLimit: 4,
    decoherencePaths: 1,
    maxIterations: 3,
    maxRelayBatons: 6,
    contSymbol: '<<<ANT_RELAY_CONT>>>',
    doneSymbol: '<<<ANT_TASK_DONE>>>',
    maxTokensPerBaton: 0,
    directReadLimit: 0,
    strictSearchReplace: true,
    enableWorkerSandbox: true,
    autoSegment: true,
    debateMode: 'co_create',
    enableBlueprintDebate: true,
    enableFinalDebate: true,
    requireUserApproval: true,
    userRedlinesText: '',
    milestoneMode: 'auto',
    targetMilestones: 0,
    pauseBetweenMilestones: true,
    expDopamine: false,
    expRedWhiteFace: false,
    expBlindBlueprint: false,
    expHorseRacing: false,
    expElimination: false,
    expStageGate3A: false,
    expDramaScript: false,
    expExternalBrain: false,
    expBabelEngine: false,
    babelMode: 'symbolic_lite',
    babelApplyToWorkers: false,
    babelAutoGlossary: false,
    babelStrictPurity: true,
    extBrainBlueprint: true,
    extBrainRace: false,
    extBrainFinalQa: false,
    dramaTheaterMode: 'template',
    ...DEV_PARAM_DEFAULTS,
    enforceModelWhitelist: true,
    allowedModels: [],
    enableModularAssembly: true,
    enableMcpTools: false,
    enableCollectiveMemory: true,
    selectedBrickIds: null,
    selectedPackageIds: null
  },
  installedSkills: [],
  selectedSkillIds: [],
  installedBricks: [],
  selectedBrickIds: [],
  approvedPackages: [],
  selectedPackageIds: [],
  mcpServers: [],
  collectiveMemory: null,
  realPool: null,
  simPool: null,
  pool: null,
  relayEngine: null,
  orchestrator: null
};

/** 将界面开发者超参组装为 DopamineRewardLedger / WorkerAntOrchestrator 标准 devParams */
export function buildDevParamsFromConfig(): Record<string, unknown> {
  const c = appState.config;
  const numOr = (v: unknown, def: number): number =>
    v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : def;
  return {
    adaptiveMath: c.devAdaptiveMath !== false,
    algorithm: c.devKpiAlgorithm === 'ema' ? 'ema' : 'ucb1',
    ucbC: numOr(c.devUcbC, 1.414),
    emaAlpha: numOr(c.devEmaAlpha, 0.30),
    ghostLeadPct: numOr(c.devGhostLeadPct, 12) / 100,
    mutationRate: numOr(c.devMutationRate, 20) / 100,
    tempDelta: numOr(c.devTempDelta, 0.35),
    topP: numOr(c.devTopP, 0.95),
    allowCrossModelMutation: c.devCrossModelMutation !== false,
    fuseThreshold: numOr(c.expFuseThreshold, 60),
    tombstoneKeepCount: numOr(c.devTombstoneKeep, 3),
    commentatorNodeId:
      c.devCommentatorNodeId && c.devCommentatorNodeId !== 'auto' ? String(c.devCommentatorNodeId) : '',
    rewards: {
      sandboxPass: numOr(c.devRewSandboxPass, 10),
      patchFirstHit: numOr(c.devRewPatchFirstHit, 15),
      reviewPass: numOr(c.devRewReviewPass, 15),
      patchMiss: numOr(c.devRewPatchMiss, -20),
      rollback: numOr(c.devRewRollback, -30),
      lazyStub: numOr(c.devRewLazyStub, -35),
      gateAccept: numOr(c.devRewGateAccept, 80),
      clientRework: numOr(c.devRewClientRework, -50),
      manualPenaltyStep: numOr(c.devRewManualPenalty, -25),
      manualBonusStep: 20
    }
  };
}

/** 刷新条件展开的实验子控件显示态与开启计数徽章 */
export function syncExperimentalControlsUI(): void {
  const dramaWrap = getEl('dramaTheaterModeWrap');
  const fuseWrap = getEl('expFuseThresholdWrap');
  const extBrainWrap = getEl('externalBrainNodesWrap');
  const babelWrap = getEl('babelEngineOptionsWrap');
  const onDrama = Boolean(getInputEl('chkExpDramaScript')?.checked);
  const onDop = Boolean(getInputEl('chkExpDopamine')?.checked);
  const onElim = Boolean(getInputEl('chkExpElimination')?.checked);
  const onExtBrain = Boolean(getInputEl('chkExpExternalBrain')?.checked);
  const onBabel = Boolean(getInputEl('chkExpBabelEngine')?.checked);
  dramaWrap?.classList.toggle('hidden', !onDrama);
  fuseWrap?.classList.toggle('hidden', !(onDop || onElim));
  extBrainWrap?.classList.toggle('hidden', !onExtBrain);
  babelWrap?.classList.toggle('hidden', !onBabel);

  const expIds = [
    'chkExpDopamine',
    'chkExpRedWhiteFace',
    'chkExpBlindBlueprint',
    'chkExpHorseRacing',
    'chkExpElimination',
    'chkExpStageGate3A',
    'chkExpDramaScript',
    'chkExpExternalBrain',
    'chkExpBabelEngine'
  ];
  const activeCount = expIds.reduce((sum, id) => sum + (getInputEl(id)?.checked ? 1 : 0), 0);
  const badge = getEl('expActiveCountBadge');
  if (badge) {
    if (activeCount > 0) {
      badge.className =
        'text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/25 text-amber-200 border border-amber-400/60 font-semibold whitespace-nowrap';
      badge.textContent = i18n.t('exp.badgeActiveCount', { count: activeCount });
    } else {
      badge.className =
        'text-[9px] px-1.5 py-0.5 rounded-full bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-500/40 whitespace-nowrap';
      badge.textContent = i18n.t('exp.badgeZeroCost');
    }
  }
}

/** 随当前花名册动态刷新开发者选项中的解说员节点下拉框 */
export function syncDevCommentatorNodeOptions(): void {
  const sel = getSelectEl('devCommentatorNodeSelect');
  if (!sel) return;
  const savedId = String(appState.config.devCommentatorNodeId || 'auto');
  const nodes = (appState.pool?.nodes || []).filter(n => n && n.enabled);
  const sig = `${i18n.getLang()}::${nodes.map(n => `${n.id}=${n.name}@${n.model}`).join('|')}`;
  if (sel.dataset.optionsSig !== sig) {
    sel.innerHTML =
      `<option value="auto">${escapeHtml(i18n.t('dev.commentatorAuto'))}</option>` +
      nodes
        .map(n => `<option value="${escapeHtml(n.id)}">${escapeHtml(n.name)} (${escapeHtml(n.model)})</option>`)
        .join('');
    sel.dataset.optionsSig = sig;
  }
  sel.value = nodes.some(n => n.id === savedId) ? savedId : 'auto';
}

export function getUserRedlinesFromInput(): string[] {
  const raw = getTextareaEl('userRedlinesInput')?.value || '';
  return Array.from(
    new Set(
      raw
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean)
    )
  );
}

export function syncUserRedlinesToInput(redlines: string[] = []): void {
  const el = getTextareaEl('userRedlinesInput');
  if (!el) return;
  const cleaned = Array.from(new Set((redlines || []).map(l => String(l || '').trim()).filter(Boolean)));
  el.value = cleaned.join('\n');
  appState.config.userRedlinesText = el.value;
}

/** 安全加载本地持久化配置（仅保留用户真实添加的团队成员） */
export function loadSavedConfig(): void {
  let saved: { config?: Partial<AppConfigState>; nodes?: Array<Partial<ApiNodeRuntime>> } | null = null;
  try {
    const raw = adapters.storage.getItem(STORAGE_KEY_CONFIG);
    if (raw) saved = JSON.parse(raw) as { config?: Partial<AppConfigState>; nodes?: Array<Partial<ApiNodeRuntime>> };
  } catch {
    // 忽略损坏的本地配置
  }

  const legacyDefaultIdRe = /^node_shift[1-3]_[ab]$/;
  let migrated = false;
  const rawSavedNodes = Array.isArray(saved?.nodes) ? saved.nodes : [];
  const realNodes: Array<Partial<ApiNodeRuntime>> = [];
  for (const n of rawSavedNodes) {
    if (!n) continue;
    if (n.isSimDemo || (legacyDefaultIdRe.test(String(n.id || '')) && !String(n.apiKey || '').trim())) {
      migrated = true;
      continue;
    }
    if (
      Array.isArray(n.roles) &&
      n.roles.length === 3 &&
      n.roles.includes('architect') &&
      n.roles.includes('supervisor') &&
      n.roles.includes('ant')
    ) {
      n.roles.push('reviewer');
      migrated = true;
    }
    realNodes.push(n);
  }

  if (saved?.config) {
    appState.config = { ...appState.config, ...saved.config };
  }
  if (!['solo', 'standard', 'heavy'].includes(appState.config.scenePreset)) {
    appState.config.scenePreset = 'standard';
  }
  if (typeof appState.config.enableSupervisor === 'boolean') {
    appState.enableSupervisor = appState.config.enableSupervisor;
  }
  if (typeof appState.config.enableModularAssembly !== 'boolean') {
    appState.config.enableModularAssembly = true;
  }
  if (typeof appState.config.enableMcpTools !== 'boolean') {
    appState.config.enableMcpTools = false;
  }
  if (typeof appState.config.enableCollectiveMemory !== 'boolean') {
    appState.config.enableCollectiveMemory = true;
  }
  if (typeof appState.config.expBabelEngine !== 'boolean') {
    appState.config.expBabelEngine = false;
  }
  if (typeof appState.config.babelApplyToWorkers !== 'boolean') {
    appState.config.babelApplyToWorkers = false;
  }
  if (typeof appState.config.babelAutoGlossary !== 'boolean') {
    appState.config.babelAutoGlossary = false;
  }
  if (typeof appState.config.babelStrictPurity !== 'boolean') {
    appState.config.babelStrictPurity = true;
  }
  if (!['symbolic_lite', 'ultra_dense'].includes(appState.config.babelMode)) {
    appState.config.babelMode = 'symbolic_lite';
  }
  if (Array.isArray(appState.config.selectedBrickIds)) {
    appState.selectedBrickIds = [...appState.config.selectedBrickIds];
  }
  if (Array.isArray(appState.config.selectedPackageIds)) {
    appState.selectedPackageIds = [...appState.config.selectedPackageIds];
  }
  if (!Array.isArray(saved?.config?.allowedModels)) {
    const seeded: string[] = [];
    const seen = new Set<string>();
    for (const n of realNodes) {
      for (const m of ShiftSchedulerPool.parseNodeModelList(n.model)) {
        const norm = ShiftSchedulerPool.normalizeModelId(m);
        if (!seen.has(norm)) {
          seen.add(norm);
          seeded.push(m);
        }
      }
    }
    appState.config.allowedModels =
      seeded.length > 0
        ? seeded
        : [
            'gemini-4-neon',
            'gemini-4-argon',
            'gemini-3.5-flash-lite',
            'gemini-flash-lite-latest',
            'claude-sonnet-4-5',
            'claude-3-5-haiku-latest',
            'deepseek-chat',
            'gpt-4o',
            'gpt-4o-mini'
          ];
    migrated = true;
  }
  appState.config.lang = I18nManager.normalizeLang(appState.config.lang);
  i18n.setLang(appState.config.lang, { silent: true });
  initPoolAndEngines(realNodes);
  if (migrated) saveConfigToStorage();
}

export function syncDimensionSelectOptions(): void {
  const sel = getSelectEl('dimensionSpecSelect');
  if (!sel) return;
  const curLang = i18n.getLang();
  Array.from(sel.options).forEach(opt => {
    if (!opt.value) {
      opt.textContent = i18n.t('taskCard.templatePlaceholder');
    } else if (DIMENSION_SPECS[opt.value]) {
      opt.textContent = getDimensionSpec(opt.value, curLang).optionLabel;
    }
  });
}

export function syncLanguageToggleButton(): void {
  const btn = getButtonEl('btnToggleLang');
  if (!btn) return;
  btn.textContent = i18n.t('header.langToggle');
  btn.setAttribute('title', i18n.t('header.langToggleTitle'));
}

export function saveConfigToStorage(): void {
  try {
    const sourceNodes = appState.realPool?.nodes || [];
    const plainNodes = sourceNodes
      .filter(n => !n.isSimDemo)
      .map(n => ({
        id: n.id,
        name: n.name,
        endpoint: n.endpoint,
        apiKey: n.apiKey,
        model: n.model,
        roles: n.roles,
        shiftIndex: n.shiftIndex,
        maxCallsPerShift: n.maxCallsPerShift,
        cooldownSec: n.cooldownSec,
        enabled: n.enabled
      }));
    adapters.storage.setItem(
      STORAGE_KEY_CONFIG,
      JSON.stringify({ config: appState.config, nodes: plainNodes })
    );
  } catch {
    // 忽略存储配额受限异常
  }
}

/** 根据当前模式（模拟体验 / 真实开工）切换活跃调度池 */
export function syncActivePoolForRunMode(): void {
  appState.pool = appState.isSimulation ? appState.simPool : appState.realPool;
  if (appState.relayEngine && appState.pool) {
    (appState.relayEngine as unknown as { pool: ShiftSchedulerPool }).pool = appState.pool;
  }
  if (appState.orchestrator && appState.pool) {
    appState.orchestrator.pool = appState.pool;
  }
  renderLiveShiftPool();
  updateStatsCards();
  const apiPoolModal = getEl('apiPoolModal');
  if (apiPoolModal && !apiPoolModal.classList.contains('hidden')) {
    renderModalApiNodes();
  }
}

export function initPoolAndEngines(realNodes: Array<Partial<ApiNodeRuntime>>): void {
  const rawStrategy = appState.config.shiftStrategy || getSelectEl('shiftStrategySelect')?.value || 'shift_rotate';
  const strategy: ShiftStrategy =
    rawStrategy === 'tier_match' || rawStrategy === 'drain_first' ? rawStrategy : 'shift_rotate';
  const commonOpts = {
    strategy,
    enforceModelWhitelist: appState.config.enforceModelWhitelist,
    allowedModels: appState.config.allowedModels,
    onEvent: (type: string, msg: string | null) => {
      if (msg) appendLog(type, msg);
      renderLiveShiftPool();
      updateStatsCards();
    }
  };

  appState.realPool = new ShiftSchedulerPool(realNodes || [], commonOpts);
  appState.simPool = new ShiftSchedulerPool(getSimulationDemoNodes(), commonOpts);
  appState.simPool.nodes.forEach(n => {
    n.isSimDemo = true;
  });
  appState.pool = appState.isSimulation ? appState.simPool : appState.realPool;

  appState.relayEngine = new RelayContinuationEngine(appState.pool, {
    contSymbol: appState.config.contSymbol,
    doneSymbol: appState.config.doneSymbol,
    maxTokensPerBaton: appState.config.maxTokensPerBaton,
    autoExtendBatons: appState.config.autoSegment !== false,
    transport: adapters.transport,
    onLog: (cat, msg) => appendLog(cat, msg)
  });
  syncSymbolBadges();
  renderLiveShiftPool();
}

/* ----------------------------------------------------------------------------
 * 4. 通用安全辅助与日志渲染工具
 * ---------------------------------------------------------------------------- */

export function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function showToast(message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info'): void {
  const container = getEl('toastContainer');
  if (!container) return;
  const palette: Record<string, string> = {
    info: 'bg-slate-800 border-slate-700 text-slate-100',
    success: 'bg-emerald-950/95 border-emerald-500/50 text-emerald-200',
    warning: 'bg-amber-950/95 border-amber-500/50 text-amber-200',
    error: 'bg-rose-950/95 border-rose-500/50 text-rose-200'
  };
  const el = document.createElement('div');
  el.className = `px-4 py-2.5 rounded-xl border shadow-xl text-xs font-medium break-words leading-snug transition-all duration-300 ${
    palette[type] || palette.info
  }`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }, 3400);
}

/** 兼容 iframe 的安全剪贴板复制（优先 execCommand 兜底） */
export function copyTextSafe(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (ok) return true;
  } catch {
    // 回退 Clipboard API
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).catch(() => {});
  }
  return true;
}

export async function triggerDownload(blob: Blob, fileName: string): Promise<void> {
  await adapters.files.exportBlob(blob, fileName);
}

/** 统一弹窗显隐切换器 */
export function setModalVisible(idOrEl: string | HTMLElement | null, visible: boolean): void {
  const el = typeof idOrEl === 'string' ? getEl(idOrEl) : idOrEl;
  if (!el) return;
  el.classList.toggle('hidden', !visible);
  el.classList.toggle('flex', Boolean(visible));
}

export function syncSymbolBadges(): void {
  const contEl = getEl('displayContSymbol');
  const doneEl = getEl('displayDoneSymbol');
  if (contEl) contEl.textContent = appState.config.contSymbol;
  if (doneEl) doneEl.textContent = appState.config.doneSymbol;
}

export function createLogRowElement(log: AppLogEntry): HTMLDivElement {
  const colorMap: Record<string, string> = {
    relay: 'border-amber-500/50 bg-amber-950/30 text-amber-200',
    shift: 'border-sky-500/40 bg-sky-950/25 text-sky-200',
    qa: 'border-violet-500/40 bg-violet-950/25 text-violet-200',
    ant: 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
  };
  const div = document.createElement('div');
  div.className = `px-3 py-2 rounded-lg border ${
    colorMap[log.category] || 'border-slate-800 bg-slate-950 text-slate-300'
  } flex items-start gap-2 leading-relaxed`;
  div.innerHTML = `<span class="text-[10px] text-slate-400 shrink-0 mt-0.5">[${escapeHtml(
    log.time
  )}]</span><span class="break-words">${escapeHtml(log.message)}</span>`;
  return div;
}

/** 增量写入遥测日志（避免高频全量 innerHTML 重绘） */
export function appendLog(category: SwarmLogCategory | string, message: string): void {
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const entry: AppLogEntry = { time, category, message };
  appState.logs.unshift(entry);
  if (appState.logs.length > 200) appState.logs.pop();

  const el = getEl('relayLogStream');
  if (!el) return;
  if (appState.logFilter === 'all' || appState.logFilter === category) {
    el.querySelector('.log-empty-placeholder')?.remove();
    el.insertAdjacentElement('afterbegin', createLogRowElement(entry));
    while (el.children.length > 200) {
      el.lastElementChild?.remove();
    }
  }
}

/* ----------------------------------------------------------------------------
 * 5. 主工作台渲染层：排班室、进度条、部门看板、共识板、日志、交付物与检查器
 * ---------------------------------------------------------------------------- */

export function renderLiveShiftPool(): void {
  const container = getEl('liveShiftPoolList');
  const badge = getEl('activeShiftBadge');
  const pool = appState.pool;
  if (!pool || !container) return;

  const enabledCnt = pool.nodes.filter(n => n.enabled).length;
  if (badge) {
    badge.textContent = i18n.t('pool.autoRotating', { count: enabledCnt });
  }

  if (!appState.isSimulation && pool.nodes.length === 0) {
    container.innerHTML = `
      <div class="py-8 px-4 rounded-xl bg-slate-950/80 border border-dashed border-slate-700 text-center space-y-2.5">
        <div class="text-2xl opacity-75">👥</div>
        <div class="text-xs font-semibold text-slate-200">${escapeHtml(i18n.t('pool.emptyRealTitle'))}</div>
        <p class="text-[11px] text-slate-400 leading-relaxed">${escapeHtml(i18n.t('pool.emptyRealDesc'))}</p>
        <button type="button" data-open-team-modal="1" class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 transition">
          ${escapeHtml(i18n.t('pool.btnEmptyAddReal'))}
        </button>
      </div>
    `;
    container.querySelector('[data-open-team-modal]')?.addEventListener('click', openApiPoolModal);
    return;
  }

  const simBannerHtml = appState.isSimulation
    ? `<div class="px-2.5 py-1.5 rounded-lg bg-amber-950/30 border border-amber-500/35 text-[10px] text-amber-200 leading-snug">${escapeHtml(
        i18n.t('pool.simDemoBanner')
      )}</div>`
    : '';

  const now = Date.now();
  const roleLabels: Record<string, string> = {
    architect: i18n.t('roles.architectShort'),
    supervisor: i18n.t('roles.supervisorShort'),
    reviewer: i18n.t('roles.reviewerShort'),
    ant: i18n.t('roles.antShort')
  };
  const powerLabels: Record<number, string> = {
    3: i18n.t('pool.powerHigh'),
    2: i18n.t('pool.powerMid'),
    1: i18n.t('pool.powerLow')
  };

  container.innerHTML =
    simBannerHtml +
    pool.nodes
      .map(node => {
        const isCurrentShift = node.shiftIndex === pool.activeShift;
        const remainSec = node.status === 'resting' ? Math.max(0, Math.ceil((node.cooldownUntil - now) / 1000)) : 0;
        const usagePct = Math.min(100, Math.round((node.callsInCurrentShift / node.maxCallsPerShift) * 100));
        const pwr = pool.estimateNodePower(node);

        const isAllowedByPolicy = pool.isNodeAllowedByModelPolicy(node);
        let statusPill = '';
        if (!node.enabled) {
          statusPill = `<span class="px-1.5 py-0.5 rounded text-[10px] bg-slate-800 text-slate-500">${escapeHtml(
            i18n.t('pool.statusDisabled')
          )}</span>`;
        } else if (!isAllowedByPolicy) {
          statusPill = `<button type="button" data-open-member-picker="${escapeHtml(
            node.id
          )}" class="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/50 transition cursor-pointer">${escapeHtml(
            i18n.t('pool.modelBlocked')
          )}</button>`;
        } else if (node.status === 'busy') {
          statusPill = `<span class="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold animate-pulse">${escapeHtml(
            i18n.t('pool.statusBusy', { role: node.lastRole ? roleLabels[node.lastRole] || '' : '' })
          )}</span>`;
        } else if (node.status === 'resting') {
          statusPill = `<span class="px-1.5 py-0.5 rounded text-[10px] bg-sky-950 text-sky-300 border border-sky-700/50">${escapeHtml(
            i18n.t('pool.statusResting', { sec: remainSec })
          )}</span>`;
        } else if (isCurrentShift) {
          statusPill = `<span class="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">${escapeHtml(
            i18n.t('pool.statusActive')
          )}</span>`;
        } else {
          statusPill = `<span class="px-1.5 py-0.5 rounded text-[10px] bg-slate-800 text-slate-400">${escapeHtml(
            i18n.t('pool.statusStandby')
          )}</span>`;
        }

        const isLocalNode = ShiftSchedulerPool.isLocalEndpoint(node.endpoint);
        const hasKeyTag = node.apiKey
          ? `<span class="text-[10px] text-emerald-400" title="${escapeHtml(i18n.t('pool.keyConfiguredTip'))}">🔑</span>`
          : isLocalNode
          ? `<span class="text-[10px] text-cyan-300" title="${escapeHtml(i18n.t('pool.keyLocalFree'))}">🏠</span>`
          : `<span class="text-[10px] text-slate-500" title="${escapeHtml(i18n.t('pool.keyMissingTip'))}">🔓</span>`;

        return `
          <div class="p-2.5 rounded-xl border transition ${
            node.status === 'busy'
              ? 'bg-amber-950/25 border-amber-500/50 relay-active-glow'
              : isCurrentShift && node.enabled
              ? 'bg-slate-950/90 border-indigo-500/35'
              : 'bg-slate-950/50 border-slate-800/80 opacity-80'
          }">
            <div class="flex flex-wrap items-center justify-between gap-1.5">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="text-xs font-semibold text-slate-100 break-words">${escapeHtml(node.name)}</span>
                <span class="px-1.5 py-0.5 rounded text-[9px] bg-slate-800 text-indigo-300 shrink-0">${escapeHtml(
                  powerLabels[pwr] || i18n.t('pool.powerAuto')
                )}</span>
                ${hasKeyTag}
              </div>
              ${statusPill}
            </div>

            <div class="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-slate-400">
              <span class="code-font text-violet-300 break-all">${escapeHtml(node.model)}</span>
              <div class="flex flex-wrap items-center gap-1">
                ${node.roles
                  .map(
                    r =>
                      `<span class="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">${escapeHtml(
                        roleLabels[r] || r
                      )}</span>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="mt-2 flex items-center gap-2 text-[10px]">
              <div class="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div class="h-full transition-all duration-300 ${
                  usagePct >= 100 ? 'bg-sky-400' : usagePct >= 70 ? 'bg-amber-400' : 'bg-emerald-400'
                }" style="width: ${usagePct}%"></div>
              </div>
              <span class="code-font text-slate-400 whitespace-nowrap">${escapeHtml(
                i18n.t('pool.quotaLine', {
                  cur: node.callsInCurrentShift,
                  max: node.maxCallsPerShift,
                  total: node.totalCalls
                })
              )}</span>
            </div>
          </div>
        `;
      })
      .join('');

  container.querySelectorAll('[data-open-member-picker]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-open-member-picker');
      if (id) openMemberModelPickerInModal(id);
    });
  });
  syncDevCommentatorNodeOptions();
}

/** 同步更新金字塔各层高亮状态与主管开关表现 */
export function syncSupervisorToggleUI(): void {
  const on = appState.enableSupervisor;
  const chk1 = getInputEl('chkEnableSupervisor');
  const chk2 = getInputEl('chkEnableSupervisorPyramid');
  if (chk1) chk1.checked = on;
  if (chk2) chk2.checked = on;
  const tag = getEl('supervisorModeTag');
  if (tag) {
    tag.textContent = on ? i18n.t('taskCard.supervisorOn') : i18n.t('taskCard.supervisorOff');
    tag.className = on
      ? 'text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300'
      : 'text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400';
  }
  const pyrSup = getEl('pyrLayerSup');
  const pyrSupToggleText = getEl('pyrSupToggleText');
  const pyrComplexArrow = getEl('pyrComplexArrow');
  if (pyrSupToggleText) pyrSupToggleText.textContent = on ? i18n.t('pyramid.supKeep') : i18n.t('pyramid.supSkip');
  if (pyrSup) pyrSup.classList.toggle('opacity-50', !on);
  if (pyrComplexArrow) {
    pyrComplexArrow.textContent = on ? i18n.t('pyramid.arrowComplex') : i18n.t('pyramid.arrowNoSup');
  }
}

export interface ScenePresetSpec {
  labelKey: string;
  descKey: string;
  activeClass: string;
  enableSupervisor: boolean;
  enableBlueprintDebate: boolean;
  enableFinalDebate: boolean;
  requireUserApproval: boolean;
  milestoneMode: MilestoneMode;
  targetMilestones: number;
  pauseBetweenMilestones: boolean;
  maxIterations: number;
  maxRelayBatons?: number;
}

/** 三档一键场景预设定义 */
export const SCENE_PRESET_SPECS: Readonly<Record<ScenePreset, ScenePresetSpec>> = {
  solo: {
    labelKey: 'taskCard.presetSolo',
    descKey: 'taskCard.presetDescSolo',
    activeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/60 font-semibold shadow-inner',
    enableSupervisor: false,
    enableBlueprintDebate: false,
    enableFinalDebate: false,
    requireUserApproval: false,
    milestoneMode: 'single',
    targetMilestones: 0,
    pauseBetweenMilestones: false,
    maxIterations: 1
  },
  standard: {
    labelKey: 'taskCard.presetStandard',
    descKey: 'taskCard.presetDescStandard',
    activeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/60 font-semibold shadow-inner',
    enableSupervisor: true,
    enableBlueprintDebate: true,
    enableFinalDebate: false,
    requireUserApproval: true,
    milestoneMode: 'auto',
    targetMilestones: 0,
    pauseBetweenMilestones: true,
    maxIterations: 2
  },
  heavy: {
    labelKey: 'taskCard.presetHeavy',
    descKey: 'taskCard.presetDescHeavy',
    activeClass: 'bg-violet-500/20 text-violet-200 border-violet-400/60 font-semibold shadow-inner',
    enableSupervisor: true,
    enableBlueprintDebate: true,
    enableFinalDebate: true,
    requireUserApproval: true,
    milestoneMode: 'multi',
    targetMilestones: 0,
    pauseBetweenMilestones: true,
    maxIterations: 3,
    maxRelayBatons: 10
  }
};

/** 刷新三档场景预设按钮高亮与当前档位说明（不覆盖用户手动修改的单项开关） */
export function syncScenePresetUI(): void {
  const activeKey: ScenePreset = SCENE_PRESET_SPECS[appState.config.scenePreset]
    ? appState.config.scenePreset
    : 'standard';
  const activeSpec = SCENE_PRESET_SPECS[activeKey];
  document.querySelectorAll('.scene-preset-btn').forEach(btn => {
    const key = btn.getAttribute('data-scene-preset');
    const isActive = key === activeKey;
    const tone = isActive
      ? activeSpec.activeClass
      : 'bg-slate-900 text-slate-400 hover:text-slate-100 border-slate-800 font-medium';
    btn.className = `scene-preset-btn px-2 py-1.5 rounded-lg border transition text-center leading-tight break-words ${tone}`;
  });
  const descEl = getEl('scenePresetDesc');
  if (descEl) {
    descEl.setAttribute('data-i18n', activeSpec.descKey);
    descEl.textContent = i18n.t(activeSpec.descKey);
  }
}

/** 应用一键场景预设并同步持久化全部关联控件 */
export function applyScenePreset(presetKey: string, { silent = false }: { silent?: boolean } = {}): void {
  const resolvedKey: ScenePreset =
    presetKey === 'solo' || presetKey === 'heavy' ? presetKey : 'standard';
  const spec = SCENE_PRESET_SPECS[resolvedKey];

  appState.config.scenePreset = resolvedKey;
  appState.enableSupervisor = spec.enableSupervisor;
  appState.config.enableSupervisor = spec.enableSupervisor;
  syncSupervisorToggleUI();

  const setChecked = (id: string, val: boolean): void => {
    const el = getInputEl(id);
    if (el) el.checked = Boolean(val);
  };
  const setVal = (id: string, val: string | number): void => {
    const el = getSelectEl(id) || getInputEl(id);
    if (el) el.value = String(val);
  };

  setChecked('chkBlueprintDebate', spec.enableBlueprintDebate);
  setChecked('chkFinalDebate', spec.enableFinalDebate);
  setChecked('chkRequireUserApproval', spec.requireUserApproval);
  setVal('milestoneModeSelect', spec.milestoneMode);
  setVal('targetMilestonesSelect', spec.targetMilestones);
  setChecked('chkPauseBetweenMilestones', spec.pauseBetweenMilestones);
  setVal('maxIterationsSelect', spec.maxIterations);
  if (spec.maxRelayBatons !== undefined) {
    setVal('maxRelayBatonsSelect', spec.maxRelayBatons);
    appState.config.maxRelayBatons = spec.maxRelayBatons;
  }

  appState.config.enableBlueprintDebate = spec.enableBlueprintDebate;
  appState.config.enableFinalDebate = spec.enableFinalDebate;
  appState.config.requireUserApproval = spec.requireUserApproval;
  appState.config.milestoneMode = spec.milestoneMode;
  appState.config.targetMilestones = spec.targetMilestones;
  appState.config.pauseBetweenMilestones = spec.pauseBetweenMilestones;
  appState.config.maxIterations = spec.maxIterations;

  syncScenePresetUI();
  updateStatsCards();
  saveConfigToStorage();

  if (!silent) {
    showToast(i18n.t('toast.presetApplied', { name: i18n.t(spec.labelKey) }), 'info');
  }
}

export function updatePipelineStep(step: string): void {
  appState.currentStep = step;
  const layers = {
    user: getEl('pyrLayerUser'),
    arch: getEl('pyrLayerArch'),
    debate: getEl('pyrLayerDebate'),
    sup: getEl('pyrLayerSup'),
    ant: getEl('pyrLayerAnt')
  };
  const badges = {
    user: getEl('pyrUserBadge'),
    arch: getEl('pyrArchBadge'),
    debate: getEl('pyrDebateBadge'),
    sup: getEl('pyrSupBadge'),
    ant: getEl('pyrAntBadge')
  };

  Object.values(layers).forEach(el => {
    if (!el) return;
    el.classList.remove(
      'ring-2',
      'ring-amber-400',
      'ring-violet-400',
      'ring-sky-400',
      'ring-emerald-400',
      'bg-violet-950/40',
      'bg-sky-950/40',
      'bg-emerald-950/40',
      'bg-amber-950/40'
    );
  });

  if (step === 'architect') {
    layers.arch?.classList.add('ring-2', 'ring-violet-400', 'bg-violet-950/40');
    if (badges.arch) badges.arch.textContent = i18n.t('pyramid.stepArch');
  } else if (step === 'debate') {
    layers.debate?.classList.add('ring-2', 'ring-amber-400', 'bg-amber-950/40');
    layers.arch?.classList.add('ring-2', 'ring-violet-400', 'bg-violet-950/40');
    if (badges.debate) badges.debate.textContent = i18n.t('pyramid.stepDebateRev');
    if (badges.arch) badges.arch.textContent = i18n.t('pyramid.stepDebatePm');
  } else if (step === 'supervisors_split') {
    layers.sup?.classList.add('ring-2', 'ring-sky-400', 'bg-sky-950/40');
    if (badges.arch) badges.arch.textContent = i18n.t('pyramid.stepDispatched');
    if (badges.debate) badges.debate.textContent = i18n.t('pyramid.stepConsensusDone');
    if (badges.sup) badges.sup.textContent = i18n.t('pyramid.stepSplit');
  } else if (step === 'ants') {
    layers.ant?.classList.add('ring-2', 'ring-emerald-400', 'bg-emerald-950/40');
    if (badges.arch) badges.arch.textContent = i18n.t('pyramid.stepDispatched');
    if (badges.ant) badges.ant.textContent = i18n.t('pyramid.stepAnts');
  } else if (step === 'supervisors') {
    layers.sup?.classList.add('ring-2', 'ring-sky-400', 'bg-sky-950/40');
    if (badges.ant) badges.ant.textContent = i18n.t('pyramid.stepSubmitted');
    if (badges.sup) badges.sup.textContent = i18n.t('pyramid.stepSupCheck');
  } else if (step === 'qa') {
    layers.arch?.classList.add('ring-2', 'ring-violet-400', 'bg-violet-950/40');
    if (badges.sup) {
      badges.sup.textContent = appState.enableSupervisor
        ? i18n.t('pyramid.stepSupPassed')
        : i18n.t('pyramid.stepSupSkipped');
    }
    if (badges.arch) badges.arch.textContent = i18n.t('pyramid.stepQa');
  } else if (step === 'delivered') {
    layers.user?.classList.add('ring-2', 'ring-amber-400', 'bg-amber-950/40');
    if (badges.arch) badges.arch.textContent = i18n.t('pyramid.stepQaPassed');
    if (badges.debate) badges.debate.textContent = i18n.t('pyramid.stepRevDone');
    if (badges.ant) badges.ant.textContent = i18n.t('pyramid.stepAllDone');
    if (badges.user) badges.user.textContent = i18n.t('pyramid.stepDelivered');
  } else {
    if (badges.user) badges.user.textContent = i18n.t('pyramid.clientBadge');
    if (badges.arch) badges.arch.textContent = i18n.t('pyramid.pmBadge');
    if (badges.debate) badges.debate.textContent = i18n.t('pyramid.debateBadge');
    if (badges.sup) {
      badges.sup.textContent = appState.enableSupervisor ? i18n.t('pyramid.supBadge') : i18n.t('pyramid.stepClosed');
    }
    if (badges.ant) badges.ant.textContent = i18n.t('pyramid.antBadge');
  }
  syncSupervisorToggleUI();
}

export function updateStatsCards(): void {
  const orch = appState.orchestrator;
  const maxIter = getSelectEl('maxIterationsSelect')?.value || '3';
  const totalMs = Array.isArray(orch?.roadmap?.milestones) ? orch.roadmap.milestones.length : 0;
  const curMs = totalMs > 0 ? Math.min(totalMs, (orch?.currentMilestoneIndex || 0) + 1) : 0;
  const statIterEl = getEl('statIteration');
  if (statIterEl) {
    statIterEl.textContent = orch
      ? totalMs > 0
        ? `M${curMs}/${totalMs} · R${orch.iteration || 0}`
        : `${orch.iteration} / ${orch.maxIterations}`
      : `0 / ${maxIter}`;
  }

  let doneTasks = 0;
  let totalTasks = 0;
  if (orch) {
    totalTasks = orch.taskRecords.size;
    for (const r of orch.taskRecords.values()) {
      if (r.status === 'approved' || r.status === 'submitted') doneTasks++;
    }
  }
  const statProgressEl = getEl('statTasksProgress');
  if (statProgressEl) statProgressEl.textContent = `${doneTasks} / ${totalTasks}`;
  const statRelayEl = getEl('statRelayCount');
  if (statRelayEl) {
    statRelayEl.textContent = i18n.t('console.relayPatchValue', {
      relays: orch ? orch.totalRelays : 0,
      patches: orch ? orch.totalPatchesApplied : 0
    });
  }
  const statHandoverEl = getEl('statHandoverCount');
  if (statHandoverEl) {
    statHandoverEl.textContent = i18n.t('console.handoverValue', {
      count: appState.pool ? appState.pool.handoverCount : 0
    });
  }
  const statQaEl = getEl('statQaScore');
  if (statQaEl) {
    statQaEl.textContent = orch?.latestQaReport
      ? i18n.t('console.scoreValue', { score: orch.latestQaReport.score })
      : '--';
  }

  const delivCount = orch ? orch.deliverables.size : 0;
  const delivCountEl = getEl('deliverableTabCount');
  if (delivCountEl) delivCountEl.textContent = String(delivCount);

  const debateCountEl = getEl('debateTabCount');
  if (debateCountEl) {
    const hist = Array.isArray(orch?.debateHistory) ? orch.debateHistory : [];
    const hasLiveExtra =
      appState.activeDebateLedger && !hist.some(h => h.id === appState.activeDebateLedger?.id);
    debateCountEl.textContent = String(hist.length + (hasLiveExtra ? 1 : 0));
  }

  const btnAccept = getButtonEl('btnUserAccept');
  if (btnAccept) btnAccept.disabled = delivCount === 0;
  const btnRework = getButtonEl('btnUserRework');
  if (btnRework) btnRework.disabled = !orch || !orch.blueprint || appState.running;
  const btnExportZip = getButtonEl('btnExportZip');
  if (btnExportZip) btnExportZip.disabled = delivCount === 0;
  const auditMenuBtn = getButtonEl('btnExportAuditMenu');
  if (auditMenuBtn) auditMenuBtn.disabled = delivCount === 0;

  const qaBadge = getEl('qaVerdictBadge');
  if (!qaBadge) return;
  if (orch?.userAcceptedEarly) {
    qaBadge.className =
      'text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
    qaBadge.textContent = i18n.t('status.qaUserAccepted');
  } else if (orch?.latestQaReport) {
    if (orch.latestQaReport.accepted) {
      qaBadge.className =
        'text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
      qaBadge.textContent = i18n.t('status.qaPmAccepted', { score: orch.latestQaReport.score });
    } else {
      qaBadge.className =
        'text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40';
      qaBadge.textContent = i18n.t('status.qaPmPatching', {
        iter: orch.latestQaReport.iteration,
        score: orch.latestQaReport.score
      });
    }
  } else {
    qaBadge.className = 'hidden';
  }
}

export function renderDepartmentBoard(): void {
  const panel = getEl('panelBoard');
  if (!panel) return;
  const activePenaltyEl =
    document.activeElement && document.activeElement.id === 'bossPenaltyReasonInput'
      ? (document.activeElement as HTMLInputElement)
      : null;
  const existingPenaltyEl =
    activePenaltyEl || (panel.querySelector('#bossPenaltyReasonInput') as HTMLInputElement | null);
  const savedPenaltyState = existingPenaltyEl
    ? {
        value: existingPenaltyEl.value || '',
        focused: Boolean(activePenaltyEl),
        selStart: activePenaltyEl?.selectionStart ?? null,
        selEnd: activePenaltyEl?.selectionEnd ?? null
      }
    : null;
  const restorePenaltyInputState = (): void => {
    if (!savedPenaltyState) return;
    const nextInp = panel.querySelector('#bossPenaltyReasonInput') as HTMLInputElement | null;
    if (!nextInp) return;
    if (savedPenaltyState.value) {
      nextInp.value = savedPenaltyState.value;
    }
    if (savedPenaltyState.focused) {
      nextInp.focus();
      if (savedPenaltyState.selStart !== null && savedPenaltyState.selEnd !== null) {
        try {
          nextInp.setSelectionRange(savedPenaltyState.selStart, savedPenaltyState.selEnd);
        } catch {
          // 忽略选区恢复异常
        }
      }
    }
  };

  const orch = appState.orchestrator;
  if (!orch || (!orch.blueprint && !orch.roadmap)) {
    panel.innerHTML = `
      <div class="h-full flex flex-col items-center justify-center text-center text-slate-500 py-14">
        <div class="text-4xl mb-3 opacity-60">🐜</div>
        <p class="text-sm text-slate-300 font-medium">${escapeHtml(i18n.t('tabs.boardEmptyTitle'))}</p>
        <p class="text-xs text-slate-500 mt-1.5 max-w-md leading-relaxed">${escapeHtml(
          i18n.t('tabs.boardEmptyDesc')
        )}</p>
      </div>
    `;
    return;
  }

  const roadmap = orch.roadmap;
  const frozenSet = orch.frozenFiles instanceof Set ? orch.frozenFiles : new Set<string>();
  const regResults = Array.isArray(orch.latestIframeProbe?.regressionResults)
    ? orch.latestIframeProbe.regressionResults
    : [];
  const regTotal = regResults.length > 0 ? regResults.length : (orch.regressionAssertions || []).length;
  const regPass = regResults.length > 0 ? regResults.filter(r => r.pass).length : regTotal;

  const roadmapStripHtml =
    roadmap && Array.isArray(roadmap.milestones) && roadmap.milestones.length > 0
      ? `
        <div class="p-3 rounded-xl bg-slate-950/90 border border-emerald-500/35 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span class="font-bold text-emerald-200">${escapeHtml(i18n.t('board.roadmapTitle'))}</span>
            <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span class="px-2 py-0.5 rounded-full bg-cyan-950/80 text-cyan-200 border border-cyan-500/40 whitespace-nowrap">${escapeHtml(
                i18n.t('board.roadmapFrozenCount', { count: frozenSet.size })
              )}</span>
              <span class="px-2 py-0.5 rounded-full bg-emerald-950/80 text-emerald-200 border border-emerald-500/40 whitespace-nowrap">${escapeHtml(
                regResults.length > 0
                  ? i18n.t('board.roadmapRegPassed', { pass: regPass, total: regTotal })
                  : i18n.t('board.roadmapRegCount', { count: regTotal })
              )}</span>
            </div>
          </div>
          <div class="flex items-stretch gap-1.5 overflow-x-auto pb-1">
            ${roadmap.milestones
              .map((m, idx) => {
                const isDone = m.status === 'completed';
                const isRun = m.status === 'running' || (!isDone && idx === orch.currentMilestoneIndex);
                const tone = isDone
                  ? 'bg-emerald-950/40 border-emerald-500/45 text-emerald-100'
                  : isRun
                  ? 'bg-amber-950/35 border-amber-400/60 text-amber-100'
                  : 'bg-slate-900/75 border-slate-800 text-slate-400';
                const badgeTxt = isDone
                  ? i18n.t('board.msStatusCompleted')
                  : isRun
                  ? i18n.t('board.msStatusRunning')
                  : i18n.t('board.msStatusPending');
                return `
                  <div class="px-2.5 py-1.5 rounded-lg border ${tone} shrink-0 max-w-[220px] space-y-0.5">
                    <div class="flex items-center justify-between gap-2 text-[10px] font-bold">
                      <span class="code-font">${escapeHtml(m.id || `M${idx + 1}`)}</span>
                      <span class="whitespace-nowrap">${escapeHtml(badgeTxt)}</span>
                    </div>
                    <div class="text-[11px] font-medium truncate" title="${escapeHtml(m.title)}">${escapeHtml(
                  m.title
                )}</div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `
      : '';

  const dopamineCardHtml = ((): string => {
    if (!orch.expDopamine || !orch.dopamineLedger) return '';
    const ghost = orch.dopamineLedger.evaluateAgainstGhostRival();
    const teamScore = Math.round(ghost.teamScore ?? orch.dopamineLedger.teamScore ?? 100);
    const ghostTarget = Math.round(ghost.ghostTarget ?? 82);
    const pct = Math.max(0, Math.min(100, teamScore));
    const targetPct = Math.max(0, Math.min(100, ghostTarget));
    const gene = orch.activeStrategyGene;
    const geneName = i18n.isEnglish() ? gene.strategyId || 'steady_engineering' : gene.strategyLabel || '稳健工程';
    const geneTemp = Number.isFinite(Number(gene.temperature)) ? Number(gene.temperature) : 0.2;
    const tombCount = Array.isArray(orch.dopamineLedger.tombstones) ? orch.dopamineLedger.tombstones.length : 0;
    const beatTone = teamScore >= ghostTarget ? 'text-emerald-300' : 'text-amber-300';
    const adaptiveOn = orch.dopamineLedger?.config?.adaptiveMath !== false;
    const tel = adaptiveOn ? orch.dopamineLedger?.lastAdaptiveTelemetry : null;
    const adaptiveBadgeHtml =
      tel && typeof tel === 'object'
        ? `<span class="px-2 py-0.5 rounded-full bg-cyan-950/80 text-cyan-200 border border-cyan-500/40 code-font">${escapeHtml(
            i18n.t('board.kpiAdaptiveTag', {
              c: (Number.isFinite(Number(tel.ucbC)) ? Number(tel.ucbC) : 0.7).toFixed(2),
              a: (Number.isFinite(Number(tel.emaAlpha)) ? Number(tel.emaAlpha) : 0.3).toFixed(2),
              pm: Math.round((Number.isFinite(Number(tel.mutationRate)) ? Number(tel.mutationRate) : 0.2) * 100)
            })
          )}</span>`
        : '';
    return `
      <div class="p-3 rounded-xl bg-gradient-to-r from-amber-950/35 via-slate-950 to-fuchsia-950/25 border border-amber-500/40 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span class="font-bold text-amber-200">${escapeHtml(i18n.t('board.kpiTitle'))}</span>
          <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span class="px-2 py-0.5 rounded-full bg-indigo-950/80 text-indigo-200 border border-indigo-500/40">${escapeHtml(
              i18n.t('board.kpiGeneTag', { gene: geneName, temp: geneTemp })
            )}</span>
            ${adaptiveBadgeHtml}
            <span class="px-2 py-0.5 rounded-full bg-rose-950/70 text-rose-200 border border-rose-500/40">${escapeHtml(
              i18n.t('board.kpiTombstonesTag', { count: tombCount })
            )}</span>
          </div>
        </div>
        <div class="space-y-1">
          <div class="flex items-center justify-between text-[10px]">
            <span class="font-bold ${beatTone}">${escapeHtml(i18n.t('board.kpiTeamScore', { score: teamScore }))}</span>
            <span class="text-slate-400">${escapeHtml(i18n.t('board.kpiGhostTarget', { target: ghostTarget }))}</span>
          </div>
          <div class="relative w-full h-2 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
            <div class="h-full transition-all duration-300 ${
              teamScore >= ghostTarget
                ? 'bg-gradient-to-r from-emerald-500 to-amber-400'
                : 'bg-gradient-to-r from-rose-500 to-amber-500'
            }" style="width: ${pct}%"></div>
            <div class="absolute top-0 bottom-0 w-0.5 bg-white/80" style="left: ${targetPct}%" title="Ghost Target ${ghostTarget}"></div>
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" id="btnBossQuickBonus" class="px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 border border-emerald-500/45 transition">${escapeHtml(
              i18n.t('board.bossBtnBonus')
            )}</button>
            <button type="button" id="btnBossTogglePenalty" class="px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-rose-950/70 hover:bg-rose-900 text-rose-200 border border-rose-600/45 transition">${escapeHtml(
              i18n.t('board.bossBtnPenalty')
            )}</button>
          </div>
        </div>
        <div id="bossPenaltyRow" class="${
          appState.bossPenaltyFormOpen ? 'flex' : 'hidden'
        } flex-col sm:flex-row items-stretch sm:items-center gap-1.5 pt-1">
          <input type="text" id="bossPenaltyReasonInput" placeholder="${escapeHtml(
            i18n.t('board.bossPenaltyPlaceholder')
          )}" class="flex-1 min-w-0 bg-slate-900 border border-rose-500/40 focus:border-rose-400 focus:outline-none rounded-lg px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500" />
          <button type="button" id="btnBossSubmitPenalty" class="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-semibold whitespace-nowrap shrink-0">${escapeHtml(
            i18n.t('board.bossPenaltyConfirm')
          )}</button>
        </div>
      </div>
    `;
  })();

  const bindBossKpiHandlers = (): void => {
    panel.querySelector('#btnBossQuickBonus')?.addEventListener('click', () => {
      const step = 20;
      const bonusReason = i18n.isEnglish() ? 'Executive quick bonus' : '老板实时点赞激励';
      orch.applyBossRewardOrPenalty({ delta: step, reason: bonusReason });
      hubHooks
        .captureCollectiveMemorySignal({
          source: 'boss_bonus',
          polarity: 'prefer',
          text: i18n.isEnglish()
            ? 'Client praised current execution style and deliverable quality'
            : '老板实时点赞肯定当前阶段的执行风格与交付质量',
          contextTag: orch.blueprint?.projectTitle || ''
        })
        .catch(() => {});
      showToast(i18n.t('toast.bossBonusOk', { delta: step }), 'success');
      renderDepartmentBoard();
    });
    panel.querySelector('#btnBossTogglePenalty')?.addEventListener('click', () => {
      appState.bossPenaltyFormOpen = !appState.bossPenaltyFormOpen;
      renderDepartmentBoard();
      if (appState.bossPenaltyFormOpen) {
        (panel.querySelector('#bossPenaltyReasonInput') as HTMLInputElement | null)?.focus();
      }
    });
    const submitPenalty = (): void => {
      const inp = panel.querySelector('#bossPenaltyReasonInput') as HTMLInputElement | null;
      const reason = (inp?.value || '').trim();
      if (!reason) {
        showToast(i18n.t('toast.bossNeedReason'), 'warning');
        inp?.focus();
        return;
      }
      const step = -Math.abs(Number(appState.config.devRewManualPenalty) || 25);
      const res = orch.applyBossRewardOrPenalty({ delta: step, reason });
      hubHooks
        .captureCollectiveMemorySignal({
          source: 'boss_penalty',
          polarity: 'avoid',
          text: reason,
          contextTag: orch.blueprint?.projectTitle || ''
        })
        .catch(() => {});
      appState.bossPenaltyFormOpen = false;
      showToast(
        res?.fused || orch.pendingFuseReset
          ? i18n.t('toast.bossPenaltyFused')
          : i18n.t('toast.bossPenaltyOk', { delta: step }),
        'warning'
      );
      renderDepartmentBoard();
    };
    panel.querySelector('#btnBossSubmitPenalty')?.addEventListener('click', submitPenalty);
    panel.querySelector('#bossPenaltyReasonInput')?.addEventListener('keydown', e => {
      const ke = e as KeyboardEvent;
      if (ke.key === 'Enter' && !ke.isComposing) {
        ke.preventDefault();
        submitPenalty();
      }
    });
  };

  const bp = orch.blueprint;
  if (!bp) {
    panel.innerHTML = roadmapStripHtml + dopamineCardHtml;
    bindBossKpiHandlers();
    restorePenaltyInputState();
    return;
  }

  const statusBadgeMap: Record<string, string> = {
    queued: `<span class="px-2 py-0.5 rounded text-[10px] bg-slate-800 text-slate-400">${escapeHtml(
      i18n.t('status.queued')
    )}</span>`,
    running: `<span class="px-2 py-0.5 rounded text-[10px] bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 animate-pulse">${escapeHtml(
      i18n.t('status.running')
    )}</span>`,
    relaying: `<span class="px-2 py-0.5 rounded text-[10px] bg-amber-500/25 text-amber-200 border border-amber-400/60 animate-pulse">${escapeHtml(
      i18n.t('status.relaying')
    )}</span>`,
    reworking: `<span class="px-2 py-0.5 rounded text-[10px] bg-violet-500/20 text-violet-300 border border-violet-500/40 animate-pulse">${escapeHtml(
      i18n.t('status.reworking')
    )}</span>`,
    submitted: `<span class="px-2 py-0.5 rounded text-[10px] bg-sky-500/15 text-sky-300 border border-sky-500/30">${escapeHtml(
      i18n.t('status.submitted')
    )}</span>`,
    approved: `<span class="px-2 py-0.5 rounded text-[10px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">${escapeHtml(
      i18n.t('status.approved')
    )}</span>`
  };

  const deptsHtml = bp.departments
    .map(dept => {
      const dState = orch.departmentStates.get(dept.id);
      const supPill =
        dState?.supervisorStatus === 'checking'
          ? `<span class="text-[11px] px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/40 animate-pulse">${escapeHtml(
              i18n.t('status.supChecking')
            )}</span>`
          : dState?.supervisorStatus === 'approved'
          ? `<span class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">${escapeHtml(
              i18n.t('status.supApproved', { name: dState.supervisorNode || i18n.t('board.supVerifiedFallback') })
            )}</span>`
          : `<span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">${escapeHtml(
              i18n.t('status.supPending')
            )}</span>`;

      const routeTag =
        dept.complexity === 'simple'
          ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">${escapeHtml(
              i18n.t('status.routeSimple')
            )}</span>`
          : dState?.routedViaSupervisor
          ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 whitespace-nowrap">${escapeHtml(
              i18n.t('status.routeComplex')
            )}</span>`
          : `<span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 whitespace-nowrap">${escapeHtml(
              i18n.t('status.routeNoSup')
            )}</span>`;

      const tasksHtml = (dept.tasks || [])
        .map(t => {
          const rec = orch.taskRecords.get(t.id);
          if (!rec) return '';
          const relayCount = Math.max(0, (rec.relayTrace?.length || 1) - 1);
          const patchCount = (rec.patchHistory || []).length;
          const nodeChain = (rec.assignedNodes || []).map(n => n.nodeName).join(' ➔ ');
          const isFrozen = frozenSet.has(rec.filePath);
          return `
            <div class="p-3 rounded-xl bg-slate-950/90 border border-slate-800 hover:border-amber-500/40 transition flex flex-col gap-2">
              <div class="flex items-start justify-between gap-2">
                <span class="text-xs font-semibold text-white leading-snug break-words flex-1 min-w-0">${escapeHtml(
                  rec.title
                )}</span>
                <div class="flex flex-wrap items-center justify-end gap-1 shrink-0">
                  ${
                    isFrozen
                      ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-cyan-950/80 text-cyan-200 border border-cyan-500/40 whitespace-nowrap">${escapeHtml(
                          i18n.t('board.frozenBadge')
                        )}</span>`
                      : ''
                  }
                  ${
                    relayCount > 0
                      ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 whitespace-nowrap">${escapeHtml(
                          i18n.t('board.relayBatonsTag', { count: relayCount + 1 })
                        )}</span>`
                      : ''
                  }
                  ${
                    patchCount > 0
                      ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-violet-500/25 text-violet-200 border border-violet-500/40 whitespace-nowrap">${escapeHtml(
                          i18n.t('board.patchCountTag', { count: patchCount })
                        )}</span>`
                      : ''
                  }
                  ${statusBadgeMap[rec.status] || ''}
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <code class="text-[11px] px-2 py-0.5 rounded bg-slate-900 text-indigo-300 border border-slate-800 code-font break-all max-w-full">📄 ${escapeHtml(
                  rec.filePath
                )}</code>
                ${
                  rec.dependsOn && rec.dependsOn.length > 0
                    ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-indigo-950/70 text-indigo-300 border border-indigo-500/30">${escapeHtml(
                        i18n.t('board.dependsOnTag', { deps: rec.dependsOn.join(', ') })
                      )}</span>`
                    : ''
                }
              </div>
              <p class="text-[11px] text-slate-400 leading-relaxed break-words">
                <span class="text-slate-500">${escapeHtml(i18n.t('board.instructionLabel'))}</span>${escapeHtml(
            rec.antInstruction
          )}
              </p>
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 pt-2 border-t border-slate-800/70 text-[10px]">
                <span class="text-slate-400 break-words leading-snug">
                  ${
                    nodeChain
                      ? escapeHtml(i18n.t('board.handledBy', { chain: nodeChain }))
                      : escapeHtml(i18n.t('board.waitingAssign'))
                  }
                </span>
                <button type="button" data-inspect-task="${escapeHtml(
                  rec.id
                )}" class="btn-inspect-task text-amber-300 hover:text-amber-200 font-medium underline self-start sm:self-auto shrink-0">
                  ${escapeHtml(i18n.t('board.btnInspect'))}
                </button>
              </div>
            </div>
          `;
        })
        .join('');

      return `
        <div class="rounded-2xl border border-slate-800 bg-slate-900/70 overflow-hidden">
          <div class="px-3.5 py-2.5 bg-slate-950/90 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-xs font-bold text-white break-words">🏢 ${escapeHtml(dept.name)}</span>
                ${routeTag}
              </div>
              <p class="text-[11px] text-slate-400 leading-snug break-words">${escapeHtml(dept.supervisorGoal)}</p>
            </div>
            <div class="shrink-0">${
              dState?.supervisorStatus === 'bypassed'
                ? `<span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">${escapeHtml(
                    i18n.t('status.supBypassed')
                  )}</span>`
                : supPill
            }</div>
          </div>
          <div class="p-3 space-y-2.5">${tasksHtml}</div>
          ${
            dState?.supervisorReport
              ? `<div class="px-3.5 py-2 bg-sky-950/25 border-t border-slate-800 text-[11px] text-sky-200 leading-snug break-words">${escapeHtml(
                  i18n.t('board.qaFeedback', { text: dState.supervisorReport })
                )}</div>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  panel.innerHTML = `
    ${roadmapStripHtml}
    ${dopamineCardHtml}
    <div class="p-3.5 rounded-xl bg-gradient-to-r from-violet-950/40 via-slate-950 to-amber-950/20 border border-violet-500/30">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-xs font-bold text-violet-200 leading-snug break-words">${escapeHtml(
          i18n.t('board.pmPlanTitle', { title: bp.projectTitle })
        )}</span>
        <span class="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-300 border border-violet-500/30 shrink-0">${escapeHtml(
          i18n.t('board.deptCountTag', { count: bp.departments.length })
        )}</span>
      </div>
      <p class="text-xs text-slate-300 mt-1.5 leading-relaxed break-words">${escapeHtml(bp.architectureSummary)}</p>
    </div>
    ${deptsHtml}
  `;

  bindBossKpiHandlers();
  restorePenaltyInputState();
  panel.querySelectorAll('.btn-inspect-task').forEach(btn => {
    btn.addEventListener('click', () => {
      const tid = btn.getAttribute('data-inspect-task');
      if (tid) openTaskInspector(tid);
    });
  });
}

/** 渲染无记忆共识讨论板（按蓝图/终审阶段卡片化展示议题、答辩、复议、甲方协商答疑纪要与浓缩指令单） */
export function renderDebatePanel(): void {
  const panel = getEl('panelDebate');
  if (!panel) return;
  const orch = appState.orchestrator;
  const history: DebateLedgerData[] = Array.isArray(orch?.debateHistory) ? [...orch.debateHistory] : [];
  if (appState.activeDebateLedger && !history.some(h => h.id === appState.activeDebateLedger?.id)) {
    history.push(appState.activeDebateLedger);
  }

  if (history.length === 0) {
    panel.innerHTML = `
      <div class="h-full flex flex-col items-center justify-center text-center text-slate-500 py-14">
        <div class="text-4xl mb-3 opacity-60">⚖️</div>
        <p class="text-sm text-slate-300 font-medium">${escapeHtml(i18n.t('tabs.debateEmptyTitle'))}</p>
        <p class="text-xs text-slate-500 mt-1.5 max-w-md leading-relaxed">${escapeHtml(
          i18n.t('tabs.debateEmptyDesc')
        )}</p>
      </div>
    `;
    return;
  }

  const pmPosBadge = (pos: string): string => {
    if (pos === 'accept') {
      return `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">${escapeHtml(
        i18n.t('debate.posAccept')
      )}</span>`;
    }
    if (pos === 'rebut') {
      return `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40">${escapeHtml(
        i18n.t('debate.posRebut')
      )}</span>`;
    }
    if (pos === 'amend') {
      return `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-200 border border-amber-500/40">${escapeHtml(
        i18n.t('debate.posAmend')
      )}</span>`;
    }
    return `<span class="px-1.5 py-0.5 rounded text-[10px] bg-slate-800 text-slate-400">${escapeHtml(
      i18n.t('debate.posPending')
    )}</span>`;
  };

  const finalStatusBadge = (status: string): string => {
    if (status === 'consensus_adopt') {
      return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 whitespace-nowrap">${escapeHtml(
        i18n.t('debate.statusAdopt')
      )}</span>`;
    }
    if (status === 'consensus_reject') {
      return `<span class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-800 text-slate-400 border border-slate-700 whitespace-nowrap">${escapeHtml(
        i18n.t('debate.statusReject')
      )}</span>`;
    }
    if (status === 'user_decide') {
      return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/25 text-amber-200 border border-amber-400/60 whitespace-nowrap">${escapeHtml(
        i18n.t('debate.statusUserDecide')
      )}</span>`;
    }
    return `<span class="px-2 py-0.5 rounded-full text-[10px] bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 whitespace-nowrap">${escapeHtml(
      i18n.t('debate.statusPending')
    )}</span>`;
  };

  const consultTargetMap: Record<string, string> = {
    pm: i18n.t('debate.consultTargetPm'),
    reviewer: i18n.t('debate.consultTargetReviewer'),
    both: i18n.t('debate.consultTargetBoth')
  };

  panel.innerHTML = history
    .slice()
    .reverse()
    .map(ledger => {
      const isBp = ledger.stage === 'blueprint';
      const stageLabel = isBp ? i18n.t('debate.stageBlueprint') : i18n.t('debate.stageFinal');
      const modeBadge =
        ledger.mode === 'co_create'
          ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/20 text-indigo-200 border border-indigo-500/40">${escapeHtml(
              i18n.t('debate.modeCoCreate')
            )}</span>`
          : `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-200 border border-amber-500/40">${escapeHtml(
              i18n.t('debate.modeCritiqueOnly')
            )}</span>`;

      const redlinesHtml =
        Array.isArray(ledger.redlines) && ledger.redlines.length > 0
          ? `
            <div class="px-3.5 py-2 bg-rose-950/25 border-b border-slate-800 text-[11px] text-rose-200/95 space-y-1">
              <div class="font-semibold text-rose-300">${escapeHtml(
                i18n.t('debate.redlinesActive', { count: ledger.redlines.length })
              )}</div>
              <ul class="list-disc list-inside space-y-0.5 text-[10px] text-rose-100/85">
                ${ledger.redlines.map(r => `<li class="break-words">${escapeHtml(r)}</li>`).join('')}
              </ul>
            </div>
          `
          : '';

      const itemsHtml =
        Array.isArray(ledger.items) && ledger.items.length > 0
          ? ledger.items
              .map(item => {
                const sourceTag =
                  item.source === 'user'
                    ? `<span class="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-200 border border-amber-500/40">${escapeHtml(
                        i18n.t('debate.sourceUser')
                      )}</span>`
                    : `<span class="px-1.5 py-0.5 rounded text-[10px] bg-slate-800 text-amber-300 border border-slate-700">⚖️ ${escapeHtml(
                        ledger.reviewerNode || i18n.t('debate.reviewerFallback')
                      )}</span>`;
                const verdictText =
                  item.reviewerVerdict === 'insist'
                    ? i18n.t('debate.reconsiderInsist')
                    : i18n.t('debate.reconsiderAgree');
                const verdictHtml = item.reviewerVerdict
                  ? `
                    <div class="mt-1.5 pt-1.5 border-t border-slate-800/80 flex flex-wrap items-start gap-1.5 text-[11px]">
                      <span class="shrink-0 font-semibold ${
                        item.reviewerVerdict === 'insist' ? 'text-amber-300' : 'text-sky-300'
                      }">
                        ${escapeHtml(i18n.t('debate.reconsiderLabel', { verdict: verdictText }))}
                      </span>
                      <span class="text-slate-300 break-words flex-1 min-w-0">${escapeHtml(
                        item.reviewerFollowup || i18n.t('debate.confirmedFallback')
                      )}</span>
                    </div>
                  `
                  : '';

                return `
                  <div class="p-3 rounded-xl bg-slate-950/90 border ${
                    item.finalStatus === 'user_decide'
                      ? 'border-amber-400/70'
                      : item.finalStatus === 'consensus_adopt'
                      ? 'border-emerald-500/35'
                      : 'border-slate-800'
                  } space-y-2">
                    <div class="flex flex-wrap items-center justify-between gap-1.5">
                      <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span class="code-font text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-700">${escapeHtml(
                          item.id
                        )}</span>
                        ${sourceTag}
                        <span class="px-1.5 py-0.5 rounded text-[10px] bg-violet-950/60 text-violet-200 border border-violet-500/30">${escapeHtml(
                          item.category || i18n.t('debate.defaultCategory')
                        )}</span>
                        ${
                          item.targetFile
                            ? `<code class="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-indigo-300 border border-slate-800 code-font break-all">${escapeHtml(
                                item.targetFile
                              )}</code>`
                            : ''
                        }
                      </div>
                      ${finalStatusBadge(item.finalStatus)}
                    </div>
                    <p class="text-xs text-slate-100 leading-relaxed break-words">${escapeHtml(item.proposal)}</p>
                    <div class="p-2 rounded-lg bg-slate-900/90 border border-slate-800/90 text-[11px] space-y-1">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="font-semibold text-violet-200">${escapeHtml(
                          i18n.t('debate.pmLabel', {
                            name: ledger.pmNode || i18n.t('debate.pmDebatingFallback')
                          })
                        )}</span>
                        ${pmPosBadge(item.pmPosition)}
                      </div>
                      ${
                        item.pmRationale
                          ? `<p class="text-slate-300 leading-relaxed break-words">${escapeHtml(item.pmRationale)}</p>`
                          : ''
                      }
                      ${verdictHtml}
                    </div>
                  </div>
                `;
              })
              .join('')
          : `<div class="text-center text-xs text-slate-500 py-4">${escapeHtml(i18n.t('debate.noIssues'))}</div>`;

      const consultations = Array.isArray(ledger.consultations) ? ledger.consultations : [];
      const consultationsHtml =
        consultations.length > 0
          ? `
            <details class="mx-3 mb-3 rounded-xl bg-cyan-950/20 border border-cyan-500/35 p-2.5 text-xs">
              <summary class="cursor-pointer select-none font-semibold text-cyan-200 flex items-center justify-between gap-2">
                <span>${escapeHtml(i18n.t('debate.consultRecordTitle', { count: consultations.length }))}</span>
                <span class="text-[10px] text-cyan-300/80 shrink-0">${escapeHtml(
                  i18n.t('debate.directiveToggle')
                )}</span>
              </summary>
              <div class="mt-2.5 space-y-2.5">
                ${consultations
                  .map(c => {
                    const targetKey = String(c.target || 'pm');
                    const targetBadge = consultTargetMap[targetKey] || consultTargetMap.pm;
                    const rawAnswers = Array.isArray(c.answers)
                      ? (c.answers as Array<Record<string, unknown>>)
                      : [];
                    const answersHtml = rawAnswers
                      .map(ans => {
                        const isPm = ans.role === 'pm';
                        const roleLabel = isPm
                          ? i18n.t('consultation.pmAnswerLabel')
                          : i18n.t('consultation.reviewerAnswerLabel');
                        const cardTone = isPm
                          ? 'bg-violet-950/25 border-violet-500/30 text-violet-200'
                          : 'bg-amber-950/25 border-amber-500/30 text-amber-200';
                        return `
                          <div class="p-2 rounded-lg border ${cardTone} space-y-1 text-[11px]">
                            <div class="flex flex-wrap items-center gap-1.5 font-semibold">
                              <span>${escapeHtml(roleLabel)}</span>
                              ${
                                ans.nodeName
                                  ? `<span class="text-[10px] opacity-80">(${escapeHtml(ans.nodeName)})</span>`
                                  : ''
                              }
                            </div>
                            <p class="text-slate-200 leading-relaxed whitespace-pre-wrap break-words">${escapeHtml(
                              ans.content || ''
                            )}</p>
                          </div>
                        `;
                      })
                      .join('');
                    const suggestedList = (
                      Array.isArray(c.suggestedItems) ? (c.suggestedItems as Array<Record<string, unknown>>) : []
                    ).filter(s => s && s.proposal);
                    const suggestedHtml =
                      suggestedList.length > 0
                        ? `
                          <div class="space-y-1 pt-1">
                            ${suggestedList
                              .map(
                                sug => `
                                  <div class="p-2 rounded-lg bg-emerald-950/35 border border-emerald-500/40 text-[11px] flex flex-wrap items-center gap-1.5">
                                    <span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-semibold text-[10px] shrink-0">${escapeHtml(
                                      i18n.t('debate.consultSuggestedTag')
                                    )}</span>
                                    ${
                                      sug.targetFile
                                        ? `<code class="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-indigo-300 border border-slate-800 code-font break-all">${escapeHtml(
                                            sug.targetFile
                                          )}</code>`
                                        : ''
                                    }
                                    <span class="text-emerald-100 break-words flex-1 min-w-0">${escapeHtml(
                                      sug.proposal
                                    )}</span>
                                  </div>
                                `
                              )
                              .join('')}
                          </div>
                        `
                        : '';
                    return `
                      <div class="p-2.5 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2">
                        <div class="p-2 rounded-lg bg-cyan-950/35 border border-cyan-500/30 space-y-1">
                          <div class="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                            <div class="flex flex-wrap items-center gap-1.5">
                              <span class="font-semibold text-cyan-200">${escapeHtml(
                                i18n.t('consultation.clientLabel')
                              )}</span>
                              ${
                                c.id
                                  ? `<span class="code-font px-1 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-700">${escapeHtml(
                                      c.id
                                    )}</span>`
                                  : ''
                              }
                              <span class="px-1.5 py-0.5 rounded bg-slate-900 text-cyan-300 border border-cyan-500/30">${escapeHtml(
                                targetBadge
                              )}</span>
                            </div>
                            ${c.time ? `<span class="text-slate-400 code-font">${escapeHtml(c.time)}</span>` : ''}
                          </div>
                          <p class="text-xs text-slate-100 leading-relaxed break-words">${escapeHtml(
                            c.question || ''
                          )}</p>
                        </div>
                        <div class="space-y-1.5">${answersHtml}</div>
                        ${suggestedHtml}
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </details>
          `
          : '';

      const directiveHtml = ledger.consensusDirective
        ? `
          <details open class="mx-3 mb-3 rounded-xl bg-emerald-950/25 border border-emerald-500/40 p-2.5 text-xs">
            <summary class="cursor-pointer select-none font-semibold text-emerald-200 flex items-center justify-between gap-2">
              <span>${escapeHtml(i18n.t('debate.directiveTitle'))}</span>
              <span class="text-[10px] text-emerald-300/80 shrink-0">${escapeHtml(
                i18n.t('debate.directiveToggle')
              )}</span>
            </summary>
            <pre class="mt-2 p-2.5 rounded-lg bg-slate-950/90 border border-emerald-900/60 code-font text-[11px] text-emerald-100 whitespace-pre-wrap break-words max-h-48 overflow-auto leading-relaxed">${escapeHtml(
              ledger.consensusDirective
            )}</pre>
          </details>
        `
        : `
          <div class="mx-3 mb-3 px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-[11px] text-slate-400">
            ${escapeHtml(i18n.t('debate.noDirective'))}
          </div>
        `;

      return `
        <div class="rounded-2xl border border-slate-800 bg-slate-900/75 overflow-hidden">
          <div class="px-3.5 py-2.5 bg-slate-950/95 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <span class="text-xs font-bold text-white">${escapeHtml(stageLabel)}</span>
              ${modeBadge}
            </div>
            <span class="text-[10px] text-slate-400 whitespace-nowrap">
              ${escapeHtml(
                i18n.t('debate.roundMeta', {
                  round: ledger.round || 0,
                  maxRounds: ledger.maxRounds || 2,
                  count: (ledger.items || []).length
                })
              )}
            </span>
          </div>
          ${redlinesHtml}
          <div class="p-3 space-y-2.5">${itemsHtml}</div>
          ${consultationsHtml}
          ${directiveHtml}
        </div>
      `;
    })
    .join('');
}

export function renderRelayLogs(): void {
  const el = getEl('relayLogStream');
  if (!el) return;
  const filtered = appState.logs.filter(item => appState.logFilter === 'all' || item.category === appState.logFilter);
  el.innerHTML = '';

  if (filtered.length === 0) {
    el.innerHTML = `<div class="log-empty-placeholder py-12 text-center text-slate-500 font-sans">${escapeHtml(
      i18n.t('tabs.relayEmpty')
    )}</div>`;
    return;
  }

  const frag = document.createDocumentFragment();
  filtered.forEach(log => frag.appendChild(createLogRowElement(log)));
  el.appendChild(frag);
}

export function renderDeliverablesPanel(): void {
  const orch = appState.orchestrator;
  const tabsEl = getEl('deliverableFileTabs');
  const editorEl = getTextareaEl('deliverableCodeEditor');
  const emptyEl = getEl('deliverableEmptyState');
  const actionsEl = getEl('deliverableActions');
  const advEngEl = getEl('deliverableAdvancedEngineering');
  const qaBox = getEl('architectQaReportBox');
  const tasteBar = getEl('deliverableTasteFeedbackBar');
  if (!tabsEl || !editorEl || !emptyEl || !actionsEl || !qaBox) return;

  if (!orch || orch.deliverables.size === 0) {
    tabsEl.innerHTML = `<span class="text-xs text-slate-500">${escapeHtml(i18n.t('deliverables.emptyTabs'))}</span>`;
    editorEl.classList.add('hidden');
    editorEl.dataset.boundPath = '';
    actionsEl.classList.add('hidden');
    actionsEl.classList.remove('flex');
    advEngEl?.classList.add('hidden');
    tasteBar?.classList.add('hidden');
    emptyEl.textContent = i18n.t('deliverables.emptyState');
    emptyEl.classList.remove('hidden');
    qaBox.classList.add('hidden');
    return;
  }

  if (orch.latestQaReport) {
    const qa = orch.latestQaReport;
    qaBox.classList.remove('hidden');
    qaBox.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
        <span class="font-bold text-violet-200 break-words">${escapeHtml(
          i18n.t('deliverables.qaReportTitle', { iter: qa.iteration, node: qa.nodeName })
        )}</span>
        <span class="px-2 py-0.5 rounded-full font-bold shrink-0 ${
          qa.accepted ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
        }">
          ${escapeHtml(
            qa.accepted
              ? i18n.t('deliverables.qaPassed', { score: qa.score })
              : i18n.t('deliverables.qaPatching', { score: qa.score })
          )}
        </span>
      </div>
      <p class="text-slate-300 leading-relaxed break-words">${escapeHtml(qa.summary)}</p>
    `;
  } else {
    qaBox.classList.add('hidden');
  }

  const paths = Array.from(orch.deliverables.keys());
  if (!appState.selectedDeliverablePath || !orch.deliverables.has(appState.selectedDeliverablePath)) {
    appState.selectedDeliverablePath = paths[0];
  }

  tabsEl.innerHTML = paths
    .map(p => {
      const info = orch.deliverables.get(p);
      const isSel = p === appState.selectedDeliverablePath;
      return `
        <button data-deliv-path="${escapeHtml(p)}" class="deliv-tab-btn px-2.5 py-1.5 rounded-lg text-xs code-font transition border flex items-center gap-1.5 shrink-0 ${
          isSel
            ? 'bg-amber-500/20 text-amber-200 border-amber-500/50 font-semibold'
            : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
        }">
          <span>📄 ${escapeHtml(p)}</span>
          ${
            info && info.relayCount > 0
              ? `<span class="text-[10px] px-1 rounded bg-amber-500/25 text-amber-300">🔁×${info.relayCount + 1}</span>`
              : ''
          }
          ${
            info && info.patchCount > 0
              ? `<span class="text-[10px] px-1 rounded bg-violet-500/25 text-violet-200">🩹×${info.patchCount}</span>`
              : ''
          }
        </button>
      `;
    })
    .join('');

  tabsEl.querySelectorAll('.deliv-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      appState.selectedDeliverablePath = btn.getAttribute('data-deliv-path');
      renderDeliverablesPanel();
    });
  });

  const currentDeliv = appState.selectedDeliverablePath
    ? orch.deliverables.get(appState.selectedDeliverablePath)
    : undefined;
  emptyEl.classList.add('hidden');
  editorEl.classList.remove('hidden');
  actionsEl.classList.remove('hidden');
  actionsEl.classList.add('flex');
  advEngEl?.classList.remove('hidden');
  tasteBar?.classList.remove('hidden');
  if (
    currentDeliv &&
    appState.selectedDeliverablePath &&
    (editorEl.dataset.boundPath !== appState.selectedDeliverablePath || document.activeElement !== editorEl)
  ) {
    editorEl.value = currentDeliv.content;
    editorEl.dataset.boundPath = appState.selectedDeliverablePath;
  }
}

/** 查看普通员工无记忆工单、补丁替换记录与接力轨迹 */
export function openTaskInspector(taskId: string): void {
  const rec = appState.orchestrator?.taskRecords.get(taskId);
  if (!rec) return;

  const patchList = rec.patchHistory || [];
  const titleEl = getEl('inspectorTitle');
  const subtitleEl = getEl('inspectorSubtitle');
  const bodyEl = getEl('inspectorBody');
  if (titleEl) titleEl.textContent = `🔍 ${rec.title} (${rec.filePath})`;
  if (subtitleEl) {
    subtitleEl.textContent = i18n.t('modals.inspectorSubtitle', {
      dept: rec.deptName,
      relays: rec.relayTrace.length || 0,
      patches: patchList.length
    });
  }

  const patchHtml =
    patchList.length > 0
      ? patchList
          .map((p, idx) => {
            const headers = PrecisionPatchApplier.extractHeaders(p.appliedDetails);
            const headerBadges =
              headers.length > 0
                ? `<div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                    ${headers
                      .map(
                        h =>
                          `<code class="px-2 py-0.5 rounded bg-cyan-950/70 text-cyan-200 border border-cyan-500/40 code-font text-[10px] break-all">${escapeHtml(
                            h
                          )}</code>`
                      )
                      .join('')}
                  </div>`
                : '';
            const unifiedText = p.unifiedDiff || '';
            const unifiedDetails = unifiedText
              ? `<details class="pt-1">
                  <summary class="cursor-pointer text-[10px] text-cyan-300 hover:text-cyan-200 select-none">${escapeHtml(
                    i18n.t('modals.inspectorViewUnified')
                  )}</summary>
                  <pre class="mt-1 p-2 rounded-lg bg-slate-950 border border-cyan-900/50 code-font text-[10px] text-cyan-100 whitespace-pre-wrap break-words max-h-36 overflow-auto">${escapeHtml(
                    unifiedText
                  )}</pre>
                </details>`
              : '';
            return `
          <div class="p-2.5 rounded-xl bg-violet-950/25 border border-violet-500/40 space-y-1.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-semibold text-violet-200 break-words">${escapeHtml(
                i18n.t('modals.inspectorPatchHeader', {
                  idx: idx + 1,
                  role: p.authorRole || '',
                  name: p.authorName || ''
                })
              )}</span>
              <span class="text-[10px] text-emerald-300 break-words">${escapeHtml(p.modeDesc || '')}</span>
            </div>
            ${headerBadges}
            <div class="text-[11px] text-slate-300 break-words">${escapeHtml(
              i18n.t('modals.inspectorPatchReason', { reason: p.reason || '' })
            )}</div>
            <pre class="p-2 rounded-lg bg-slate-950 border border-slate-800 code-font text-[10px] text-amber-200 whitespace-pre-wrap break-words max-h-36 overflow-auto">${escapeHtml(
              p.patchText || ''
            )}</pre>
            ${unifiedDetails}
          </div>
        `;
          })
          .join('')
      : `<div class="text-slate-500">${escapeHtml(i18n.t('modals.inspectorNoPatch'))}</div>`;

  const traceHtml =
    rec.relayTrace && rec.relayTrace.length > 0
      ? rec.relayTrace
          .map(
            t => `
          <div class="p-2.5 rounded-xl bg-slate-950 border ${
            t.detectedContSymbol ? 'border-amber-500/50' : 'border-slate-800'
          } space-y-1">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-semibold text-white break-words">${escapeHtml(
                i18n.t('modals.inspectorBatonTitle', { baton: t.baton, name: t.nodeName })
              )} <span class="text-indigo-300 break-all">(${escapeHtml(t.model)})</span></span>
              <span class="text-[11px] ${t.detectedContSymbol ? 'text-amber-300 font-semibold' : 'text-emerald-300'}">
                ${escapeHtml(
                  t.detectedContSymbol
                    ? i18n.t('modals.inspectorBatonCont')
                    : t.detectedDoneSymbol
                    ? i18n.t('modals.inspectorBatonDone')
                    : i18n.t('modals.inspectorBatonFinish')
                )} (${escapeHtml(i18n.t('modals.inspectorChars', { count: t.chars }))})
              </span>
            </div>
            <div class="text-[10px] text-slate-400 code-font break-all">${escapeHtml(
              i18n.t('modals.inspectorTailAnchor', { preview: t.tailPreview })
            )}</div>
          </div>
        `
          )
          .join('')
      : `<div class="text-slate-500">${escapeHtml(i18n.t('modals.inspectorNoRelay'))}</div>`;

  if (bodyEl) {
    bodyEl.innerHTML = `
      <div>
        <div class="font-semibold text-violet-300 mb-1.5">${escapeHtml(i18n.t('modals.inspectorPatchSection'))}</div>
        <div class="space-y-2">${patchHtml}</div>
      </div>
      <div>
        <div class="font-semibold text-amber-300 mb-1.5">${escapeHtml(i18n.t('modals.inspectorRelaySection'))}</div>
        <div class="space-y-2">${traceHtml}</div>
      </div>
      <div>
        <div class="font-semibold text-emerald-300 mb-1.5">${escapeHtml(
          i18n.t('modals.inspectorPromptSection')
        )}</div>
        <pre class="p-3 rounded-xl bg-slate-950 border border-slate-800 code-font text-[11px] text-slate-300 whitespace-pre-wrap break-words max-h-44 overflow-auto">${escapeHtml(
          rec.isolatedPrompt || i18n.t('modals.inspectorNoPrompt')
        )}</pre>
      </div>
      <div>
        <div class="font-semibold text-indigo-300 mb-1.5">${escapeHtml(i18n.t('modals.inspectorOutputSection'))}</div>
        <pre class="p-3 rounded-xl bg-slate-950 border border-slate-800 code-font text-[11px] text-slate-200 whitespace-pre-wrap break-words max-h-60 overflow-auto">${escapeHtml(
          rec.output || i18n.t('modals.inspectorEmptyOutput')
        )}</pre>
      </div>
    `;
  }

  setModalVisible('inspectorModal', true);
}

/* ----------------------------------------------------------------------------
 * 6. API 池、自定义模型白名单与排班设置弹窗渲染
 * ---------------------------------------------------------------------------- */

export const expandedMemberModelPickers = new Set<string>();

/** 按成员接口端点严格隔离官方单厂商模型目录 */
export function getCatalogGroupsForNode(node: Pick<ApiNodeRuntime, 'endpoint'> | null | undefined): {
  groups: readonly ModelCatalogGroup[];
  isSingleProvider: boolean;
  host: string;
} {
  const ep = String(node?.endpoint || '').toLowerCase();
  const host = ShiftSchedulerPool.extractEndpointHost(ep);
  const matchOfficialGroup = (groupName: string): boolean | null => {
    const g = String(groupName || '').toLowerCase();
    if (host.includes('deepseek.com')) return g.includes('deepseek');
    if (host.includes('generativelanguage.googleapis.com')) return g.includes('gemini');
    if (host.includes('anthropic.com')) return g.includes('claude');
    if (host.includes('openai.com')) return g.includes('openai');
    if (host.includes('dashscope.aliyuncs.com')) return g.includes('qwen');
    if (host.includes('siliconflow.cn')) return g.includes('siliconflow');
    if (host.includes('openrouter.ai')) return g.includes('openrouter');
    return null;
  };

  const matched = MODEL_CATALOG.filter(grp => matchOfficialGroup(grp.group) === true);
  if (matched.length > 0) {
    return { groups: matched, isSingleProvider: true, host };
  }
  return { groups: MODEL_CATALOG, isSingleProvider: false, host };
}

/** 一键打开并平滑定位到「允许自动分配的大模型版本范围全局设置」 */
export function focusGlobalModelScopeSection(): void {
  const modal = getEl('apiPoolModal');
  if (modal && modal.classList.contains('hidden')) {
    openApiPoolModal();
  }
  const catalogDetails = getDetailsEl('whitelistCatalogDetails');
  if (catalogDetails) catalogDetails.open = true;
  const section = getEl('globalModelScopeSection');
  if (section) {
    section.scrollIntoView({ behavior: 'smooth', block: 'center' });
    section.classList.add('ring-2', 'ring-amber-400');
    setTimeout(() => section.classList.remove('ring-2', 'ring-amber-400'), 1800);
  }
  showToast(i18n.t('toast.selectModelPrompt'), 'info');
}

/** 从主界面一键打开成员管理弹窗并展开该成员的内联「选择允许使用的模型」面板 */
export function openMemberModelPickerInModal(nodeId: string): void {
  if (nodeId) expandedMemberModelPickers.add(nodeId);
  openApiPoolModal();
  const rawId = String(nodeId || '');
  const escapedId =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(rawId)
      : rawId.replace(/["\\]/g, '\\$&');
  const card = document.querySelector(`[data-member-card="${escapedId}"]`);
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('ring-2', 'ring-amber-400');
    setTimeout(() => card.classList.remove('ring-2', 'ring-amber-400'), 1800);
  }
}

export function syncModelPolicyToPool(): void {
  const policy = {
    enforceModelWhitelist: appState.config.enforceModelWhitelist,
    allowedModels: appState.config.allowedModels
  };
  appState.realPool?.setModelPolicy(policy);
  appState.simPool?.setModelPolicy(policy);
  renderModelWhitelistPanel();
  renderLiveShiftPool();
  const apiPoolModal = getEl('apiPoolModal');
  if (apiPoolModal && !apiPoolModal.classList.contains('hidden')) {
    renderModalApiNodes();
  }
  saveConfigToStorage();
}

export function toggleAllowedModelId(modelId: string | null): void {
  const clean = String(modelId || '').trim();
  if (!clean) return;
  const norm = ShiftSchedulerPool.normalizeModelId(clean);
  const list = Array.isArray(appState.config.allowedModels) ? [...appState.config.allowedModels] : [];
  const existsIdx = list.findIndex(m => ShiftSchedulerPool.normalizeModelId(m) === norm);
  if (existsIdx >= 0) {
    list.splice(existsIdx, 1);
  } else {
    list.push(clean);
  }
  appState.config.allowedModels = list;
  syncModelPolicyToPool();
}

export function renderModelWhitelistPanel(): void {
  const chk = getInputEl('chkEnforceModelWhitelist');
  const badge = getEl('whitelistStatusBadge');
  const activeBox = getEl('allowedModelsActiveList');
  const catalogBox = getEl('allowedModelsCatalogPicker');
  if (!activeBox || !catalogBox) return;

  const enforced = Boolean(appState.config.enforceModelWhitelist);
  const list = Array.isArray(appState.config.allowedModels) ? appState.config.allowedModels : [];
  const allowedSet = new Set(list.map(m => ShiftSchedulerPool.normalizeModelId(m)));

  if (chk) chk.checked = enforced;
  if (badge) {
    badge.textContent = enforced
      ? i18n.t('modals.whitelistStatusOn', { count: list.length })
      : i18n.t('modals.whitelistStatusOff');
    badge.className = enforced
      ? 'text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 whitespace-nowrap'
      : 'text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 whitespace-nowrap';
  }

  const powerShort: Record<number, string> = {
    3: i18n.t('pool.powerHigh'),
    2: i18n.t('pool.powerMid'),
    1: i18n.t('pool.powerLow')
  };

  if (list.length === 0) {
    activeBox.innerHTML = `<span class="text-[11px] text-slate-500 leading-snug">${escapeHtml(
      i18n.t('modals.whitelistEmpty')
    )}</span>`;
  } else {
    activeBox.innerHTML = list
      .map(m => {
        const pwr = ShiftSchedulerPool.estimateModelPower(m);
        return `
          <span class="inline-flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-lg bg-emerald-950/60 border border-emerald-500/45 text-[11px] text-emerald-100 max-w-full">
            <span class="code-font break-all min-w-0 leading-snug">${escapeHtml(m)}</span>
            <span class="text-[9px] px-1.5 py-0.5 rounded bg-slate-900 text-indigo-300 whitespace-nowrap shrink-0">${escapeHtml(
              powerShort[pwr] || ''
            )}</span>
            <button type="button" data-remove-allowed="${escapeHtml(
              m
            )}" class="text-slate-400 hover:text-rose-300 font-bold leading-none px-0.5 shrink-0">✕</button>
          </span>
        `;
      })
      .join('');
  }

  const seenCatalogIds = new Set<string>();
  catalogBox.innerHTML = MODEL_CATALOG.map(grp => {
    const filteredModels = (grp.models || []).filter(item => {
      const normId = ShiftSchedulerPool.normalizeModelId(item?.id);
      if (!normId || normId === 'auto' || seenCatalogIds.has(normId)) return false;
      seenCatalogIds.add(normId);
      return true;
    });
    if (filteredModels.length === 0) return '';
    const chips = filteredModels
      .map(item => {
        const on = allowedSet.has(ShiftSchedulerPool.normalizeModelId(item.id));
        return `
          <button
            type="button"
            data-toggle-catalog-model="${escapeHtml(item.id)}"
            class="px-2 py-1 rounded-lg text-[11px] transition border inline-flex items-center gap-1 max-w-full text-left ${
              on
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/60 font-semibold'
                : 'bg-slate-950 text-slate-400 hover:text-slate-200 border-slate-800'
            }"
          >
            <span class="shrink-0">${on ? '✓' : '+'}</span>
            <span class="code-font break-all min-w-0">${escapeHtml(item.id)}</span>
            ${
              item.tag
                ? `<span class="text-[9px] px-1 py-0.5 rounded bg-slate-900 text-amber-300 whitespace-nowrap shrink-0">${escapeHtml(
                    item.tag
                  )}</span>`
                : ''
            }
          </button>
        `;
      })
      .join('');
    return `
      <div class="space-y-1">
        <div class="text-[10px] font-semibold text-slate-400">${escapeHtml(grp.group)}</div>
        <div class="flex flex-wrap gap-1.5">${chips}</div>
      </div>
    `;
  })
    .filter(Boolean)
    .join('');

  activeBox.querySelectorAll('[data-remove-allowed]').forEach(btn => {
    btn.addEventListener('click', () => toggleAllowedModelId(btn.getAttribute('data-remove-allowed')));
  });
  catalogBox.querySelectorAll('[data-toggle-catalog-model]').forEach(btn => {
    btn.addEventListener('click', () => toggleAllowedModelId(btn.getAttribute('data-toggle-catalog-model')));
  });
}

export function renderModalApiNodes(): void {
  const container = getEl('modalApiNodesContainer');
  const countTitle = getEl('modalMemberCountTitle');
  const simHintEl = getEl('modalSimRosterHint');
  const realPool = appState.realPool;
  if (!container || !realPool) return;

  if (simHintEl) {
    simHintEl.classList.toggle('hidden', !appState.isSimulation);
  }
  if (countTitle) {
    const enabledCnt = realPool.nodes.filter(n => n.enabled).length;
    countTitle.textContent = i18n.t('modals.rosterTitle', { total: realPool.nodes.length, enabled: enabledCnt });
  }

  if (realPool.nodes.length === 0) {
    container.innerHTML = `
      <div class="p-4 rounded-xl bg-slate-950/80 border border-dashed border-slate-700 text-center text-[11px] text-slate-400 leading-relaxed">
        ${escapeHtml(i18n.t('modals.rosterEmptyReal'))}
      </div>
    `;
    return;
  }

  const powerText: Record<number, string> = {
    3: i18n.t('pool.powerHigh'),
    2: i18n.t('pool.powerMid'),
    1: i18n.t('pool.powerLow')
  };

  container.innerHTML = realPool.nodes
    .map(node => {
      const pwr = realPool.estimateNodePower(node);
      const hasArch = node.roles.includes('architect');
      const hasRev = node.roles.includes('reviewer');
      const hasSup = node.roles.includes('supervisor');
      const hasAnt = node.roles.includes('ant');
      const isAllowed = realPool.isNodeAllowedByModelPolicy(node);
      const isPickerOpen = expandedMemberModelPickers.has(node.id);
      const nodeModelSet = new Set(
        ShiftSchedulerPool.parseNodeModelList(node.model).map(m => ShiftSchedulerPool.normalizeModelId(m))
      );
      const { groups: pickerGroups, isSingleProvider, host: nodeHost } = getCatalogGroupsForNode(node);
      const isLocalNode = ShiftSchedulerPool.isLocalEndpoint(node.endpoint);
      const keyBadgeClass = node.apiKey ? 'text-emerald-400' : isLocalNode ? 'text-cyan-300' : 'text-amber-400';
      const keyBadgeText = node.apiKey
        ? i18n.t('pool.keyConfigured')
        : isLocalNode
        ? i18n.t('pool.keyLocalFree')
        : i18n.t('pool.keyMissing');

      const pickerGroupsHtml = isPickerOpen
        ? pickerGroups
            .map(grp => {
              const seenGroupIds = new Set<string>();
              const uniqueModels = (grp.models || []).filter(item => {
                const normId = ShiftSchedulerPool.normalizeModelId(item?.id);
                if (!normId || seenGroupIds.has(normId)) return false;
                seenGroupIds.add(normId);
                return true;
              });
              const chips = uniqueModels
                .map(item => {
                  const selected = nodeModelSet.has(ShiftSchedulerPool.normalizeModelId(item.id));
                  return `
                    <button
                      type="button"
                      data-pick-member-node="${escapeHtml(node.id)}"
                      data-pick-member-model="${escapeHtml(item.id)}"
                      class="px-2 py-1 rounded-lg text-[10px] transition border inline-flex items-center gap-1 max-w-full text-left ${
                        selected
                          ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/60 font-semibold'
                          : 'bg-slate-900 text-slate-400 hover:text-slate-200 border-slate-800'
                      }"
                    >
                      <span class="shrink-0">${selected ? '✓' : '+'}</span>
                      <span class="code-font break-all min-w-0">${escapeHtml(item.id)}</span>
                      ${
                        item.tag
                          ? `<span class="text-[9px] px-1 rounded bg-slate-950 text-amber-300 whitespace-nowrap shrink-0">${escapeHtml(
                              item.tag
                            )}</span>`
                          : ''
                      }
                    </button>
                  `;
                })
                .join('');
              return `
                <div class="space-y-1">
                  <div class="text-[10px] font-semibold text-slate-400">${escapeHtml(grp.group)}</div>
                  <div class="flex flex-wrap gap-1.5">${chips}</div>
                </div>
              `;
            })
            .join('')
        : '';

      return `
      <div data-member-card="${escapeHtml(node.id)}" class="p-3 rounded-xl bg-slate-950 border ${
        !isAllowed ? 'border-amber-500/50' : 'border-slate-800'
      } space-y-2.5 transition">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div class="min-w-0 flex-1 space-y-2">
            <div class="flex flex-wrap items-center gap-2">
              <label class="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" data-toggle-node="${escapeHtml(node.id)}" ${
        node.enabled ? 'checked' : ''
      } class="accent-amber-500" />
                <span class="font-semibold text-white">${escapeHtml(node.name)}</span>
              </label>
              <span class="px-1.5 py-0.5 rounded text-[10px] bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">${escapeHtml(
                powerText[pwr] || i18n.t('pool.powerAuto')
              )}</span>
              ${
                nodeHost
                  ? `<span class="px-1.5 py-0.5 rounded text-[10px] bg-slate-900 text-slate-400 border border-slate-800 code-font break-all">${escapeHtml(
                      nodeHost
                    )}</span>`
                  : ''
              }
              <span class="${keyBadgeClass} text-[10px]">${escapeHtml(keyBadgeText)}</span>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <input
                type="text"
                data-model-node="${escapeHtml(node.id)}"
                value="${escapeHtml(node.model)}"
                class="bg-slate-900 border border-slate-700 focus:border-amber-500 focus:outline-none rounded-md px-2 py-1 text-[11px] code-font text-violet-200 min-w-[140px] max-w-full flex-1"
              />
              <button
                type="button"
                data-toggle-member-picker="${escapeHtml(node.id)}"
                class="px-2.5 py-1 rounded-lg text-[11px] font-medium border transition whitespace-nowrap shrink-0 ${
                  !isAllowed
                    ? 'bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border-amber-400/60'
                    : isPickerOpen
                    ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
                    : 'bg-slate-900 hover:bg-slate-800 text-cyan-200 border-cyan-500/40'
                }"
              >${escapeHtml(
                !isAllowed ? i18n.t('modals.btnPickMemberModelsBlocked') : i18n.t('modals.btnPickMemberModels')
              )}</button>
            </div>
            <div class="flex flex-wrap items-center gap-2.5 text-[11px]">
              <span class="text-slate-500">${escapeHtml(i18n.t('modals.allowedRolesLabel'))}</span>
              <label class="inline-flex items-center gap-1 text-violet-300 cursor-pointer">
                <input type="checkbox" data-role-node="${escapeHtml(node.id)}" data-role-key="architect" ${
        hasArch ? 'checked' : ''
      } class="accent-violet-500" />
                <span>${escapeHtml(i18n.t('roles.architect'))}</span>
              </label>
              <label class="inline-flex items-center gap-1 text-amber-300 cursor-pointer">
                <input type="checkbox" data-role-node="${escapeHtml(node.id)}" data-role-key="reviewer" ${
        hasRev ? 'checked' : ''
      } class="accent-amber-500" />
                <span>${escapeHtml(i18n.t('roles.reviewer'))}</span>
              </label>
              <label class="inline-flex items-center gap-1 text-sky-300 cursor-pointer">
                <input type="checkbox" data-role-node="${escapeHtml(node.id)}" data-role-key="supervisor" ${
        hasSup ? 'checked' : ''
      } class="accent-sky-500" />
                <span>${escapeHtml(i18n.t('roles.supervisor'))}</span>
              </label>
              <label class="inline-flex items-center gap-1 text-emerald-300 cursor-pointer">
                <input type="checkbox" data-role-node="${escapeHtml(node.id)}" data-role-key="ant" ${
        hasAnt ? 'checked' : ''
      } class="accent-emerald-500" />
                <span>${escapeHtml(i18n.t('roles.ant'))}</span>
              </label>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" data-test-node="${escapeHtml(
              node.id
            )}" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 transition">${escapeHtml(
        i18n.t('modals.btnTestNode')
      )}</button>
            <button type="button" data-del-node="${escapeHtml(
              node.id
            )}" class="px-2.5 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/50 transition">${escapeHtml(
        i18n.t('modals.btnRemoveNode')
      )}</button>
          </div>
        </div>
        ${
          isPickerOpen
            ? `<div class="p-2.5 rounded-xl bg-slate-900/90 border border-cyan-500/35 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                  <span class="text-cyan-200 font-medium leading-snug">${escapeHtml(
                    isSingleProvider
                      ? i18n.t('modals.memberPickerFilteredHint', { host: nodeHost })
                      : i18n.t('modals.memberPickerTitle')
                  )}</span>
                  <button type="button" data-open-model-scope="1" class="px-2 py-0.5 rounded bg-emerald-950/80 hover:bg-emerald-900 text-emerald-200 border border-emerald-500/40 whitespace-nowrap shrink-0">${escapeHtml(
                    i18n.t('modals.memberPickerGlobalBtn')
                  )}</button>
                </div>
                <div class="space-y-2 max-h-56 overflow-y-auto pr-0.5">${pickerGroupsHtml}</div>
              </div>`
            : ''
        }
      </div>
    `;
    })
    .join('');

  container.querySelectorAll('[data-open-model-scope]').forEach(btn => {
    btn.addEventListener('click', focusGlobalModelScopeSection);
  });

  container.querySelectorAll('[data-toggle-member-picker]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-toggle-member-picker');
      if (!id) return;
      if (expandedMemberModelPickers.has(id)) {
        expandedMemberModelPickers.delete(id);
      } else {
        expandedMemberModelPickers.add(id);
      }
      renderModalApiNodes();
    });
  });

  container.querySelectorAll('[data-pick-member-node]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nodeId = btn.getAttribute('data-pick-member-node');
      const modelId = btn.getAttribute('data-pick-member-model');
      const n = realPool.nodes.find(x => x.id === nodeId);
      if (!n || !modelId) return;

      const current = ShiftSchedulerPool.parseNodeModelList(n.model);
      const norm = ShiftSchedulerPool.normalizeModelId(modelId);
      const existsIdx = current.findIndex(m => ShiftSchedulerPool.normalizeModelId(m) === norm);

      if (existsIdx >= 0) {
        if (current.length <= 1) {
          showToast(i18n.t('modals.memberPickerKeepOne'), 'warning');
          return;
        }
        current.splice(existsIdx, 1);
      } else {
        current.push(modelId);
        if (appState.config.enforceModelWhitelist) {
          const allowed = Array.isArray(appState.config.allowedModels) ? [...appState.config.allowedModels] : [];
          if (!allowed.some(m => ShiftSchedulerPool.normalizeModelId(m) === norm)) {
            allowed.push(modelId);
            appState.config.allowedModels = allowed;
          }
        }
      }

      n.model = current.join(', ');
      n.activeModel = null;
      n._autoDetectedModel = null;
      syncModelPolicyToPool();
    });
  });

  container.querySelectorAll('[data-toggle-node]').forEach(el => {
    const chk = el as HTMLInputElement;
    chk.addEventListener('change', () => {
      const n = realPool.nodes.find(x => x.id === chk.getAttribute('data-toggle-node'));
      if (n) {
        n.enabled = chk.checked;
        n.status = n.enabled ? 'idle' : 'disabled';
        realPool.autoRebalanceShifts();
        renderModalApiNodes();
        renderLiveShiftPool();
        saveConfigToStorage();
      }
    });
  });

  container.querySelectorAll('[data-model-node]').forEach(el => {
    const inp = el as HTMLInputElement;
    inp.addEventListener('change', () => {
      const n = realPool.nodes.find(x => x.id === inp.getAttribute('data-model-node'));
      if (!n) return;
      const nextModel = inp.value.trim();
      if (!nextModel) {
        inp.value = n.model;
        return;
      }
      n.model = nextModel;
      n.activeModel = null;
      n._autoDetectedModel = null;
      realPool.autoRebalanceShifts();
      renderModalApiNodes();
      renderLiveShiftPool();
      saveConfigToStorage();
      showToast(i18n.t('toast.nodeModelUpdated', { name: n.name }), 'info');
    });
  });

  container.querySelectorAll('[data-role-node]').forEach(el => {
    const chk = el as HTMLInputElement;
    chk.addEventListener('change', () => {
      const id = chk.getAttribute('data-role-node');
      const rawRole = chk.getAttribute('data-role-key');
      if (rawRole !== 'architect' && rawRole !== 'reviewer' && rawRole !== 'supervisor' && rawRole !== 'ant') {
        return;
      }
      const roleKey: RoleKey = rawRole;
      const n = realPool.nodes.find(x => x.id === id);
      if (!n) return;
      if (chk.checked) {
        if (!n.roles.includes(roleKey)) n.roles.push(roleKey);
      } else {
        if (n.roles.length <= 1) {
          chk.checked = true;
          showToast(i18n.t('modals.keepOneRoleTip'), 'warning');
          return;
        }
        n.roles = n.roles.filter(r => r !== roleKey);
      }
      renderLiveShiftPool();
      saveConfigToStorage();
    });
  });

  container.querySelectorAll('[data-del-node]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-del-node');
      if (!id) return;
      expandedMemberModelPickers.delete(id);
      realPool.nodes = realPool.nodes.filter(x => x.id !== id);
      realPool.autoRebalanceShifts();
      renderModalApiNodes();
      renderLiveShiftPool();
      saveConfigToStorage();
      showToast(i18n.t('modals.memberRemoved'), 'info');
    });
  });

  container.querySelectorAll('[data-test-node]').forEach(el => {
    const btn = el as HTMLButtonElement;
    btn.addEventListener('click', async () => {
      const node = realPool.nodes.find(x => x.id === btn.getAttribute('data-test-node'));
      if (!node || !appState.relayEngine) return;
      if (!node.apiKey && !ShiftSchedulerPool.isLocalEndpoint(node.endpoint)) {
        showToast(i18n.t('modals.needKeyForTest', { name: node.name }), 'warning');
        return;
      }
      const oldTxt = btn.textContent;
      btn.disabled = true;
      btn.textContent = '⏳...';
      const pingTimeoutMs = ShiftSchedulerPool.isLocalEndpoint(node.endpoint) ? 60000 : 25000;
      const pingCtrl = new AbortController();
      const pingTimer = setTimeout(() => pingCtrl.abort(), pingTimeoutMs);
      try {
        const t0 = performance.now();
        const testModel =
          realPool.getEligibleModelsForNode(node)[0] ||
          ShiftSchedulerPool.parseNodeModelList(node.model)[0] ||
          node.model;
        const testNode: Partial<ApiNodeRuntime> = { ...node, activeModel: testModel };
        const res = await appState.relayEngine.callOpenAiCompatible(
          testNode,
          [{ role: 'user', content: 'Reply OK only' }],
          'low',
          pingCtrl.signal
        );
        if (testNode.supportsReasoningEffort === false) {
          node.supportsReasoningEffort = false;
        }
        if (testNode.supportsStreaming === false) {
          node.supportsStreaming = false;
        }
        if (testNode._autoDetectedModel) {
          node._autoDetectedModel = testNode._autoDetectedModel;
        }
        const ms = Math.round(performance.now() - t0);
        showToast(
          i18n.t('modals.pingSuccess', { name: node.name, ms, preview: res.text.trim().slice(0, 20) }),
          'success'
        );
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const msg = isAbort
          ? `连接超时 (${Math.round(pingTimeoutMs / 1000)}s)`
          : err instanceof Error
          ? err.message
          : String(err);
        showToast(i18n.t('modals.pingFailed', { name: node.name, msg }), 'error');
      } finally {
        clearTimeout(pingTimer);
        btn.disabled = false;
        btn.textContent = oldTxt;
      }
    });
  });
}

export function openApiPoolModal(): void {
  const contEl = getInputEl('cfgContSymbol');
  const doneEl = getInputEl('cfgDoneSymbol');
  const maxTokEl = getInputEl('cfgMaxTokensBaton');
  if (contEl) contEl.value = appState.config.contSymbol;
  if (doneEl) doneEl.value = appState.config.doneSymbol;
  if (maxTokEl) maxTokEl.value = String(appState.config.maxTokensPerBaton || 0);
  renderModelWhitelistPanel();
  renderModalApiNodes();
  setModalVisible('apiPoolModal', true);
}

/* ----------------------------------------------------------------------------
 * 7. 蚁巢施工实况弹窗、全局视图刷新与断点存档恢复
 * ---------------------------------------------------------------------------- */

export interface NestFeedItem {
  time: string;
  type: string;
  text: string;
}

export interface NestLiveState {
  startedAt: number;
  elapsedMs: number;
  timerHandle: ReturnType<typeof setInterval> | null;
  feedItems: NestFeedItem[];
}

export const nestLiveState: NestLiveState = {
  startedAt: 0,
  elapsedMs: 0,
  timerHandle: null,
  feedItems: []
};

export let pendingCheckpointSnapshot: SwarmCheckpointSnapshot | null = null;

export function syncNestResumeButton(): void {
  const btnResume = getButtonEl('btnNestResume');
  if (!btnResume) return;
  const canResume =
    !appState.running && appState.pausedByUser && Boolean(appState.orchestrator || pendingCheckpointSnapshot);
  btnResume.classList.toggle('hidden', !canResume);
  btnResume.disabled = !canResume;
}

export function openNestLiveModal(): void {
  setModalVisible('antNestLiveModal', true);
  syncNestResumeButton();
  renderNestFeed();
}

export function closeNestLiveModal(): void {
  setModalVisible('antNestLiveModal', false);
}

export function startNestTimer({ reset = true }: { reset?: boolean } = {}): void {
  stopNestTimer();
  const timerEl = getEl('nestLiveTimer');
  if (reset) {
    nestLiveState.elapsedMs = 0;
    if (timerEl) timerEl.textContent = '00:00';
  }
  nestLiveState.startedAt = Date.now() - nestLiveState.elapsedMs;
  nestLiveState.timerHandle = setInterval(() => {
    nestLiveState.elapsedMs = Date.now() - nestLiveState.startedAt;
    const sec = Math.floor(nestLiveState.elapsedMs / 1000);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    const el = getEl('nestLiveTimer');
    if (el) el.textContent = `${mm}:${ss}`;
  }, 500);
}

export function stopNestTimer(): void {
  if (nestLiveState.timerHandle !== null) {
    nestLiveState.elapsedMs = Math.max(0, Date.now() - nestLiveState.startedAt);
    clearInterval(nestLiveState.timerHandle);
    nestLiveState.timerHandle = null;
  }
}

export function updateNestProgress(pct: number, stageText?: string): void {
  const safePct = Math.max(0, Math.min(100, Math.round(pct)));
  const bar = getEl('nestProgressBar');
  const pctEl = getEl('nestProgressPercent');
  if (bar) bar.style.width = `${safePct}%`;
  if (pctEl) pctEl.textContent = `${safePct}%`;
  if (stageText) {
    const stageEl = getEl('nestLiveStageText');
    if (stageEl) stageEl.textContent = stageText;
  }
}

export function updateNestLane(lane: 'arch' | 'sup' | 'ant', statusText: string, detailText: string): void {
  if (lane === 'arch') {
    const s = getEl('laneArchStatus');
    const d = getEl('laneArchDetail');
    if (s) s.textContent = statusText;
    if (d) d.textContent = detailText;
  } else if (lane === 'sup') {
    const s = getEl('laneSupStatus');
    const d = getEl('laneSupDetail');
    if (s) s.textContent = statusText;
    if (d) d.textContent = detailText;
  } else if (lane === 'ant') {
    const s = getEl('laneAntStatus');
    const d = getEl('laneAntDetail');
    if (s) s.textContent = statusText;
    if (d) d.textContent = detailText;
  }
}

export function createNestFeedElement(item: NestFeedItem, isFirst = false): HTMLDivElement {
  const styleMap: Record<string, string> = {
    arch: 'text-violet-200 border-violet-500/40 bg-violet-950/30',
    ant: 'text-emerald-200 border-emerald-500/35 bg-emerald-950/20',
    relay: 'text-amber-200 border-amber-500/50 bg-amber-950/35',
    sup: 'text-sky-200 border-sky-500/35 bg-sky-950/25',
    qa: 'text-indigo-200 border-indigo-500/40 bg-indigo-950/30',
    drama:
      'text-rose-100 border-rose-400/60 bg-gradient-to-r from-rose-950/55 via-amber-950/45 to-slate-900 font-medium',
    done: 'text-emerald-100 border-emerald-400/70 bg-emerald-900/40 font-semibold'
  };
  const div = document.createElement('div');
  div.className = `nest-feed-item px-3 py-2 rounded-lg border ${
    styleMap[item.type] || 'text-slate-300 border-slate-800 bg-slate-900'
  } flex items-start gap-2 leading-relaxed`;
  div.innerHTML = `<span class="text-[10px] text-slate-400 shrink-0 mt-0.5">[${escapeHtml(
    item.time
  )}]</span><span class="text-amber-400/70 shrink-0">${
    isFirst ? '▶' : '➔'
  }</span><span class="break-words">${escapeHtml(item.text)}</span>`;
  return div;
}

export function pushNestFeed(type: string, text: string): void {
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const item: NestFeedItem = { time, type, text };
  const isFirst = nestLiveState.feedItems.length === 0;
  nestLiveState.feedItems.push(item);
  if (nestLiveState.feedItems.length > 150) nestLiveState.feedItems.shift();

  const box = getEl('nestLiveFeedContainer');
  if (!box) return;
  box.querySelector('.nest-empty-placeholder')?.remove();
  box.insertAdjacentElement('beforeend', createNestFeedElement(item, isFirst));
  while (box.children.length > 150) {
    box.firstElementChild?.remove();
  }
  box.scrollTop = box.scrollHeight;
}

export function renderNestFeed(): void {
  const box = getEl('nestLiveFeedContainer');
  if (!box) return;
  box.innerHTML = '';
  if (nestLiveState.feedItems.length === 0) {
    box.innerHTML = `<div class="nest-empty-placeholder text-slate-500 text-center py-10 font-sans">${escapeHtml(
      i18n.t('modals.liveEmpty')
    )}</div>`;
    return;
  }
  const frag = document.createDocumentFragment();
  nestLiveState.feedItems.forEach((item, i) => frag.appendChild(createNestFeedElement(item, i === 0)));
  box.appendChild(frag);
  box.scrollTop = box.scrollHeight;
}

export function setSwarmHeadline(
  key: string,
  vars: Record<string, string | number | boolean | null | undefined> = {}
): void {
  appState.headlineKey = key || 'console.idleHeadline';
  appState.headlineVars = vars || {};
  const el = getEl('swarmStatusHeadline');
  if (el) {
    el.textContent = i18n.t(appState.headlineKey, appState.headlineVars);
  }
}

export function setSwarmRunningUI(isRunning: boolean, customLabel = ''): void {
  const running = Boolean(isRunning);
  appState.running = running;

  const btnStart = getButtonEl('btnStartSwarm');
  const startLabel = getEl('btnStartLabel');
  const btnStop = getButtonEl('btnStopSwarm');
  const btnNestStop = getButtonEl('btnNestStop');
  const btnNestGoDeliv = getButtonEl('btnNestGoDeliverables');
  const btnWritePatch = getButtonEl('btnUserWritePatchForFile');

  if (btnStart) btnStart.disabled = running;
  if (btnStop) btnStop.disabled = !running;
  if (btnNestStop) btnNestStop.disabled = !running;

  if (running) {
    appState.pausedByUser = false;
    const isKnownKey = Boolean(customLabel && i18n.t(customLabel) !== customLabel);
    appState.runningLabelKey = isKnownKey ? customLabel : customLabel ? '' : 'taskCard.btnRunning';
    if (startLabel) {
      startLabel.textContent = isKnownKey ? i18n.t(customLabel) : customLabel || i18n.t('taskCard.btnRunning');
    }
    if (btnNestGoDeliv) btnNestGoDeliv.disabled = true;
    if (btnWritePatch) btnWritePatch.disabled = true;
  } else {
    appState.runningLabelKey = '';
    if (startLabel) startLabel.textContent = i18n.t('taskCard.btnStart');
    const hasDeliverables = (appState.orchestrator?.deliverables?.size ?? 0) > 0;
    if (btnNestGoDeliv) {
      btnNestGoDeliv.disabled = !hasDeliverables;
    }
    if (btnWritePatch) {
      btnWritePatch.disabled = !hasDeliverables;
    }
  }

  syncNestResumeButton();
  updateStatsCards();
}

export function refreshAllWorkspaceViews(): void {
  syncLanguageToggleButton();
  syncDimensionSelectOptions();
  syncScenePresetUI();
  syncSupervisorToggleUI();
  syncExperimentalControlsUI();
  syncDevCommentatorNodeOptions();
  updatePipelineStep(appState.currentStep);
  setSwarmHeadline(appState.headlineKey, appState.headlineVars);
  if (appState.running && appState.runningLabelKey) {
    const startLabel = getEl('btnStartLabel');
    if (startLabel) startLabel.textContent = i18n.t(appState.runningLabelKey);
  }
  renderLiveShiftPool();
  renderDepartmentBoard();
  renderDebatePanel();
  renderDeliverablesPanel();
  renderRelayLogs();
  renderNestFeed();
  renderRefFilesList();
  renderCheckpointBannerMeta();
  updateStatsCards();
  hubHooks.renderTaskBrickSelector();
  hubHooks.renderTaskMcpStatus();
  hubHooks.renderTaskMemoryStatus();
  const brickModal = getEl('brickHubModal');
  if (brickModal && !brickModal.classList.contains('hidden')) {
    hubHooks.renderBrickHubModal();
  }
  const mcpModal = getEl('mcpHubModal');
  if (mcpModal && !mcpModal.classList.contains('hidden')) {
    hubHooks.renderMcpHubModal();
  }
  const memoryModal = getEl('memoryHubModal');
  if (memoryModal && !memoryModal.classList.contains('hidden')) {
    hubHooks.renderMemoryHubModal();
  }
  const apiPoolModal = getEl('apiPoolModal');
  if (apiPoolModal && !apiPoolModal.classList.contains('hidden')) {
    renderModelWhitelistPanel();
    renderModalApiNodes();
  }
}

export function renderCheckpointBannerMeta(): void {
  if (!pendingCheckpointSnapshot || (!pendingCheckpointSnapshot.blueprint && !pendingCheckpointSnapshot.roadmap)) {
    return;
  }
  const meta = getEl('checkpointRestoreMeta');
  if (!meta) return;
  const delivs = Array.isArray(pendingCheckpointSnapshot.deliverables) ? pendingCheckpointSnapshot.deliverables : [];
  const tasks = Array.isArray(pendingCheckpointSnapshot.taskRecords) ? pendingCheckpointSnapshot.taskRecords : [];
  const locale = i18n.isEnglish() ? 'en-US' : 'zh-CN';
  const when = new Date(Number(pendingCheckpointSnapshot.savedAt) || Date.now()).toLocaleString(locale, {
    hour12: false
  });
  const bpObj = pendingCheckpointSnapshot.blueprint as { projectTitle?: string } | null | undefined;
  const rmObj = pendingCheckpointSnapshot.roadmap as { projectTitle?: string } | null | undefined;
  const snapTitle = bpObj?.projectTitle || rmObj?.projectTitle || '';
  meta.textContent = i18n.t('taskCard.checkpointMeta', {
    title: snapTitle,
    done: delivs.length,
    total: tasks.length,
    time: when
  });
}

export async function checkAndOfferCheckpointRestore(): Promise<void> {
  const snap = await stores.checkpoints.load();
  if (appState.running || !snap || (!snap.blueprint && !snap.roadmap)) return;
  pendingCheckpointSnapshot = snap;
  renderCheckpointBannerMeta();
  getEl('checkpointRestoreBanner')?.classList.remove('hidden');
}

/* ----------------------------------------------------------------------------
 * 8. 三大核心交互模态框控制器：甲方拍板台、里程碑试玩台、外挂总脑交接台
 * ---------------------------------------------------------------------------- */

export function openConsensusApprovalModal(
  ledger: DebateLedgerData,
  opts: {
    signal?: AbortSignal | null;
    consult?: ((question: string, target?: string, consultLang?: string) => Promise<Record<string, unknown>>) | null;
  } = {}
): Promise<UserApprovalDecision> {
  const signal = opts?.signal ?? null;
  const consult = typeof opts?.consult === 'function' ? opts.consult : null;
  if (signal?.aborted) {
    return Promise.reject(new DOMException('用户终止任务', 'AbortError'));
  }

  return new Promise<UserApprovalDecision>((resolve, reject) => {
    const modal = getEl('consensusApprovalModal');
    const titleEl = getEl('approvalModalTitle');
    const modeEl = getEl('approvalModeBadge');
    const roundEl = getEl('approvalRoundBadge');
    const redlinesEl = getEl('approvalRedlinesBar');
    const itemsEl = getEl('approvalLedgerItems');
    const consultStream = getEl('approvalConsultStream');
    const consultInput = getInputEl('approvalConsultInput') || getTextareaEl('approvalConsultInput');
    const consultStatus = getEl('approvalConsultStatus');
    const btnSendConsult = getButtonEl('btnSendApprovalConsult');
    const extraInput = getTextareaEl('approvalExtraInput');
    const chkRedline = getInputEl('chkApprovalAddAsRedline');
    const btnConfirm = getButtonEl('btnApprovalConfirm');
    const btnRedebate = getButtonEl('btnApprovalRedebate');
    const btnSkip = getButtonEl('btnApprovalSkip');
    const btnAbort = getButtonEl('btnApprovalAbort');

    if (!modal || !itemsEl || !extraInput || !chkRedline || !btnConfirm || !btnRedebate || !btnSkip || !btnAbort) {
      resolve({ action: 'confirm', decisions: {}, addedItems: [], addedRedlines: [] });
      return;
    }

    const targetBtns = Array.from(modal.querySelectorAll<HTMLButtonElement>('.consult-target-btn'));
    const stageLabel =
      ledger.stage === 'blueprint' ? i18n.t('approval.stageBlueprint') : i18n.t('approval.stageFinal');
    if (titleEl) titleEl.textContent = i18n.t('approval.title', { stage: stageLabel });
    if (modeEl) {
      modeEl.textContent =
        ledger.mode === 'co_create' ? i18n.t('debate.modeCoCreate') : i18n.t('debate.modeCritiqueOnly');
    }
    if (roundEl) {
      roundEl.textContent = i18n.t('approval.roundBadge', {
        round: ledger.round || 0,
        count: (ledger.items || []).length
      });
    }

    if (redlinesEl) {
      if (Array.isArray(ledger.redlines) && ledger.redlines.length > 0) {
        redlinesEl.classList.remove('hidden');
        redlinesEl.innerHTML =
          `<div class="font-semibold text-rose-300">${escapeHtml(i18n.t('approval.redlinesTitle'))}</div>` +
          ledger.redlines
            .map((r, i) => `<div class="text-[10px] text-rose-100/90 break-words">${i + 1}. ${escapeHtml(r)}</div>`)
            .join('');
      } else {
        redlinesEl.classList.add('hidden');
        redlinesEl.innerHTML = '';
      }
    }

    const posLabelMap: Record<string, string> = {
      accept: `<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">${escapeHtml(
        i18n.t('approval.pmAccept')
      )}</span>`,
      rebut: `<span class="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">${escapeHtml(
        i18n.t('approval.pmRebut')
      )}</span>`,
      amend: `<span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px]">${escapeHtml(
        i18n.t('approval.pmAmend')
      )}</span>`
    };

    if (Array.isArray(ledger.items) && ledger.items.length > 0) {
      itemsEl.innerHTML = ledger.items
        .map(item => {
          const isUserDecide = item.finalStatus === 'user_decide';
          const isAdopt = item.finalStatus === 'consensus_adopt';
          const isDropped = item.finalStatus === 'consensus_reject';
          const checkedAttr = isAdopt ? 'checked' : '';
          const borderClass = isUserDecide
            ? 'border-amber-400 bg-amber-950/25 ring-1 ring-amber-400/50'
            : isAdopt
            ? 'border-emerald-500/40 bg-slate-950/90'
            : 'border-slate-800 bg-slate-950/60 opacity-85';
          const statusTag = isUserDecide
            ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/25 text-amber-200 border border-amber-400/60 whitespace-nowrap">${escapeHtml(
                i18n.t('approval.tagUserDecide')
              )}</span>`
            : isAdopt
            ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 whitespace-nowrap">${escapeHtml(
                i18n.t('approval.tagAdopt')
              )}</span>`
            : isDropped
            ? `<span class="px-2 py-0.5 rounded-full text-[10px] bg-slate-800 text-slate-400 border border-slate-700 whitespace-nowrap">${escapeHtml(
                i18n.t('approval.tagReject')
              )}</span>`
            : `<span class="px-2 py-0.5 rounded-full text-[10px] bg-indigo-500/20 text-indigo-200 whitespace-nowrap">${escapeHtml(
                i18n.t('approval.tagPending')
              )}</span>`;

          return `
            <label class="block p-3 rounded-xl border ${borderClass} cursor-pointer transition hover:border-amber-500/60">
              <div class="flex items-start gap-2.5">
                <input type="checkbox" class="approval-item-checkbox mt-0.5 accent-amber-500 shrink-0" data-item-id="${escapeHtml(
                  item.id
                )}" data-orig-status="${escapeHtml(item.finalStatus)}" ${checkedAttr} />
                <div class="min-w-0 flex-1 space-y-1.5">
                  <div class="flex flex-wrap items-center justify-between gap-1.5">
                    <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span class="code-font text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-700">${escapeHtml(
                        item.id
                      )}</span>
                      <span class="px-1.5 py-0.5 rounded text-[10px] bg-violet-950/70 text-violet-200 border border-violet-500/30">${escapeHtml(
                        item.category || i18n.t('debate.defaultCategory')
                      )}</span>
                      ${
                        item.targetFile
                          ? `<code class="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-indigo-300 border border-slate-800 code-font break-all">${escapeHtml(
                              item.targetFile
                            )}</code>`
                          : ''
                      }
                    </div>
                    ${statusTag}
                  </div>
                  <p class="text-xs text-slate-100 leading-relaxed break-words">${escapeHtml(item.proposal)}</p>
                  <div class="text-[11px] text-slate-400 space-y-1 pt-1 border-t border-slate-800/70">
                    <div class="flex flex-wrap items-center gap-1.5">
                      ${posLabelMap[item.pmPosition] || ''}
                      <span class="text-slate-300 break-words">${escapeHtml(item.pmRationale || '')}</span>
                    </div>
                    ${
                      item.reviewerFollowup
                        ? `<div class="text-[10px] ${
                            item.reviewerVerdict === 'insist' ? 'text-amber-300' : 'text-sky-300'
                          } break-words">${escapeHtml(i18n.t('approval.reconsiderPrefix'))}${escapeHtml(
                            item.reviewerFollowup
                          )}</div>`
                        : ''
                    }
                  </div>
                </div>
              </div>
            </label>
          `;
        })
        .join('');
    } else {
      itemsEl.innerHTML = `<div class="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center text-slate-400">${escapeHtml(
        i18n.t('approval.emptyIssues')
      )}</div>`;
    }

    extraInput.value = '';
    chkRedline.checked = false;
    if (consultInput) consultInput.value = '';

    let currentTarget: 'pm' | 'reviewer' | 'both' = 'pm';
    let consulting = false;
    let settled = false;
    const adoptedProposals = new Set<string>();
    const adoptedMetaByText = new Map<string, { proposal: string; targetFile: string; category: string }>();
    const suggestionRegistry = new Map<string, { proposal: string; targetFile: string; category: string }>();
    const listenerController = new AbortController();
    const lSignal = listenerController.signal;

    const syncConsultTargetButtons = (): void => {
      targetBtns.forEach(btn => {
        const isSelected = btn.getAttribute('data-consult-target') === currentTarget;
        btn.className = isSelected
          ? 'consult-target-btn px-2 py-1 rounded-lg text-[10px] font-semibold bg-cyan-500/20 text-cyan-200 border border-cyan-400/50 transition whitespace-nowrap'
          : 'consult-target-btn px-2 py-1 rounded-lg text-[10px] font-medium bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800 transition whitespace-nowrap';
      });
    };

    const setConsultBusy = (busy: boolean): void => {
      consulting = busy;
      if (consultInput) consultInput.disabled = busy;
      if (btnSendConsult) btnSendConsult.disabled = busy;
      if (consultStatus) consultStatus.classList.toggle('hidden', !busy);
    };

    const renderConsultStream = (): void => {
      if (!consultStream) return;
      suggestionRegistry.clear();
      const list = Array.isArray(ledger.consultations) ? ledger.consultations : [];
      consultStream.classList.toggle('max-h-60', list.length > 0);
      consultStream.classList.toggle('overflow-y-auto', list.length > 0);
      if (list.length === 0) {
        const quickPrompts = [
          i18n.t('consultation.quickAskTerms'),
          i18n.t('consultation.quickAskTradeoff'),
          i18n.t('consultation.quickAskRisk')
        ];
        consultStream.innerHTML = `
          <div class="text-[11px] text-slate-400 text-center py-2 leading-relaxed">${escapeHtml(
            i18n.t('consultation.emptyHistory')
          )}</div>
          <div class="flex flex-wrap items-center justify-center gap-1.5 pt-1">
            ${quickPrompts
              .map(
                qp =>
                  `<button type="button" data-quick-ask="${escapeHtml(
                    qp
                  )}" class="px-2 py-1 rounded-lg text-[10px] bg-slate-950 hover:bg-cyan-950/60 text-cyan-200 border border-cyan-500/30 transition">${escapeHtml(
                    qp
                  )}</button>`
              )
              .join('')}
          </div>
        `;
        return;
      }

      const targetLabelMap: Record<string, string> = {
        pm: i18n.t('debate.consultTargetPm'),
        reviewer: i18n.t('debate.consultTargetReviewer'),
        both: i18n.t('debate.consultTargetBoth')
      };

      consultStream.innerHTML = list
        .map((rec, rIdx) => {
          const targetKey = String(rec.target || 'pm');
          const targetTag = targetLabelMap[targetKey] || targetLabelMap.pm;
          const rawAnswers = Array.isArray(rec.answers) ? (rec.answers as Array<Record<string, unknown>>) : [];
          const answersHtml = rawAnswers
            .map(ans => {
              const isPm = ans.role === 'pm';
              const roleTitle = isPm
                ? i18n.t('consultation.pmAnswerLabel')
                : i18n.t('consultation.reviewerAnswerLabel');
              const tone = isPm
                ? 'bg-violet-950/30 border-violet-500/35 text-violet-200'
                : 'bg-amber-950/30 border-amber-500/35 text-amber-200';
              return `
                <div class="p-2.5 rounded-lg border ${tone} space-y-1 text-[11px]">
                  <div class="flex flex-wrap items-center gap-1.5 font-semibold">
                    <span>${escapeHtml(roleTitle)}</span>
                    ${ans.nodeName ? `<span class="text-[10px] opacity-80">(${escapeHtml(ans.nodeName)})</span>` : ''}
                  </div>
                  <p class="text-slate-100 leading-relaxed whitespace-pre-wrap break-words">${escapeHtml(
                    ans.content || ''
                  )}</p>
                </div>
              `;
            })
            .join('');

          const suggestions = (
            Array.isArray(rec.suggestedItems) ? (rec.suggestedItems as Array<Record<string, unknown>>) : []
          ).filter(s => s && String(s.proposal || '').trim());
          const suggestionsHtml =
            suggestions.length > 0
              ? `<div class="space-y-1.5 pt-1">
                  ${suggestions
                    .map((sug, sIdx) => {
                      const proposal = String(sug.proposal).trim();
                      const sugKey = `${rIdx}_${sIdx}`;
                      suggestionRegistry.set(sugKey, {
                        proposal,
                        targetFile: String(sug.targetFile || '').trim(),
                        category: String(sug.category || '').trim()
                      });
                      const isAlreadyAdopted = adoptedProposals.has(proposal);
                      return `
                        <div class="p-2 rounded-lg bg-emerald-950/30 border border-emerald-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                          <div class="min-w-0 flex-1 space-y-0.5">
                            <div class="flex flex-wrap items-center gap-1.5">
                              <span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 text-[10px] font-semibold">${escapeHtml(
                                i18n.t('debate.consultSuggestedTag')
                              )}</span>
                              ${
                                sug.targetFile
                                  ? `<code class="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-indigo-300 border border-slate-800 code-font break-all">${escapeHtml(
                                      sug.targetFile
                                    )}</code>`
                                  : ''
                              }
                            </div>
                            <div class="text-emerald-100 leading-relaxed break-words">${escapeHtml(proposal)}</div>
                          </div>
                          <button type="button" data-adopt-sug="${sugKey}" ${
                        isAlreadyAdopted ? 'disabled' : ''
                      } class="px-2.5 py-1 rounded-lg text-[10px] font-semibold transition whitespace-nowrap shrink-0 ${
                        isAlreadyAdopted
                          ? 'bg-emerald-900/50 text-emerald-300 border border-emerald-600/40 cursor-default'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      }">${escapeHtml(
                        isAlreadyAdopted ? i18n.t('consultation.adoptedBadge') : i18n.t('consultation.btnAdoptSuggestion')
                      )}</button>
                        </div>
                      `;
                    })
                    .join('')}
                </div>`
              : '';

          return `
            <div class="space-y-1.5 pb-2 border-b border-slate-800/80 last:border-b-0 last:pb-0">
              <div class="p-2 rounded-lg bg-cyan-950/40 border border-cyan-500/35 space-y-1">
                <div class="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-semibold text-cyan-200">${escapeHtml(i18n.t('consultation.clientLabel'))}</span>
                    <span class="px-1.5 py-0.5 rounded bg-slate-900 text-cyan-300 border border-cyan-500/30">${escapeHtml(
                      targetTag
                    )}</span>
                  </div>
                  ${rec.time ? `<span class="text-slate-400 code-font">${escapeHtml(rec.time)}</span>` : ''}
                </div>
                <p class="text-xs text-slate-100 leading-relaxed break-words">${escapeHtml(rec.question || '')}</p>
              </div>
              <div class="space-y-1.5 pl-1 sm:pl-2">${answersHtml}${suggestionsHtml}</div>
            </div>
          `;
        })
        .join('');
      consultStream.scrollTop = consultStream.scrollHeight;
    };

    const readExtraLines = (): string[] =>
      extraInput.value
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean);

    const buildAddedItemEntries = (): Array<{ proposal: string; category: string; targetFile: string }> => {
      const defaultCat = i18n.isEnglish() ? 'Client Instruction' : '甲方设定';
      return readExtraLines().map(line => {
        const meta = adoptedMetaByText.get(line);
        return {
          proposal: line,
          category: meta?.category || defaultCat,
          targetFile: meta?.targetFile || ''
        };
      });
    };

    const handleSendConsult = async (presetQuestion?: string): Promise<void> => {
      if (settled || consulting) return;
      if (!consult) {
        showToast(i18n.t('consultation.unavailable'), 'warning');
        return;
      }
      const q = (typeof presetQuestion === 'string' ? presetQuestion : consultInput?.value || '').trim();
      if (!q) {
        showToast(i18n.t('consultation.needQuestion'), 'warning');
        consultInput?.focus();
        return;
      }

      setConsultBusy(true);
      try {
        await consult(q, currentTarget, i18n.getLang());
        if (!settled) {
          if (consultInput) consultInput.value = '';
          renderConsultStream();
        }
      } catch (err) {
        if (!(err instanceof Error && err.name === 'AbortError') && !settled) {
          const msg = err instanceof Error ? err.message : String(err);
          showToast(i18n.t('consultation.askFailed', { msg }), 'error');
        }
      } finally {
        if (!settled) {
          setConsultBusy(false);
          consultInput?.focus();
        }
      }
    };

    targetBtns.forEach(btn => {
      btn.addEventListener(
        'click',
        () => {
          const nextTarget = btn.getAttribute('data-consult-target');
          if (nextTarget === 'pm' || nextTarget === 'reviewer' || nextTarget === 'both') {
            currentTarget = nextTarget;
            syncConsultTargetButtons();
          }
        },
        { signal: lSignal }
      );
    });

    btnSendConsult?.addEventListener('click', () => {
      void handleSendConsult();
    }, { signal: lSignal });

    consultInput?.addEventListener(
      'keydown',
      e => {
        const ke = e as KeyboardEvent;
        if (ke.key === 'Enter' && !ke.shiftKey && !ke.isComposing) {
          ke.preventDefault();
          void handleSendConsult();
        }
      },
      { signal: lSignal }
    );

    consultStream?.addEventListener(
      'click',
      e => {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        const quickBtn = target.closest<HTMLElement>('[data-quick-ask]');
        if (quickBtn) {
          const q = quickBtn.getAttribute('data-quick-ask') || '';
          if (q) void handleSendConsult(q);
          return;
        }
        const adoptBtn = target.closest<HTMLButtonElement>('[data-adopt-sug]');
        if (adoptBtn && !adoptBtn.disabled) {
          const sugKey = adoptBtn.getAttribute('data-adopt-sug') || '';
          const sug = suggestionRegistry.get(sugKey);
          if (!sug || !sug.proposal) return;
          const existingLines = readExtraLines();
          if (existingLines.includes(sug.proposal)) {
            adoptedProposals.add(sug.proposal);
            showToast(i18n.t('consultation.alreadyAdoptedToast'), 'info');
          } else {
            existingLines.push(sug.proposal);
            extraInput.value = existingLines.join('\n');
            adoptedProposals.add(sug.proposal);
            adoptedMetaByText.set(sug.proposal, sug);
            showToast(i18n.t('consultation.adoptedToast'), 'success');
          }
          renderConsultStream();
        }
      },
      { signal: lSignal }
    );

    const cleanup = (): void => {
      listenerController.abort();
      signal?.removeEventListener('abort', onAbort);
      setConsultBusy(false);
      setModalVisible(modal, false);
    };

    const finish = (payload: UserApprovalDecision): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(payload);
    };

    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('用户终止任务', 'AbortError'));
    };

    btnConfirm.addEventListener(
      'click',
      () => {
        const decisions: Record<string, 'adopt' | 'reject' | 'pending'> = {};
        const rejectedProposals: string[] = [];
        modal.querySelectorAll<HTMLInputElement>('.approval-item-checkbox').forEach(chk => {
          const id = chk.getAttribute('data-item-id') || '';
          const origStatus = chk.getAttribute('data-orig-status');
          if (!id) return;
          decisions[id] = chk.checked ? 'adopt' : 'reject';
          if (!chk.checked && (origStatus === 'user_decide' || origStatus === 'consensus_adopt')) {
            const matchedItem = (ledger.items || []).find(it => it && it.id === id);
            if (matchedItem?.proposal) rejectedProposals.push(matchedItem.proposal);
          }
        });
        const addedItems = buildAddedItemEntries();
        const addedRedlines = chkRedline.checked ? addedItems.map(it => it.proposal) : [];
        if (addedRedlines.length > 0) {
          syncUserRedlinesToInput([...getUserRedlinesFromInput(), ...addedRedlines]);
          saveConfigToStorage();
        }
        for (const it of addedItems) {
          hubHooks
            .captureCollectiveMemorySignal({
              source: 'approval_decision',
              polarity: 'prefer',
              text: it.proposal,
              contextTag: ledger.stage || 'approval'
            })
            .catch(() => {});
        }
        for (const prop of rejectedProposals) {
          hubHooks
            .captureCollectiveMemorySignal({
              source: 'approval_decision',
              polarity: 'avoid',
              text: prop,
              contextTag: ledger.stage || 'approval'
            })
            .catch(() => {});
        }
        finish({ action: 'confirm', decisions, addedItems, addedRedlines });
      },
      { signal: lSignal }
    );

    btnRedebate.addEventListener(
      'click',
      () => {
        const decisions: Record<string, 'adopt' | 'reject' | 'pending'> = {};
        const addedItems = buildAddedItemEntries();
        const addedRedlines = chkRedline.checked ? addedItems.map(it => it.proposal) : [];
        let hasPending = false;
        modal.querySelectorAll<HTMLInputElement>('.approval-item-checkbox').forEach(chk => {
          const id = chk.getAttribute('data-item-id') || '';
          const origStatus = chk.getAttribute('data-orig-status');
          if (!id) return;
          if (origStatus === 'user_decide' || !chk.checked) {
            decisions[id] = 'pending';
            hasPending = true;
          } else {
            decisions[id] = 'adopt';
          }
        });
        if (!hasPending && addedItems.length === 0) {
          modal.querySelectorAll<HTMLInputElement>('.approval-item-checkbox').forEach(chk => {
            const id = chk.getAttribute('data-item-id') || '';
            if (id) decisions[id] = 'pending';
          });
        }
        if (addedRedlines.length > 0) {
          syncUserRedlinesToInput([...getUserRedlinesFromInput(), ...addedRedlines]);
          saveConfigToStorage();
        }
        finish({ action: 'redebate', decisions, addedItems, addedRedlines });
      },
      { signal: lSignal }
    );

    btnSkip.addEventListener(
      'click',
      () => {
        const decisions: Record<string, 'adopt' | 'reject' | 'pending'> = {};
        modal.querySelectorAll<HTMLInputElement>('.approval-item-checkbox').forEach(chk => {
          const id = chk.getAttribute('data-item-id') || '';
          if (id) decisions[id] = 'reject';
        });
        finish({ action: 'skip', decisions, addedItems: [], addedRedlines: [] });
      },
      { signal: lSignal }
    );

    btnAbort.addEventListener(
      'click',
      () => {
        appState.orchestrator?.stop();
      },
      { signal: lSignal }
    );

    syncConsultTargetButtons();
    setConsultBusy(false);
    renderConsultStream();
    signal?.addEventListener('abort', onAbort, { once: true });
    setModalVisible(modal, true);
  });
}

export function openMilestoneReviewModal(
  report: Record<string, unknown>,
  opts: { signal?: AbortSignal | null } = {}
): Promise<MilestoneDecision> {
  const signal = opts?.signal ?? null;
  if (signal?.aborted) {
    return Promise.reject(new DOMException('用户终止任务', 'AbortError'));
  }

  return new Promise<MilestoneDecision>((resolve, reject) => {
    const modal = getEl('milestoneReviewModal');
    const titleEl = getEl('milestoneReviewTitle');
    const scoreEl = getEl('milestoneReviewScoreBadge');
    const frozenEl = getEl('milestoneReviewFrozenBadge');
    const probeBadge = getEl('milestoneProbeBadge');
    const probeDetail = getEl('milestoneProbeDetail');
    const visualRow = getEl('milestoneVisualRow');
    const visualStatus = getEl('milestoneVisualStatus');
    const visualWarnings = getEl('milestoneVisualWarnings');
    const visualThumb = getEl<HTMLImageElement>('milestoneVisualThumb');
    const regListEl = getEl('milestoneRegressionList');
    const previewSection = getEl('milestonePreviewSection');
    const previewEntryEl = getEl('milestonePreviewEntryName');
    const previewWrap = getEl('milestonePreviewFrameWrap');
    const previewFrame = getEl<HTMLIFrameElement>('milestonePreviewFrame');
    const btnTogglePreview = getButtonEl('btnToggleMilestonePreview');
    const btnRefreshPreview = getButtonEl('btnRefreshMilestonePreview');
    const noteInput = getTextareaEl('milestoneDirectorNoteInput');
    const btnRework = getButtonEl('btnMilestoneRework');
    const btnAppend = getButtonEl('btnMilestoneAppend');
    const btnFinish = getButtonEl('btnMilestoneFinish');
    const btnNext = getButtonEl('btnMilestoneNext');
    const btnAbort = getButtonEl('btnMilestoneAbort');

    if (
      !modal ||
      !titleEl ||
      !scoreEl ||
      !frozenEl ||
      !probeBadge ||
      !probeDetail ||
      !visualRow ||
      !visualStatus ||
      !visualWarnings ||
      !visualThumb ||
      !regListEl ||
      !previewSection ||
      !previewEntryEl ||
      !previewWrap ||
      !btnTogglePreview ||
      !btnRefreshPreview ||
      !noteInput ||
      !btnRework ||
      !btnAppend ||
      !btnFinish ||
      !btnNext ||
      !btnAbort
    ) {
      resolve({ action: Boolean(report?.hasNext) ? 'next' : 'finish' });
      return;
    }

    const ms = (report?.milestone as { id?: string; title?: string } | null | undefined) || { id: 'M1', title: '' };
    const curNum = (Number(report?.milestoneIndex) || 0) + 1;
    const totalNum = Math.max(curNum, Number(report?.totalMilestones) || 1);
    const hasNext = Boolean(report?.hasNext);
    const qaReport = report?.qaReport as QaReportData | null | undefined;
    const qaScore = qaReport?.score ?? '--';
    const frozenCount = Array.isArray(report?.frozenFiles) ? report.frozenFiles.length : 0;

    titleEl.textContent = i18n.t('milestoneModal.title', {
      id: ms.id || `M${curNum}`,
      cur: curNum,
      total: totalNum,
      name: ms.title || ''
    });
    scoreEl.textContent = i18n.t('milestoneModal.scoreBadge', { score: qaScore });
    frozenEl.textContent = i18n.t('milestoneModal.frozenBadge', { count: frozenCount });

    const probe = (report?.iframeProbe as IframeSandboxResult | null | undefined) || null;
    if (!probe || probe.skipped) {
      probeBadge.className =
        'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 whitespace-nowrap';
      probeBadge.textContent = i18n.t('milestoneModal.probePass');
      probeDetail.textContent = i18n.t('milestoneModal.probeSkipped');
      visualRow.classList.add('hidden');
    } else {
      probeBadge.className = probe.pass
        ? 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 whitespace-nowrap'
        : 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/40 whitespace-nowrap';
      probeBadge.textContent = probe.pass ? i18n.t('milestoneModal.probePass') : i18n.t('milestoneModal.probeFail');
      probeDetail.textContent = probe.detail || '';

      const vr = probe.visualReport;
      if (vr) {
        visualRow.classList.remove('hidden');
        if (vr.canvasCount > 0) {
          const stateTxt = vr.visualReadbackRestricted
            ? i18n.t('milestoneModal.visualRestricted')
            : vr.visualPass
            ? i18n.t('milestoneModal.visualOk')
            : i18n.t('milestoneModal.visualWarn');
          visualStatus.textContent = i18n.t('milestoneModal.visualCanvasInfo', {
            count: vr.canvasCount,
            w: vr.canvasWidth,
            h: vr.canvasHeight,
            state: stateTxt
          });
        } else {
          visualStatus.textContent = i18n.t('milestoneModal.visualNoCanvas');
        }
        visualWarnings.textContent = Array.isArray(vr.visualWarnings) ? vr.visualWarnings.join(' ; ') : '';
        if (vr.canvasSnapshot) {
          visualThumb.src = vr.canvasSnapshot;
          visualThumb.classList.remove('hidden');
        } else {
          visualThumb.removeAttribute('src');
          visualThumb.classList.add('hidden');
        }
      } else {
        visualRow.classList.add('hidden');
      }
    }

    const rawAssertions = Array.isArray(report?.regressionAssertions)
      ? (report.regressionAssertions as RegressionAssertionSpec[])
      : [];
    const regResults =
      Array.isArray(probe?.regressionResults) && probe.regressionResults.length > 0
        ? probe.regressionResults
        : rawAssertions.map(a => ({
            id: a.id || '',
            milestoneIndex: a.milestoneIndex || 0,
            title: a.title || '',
            pass: true,
            message: 'OK'
          }));

    if (regResults.length === 0) {
      regListEl.innerHTML = `<div class="text-[11px] text-slate-500">${escapeHtml(
        i18n.t('milestoneModal.regEmpty')
      )}</div>`;
    } else {
      regListEl.innerHTML = regResults
        .map(r => {
          const ok = Boolean(r.pass);
          return `
            <div class="px-2.5 py-1.5 rounded-lg border ${
              ok
                ? 'bg-emerald-950/25 border-emerald-500/35 text-emerald-100'
                : 'bg-rose-950/30 border-rose-500/45 text-rose-100'
            } flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                <span>${ok ? '🟢' : '🔴'}</span>
                <span class="code-font text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800">${escapeHtml(
                  r.id
                )}</span>
                <span class="break-words">${escapeHtml(r.title)}</span>
              </div>
              <span class="text-[10px] font-semibold shrink-0 ${ok ? 'text-emerald-300' : 'text-rose-300'}">
                ${escapeHtml(
                  ok ? i18n.t('milestoneModal.regPassTag') : `${i18n.t('milestoneModal.regFailTag')}: ${r.message || ''}`
                )}
              </span>
            </div>
          `;
        })
        .join('');
    }

    const raceSection = getEl('milestoneRaceSection');
    const raceCompareGrid = getEl('milestoneRaceCompareGrid');
    const raceStitchWrap = getEl('milestoneRaceStitchWrap');
    const rawRace = report?.studioRaceReport as StudioRaceReportData | null | undefined;
    const race = rawRace?._states ? rawRace : null;
    let selectedRaceChoice: 'A' | 'B' | 'stitch' = race?.recommended === 'B' ? 'B' : 'A';
    let previewRaceSide: 'A' | 'B' = selectedRaceChoice === 'B' ? 'B' : 'A';
    const stitchMap: Record<string, 'A' | 'B'> = {};

    const getActiveDeliverablesMap = () => {
      if (race?._states?.[previewRaceSide]?.deliverables instanceof Map) {
        return race._states[previewRaceSide]!.deliverables;
      }
      return appState.orchestrator?.deliverables || new Map();
    };

    let previewOpen = false;
    const loadPlayablePreview = (): boolean => {
      const activeMap = getActiveDeliverablesMap();
      const entry = DecoherenceVerifier.findHtmlEntry(activeMap);
      if (!entry || !previewFrame) {
        if (previewFrame) previewFrame.srcdoc = '';
        return false;
      }
      previewEntryEl.textContent = race
        ? `${entry} (${previewRaceSide === 'B' ? i18n.t('milestoneModal.racePlanB') : i18n.t('milestoneModal.racePlanA')})`
        : entry;
      previewFrame.srcdoc = DecoherenceVerifier.buildPlayablePreviewHtml(entry, activeMap);
      return true;
    };
    const setPreviewOpen = (open: boolean): void => {
      previewOpen = Boolean(open);
      previewWrap.classList.toggle('hidden', !previewOpen);
      btnTogglePreview.textContent = i18n.t(
        previewOpen ? 'milestoneModal.btnCollapsePreview' : 'milestoneModal.btnExpandPreview'
      );
      if (previewOpen) {
        loadPlayablePreview();
      } else if (previewFrame) {
        previewFrame.srcdoc = '';
      }
    };
    const syncPreviewForActiveSide = ({ autoOpen = false }: { autoOpen?: boolean } = {}): void => {
      const entry = DecoherenceVerifier.findHtmlEntry(getActiveDeliverablesMap());
      if (entry) {
        const wasHidden = previewSection.classList.contains('hidden');
        previewSection.classList.remove('hidden');
        previewEntryEl.textContent = race
          ? `${entry} (${previewRaceSide === 'B' ? i18n.t('milestoneModal.racePlanB') : i18n.t('milestoneModal.racePlanA')})`
          : entry;
        if (autoOpen || wasHidden) {
          setPreviewOpen(true);
        } else if (previewOpen) {
          loadPlayablePreview();
        }
      } else {
        previewSection.classList.add('hidden');
        setPreviewOpen(false);
      }
    };

    syncPreviewForActiveSide({ autoOpen: true });

    noteInput.value = '';
    btnFinish.classList.toggle('hidden', !hasNext);
    btnNext.textContent = i18n.t(hasNext ? 'milestoneModal.btnNext' : 'milestoneModal.btnFinalDeliver');

    let settled = false;
    const listenerController = new AbortController();
    const lSignal = listenerController.signal;

    if (race && raceSection && raceCompareGrid && raceStitchWrap) {
      raceSection.classList.remove('hidden');
      const allRaceFiles = Array.from(new Set([...(race.planA?.files || []), ...(race.planB?.files || [])]));
      for (const fp of allRaceFiles) {
        const hasInA = Boolean(race._states?.A?.deliverables?.has(fp));
        const hasInB = Boolean(race._states?.B?.deliverables?.has(fp));
        if (selectedRaceChoice === 'B' && hasInB) {
          stitchMap[fp] = 'B';
        } else if (selectedRaceChoice === 'A' && hasInA) {
          stitchMap[fp] = 'A';
        } else {
          stitchMap[fp] = hasInA ? 'A' : 'B';
        }
      }

      const renderRaceCard = (side: 'A' | 'B', plan: StudioRaceReportData['planA']): string => {
        const isRec = race.recommended === side;
        const isPrev = previewRaceSide === side;
        return `
          <div class="p-2.5 rounded-xl border ${
            isPrev ? 'border-amber-400/70 bg-amber-950/20' : 'border-slate-800 bg-slate-900/80'
          } space-y-1">
            <div class="flex flex-wrap items-center justify-between gap-1.5">
              <span class="font-bold text-white">${escapeHtml(
                side === 'A' ? i18n.t('milestoneModal.racePlanA') : i18n.t('milestoneModal.racePlanB')
              )}</span>
              <div class="flex items-center gap-1">
                ${
                  isRec
                    ? `<span class="text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-500/40">${escapeHtml(
                        i18n.t('milestoneModal.raceRecommended')
                      )}</span>`
                    : ''
                }
                <span class="text-[10px] font-bold text-amber-300">${escapeHtml(plan?.score ?? '--')}/100</span>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span class="${plan?.probePass ? 'text-emerald-300' : 'text-amber-300'}">${escapeHtml(
          plan?.probePass ? i18n.t('milestoneModal.raceProbeOk') : i18n.t('milestoneModal.raceProbeFail')
        )}</span>
              <span class="text-slate-400">· ${escapeHtml(
                i18n.t('milestoneModal.raceFileCount', { count: plan?.fileCount || 0 })
              )}</span>
            </div>
            ${
              plan?.summary
                ? `<p class="text-[10px] text-slate-300 leading-snug break-words">${escapeHtml(plan.summary)}</p>`
                : ''
            }
          </div>
        `;
      };

      const syncRaceUI = (): void => {
        raceCompareGrid.innerHTML = renderRaceCard('A', race.planA) + renderRaceCard('B', race.planB);
        raceSection.querySelectorAll('.race-preview-tab').forEach(btn => {
          const side = btn.getAttribute('data-race-preview');
          const active = side === previewRaceSide;
          btn.textContent = side === 'A' ? i18n.t('milestoneModal.racePlanA') : i18n.t('milestoneModal.racePlanB');
          btn.className = active
            ? 'race-preview-tab px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-amber-500/25 text-amber-200 border border-amber-400/60 transition'
            : 'race-preview-tab px-2.5 py-1 rounded-lg text-[10px] font-medium bg-slate-900 text-slate-300 border border-slate-700 transition';
        });
        raceSection.querySelectorAll('.race-adopt-btn').forEach(btn => {
          const mode = btn.getAttribute('data-race-adopt');
          const active = mode === selectedRaceChoice;
          btn.className = active
            ? 'race-adopt-btn px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-600/30 text-emerald-100 border border-emerald-400/70 transition'
            : 'race-adopt-btn px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-900 text-slate-300 border border-slate-700 transition';
        });
        raceStitchWrap.classList.toggle('hidden', selectedRaceChoice !== 'stitch');
        if (selectedRaceChoice === 'stitch') {
          raceStitchWrap.innerHTML =
            `<div class="text-[10px] text-cyan-200 font-medium mb-1">${escapeHtml(
              i18n.t('milestoneModal.raceStitchHint')
            )}</div>` +
            allRaceFiles
              .map((fp, idx) => {
                const hasInA = Boolean(race._states?.A?.deliverables?.has(fp));
                const hasInB = Boolean(race._states?.B?.deliverables?.has(fp));
                return `
                  <div class="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-slate-800/70 last:border-b-0 text-[10px]">
                    <code class="code-font text-indigo-200 break-all flex-1 min-w-0">${escapeHtml(fp)}</code>
                    <div class="flex items-center gap-2 shrink-0">
                      <label class="inline-flex items-center gap-1 ${
                        hasInA ? 'cursor-pointer' : 'cursor-not-allowed opacity-40'
                      } text-amber-200">
                        <input type="radio" name="stitch_${idx}" data-stitch-file="${escapeHtml(fp)}" value="A" ${
                  stitchMap[fp] !== 'B' ? 'checked' : ''
                } ${hasInA ? '' : 'disabled'} class="accent-amber-500 ${hasInA ? '' : 'opacity-40'}" />
                        <span>A</span>
                      </label>
                      <label class="inline-flex items-center gap-1 ${
                        hasInB ? 'cursor-pointer' : 'cursor-not-allowed opacity-40'
                      } text-cyan-200">
                        <input type="radio" name="stitch_${idx}" data-stitch-file="${escapeHtml(fp)}" value="B" ${
                  stitchMap[fp] === 'B' ? 'checked' : ''
                } ${hasInB ? '' : 'disabled'} class="accent-cyan-500 ${hasInB ? '' : 'opacity-40'}" />
                        <span>B</span>
                      </label>
                    </div>
                  </div>
                `;
              })
              .join('');
          raceStitchWrap.querySelectorAll<HTMLInputElement>('[data-stitch-file]').forEach(radio => {
            radio.addEventListener(
              'change',
              () => {
                const fp = radio.getAttribute('data-stitch-file');
                if (fp) stitchMap[fp] = radio.value === 'B' ? 'B' : 'A';
              },
              { signal: lSignal }
            );
          });
        }
      };

      raceSection.querySelectorAll('.race-preview-tab').forEach(btn => {
        btn.addEventListener(
          'click',
          () => {
            previewRaceSide = btn.getAttribute('data-race-preview') === 'B' ? 'B' : 'A';
            syncRaceUI();
            syncPreviewForActiveSide();
          },
          { signal: lSignal }
        );
      });
      raceSection.querySelectorAll('.race-adopt-btn').forEach(btn => {
        btn.addEventListener(
          'click',
          () => {
            const mode = btn.getAttribute('data-race-adopt');
            if (mode === 'A' || mode === 'B' || mode === 'stitch') {
              selectedRaceChoice = mode;
              if (mode === 'A' || mode === 'B') {
                previewRaceSide = mode;
                syncPreviewForActiveSide();
              }
              syncRaceUI();
            }
          },
          { signal: lSignal }
        );
      });
      syncRaceUI();
    } else if (raceSection) {
      raceSection.classList.add('hidden');
    }

    const buildRaceDecisionExtras = (): Partial<MilestoneDecision> =>
      race
        ? {
            raceChoice: selectedRaceChoice,
            stitchMap: selectedRaceChoice === 'stitch' ? { ...stitchMap } : null
          }
        : {};

    const cleanup = (): void => {
      listenerController.abort();
      signal?.removeEventListener('abort', onAbort);
      if (previewFrame) previewFrame.srcdoc = '';
      setModalVisible(modal, false);
    };

    const finish = (payload: MilestoneDecision): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(payload);
    };

    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('用户终止任务', 'AbortError'));
    };

    btnTogglePreview.addEventListener('click', () => setPreviewOpen(!previewOpen), { signal: lSignal });
    btnRefreshPreview.addEventListener(
      'click',
      () => {
        if (!previewOpen) {
          setPreviewOpen(true);
        } else {
          loadPlayablePreview();
        }
      },
      { signal: lSignal }
    );

    const captureRaceChoiceSignal = (): void => {
      if (!race || (selectedRaceChoice !== 'A' && selectedRaceChoice !== 'B')) return;
      const choiceText =
        selectedRaceChoice === 'A'
          ? i18n.isEnglish()
            ? 'Prefer steady engineering approach with rigorous structure and stability'
            : '赛马裁决偏好稳健工程、结构严谨且稳定性优先的实现路线'
          : i18n.isEnglish()
          ? 'Prefer innovative exploration approach with expressive visuals and interaction'
          : '赛马裁决偏好创新探索、视觉与交互表现力更强的实现路线';
      hubHooks
        .captureCollectiveMemorySignal({
          source: 'race_choice',
          polarity: 'prefer',
          text: choiceText,
          contextTag: ms.id || 'race'
        })
        .catch(() => {});
    };

    btnRework.addEventListener(
      'click',
      () => {
        const note = noteInput.value.trim();
        if (!note) {
          showToast(i18n.t('milestoneModal.needReworkNote'), 'warning');
          noteInput.focus();
          return;
        }
        hubHooks
          .captureCollectiveMemorySignal({
            source: 'director_rework',
            polarity: 'avoid',
            text: note,
            contextTag: ms.id || 'milestone'
          })
          .catch(() => {});
        finish({ action: 'rework_current', feedback: note, ...buildRaceDecisionExtras() });
      },
      { signal: lSignal }
    );

    btnAppend.addEventListener(
      'click',
      () => {
        const note = noteInput.value.trim();
        if (!note) {
          showToast(i18n.t('milestoneModal.needAppendGoal'), 'warning');
          noteInput.focus();
          return;
        }
        captureRaceChoiceSignal();
        const firstLine =
          note
            .split('\n')
            .map(s => s.trim())
            .find(Boolean) || note;
        const cleanTitle =
          firstLine.replace(/^[-*•\d.)\s]+/, '').slice(0, 28) || i18n.t('milestoneModal.defaultAppendedTitle');
        finish({
          action: 'append_milestone',
          nextMilestoneTitle: cleanTitle,
          nextMilestoneGoal: note,
          ...buildRaceDecisionExtras()
        });
      },
      { signal: lSignal }
    );

    btnFinish.addEventListener(
      'click',
      () => {
        captureRaceChoiceSignal();
        finish({ action: 'finish', ...buildRaceDecisionExtras() });
      },
      { signal: lSignal }
    );
    btnNext.addEventListener(
      'click',
      () => {
        captureRaceChoiceSignal();
        finish({ action: hasNext ? 'next' : 'finish', ...buildRaceDecisionExtras() });
      },
      { signal: lSignal }
    );
    btnAbort.addEventListener('click', () => appState.orchestrator?.stop(), { signal: lSignal });

    signal?.addEventListener('abort', onAbort, { once: true });
    setModalVisible(modal, true);
  });
}

export function validateExternalBrainReply(
  rawText: string,
  expectMode = 'blueprint_json'
): { ok: boolean; message: string; parsed: Record<string, unknown> | null } {
  const text = String(rawText || '').trim();
  if (!text) {
    return { ok: false, message: i18n.t('extBrain.errEmpty'), parsed: null };
  }
  try {
    if (expectMode === 'review_patch') {
      if (RelayContinuationEngine.hasUnclosedPatchBlock(text)) {
        return { ok: false, message: i18n.t('extBrain.errUnclosedPatch'), parsed: null };
      }
      const parsed = RelayContinuationEngine.parseReviewResponse(text);
      const reworks = Array.isArray(parsed?.reworkOrders) ? parsed.reworkOrders.length : 0;
      const newTasks = Array.isArray(parsed?.newTasks) ? parsed.newTasks.length : 0;
      const acceptedTxt = parsed?.accepted ? 'accepted: true' : 'accepted: false';
      const parsedScore = DopamineRewardLedger._toFiniteNum(parsed?.score);
      const resolvedScore = parsedScore !== null ? Math.max(0, Math.min(100, Math.round(parsedScore))) : 90;
      return {
        ok: true,
        parsed,
        message: i18n.t('extBrain.validFinalQaDetail', {
          score: resolvedScore,
          accepted: acceptedTxt,
          reworks,
          newTasks
        })
      };
    }
    const rawParsed = RelayContinuationEngine.parseJsonSafe(text);
    const parsed =
      rawParsed && typeof rawParsed === 'object' && !Array.isArray(rawParsed)
        ? (rawParsed as Record<string, unknown>)
        : null;
    if (expectMode === 'blueprint_json') {
      const depts = Array.isArray(parsed?.departments)
        ? (parsed.departments as Array<{ tasks?: unknown[] }>)
        : [];
      const tasks = depts.reduce((acc, d) => acc + (Array.isArray(d?.tasks) ? d.tasks.length : 0), 0);
      if (depts.length === 0 || tasks === 0) {
        return { ok: false, message: i18n.t('extBrain.errNeedDepts'), parsed: null };
      }
      return {
        ok: true,
        parsed,
        message: i18n.t('extBrain.validBlueprintDetail', { depts: depts.length, tasks })
      };
    }
    if (expectMode === 'race_verdict') {
      const choice = String(parsed?.choice || '').trim();
      if (!['A', 'B', 'stitch'].includes(choice)) {
        return { ok: false, message: i18n.t('extBrain.errNeedChoice'), parsed: null };
      }
      return {
        ok: true,
        parsed,
        message: i18n.t('extBrain.validRaceDetail', { choice })
      };
    }
    return { ok: true, parsed, message: i18n.t('extBrain.statusValid') };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err), parsed: null };
  }
}

export function openExternalBrainBridgeModal(
  payload: Record<string, unknown>,
  opts: { signal?: AbortSignal | null } = {}
): Promise<ExternalBrainDecision> {
  const signal = opts?.signal ?? null;
  if (signal?.aborted) {
    return Promise.reject(new DOMException('用户终止任务', 'AbortError'));
  }

  return new Promise<ExternalBrainDecision>((resolve, reject) => {
    const modal = getEl('externalBrainBridgeModal');
    const stageBadge = getEl('extBrainStageBadge');
    const pkgTextarea = getTextareaEl('extBrainHandoffPackage');
    const btnCopy = getButtonEl('btnCopyExtBrainPkg');
    const btnDownload = getButtonEl('btnDownloadExtBrainPkg');
    const respInput = getTextareaEl('extBrainResponseInput');
    const valBadge = getEl('extBrainValidationBadge');
    const valDetail = getEl('extBrainValidationDetail');
    const btnFallback = getButtonEl('btnExtBrainFallbackApi');
    const btnApply = getButtonEl('btnExtBrainApply');
    const btnAbort = getButtonEl('btnExtBrainAbort');

    if (
      !modal ||
      !stageBadge ||
      !pkgTextarea ||
      !btnCopy ||
      !btnDownload ||
      !respInput ||
      !valBadge ||
      !valDetail ||
      !btnFallback ||
      !btnApply ||
      !btnAbort
    ) {
      resolve({ action: 'fallback' });
      return;
    }

    const stageKeyMap: Record<string, string> = {
      blueprint: 'extBrain.stageBlueprint',
      race: 'extBrain.stageRace',
      final_qa: 'extBrain.stageFinalQa'
    };
    stageBadge.textContent = i18n.t(stageKeyMap[String(payload?.stage || '')] || 'extBrain.stageBlueprint');
    pkgTextarea.value = String(payload?.handoffPackage || '');
    respInput.value = '';

    const updateValidationUI = (): { ok: boolean; message?: string; parsed: Record<string, unknown> | null } => {
      const raw = respInput.value.trim();
      if (!raw) {
        valBadge.className =
          'text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 whitespace-nowrap';
        valBadge.textContent = i18n.t('extBrain.statusWaiting');
        valDetail.className = 'text-[11px] text-slate-400 leading-snug break-words';
        valDetail.textContent = '';
        return { ok: false, parsed: null };
      }
      const check = validateExternalBrainReply(raw, String(payload?.expectMode || 'blueprint_json'));
      if (check.ok) {
        valBadge.className =
          'text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 whitespace-nowrap';
        valBadge.textContent = i18n.t('extBrain.statusValid');
        valDetail.className = 'text-[11px] text-emerald-300 leading-snug break-words';
        valDetail.textContent = check.message;
      } else {
        valBadge.className =
          'text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 border border-rose-500/40 whitespace-nowrap';
        valBadge.textContent = i18n.t('extBrain.statusInvalid');
        valDetail.className = 'text-[11px] text-rose-300 leading-snug break-words';
        valDetail.textContent = check.message;
      }
      return check;
    };

    let settled = false;
    const listenerController = new AbortController();
    const lSignal = listenerController.signal;

    const cleanup = (): void => {
      listenerController.abort();
      signal?.removeEventListener('abort', onAbort);
      setModalVisible(modal, false);
    };

    const finish = (decision: ExternalBrainDecision): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(decision);
    };

    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('用户终止任务', 'AbortError'));
    };

    btnCopy.addEventListener(
      'click',
      () => {
        copyTextSafe(pkgTextarea.value);
        showToast(i18n.t('extBrain.copiedPkgToast'), 'success');
      },
      { signal: lSignal }
    );

    btnDownload.addEventListener(
      'click',
      async () => {
        try {
          const fname = String(payload?.fileName || 'external_brain_handoff.md');
          await triggerDownload(new Blob([pkgTextarea.value], { type: 'text/markdown;charset=utf-8' }), fname);
          showToast(i18n.t('extBrain.downloadedPkgToast', { name: fname }), 'success');
        } catch (err) {
          showToast(i18n.t('toast.exportFailed', { msg: err instanceof Error ? err.message : String(err) }), 'error');
        }
      },
      { signal: lSignal }
    );

    respInput.addEventListener('input', () => {
      updateValidationUI();
    }, { signal: lSignal });

    btnApply.addEventListener(
      'click',
      () => {
        const check = updateValidationUI();
        if (!check.ok) {
          showToast(check.message || i18n.t('extBrain.statusInvalid'), 'warning');
          respInput.focus();
          return;
        }
        finish({ action: 'apply', parsed: check.parsed });
      },
      { signal: lSignal }
    );

    btnFallback.addEventListener('click', () => finish({ action: 'fallback' }), { signal: lSignal });
    btnAbort.addEventListener('click', () => appState.orchestrator?.stop(), { signal: lSignal });

    updateValidationUI();
    signal?.addEventListener('abort', onAbort, { once: true });
    setModalVisible(modal, true);
  });
}

/* ----------------------------------------------------------------------------
 * 9. 运行参数收集、编排器工厂与生命周期总控
 * ---------------------------------------------------------------------------- */

export interface UiRunOptions extends Partial<OrchestratorOptions> {
  dimensionKey: string;
  scenePreset: ScenePreset;
  concurrencyLimit: number;
  decoherencePaths: number;
  directReadLimit: number;
  strictSearchReplace: boolean;
  enableWorkerSandbox: boolean;
  autoSegment: boolean;
  debateMode: 'co_create' | 'critique_only';
  enableBlueprintDebate: boolean;
  enableFinalDebate: boolean;
  requireUserApproval: boolean;
  milestoneMode: MilestoneMode;
  targetMilestones: number;
  pauseBetweenMilestones: boolean;
  expDopamine: boolean;
  expRedWhiteFace: boolean;
  expBlindBlueprint: boolean;
  expHorseRacing: boolean;
  expElimination: boolean;
  expStageGate3A: boolean;
  expDramaScript: boolean;
  expExternalBrain: boolean;
  extBrainNodes: { blueprint: boolean; race: boolean; finalQa: boolean };
  expBabelEngine: boolean;
  babelMode: 'symbolic_lite' | 'ultra_dense';
  babelApplyToWorkers: boolean;
  babelAutoGlossary: boolean;
  babelStrictPurity: boolean;
  dramaTheaterMode: 'template' | 'commentator';
  devParams: Record<string, unknown>;
  enableModularAssembly: boolean;
  activeBricks: BrickEntry[];
  activePackages: ApprovedPackageEntry[];
  enableMcpTools: boolean;
  activeMcpServers: McpServerConfig[];
  enableCollectiveMemory: boolean;
  collectiveMemoryProfile: CollectiveMemoryProfile | null;
  userRedlines: string[];
  maxIterations: number;
  maxRelayBatons: number;
  lang: LangCode;
}

export function readRunOptionsFromUI(overrides: Partial<UiRunOptions> = {}): UiRunOptions {
  const rawMsMode = getSelectEl('milestoneModeSelect')?.value || 'auto';
  const milestoneMode: MilestoneMode =
    rawMsMode === 'single' || rawMsMode === 'multi' ? rawMsMode : 'auto';
  const rawPreset = appState.config.scenePreset;
  const scenePreset: ScenePreset = rawPreset === 'solo' || rawPreset === 'heavy' ? rawPreset : 'standard';

  return {
    dimensionKey: getSelectEl('dimensionSpecSelect')?.value || 'custom',
    scenePreset,
    concurrencyLimit: parseInt(getSelectEl('concurrencySelect')?.value || '4', 10) || 4,
    decoherencePaths: parseInt(getSelectEl('decoherencePathsSelect')?.value || '1', 10) || 1,
    directReadLimit: parseInt(getSelectEl('cfgDirectReadLimit')?.value || '0', 10) || 0,
    strictSearchReplace: getInputEl('chkStrictSearchReplace')?.checked !== false,
    enableWorkerSandbox: getInputEl('chkEnableWorkerSandbox')?.checked !== false,
    autoSegment: getInputEl('chkAutoSegment')?.checked !== false,
    debateMode: getSelectEl('debateModeSelect')?.value === 'critique_only' ? 'critique_only' : 'co_create',
    enableBlueprintDebate: getInputEl('chkBlueprintDebate')?.checked !== false,
    enableFinalDebate: getInputEl('chkFinalDebate')?.checked !== false,
    requireUserApproval: getInputEl('chkRequireUserApproval')?.checked !== false,
    milestoneMode,
    targetMilestones: parseInt(getSelectEl('targetMilestonesSelect')?.value || '0', 10) || 0,
    pauseBetweenMilestones: getInputEl('chkPauseBetweenMilestones')?.checked !== false,
    expDopamine: Boolean(getInputEl('chkExpDopamine')?.checked),
    expRedWhiteFace: Boolean(getInputEl('chkExpRedWhiteFace')?.checked),
    expBlindBlueprint: Boolean(getInputEl('chkExpBlindBlueprint')?.checked),
    expHorseRacing: Boolean(getInputEl('chkExpHorseRacing')?.checked),
    expElimination: Boolean(getInputEl('chkExpElimination')?.checked),
    expStageGate3A: Boolean(getInputEl('chkExpStageGate3A')?.checked),
    expDramaScript: Boolean(getInputEl('chkExpDramaScript')?.checked),
    expExternalBrain: Boolean(getInputEl('chkExpExternalBrain')?.checked),
    extBrainNodes: {
      blueprint: getInputEl('chkExtBrainBlueprint')?.checked !== false,
      race: Boolean(getInputEl('chkExtBrainRace')?.checked),
      finalQa: Boolean(getInputEl('chkExtBrainFinalQa')?.checked)
    },
    expBabelEngine: Boolean(getInputEl('chkExpBabelEngine')?.checked),
    babelMode: getSelectEl('babelModeSelect')?.value === 'ultra_dense' ? 'ultra_dense' : 'symbolic_lite',
    babelApplyToWorkers: Boolean(getInputEl('chkBabelApplyToWorkers')?.checked),
    babelAutoGlossary: Boolean(getInputEl('chkBabelAutoGlossary')?.checked),
    babelStrictPurity: getInputEl('chkBabelStrictPurity')?.checked !== false,
    dramaTheaterMode: getSelectEl('dramaTheaterMode')?.value === 'commentator' ? 'commentator' : 'template',
    devParams: buildDevParamsFromConfig(),
    enableModularAssembly: getInputEl('chkEnableModularAssembly')?.checked !== false,
    activeBricks: hubHooks.getSelectedBricksList(),
    activePackages: hubHooks.getSelectedPackagesList(),
    enableMcpTools: Boolean(getInputEl('chkEnableMcpTools')?.checked),
    activeMcpServers: hubHooks.getActiveMcpServersList(),
    enableCollectiveMemory: getInputEl('chkEnableCollectiveMemory')?.checked !== false,
    collectiveMemoryProfile: appState.collectiveMemory,
    userRedlines: getUserRedlinesFromInput(),
    maxIterations: parseInt(getSelectEl('maxIterationsSelect')?.value || '3', 10) || 3,
    maxRelayBatons: parseInt(getSelectEl('maxRelayBatonsSelect')?.value || '6', 10) || 6,
    lang: i18n.getLang(),
    ...overrides
  };
}

export function createOrchestratorInstance(opts: UiRunOptions): WorkerAntOrchestrator {
  return new WorkerAntOrchestrator({
    adapters,
    stores,
    pool: appState.pool ?? undefined,
    relayEngine: appState.relayEngine ?? undefined,
    isSimulation: appState.isSimulation,
    getSupervisorEnabled: () => appState.enableSupervisor,
    scenePreset: opts.scenePreset || appState.config.scenePreset || 'standard',
    debateMode: opts.debateMode,
    enableBlueprintDebate: opts.enableBlueprintDebate,
    enableFinalDebate: opts.enableFinalDebate,
    requireUserApproval: opts.requireUserApproval,
    userRedlines: opts.userRedlines,
    milestoneMode: opts.milestoneMode,
    targetMilestones: opts.targetMilestones,
    pauseBetweenMilestones: opts.pauseBetweenMilestones,
    expDopamine: opts.expDopamine,
    expRedWhiteFace: opts.expRedWhiteFace,
    expBlindBlueprint: opts.expBlindBlueprint,
    expHorseRacing: opts.expHorseRacing,
    expElimination: opts.expElimination,
    expStageGate3A: opts.expStageGate3A,
    expDramaScript: opts.expDramaScript,
    expExternalBrain: opts.expExternalBrain,
    extBrainNodes: opts.extBrainNodes,
    expBabelEngine: opts.expBabelEngine,
    babelMode: opts.babelMode,
    babelApplyToWorkers: opts.babelApplyToWorkers,
    babelAutoGlossary: opts.babelAutoGlossary,
    babelStrictPurity: opts.babelStrictPurity,
    dramaTheaterMode: opts.dramaTheaterMode,
    devParams: opts.devParams,
    enableModularAssembly: opts.enableModularAssembly,
    activeBricks: opts.activeBricks,
    activePackages: opts.activePackages,
    enableMcpTools: opts.enableMcpTools,
    activeMcpServers: opts.activeMcpServers,
    enableCollectiveMemory: opts.enableCollectiveMemory,
    collectiveMemoryProfile: opts.collectiveMemoryProfile,
    lang: opts.lang,
    callbacks: {
      onStep: step => updatePipelineStep(step),
      onLog: (cat, msg) => appendLog(cat, msg),
      onNestFeed: (type, text) => pushNestFeed(type, text),
      onLane: (lane, st, dt) => updateNestLane(lane, st, dt),
      onProgress: (pct, txt) => updateNestProgress(pct, txt),
      onDebateUpdate: ledger => {
        appState.activeDebateLedger = ledger;
        renderDebatePanel();
        updateStatsCards();
      },
      onRequestUserApproval: (ledger, ctx) => openConsensusApprovalModal(ledger, ctx),
      onMilestoneReady: (report, ctx) => openMilestoneReviewModal(report, ctx),
      onExternalBrainBridge: (payload, ctx) => openExternalBrainBridgeModal(payload, ctx),
      onUpdate: () => {
        renderLiveShiftPool();
        renderDepartmentBoard();
        renderDebatePanel();
        renderDeliverablesPanel();
        updateStatsCards();
      }
    }
  });
}

export function validateLiveApiReadiness(): boolean {
  if (appState.isSimulation) return true;
  const realPool = appState.realPool || appState.pool;
  if (!realPool) return false;
  const usableNodes = realPool.nodes.filter(
    n => n.enabled && (n.apiKey.trim().length > 0 || ShiftSchedulerPool.isLocalEndpoint(n.endpoint))
  );
  if (usableNodes.length === 0) {
    showToast(i18n.t('toast.needApiKey'), 'warning');
    openApiPoolModal();
    return false;
  }
  const allowedUsable = usableNodes.filter(n => realPool.isNodeAllowedByModelPolicy(n));
  if (allowedUsable.length === 0) {
    showToast(i18n.t('toast.noAllowedRealNode'), 'warning');
    focusGlobalModelScopeSection();
    return false;
  }
  return true;
}

export function finalizePipelineRun(
  orch: WorkerAntOrchestrator,
  { isCheckpointResume = false }: { isCheckpointResume?: boolean } = {}
): void {
  const stageEl = getEl('nestLiveStageText');
  const footerEl = getEl('nestFooterHint');
  if (orch.stoppedByUser && !orch.userAcceptedEarly) {
    appState.pausedByUser = true;
    if (stageEl) stageEl.textContent = i18n.t('modals.livePausedStage');
    if (footerEl) footerEl.textContent = i18n.t('modals.livePausedHint');
    setSwarmHeadline('console.pausedHeadline');
    return;
  }
  appState.pausedByUser = false;
  if (orch.deliverables.size > 0) {
    const count = orch.deliverables.size;
    if (footerEl) footerEl.textContent = i18n.t('modals.liveDoneHint', { count });
    setSwarmHeadline(orch.userAcceptedEarly ? 'console.acceptedHeadline' : 'console.readyHeadline', { count });
    if (!orch.userAcceptedEarly) {
      showToast(i18n.t(isCheckpointResume ? 'toast.checkpointResumed' : 'toast.taskDone'), 'success');
    }
  }
}

export async function executeSwarmLifecycle({
  orch,
  pipelineArgs,
  runningLabelKey,
  headlineKey,
  resetTimer = true,
  forceOpenLive = false,
  isCheckpointResume = false
}: {
  orch: WorkerAntOrchestrator;
  pipelineArgs: PipelineRunParams;
  runningLabelKey: string;
  headlineKey: string;
  resetTimer?: boolean;
  forceOpenLive?: boolean;
  isCheckpointResume?: boolean;
}): Promise<void> {
  const isCurrentRun = (): boolean => Boolean(orch && !orch.discarded && appState.orchestrator === orch);
  setSwarmRunningUI(true, runningLabelKey);
  setSwarmHeadline(headlineKey);
  const footerEl = getEl('nestFooterHint');
  if (footerEl) footerEl.textContent = i18n.t('modals.liveFooterHint');
  startNestTimer({ reset: resetTimer });
  void adapters.files.acquireWakeLock();
  if (forceOpenLive || getInputEl('chkAutoOpenNestModal')?.checked) {
    openNestLiveModal();
  }
  try {
    await orch.runPipeline(pipelineArgs);
    if (isCurrentRun()) {
      finalizePipelineRun(orch, { isCheckpointResume });
    }
  } catch (err) {
    if (!isCurrentRun()) return;
    const errMsg = err instanceof Error ? err.message : String(err);
    const canResumeNow = Boolean(orch && (orch.roadmap || orch.blueprint || orch.userGoal));
    appState.pausedByUser = canResumeNow;
    pushNestFeed('relay', `[${errMsg}]`);
    if (canResumeNow) {
      const stageEl = getEl('nestLiveStageText');
      if (stageEl) stageEl.textContent = i18n.t('modals.liveErrorPausedStage');
      if (footerEl) footerEl.textContent = i18n.t('modals.liveErrorPausedHint');
      pushNestFeed('arch', i18n.t('modals.liveErrorPausedFeed'));
    }
    appendLog('qa', `❌ ${errMsg}`);
    setSwarmHeadline('console.interruptedHeadline', { message: errMsg });
    showToast(
      i18n.t(isCheckpointResume ? 'toast.resumeFailed' : 'toast.runError', { msg: errMsg }),
      'error'
    );
    if (canResumeNow) {
      void checkAndOfferCheckpointRestore();
    }
  } finally {
    if (isCurrentRun()) {
      void adapters.files.releaseWakeLock();
      stopNestTimer();
      setSwarmRunningUI(false);
      refreshAllWorkspaceViews();
    } else if (!appState.orchestrator || !appState.running) {
      void adapters.files.releaseWakeLock();
      stopNestTimer();
      setSwarmRunningUI(false);
    }
  }
}

export async function launchSwarm({
  userFeedback = '',
  resumePaused = false
}: { userFeedback?: string; resumePaused?: boolean } = {}): Promise<void> {
  if (appState.running) return;
  const promptInput = getTextareaEl('taskPromptInput');
  const goal = (promptInput?.value || '').trim() || (resumePaused ? appState.orchestrator?.userGoal || '' : '');
  if (!goal) {
    showToast(i18n.t('toast.needPrompt'), 'warning');
    promptInput?.focus();
    return;
  }
  if (!validateLiveApiReadiness()) return;

  const rawStrategy = getSelectEl('shiftStrategySelect')?.value || 'shift_rotate';
  const selectedStrategy: ShiftStrategy =
    rawStrategy === 'tier_match' || rawStrategy === 'drain_first' ? rawStrategy : 'shift_rotate';
  if (appState.realPool) appState.realPool.strategy = selectedStrategy;
  if (appState.simPool) appState.simPool.strategy = selectedStrategy;
  const runOpts = readRunOptionsFromUI();
  const selectedSkills = hubHooks.getSelectedSkillsList();
  const reuseExistingOrch = (Boolean(userFeedback) || Boolean(resumePaused)) && Boolean(appState.orchestrator);

  if (!userFeedback && !resumePaused) {
    pendingCheckpointSnapshot = null;
    getEl('checkpointRestoreBanner')?.classList.add('hidden');
    nestLiveState.feedItems = [];
    appState.activeDebateLedger = null;
    renderNestFeed();
    renderDebatePanel();
    updateNestProgress(6, i18n.t('modals.liveStartingStage'));
  } else if (resumePaused) {
    pendingCheckpointSnapshot = null;
    getEl('checkpointRestoreBanner')?.classList.add('hidden');
    const stageEl = getEl('nestLiveStageText');
    if (stageEl) stageEl.textContent = i18n.t('modals.liveResumedStage');
    pushNestFeed('arch', i18n.t('modals.liveResumedFeed'));
  }

  let resolvedMaxIterations = runOpts.maxIterations;
  if (!reuseExistingOrch) {
    appState.orchestrator = createOrchestratorInstance(runOpts);
  } else if (appState.orchestrator) {
    const orch = appState.orchestrator;
    resolvedMaxIterations = userFeedback
      ? orch.iteration + 1
      : resumePaused
      ? Math.max(runOpts.maxIterations, orch.iteration || 1, orch.maxIterations || 1)
      : runOpts.maxIterations;
    orch.applyRuntimeOptions({
      ...runOpts,
      pool: appState.pool ?? undefined,
      relayEngine: appState.relayEngine ?? undefined,
      isSimulation: appState.isSimulation,
      getSupervisorEnabled: () => appState.enableSupervisor,
      activeSkills: selectedSkills,
      maxIterations: resolvedMaxIterations
    });
    if (runOpts.directReadLimit > 0 && appState.relayEngine) {
      appState.relayEngine.dynamicReadLimitCap = 0;
    }
  }

  if (!appState.orchestrator) return;

  await executeSwarmLifecycle({
    orch: appState.orchestrator,
    pipelineArgs: {
      ...runOpts,
      userGoal: goal,
      refFilesMap: appState.refFiles,
      activeSkills: selectedSkills,
      maxIterations: resolvedMaxIterations,
      userFeedback,
      resumeFromCheckpoint: Boolean(resumePaused)
    },
    runningLabelKey: resumePaused ? 'taskCard.btnResuming' : 'taskCard.btnRunning',
    headlineKey: userFeedback ? 'console.reworkHeadline' : 'console.runningHeadline',
    resetTimer: !resumePaused,
    forceOpenLive: Boolean(resumePaused),
    isCheckpointResume: false
  });
}

/* ----------------------------------------------------------------------------
 * 10. 辅助控制函数、持久化控件表、双轨导出与独立源码预览
 * ---------------------------------------------------------------------------- */

export function setRunMode(isSim: boolean): void {
  appState.isSimulation = Boolean(isSim);
  const btnSim = getButtonEl('btnModeSim');
  const btnReal = getButtonEl('btnModeReal');
  const corsNotice = getEl('realModeCorsNotice');
  if (appState.isSimulation) {
    if (btnSim) {
      btnSim.className =
        'px-2 py-1 rounded-md font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 transition';
    }
    if (btnReal) {
      btnReal.className = 'px-2 py-1 rounded-md font-medium text-slate-400 hover:text-white transition';
    }
    corsNotice?.classList.add('hidden');
  } else {
    if (btnReal) {
      btnReal.className =
        'px-2 py-1 rounded-md font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 transition';
    }
    if (btnSim) {
      btnSim.className = 'px-2 py-1 rounded-md font-medium text-slate-400 hover:text-white transition';
    }
    if (adapters.transport.isNative()) {
      corsNotice?.classList.add('hidden');
    } else {
      corsNotice?.classList.remove('hidden');
    }
  }
  syncActivePoolForRunMode();
}

export function renderRefFilesList(): void {
  const badge = getEl('refFileBadge');
  const list = getEl('refFileList');
  const btnClear = getButtonEl('btnClearRefFiles');
  if (!badge || !list || !btnClear) return;
  badge.textContent = i18n.t('taskCard.refCount', { count: appState.refFiles.size });
  if (appState.refFiles.size === 0) {
    list.classList.add('hidden');
    btnClear.classList.add('hidden');
    return;
  }
  list.classList.remove('hidden');
  btnClear.classList.remove('hidden');
  list.innerHTML = Array.from(appState.refFiles.keys())
    .map(p => `<div class="px-2.5 py-1 text-slate-300 code-font break-all leading-snug">📄 ${escapeHtml(p)}</div>`)
    .join('');
}

export function commitImportedApiNodes(newNodes: ImportedApiNodeDraft[], sourceTag = ''): void {
  const tag = sourceTag || i18n.t('toast.quickImportTag');
  if (!newNodes || newNodes.length === 0) {
    showToast(i18n.t('toast.noKeysFound'), 'warning');
    return;
  }
  const realPool = appState.realPool;
  if (!realPool) return;
  const existingSigSet = new Set(
    realPool.nodes
      .filter(n => (n.apiKey || '').trim())
      .map(n => `${n.apiKey.trim()}||${(n.model || '').trim()}||${(n.endpoint || '').trim()}`)
  );
  let added = 0;
  for (const item of newNodes) {
    const sig = `${(item.apiKey || '').trim()}||${(item.model || '').trim()}||${(item.endpoint || '').trim()}`;
    if (existingSigSet.has(sig)) continue;
    existingSigSet.add(sig);
    realPool.nodes.push(
      ShiftSchedulerPool.createNode({
        ...item,
        id: `api_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${added}`
      })
    );
    added++;
  }
  if (added > 0 && appState.config.enforceModelWhitelist) {
    const list = Array.isArray(appState.config.allowedModels) ? [...appState.config.allowedModels] : [];
    const seen = new Set(list.map(m => ShiftSchedulerPool.normalizeModelId(m)));
    for (const item of newNodes) {
      for (const m of ShiftSchedulerPool.parseNodeModelList(item.model)) {
        const norm = ShiftSchedulerPool.normalizeModelId(m);
        if (!seen.has(norm)) {
          seen.add(norm);
          list.push(m);
        }
      }
    }
    appState.config.allowedModels = list;
    syncModelPolicyToPool();
  } else {
    realPool.autoRebalanceShifts();
    renderModelWhitelistPanel();
    renderModalApiNodes();
    renderLiveShiftPool();
    saveConfigToStorage();
  }
  showToast(i18n.t('toast.importedNodes', { tag, added, total: realPool.nodes.length }), 'success');
}

export function applyPromptTemplate(key: string): void {
  const resolvedKey = key && DIMENSION_SPECS[key] ? key : 'general_office';
  const spec = getDimensionSpec(resolvedKey, i18n.getLang());
  const sel = getSelectEl('dimensionSpecSelect');
  if (sel && sel.value !== resolvedKey) sel.value = resolvedKey;
  const ta = getTextareaEl('taskPromptInput');
  if (ta && spec.userTemplate) {
    ta.value = spec.userTemplate;
    ta.focus();
  }

  const recBricks = Array.isArray(spec.recommendedBricks) ? spec.recommendedBricks : [];
  const recPkgs = Array.isArray(spec.recommendedPackages) ? spec.recommendedPackages : [];
  const recMcp = Array.isArray(spec.recommendedMcpPresets) ? spec.recommendedMcpPresets : [];
  let addedBricks = 0;
  let addedPkgs = 0;

  if (getInputEl('chkEnableModularAssembly')?.checked !== false) {
    if (recBricks.length > 0 && Array.isArray(appState.installedBricks) && appState.installedBricks.length > 0) {
      const validBrickSet = new Set(appState.installedBricks.map(b => b.id));
      const curBrickSet = new Set(appState.selectedBrickIds || []);
      for (const bid of recBricks) {
        if (validBrickSet.has(bid) && !curBrickSet.has(bid)) {
          curBrickSet.add(bid);
          addedBricks++;
        }
      }
      if (addedBricks > 0) {
        appState.selectedBrickIds = Array.from(curBrickSet);
        appState.config.selectedBrickIds = [...appState.selectedBrickIds];
      }
    }
    if (recPkgs.length > 0 && Array.isArray(appState.approvedPackages) && appState.approvedPackages.length > 0) {
      const validPkgSet = new Set(appState.approvedPackages.map(p => p.id));
      const curPkgSet = new Set(appState.selectedPackageIds || []);
      for (const pid of recPkgs) {
        if (validPkgSet.has(pid) && !curPkgSet.has(pid)) {
          curPkgSet.add(pid);
          addedPkgs++;
        }
      }
      if (addedPkgs > 0) {
        appState.selectedPackageIds = Array.from(curPkgSet);
        appState.config.selectedPackageIds = [...appState.selectedPackageIds];
      }
    }
    if (addedBricks > 0 || addedPkgs > 0) {
      saveConfigToStorage();
      hubHooks.renderTaskBrickSelector();
    }
  }

  const isEn = i18n.isEnglish();
  let msg = i18n.t('toast.templateApplied', { name: spec.name });
  if (addedBricks > 0 || addedPkgs > 0) {
    msg += isEn
      ? ` Auto-mounted ${addedBricks} brick(s) & ${addedPkgs} package(s).`
      : ` 已自动勾选配套 ${addedBricks} 块积木、${addedPkgs} 个成熟包。`;
  }
  if (recMcp.length > 0) {
    const presetMap = new Map<string, Record<string, unknown>>(
      stores.mcp.getPresetPlugins().map(p => [String(p.presetId || ''), p])
    );
    const mcpNames = recMcp
      .map(id => {
        const p = presetMap.get(id);
        return p ? String(isEn ? p.nameEn || p.name || id : p.name || id) : id;
      })
      .join(' / ');
    msg += isEn
      ? ` Optional MCP plugins available in "🔌 MCP Plugins": ${mcpNames}.`
      : ` 如需实操处理/生成，可前往「🔌 MCP 插件」按需添加：${mcpNames}。`;
  }
  showToast(msg, 'success');
}

export function handleSupervisorSwitchChange(checked: boolean): void {
  appState.enableSupervisor = Boolean(checked);
  appState.config.enableSupervisor = appState.enableSupervisor;
  syncSupervisorToggleUI();
  saveConfigToStorage();
  showToast(i18n.t(appState.enableSupervisor ? 'toast.supervisorOn' : 'toast.supervisorOff'), 'info');
}

export function openFeedbackOrPatchModal(preselectFilePath = '', autoInsertTemplate = false): void {
  const feedbackModal = getEl('feedbackModal');
  const sel = getSelectEl('feedbackPatchTargetFile');
  const advDetails = getDetailsEl('feedbackAdvancedPatchDetails');
  const ta = getTextareaEl('userFeedbackTextarea');
  const orch = appState.orchestrator;
  const paths = orch ? Array.from(orch.deliverables.keys()) : [];
  if (sel) {
    sel.innerHTML = paths.map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
    if (preselectFilePath && paths.includes(preselectFilePath)) {
      sel.value = preselectFilePath;
    }
  }
  if (advDetails) advDetails.open = Boolean(autoInsertTemplate);
  if (ta) {
    if (autoInsertTemplate && sel?.value && orch?.deliverables.has(sel.value)) {
      const sampleLines = (orch.deliverables.get(sel.value)?.content || '').split('\n').slice(0, 3).join('\n');
      ta.value = `<<<<<<< SEARCH\n${sampleLines}\n=======\n${sampleLines}\n>>>>>>> REPLACE`;
    } else {
      ta.value = '';
    }
  }
  setModalVisible(feedbackModal, true);
}

const parseStrictNum = (v: unknown, fallback: number): number =>
  v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : fallback;

export interface PersistedControlSpec {
  id: string;
  key: keyof AppConfigState;
  type: 'value' | 'checked';
  event?: 'change' | 'input';
  defaultVal?: boolean;
  parse?: (v: string) => unknown;
  format?: (v: unknown) => string;
  onChange?: (val: unknown) => void;
}

export const PERSISTED_UI_CONTROLS: readonly PersistedControlSpec[] = [
  {
    id: 'shiftStrategySelect',
    key: 'shiftStrategy',
    type: 'value',
    parse: v => (v === 'tier_match' || v === 'drain_first' ? v : 'shift_rotate'),
    format: v => (v === 'tier_match' || v === 'drain_first' ? String(v) : 'shift_rotate'),
    onChange: val => {
      const strat: ShiftStrategy = val === 'tier_match' || val === 'drain_first' ? val : 'shift_rotate';
      if (appState.realPool) appState.realPool.strategy = strat;
      if (appState.simPool) appState.simPool.strategy = strat;
    }
  },
  {
    id: 'concurrencySelect',
    key: 'concurrencyLimit',
    type: 'value',
    parse: v => parseInt(v, 10) || 4,
    format: v => String(parseInt(String(v), 10) || 4)
  },
  {
    id: 'decoherencePathsSelect',
    key: 'decoherencePaths',
    type: 'value',
    parse: v => parseInt(v, 10) || 1,
    format: v => String(parseInt(String(v), 10) || 1)
  },
  {
    id: 'cfgDirectReadLimit',
    key: 'directReadLimit',
    type: 'value',
    parse: v => parseInt(v, 10) || 0,
    format: v => String(v || 0)
  },
  {
    id: 'maxIterationsSelect',
    key: 'maxIterations',
    type: 'value',
    parse: v => parseInt(v, 10) || 3,
    format: v => String(parseInt(String(v), 10) || 3)
  },
  {
    id: 'maxRelayBatonsSelect',
    key: 'maxRelayBatons',
    type: 'value',
    parse: v => parseInt(v, 10) || 6,
    format: v => String(parseInt(String(v), 10) || 6)
  },
  { id: 'chkStrictSearchReplace', key: 'strictSearchReplace', type: 'checked', defaultVal: true },
  { id: 'chkEnableWorkerSandbox', key: 'enableWorkerSandbox', type: 'checked', defaultVal: true },
  {
    id: 'chkAutoSegment',
    key: 'autoSegment',
    type: 'checked',
    defaultVal: true,
    onChange: val => {
      if (appState.relayEngine) {
        appState.relayEngine.autoExtendBatons = Boolean(val);
      }
    }
  },
  {
    id: 'debateModeSelect',
    key: 'debateMode',
    type: 'value',
    parse: v => (v === 'critique_only' ? 'critique_only' : 'co_create'),
    format: v => (v === 'critique_only' ? 'critique_only' : 'co_create')
  },
  { id: 'chkBlueprintDebate', key: 'enableBlueprintDebate', type: 'checked', defaultVal: true },
  { id: 'chkFinalDebate', key: 'enableFinalDebate', type: 'checked', defaultVal: true },
  { id: 'chkRequireUserApproval', key: 'requireUserApproval', type: 'checked', defaultVal: true },
  {
    id: 'milestoneModeSelect',
    key: 'milestoneMode',
    type: 'value',
    parse: v => (v === 'single' || v === 'multi' ? v : 'auto'),
    format: v => (v === 'single' || v === 'multi' ? String(v) : 'auto')
  },
  {
    id: 'targetMilestonesSelect',
    key: 'targetMilestones',
    type: 'value',
    parse: v => Math.max(0, parseInt(v, 10) || 0),
    format: v => String(Math.max(0, Number(v) || 0))
  },
  { id: 'chkPauseBetweenMilestones', key: 'pauseBetweenMilestones', type: 'checked', defaultVal: true },
  { id: 'chkExpDopamine', key: 'expDopamine', type: 'checked', defaultVal: false, onChange: () => syncExperimentalControlsUI() },
  { id: 'chkExpRedWhiteFace', key: 'expRedWhiteFace', type: 'checked', defaultVal: false, onChange: () => syncExperimentalControlsUI() },
  { id: 'chkExpBlindBlueprint', key: 'expBlindBlueprint', type: 'checked', defaultVal: false, onChange: () => syncExperimentalControlsUI() },
  {
    id: 'chkExpHorseRacing',
    key: 'expHorseRacing',
    type: 'checked',
    defaultVal: false,
    onChange: val => {
      syncExperimentalControlsUI();
      if (!val) return;
      const activeNodes = (appState.pool?.nodes || []).filter(n => n && n.enabled);
      if (!appState.isSimulation && activeNodes.length === 1 && ShiftSchedulerPool.isLocalEndpoint(activeNodes[0].endpoint)) {
        showToast(i18n.t('toast.expRaceLocalWarn'), 'warning');
      }
    }
  },
  {
    id: 'chkExpElimination',
    key: 'expElimination',
    type: 'checked',
    defaultVal: false,
    onChange: val => {
      if (val && !appState.config.expDopamine && !appState.config.expHorseRacing) {
        appState.config.expDopamine = true;
        const dopEl = getInputEl('chkExpDopamine');
        if (dopEl) dopEl.checked = true;
        showToast(i18n.t('toast.expElimAutoDopamine'), 'info');
      }
      syncExperimentalControlsUI();
    }
  },
  { id: 'chkExpStageGate3A', key: 'expStageGate3A', type: 'checked', defaultVal: false, onChange: () => syncExperimentalControlsUI() },
  { id: 'chkExpDramaScript', key: 'expDramaScript', type: 'checked', defaultVal: false, onChange: () => syncExperimentalControlsUI() },
  { id: 'chkExpExternalBrain', key: 'expExternalBrain', type: 'checked', defaultVal: false, onChange: () => syncExperimentalControlsUI() },
  {
    id: 'chkExpBabelEngine',
    key: 'expBabelEngine',
    type: 'checked',
    defaultVal: false,
    onChange: val => {
      syncExperimentalControlsUI();
      if (val) showToast(i18n.t('toast.expBabelWarn'), 'warning');
    }
  },
  {
    id: 'babelModeSelect',
    key: 'babelMode',
    type: 'value',
    parse: v => (v === 'ultra_dense' ? 'ultra_dense' : 'symbolic_lite'),
    format: v => (v === 'ultra_dense' ? 'ultra_dense' : 'symbolic_lite')
  },
  { id: 'chkBabelApplyToWorkers', key: 'babelApplyToWorkers', type: 'checked', defaultVal: false },
  { id: 'chkBabelAutoGlossary', key: 'babelAutoGlossary', type: 'checked', defaultVal: false },
  { id: 'chkBabelStrictPurity', key: 'babelStrictPurity', type: 'checked', defaultVal: true },
  { id: 'chkExtBrainBlueprint', key: 'extBrainBlueprint', type: 'checked', defaultVal: true },
  { id: 'chkExtBrainRace', key: 'extBrainRace', type: 'checked', defaultVal: false },
  { id: 'chkExtBrainFinalQa', key: 'extBrainFinalQa', type: 'checked', defaultVal: false },
  {
    id: 'dramaTheaterMode',
    key: 'dramaTheaterMode',
    type: 'value',
    parse: v => (v === 'commentator' ? 'commentator' : 'template'),
    format: v => (v === 'commentator' ? 'commentator' : 'template')
  },
  {
    id: 'expFuseThreshold',
    key: 'expFuseThreshold',
    type: 'value',
    parse: v => Math.max(0, Math.round(parseStrictNum(v, 60))),
    format: v => String(parseStrictNum(v, 60))
  },
  { id: 'chkDevAdaptiveMath', key: 'devAdaptiveMath', type: 'checked', defaultVal: true },
  {
    id: 'devKpiAlgorithm',
    key: 'devKpiAlgorithm',
    type: 'value',
    parse: v => (v === 'ema' ? 'ema' : 'ucb1'),
    format: v => (v === 'ema' ? 'ema' : 'ucb1')
  },
  { id: 'devUcbC', key: 'devUcbC', type: 'value', parse: v => parseStrictNum(v, 1.414), format: v => String(parseStrictNum(v, 1.414)) },
  { id: 'devEmaAlpha', key: 'devEmaAlpha', type: 'value', parse: v => parseStrictNum(v, 0.30), format: v => String(parseStrictNum(v, 0.30)) },
  { id: 'devGhostLeadPct', key: 'devGhostLeadPct', type: 'value', parse: v => parseStrictNum(v, 12), format: v => String(parseStrictNum(v, 12)) },
  { id: 'devMutationRate', key: 'devMutationRate', type: 'value', parse: v => parseStrictNum(v, 20), format: v => String(parseStrictNum(v, 20)) },
  { id: 'devTempDelta', key: 'devTempDelta', type: 'value', parse: v => parseStrictNum(v, 0.35), format: v => String(parseStrictNum(v, 0.35)) },
  { id: 'devTopP', key: 'devTopP', type: 'value', parse: v => parseStrictNum(v, 0.95), format: v => String(parseStrictNum(v, 0.95)) },
  { id: 'chkDevCrossModelMutation', key: 'devCrossModelMutation', type: 'checked', defaultVal: true },
  {
    id: 'devTombstoneKeep',
    key: 'devTombstoneKeep',
    type: 'value',
    parse: v => Math.max(1, Math.min(5, Math.round(parseStrictNum(v, 3)))),
    format: v => String(parseStrictNum(v, 3))
  },
  { id: 'devRewSandboxPass', key: 'devRewSandboxPass', type: 'value', parse: v => parseStrictNum(v, 10), format: v => String(parseStrictNum(v, 10)) },
  { id: 'devRewPatchFirstHit', key: 'devRewPatchFirstHit', type: 'value', parse: v => parseStrictNum(v, 15), format: v => String(parseStrictNum(v, 15)) },
  { id: 'devRewReviewPass', key: 'devRewReviewPass', type: 'value', parse: v => parseStrictNum(v, 15), format: v => String(parseStrictNum(v, 15)) },
  { id: 'devRewPatchMiss', key: 'devRewPatchMiss', type: 'value', parse: v => parseStrictNum(v, -20), format: v => String(parseStrictNum(v, -20)) },
  { id: 'devRewRollback', key: 'devRewRollback', type: 'value', parse: v => parseStrictNum(v, -30), format: v => String(parseStrictNum(v, -30)) },
  { id: 'devRewLazyStub', key: 'devRewLazyStub', type: 'value', parse: v => parseStrictNum(v, -35), format: v => String(parseStrictNum(v, -35)) },
  { id: 'devRewGateAccept', key: 'devRewGateAccept', type: 'value', parse: v => parseStrictNum(v, 80), format: v => String(parseStrictNum(v, 80)) },
  { id: 'devRewClientRework', key: 'devRewClientRework', type: 'value', parse: v => parseStrictNum(v, -50), format: v => String(parseStrictNum(v, -50)) },
  { id: 'devRewManualPenalty', key: 'devRewManualPenalty', type: 'value', parse: v => parseStrictNum(v, -25), format: v => String(parseStrictNum(v, -25)) },
  { id: 'devCommentatorNodeSelect', key: 'devCommentatorNodeId', type: 'value', parse: v => String(v || 'auto'), format: v => String(v || 'auto') },
  { id: 'chkEnableModularAssembly', key: 'enableModularAssembly', type: 'checked', defaultVal: true, onChange: () => hubHooks.renderTaskBrickSelector() },
  { id: 'chkEnableMcpTools', key: 'enableMcpTools', type: 'checked', defaultVal: false, onChange: () => hubHooks.renderTaskMcpStatus() },
  { id: 'chkEnableCollectiveMemory', key: 'enableCollectiveMemory', type: 'checked', defaultVal: true, onChange: () => hubHooks.renderTaskMemoryStatus() },
  { id: 'userRedlinesInput', key: 'userRedlinesText', type: 'value', event: 'input', parse: v => String(v || ''), format: v => String(v || '') }
];

export function applyConfigValuesToControls(): void {
  for (const spec of PERSISTED_UI_CONTROLS) {
    const el = getEl(spec.id);
    if (!el) continue;
    const val = appState.config[spec.key];
    if (spec.type === 'checked') {
      (el as HTMLInputElement).checked = val !== undefined ? Boolean(val) : Boolean(spec.defaultVal);
    } else {
      (el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value = spec.format
        ? spec.format(val)
        : String(val ?? '');
    }
  }
  syncExperimentalControlsUI();
  syncDevCommentatorNodeOptions();
}

export function hydrateAndBindPersistedControls(): void {
  applyConfigValuesToControls();
  for (const spec of PERSISTED_UI_CONTROLS) {
    const el = getEl(spec.id);
    if (!el) continue;
    el.addEventListener(spec.event || 'change', () => {
      const nextVal =
        spec.type === 'checked'
          ? Boolean((el as HTMLInputElement).checked)
          : spec.parse
          ? spec.parse((el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value)
          : (el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value;
      appState.config[spec.key] = nextVal;
      spec.onChange?.(nextVal);
      saveConfigToStorage();
    });
  }

  getButtonEl('btnDisableAllExperimental')?.addEventListener('click', () => {
    Object.assign(appState.config, {
      expDopamine: false,
      expRedWhiteFace: false,
      expBlindBlueprint: false,
      expHorseRacing: false,
      expElimination: false,
      expStageGate3A: false,
      expDramaScript: false,
      expExternalBrain: false,
      expBabelEngine: false,
      extBrainRace: false,
      extBrainFinalQa: false,
      babelMode: 'symbolic_lite' as const,
      babelApplyToWorkers: false,
      babelAutoGlossary: false,
      babelStrictPurity: true
    });
    applyConfigValuesToControls();
    saveConfigToStorage();
    showToast(i18n.t('toast.expAllDisabled'), 'info');
  });

  getButtonEl('btnResetDevParams')?.addEventListener('click', () => {
    Object.assign(appState.config, DEV_PARAM_DEFAULTS);
    applyConfigValuesToControls();
    saveConfigToStorage();
    showToast(i18n.t('toast.devResetDone'), 'success');
  });
}

export async function exportFullAuditZipAction(): Promise<void> {
  const orch = appState.orchestrator;
  if (!orch || orch.deliverables.size === 0) return;
  try {
    const blob = await AuditArchiveExporter.buildFullAuditZip(
      orch,
      {
        logs: appState.logs,
        feedItems: nestLiveState.feedItems
      },
      { files: adapters.files }
    );
    const ts = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    await triggerDownload(blob, `worker-ant-full-audit-${ts}.zip`);
    showToast(i18n.t('toast.auditZipExported'), 'success');
  } catch (err) {
    showToast(i18n.t('toast.exportFailed', { msg: err instanceof Error ? err.message : String(err) }), 'error');
  }
}

export async function exportFullAuditReportMdAction(): Promise<void> {
  const orch = appState.orchestrator;
  if (!orch || orch.deliverables.size === 0) return;
  try {
    const md = AuditArchiveExporter.buildFullWorkflowReportMarkdown(orch, {
      logs: appState.logs,
      feedItems: nestLiveState.feedItems
    });
    await triggerDownload(new Blob([md], { type: 'text/markdown;charset=utf-8' }), 'WORKFLOW_AUDIT_REPORT.md');
    showToast(i18n.t('toast.auditMdExported'), 'success');
  } catch (err) {
    showToast(i18n.t('toast.exportFailed', { msg: err instanceof Error ? err.message : String(err) }), 'error');
  }
}

export function switchWorkspaceTab(tabName: string): void {
  const resolved: AppStateRuntime['activeTab'] =
    tabName === 'debate' || tabName === 'relay' || tabName === 'deliverables' ? tabName : 'board';
  appState.activeTab = resolved;
  document.querySelectorAll('.workspace-tab-btn').forEach(btn => {
    const active = btn.getAttribute('data-tab') === resolved;
    btn.className = active
      ? 'workspace-tab-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 text-amber-200 border border-amber-500/40 transition whitespace-nowrap shrink-0'
      : 'workspace-tab-btn px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800 transition whitespace-nowrap shrink-0';
  });
  getEl('panelBoard')?.classList.toggle('hidden', resolved !== 'board');
  getEl('panelDebate')?.classList.toggle('hidden', resolved !== 'debate');
  getEl('panelRelay')?.classList.toggle('hidden', resolved !== 'relay');
  getEl('panelDeliverables')?.classList.toggle('hidden', resolved !== 'deliverables');
  if (resolved === 'debate') renderDebatePanel();
}

const providerPresetMap = new Map<string, { name: string; model: string; endpoint: string }>();

export function populateProviderPresets(): void {
  const sel = getSelectEl('presetProviderSelect');
  if (!sel) return;
  providerPresetMap.clear();
  const firstOpt = sel.querySelector('option[value=""]');
  sel.innerHTML = '';
  if (firstOpt) {
    sel.appendChild(firstOpt);
  } else {
    const ph = document.createElement('option');
    ph.value = '';
    ph.setAttribute('data-i18n', 'modals.presetSelectPlaceholder');
    ph.textContent = i18n.t('modals.presetSelectPlaceholder');
    sel.appendChild(ph);
  }
  for (const grp of MODEL_CATALOG) {
    const optgroup = document.createElement('optgroup');
    optgroup.label = grp.group;
    for (const item of grp.models) {
      const key = `${grp.group}::${item.id}::${item.endpoint || grp.endpoint || ''}`;
      providerPresetMap.set(key, {
        name: item.label.replace(/\s*\([^)]*\)\s*/g, '').trim(),
        model: item.id,
        endpoint: item.endpoint || grp.endpoint
      });
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = item.label;
      optgroup.appendChild(opt);
    }
    sel.appendChild(optgroup);
  }
}

export function getStandaloneEngineCode(): string {
  return `/**
 * 工蚁系统（Worker Ant Swarm 2.2.0 正式版）独立核心引擎脚本
 * 六层模块化架构：
 * 1. BrowserStorageAdapter / BrowserTransportAdapter / BrowserFileAdapter - 可插拔存储、传输与文件适配器
 * 2. I18nManager / DIMENSION_SPECS / MODEL_CATALOG / ApiBatchImporter / SwarmCheckpointStore / SkillHubStore / BrickQuarantineGate / BrickRegistryStore / McpClientManager / CollectiveMemoryStore
 * 3. BabelProtocolEngine / FileOutlineAnalyzer / AutoSegmenter / DecoherenceVerifier / PrecisionPatchApplier
 * 4. DopamineRewardLedger / TheaterScriptEngine / ShiftSchedulerPool / RelayContinuationEngine / ConsensusDebateEngine / AuditArchiveExporter
 * 5. WorkerAntOrchestrator - 金字塔并发流水线编排与确定性补丁闭环总控
 * 6. SimulationFactory - 内置全流程高仿真模拟演练工厂
 */

${BrowserStorageAdapter.toString()}

${BrowserTransportAdapter.toString()}

${BrowserFileAdapter.toString()}

${I18nManager.toString()}

const i18n = new I18nManager('zh-CN');

${getLanguageOutputDirective.toString()}

const DIMENSION_SPECS = ${JSON.stringify(DIMENSION_SPECS, null, 2)};

${getDimensionSpec.toString()}

const MODEL_CATALOG = ${JSON.stringify(MODEL_CATALOG, null, 2)};

${ApiBatchImporter.toString()}

${SwarmCheckpointStore.toString()}

${SkillHubStore.toString()}

${BrickQuarantineGate.toString()}

${BrickRegistryStore.toString()}

${McpClientManager.toString()}

${CollectiveMemoryStore.toString()}

${BabelProtocolEngine.toString()}

${FileOutlineAnalyzer.toString()}

${AutoSegmenter.toString()}

${DecoherenceVerifier.toString()}

${PrecisionPatchApplier.toString()}

${DopamineRewardLedger.toString()}

${TheaterScriptEngine.toString()}

${ShiftSchedulerPool.toString()}

${RelayContinuationEngine.toString()}

${ConsensusDebateEngine.toString()}

${AuditArchiveExporter.toString()}

${WorkerAntOrchestrator.toString()}

${SimulationFactory.toString()}
`;
}

/* ----------------------------------------------------------------------------
 * 11. 主工作台 DOM 事件与 1 秒冷却刷新统一注册入口
 * ---------------------------------------------------------------------------- */

let mainEventsInitialized = false;

export function initMainUiEvents(): void {
  if (mainEventsInitialized) return;
  mainEventsInitialized = true;

  getButtonEl('btnCloseCorsNotice')?.addEventListener('click', () => {
    getEl('realModeCorsNotice')?.classList.add('hidden');
  });

  getButtonEl('btnModeSim')?.addEventListener('click', () => {
    if (appState.running) {
      showToast(i18n.t('toast.cannotSwitchModeRunning'), 'warning');
      return;
    }
    setRunMode(true);
    showToast(i18n.t('toast.simModeOn'), 'info');
  });
  getButtonEl('btnModeReal')?.addEventListener('click', () => {
    if (appState.running) {
      showToast(i18n.t('toast.cannotSwitchModeRunning'), 'warning');
      return;
    }
    setRunMode(false);
    showToast(i18n.t('toast.realModeOn'), 'info');
  });

  getInputEl('refFileInput')?.addEventListener('change', async e => {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files || []);
    let count = 0;
    try {
      for (const f of files) {
        if (f.name.toLowerCase().endsWith('.zip')) {
          try {
            const entries = await readZipTextEntries(f);
            for (const entry of entries) {
              appState.refFiles.set(entry.path, entry.content);
              count++;
            }
          } catch (err) {
            showToast(
              i18n.t('toast.refZipError', { msg: err instanceof Error ? err.message : String(err) }),
              'error'
            );
          }
        } else {
          const safeName = DecoherenceVerifier.normalizeVirtualPath(f.name);
          if (!safeName) continue;
          appState.refFiles.set(safeName, await f.text());
          count++;
        }
      }
      renderRefFilesList();
      if (count > 0) showToast(i18n.t('toast.refLoaded', { count }), 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      input.value = '';
    }
  });

  getButtonEl('btnClearRefFiles')?.addEventListener('click', () => {
    appState.refFiles.clear();
    renderRefFilesList();
  });

  getButtonEl('btnStartSwarm')?.addEventListener('click', () => {
    void launchSwarm();
  });
  getButtonEl('btnStopSwarm')?.addEventListener('click', () => {
    appState.orchestrator?.stop();
    showToast(i18n.t('toast.stopSent'), 'warning');
  });
  getButtonEl('btnManualHandover')?.addEventListener('click', () => {
    if (!appState.pool || appState.pool.shiftCount <= 1) {
      showToast(i18n.t('toast.singleShiftOnly'), 'info');
      return;
    }
    appState.pool.advanceShift(i18n.t('toast.manualShiftReason'));
    renderLiveShiftPool();
    updateStatsCards();
    showToast(i18n.t('toast.manualHandover', { shift: appState.pool.activeShift }), 'success');
  });

  getButtonEl('btnOpenNestLive')?.addEventListener('click', openNestLiveModal);
  getButtonEl('btnMinimizeNestModal')?.addEventListener('click', closeNestLiveModal);
  getButtonEl('btnNestResume')?.addEventListener('click', () => {
    if (appState.running) return;
    if (!appState.orchestrator && pendingCheckpointSnapshot) {
      getButtonEl('btnResumeCheckpoint')?.click();
      return;
    }
    showToast(i18n.t('toast.resumingWork'), 'info');
    void launchSwarm({ resumePaused: true });
  });
  getButtonEl('btnNestStop')?.addEventListener('click', () => {
    appState.orchestrator?.stop();
    showToast(i18n.t('toast.emergencyStopSent'), 'warning');
  });
  getButtonEl('btnNestGoDeliverables')?.addEventListener('click', () => {
    closeNestLiveModal();
    switchWorkspaceTab('deliverables');
  });

  getInputEl('batchApiFileInput')?.addEventListener('change', async e => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      const ta = getTextareaEl('batchApiTextarea');
      if (ta) ta.value = content;
      showToast(i18n.t('toast.fileLoadedForImport', { name: file.name, chars: content.length }), 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      input.value = '';
    }
  });

  getSelectEl('dimensionSpecSelect')?.addEventListener('change', e => {
    const chosen = (e.currentTarget as HTMLSelectElement).value;
    if (chosen) {
      applyPromptTemplate(chosen);
    }
  });

  getButtonEl('btnFillPromptTemplate')?.addEventListener('click', () => {
    const currentVal = getSelectEl('dimensionSpecSelect')?.value || '';
    applyPromptTemplate(currentVal || 'general_office');
  });

  getInputEl('chkEnableSupervisor')?.addEventListener('change', e =>
    handleSupervisorSwitchChange((e.currentTarget as HTMLInputElement).checked)
  );
  getInputEl('chkEnableSupervisorPyramid')?.addEventListener('change', e =>
    handleSupervisorSwitchChange((e.currentTarget as HTMLInputElement).checked)
  );

  document.querySelectorAll('.scene-preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-scene-preset');
      if (key) applyScenePreset(key);
    });
  });

  getButtonEl('btnLocalBatchImport')?.addEventListener('click', () => {
    const raw = getTextareaEl('batchApiTextarea')?.value || '';
    const defProv = getSelectEl('batchDefaultProvider')?.value || 'auto';
    const realPool = appState.realPool;
    if (!realPool) return;
    const parsed = ApiBatchImporter.parseLocally(raw, defProv, realPool.shiftCount || 3, realPool.nodes.length);
    commitImportedApiNodes(parsed, i18n.t('toast.quickImportTag'));
  });

  getButtonEl('btnAiParseApiFile')?.addEventListener('click', async e => {
    const raw = (getTextareaEl('batchApiTextarea')?.value || '').trim();
    if (!raw) {
      showToast(i18n.t('toast.needPasteKeys'), 'warning');
      return;
    }
    const realPool = appState.realPool;
    if (!realPool) return;
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = i18n.t('modals.aiParsing');
    try {
      const bootstrapKey = (getInputEl('bootstrapParserKey')?.value || '').trim();
      const defProv = getSelectEl('batchDefaultProvider')?.value || 'auto';
      const parsed = await ApiBatchImporter.parseWithLightweightAI({
        rawText: raw,
        bootstrapKey,
        defaultProvider: defProv,
        poolNodes: realPool.nodes,
        relayEngine: appState.relayEngine,
        shiftCount: realPool.shiftCount || 3,
        startIndex: realPool.nodes.length
      });
      commitImportedApiNodes(parsed, i18n.t('toast.aiImportTag'));
    } catch (err) {
      showToast(
        i18n.t('toast.aiParseFailed', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    } finally {
      btn.disabled = false;
      btn.textContent = i18n.t('modals.btnAiImport');
    }
  });

  getButtonEl('btnLoadDemo')?.addEventListener('click', () => {
    if (appState.running) {
      openNestLiveModal();
      showToast(i18n.t('toast.demoAlreadyRunning'), 'info');
      return;
    }
    setRunMode(true);
    const curKey = getSelectEl('dimensionSpecSelect')?.value || 'general_office';
    const targetKey = curKey === 'custom' ? 'general_office' : curKey;
    applyPromptTemplate(targetKey);
    void launchSwarm();
  });

  getButtonEl('btnUserAccept')?.addEventListener('click', () => {
    appState.pausedByUser = false;
    appState.orchestrator?.acceptByUser();
    syncNestResumeButton();
    setSwarmHeadline('console.acceptedHeadline');
    switchWorkspaceTab('deliverables');
    showToast(i18n.t('toast.accepted'), 'success');
  });

  const feedbackModal = getEl('feedbackModal');
  getButtonEl('btnUserRework')?.addEventListener('click', () => {
    openFeedbackOrPatchModal(appState.selectedDeliverablePath || '', false);
  });
  getButtonEl('btnUserWritePatchForFile')?.addEventListener('click', () => {
    openFeedbackOrPatchModal(appState.selectedDeliverablePath || '', true);
  });
  getButtonEl('btnInsertUserPatchTpl')?.addEventListener('click', () => {
    const sel = getSelectEl('feedbackPatchTargetFile');
    const orch = appState.orchestrator;
    const sample =
      sel?.value && orch?.deliverables.has(sel.value)
        ? (orch.deliverables.get(sel.value)?.content || '').split('\n').slice(0, 3).join('\n')
        : '原文件中要替换的几行原文';
    const ta = getTextareaEl('userFeedbackTextarea');
    if (ta) {
      ta.value = `<<<<<<< SEARCH\n${sample}\n=======\n${sample}\n>>>>>>> REPLACE`;
      ta.focus();
    }
  });

  ['btnCloseFeedback', 'btnCancelFeedback'].forEach(id => {
    getButtonEl(id)?.addEventListener('click', () => setModalVisible(feedbackModal, false));
  });

  getButtonEl('btnSubmitFeedback')?.addEventListener('click', async () => {
    if (appState.running) return;
    const fb = (getTextareaEl('userFeedbackTextarea')?.value || '').trim();
    if (!fb) {
      showToast(i18n.t('toast.needFeedback'), 'warning');
      return;
    }
    setModalVisible(feedbackModal, false);

    if (/^<{5,}\s*(?:SEARCH|ORIGINAL|OLD|FIND)?/m.test(fb)) {
      const targetFile = getSelectEl('feedbackPatchTargetFile')?.value || appState.selectedDeliverablePath;
      if (!targetFile || !appState.orchestrator) {
        showToast(i18n.t('toast.needTargetFile'), 'warning');
        return;
      }
      try {
        await appState.orchestrator.applyUserPatchDirect(targetFile, fb);
        refreshAllWorkspaceViews();
        switchWorkspaceTab('deliverables');
        showToast(i18n.t('toast.userPatchApplied', { file: targetFile }), 'success');
      } catch (err) {
        showToast(
          i18n.t('toast.userPatchFailed', { msg: err instanceof Error ? err.message : String(err) }),
          'error'
        );
      }
      return;
    }

    hubHooks
      .captureCollectiveMemorySignal({
        source: 'client_rework',
        polarity: 'avoid',
        text: fb,
        contextTag: appState.selectedDeliverablePath || appState.orchestrator?.blueprint?.projectTitle || ''
      })
      .catch(() => {});

    switchWorkspaceTab('board');
    void launchSwarm({ userFeedback: fb });
  });

  getTextareaEl('deliverableCodeEditor')?.addEventListener('input', e => {
    const p = appState.selectedDeliverablePath;
    if (p && appState.orchestrator?.deliverables.has(p)) {
      const deliv = appState.orchestrator.deliverables.get(p);
      if (deliv) {
        const val = (e.currentTarget as HTMLTextAreaElement).value;
        deliv.content = val;
        const rec = appState.orchestrator.taskRecords.get(deliv.taskId);
        if (rec) rec.output = val;
      }
    }
  });

  getButtonEl('btnCopyDeliverable')?.addEventListener('click', () => {
    const text = getTextareaEl('deliverableCodeEditor')?.value || '';
    copyTextSafe(text);
    showToast(i18n.t('toast.copied', { path: appState.selectedDeliverablePath || '' }), 'success');
  });

  getButtonEl('btnDownloadSingleDeliverable')?.addEventListener('click', async () => {
    const p = appState.selectedDeliverablePath;
    if (!p || !appState.orchestrator?.deliverables.has(p)) return;
    try {
      const content = appState.orchestrator.deliverables.get(p)?.content || '';
      const fileName = p.split('/').pop() || 'deliverable.txt';
      await triggerDownload(new Blob([content], { type: 'text/plain;charset=utf-8' }), fileName);
      showToast(i18n.t('toast.singleDownloaded', { fileName }), 'success');
    } catch (err) {
      showToast(
        i18n.t('toast.exportFailed', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    }
  });

  getButtonEl('btnMergeExportChapters')?.addEventListener('click', async () => {
    const orch = appState.orchestrator;
    if (!orch || orch.deliverables.size === 0) return;
    try {
      const entries = Array.from(orch.deliverables.entries()).sort((a, b) =>
        a[0].localeCompare(b[0], 'zh-CN', { numeric: true })
      );
      const merged = entries
        .map(([path, info]) => `<!-- ================= ${path} ================= -->\n\n${info.content}`)
        .join('\n\n---\n\n');
      const titleSlug = (orch.blueprint?.projectTitle || 'worker-ant-merged')
        .replace(/[\\/:*?"<>|\s]+/g, '_')
        .slice(0, 32);
      const suffix = i18n.isEnglish() ? '_merged.md' : '_合集.md';
      await triggerDownload(new Blob([merged], { type: 'text/markdown;charset=utf-8' }), `${titleSlug}${suffix}`);
      showToast(i18n.t('toast.mergedExported', { count: entries.length }), 'success');
    } catch (err) {
      showToast(
        i18n.t('toast.exportFailed', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    }
  });

  getButtonEl('btnDiscardCheckpoint')?.addEventListener('click', async () => {
    pendingCheckpointSnapshot = null;
    try {
      await stores.checkpoints.clear();
    } catch {
      // 忽略清理异常
    }
    getEl('checkpointRestoreBanner')?.classList.add('hidden');
    showToast(i18n.t('toast.checkpointCleared'), 'info');
  });

  getButtonEl('btnResumeCheckpoint')?.addEventListener('click', async () => {
    if (!pendingCheckpointSnapshot || appState.running) return;
    if (!validateLiveApiReadiness()) return;

    const snap = pendingCheckpointSnapshot;
    pendingCheckpointSnapshot = null;
    getEl('checkpointRestoreBanner')?.classList.add('hidden');
    const promptInput = getTextareaEl('taskPromptInput');
    if (promptInput) promptInput.value = snap.userGoal || '';
    const dimSel = getSelectEl('dimensionSpecSelect');
    if (snap.dimensionKey && DIMENSION_SPECS[snap.dimensionKey] && dimSel) {
      dimSel.value = snap.dimensionKey;
    }
    const debateSel = getSelectEl('debateModeSelect');
    if (snap.debateMode && debateSel) {
      debateSel.value = snap.debateMode;
    }
    if (Array.isArray(snap.userRedlines) && snap.userRedlines.length > 0) {
      syncUserRedlinesToInput(snap.userRedlines);
    }
    if (snap.lang) {
      appState.config.lang = I18nManager.normalizeLang(snap.lang);
      i18n.setLang(appState.config.lang);
      saveConfigToStorage();
    }

    const runOpts = readRunOptionsFromUI({
      dimensionKey: snap.dimensionKey || 'custom'
    });

    const orch = createOrchestratorInstance(runOpts);
    appState.orchestrator = orch;
    orch.restoreFromSnapshot(snap);
    appState.activeDebateLedger = orch.debateHistory[orch.debateHistory.length - 1] || null;
    const resumedMaxIterations = Math.max(runOpts.maxIterations, orch.iteration || 1, orch.maxIterations || 1);
    refreshAllWorkspaceViews();
    const bpObj = snap.blueprint as { projectTitle?: string } | null | undefined;
    const rmObj = snap.roadmap as { projectTitle?: string } | null | undefined;
    pushNestFeed('arch', i18n.t('modals.liveResumingFeed', { title: bpObj?.projectTitle || rmObj?.projectTitle || '' }));

    await executeSwarmLifecycle({
      orch,
      pipelineArgs: {
        ...runOpts,
        activeBricks: runOpts.activeBricks.length > 0 ? runOpts.activeBricks : orch.activeBricks,
        activePackages: runOpts.activePackages.length > 0 ? runOpts.activePackages : orch.activePackages,
        activeMcpServers: runOpts.activeMcpServers.length > 0 ? runOpts.activeMcpServers : orch.activeMcpServers,
        maxIterations: resumedMaxIterations,
        userGoal: snap.userGoal || '',
        refFilesMap: appState.refFiles,
        activeSkills: hubHooks.getSelectedSkillsList(),
        resumeFromCheckpoint: true
      },
      runningLabelKey: 'taskCard.btnResuming',
      headlineKey: 'console.runningHeadline',
      resetTimer: true,
      forceOpenLive: false,
      isCheckpointResume: true
    });
  });

  getButtonEl('btnExportZip')?.addEventListener('click', async () => {
    const orch = appState.orchestrator;
    if (!orch || orch.deliverables.size === 0) return;
    try {
      const blob = await AuditArchiveExporter.buildCleanDeliveryZip(orch, {
        includeReadme: false,
        files: adapters.files
      });
      const ts = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      await triggerDownload(blob, `worker-ant-clean-delivery-${ts}.zip`);
      showToast(i18n.t('toast.cleanZipExported', { count: orch.deliverables.size }), 'success');
    } catch (err) {
      showToast(
        i18n.t('toast.exportFailed', { msg: err instanceof Error ? err.message : String(err) }),
        'error'
      );
    }
  });

  const auditExportMenuBtn = getButtonEl('btnExportAuditMenu');
  const auditExportDropdown = getEl('auditExportDropdown');
  auditExportMenuBtn?.addEventListener('click', e => {
    e.stopPropagation();
    if (auditExportMenuBtn.disabled || !auditExportDropdown) return;
    const willOpen = auditExportDropdown.classList.contains('hidden');
    if (willOpen) {
      const rect = auditExportMenuBtn.getBoundingClientRect();
      const alignLeft = rect.right < 256 && window.innerWidth - rect.left >= rect.right;
      auditExportDropdown.classList.toggle('left-0', alignLeft);
      auditExportDropdown.classList.toggle('right-0', !alignLeft);
    }
    auditExportDropdown.classList.toggle('hidden');
  });
  document.addEventListener('click', e => {
    if (!auditExportDropdown || auditExportDropdown.classList.contains('hidden')) return;
    const target = e.target as Node | null;
    if (target && !auditExportDropdown.contains(target) && target !== auditExportMenuBtn) {
      auditExportDropdown.classList.add('hidden');
    }
  });
  getButtonEl('btnExportAuditZip')?.addEventListener('click', () => {
    auditExportDropdown?.classList.add('hidden');
    void exportFullAuditZipAction();
  });
  getButtonEl('btnExportAuditMd')?.addEventListener('click', () => {
    auditExportDropdown?.classList.add('hidden');
    void exportFullAuditReportMdAction();
  });
  getButtonEl('btnDelivExportAuditZip')?.addEventListener('click', () => {
    void exportFullAuditZipAction();
  });
  getButtonEl('btnDelivExportAuditMd')?.addEventListener('click', () => {
    void exportFullAuditReportMdAction();
  });

  document.querySelectorAll('.workspace-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab');
      if (tab) switchWorkspaceTab(tab);
    });
  });

  document.querySelectorAll('.log-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      appState.logFilter = btn.getAttribute('data-log-filter') || 'all';
      document.querySelectorAll('.log-filter-btn').forEach(b => {
        const on = b === btn;
        b.classList.toggle('bg-indigo-600/30', on);
        b.classList.toggle('border-indigo-500/40', on);
        b.classList.toggle('bg-slate-950', !on);
      });
      renderRelayLogs();
    });
  });

  getButtonEl('btnOpenApiPool')?.addEventListener('click', openApiPoolModal);
  getButtonEl('btnOpenApiPoolFooter')?.addEventListener('click', openApiPoolModal);
  getButtonEl('btnCloseApiPool')?.addEventListener('click', () => setModalVisible('apiPoolModal', false));

  getInputEl('chkEnforceModelWhitelist')?.addEventListener('change', e => {
    appState.config.enforceModelWhitelist = Boolean((e.currentTarget as HTMLInputElement).checked);
    syncModelPolicyToPool();
    showToast(i18n.t(appState.config.enforceModelWhitelist ? 'toast.whitelistOnToast' : 'toast.whitelistOffToast'), 'info');
  });

  const addCustomAllowedModelsFromInput = (): void => {
    const input = getInputEl('customAllowedModelInput');
    const raw = (input?.value || '').trim();
    if (!raw) {
      showToast(i18n.t('toast.allowedModelsNeedInput'), 'warning');
      input?.focus();
      return;
    }
    const tokens = raw
      .split(/[\s,，;；]+/)
      .map(t => t.trim())
      .filter(Boolean);
    const list = Array.isArray(appState.config.allowedModels) ? [...appState.config.allowedModels] : [];
    const seen = new Set(list.map(m => ShiftSchedulerPool.normalizeModelId(m)));
    let added = 0;
    for (const tok of tokens) {
      const norm = ShiftSchedulerPool.normalizeModelId(tok);
      if (!seen.has(norm)) {
        seen.add(norm);
        list.push(tok);
        added++;
      }
    }
    appState.config.allowedModels = list;
    if (input) input.value = '';
    syncModelPolicyToPool();
    if (added > 0) {
      showToast(i18n.t('toast.allowedModelsAdded', { count: added }), 'success');
    }
  };

  getButtonEl('btnAddAllowedModel')?.addEventListener('click', addCustomAllowedModelsFromInput);
  getInputEl('customAllowedModelInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      addCustomAllowedModelsFromInput();
    }
  });

  getButtonEl('btnSyncRosterToWhitelist')?.addEventListener('click', () => {
    const realPool = appState.realPool;
    if (!realPool) return;
    const list = Array.isArray(appState.config.allowedModels) ? [...appState.config.allowedModels] : [];
    const seen = new Set(list.map(m => ShiftSchedulerPool.normalizeModelId(m)));
    let added = 0;
    for (const n of realPool.nodes) {
      if (!n.enabled) continue;
      for (const m of ShiftSchedulerPool.parseNodeModelList(n.model)) {
        const norm = ShiftSchedulerPool.normalizeModelId(m);
        if (!seen.has(norm)) {
          seen.add(norm);
          list.push(m);
          added++;
        }
      }
    }
    appState.config.allowedModels = list;
    syncModelPolicyToPool();
    showToast(i18n.t('toast.allowedModelsSynced', { count: added }), 'success');
  });

  getButtonEl('btnClearAllowedModels')?.addEventListener('click', () => {
    appState.config.allowedModels = [];
    syncModelPolicyToPool();
    showToast(i18n.t('toast.allowedModelsCleared'), 'info');
  });

  getSelectEl('presetProviderSelect')?.addEventListener('change', e => {
    const sel = e.currentTarget as HTMLSelectElement;
    const p = providerPresetMap.get(sel.value);
    if (!p) return;
    const nameEl = getInputEl('newNodeName');
    const modelEl = getInputEl('newNodeModel');
    const epEl = getInputEl('newNodeEndpoint');
    if (nameEl) nameEl.value = p.name;
    if (modelEl) modelEl.value = p.model;
    if (epEl) epEl.value = p.endpoint;
    sel.value = '';
  });

  getButtonEl('btnProbeEndpointModels')?.addEventListener('click', async e => {
    const epEl = getInputEl('newNodeEndpoint');
    const endpoint = (epEl?.value || '').trim();
    const apiKey = (getInputEl('newNodeKey')?.value || '').trim();
    if (!endpoint) {
      showToast(i18n.t('toast.probeNeedEndpoint'), 'warning');
      epEl?.focus();
      return;
    }
    const btn = e.currentTarget as HTMLButtonElement;
    const oldTxt = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳...';
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      let models: string[] = [];
      try {
        models = await RelayContinuationEngine.fetchAvailableModels(endpoint, apiKey, ctrl.signal, adapters.transport);
      } finally {
        clearTimeout(timer);
      }
      const modelEl = getInputEl('newNodeModel');
      const nameEl = getInputEl('newNodeName');
      if (models.length > 0) {
        if (modelEl) modelEl.value = models.slice(0, 3).join(', ');
        if (nameEl && !nameEl.value.trim()) {
          const prefix = ShiftSchedulerPool.isLocalEndpoint(endpoint)
            ? '本机模型'
            : ShiftSchedulerPool.extractEndpointHost(endpoint);
          nameEl.value = `${prefix} (${models[0].slice(0, 20)})`;
        }
        showToast(
          i18n.t('toast.probeSuccess', { count: models.length, models: models.slice(0, 3).join(', ') }),
          'success'
        );
      } else {
        if (modelEl) modelEl.value = 'auto';
        showToast(i18n.t('toast.probeFallbackAuto', { msg: '列表为空' }), 'info');
      }
    } catch (err) {
      const modelEl = getInputEl('newNodeModel');
      if (modelEl) modelEl.value = 'auto';
      showToast(
        i18n.t('toast.probeFallbackAuto', { msg: err instanceof Error ? err.message : String(err) }),
        'warning'
      );
    } finally {
      btn.disabled = false;
      btn.textContent = oldTxt;
    }
  });

  getButtonEl('btnAddApiNode')?.addEventListener('click', async e => {
    const btn = e.currentTarget as HTMLButtonElement;
    const realPool = appState.realPool;
    if (btn.disabled || !realPool) return;
    btn.disabled = true;
    try {
      const epEl = getInputEl('newNodeEndpoint');
      const keyEl = getInputEl('newNodeKey');
      const nameEl = getInputEl('newNodeName');
      const modelEl = getInputEl('newNodeModel');
      const endpoint = (epEl?.value || '').trim();
      const apiKey = (keyEl?.value || '').trim();
      let name = (nameEl?.value || '').trim();
      let model = (modelEl?.value || '').trim();
      const maxCallsPerShift = parseInt(getInputEl('newNodeMaxCalls')?.value || '5', 10) || 5;
      const cooldownSec = parseInt(getInputEl('newNodeCooldown')?.value || '25', 10) || 25;

      const roles: RoleKey[] = [];
      if (getInputEl('roleArch')?.checked) roles.push('architect');
      if (getInputEl('roleRev')?.checked) roles.push('reviewer');
      if (getInputEl('roleSup')?.checked) roles.push('supervisor');
      if (getInputEl('roleAnt')?.checked) roles.push('ant');

      if (!endpoint) {
        showToast(i18n.t('toast.needNodeFields'), 'warning');
        epEl?.focus();
        return;
      }
      if (roles.length === 0) {
        showToast(i18n.t('toast.needNodeRole'), 'warning');
        return;
      }

      const isLocal = ShiftSchedulerPool.isLocalEndpoint(endpoint);
      if (!model) {
        if (isLocal) {
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 3500);
            let detected: string[] = [];
            try {
              detected = await RelayContinuationEngine.fetchAvailableModels(
                endpoint,
                apiKey,
                ctrl.signal,
                adapters.transport
              );
            } finally {
              clearTimeout(timer);
            }
            model = detected.length > 0 ? detected[0] : 'auto';
          } catch {
            model = 'auto';
          }
        } else {
          model = ApiBatchImporter.inferLightModel(endpoint, 'auto');
        }
      }

      if (!name) {
        const host = ShiftSchedulerPool.extractEndpointHost(endpoint) || 'API';
        name = isLocal
          ? `本机小模型#${realPool.nodes.length + 1}`
          : `${host.split('.')[0]}-${realPool.nodes.length + 1}`;
      }

      realPool.nodes.push(
        ShiftSchedulerPool.createNode({ name, endpoint, apiKey, model, roles, maxCallsPerShift, cooldownSec })
      );

      if (appState.config.enforceModelWhitelist) {
        const list = Array.isArray(appState.config.allowedModels) ? [...appState.config.allowedModels] : [];
        const seen = new Set(list.map(m => ShiftSchedulerPool.normalizeModelId(m)));
        for (const m of ShiftSchedulerPool.parseNodeModelList(model)) {
          const norm = ShiftSchedulerPool.normalizeModelId(m);
          if (norm && norm !== 'auto' && !seen.has(norm)) {
            seen.add(norm);
            list.push(m);
          }
        }
        appState.config.allowedModels = list;
        realPool.setModelPolicy({ enforceModelWhitelist: true, allowedModels: list });
        appState.simPool?.setModelPolicy({ enforceModelWhitelist: true, allowedModels: list });
      } else {
        realPool.autoRebalanceShifts();
      }

      const isFirstLocalNode = isLocal && realPool.nodes.length === 1;
      if (isFirstLocalNode) {
        const concSel = getSelectEl('concurrencySelect');
        if (concSel) concSel.value = '1';
        appState.config.concurrencyLimit = 1;
      }

      if (nameEl) nameEl.value = '';
      if (modelEl) modelEl.value = '';
      if (keyEl) keyEl.value = '';
      renderModelWhitelistPanel();
      renderModalApiNodes();
      renderLiveShiftPool();
      saveConfigToStorage();
      showToast(i18n.t(isFirstLocalNode ? 'toast.localMemberAddedTip' : 'toast.memberAdded', { name }), 'success');
    } finally {
      btn.disabled = false;
    }
  });

  getButtonEl('btnAutoAssignRoles')?.addEventListener('click', () => {
    const realPool = appState.realPool;
    if (!realPool) return;
    realPool.autoAssignRolesByStrength();
    renderModalApiNodes();
    renderLiveShiftPool();
    saveConfigToStorage();
    showToast(i18n.t('toast.rolesAutoLocked'), 'success');
  });

  getButtonEl('btnAllRolesOpen')?.addEventListener('click', () => {
    const realPool = appState.realPool;
    if (!realPool) return;
    realPool.nodes.forEach(n => {
      n.roles = ['architect', 'supervisor', 'reviewer', 'ant'];
    });
    realPool.autoRebalanceShifts();
    renderModalApiNodes();
    renderLiveShiftPool();
    saveConfigToStorage();
    showToast(i18n.t('toast.rolesUnlocked'), 'info');
  });

  getButtonEl('btnClearAllMembers')?.addEventListener('click', () => {
    const realPool = appState.realPool;
    if (!realPool) return;
    expandedMemberModelPickers.clear();
    realPool.nodes = [];
    realPool.autoRebalanceShifts();
    renderModalApiNodes();
    renderLiveShiftPool();
    saveConfigToStorage();
    showToast(i18n.t('toast.allMembersCleared'), 'info');
  });

  getButtonEl('btnSavePoolConfig')?.addEventListener('click', () => {
    let nextCont = (getInputEl('cfgContSymbol')?.value || '').trim() || '<<<ANT_RELAY_CONT>>>';
    let nextDone = (getInputEl('cfgDoneSymbol')?.value || '').trim() || '<<<ANT_TASK_DONE>>>';
    if (nextCont === nextDone) {
      if (nextDone === '<<<ANT_TASK_DONE>>>') {
        nextCont = '<<<ANT_RELAY_CONT>>>';
      } else {
        nextDone = '<<<ANT_TASK_DONE>>>';
      }
    }
    appState.config.contSymbol = nextCont;
    appState.config.doneSymbol = nextDone;
    appState.config.maxTokensPerBaton = Math.max(
      0,
      parseInt(getInputEl('cfgMaxTokensBaton')?.value || '0', 10) || 0
    );

    appState.realPool?.autoRebalanceShifts();
    appState.simPool?.autoRebalanceShifts();
    if (appState.relayEngine) {
      appState.relayEngine.contSymbol = appState.config.contSymbol;
      appState.relayEngine.doneSymbol = appState.config.doneSymbol;
      appState.relayEngine.maxTokensPerBaton = appState.config.maxTokensPerBaton;
    }

    syncSymbolBadges();
    saveConfigToStorage();
    renderLiveShiftPool();
    setModalVisible('apiPoolModal', false);
    showToast(i18n.t('toast.poolSaved'), 'success');
  });

  getButtonEl('btnCloseInspector')?.addEventListener('click', () => setModalVisible('inspectorModal', false));

  getButtonEl('btnViewEngineJs')?.addEventListener('click', () => {
    const pre = getEl('engineJsPre');
    if (pre) pre.textContent = getStandaloneEngineCode();
    setModalVisible('jsEngineModal', true);
  });

  getButtonEl('btnCloseEngineJs')?.addEventListener('click', () => setModalVisible('jsEngineModal', false));

  getButtonEl('btnCopyEngineJs')?.addEventListener('click', () => {
    copyTextSafe(getStandaloneEngineCode());
    showToast(i18n.t('toast.engineCopied'), 'success');
  });

  getButtonEl('btnResetSwarm')?.addEventListener('click', () => {
    appState.orchestrator?.stop({ discard: true });
    void adapters.files.releaseWakeLock();
    pendingCheckpointSnapshot = null;
    stores.checkpoints.clear().catch(() => {});
    getEl('checkpointRestoreBanner')?.classList.add('hidden');
    stopNestTimer();
    nestLiveState.elapsedMs = 0;
    appState.pausedByUser = false;
    appState.bossPenaltyFormOpen = false;
    appState.orchestrator = null;
    appState.logs = [];
    appState.selectedDeliverablePath = null;
    appState.activeDebateLedger = null;
    appState.currentStep = '';
    appState.relayEngine?.resetRuntimeCaps?.();
    getEl('auditExportDropdown')?.classList.add('hidden');
    const milestonePreviewFrame = getEl<HTMLIFrameElement>('milestonePreviewFrame');
    if (milestonePreviewFrame) milestonePreviewFrame.srcdoc = '';
    setModalVisible('consensusApprovalModal', false);
    setModalVisible('milestoneReviewModal', false);
    setModalVisible('externalBrainBridgeModal', false);
    nestLiveState.feedItems = [];
    updateNestProgress(0, i18n.t('modals.liveWaiting'));
    const timerEl = getEl('nestLiveTimer');
    if (timerEl) timerEl.textContent = '00:00';
    const footerEl = getEl('nestFooterHint');
    if (footerEl) footerEl.textContent = i18n.t('modals.liveFooterHint');
    updateNestLane('arch', i18n.t('pyramid.pmBadge'), i18n.t('pyramid.pmDesc'));
    updateNestLane('sup', i18n.t('pyramid.supBadge'), i18n.t('pyramid.supDesc'));
    updateNestLane('ant', i18n.t('pyramid.antBadge'), i18n.t('pyramid.antDesc'));

    appState.realPool?.resetRuntimeStats();
    appState.simPool?.resetRuntimeStats();

    setSwarmRunningUI(false);
    setSwarmHeadline('console.resetHeadline');
    refreshAllWorkspaceViews();
    showToast(i18n.t('toast.resetDone'), 'info');
  });

  setInterval(() => {
    const pools = [appState.realPool, appState.simPool].filter((p): p is ShiftSchedulerPool => Boolean(p));
    if (pools.length === 0) return;
    let needRender = false;
    for (const p of pools) {
      const hasResting = p.nodes.some(n => n.status === 'resting');
      const woken = p.refreshCooldowns();
      if (p === appState.pool && (hasResting || woken)) needRender = true;
    }
    if (needRender) {
      renderLiveShiftPool();
    }
  }, 1000);

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const dropdown = getEl('auditExportDropdown');
    if (dropdown && !dropdown.classList.contains('hidden')) {
      dropdown.classList.add('hidden');
      return;
    }
    const extBrainModal = getEl('externalBrainBridgeModal');
    if (extBrainModal && !extBrainModal.classList.contains('hidden')) {
      showToast(i18n.t('toast.waitingExtBrainEsc'), 'warning');
      return;
    }
    const milestoneModal = getEl('milestoneReviewModal');
    if (milestoneModal && !milestoneModal.classList.contains('hidden')) {
      showToast(i18n.t('toast.waitingMilestoneEsc'), 'warning');
      return;
    }
    const approvalModal = getEl('consensusApprovalModal');
    if (approvalModal && !approvalModal.classList.contains('hidden')) {
      showToast(i18n.t('toast.waitingApprovalEsc'), 'warning');
      return;
    }
    const modalIds = [
      'memoryHubModal',
      'mcpHubModal',
      'brickHubModal',
      'skillHubModal',
      'manualModal',
      'inspectorModal',
      'feedbackModal',
      'jsEngineModal',
      'apiPoolModal',
      'antNestLiveModal'
    ];
    for (const id of modalIds) {
      const m = getEl(id);
      if (m && !m.classList.contains('hidden')) {
        setModalVisible(m, false);
        break;
      }
    }
  });
}
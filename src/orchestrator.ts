/* ============================================================================
 * 模块 5：金字塔任务编排总控层（WorkerAntOrchestrator）
 * ============================================================================ */

import {
  createBrowserAdapters,
  createHeadlessAdapters,
  type ApprovedPackageEntry,
  type BlueprintDepartment,
  type BlueprintSpec,
  type BlueprintTask,
  type BrickEntry,
  type CollectiveMemoryProfile,
  type DebateLedgerData,
  type DeliverableEntry,
  type LangCode,
  type McpServerConfig,
  type RoleKey,
  type RuntimeAdapters,
  type SkillEntry,
  type SwarmLogCategory
} from './adapters';
import { I18nManager, getDimensionSpec, getLanguageOutputDirective } from './config-i18n';
import {
  BrickRegistryStore,
  CollectiveMemoryStore,
  createStores,
  type SwarmCheckpointSnapshot,
  type SwarmStores
} from './stores';
import {
  AutoSegmenter,
  BabelProtocolEngine,
  DecoherenceVerifier,
  FileOutlineAnalyzer,
  PrecisionPatchApplier,
  type AutoSegmentRelayLike,
  type FunctionalVoteResult,
  type IframeSandboxResult,
  type PatchAppliedDetail,
  type PatchApplyResult,
  type PatchBlock,
  type RegressionAssertionSpec,
  type SandboxSelfCheckSummary
} from './analysis-patch';
import {
  ConsensusDebateEngine,
  DopamineRewardLedger,
  RelayContinuationEngine,
  ShiftSchedulerPool,
  TheaterScriptEngine,
  type ApiNodeRuntime,
  type AuditPatchHistoryEntry,
  type AuditTaskRecordLike,
  type ComputeTier,
  type DebateOrchestratorLike,
  type DopamineEventResult,
  type DopamineGhostEval,
  type RelayBatonTraceEntry,
  type RelayNodeTraceEntry,
  type RelayRunResult,
  type ShiftAcquireOptions,
  type StrategyGeneResult,
  type UserApprovalDecision
} from './runtime-debate';
import { SimulationFactory } from './simulation';

export {
  getDimensionSpec,
  getLanguageOutputDirective,
  BrickRegistryStore,
  CollectiveMemoryStore,
  AutoSegmenter,
  BabelProtocolEngine,
  DecoherenceVerifier,
  FileOutlineAnalyzer,
  PrecisionPatchApplier,
  ConsensusDebateEngine,
  DopamineRewardLedger,
  RelayContinuationEngine,
  ShiftSchedulerPool,
  TheaterScriptEngine,
  SimulationFactory
};
export type {
  ApprovedPackageEntry,
  BlueprintDepartment,
  BlueprintSpec,
  BlueprintTask,
  BrickEntry,
  CollectiveMemoryProfile,
  DebateLedgerData,
  DeliverableEntry,
  LangCode,
  McpServerConfig,
  RoleKey,
  RuntimeAdapters,
  SkillEntry,
  SwarmLogCategory,
  SwarmCheckpointSnapshot,
  SwarmStores,
  FunctionalVoteResult,
  IframeSandboxResult,
  PatchAppliedDetail,
  RegressionAssertionSpec,
  SandboxSelfCheckSummary,
  ApiNodeRuntime,
  AuditPatchHistoryEntry,
  AuditTaskRecordLike,
  ComputeTier,
  DebateOrchestratorLike,
  DopamineEventResult,
  DopamineGhostEval,
  RelayBatonTraceEntry,
  RelayNodeTraceEntry,
  RelayRunResult,
  ShiftAcquireOptions,
  StrategyGeneResult,
  UserApprovalDecision
};

/* ----------------------------------------------------------------------------
 * 1. 核心编排接口类型定义
 * ---------------------------------------------------------------------------- */

export type ScenePreset = 'solo' | 'standard' | 'heavy';

export type MilestoneMode = 'auto' | 'single' | 'multi';

export interface ExternalBrainNodesConfig {
  blueprint: boolean;
  race: boolean;
  finalQa: boolean;
}

export interface ExternalBrainDecision {
  action: 'apply' | 'fallback';
  parsed?: Record<string, unknown> | null;
}

export interface MilestoneItem {
  index: number;
  id: string;
  title: string;
  goal: string;
  scopeNote: string;
  acceptanceCriteria: string;
  status: 'pending' | 'running' | 'completed';
  gateStage?: number;
}

export interface MilestoneRoadmap {
  projectTitle: string;
  overallVision: string;
  stageGate3A?: boolean;
  milestones: MilestoneItem[];
}

export interface MilestoneSnapshotEntry {
  index: number;
  id: string;
  title: string;
  completedAt: string;
  deliverables: Array<[string, DeliverableEntry]>;
  sharedSchema: string;
  qaScore: number | null;
  visualSummary: string;
  regressionCount: number;
}

export interface MilestoneDecision {
  action: 'next' | 'finish' | 'rework_current' | 'append_milestone';
  feedback?: string;
  nextMilestoneTitle?: string;
  nextMilestoneGoal?: string;
  unlockFiles?: string[];
  raceChoice?: 'A' | 'B' | 'stitch';
  stitchMap?: Record<string, 'A' | 'B'> | null;
}

export interface RequirementSpecData {
  coreGoal: string;
  mustHaves: string[];
  hardConstraints: string[];
  explicitStyle: string;
}

export interface PreferenceAlignmentReport {
  styleDirectives: string[];
  avoidRules: string[];
  skippedConflicts: string[];
}

export interface BabelPurityWarning {
  filePath: string;
  taskId: string;
  findings: string[];
  summary: string;
}

export interface McpCallLogEntry {
  time: string;
  serverId: string;
  serverName: string;
  toolName: string;
  argsPreview: string;
  ok: boolean;
  chars: number;
  truncated: boolean;
  preview: string;
}

export interface McpToolExecutionResult {
  ok: boolean;
  text: string;
  truncated: boolean;
  serverId: string;
  serverName: string;
  toolName: string;
}

export interface TaskRecordRuntime extends BlueprintTask {
  antNumber: number;
  deptId: string;
  deptName: string;
  routedViaSupervisor: boolean;
  milestoneIndex: number;
  status: 'queued' | 'running' | 'relaying' | 'reworking' | 'submitted' | 'approved';
  output: string;
  isolatedPrompt: string;
  relayTrace: RelayBatonTraceEntry[];
  patchHistory: AuditPatchHistoryEntry[];
  assignedNodes: RelayNodeTraceEntry[];
  supervisorNote: string;
  reworkCount: number;
  baseContentForExtension?: string;
  assembledFromBrick?: {
    id: string;
    name: string;
    appliedKeys: string[];
    interfaceSummary: string;
  };
  babelPurityWarnings?: string[];
  _slidingReviewedSig?: string;
}

export interface DepartmentStateRuntime {
  complexity: 'simple' | 'complex';
  routedViaSupervisor: boolean;
  supervisorStatus: 'splitting' | 'pending' | 'checking' | 'reworking' | 'approved' | 'bypassed';
  supervisorNode: string | null;
  supervisorReport: string;
}

export interface QaReportData {
  iteration: number;
  nodeName: string;
  accepted: boolean;
  score: number;
  summary: string;
  newTasks: Array<Record<string, unknown>>;
  reworkOrders: Array<Record<string, unknown>>;
  ghostEval?: DopamineGhostEval;
}

export interface StudioBranchSummary {
  label: string;
  studioKey: string;
  studioName: string;
  score: number;
  probePass: boolean;
  fileCount: number;
  files: string[];
  summary: string;
}

export interface StudioExecutionStateSnapshot {
  blueprint: BlueprintSpec | null;
  iteration: number;
  finalDebatedInIter: number;
  deliverables: Map<string, DeliverableEntry>;
  taskRecords: Map<string, TaskRecordRuntime>;
  departmentStates: Map<string, DepartmentStateRuntime>;
  decoherenceResults: Map<string, FunctionalVoteResult>;
  latestQaReport: QaReportData | null;
  latestIframeProbe: IframeSandboxResult | null;
  babelPurityWarnings: BabelPurityWarning[];
}

export interface StudioRaceReportData {
  milestoneId: string;
  planA: StudioBranchSummary | null;
  planB: StudioBranchSummary | null;
  recommended: 'A' | 'B';
  _states?: {
    A?: StudioExecutionStateSnapshot;
    B?: StudioExecutionStateSnapshot;
  };
}

export interface DramaEventEntry {
  time: string;
  eventKey: string;
  text: string;
  mode: 'template' | 'commentator';
  payload?: Record<string, unknown>;
  isCommentator?: boolean;
}

export interface OrchestratorCallbacks {
  onStep?: (step: string) => void;
  onLane?: (lane: 'arch' | 'sup' | 'ant', title: string, detail: string) => void;
  onNestFeed?: (type: string, text: string) => void;
  onLog?: (category: SwarmLogCategory, msg: string) => void;
  onProgress?: (pct: number, detail: string) => void;
  onUpdate?: () => void;
  onDebateUpdate?: (ledger: DebateLedgerData) => void;
  onDramaEvent?: (evt: DramaEventEntry) => void;
  onRequestUserApproval?: (
    ledger: DebateLedgerData,
    ctx: {
      signal: AbortSignal | null;
      consult: ((question: string, target?: string, consultLang?: string) => Promise<Record<string, unknown>>) | null;
    }
  ) => Promise<UserApprovalDecision> | UserApprovalDecision;
  onMilestoneReady?: (
    report: Record<string, unknown>,
    ctx: { signal: AbortSignal | null }
  ) => Promise<MilestoneDecision> | MilestoneDecision;
  onExternalBrainBridge?: (
    payload: Record<string, unknown>,
    ctx: { signal: AbortSignal | null }
  ) => Promise<ExternalBrainDecision> | ExternalBrainDecision;
}

export interface OrchestratorOptions {
  adapters?: RuntimeAdapters;
  stores?: SwarmStores;
  pool?: ShiftSchedulerPool;
  relayEngine?: RelayContinuationEngine;
  callbacks?: OrchestratorCallbacks;
  isSimulation?: boolean;
  getSupervisorEnabled?: (() => boolean) | null;
  dimensionKey?: string;
  scenePreset?: ScenePreset | string;
  concurrencyLimit?: number;
  decoherencePaths?: number;
  directReadLimit?: number;
  strictSearchReplace?: boolean;
  enableWorkerSandbox?: boolean;
  autoSegment?: boolean;
  debateMode?: 'co_create' | 'critique_only' | string;
  enableBlueprintDebate?: boolean;
  enableFinalDebate?: boolean;
  requireUserApproval?: boolean;
  userRedlines?: string[];
  activeSkills?: SkillEntry[];
  debateMaxRounds?: number;
  lang?: LangCode | string;
  maxIterations?: number;
  milestoneMode?: MilestoneMode | string;
  targetMilestones?: number;
  pauseBetweenMilestones?: boolean;
  expDopamine?: boolean;
  expRedWhiteFace?: boolean;
  expBlindBlueprint?: boolean;
  expHorseRacing?: boolean;
  expElimination?: boolean;
  expStageGate3A?: boolean;
  expDramaScript?: boolean;
  expExternalBrain?: boolean;
  extBrainNodes?: Partial<ExternalBrainNodesConfig>;
  expBabelEngine?: boolean;
  babelMode?: 'symbolic_lite' | 'ultra_dense' | string;
  babelApplyToWorkers?: boolean;
  babelAutoGlossary?: boolean;
  babelStrictPurity?: boolean;
  dramaTheaterMode?: 'template' | 'commentator' | string;
  devParams?: Record<string, unknown>;
  enableModularAssembly?: boolean;
  activeBricks?: BrickEntry[];
  activePackages?: ApprovedPackageEntry[];
  enableMcpTools?: boolean;
  activeMcpServers?: McpServerConfig[];
  enableCollectiveMemory?: boolean;
  collectiveMemoryProfile?: CollectiveMemoryProfile | null;
}

export interface ReviewWithToolsParams {
  taskLabel: string;
  role: RoleKey;
  computeTier: ComputeTier;
  systemPrompt: string;
  initialUserPrompt: string;
  scopeFilesMap?: Map<string, string>;
  outputMode?: 'text' | 'json' | 'review_patch';
  maxToolRounds?: number;
  maxRelayBatons?: number;
  excludeModel?: string | null;
  excludeHost?: string | null;
  simulationHandler?:
    | ((ctx: {
        baton: number;
        node: ApiNodeRuntime;
        messages: Array<{ role: string; content: string }>;
        contSymbol: string;
        doneSymbol: string;
      }) => Promise<{ text: string; finishReason?: 'stop' | 'length' | string }>)
    | null;
}

export interface ReviewWithToolsResult {
  res: RelayRunResult | undefined;
  parsed: Record<string, unknown> | null;
}

export interface ActiveExpFlags {
  expDopamine: boolean;
  expRedWhiteFace: boolean;
  expBlindBlueprint: boolean;
  expHorseRacing: boolean;
  expElimination: boolean;
  expStageGate3A: boolean;
  expDramaScript: boolean;
  expExternalBrain: boolean;
  expBabelEngine: boolean;
}

export interface GeneRuntimeOverrides {
  temperatureOverride?: number | null;
  topPOverride?: number;
  acquireOptions?: ShiftAcquireOptions;
  genePromptBlock?: string;
}

export interface PipelineRunParams extends Partial<OrchestratorOptions> {
  userGoal: string;
  refFilesMap?: Map<string, string>;
  maxRelayBatons?: number;
  userFeedback?: string;
  resumeFromCheckpoint?: boolean;
}

/* ----------------------------------------------------------------------------
 * 2. WorkerAntOrchestrator（多角色并行流水线、共识调度与精准补丁编排总控）
 * ---------------------------------------------------------------------------- */

/** 多角色并行流水线、共识调度与精准补丁编排总控 */
export class WorkerAntOrchestrator {
  static readonly LIMITS = Object.freeze({
    compactBudgetChars: 4500,
    iframeProbeTimeoutSimMs: 1800,
    iframeProbeTimeoutRealMs: 3000,
    mcpMaxResultLocal: 1200,
    mcpMaxResultCloud: 3500,
    mcpMaxLogEntries: 80,
    mcpMaxToolRounds: 2,
    minDepthMediumChars: 1500,
    minDepthHighChars: 2800,
    minDepthMaxChars: 12000,
    patchShrinkMinOrigChars: 200,
    patchShrinkMinRatio: 0.4,
    slidingWindowMaxChars: 50000,
    slidingWindowOverlapCap: 2000,
    maxPreservedStrengths: 10,
    maxPatchTombstones: 3,
    maxFusePerMilestone: 1,
    localMaxTemp: 0.65,
    cloudMaxTemp: 0.80
  });

  static readonly PROMPT_CLAUSES = Object.freeze({
    cleanDeliveryPatch:
      '【交付洁净铁律】：补丁替换后的目标成品必须如原生一次写就般自然整洁，严禁写入“按补丁修改”“修复了某问题”“AI 审校备注”等任何过程性施工痕迹。',
    searchReplaceFormat:
      '<<<<<<< SEARCH\n从原文一字不差复制的唯一片段\n=======\n修正后的片段\n>>>>>>> REPLACE'
  });

  public readonly adapters: RuntimeAdapters;
  public readonly stores: SwarmStores;
  public pool: ShiftSchedulerPool;
  public relayEngine: RelayContinuationEngine;
  public callbacks: OrchestratorCallbacks;
  public isSimulation: boolean;
  public getSupervisorEnabled: () => boolean;
  public scenePreset: ScenePreset;
  public abortController: AbortController | null;
  public userAcceptedEarly: boolean;
  public stoppedByUser: boolean;
  public discarded: boolean;
  public blueprintDebateCompleted: boolean;
  public supervisorSplitCompleted: boolean;
  public finalDebatedInIter: number;

  public dimensionKey: string;
  public concurrencyLimit: number;
  public decoherencePaths: number;
  public directReadLimit: number;
  public strictSearchReplace: boolean;
  public enableWorkerSandbox: boolean;
  public autoSegment: boolean;
  public debateMode: 'co_create' | 'critique_only';
  public enableBlueprintDebate: boolean;
  public enableFinalDebate: boolean;
  public requireUserApproval: boolean;
  public userRedlines: string[];
  public debateMaxRounds: number;
  public lang: LangCode;
  public activeSkills: SkillEntry[];
  public enableModularAssembly: boolean;
  public activeBricks: BrickEntry[];
  public activePackages: ApprovedPackageEntry[];
  public enableMcpTools: boolean;
  public activeMcpServers: McpServerConfig[];
  public enableCollectiveMemory: boolean;
  public collectiveMemoryProfile: CollectiveMemoryProfile | null;
  public requirementSpec: RequirementSpecData | null;
  public effectivePreferenceDirective: string;
  public preferenceAlignmentReport: PreferenceAlignmentReport | null;
  public brickAssemblyCount: number;
  public mcpCallLogs: McpCallLogEntry[];
  public debateHistory: DebateLedgerData[];
  public refFilesMap: Map<string, string>;
  public lastArchitectMeta: RelayNodeTraceEntry | null;

  public expDopamine: boolean;
  public expRedWhiteFace: boolean;
  public expBlindBlueprint: boolean;
  public expHorseRacing: boolean;
  public expElimination: boolean;
  public expStageGate3A: boolean;
  public expDramaScript: boolean;
  public expExternalBrain: boolean;
  public extBrainNodes: ExternalBrainNodesConfig;
  public expBabelEngine: boolean;
  public babelMode: 'symbolic_lite' | 'ultra_dense';
  public babelApplyToWorkers: boolean;
  public babelAutoGlossary: boolean;
  public babelStrictPurity: boolean;
  public babelPurityWarnings: BabelPurityWarning[];
  public dramaTheaterMode: 'template' | 'commentator';
  public devParams: Record<string, unknown>;
  public dopamineLedger: DopamineRewardLedger;
  public activeStrategyGene: StrategyGeneResult;
  public studioGenes: Record<'studio_alpha' | 'studio_beta', StrategyGeneResult>;
  public studioRaceReport: StudioRaceReportData | null;
  public preservedStrengths: string[];
  public frozenSharedSchema: string;
  public pendingFuseReset: boolean;
  public milestoneFuseCount: Record<string, number>;
  public _soloSuspendedFlags: Set<string>;
  public _isHorseRacingActive: boolean;

  public milestoneMode: MilestoneMode;
  public targetMilestones: number;
  public pauseBetweenMilestones: boolean;
  public roadmap: MilestoneRoadmap | null;
  public currentMilestoneIndex: number;
  public milestoneBlueprintIndex: number;
  public frozenFiles: Set<string>;
  public milestoneSnapshots: MilestoneSnapshotEntry[];
  public regressionAssertions: RegressionAssertionSpec[];

  public userGoal: string;
  public activeAntWorkers: number;
  public activeSupervisors: number;

  public blueprint: BlueprintSpec | null;
  public sharedSchema: string;
  public deliverables: Map<string, DeliverableEntry>;
  public taskRecords: Map<string, TaskRecordRuntime>;
  public departmentStates: Map<string, DepartmentStateRuntime>;
  public decoherenceResults: Map<string, FunctionalVoteResult>;
  public iteration: number;
  public maxIterations: number;
  public totalRelays: number;
  public totalPatchesApplied: number;
  public latestQaReport: QaReportData | null;
  public latestIframeProbe: IframeSandboxResult | null;

  constructor(options: OrchestratorOptions = {}) {
    const {
      adapters,
      stores,
      pool,
      relayEngine,
      callbacks,
      isSimulation = true,
      getSupervisorEnabled = null,
      scenePreset = 'standard',
      debateMode = 'critique_only',
      enableBlueprintDebate = true,
      enableFinalDebate = true,
      requireUserApproval = false,
      userRedlines = [],
      debateMaxRounds = 2,
      lang = 'zh-CN',
      milestoneMode = 'auto',
      targetMilestones = 0,
      pauseBetweenMilestones = false,
      expDopamine = false,
      expRedWhiteFace = false,
      expBlindBlueprint = false,
      expHorseRacing = false,
      expElimination = false,
      expStageGate3A = false,
      expDramaScript = false,
      expExternalBrain = false,
      extBrainNodes = { blueprint: true, race: false, finalQa: false },
      expBabelEngine = false,
      babelMode = 'symbolic_lite',
      babelApplyToWorkers = false,
      babelAutoGlossary = false,
      babelStrictPurity = true,
      dramaTheaterMode = 'template',
      devParams = {},
      enableModularAssembly = true,
      activeBricks = [],
      activePackages = [],
      enableMcpTools = false,
      activeMcpServers = [],
      enableCollectiveMemory = true,
      collectiveMemoryProfile = null
    } = options;

    this.adapters = adapters ?? (typeof window === 'undefined' ? createHeadlessAdapters() : createBrowserAdapters());
    this.stores =
      stores ??
      createStores(this.adapters, {
        sandboxHooks: {
          sandboxSelfCheck: (fp, code) => DecoherenceVerifier.sandboxSelfCheck(fp, code),
          runInWorkerSandbox: (fp, code, ms) => DecoherenceVerifier.runInWorkerSandbox(fp, code, ms)
        },
        extractInterfaceSummary: (fp, code) => FileOutlineAnalyzer.extractInterfaceSummary(fp, code)
      });
    this.pool = pool ?? new ShiftSchedulerPool([]);
    this.relayEngine = relayEngine ?? new RelayContinuationEngine(this.pool, { transport: this.adapters.transport });
    this.callbacks = callbacks || {};
    this.isSimulation = isSimulation;
    this.getSupervisorEnabled = getSupervisorEnabled || (() => true);
    this.scenePreset = scenePreset === 'solo' || scenePreset === 'heavy' ? scenePreset : 'standard';
    this.abortController = null;
    this.userAcceptedEarly = false;
    this.stoppedByUser = false;
    this.discarded = false;
    this.blueprintDebateCompleted = false;
    this.supervisorSplitCompleted = false;
    this.finalDebatedInIter = 0;

    this.dimensionKey = 'general_office';
    this.concurrencyLimit = 4;
    this.decoherencePaths = 1;
    this.directReadLimit = 0;
    this.strictSearchReplace = true;
    this.enableWorkerSandbox = true;
    this.autoSegment = true;
    this.debateMode = debateMode === 'co_create' ? 'co_create' : 'critique_only';
    this.enableBlueprintDebate = Boolean(enableBlueprintDebate);
    this.enableFinalDebate = Boolean(enableFinalDebate);
    this.requireUserApproval = Boolean(requireUserApproval);
    this.userRedlines = Array.isArray(userRedlines) ? [...userRedlines] : [];
    this.debateMaxRounds = Math.max(1, Number(debateMaxRounds) || 2);
    this.lang = I18nManager.normalizeLang(lang);
    this.activeSkills = [];
    this.enableModularAssembly = enableModularAssembly !== false;
    this.activeBricks = Array.isArray(activeBricks) ? activeBricks.filter(Boolean) : [];
    this.activePackages = Array.isArray(activePackages) ? activePackages.filter(Boolean) : [];
    this.enableMcpTools = Boolean(enableMcpTools);
    this.activeMcpServers = Array.isArray(activeMcpServers) ? activeMcpServers.filter(Boolean) : [];
    this.enableCollectiveMemory = enableCollectiveMemory !== false;
    this.collectiveMemoryProfile = collectiveMemoryProfile || null;
    this.requirementSpec = null;
    this.effectivePreferenceDirective = '';
    this.preferenceAlignmentReport = null;
    this.brickAssemblyCount = 0;
    this.mcpCallLogs = [];
    this.debateHistory = [];
    this.refFilesMap = new Map();
    this.lastArchitectMeta = null;

    this.expDopamine = Boolean(expDopamine);
    this.expRedWhiteFace = Boolean(expRedWhiteFace);
    this.expBlindBlueprint = Boolean(expBlindBlueprint);
    this.expHorseRacing = Boolean(expHorseRacing);
    this.expElimination = Boolean(expElimination);
    this.expStageGate3A = Boolean(expStageGate3A);
    this.expDramaScript = Boolean(expDramaScript);
    this.expExternalBrain = Boolean(expExternalBrain);
    this.extBrainNodes = {
      blueprint: extBrainNodes?.blueprint !== false,
      race: Boolean(extBrainNodes?.race),
      finalQa: Boolean(extBrainNodes?.finalQa)
    };
    this.expBabelEngine = Boolean(expBabelEngine);
    this.babelMode = babelMode === 'ultra_dense' ? 'ultra_dense' : 'symbolic_lite';
    this.babelApplyToWorkers = Boolean(babelApplyToWorkers);
    this.babelAutoGlossary = Boolean(babelAutoGlossary);
    this.babelStrictPurity = babelStrictPurity !== false;
    this.babelPurityWarnings = [];
    this.dramaTheaterMode = dramaTheaterMode === 'commentator' ? 'commentator' : 'template';
    this.devParams = devParams && typeof devParams === 'object' ? { ...devParams } : {};
    this.dopamineLedger = new DopamineRewardLedger({
      enabled: this.expDopamine,
      devParams: this.devParams,
      autoLoad: false,
      storage: this.adapters.storage
    });
    this.activeStrategyGene = {
      strategyId: 'steady_engineering',
      strategyLabel: '稳健工程',
      directive: DopamineRewardLedger.STRATEGY_GENES[0].directive,
      temperature: 0.2,
      topP: 0.95,
      preferredModel: null,
      tombstones: [],
      mutated: false
    };
    this.studioGenes = {
      studio_alpha: {
        strategyId: 'steady_engineering',
        strategyLabel: '稳健工程',
        directive: DopamineRewardLedger.STRATEGY_GENES[0].directive,
        temperature: 0.2,
        topP: 0.95,
        preferredModel: null,
        tombstones: [],
        mutated: false
      },
      studio_beta: {
        strategyId: 'agile_minimal',
        strategyLabel: '精简敏捷',
        directive: DopamineRewardLedger.STRATEGY_GENES[1].directive,
        temperature: 0.55,
        topP: 0.95,
        preferredModel: null,
        tombstones: [],
        mutated: false
      }
    };
    this.studioRaceReport = null;
    this.preservedStrengths = [];
    this.frozenSharedSchema = '';
    this.pendingFuseReset = false;
    this.milestoneFuseCount = {};
    this._soloSuspendedFlags = new Set();
    this._isHorseRacingActive = false;

    this.milestoneMode = milestoneMode === 'single' || milestoneMode === 'multi' ? milestoneMode : 'auto';
    this.targetMilestones = Math.max(0, Number(targetMilestones) || 0);
    this.pauseBetweenMilestones = Boolean(pauseBetweenMilestones);
    this.roadmap = null;
    this.currentMilestoneIndex = 0;
    this.milestoneBlueprintIndex = -1;
    this.frozenFiles = new Set();
    this.milestoneSnapshots = [];
    this.regressionAssertions = [];

    this.userGoal = '';
    this.activeAntWorkers = 0;
    this.activeSupervisors = 0;

    this.blueprint = null;
    this.sharedSchema = '';
    this.deliverables = new Map();
    this.taskRecords = new Map();
    this.departmentStates = new Map();
    this.decoherenceResults = new Map();
    this.iteration = 0;
    this.maxIterations = 3;
    this.totalRelays = 0;
    this.totalPatchesApplied = 0;
    this.latestQaReport = null;
    this.latestIframeProbe = null;
  }

  /** 统一安全写入运行时配置项（供启动、续跑与复用实例共用） */
  applyRuntimeOptions(opts: Partial<OrchestratorOptions> & Record<string, unknown> = {}): this {
    if (!opts || typeof opts !== 'object') return this;
    if (opts.pool !== undefined) this.pool = opts.pool;
    if (opts.relayEngine !== undefined) this.relayEngine = opts.relayEngine;
    if (opts.isSimulation !== undefined) this.isSimulation = Boolean(opts.isSimulation);
    if (typeof opts.getSupervisorEnabled === 'function') {
      this.getSupervisorEnabled = opts.getSupervisorEnabled;
    }
    if (opts.dimensionKey !== undefined) {
      this.dimensionKey = String(opts.dimensionKey || 'general_office');
    }
    if (opts.scenePreset !== undefined) {
      this.scenePreset = opts.scenePreset === 'solo' || opts.scenePreset === 'heavy' ? opts.scenePreset : 'standard';
    }
    if (opts.concurrencyLimit !== undefined) {
      this.concurrencyLimit = Math.max(1, Number(opts.concurrencyLimit) || 4);
    }
    if (opts.decoherencePaths !== undefined) {
      this.decoherencePaths = Math.max(1, Number(opts.decoherencePaths) || 1);
    }
    if (opts.directReadLimit !== undefined) {
      this.directReadLimit = Math.max(0, Number(opts.directReadLimit) || 0);
    }
    if (opts.strictSearchReplace !== undefined) {
      this.strictSearchReplace = Boolean(opts.strictSearchReplace);
    }
    if (opts.enableWorkerSandbox !== undefined) {
      this.enableWorkerSandbox = Boolean(opts.enableWorkerSandbox);
    }
    if (opts.autoSegment !== undefined) {
      this.autoSegment = opts.autoSegment !== false;
    }
    if (opts.debateMode !== undefined) {
      this.debateMode = opts.debateMode === 'co_create' ? 'co_create' : 'critique_only';
    }
    if (opts.enableBlueprintDebate !== undefined) {
      this.enableBlueprintDebate = Boolean(opts.enableBlueprintDebate);
    }
    if (opts.enableFinalDebate !== undefined) {
      this.enableFinalDebate = Boolean(opts.enableFinalDebate);
    }
    if (opts.requireUserApproval !== undefined) {
      this.requireUserApproval = Boolean(opts.requireUserApproval);
    }
    if (opts.userRedlines !== undefined) {
      this.userRedlines = Array.isArray(opts.userRedlines) ? [...opts.userRedlines] : [];
    }
    if (opts.activeSkills !== undefined) {
      this.activeSkills = Array.isArray(opts.activeSkills) ? [...opts.activeSkills] : [];
    }
    if (opts.debateMaxRounds !== undefined) {
      this.debateMaxRounds = Math.max(1, Number(opts.debateMaxRounds) || 2);
    }
    if (opts.lang !== undefined) {
      this.lang = I18nManager.normalizeLang(opts.lang);
    }
    if (opts.maxIterations !== undefined) {
      this.maxIterations = Math.max(1, Number(opts.maxIterations) || 3);
    }
    if (opts.milestoneMode !== undefined) {
      this.milestoneMode =
        opts.milestoneMode === 'single' || opts.milestoneMode === 'multi' ? opts.milestoneMode : 'auto';
    }
    if (opts.targetMilestones !== undefined) {
      this.targetMilestones = Math.max(0, Number(opts.targetMilestones) || 0);
    }
    if (opts.pauseBetweenMilestones !== undefined) {
      this.pauseBetweenMilestones = Boolean(opts.pauseBetweenMilestones);
    }
    if (opts.expDopamine !== undefined) this.expDopamine = Boolean(opts.expDopamine);
    if (opts.expRedWhiteFace !== undefined) this.expRedWhiteFace = Boolean(opts.expRedWhiteFace);
    if (opts.expBlindBlueprint !== undefined) this.expBlindBlueprint = Boolean(opts.expBlindBlueprint);
    if (opts.expHorseRacing !== undefined) this.expHorseRacing = Boolean(opts.expHorseRacing);
    if (opts.expElimination !== undefined) this.expElimination = Boolean(opts.expElimination);
    if (opts.expStageGate3A !== undefined) this.expStageGate3A = Boolean(opts.expStageGate3A);
    if (opts.expDramaScript !== undefined) this.expDramaScript = Boolean(opts.expDramaScript);
    if (opts.expExternalBrain !== undefined) this.expExternalBrain = Boolean(opts.expExternalBrain);
    if (opts.extBrainNodes !== undefined) {
      this.extBrainNodes = {
        blueprint: opts.extBrainNodes?.blueprint !== false,
        race: Boolean(opts.extBrainNodes?.race),
        finalQa: Boolean(opts.extBrainNodes?.finalQa)
      };
    }
    if (opts.expBabelEngine !== undefined) this.expBabelEngine = Boolean(opts.expBabelEngine);
    if (opts.babelMode !== undefined) {
      this.babelMode = opts.babelMode === 'ultra_dense' ? 'ultra_dense' : 'symbolic_lite';
    }
    if (opts.babelApplyToWorkers !== undefined) this.babelApplyToWorkers = Boolean(opts.babelApplyToWorkers);
    if (opts.babelAutoGlossary !== undefined) this.babelAutoGlossary = Boolean(opts.babelAutoGlossary);
    if (opts.babelStrictPurity !== undefined) this.babelStrictPurity = opts.babelStrictPurity !== false;
    if (opts.dramaTheaterMode !== undefined) {
      this.dramaTheaterMode = opts.dramaTheaterMode === 'commentator' ? 'commentator' : 'template';
    }
    if (opts.devParams !== undefined) {
      this.devParams = opts.devParams && typeof opts.devParams === 'object' ? { ...opts.devParams } : {};
    }
    if (opts.enableModularAssembly !== undefined) {
      this.enableModularAssembly = opts.enableModularAssembly !== false;
    }
    if (opts.activeBricks !== undefined) {
      this.activeBricks = Array.isArray(opts.activeBricks) ? opts.activeBricks.filter(Boolean) : [];
    }
    if (opts.activePackages !== undefined) {
      this.activePackages = Array.isArray(opts.activePackages) ? opts.activePackages.filter(Boolean) : [];
    }
    if (opts.enableMcpTools !== undefined) {
      this.enableMcpTools = Boolean(opts.enableMcpTools);
    }
    if (opts.activeMcpServers !== undefined) {
      this.activeMcpServers = Array.isArray(opts.activeMcpServers) ? opts.activeMcpServers.filter(Boolean) : [];
    }
    if (opts.enableCollectiveMemory !== undefined) {
      this.enableCollectiveMemory = opts.enableCollectiveMemory !== false;
    }
    if (opts.collectiveMemoryProfile !== undefined) {
      this.collectiveMemoryProfile = opts.collectiveMemoryProfile || null;
    }
    return this;
  }

  isSupervisorActive(): boolean {
    return Boolean(this.getSupervisorEnabled());
  }

  /** 获取当前生效的实验开关快照（含极速单兵冲突挂起保护） */
  _getActiveExpFlags(): ActiveExpFlags {
    return {
      expDopamine: Boolean(this.expDopamine),
      expRedWhiteFace: Boolean(this.expRedWhiteFace),
      expBlindBlueprint: Boolean(this.expBlindBlueprint),
      expHorseRacing: Boolean(this.expHorseRacing) && !this._soloSuspendedFlags.has('expHorseRacing'),
      expElimination: Boolean(this.expElimination),
      expStageGate3A: Boolean(this.expStageGate3A) && !this._soloSuspendedFlags.has('expStageGate3A'),
      expDramaScript: Boolean(this.expDramaScript),
      expExternalBrain: Boolean(this.expExternalBrain),
      expBabelEngine: Boolean(this.expBabelEngine)
    };
  }

  /** 监听 AbortSignal 的外挂总脑交接桥暂停门控 */
  _requestExternalBrainHandoff(payload: Record<string, unknown>): Promise<ExternalBrainDecision> {
    const signal = this.abortController?.signal || null;
    if (signal?.aborted) {
      return Promise.reject(new DOMException('用户终止任务', 'AbortError'));
    }
    if (typeof this.callbacks.onExternalBrainBridge !== 'function') {
      return Promise.resolve({ action: 'fallback' });
    }
    const bridge = this.callbacks.onExternalBrainBridge;
    return ShiftSchedulerPool.awaitWithAbort<ExternalBrainDecision>(
      signal,
      () => bridge(payload, { signal }),
      { action: 'fallback' }
    );
  }

  /** 同步多巴胺账本与调度池绑定 */
  _syncDopamineLedger(): void {
    if (!this.dopamineLedger) {
      this.dopamineLedger = new DopamineRewardLedger({
        enabled: this.expDopamine,
        devParams: this.devParams,
        autoLoad: false,
        storage: this.adapters.storage
      });
    } else {
      this.dopamineLedger.applyDevParams(this.devParams);
      this.dopamineLedger.setEnabled(this.expDopamine);
    }
    if (this.pool) {
      this.pool.dopamineLedger = this.expDopamine ? this.dopamineLedger : null;
    }
  }

  /** 解析策略基因、有界自适应温度、Top-P、偏好模型路由与警示墓碑提示块（未开实验开关时返回空对象零副作用） */
  _resolveGeneRuntimeOverrides({
    role = 'ant',
    isStrict = false
  }: { role?: RoleKey; isStrict?: boolean } = {}): GeneRuntimeOverrides {
    const flags = this._getActiveExpFlags();
    if (!flags.expDopamine && !flags.expHorseRacing && !flags.expElimination) {
      return {};
    }

    const gene = this.activeStrategyGene;
    const ledger = this.dopamineLedger || null;
    const isLocal = this.isUsingLocalEndpoint(role);
    const maxTemp = isLocal ? WorkerAntOrchestrator.LIMITS.localMaxTemp : WorkerAntOrchestrator.LIMITS.cloudMaxTemp;
    const inHorseRace = Boolean(
      this._isHorseRacingActive || (flags.expHorseRacing && !flags.expDopamine && !flags.expElimination)
    );
    const geneTemp = DopamineRewardLedger._toFiniteNum(gene.temperature);

    let temperatureOverride: number | null = null;
    if (inHorseRace) {
      const rawTemp = geneTemp !== null ? geneTemp : 0.2;
      temperatureOverride = Math.round(Math.max(0.05, Math.min(maxTemp, rawTemp)) * 1000) / 1000;
    } else if (
      ledger &&
      ledger.config?.adaptiveMath !== false &&
      typeof ledger.computeAdaptiveTemperature === 'function'
    ) {
      temperatureOverride = ledger.computeAdaptiveTemperature({
        isLocal,
        isStrict,
        strategyId: gene.strategyId || 'steady_engineering'
      });
    } else if (geneTemp !== null) {
      temperatureOverride = Math.round(Math.max(0.05, Math.min(maxTemp, geneTemp)) * 1000) / 1000;
    }

    const rawTopP =
      DopamineRewardLedger._toFiniteNum(ledger?.config?.topP) ??
      DopamineRewardLedger._toFiniteNum(gene.topP) ??
      0.95;
    const topPOverride = Math.round(Math.max(0.1, Math.min(1, rawTopP)) * 1000) / 1000;

    const prefModel = String(gene.preferredModel || '').trim();
    const acquireOptions: ShiftAcquireOptions = prefModel ? { preferredModel: prefModel } : {};

    const rawDirective = String(gene.directive || '').replace(/\s+/g, ' ').trim();
    const label = String(gene.strategyLabel || gene.strategyId || '').trim();
    const strategyLine = rawDirective
      ? `【执行策略·${label || '稳健工程'}】：${rawDirective}`.slice(0, 160)
      : '';

    const cfgKeep = Math.max(1, Math.min(10, Number(ledger?.config?.tombstoneKeepCount) || 3));
    const keepLimit = isLocal ? Math.min(2, cfgKeep) : cfgKeep;
    const mergedTombstones = [
      ...(Array.isArray(gene.tombstones) ? gene.tombstones : []),
      ...(ledger && Array.isArray(ledger.tombstones) ? ledger.tombstones : [])
    ]
      .map(t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 40))
      .filter(Boolean);
    const tombstones = Array.from(new Set(mergedTombstones)).slice(0, keepLimit);
    const tombstoneLine =
      tombstones.length > 0
        ? `【警示墓碑（严禁重犯）】：${tombstones.map((t, i) => `${i + 1}.${t}`).join('；')}`
        : '';

    const genePromptBlock = [strategyLine, tombstoneLine].filter(Boolean).join('\n');
    return {
      temperatureOverride,
      topPOverride,
      acquireOptions,
      genePromptBlock
    };
  }

  /** 生成当前角色对应的巴别语协议块（未开启主开关时返回空串零消耗） */
  _buildBabelProtocolBlock({ role = 'architect', forWorker = false }: { role?: RoleKey; forWorker?: boolean } = {}): string {
    if (!this.expBabelEngine) return '';
    const compact = this.getEffectiveReadLimit(role) <= WorkerAntOrchestrator.LIMITS.compactBudgetChars;
    return BabelProtocolEngine.buildProtocolPrompt({
      mode: this.babelMode,
      compact,
      forWorker,
      allowAutoGlossary: this.babelAutoGlossary,
      lang: this.lang
    });
  }

  /** 0 Token 确定性压缩内部通信文本（未开启主开关时原样返回） */
  _encodeBabelInternalBlock(text: string, maxChars = 0): string {
    if (!this.expBabelEngine || !text) {
      return String(text || '');
    }
    return BabelProtocolEngine.compressText(text, { mode: this.babelMode, maxChars });
  }

  /** 统一防串戏职场剧场播报（能力门控返回 null 立即静默跳过；解说员模式非阻塞且绝不喂代码） */
  emitDramaEvent(eventKey: string, payload: Record<string, unknown> = {}): string | null {
    const flags = this._getActiveExpFlags() as unknown as Record<string, unknown>;
    const line = TheaterScriptEngine.format(eventKey, payload, flags, this.lang);
    if (!line) return null;

    const evt: DramaEventEntry = {
      time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      eventKey,
      text: line,
      mode: this.dramaTheaterMode,
      payload: { ...(payload && typeof payload === 'object' ? payload : {}) }
    };
    this.callbacks.onNestFeed?.('drama', line);
    this.callbacks.onDramaEvent?.(evt);

    if (this.dramaTheaterMode === 'commentator') {
      this._dispatchAsyncCommentator(eventKey, payload).catch(() => {});
    }
    return line;
  }

  /** 非阻塞异步解说员：仅读取 150 字内客观战果摘要，严禁阻塞主流水线或传入任何业务代码 */
  async _dispatchAsyncCommentator(eventKey: string, payload: Record<string, unknown> = {}): Promise<void> {
    if (this.abortController?.signal?.aborted) return;
    const promptPack = TheaterScriptEngine.buildCommentatorPrompt(eventKey, payload, this.lang);
    let commentLine = '';

    if (this.isSimulation) {
      commentLine = await SimulationFactory.mockDramaCommentary(eventKey, payload, this.lang);
    } else if (this.pool && this.relayEngine) {
      const enabledNodes = (this.pool.nodes || []).filter(
        n => n.enabled && (!this.pool.isNodeAllowedByModelPolicy || this.pool.isNodeAllowedByModelPolicy(n))
      );
      if (enabledNodes.length === 0) return;
      const specifiedId = String(this.devParams?.commentatorNodeId || '').trim();
      const chosen =
        (specifiedId && enabledNodes.find(n => n.id === specifiedId)) ||
        [...enabledNodes].sort((a, b) => this.pool.estimateNodePower(a) - this.pool.estimateNodePower(b))[0];
      if (!chosen) return;
      try {
        const res = await this.relayEngine.callOpenAiCompatible(
          chosen,
          [
            { role: 'system', content: promptPack.systemPrompt },
            { role: 'user', content: promptPack.userPrompt }
          ],
          'low',
          this.abortController?.signal || null
        );
        commentLine = String(res?.text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      } catch {
        return;
      }
    }

    if (commentLine && !this.abortController?.signal?.aborted) {
      const tagged = `🎙️ ${commentLine}`;
      this.callbacks.onNestFeed?.('drama', tagged);
      this.callbacks.onDramaEvent?.({
        time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        eventKey,
        text: tagged,
        mode: 'commentator',
        isCommentator: true
      });
    }
  }

  /** 统一记入多巴胺绩效事件（关闭时零副作用空转） */
  _recordDopamine(
    type: string,
    payload: {
      taskId?: string;
      nodeId?: string;
      memberName?: string;
      role?: string;
      strategyId?: string;
      delta?: number;
      score?: number;
      reason?: string;
    } = {}
  ): DopamineEventResult | null {
    if (!this.expDopamine || !this.dopamineLedger?.enabled) return null;
    const res = this.dopamineLedger.recordEvent(type, {
      strategyId: this.activeStrategyGene?.strategyId || 'steady_engineering',
      ...payload
    });
    if (!res || !res.recorded) return res;

    const memberName = payload?.memberName || payload?.nodeId || '团队成员';
    const ghost = res.ghostEval || this.dopamineLedger.evaluateAgainstGhostRival(res.teamScore);
    if (
      type === 'reviewPass' ||
      type === 'sandboxPass' ||
      type === 'patchFirstHit' ||
      type === 'rollback' ||
      type === 'lazyStub'
    ) {
      this.emitDramaEvent('kpi_report', {
        member: memberName,
        role: payload?.role || 'ant',
        delta: res.delta >= 0 ? `+${res.delta}` : `${res.delta}`,
        teamScore: res.teamScore,
        ghostTarget: ghost.ghostTarget
      });
    }
    if (res.leaderChanged && res.arm) {
      this.emitDramaEvent('promotion', {
        member: memberName,
        ema: res.arm.emaScore
      });
    }
    if (res.fused && this.expElimination) {
      this.pendingFuseReset = true;
    }
    this.callbacks.onUpdate?.();
    return res;
  }

  /** 公开接口：供看板老板按钮随时手动发奖或绩效扣分 */
  applyBossRewardOrPenalty({
    delta,
    reason = '',
    studioId = 'main'
  }: { delta?: number; reason?: string; studioId?: string } = {}): DopamineEventResult | null {
    const numDelta = Number(delta);
    if (!Number.isFinite(numDelta) || numDelta === 0) return null;
    this._syncDopamineLedger();
    const isPenalty = numDelta < 0;
    const cleanReason = String(reason || (isPenalty ? '老板手动绩效约谈扣分' : '老板手动激励发奖')).trim();

    let result: DopamineEventResult | null = null;
    if (this.expDopamine && this.dopamineLedger?.enabled) {
      result = this.dopamineLedger.recordEvent(isPenalty ? 'manualPenaltyStep' : 'manualBonusStep', {
        nodeId: studioId || 'main',
        role: 'boss',
        strategyId: this.activeStrategyGene?.strategyId || 'steady_engineering',
        delta: numDelta,
        reason: cleanReason
      });
    }

    if (isPenalty) {
      this.emitDramaEvent('boss_penalty', {
        reason: cleanReason,
        delta: `${numDelta}`
      });
      this.callbacks.onLog?.('qa', `📉 [老板绩效扣分] ${numDelta} 分（原因：${cleanReason}）`);
      if (this.expElimination && (result?.fused || numDelta <= -40)) {
        this.pendingFuseReset = true;
        this.callbacks.onNestFeed?.('relay', '[熔断标记] 老板扣分触发熔断警戒，本阶段将准备清盘重组！');
      }
    } else {
      this.emitDramaEvent('kpi_report', {
        member: studioId === 'main' ? '主力团队' : studioId,
        role: 'boss_bonus',
        delta: `+${numDelta}`,
        teamScore: result?.teamScore ?? this.dopamineLedger.teamScore,
        ghostTarget: this.dopamineLedger.evaluateAgainstGhostRival().ghostTarget
      });
      this.callbacks.onLog?.('qa', `💰 [老板手动发奖] +${numDelta} 分（${cleanReason}）`);
    }
    this.callbacks.onUpdate?.();
    return result;
  }

  /** 归并红脸正向锁定资产 */
  _mergePreservedStrengths(list: string[] = []): void {
    if (!Array.isArray(list) || list.length === 0) return;
    const seen = new Set(this.preservedStrengths || []);
    for (const item of list) {
      const clean = String(item || '').trim().slice(0, 48);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        this.preservedStrengths.push(clean);
      }
    }
    const maxStrengths = WorkerAntOrchestrator.LIMITS.maxPreservedStrengths;
    if (this.preservedStrengths.length > maxStrengths) {
      this.preservedStrengths = this.preservedStrengths.slice(-maxStrengths);
    }
  }

  /** 检测当前角色或活跃调度池是否命中本机/局域网模型端点 */
  isUsingLocalEndpoint(role: RoleKey = 'architect'): boolean {
    if (this.isSimulation) return false;
    const allowedNodes = (this.pool?.nodes || []).filter(
      n => n.enabled && (!this.pool?.isNodeAllowedByModelPolicy || this.pool.isNodeAllowedByModelPolicy(n))
    );
    const candidates = allowedNodes.filter(n => n.roles.includes(role));
    const poolList = candidates.length > 0 ? candidates : allowedNodes;
    return poolList.some(n => ShiftSchedulerPool.isLocalEndpoint(n.endpoint));
  }

  /** 计算当前岗位成员对应的有效直读字数上限（综合手动设置、本机端点压缩与动态降维帽） */
  getEffectiveReadLimit(role: RoleKey = 'architect'): number {
    const allowedNodes = (this.pool?.nodes || []).filter(
      n => n.enabled && (!this.pool?.isNodeAllowedByModelPolicy || this.pool.isNodeAllowedByModelPolicy(n))
    );
    const candidates = allowedNodes.filter(n => n.roles.includes(role));
    const picked = candidates[0] || allowedNodes[0] || this.pool?.nodes?.[0] || null;
    const tier: ComputeTier = role === 'architect' ? 'high' : role === 'ant' ? 'low' : 'medium';
    const sampleModel = picked
      ? this.pool?.resolveModelForNode?.(picked, tier) || picked.model || ''
      : '';
    const isLocal = this.isUsingLocalEndpoint(role);
    const modelLimit = FileOutlineAnalyzer.getDynamicDirectReadLimit(sampleModel, 0, { isLocal, role });
    const positiveLimits = [
      Number(this.directReadLimit) || 0,
      Number(this.relayEngine?.dynamicReadLimitCap) || 0,
      Number(modelLimit) || 0
    ].filter(v => v > 0);
    return positiveLimits.length > 0 ? Math.min(...positiveLimits) : 16000;
  }

  /** 将全部参考文件以 ref/<原路径> 键名并入审查检索表 */
  appendRefFilesToScope(scopeFilesMap: Map<string, string>): Map<string, string> {
    if (!(scopeFilesMap instanceof Map) || !(this.refFilesMap instanceof Map)) return scopeFilesMap;
    for (const [p, content] of this.refFilesMap.entries()) {
      scopeFilesMap.set(`ref/${p}`, content);
    }
    return scopeFilesMap;
  }

  /** 从工单补丁历史提取最近 2~3 条失败或被回滚的墓碑记录，避免失忆返工震荡 */
  buildPatchTombstones(taskRecords: Map<string, TaskRecordRuntime> | TaskRecordRuntime[] = this.taskRecords): string {
    const list =
      taskRecords instanceof Map
        ? Array.from(taskRecords.values())
        : Array.isArray(taskRecords)
        ? taskRecords
        : [];
    const failedEntries: Array<{
      filePath: string;
      taskId: string;
      time: string;
      reason: string;
      modeDesc: string;
      snippet: string;
    }> = [];

    for (const rec of list) {
      const hist = Array.isArray(rec?.patchHistory) ? rec.patchHistory : [];
      for (const entry of hist) {
        const isFailed =
          entry?.status === 'failed' ||
          entry?.status === 'rolled_back' ||
          /回滚|未命中|拒收|歧义/.test(String(entry?.modeDesc || ''));
        if (isFailed) {
          failedEntries.push({
            filePath: rec.filePath,
            taskId: rec.id,
            time: entry.time || '',
            reason: entry.reason || '',
            modeDesc: entry.modeDesc || '',
            snippet: String(entry.patchText || '').slice(0, 180)
          });
        }
      }
    }

    if (failedEntries.length === 0) return '';
    const recent = failedEntries.slice(-WorkerAntOrchestrator.LIMITS.maxPatchTombstones);
    const lines = recent.map(
      (e, i) =>
        `${i + 1}. [${e.filePath} (${e.taskId})] 失败/回滚记录：${e.modeDesc}；原意图：${e.reason}${
          e.snippet ? `；失败片段预览：${e.snippet.replace(/\n/g, ' ↵ ')}` : ''
        }`
    );
    return `【历史补丁失败墓碑（严禁重复相同错误写法或已回滚改法）】：\n${lines.join('\n')}`;
  }

  /** 序列化当前进度并持久化，支持刷新页面或切后台中断后一键续跑 */
  async persistCheckpoint(finished = false): Promise<void> {
    if (this.discarded && !finished) return;
    if (!this.blueprint && !this.roadmap) return;
    if (finished) {
      await this.stores.checkpoints.clear();
      return;
    }
    const curMilestone = this.roadmap?.milestones?.[this.currentMilestoneIndex] || null;
    const canPersistRaceMeta =
      Boolean(this.studioRaceReport) &&
      Boolean(curMilestone) &&
      curMilestone?.status !== 'completed' &&
      (!this.studioRaceReport?.milestoneId || this.studioRaceReport.milestoneId === curMilestone?.id);
    const persistedRaceReport =
      canPersistRaceMeta && this.studioRaceReport
        ? {
            milestoneId: this.studioRaceReport.milestoneId || curMilestone?.id || '',
            planA: this.studioRaceReport.planA ? { ...this.studioRaceReport.planA } : null,
            planB: this.studioRaceReport.planB ? { ...this.studioRaceReport.planB } : null,
            recommended: this.studioRaceReport.recommended === 'B' ? 'B' : 'A'
          }
        : null;
    const snapshot: Record<string, unknown> = {
      userGoal: this.userGoal,
      dimensionKey: this.dimensionKey,
      scenePreset: this.scenePreset,
      lang: this.lang,
      blueprint: this.blueprint,
      sharedSchema: this.sharedSchema,
      debateMode: this.debateMode,
      userRedlines: this.userRedlines,
      debateHistory: this.debateHistory,
      blueprintDebateCompleted: this.blueprintDebateCompleted,
      supervisorSplitCompleted: this.supervisorSplitCompleted,
      finalDebatedInIter: this.finalDebatedInIter,
      milestoneMode: this.milestoneMode,
      targetMilestones: this.targetMilestones,
      pauseBetweenMilestones: this.pauseBetweenMilestones,
      roadmap: this.roadmap,
      currentMilestoneIndex: this.currentMilestoneIndex,
      milestoneBlueprintIndex: this.milestoneBlueprintIndex,
      frozenFiles: Array.from(this.frozenFiles),
      milestoneSnapshots: this.milestoneSnapshots,
      regressionAssertions: this.regressionAssertions,
      iteration: this.iteration,
      maxIterations: this.maxIterations,
      totalRelays: this.totalRelays,
      totalPatchesApplied: this.totalPatchesApplied,
      latestQaReport: this.latestQaReport,
      enableModularAssembly: this.enableModularAssembly,
      activeBricks: Array.isArray(this.activeBricks) ? this.activeBricks : [],
      activePackages: Array.isArray(this.activePackages) ? this.activePackages : [],
      enableMcpTools: this.enableMcpTools,
      activeMcpServers: (Array.isArray(this.activeMcpServers) ? this.activeMcpServers : []).map(s => ({
        id: s.id,
        presetId: s.presetId || '',
        name: s.name || s.id,
        endpoint: s.endpoint || '',
        transport: s.transport === 'sse' ? 'sse' : 'streamable_http',
        bridgeCmd: s.bridgeCmd || '',
        enabled: s.enabled !== false,
        readOnlySafe: s.readOnlySafe !== false,
        maxResultChars: s.maxResultChars || 10000,
        status: s.status || 'idle',
        tools: Array.isArray(s.tools) ? s.tools : [],
        disabledTools: Array.isArray(s.disabledTools) ? s.disabledTools : []
      })),
      enableCollectiveMemory: this.enableCollectiveMemory,
      requirementSpec: this.requirementSpec || null,
      effectivePreferenceDirective: this.effectivePreferenceDirective || '',
      preferenceAlignmentReport: this.preferenceAlignmentReport || null,
      brickAssemblyCount: this.brickAssemblyCount || 0,
      mcpCallLogs: Array.isArray(this.mcpCallLogs) ? this.mcpCallLogs.slice(-80) : [],
      expDopamine: this.expDopamine,
      expRedWhiteFace: this.expRedWhiteFace,
      expBlindBlueprint: this.expBlindBlueprint,
      expHorseRacing: this.expHorseRacing,
      expElimination: this.expElimination,
      expStageGate3A: this.expStageGate3A,
      expDramaScript: this.expDramaScript,
      expExternalBrain: this.expExternalBrain,
      extBrainNodes: { ...this.extBrainNodes },
      expBabelEngine: this.expBabelEngine,
      babelMode: this.babelMode,
      babelApplyToWorkers: this.babelApplyToWorkers,
      babelAutoGlossary: this.babelAutoGlossary,
      babelStrictPurity: this.babelStrictPurity,
      babelPurityWarnings: Array.isArray(this.babelPurityWarnings) ? [...this.babelPurityWarnings] : [],
      dramaTheaterMode: this.dramaTheaterMode,
      devParams: this.devParams,
      activeStrategyGene: this.activeStrategyGene,
      studioRaceReport: persistedRaceReport,
      preservedStrengths: this.preservedStrengths,
      frozenSharedSchema: this.frozenSharedSchema,
      milestoneFuseCount: { ...(this.milestoneFuseCount || {}) },
      dopamineSnapshot: this.expDopamine && this.dopamineLedger ? this.dopamineLedger.exportSnapshot() : null,
      deliverables: Array.from(this.deliverables.entries()),
      taskRecords: Array.from(this.taskRecords.entries()),
      departmentStates: Array.from(this.departmentStates.entries()),
      decoherenceResults: Array.from(this.decoherenceResults.entries())
    };
    await this.stores.checkpoints.save(snapshot);
  }

  /** 从断点存档恢复全部里程碑、工单、产物、契约与辩论状态 */
  restoreFromSnapshot(snap: SwarmCheckpointSnapshot | Record<string, unknown> | null | undefined): boolean {
    if (!snap || (!snap.blueprint && !snap.roadmap)) return false;
    const raw = snap as Record<string, unknown>;
    this.userGoal = String(raw.userGoal || '');
    this.dimensionKey = String(raw.dimensionKey || 'general_office');
    this.scenePreset =
      raw.scenePreset === 'solo' || raw.scenePreset === 'standard' || raw.scenePreset === 'heavy'
        ? raw.scenePreset
        : this.scenePreset;
    this.lang = I18nManager.normalizeLang(typeof raw.lang === 'string' ? raw.lang : this.lang);
    this.blueprint = (raw.blueprint as BlueprintSpec | null) || null;
    this.sharedSchema = String(raw.sharedSchema || '');
    this.debateMode = raw.debateMode === 'co_create' ? 'co_create' : 'critique_only';
    this.userRedlines = Array.isArray(raw.userRedlines) ? raw.userRedlines.map(r => String(r)) : [];
    this.debateHistory = Array.isArray(raw.debateHistory)
      ? (raw.debateHistory as Array<Record<string, unknown>>).map(
          ledger =>
            ({
              ...ledger,
              consultations: Array.isArray(ledger?.consultations) ? ledger.consultations : [],
              userApprovalRecords: Array.isArray(ledger?.userApprovalRecords) ? ledger.userApprovalRecords : [],
              skippedByUser: Boolean(ledger?.skippedByUser)
            }) as unknown as DebateLedgerData
        )
      : [];
    this.blueprintDebateCompleted =
      typeof raw.blueprintDebateCompleted === 'boolean'
        ? raw.blueprintDebateCompleted
        : this.debateHistory.some(d => d && d.stage === 'blueprint');
    this.supervisorSplitCompleted =
      typeof raw.supervisorSplitCompleted === 'boolean'
        ? raw.supervisorSplitCompleted
        : Array.isArray(raw.deliverables) && raw.deliverables.length > 0;
    this.finalDebatedInIter = Number(raw.finalDebatedInIter) || 0;
    this.milestoneMode =
      raw.milestoneMode === 'single' || raw.milestoneMode === 'multi' ? raw.milestoneMode : 'auto';
    this.targetMilestones = Math.max(0, Number(raw.targetMilestones) || 0);
    this.pauseBetweenMilestones = Boolean(raw.pauseBetweenMilestones);
    const rawRoadmap = raw.roadmap as MilestoneRoadmap | null;
    this.roadmap = rawRoadmap && Array.isArray(rawRoadmap.milestones) ? rawRoadmap : null;
    this.currentMilestoneIndex = Math.max(0, Number(raw.currentMilestoneIndex) || 0);
    this.milestoneBlueprintIndex =
      typeof raw.milestoneBlueprintIndex === 'number'
        ? raw.milestoneBlueprintIndex
        : this.blueprint
        ? this.currentMilestoneIndex
        : -1;
    this.frozenFiles = new Set(Array.isArray(raw.frozenFiles) ? raw.frozenFiles.map(f => String(f)) : []);
    this.milestoneSnapshots = Array.isArray(raw.milestoneSnapshots)
      ? (raw.milestoneSnapshots as MilestoneSnapshotEntry[])
      : [];
    this.regressionAssertions = Array.isArray(raw.regressionAssertions)
      ? (raw.regressionAssertions as RegressionAssertionSpec[])
      : [];
    this.iteration = Number(raw.iteration) || 1;
    this.maxIterations = Number(raw.maxIterations) || 3;
    this.totalRelays = Number(raw.totalRelays) || 0;
    this.totalPatchesApplied = Number(raw.totalPatchesApplied) || 0;
    this.latestQaReport = (raw.latestQaReport as QaReportData | null) || null;
    if (typeof raw.enableModularAssembly === 'boolean') {
      this.enableModularAssembly = raw.enableModularAssembly;
    }
    if (Array.isArray(raw.activeBricks) && raw.activeBricks.length > 0) {
      this.activeBricks = [...(raw.activeBricks as BrickEntry[])];
    }
    if (Array.isArray(raw.activePackages) && raw.activePackages.length > 0) {
      this.activePackages = [...(raw.activePackages as ApprovedPackageEntry[])];
    }
    if (typeof raw.enableMcpTools === 'boolean') {
      this.enableMcpTools = raw.enableMcpTools;
    }
    if (Array.isArray(raw.activeMcpServers) && raw.activeMcpServers.length > 0) {
      const liveServers = this.stores.mcp.loadServers();
      this.activeMcpServers = (raw.activeMcpServers as McpServerConfig[]).map(savedSrv => {
        const liveMatch = liveServers.find(ls => ls.id === savedSrv.id);
        const normalizedSrv: McpServerConfig = {
          ...savedSrv,
          transport: savedSrv.transport === 'sse' ? 'sse' : liveMatch?.transport === 'sse' ? 'sse' : 'streamable_http',
          bridgeCmd: savedSrv.bridgeCmd || liveMatch?.bridgeCmd || ''
        };
        return liveMatch
          ? { ...normalizedSrv, apiKey: liveMatch.apiKey || '', authHeader: liveMatch.authHeader || '' }
          : normalizedSrv;
      });
    }
    if (typeof raw.enableCollectiveMemory === 'boolean') {
      this.enableCollectiveMemory = raw.enableCollectiveMemory;
    }
    this.requirementSpec =
      raw.requirementSpec && typeof raw.requirementSpec === 'object'
        ? { ...(raw.requirementSpec as RequirementSpecData) }
        : null;
    this.effectivePreferenceDirective = String(raw.effectivePreferenceDirective || '');
    this.preferenceAlignmentReport =
      raw.preferenceAlignmentReport && typeof raw.preferenceAlignmentReport === 'object'
        ? { ...(raw.preferenceAlignmentReport as PreferenceAlignmentReport) }
        : null;
    this.brickAssemblyCount = Number(raw.brickAssemblyCount) || 0;
    this.mcpCallLogs = Array.isArray(raw.mcpCallLogs) ? [...(raw.mcpCallLogs as McpCallLogEntry[])] : [];
    if (typeof raw.expDopamine === 'boolean') this.expDopamine = raw.expDopamine;
    if (typeof raw.expRedWhiteFace === 'boolean') this.expRedWhiteFace = raw.expRedWhiteFace;
    if (typeof raw.expBlindBlueprint === 'boolean') this.expBlindBlueprint = raw.expBlindBlueprint;
    if (typeof raw.expHorseRacing === 'boolean') this.expHorseRacing = raw.expHorseRacing;
    if (typeof raw.expElimination === 'boolean') this.expElimination = raw.expElimination;
    if (typeof raw.expStageGate3A === 'boolean') this.expStageGate3A = raw.expStageGate3A;
    if (typeof raw.expDramaScript === 'boolean') this.expDramaScript = raw.expDramaScript;
    if (typeof raw.expExternalBrain === 'boolean') this.expExternalBrain = raw.expExternalBrain;
    if (raw.extBrainNodes && typeof raw.extBrainNodes === 'object') {
      const nodes = raw.extBrainNodes as Partial<ExternalBrainNodesConfig>;
      this.extBrainNodes = {
        blueprint: nodes.blueprint !== false,
        race: Boolean(nodes.race),
        finalQa: Boolean(nodes.finalQa)
      };
    }
    if (typeof raw.expBabelEngine === 'boolean') this.expBabelEngine = raw.expBabelEngine;
    if (raw.babelMode) this.babelMode = raw.babelMode === 'ultra_dense' ? 'ultra_dense' : 'symbolic_lite';
    if (typeof raw.babelApplyToWorkers === 'boolean') this.babelApplyToWorkers = raw.babelApplyToWorkers;
    if (typeof raw.babelAutoGlossary === 'boolean') this.babelAutoGlossary = raw.babelAutoGlossary;
    if (typeof raw.babelStrictPurity === 'boolean') this.babelStrictPurity = raw.babelStrictPurity;
    this.babelPurityWarnings = Array.isArray(raw.babelPurityWarnings)
      ? [...(raw.babelPurityWarnings as BabelPurityWarning[])]
      : [];
    if (raw.dramaTheaterMode) {
      this.dramaTheaterMode = raw.dramaTheaterMode === 'commentator' ? 'commentator' : 'template';
    }
    if (raw.devParams && typeof raw.devParams === 'object') {
      this.devParams = { ...(raw.devParams as Record<string, unknown>) };
    }
    if (raw.activeStrategyGene && typeof raw.activeStrategyGene === 'object') {
      this.activeStrategyGene = { ...(raw.activeStrategyGene as StrategyGeneResult) };
    }
    const rawRace = raw.studioRaceReport as StudioRaceReportData | null;
    this.studioRaceReport =
      rawRace?._states && (rawRace._states.A || rawRace._states.B) ? rawRace : null;
    this.preservedStrengths = Array.isArray(raw.preservedStrengths)
      ? raw.preservedStrengths.map(s => String(s))
      : [];
    this.frozenSharedSchema = String(raw.frozenSharedSchema || '');
    this.milestoneFuseCount =
      raw.milestoneFuseCount && typeof raw.milestoneFuseCount === 'object' && !Array.isArray(raw.milestoneFuseCount)
        ? { ...(raw.milestoneFuseCount as Record<string, number>) }
        : {};
    if (raw.dopamineSnapshot && this.dopamineLedger) {
      this.dopamineLedger.importSnapshot(raw.dopamineSnapshot);
    }
    this._syncDopamineLedger();
    this.deliverables = new Map((raw.deliverables as Array<[string, DeliverableEntry]>) || []);
    this.taskRecords = new Map((raw.taskRecords as Array<[string, TaskRecordRuntime]>) || []);
    this.departmentStates = new Map((raw.departmentStates as Array<[string, DepartmentStateRuntime]>) || []);
    this.decoherenceResults = new Map((raw.decoherenceResults as Array<[string, FunctionalVoteResult]>) || []);
    return true;
  }

  /** 受控 MCP 外部工具按需调用执行器（严格受总开关与服务器/工具禁用状态门控） */
  async executeMcpToolCall(
    serverIdOrName: string,
    toolName: string,
    args: Record<string, unknown> = {},
    options: { role?: RoleKey } = {}
  ): Promise<McpToolExecutionResult> {
    const cleanServerRef = String(serverIdOrName || '').trim();
    const cleanTool = String(toolName || '').trim();
    const safeArgs = args && typeof args === 'object' && !Array.isArray(args) ? args : {};

    if (this.enableMcpTools !== true) {
      return {
        ok: false,
        text: '【MCP 调用已拦截】：MCP 工具总开关未开启',
        truncated: false,
        serverId: cleanServerRef,
        serverName: cleanServerRef,
        toolName: cleanTool
      };
    }

    const servers = Array.isArray(this.activeMcpServers) ? this.activeMcpServers : [];
    const refLower = cleanServerRef.toLowerCase();
    const server = servers.find(
      s =>
        s &&
        (String(s.id || '').toLowerCase() === refLower ||
          String(s.presetId || '').toLowerCase() === refLower ||
          String(s.name || '').toLowerCase() === refLower)
    );

    if (!server) {
      return {
        ok: false,
        text: `【MCP 调用失败】：未找到已挂载的 MCP 服务器 "${cleanServerRef}"`,
        truncated: false,
        serverId: cleanServerRef,
        serverName: cleanServerRef,
        toolName: cleanTool
      };
    }
    if (server.enabled === false) {
      return {
        ok: false,
        text: `【MCP 调用拦截】：服务器 [${server.name}] 当前未启用`,
        truncated: false,
        serverId: server.id,
        serverName: server.name,
        toolName: cleanTool
      };
    }
    if (!cleanTool) {
      return {
        ok: false,
        text: '【MCP 调用失败】：缺少工具名称',
        truncated: false,
        serverId: server.id,
        serverName: server.name,
        toolName: ''
      };
    }
    const disabledSet = new Set(Array.isArray(server.disabledTools) ? server.disabledTools : []);
    if (disabledSet.has(cleanTool)) {
      return {
        ok: false,
        text: `【MCP 调用拦截】：工具 [${server.name}/${cleanTool}] 已被禁用`,
        truncated: false,
        serverId: server.id,
        serverName: server.name,
        toolName: cleanTool
      };
    }
    if (
      !this.isSimulation &&
      Array.isArray(server.tools) &&
      server.tools.length > 0 &&
      !server.tools.some(t => t && t.name === cleanTool)
    ) {
      return {
        ok: false,
        text: `【MCP 调用拦截】：服务器 [${server.name}] 未声明工具 "${cleanTool}"`,
        truncated: false,
        serverId: server.id,
        serverName: server.name,
        toolName: cleanTool
      };
    }

    const isLocal = this.isUsingLocalEndpoint(options?.role || 'architect');
    const maxResultChars = isLocal
      ? WorkerAntOrchestrator.LIMITS.mcpMaxResultLocal
      : WorkerAntOrchestrator.LIMITS.mcpMaxResultCloud;
    let callRes: { ok: boolean; text: string; truncated: boolean; rawChars: number } | null = null;

    try {
      if (this.isSimulation) {
        const simOut = await SimulationFactory.mockMcpToolCall(
          server.presetId || server.name || server.id,
          cleanTool,
          safeArgs,
          this.lang
        );
        const rawText = String(simOut?.text ?? '');
        const truncated = rawText.length > maxResultChars;
        callRes = {
          ok: simOut?.ok !== false,
          text: truncated
            ? `${rawText.slice(0, maxResultChars)}\n...[MCP output truncated to ${maxResultChars} chars]`
            : rawText,
          truncated,
          rawChars: rawText.length
        };
      } else {
        callRes = await this.stores.mcp.callTool(
          server,
          cleanTool,
          safeArgs,
          this.abortController?.signal || null,
          { isLocal, maxResultChars }
        );
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      const errMsg = err instanceof Error ? err.message : String(err);
      callRes = {
        ok: false,
        text: `【MCP 调用异常 (${server.name}/${cleanTool})】：${errMsg}`,
        truncated: false,
        rawChars: 0
      };
    }

    const resultText = String(callRes?.text || '');
    const logEntry: McpCallLogEntry = {
      time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      serverId: server.id,
      serverName: server.name,
      toolName: cleanTool,
      argsPreview: JSON.stringify(safeArgs).slice(0, 120),
      ok: Boolean(callRes?.ok),
      chars: resultText.length,
      truncated: Boolean(callRes?.truncated),
      preview: resultText.replace(/\s+/g, ' ').slice(0, 140)
    };
    this.mcpCallLogs.push(logEntry);
    if (this.mcpCallLogs.length > WorkerAntOrchestrator.LIMITS.mcpMaxLogEntries) this.mcpCallLogs.shift();

    this.callbacks.onNestFeed?.(
      'qa',
      `[MCP 工具调用] ${server.name}/${cleanTool} ➔ ${logEntry.ok ? `✅ 返回 ${logEntry.chars} 字` : '⚠️ 调用异常'}${
        logEntry.truncated ? '（已按窗口预算截断）' : ''
      }`
    );
    this.callbacks.onLog?.(
      'qa',
      `🔌 [MCP 工具] ${server.name}/${cleanTool}(${logEntry.argsPreview}) ➔ ${
        logEntry.ok ? `${logEntry.chars}字` : logEntry.preview
      }`
    );

    return {
      ok: logEntry.ok,
      text: resultText,
      truncated: logEntry.truncated,
      serverId: server.id,
      serverName: server.name,
      toolName: cleanTool
    };
  }

  /**
   * 多轮按需调阅审查执行器（AI 版 Ctrl+F 检索 needSearch + 精准行号调阅 needRead + 受控外部 MCP 工具 needMcp）：
   * 在单次调用内累计并去重保留各轮调阅结果，方法结束即释放上下文保持无记忆；同时透传异构排除选项。
   */
  async executeReviewWithTools(params: ReviewWithToolsParams): Promise<ReviewWithToolsResult> {
    const {
      taskLabel,
      role,
      computeTier,
      systemPrompt,
      initialUserPrompt,
      scopeFilesMap,
      outputMode = 'json',
      maxToolRounds = 2,
      maxRelayBatons = 2,
      excludeModel = null,
      excludeHost = null,
      simulationHandler = null
    } = params;

    const refPaths = Array.from(scopeFilesMap?.keys?.() || []).filter(k => k.startsWith('ref/'));
    const refHint =
      refPaths.length > 0
        ? `（参考资料也已挂载，可用 ${refPaths.slice(0, 6).join('、')} 路径直接检索或调阅）`
        : '';
    const isLocalRole = this.isUsingLocalEndpoint(role || 'architect');
    const mcpDigest =
      this.enableMcpTools && Array.isArray(this.activeMcpServers) && this.activeMcpServers.length > 0
        ? this.stores.mcp.buildMcpToolsPromptDigest(this.activeMcpServers, { isLocal: isLocalRole })
        : '';

    const toolGuideParts = [
      `【按需调阅原文工具协议（零盲猜写补丁）${refHint}】：`,
      '如果你看到的某文件是“大纲视图”或需要核对精确原文才能给出审查结论与补丁，可先返回以下 JSON 向系统调阅精确原文：',
      '{ "needSearch": [{ "filePath": "文件路径", "keyword": "关键词或/正则/i" }], "needRead": [{ "filePath": "文件路径", "startLine": 120, "endLine": 200 }] }',
      '系统会立即用 0 Token 返回带显式行号的原文片段，并在本轮审查内保留你此前已调阅的所有片段；写入补丁正文时严禁携带行号前缀。'
    ];
    if (mcpDigest) {
      toolGuideParts.push(
        '【外部 MCP 工具按需调用协议（仅在需查证文档/外部事实时使用）】：',
        '可在 JSON 中返回 needMcp 数组（单次审查最多 2 轮，调用结果仅限本轮使用后立刻释放）：',
        '{ "needMcp": [{ "server": "服务器ID或名称", "tool": "工具名", "arguments": {} }] }',
        `当前可用 MCP 工具清单：\n${mcpDigest}`
      );
    }
    const toolGuide = toolGuideParts.join('\n');

    const accumulatedToolOutputs: string[] = [];
    const seenQueries = new Set<string>();
    let currentUserPrompt = initialUserPrompt;
    let lastRes: RelayRunResult | undefined = undefined;
    let mcpRoundsUsed = 0;
    const maxMcpRounds = WorkerAntOrchestrator.LIMITS.mcpMaxToolRounds;
    const effectiveMaxRounds = mcpDigest ? Math.max(maxToolRounds, maxMcpRounds) : maxToolRounds;

    for (let round = 0; round <= effectiveMaxRounds; round++) {
      lastRes = await this.relayEngine.executeWithRelay({
        taskLabel: round === 0 ? taskLabel : `${taskLabel}·调阅后终判#${round}`,
        role,
        computeTier,
        systemPrompt: round < effectiveMaxRounds ? `${systemPrompt}\n\n${toolGuide}` : systemPrompt,
        userPrompt: currentUserPrompt,
        outputMode,
        maxRelayBatons,
        signal: this.abortController?.signal || null,
        acquireOptions: { excludeModel, excludeHost },
        simulationHandler: round === 0 ? simulationHandler : null
      });

      let parsed: Record<string, unknown> | null = null;
      try {
        const rawParsed =
          outputMode === 'review_patch'
            ? RelayContinuationEngine.parseReviewResponse(lastRes.content)
            : RelayContinuationEngine.parseJsonSafe(lastRes.content);
        if (rawParsed && typeof rawParsed === 'object' && !Array.isArray(rawParsed)) {
          parsed = rawParsed as Record<string, unknown>;
        }
      } catch {
        return { res: lastRes, parsed: null };
      }

      const needSearch =
        parsed && Array.isArray(parsed.needSearch) ? (parsed.needSearch as Array<Record<string, unknown>>) : [];
      const needRead =
        parsed && Array.isArray(parsed.needRead) ? (parsed.needRead as Array<Record<string, unknown>>) : [];
      const needMcp =
        parsed && Array.isArray(parsed.needMcp) ? (parsed.needMcp as Array<Record<string, unknown>>) : [];

      const hasSearch = needSearch.length > 0;
      const hasRead = needRead.length > 0;
      const hasMcp = Boolean(mcpDigest) && needMcp.length > 0 && mcpRoundsUsed < maxMcpRounds;
      if ((!hasSearch && !hasRead && !hasMcp) || round >= effectiveMaxRounds) {
        return { res: lastRes, parsed };
      }

      let addedThisRound = 0;
      let mcpExecutedThisRound = 0;
      if (hasSearch) {
        for (const q of needSearch.slice(0, 6)) {
          const filePath = String(q?.filePath || '').trim();
          const keyword = String(q?.keyword || '').trim();
          const key = `search::${filePath}::${keyword}`;
          if (!filePath || !keyword || seenQueries.has(key)) continue;
          seenQueries.add(key);
          addedThisRound++;
          const hit = FileOutlineAnalyzer.lookupScopeFile(scopeFilesMap, filePath);
          if (hit && typeof hit.content === 'string') {
            accumulatedToolOutputs.push(FileOutlineAnalyzer.searchKeyword(hit.key, hit.content, keyword, 10, 2));
          } else {
            accumulatedToolOutputs.push(`【Ctrl+F 检索失败】：未找到文件 ${filePath}`);
          }
        }
      }
      if (hasRead) {
        for (const r of needRead.slice(0, 6)) {
          const filePath = String(r?.filePath || '').trim();
          const startLine = Number(r?.startLine) || 1;
          const endLine = Number(r?.endLine) || startLine + 100;
          const key = `read::${filePath}::${startLine}::${endLine}`;
          if (!filePath || seenQueries.has(key)) continue;
          seenQueries.add(key);
          addedThisRound++;
          const hit = FileOutlineAnalyzer.lookupScopeFile(scopeFilesMap, filePath);
          if (hit && typeof hit.content === 'string') {
            accumulatedToolOutputs.push(FileOutlineAnalyzer.readLineRange(hit.key, hit.content, startLine, endLine, 220));
          } else {
            accumulatedToolOutputs.push(`【按行调阅失败】：未找到文件 ${filePath}`);
          }
        }
      }
      if (hasMcp) {
        const pendingCalls: Array<{ srvRef: string; tName: string; tArgs: Record<string, unknown> }> = [];
        for (const item of needMcp.slice(0, 4)) {
          const srvRef = String(item?.server || item?.serverId || '').trim();
          const tName = String(item?.tool || item?.name || '').trim();
          const tArgs =
            item?.arguments && typeof item.arguments === 'object' && !Array.isArray(item.arguments)
              ? (item.arguments as Record<string, unknown>)
              : {};
          if (!srvRef || !tName) continue;
          const key = `mcp::${srvRef}::${tName}::${JSON.stringify(tArgs)}`;
          if (seenQueries.has(key)) continue;
          seenQueries.add(key);
          pendingCalls.push({ srvRef, tName, tArgs });
        }
        if (pendingCalls.length > 0) {
          const mcpResults = await Promise.all(
            pendingCalls.map(c => this.executeMcpToolCall(c.srvRef, c.tName, c.tArgs, { role }))
          );
          for (const mr of mcpResults) {
            addedThisRound++;
            mcpExecutedThisRound++;
            accumulatedToolOutputs.push(
              `【MCP 工具结果 ${mr.serverName}/${mr.toolName} (${mr.ok ? '成功' : '失败'})】\n${mr.text}`
            );
          }
          mcpRoundsUsed++;
        }
      }

      if (addedThisRound === 0) {
        return { res: lastRes, parsed };
      }

      const querySummary = [
        hasSearch ? `Ctrl+F检索 ${needSearch.length} 次` : '',
        hasRead ? `调阅行号 ${needRead.length} 段` : '',
        mcpExecutedThisRound > 0 ? `MCP工具 ${mcpExecutedThisRound} 次` : ''
      ]
        .filter(Boolean)
        .join(' + ');
      this.callbacks.onNestFeed?.(
        'qa',
        `[精准调阅] ${taskLabel} 发起 ${querySummary}，累计已递送 ${accumulatedToolOutputs.length} 段客观数据！`
      );
      this.callbacks.onLog?.('qa', `🔎 [按需调阅] ${taskLabel}：${querySummary}（累计 ${accumulatedToolOutputs.length} 段）`);

      currentUserPrompt = [
        initialUserPrompt,
        `\n=== 系统累计已按你的要求完成精准检索、行号调阅与工具查询（请严格复制真实原文正文构造补丁，不要携带行号前缀） ===\n${accumulatedToolOutputs.join('\n\n')}`
      ].join('\n');
    }

    return { res: lastRes, parsed: null };
  }

  stop({ discard = false }: { discard?: boolean } = {}): void {
    if (discard) {
      this.discarded = true;
    }
    if (!this.userAcceptedEarly && !this.discarded) {
      this.stoppedByUser = true;
    }
    if (this.abortController) {
      this.abortController.abort();
    }
  }

  acceptByUser(): void {
    this.userAcceptedEarly = true;
    this.stoppedByUser = false;
    this.stop();
    this.persistCheckpoint(true).catch(() => {});
    this.callbacks.onStep?.('delivered');
    this.callbacks.onNestFeed?.('done', '[甲方收货] 你已拍板验收通过，全部成品打包就绪！');
    this.callbacks.onLog?.('qa', '✅ 甲方已手动验收通过，项目正式结项交货！');
    this.callbacks.onUpdate?.();
  }

  /** 通用并发池执行器（榨干多 API 并行吞吐，支持严格中止传递） */
  async runConcurrentPool<T>(items: T[], concurrency: number, workerFn: (item: T) => Promise<void>): Promise<void> {
    const queue = [...items];
    const workers = Array.from({ length: Math.min(Math.max(1, concurrency), queue.length) }, async () => {
      while (queue.length > 0) {
        if (this.abortController?.signal?.aborted) {
          throw new DOMException('用户终止任务', 'AbortError');
        }
        const item = queue.shift();
        if (item !== undefined) {
          await workerFn(item);
        }
      }
    });
    await Promise.all(workers);
  }

  /**
   * 拓扑序并发执行器：
   * 支持 task.dependsOn 跨文件依赖，无依赖或依赖已就绪的任务立即并发开工；
   * 若模型意外规划出循环依赖，自动检测并破环降级执行，绝不死锁。
   */
  async runTopologicalConcurrentPool(
    taskIds: string[],
    concurrency: number,
    workerFn: (taskId: string) => Promise<void>
  ): Promise<void> {
    const validSet = new Set(taskIds);
    const pending = new Set(taskIds);
    const completed = new Set<string>();
    const inFlight = new Set<string>();

    const getReadyTasks = (): string[] => {
      const ready: string[] = [];
      for (const id of pending) {
        if (inFlight.has(id)) continue;
        const rec = this.taskRecords.get(id);
        const deps = (rec?.dependsOn || []).filter(d => d !== id && validSet.has(d));
        if (deps.every(d => completed.has(d))) {
          ready.push(id);
        }
      }
      if (ready.length === 0 && inFlight.size === 0 && pending.size > 0) {
        const first = pending.values().next().value as string | undefined;
        if (first) {
          this.callbacks.onLog?.('qa', `⚠️ 检测到工单循环依赖，已自动破环并优先放行 [${first}]`);
          ready.push(first);
        }
      }
      return ready;
    };

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const tryDispatch = (): void => {
        if (settled) return;
        if (this.abortController?.signal?.aborted) {
          settled = true;
          reject(new DOMException('用户终止任务', 'AbortError'));
          return;
        }
        if (pending.size === 0 && inFlight.size === 0) {
          settled = true;
          resolve();
          return;
        }
        const readyList = getReadyTasks();
        while (inFlight.size < Math.max(1, concurrency) && readyList.length > 0) {
          const nextId = readyList.shift();
          if (!nextId || inFlight.has(nextId)) continue;
          inFlight.add(nextId);
          Promise.resolve(workerFn(nextId))
            .then(() => {
              inFlight.delete(nextId);
              pending.delete(nextId);
              completed.add(nextId);
              tryDispatch();
            })
            .catch(err => {
              inFlight.delete(nextId);
              if (!settled) {
                settled = true;
                reject(err);
              }
            });
        }
      };
      tryDispatch();
    });
  }

  private _asSegmentRelay(): AutoSegmentRelayLike {
    return {
      executeWithRelay: opts =>
        this.relayEngine.executeWithRelay(opts as unknown as Parameters<RelayContinuationEngine['executeWithRelay']>[0]),
      stitchChunks: (acc, inc) => this.relayEngine.stitchChunks(acc, inc)
    };
  }

  protected _asDebateOrchestrator(): DebateOrchestratorLike {
    return {
      lastArchitectMeta: this.lastArchitectMeta,
      getEffectiveReadLimit: role => this.getEffectiveReadLimit(role),
      executeReviewWithTools: params =>
        this.executeReviewWithTools(params as unknown as ReviewWithToolsParams)
    };
  }

  /**
   * 超长单文件滑动窗口并行分片审查：
   * 按带显式行号的重叠窗口并行调派无记忆评审员核验并输出外部 <patch> 块
   */
  async runSlidingWindowReviewForFile(
    rec: TaskRecordRuntime,
    roleLabel: '部门主管' | '产品经理' = '部门主管',
    maxRelayBatons = 2
  ): Promise<number> {
    const effLimit = this.getEffectiveReadLimit(roleLabel === '产品经理' ? 'architect' : 'supervisor');
    const text = String(rec?.output || '');
    if (text.length <= effLimit) return 0;

    const windowSize = Math.max(1200, Math.min(effLimit, WorkerAntOrchestrator.LIMITS.slidingWindowMaxChars));
    const overlap = Math.min(WorkerAntOrchestrator.LIMITS.slidingWindowOverlapCap, Math.floor(windowSize * 0.15));
    const windows = FileOutlineAnalyzer.splitSlidingWindows(text, windowSize, overlap);
    if (windows.length <= 1) return 0;

    const winSizeLabel = windowSize >= 10000 ? `${Math.round(windowSize / 1000)}k` : String(windowSize);
    this.callbacks.onNestFeed?.(
      'sup',
      `[滑窗分片审查] ${rec.filePath} (${text.length}字 > 上限 ${effLimit}字)，已切分为 ${windows.length} 个重叠窗口并行审查！`
    );
    this.callbacks.onLog?.(
      'qa',
      `🪟 [滑动窗口分片审查] ${rec.filePath} 共 ${windows.length} 片（每片 ~${winSizeLabel} 字），并行调派无记忆评审员核验`
    );

    const collectedPatches: Array<{ winIdx: number; reason: string; patch: string; authorName: string }> = [];
    await this.runConcurrentPool(windows, Math.min(this.concurrencyLimit, windows.length), async win => {
      const sysPrompt = [
        `你是工蚁系统的【${roleLabel}分片质检员】（无历史记忆，只审查下方这一段带显式行号的窗口内容）。`,
        getLanguageOutputDirective(this.lang),
        '请仔细检查本窗口内是否存在语法错误、逻辑漏洞、前后设定冲突或未完成的占位符。',
        WorkerAntOrchestrator.PROMPT_CLAUSES.cleanDeliveryPatch,
        '若本窗口无明显问题，直接输出 JSON：{ "hasIssue": false }；',
        '若有问题，先输出元数据 JSON { "hasIssue": true, "reason": "问题简述" }，然后在 JSON 外部紧跟 <patch taskId="' +
          rec.id +
          '" reason="问题简述"> 标签，内部放标准 SEARCH/REPLACE 块（严禁把行号前缀写进 SEARCH/REPLACE 正文）。'
      ].join('\n');

      const usrPrompt = [
        `文件: ${rec.filePath}（滑动窗口 ${win.windowIndex}/${windows.length}：第 ${win.startLine}~${win.endLine} 行 / 共 ${win.totalLines} 行）`,
        this.sharedSchema ? `全局共享契约字典：\n${this.sharedSchema}` : '',
        `交接标准：${rec.interfaceContract}`,
        `本窗口带显式行号原文：\n${win.numberedText}`
      ]
        .filter(Boolean)
        .join('\n\n');

      const res = await this.relayEngine.executeWithRelay({
        taskLabel: `滑窗审查#${win.windowIndex}·${rec.filePath}`,
        role: roleLabel === '产品经理' ? 'architect' : 'supervisor',
        computeTier: 'medium',
        systemPrompt: sysPrompt,
        userPrompt: usrPrompt,
        outputMode: 'review_patch',
        maxRelayBatons: Math.max(2, maxRelayBatons),
        signal: this.abortController?.signal || null,
        simulationHandler: this.isSimulation
          ? async () => ({ text: JSON.stringify({ hasIssue: false }), finishReason: 'stop' })
          : null
      });

      try {
        const obj = RelayContinuationEngine.parseReviewResponse(res.content);
        const orders = Array.isArray(obj?.reworkOrders) ? (obj.reworkOrders as Array<Record<string, unknown>>) : [];
        const patchFromOrders = String(orders[0]?.searchReplacePatch || obj?.searchReplacePatch || '');
        if ((obj?.hasIssue || patchFromOrders) && /<{5,}/.test(patchFromOrders)) {
          collectedPatches.push({
            winIdx: win.windowIndex,
            reason: String(obj?.reason || orders[0]?.reason || `窗口#${win.windowIndex}缺陷修复`),
            patch: patchFromOrders,
            authorName: res.nodesUsed[0]?.nodeName || roleLabel
          });
        }
      } catch {
        // 忽略畸形滑窗审查响应
      }
    });

    collectedPatches.sort((a, b) => a.winIdx - b.winIdx);
    let appliedTotal = 0;
    for (const item of collectedPatches) {
      const ok = await this.applyPatchByOrdinaryEmployee(rec.id, item.patch, {
        authorRole: roleLabel,
        authorName: `${item.authorName}·滑窗#${item.winIdx}`,
        reason: item.reason
      });
      if (ok) appliedTotal++;
    }
    return appliedTotal;
  }

  /** 阶段 0：规划里程碑演进路线图（单里程碑零 LLM 消耗直接生成，其余模式由产品经理 AI 自主评估阶段数） */
  async planMilestoneRoadmap(userGoal: string, maxRelayBatons = 4): Promise<MilestoneRoadmap> {
    const activeSpec = getDimensionSpec(this.dimensionKey, this.lang);
    const stageGate3AActive = this._getActiveExpFlags().expStageGate3A;

    if (stageGate3AActive) {
      const isEn = I18nManager.normalizeLang(this.lang) === 'en-US';
      const title = SimulationFactory._extractCleanTopic(userGoal, activeSpec.name, 40);
      const gates: MilestoneItem[] = isEn
        ? [
            {
              index: 0,
              id: 'G1',
              gateStage: 1,
              title: 'Gate 1 · Greybox Prototype',
              goal: `Deliver the minimal playable core loop and primary architecture skeleton for: ${userGoal}`,
              scopeNote: 'Core loop prototype (co_create debate)',
              acceptanceCriteria: 'Core loop runs with zero errors and clear module contracts',
              status: 'pending'
            },
            {
              index: 1,
              id: 'G2',
              gateStage: 2,
              title: 'Gate 2 · Vertical Slice',
              goal: 'Complete an end-to-end vertical slice and lock the sharedSchema plus core browser regression assertions.',
              scopeNote: 'Vertical slice & permanent contract freeze',
              acceptanceCriteria: 'All slice features runnable; sharedSchema & regression assertions frozen upon pass',
              status: 'pending'
            },
            {
              index: 2,
              id: 'G3',
              gateStage: 3,
              title: 'Gate 3 · Industrial Production',
              goal: 'Scale out full content, secondary systems, and modules atop the frozen Gate 2 contracts without breaking regressions.',
              scopeNote: 'Production scale-out (frozen contracts immutable)',
              acceptanceCriteria: 'All Gate 2 regression assertions stay green; frozen contracts untouched',
              status: 'pending'
            },
            {
              index: 3,
              id: 'G4',
              gateStage: 4,
              title: 'Gate 4 · Gold Master Polish',
              goal: 'Final bug-fix, edge-case hardening, and zero-stub polish for clean release delivery.',
              scopeNote: 'Strict critique_only & deterministic SEARCH/REPLACE polish',
              acceptanceCriteria: 'Zero placeholders/TODOs, zero runtime errors, all regressions pass',
              status: 'pending'
            }
          ]
        : [
            {
              index: 0,
              id: 'G1',
              gateStage: 1,
              title: 'Gate 1 · 白盒原型',
              goal: `聚焦最小可玩/可用核心循环，交付白盒原型骨架：${userGoal}`,
              scopeNote: '最小可玩核心循环（co_create 共创辩论）',
              acceptanceCriteria: '核心循环可运行、零报错且接口骨架清晰',
              status: 'pending'
            },
            {
              index: 1,
              id: 'G2',
              gateStage: 2,
              title: 'Gate 2 · 垂直切片',
              goal: '打通端到端垂直切片，通关后永久冻结全局共享契约（sharedSchema）与核心回归断言。',
              scopeNote: '垂直切片验收与核心契约永久冻结',
              acceptanceCriteria: '垂直切片端到端跑通，冻结 sharedSchema 与核心回归断言',
              status: 'pending'
            },
            {
              index: 2,
              id: 'G3',
              gateStage: 3,
              title: 'Gate 3 · 工业化量产',
              goal: '严格遵守已冻结的 Gate 2 核心契约，并行扩充完整内容与外围系统并确保全部回归断言保持绿灯。',
              scopeNote: '禁改已冻结核心契约，新增内容须跑绿 Gate 2 回归断言',
              acceptanceCriteria: '全部 Gate 2 回归断言绿灯通过，冻结契约零破坏',
              status: 'pending'
            },
            {
              index: 3,
              id: 'G4',
              gateStage: 4,
              title: 'Gate 4 · 封版打磨',
              goal: '执行最终排雷、边界加固与零占位符打磨，达到可直接发布的封版质量。',
              scopeNote: '强制 critique_only 只挑刺 + 严格 SEARCH/REPLACE 零占位符放行',
              acceptanceCriteria: '零 TODO/空壳占位符、零运行时报错、全部回归绿灯',
              status: 'pending'
            }
          ];
      this.roadmap = {
        projectTitle: title,
        overallVision: isEn ? '3A Four-Stage Gate Production Pipeline' : '3A 四道阶段门控工业化生产流水线',
        stageGate3A: true,
        milestones: gates
      };
      this.currentMilestoneIndex = 0;
      this.callbacks.onNestFeed?.(
        'arch',
        `[3A 阶段门控] 已锁定 4 道标准门控：${gates.map(g => `${g.id} ${g.title}`).join(' ➔ ')}`
      );
      this.callbacks.onLog?.('qa', '🏗️ [3A 阶段门控] 已规划 4 道标准门控里程碑');
      await this.persistCheckpoint(false);
      this.callbacks.onUpdate?.();
      return this.roadmap;
    }

    const wantsSingle = this.milestoneMode === 'single' || this.targetMilestones === 1;

    if (wantsSingle) {
      const singleTitle = SimulationFactory._extractCleanTopic(userGoal, activeSpec.name, 40);
      this.roadmap = {
        projectTitle: singleTitle,
        overallVision: String(userGoal || '').slice(0, 160),
        milestones: [
          {
            index: 0,
            id: 'M1',
            title: '完整核心交付',
            goal: userGoal,
            scopeNote: '单里程碑完整交付全部核心产物',
            acceptanceCriteria: '全部交付物语法零报错、契约一致并满足甲方核心红线',
            status: 'pending'
          }
        ]
      };
      this.currentMilestoneIndex = 0;
      await this.persistCheckpoint(false);
      this.callbacks.onUpdate?.();
      return this.roadmap;
    }

    this.callbacks.onStep?.('architect');
    this.callbacks.onLane?.('arch', '规划里程碑路线图', '正在自主评估项目体量与阶段划分...');
    this.callbacks.onNestFeed?.('arch', `[产品经理] 正在自主评估里程碑演进路线图（模式：${this.milestoneMode}）...`);
    this.callbacks.onLog?.('qa', '🗺️ [里程碑路线图] 产品经理正在评估项目体量并规划里程碑...');

    const countHint =
      this.targetMilestones > 1
        ? `请严格规划为 ${this.targetMilestones} 个渐进式里程碑。`
        : this.milestoneMode === 'multi'
        ? '当前为多里程碑模式（multi）：请将工程拆解为 2~4 个渐进式可验收里程碑。'
        : '当前为自动规划模式（auto）：普通短文、单一文档、小脚本或单次即可做完的清晰需求必须直接只规划 1 个里程碑（milestones 长度 = 1），切勿过度拆阶段；仅对多系统软件、完整游戏、长篇多章作品等真正庞大的工程才拆解为 2~4 个渐进式里程碑。';

    const redlineNote =
      this.userRedlines.length > 0
        ? `\n【甲方核心红线】：\n${this.userRedlines.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
        : '';
    const skillsNote =
      Array.isArray(this.activeSkills) && this.activeSkills.length > 0
        ? `\n【已挂载专业技能】：${this.activeSkills
            .slice(0, this.isUsingLocalEndpoint('architect') ? 2 : 6)
            .map(s => s.name)
            .join('、')}`
        : '';

    const systemPrompt = [
      '你是工蚁系统的【产品经理】（无历史记忆，专职评估项目体量并规划里程碑演进路线图）。',
      getLanguageOutputDirective(this.lang),
      countHint,
      '【增量筑巢原则】：',
      '1. 单次即可高质量交付的任务只设 1 个里程碑；仅当项目确实包含多个可独立验收的子阶段时再拆分为多里程碑。',
      '2. 多里程碑工程中，每个里程碑应聚焦 1 个清晰、独立可运行/可验收的增量目标（例如大型交互应用或游戏可先交付可运行核心骨架，再增量扩展玩法系统与打磨）。',
      '严格输出 JSON：',
      '{ "projectTitle": "项目名称", "overallVision": "总体愿景(60字内)", "milestones": [{ "id": "M1", "title": "里程碑短标题", "goal": "本阶段增量交付目标", "scopeNote": "本阶段聚焦边界", "acceptanceCriteria": "本阶段可量化验收标准" }] }'
    ].join('\n');

    const userPrompt = `甲方总任务需求：\n${userGoal}${redlineNote}${skillsNote}`;

    const res = await this.relayEngine.executeWithRelay({
      taskLabel: '产品经理规划里程碑路线图',
      role: 'architect',
      computeTier: 'high',
      systemPrompt,
      userPrompt,
      outputMode: 'json',
      maxRelayBatons: Math.min(3, maxRelayBatons),
      signal: this.abortController?.signal || null,
      simulationHandler: this.isSimulation
        ? () =>
            SimulationFactory.mockMilestoneRoadmap(userGoal, this.dimensionKey, this.lang, {
              targetMilestones: this.targetMilestones
            })
        : null
    });

    let parsed: Record<string, unknown> | null = null;
    try {
      const obj = RelayContinuationEngine.parseJsonSafe(res.content);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        parsed = obj as Record<string, unknown>;
      }
    } catch {
      // 忽略解析异常，回退单里程碑
    }

    const rawList =
      parsed && Array.isArray(parsed.milestones) && parsed.milestones.length > 0
        ? (parsed.milestones as Array<Record<string, unknown>>)
        : [];
    if (rawList.length === 0) {
      this.roadmap = {
        projectTitle: String(parsed?.projectTitle || SimulationFactory._extractCleanTopic(userGoal, activeSpec.name, 40)),
        overallVision: String(parsed?.overallVision || String(userGoal || '').slice(0, 160)),
        milestones: [
          {
            index: 0,
            id: 'M1',
            title: '完整核心交付',
            goal: userGoal,
            scopeNote: '完整交付核心产物',
            acceptanceCriteria: '满足甲方需求与核心红线',
            status: 'pending'
          }
        ]
      };
    } else {
      this.roadmap = {
        projectTitle: String(parsed?.projectTitle || activeSpec.name).trim(),
        overallVision: String(parsed?.overallVision || '').trim(),
        milestones: rawList.map(
          (m, idx): MilestoneItem => ({
            index: idx,
            id: String(m.id || `M${idx + 1}`),
            title: String(m.title || `里程碑 ${idx + 1}`).trim(),
            goal: String(m.goal || userGoal).trim(),
            scopeNote: String(m.scopeNote || '').trim(),
            acceptanceCriteria: String(m.acceptanceCriteria || '').trim(),
            status: 'pending'
          })
        )
      };
    }

    this.currentMilestoneIndex = 0;
    this.callbacks.onNestFeed?.(
      'arch',
      `[里程碑路线图] 已规划 ${this.roadmap.milestones.length} 个里程碑：${this.roadmap.milestones
        .map(m => `${m.id} ${m.title}`)
        .join(' ➔ ')}`
    );
    this.callbacks.onLog?.(
      'qa',
      `🗺️ [里程碑路线图] 《${this.roadmap.projectTitle}》共 ${this.roadmap.milestones.length} 阶段：${this.roadmap.milestones
        .map(m => `${m.id}:${m.title}`)
        .join(' -> ')}`
    );
    await this.persistCheckpoint(false);
    this.callbacks.onUpdate?.();
    return this.roadmap;
  }

  /** 将结构化蓝图落地初始化到部门与工单注册表（incremental=true 时保留前序成品与已完成工单，增量合并新工单） */
  _hydrateBlueprintState(blueprint: BlueprintSpec, { incremental = false }: { incremental?: boolean } = {}): void {
    if (!incremental || !this.blueprint) {
      this.blueprint = blueprint;
      this.sharedSchema = String(blueprint.sharedSchema || '').trim();
      this.taskRecords.clear();
      this.departmentStates.clear();
      this.decoherenceResults.clear();
      this.latestIframeProbe = null;
    } else {
      if (blueprint.sharedSchema && String(blueprint.sharedSchema).trim()) {
        this.sharedSchema = String(blueprint.sharedSchema).trim();
      }
      if (blueprint.architectureSummary) {
        this.blueprint.architectureSummary = blueprint.architectureSummary;
      }
      this.latestIframeProbe = null;
    }

    let empSeq = this.taskRecords.size + 1;
    const existingDeptsById = new Map<string, BlueprintDepartment>(
      (this.blueprint.departments || []).map(d => [d.id, d])
    );
    const idRemap = new Map<string, string>();
    const newlyRegisteredIds: string[] = [];

    for (const dept of blueprint.departments || []) {
      const rawComplexity = typeof dept.complexity === 'string' ? dept.complexity.trim().toLowerCase() : '';
      const isComplex = rawComplexity ? rawComplexity === 'complex' : (dept.tasks || []).length >= 3;
      dept.complexity = isComplex ? 'complex' : 'simple';
      const routedViaSupervisor = isComplex && this.isSupervisorActive();

      if (incremental) {
        if (!existingDeptsById.has(dept.id)) {
          const clonedDept: BlueprintDepartment = { ...dept, tasks: [] };
          this.blueprint.departments.push(clonedDept);
          existingDeptsById.set(dept.id, clonedDept);
        }
      }

      if (!incremental || !this.departmentStates.has(dept.id)) {
        this.departmentStates.set(dept.id, {
          complexity: dept.complexity,
          routedViaSupervisor,
          supervisorStatus: routedViaSupervisor ? 'splitting' : 'bypassed',
          supervisorNode: null,
          supervisorReport: routedViaSupervisor
            ? ''
            : dept.complexity === 'simple'
            ? '简单活，产品经理直发普通员工（免经中层）'
            : '甲方已精简部门主管，产品经理直发普通员工'
        });
      } else if (routedViaSupervisor) {
        const ds = this.departmentStates.get(dept.id);
        if (ds) ds.supervisorStatus = 'splitting';
      }

      const targetDept = (incremental ? existingDeptsById.get(dept.id) : dept) || dept;
      const normalizedTasks: BlueprintTask[] = [];
      for (const t of dept.tasks || []) {
        const safeFilePath = DecoherenceVerifier.normalizeVirtualPath(t.filePath);
        if (!safeFilePath) continue;
        t.filePath = safeFilePath;

        const rawId = String(t.id || '').trim() || `task_${this.currentMilestoneIndex + 1}_${empSeq}`;
        const existingByPath = Array.from(this.taskRecords.values()).find(
          r => String(r.filePath || '').trim().toLowerCase() === safeFilePath.toLowerCase()
        );

        if (incremental && existingByPath) {
          if (rawId !== existingByPath.id && !idRemap.has(rawId)) {
            idRemap.set(rawId, existingByPath.id);
          }
          const prevInst = String(existingByPath.antInstruction || '').trim();
          const nextInst = String(t.antInstruction || '').trim();
          if (existingByPath.output && (!nextInst || nextInst === prevInst)) {
            continue;
          }
          if (nextInst) existingByPath.antInstruction = nextInst;
          if (t.interfaceContract) existingByPath.interfaceContract = t.interfaceContract;
          if (typeof t.useBrick === 'string' && t.useBrick.trim()) existingByPath.useBrick = t.useBrick.trim();
          if (t.brickParams && typeof t.brickParams === 'object' && !Array.isArray(t.brickParams)) {
            existingByPath.brickParams = { ...t.brickParams };
          }
          if (typeof t.brickNeedsCustomGlue === 'boolean') {
            existingByPath.brickNeedsCustomGlue = t.brickNeedsCustomGlue;
          }
          if (Array.isArray(t.usePackages)) {
            existingByPath.usePackages = t.usePackages.map(p => String(p || '').trim()).filter(Boolean);
          }
          if (Array.isArray(t.useMcpTools)) {
            existingByPath.useMcpTools = t.useMcpTools.map(m => String(m || '').trim()).filter(Boolean);
          }
          if (Array.isArray(t.dependsOn)) {
            existingByPath.dependsOn = t.dependsOn.filter(Boolean);
          }
          if (Array.isArray(t.refFiles)) {
            existingByPath.refFiles = t.refFiles.filter(Boolean);
          }
          if (t.minDepth !== undefined && String(t.minDepth).trim() !== '') {
            existingByPath.minDepth = t.minDepth;
          }
          if (typeof t.segmentProcess === 'boolean') {
            existingByPath.segmentProcess = t.segmentProcess;
          }
          for (const bpDept of this.blueprint.departments || []) {
            const bpTask = (bpDept.tasks || []).find(item => item && item.id === existingByPath.id);
            if (bpTask) {
              bpTask.antInstruction = existingByPath.antInstruction;
              bpTask.interfaceContract = existingByPath.interfaceContract;
              bpTask.dependsOn = [...(existingByPath.dependsOn || [])];
              bpTask.refFiles = [...(existingByPath.refFiles || [])];
              bpTask.minDepth = existingByPath.minDepth;
              bpTask.segmentProcess = Boolean(existingByPath.segmentProcess);
              bpTask.useBrick = existingByPath.useBrick || '';
              bpTask.brickParams = existingByPath.brickParams ? { ...existingByPath.brickParams } : null;
              bpTask.brickNeedsCustomGlue = Boolean(existingByPath.brickNeedsCustomGlue);
              bpTask.usePackages = [...(existingByPath.usePackages || [])];
              bpTask.useMcpTools = [...(existingByPath.useMcpTools || [])];
              break;
            }
          }
          if (!newlyRegisteredIds.includes(existingByPath.id)) {
            newlyRegisteredIds.push(existingByPath.id);
          }
          if (existingByPath.output && nextInst && nextInst !== prevInst) {
            existingByPath.baseContentForExtension = existingByPath.output;
            existingByPath.milestoneIndex = this.currentMilestoneIndex;
            existingByPath.status = 'queued';
          } else if (!existingByPath.output) {
            existingByPath.milestoneIndex = this.currentMilestoneIndex;
            existingByPath.status = 'queued';
          }
          continue;
        }

        let safeId = rawId;
        if (this.taskRecords.has(safeId)) {
          const baseSuffix = `${rawId}_m${this.currentMilestoneIndex + 1}`;
          safeId = baseSuffix;
          let dupSeq = 2;
          while (this.taskRecords.has(safeId)) {
            safeId = `${baseSuffix}_${dupSeq++}`;
          }
        }
        if (rawId !== safeId && !idRemap.has(rawId)) {
          idRemap.set(rawId, safeId);
        }
        t.id = safeId;

        const taskEntry: BlueprintTask = {
          ...t,
          id: safeId,
          filePath: safeFilePath,
          dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn.filter(Boolean) : [],
          refFiles: Array.isArray(t.refFiles) ? t.refFiles.filter(Boolean) : [],
          useBrick: typeof t.useBrick === 'string' ? t.useBrick.trim() : '',
          brickParams:
            t.brickParams && typeof t.brickParams === 'object' && !Array.isArray(t.brickParams)
              ? { ...t.brickParams }
              : null,
          brickNeedsCustomGlue: Boolean(t.brickNeedsCustomGlue),
          usePackages: Array.isArray(t.usePackages)
            ? t.usePackages.map(p => String(p || '').trim()).filter(Boolean)
            : [],
          useMcpTools: Array.isArray(t.useMcpTools)
            ? t.useMcpTools.map(m => String(m || '').trim()).filter(Boolean)
            : []
        };
        if (incremental) {
          targetDept.tasks = targetDept.tasks || [];
          if (!targetDept.tasks.some(x => x.id === safeId)) {
            targetDept.tasks.push(taskEntry);
          }
        } else {
          normalizedTasks.push(taskEntry);
        }
        this.taskRecords.set(safeId, {
          ...taskEntry,
          antNumber: empSeq++,
          deptId: targetDept.id,
          deptName: targetDept.name,
          routedViaSupervisor,
          milestoneIndex: this.currentMilestoneIndex,
          status: 'queued',
          output: '',
          isolatedPrompt: '',
          relayTrace: [],
          patchHistory: [],
          assignedNodes: [],
          supervisorNote: '',
          reworkCount: 0
        });
        newlyRegisteredIds.push(safeId);
      }
      if (!incremental) {
        targetDept.tasks = normalizedTasks;
      }
    }

    if (idRemap.size > 0 && newlyRegisteredIds.length > 0) {
      const newlyRegisteredSet = new Set(newlyRegisteredIds);
      for (const taskId of newlyRegisteredIds) {
        const rec = this.taskRecords.get(taskId);
        if (!rec || !Array.isArray(rec.dependsOn) || rec.dependsOn.length === 0) continue;
        rec.dependsOn = Array.from(
          new Set(rec.dependsOn.map(depId => idRemap.get(depId) || depId).filter(depId => depId && depId !== taskId))
        );
      }
      for (const dept of this.blueprint.departments || []) {
        for (const taskItem of dept.tasks || []) {
          if (!taskItem || !newlyRegisteredSet.has(taskItem.id)) continue;
          const rec = this.taskRecords.get(taskItem.id);
          if (rec) {
            taskItem.dependsOn = [...(rec.dependsOn || [])];
          }
        }
      }
    }
  }

  /** 步骤 1 需求规格化 ➔ 步骤 2 集体记忆偏好融合与冲突仲裁（无有效记忆时零消耗直通） */
  async _runRequirementAndPreferenceAlignment(params: {
    effectiveGoal: string;
    refSummary?: string;
    activeSpec: ReturnType<typeof getDimensionSpec>;
    pmReadLimit?: number;
    maxRelayBatons?: number;
    milestone?: MilestoneItem | null;
  }): Promise<{ specBlock: string; prefBlock: string }> {
    const {
      effectiveGoal,
      refSummary = '',
      activeSpec,
      pmReadLimit = 16000,
      maxRelayBatons = 4,
      milestone = null
    } = params;

    const compactMem = pmReadLimit <= WorkerAntOrchestrator.LIMITS.compactBudgetChars;
    const memoryPromptText = this.enableCollectiveMemory
      ? CollectiveMemoryStore.formatMemoryForPrompt(this.collectiveMemoryProfile, this.dimensionKey, {
          compact: compactMem
        })
      : '';

    if (!memoryPromptText) {
      this.requirementSpec = null;
      this.effectivePreferenceDirective = '';
      this.preferenceAlignmentReport = null;
      return { specBlock: '', prefBlock: '' };
    }

    const dimSpec = activeSpec?.specPrompt || '';
    const redlineNote =
      this.userRedlines.length > 0
        ? `【甲方当次核心红线】：\n${this.userRedlines.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
        : '';
    const msNote = milestone ? `【当前里程碑】：${milestone.id} ${milestone.title} — ${milestone.goal}` : '';

    this.callbacks.onLane?.('arch', '步骤1·解析当次硬要求', '独立提炼客观需求规格基线');
    this.callbacks.onNestFeed?.('arch', '[产品经理 · 步骤1] 正在物理隔离历史记忆，独立解析用户当次硬要求与边界...');
    const babelArchBlock = this._buildBabelProtocolBlock({ role: 'architect' });
    const step1Sys = [
      '你是工蚁系统的【产品经理】（无历史记忆，仅执行步骤 1：解析用户当次客观硬要求）。',
      getLanguageOutputDirective(this.lang),
      babelArchBlock,
      dimSpec,
      '请严格基于甲方当次需求与红线，提炼客观、无歧义的需求规格基线 JSON，严禁自行脑补未提及的额外范围：',
      '{ "coreGoal": "一句话核心目标", "mustHaves": ["必交付硬要求"], "hardConstraints": ["当次不可违背的红线与技术边界"], "explicitStyle": "用户本次显式指定的风格或留空" }'
    ]
      .filter(Boolean)
      .join('\n');
    const step1Usr = [`甲方当次需求：\n${effectiveGoal}`, msNote, redlineNote, refSummary].filter(Boolean).join('\n\n');

    let reqSpec: RequirementSpecData = {
      coreGoal: String(effectiveGoal || '').slice(0, 120),
      mustHaves: [],
      hardConstraints: [...this.userRedlines],
      explicitStyle: ''
    };
    try {
      const step1Res = await this.relayEngine.executeWithRelay({
        taskLabel: '步骤1·解析用户当次硬要求',
        role: 'architect',
        computeTier: 'high',
        systemPrompt: step1Sys,
        userPrompt: step1Usr,
        outputMode: 'json',
        maxRelayBatons: Math.min(2, maxRelayBatons),
        signal: this.abortController?.signal || null,
        simulationHandler: this.isSimulation
          ? () => SimulationFactory.mockRequirementSpec(effectiveGoal, this.userRedlines, this.lang)
          : null
      });
      const parsed1 = RelayContinuationEngine.parseJsonSafe(step1Res.content);
      if (parsed1 && typeof parsed1 === 'object' && !Array.isArray(parsed1)) {
        const p1 = parsed1 as Record<string, unknown>;
        reqSpec = {
          coreGoal: String(p1.coreGoal || reqSpec.coreGoal).trim(),
          mustHaves: Array.isArray(p1.mustHaves) ? p1.mustHaves.map(s => String(s || '').trim()).filter(Boolean) : [],
          hardConstraints: Array.isArray(p1.hardConstraints)
            ? p1.hardConstraints.map(s => String(s || '').trim()).filter(Boolean)
            : [...this.userRedlines],
          explicitStyle: String(p1.explicitStyle || '').trim()
        };
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
    }
    this.requirementSpec = reqSpec;

    this.callbacks.onLane?.('arch', '步骤2·融合集体记忆偏好', '执行优先级仲裁与避坑对齐');
    this.callbacks.onNestFeed?.('arch', '[产品经理 · 步骤2] 正在将工蚁集体记忆与当次需求基线融合，自动豁免冲突偏好...');
    const step2Sys = [
      '你是工蚁系统的【产品经理】（无历史记忆，仅执行步骤 2：在需求规格基线之上融合工蚁集体记忆偏好并做冲突仲裁）。',
      getLanguageOutputDirective(this.lang),
      babelArchBlock,
      '【最高优先级铁律】：当次用户需求与核心红线 > 领域偏好/避坑 > 全局偏好/避坑。',
      '1. 凡是与 Step 1《需求规格基线》或 explicitStyle 冲突的历史偏好，必须主动豁免并写入 skippedConflicts（说明豁免原因）；',
      '2. 与当次需求兼容的高价值偏好和避坑禁区，转化为本单可直接落地的可执行条目；',
      '严格输出 JSON：{ "styleDirectives": ["本单应落实的风格与工程偏好(50字内)"], "avoidRules": ["本单必须规避的老板雷区(50字内)"], "skippedConflicts": ["因与当次需求冲突而豁免的历史偏好及原因"] }'
    ]
      .filter(Boolean)
      .join('\n');
    const step2Usr = [
      `【Step 1 需求规格基线（最高优先级）】：\n${JSON.stringify(reqSpec, null, 2)}`,
      `【工蚁集体记忆档案（${compactMem ? '低窗微缩蒸馏版' : '标准全量版'}）】：\n${memoryPromptText}`
    ].join('\n\n');

    let alignReport: PreferenceAlignmentReport = { styleDirectives: [], avoidRules: [], skippedConflicts: [] };
    try {
      const step2Res = await this.relayEngine.executeWithRelay({
        taskLabel: '步骤2·融合工蚁集体记忆偏好',
        role: 'architect',
        computeTier: 'high',
        systemPrompt: step2Sys,
        userPrompt: step2Usr,
        outputMode: 'json',
        maxRelayBatons: Math.min(2, maxRelayBatons),
        signal: this.abortController?.signal || null,
        simulationHandler: this.isSimulation
          ? () => SimulationFactory.mockPreferenceAlignment(reqSpec, memoryPromptText, this.lang)
          : null
      });
      const parsed2 = RelayContinuationEngine.parseJsonSafe(step2Res.content);
      if (parsed2 && typeof parsed2 === 'object' && !Array.isArray(parsed2)) {
        const p2 = parsed2 as Record<string, unknown>;
        alignReport = {
          styleDirectives: Array.isArray(p2.styleDirectives)
            ? p2.styleDirectives.map(s => String(s || '').trim()).filter(Boolean)
            : [],
          avoidRules: Array.isArray(p2.avoidRules)
            ? p2.avoidRules.map(s => String(s || '').trim()).filter(Boolean)
            : [],
          skippedConflicts: Array.isArray(p2.skippedConflicts)
            ? p2.skippedConflicts.map(s => String(s || '').trim()).filter(Boolean)
            : []
        };
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
    }
    this.preferenceAlignmentReport = alignReport;

    const dirParts: string[] = [];
    if (alignReport.avoidRules.length > 0) {
      dirParts.push(`避坑禁区：${alignReport.avoidRules.map((r, i) => `${i + 1}.${r}`).join('；')}`);
    }
    if (alignReport.styleDirectives.length > 0) {
      dirParts.push(`偏好风格：${alignReport.styleDirectives.map((r, i) => `${i + 1}.${r}`).join('；')}`);
    }
    const maxDirectiveChars = compactMem ? 300 : 700;
    const rawDirective = dirParts.join('\n');
    this.effectivePreferenceDirective =
      rawDirective.length > maxDirectiveChars ? `${rawDirective.slice(0, maxDirectiveChars - 1)}…` : rawDirective;

    this.callbacks.onNestFeed?.(
      'arch',
      `[集体记忆对齐完成] 生效偏好 ${alignReport.styleDirectives.length} 条 · 避坑禁区 ${alignReport.avoidRules.length} 条${
        alignReport.skippedConflicts.length > 0 ? ` · 冲突豁免 ${alignReport.skippedConflicts.length} 条` : ''
      }`
    );
    this.callbacks.onLog?.(
      'qa',
      `🧠 [集体记忆三步融合] 需求基线已锁定 ➔ 生效偏好 ${alignReport.styleDirectives.length} 条 / 禁区 ${alignReport.avoidRules.length} 条 / 豁免冲突 ${alignReport.skippedConflicts.length} 条`
    );

    const specLines = [
      `核心目标：${reqSpec.coreGoal}`,
      reqSpec.mustHaves.length > 0 ? `必交付硬要求：${reqSpec.mustHaves.join('；')}` : '',
      reqSpec.hardConstraints.length > 0 ? `不可违背边界：${reqSpec.hardConstraints.join('；')}` : '',
      reqSpec.explicitStyle ? `当次显式风格：${reqSpec.explicitStyle}` : ''
    ]
      .filter(Boolean)
      .join('\n');

    return {
      specBlock: specLines ? `\n【Step 1 需求规格基线（最高优先级）】：\n${specLines}` : '',
      prefBlock: this.effectivePreferenceDirective
        ? `\n【Step 2 本单生效风格与避坑准则（已做冲突仲裁，次于当次明确需求与红线）】：\n${this.effectivePreferenceDirective}`
        : ''
    };
  }

  /** 阶段一：产品经理读取甲方需求与当前里程碑目标并拆分派活（无记忆独立会话：需求 ➔ 执行） */
  async runArchitectDesign(
    userGoal: string,
    refFilesMap: Map<string, string> | null,
    maxRelayBatons: number,
    milestone: MilestoneItem | null = null
  ): Promise<void> {
    const activeSpec = getDimensionSpec(this.dimensionKey, this.lang);
    const isIncremental = this.currentMilestoneIndex > 0 && this.deliverables.size > 0;
    const msTag = milestone ? `[${milestone.id} · ${milestone.title}] ` : '';

    this.callbacks.onStep?.('architect');
    this.callbacks.onLane?.('arch', '接单拆活中...', `${msTag}理解「${activeSpec.name}」需求`);
    this.callbacks.onNestFeed?.('arch', `[产品经理] ${msTag}正在阅读需求与交付标准并拆解本阶段工单...`);
    this.callbacks.onLog?.('qa', `👑 [产品经理] ${msTag}正在统筹分析需求，准备分派工单...`);

    if (refFilesMap instanceof Map) {
      this.refFilesMap = new Map(refFilesMap);
    }

    const pmReadLimit = this.getEffectiveReadLimit('architect');
    const antReadLimit = this.getEffectiveReadLimit('ant');
    const goalPrep = await AutoSegmenter.prepareOversizedGoal({
      userGoal,
      pmReadLimit,
      orchestrator: this,
      relayEngine: this._asSegmentRelay(),
      signal: this.abortController?.signal || null,
      isSimulation: this.isSimulation,
      lang: this.lang,
      callbacks: this.callbacks
    });

    const refSummary = await AutoSegmenter.buildSegmentedReferenceAtlas({
      refFilesMap: this.refFilesMap,
      pmReadLimit,
      antReadLimit,
      orchestrator: this,
      relayEngine: this._asSegmentRelay(),
      signal: this.abortController?.signal || null,
      isSimulation: this.isSimulation,
      lang: this.lang,
      callbacks: this.callbacks
    });

    const isCompactBudget = pmReadLimit <= WorkerAntOrchestrator.LIMITS.compactBudgetChars;
    const dimSpec = activeSpec.specPrompt;
    const redlineNote =
      this.userRedlines.length > 0
        ? `\n【甲方核心红线】：\n${this.userRedlines.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
        : '';

    let alignmentBlocks = { specBlock: '', prefBlock: '' };
    if (!isIncremental) {
      alignmentBlocks = await this._runRequirementAndPreferenceAlignment({
        effectiveGoal: goalPrep.effectiveGoal,
        refSummary,
        activeSpec,
        pmReadLimit,
        maxRelayBatons,
        milestone
      });
    } else if (this.effectivePreferenceDirective) {
      alignmentBlocks = {
        specBlock: '',
        prefBlock: `\n【本单生效风格与避坑准则（延续前序仲裁结论）】：\n${this.effectivePreferenceDirective}`
      };
    }

    const skillsList = Array.isArray(this.activeSkills) ? this.activeSkills : [];
    const skillsNote =
      skillsList.length > 0
        ? isCompactBudget
          ? `\n【已挂载专业技能】：\n${skillsList
              .slice(0, 2)
              .map((s, i) => `${i + 1}. [${s.name}]：${String(s.description || '').slice(0, 80)}`)
              .join('\n')}`
          : `\n【甲方已挂载的专业技能包 (Skills)】：\n${skillsList
              .map((s, i) => `${i + 1}. [${s.name}]（来源: ${s.repo}）：${s.description}`)
              .join('\n')}\n请确保拆解出的方案与执行要求充分遵循上述专业技能规范。`
        : '';

    const brickCatalogText =
      this.enableModularAssembly && Array.isArray(this.activeBricks) && this.activeBricks.length > 0
        ? BrickRegistryStore.buildBrickCatalogForPrompt(this.activeBricks, isCompactBudget ? 900 : 2200)
        : '';
    const packageCatalogText =
      this.enableModularAssembly && Array.isArray(this.activePackages) && this.activePackages.length > 0
        ? this.stores.bricks.buildPackageCatalogSummary(this.activePackages, isCompactBudget ? 600 : 1600)
        : '';
    const hasModularCatalog = Boolean(brickCatalogText || packageCatalogText);
    const modularCatalogNote = hasModularCatalog
      ? [
          packageCatalogText ? `\n【已授权成熟包目录（直接写轻量胶水，禁止重造轮子）】：\n${packageCatalogText}` : '',
          brickCatalogText
            ? `\n【已检疫预制积木目录（仅提供接口与可调 CONFIG 键，声明 useBrick 后由程序 0 Token 原样粘贴）】：\n${brickCatalogText}`
            : ''
        ]
          .filter(Boolean)
          .join('\n')
      : '';
    const modularPrincipleBlock = hasModularCatalog
      ? [
          '【模块化组装与成熟包胶水原则】：',
          '- 成熟包优先：涉及 3D、音视频/图像、图表、Markdown/CSV/Excel、ZIP、校验等能力时，禁止员工手写轮子，直接在工单声明 "usePackages": ["包ID"]，由员工编写轻量胶水代码调用。',
          '- 预制积木 0 Token 粘贴：有匹配预制积木时，直接在工单声明 "useBrick": "积木ID"、可选 "brickParams": { "参数键": 数值 } 与 "brickNeedsCustomGlue": false/true；程序将 0 Token 原样粘贴并自动调整顶部 CONFIG，严禁员工重抄积木源码。'
        ].join('\n')
      : '';

    const mcpDirectorDigest =
      this.enableMcpTools && Array.isArray(this.activeMcpServers) && this.activeMcpServers.length > 0
        ? this.stores.mcp.buildMcpToolsPromptDigest(this.activeMcpServers, { isLocal: isCompactBudget })
        : '';
    const mcpCatalogNote = mcpDirectorDigest
      ? `\n【已连接的外部 MCP 插件工具清单（总导演可直接在工单编排以下工具完成真实处理、生成或验收）】：\n${mcpDirectorDigest}`
      : '';
    const mcpDirectorPrincipleBlock = mcpDirectorDigest
      ? [
          '【外部插件导演编排原则】：',
          '- 你可作为全局总导演，依据上方已连接的 MCP 插件能力（音视频剪辑转码、修图、生图、音频 DSP 处理、真浏览器验收、本地文件读写等），在对应工单声明 "useMcpTools": ["serverId/toolName"]；',
          '- 并在该工单的 antInstruction 中写明清晰的多步调用流程、关键参数与期望产出，让一线普通员工按需通过 needMcp 调用插件完成真实处理与生成；无需插件的工单保持纯前端离线零消耗。'
        ].join('\n')
      : '';

    let incrementalContextBlock = '';
    if (milestone) {
      const existingOutlineParts: string[] = [];
      for (const [fp, info] of this.deliverables.entries()) {
        const isFrozen = this.frozenFiles.has(fp);
        const rawSummary = FileOutlineAnalyzer.extractInterfaceSummary(fp, info.content || '');
        const summary = isCompactBudget ? rawSummary.slice(0, 220) : rawSummary;
        existingOutlineParts.push(`${isFrozen ? '🔒[已冻结受保护] ' : ''}${summary}`);
      }
      const frozenListText =
        this.frozenFiles.size > 0
          ? `受保护冻结核心文件（严禁无故推倒重写，仅在确有必要对接新扩展点时安排增量修改）：${Array.from(
              this.frozenFiles
            ).join('、')}`
          : '';
      incrementalContextBlock = [
        `\n【当前执行里程碑】：${milestone.id} - ${milestone.title}`,
        `【本里程碑增量目标】：${milestone.goal}`,
        milestone.scopeNote ? `【本里程碑边界】：${milestone.scopeNote}` : '',
        milestone.acceptanceCriteria ? `【本里程碑验收标准】：${milestone.acceptanceCriteria}` : '',
        frozenListText,
        existingOutlineParts.length > 0
          ? `【前序里程碑已完工成品结构大纲（请优先新增本阶段新模块，与既有接口对齐）】：\n${existingOutlineParts.join(
              '\n\n'
            )}`
          : ''
      ]
        .filter(Boolean)
        .join('\n');
      if (isCompactBudget) {
        const incCap = Math.max(400, Math.min(1000, Math.floor(pmReadLimit * 0.32)));
        if (incrementalContextBlock.length > incCap) {
          incrementalContextBlock = `${incrementalContextBlock.slice(0, incCap)}\n...（前序阶段上下文已精简）`;
        }
      }
    }

    const babelArchBlock = this._buildBabelProtocolBlock({ role: 'architect' });
    if (this.expBabelEngine) {
      this.callbacks.onNestFeed?.(
        'arch',
        `[巴别语引擎] 已启用内部符号协议（模式：${this.babelMode} · 出库纯净守卫：${
          this.babelStrictPurity ? '开启' : '关闭'
        }）`
      );
    }
    const encodedSpecBlock = alignmentBlocks.specBlock
      ? `\n${this._encodeBabelInternalBlock(alignmentBlocks.specBlock)}`
      : '';
    const encodedPrefBlock = alignmentBlocks.prefBlock
      ? `\n${this._encodeBabelInternalBlock(alignmentBlocks.prefBlock)}`
      : '';

    const systemPrompt = [
      '你是“工蚁系统”的【产品经理】（无历史记忆，仅针对本次需求执行统筹拆解）。',
      getLanguageOutputDirective(this.lang),
      babelArchBlock,
      dimSpec,
      isIncremental
        ? '【里程碑增量演进铁律】：当前处于第 2+ 里程碑增量筑巢阶段！必须优先新增本里程碑所需的新模块/新文件，仅在确有必要对接扩展点（如在入口 HTML 挂载新模块）时才对既有文件安排增量工单，严禁把已通过验收的冻结文件全部重写一遍！'
        : '',
      '【自主粒度决策原则】：',
      '- 由你完全根据甲方真实需求自主决定应该生成几个文件、各自叫什么文件名：如果需求是一篇短文、儿童故事、单个脚本或单页工具，只拆 1 个部门、1 个文件即可，严禁为了凑数凭空拆分设定稿、大纲、检查报告等无关文件！',
      '- 如果需求是多模块应用、大型游戏或长篇多章内容，则按真实工程模块或章节结构合理拆分（单文件建议控制在 1~3 万字以内），并在需要浏览器入口时自主安排 index.html 等入口文件（放到 dependsOn 末端以便对齐上游导出）。',
      '- 若甲方上传了超大参考文件（如数百 KB 旧源码/长文），请在 tasks[].refFiles 中使用精准分段语法 "文件名#L起始行-结束行"（例如 "app.html#L1-800"）分派处理；若某单工单需整体改写/翻译整份超大参考文件，请给该工单加 "segmentProcess": true，引擎将自动并行分段改写并无缝缝合！',
      modularPrincipleBlock,
      mcpDirectorPrincipleBlock,
      alignmentBlocks.prefBlock
        ? '【老板偏好与避坑落地铁律】：若下方存在《本单生效风格与避坑准则》，你必须在拆分工单时将其直接翻译为具体、无歧义的执行要求写入对应工单的 antInstruction 与 sharedSchema，确保下游一线员工领单即按老板品味高质交付。'
        : '',
      '【全局共享数据契约 (sharedSchema)】：多文件协同任务请产出一份精简的《全局共享契约字典》（30~60行以内），写明跨文件共用的核心字段名、类型/枚举、模块 ID 或人物/设定；单文件任务可简写核心约定或留空。',
      '【智能分流原则】：自主评估每个部门复杂度（complexity）：简单或单文件活标 "simple"（直派普通员工），复杂多模块协同活标 "complex"（交部门主管二次拆分并初审）。',
      '请严格输出以下 JSON 格式：',
      '{',
      '  "projectTitle": "项目名称",',
      '  "architectureSummary": "产品经理总体方案说明（80字内，说人话）",',
      '  "sharedSchema": "全局共享数据字典/接口字段约定/设定表（所有普通员工只读遵循）",',
      '  "departments": [',
      '    {',
      '      "id": "dept_1",',
      '      "name": "部门名称",',
      '      "complexity": "simple 或 complex",',
      '      "supervisorGoal": "部门主管负责把关的验收标准（仅限本部门）",',
      '      "tasks": [',
      '        {',
      '          "id": "task_1_1",',
      '          "title": "清晰简短的任务名",',
      '          "filePath": "成品文件名(如 story.md 或 src/app.js)",',
      '          "dependsOn": ["可选：必须先完工的上游 taskId，无依赖填 []"],',
      '          "refFiles": ["可选：参考文件路径或精准分段路径如 app.html#L1-800，无则填 []"],',
      hasModularCatalog ? '          "useBrick": "可选：命中的预制积木ID（无则省略或留空）",' : '',
      hasModularCatalog ? '          "brickParams": { "可选CONFIG参数键": 0 },' : '',
      hasModularCatalog ? '          "brickNeedsCustomGlue": false,' : '',
      hasModularCatalog ? '          "usePackages": ["可选：成熟包ID列表"],' : '',
      mcpDirectorDigest ? '          "useMcpTools": ["可选：建议员工调用的 serverId/toolName 列表"],' : '',
      '          "segmentProcess": false,',
      '          "minDepth": "low | medium | high（由你按文件性质自主定深度：短文/样式/配置/极简入口/工具函数填 low；常规业务填 medium；核心引擎/渲染/复杂逻辑填 high）",',
      '          "interfaceContract": "成品必须包含的结构、格式或接口要求",',
      '          "antInstruction": "给普通员工的明确、无歧义操作步骤"',
      '        }',
      '      ]',
      '    }',
      '  ]',
      '}'
    ]
      .filter(Boolean)
      .join('\n');

    const userPrompt = `甲方总任务需求：\n${goalPrep.effectiveGoal}${incrementalContextBlock}${redlineNote}${encodedSpecBlock}${encodedPrefBlock}${skillsNote}${modularCatalogNote}${mcpCatalogNote}${refSummary}`;

    let blueprint: BlueprintSpec | null = null;
    let usedExternalBrain = false;
    if (this.expExternalBrain && this.extBrainNodes?.blueprint) {
      this.callbacks.onNestFeed?.('arch', '[外挂总脑交接桥] 已暂停在「蓝图拆解」节点，等待网页大模型返回蓝图 JSON...');
      const handoffPackage = [
        `# 👑 外挂总脑交接包 · 蓝图拆解 (${msTag || '主阶段'})`,
        '## 角色与严格输出协议',
        systemPrompt,
        '## 甲方需求与上下文',
        userPrompt
      ].join('\n\n');
      const extDecision = await this._requestExternalBrainHandoff({
        stage: 'blueprint',
        expectMode: 'blueprint_json',
        fileName: 'external_brain_blueprint_handoff.md',
        handoffPackage
      });
      if (extDecision?.action === 'apply' && extDecision.parsed) {
        blueprint = extDecision.parsed as unknown as BlueprintSpec;
        usedExternalBrain = true;
        this.lastArchitectMeta = {
          baton: 1,
          nodeId: 'external_brain',
          nodeName: '👑 外挂总脑',
          model: 'external-web-llm',
          endpointHost: 'web',
          shift: 0
        };
        this.callbacks.onLog?.('qa', '👑 [外挂总脑交接桥] 已载入网页大模型蓝图方案，零 API 费驱动下游蚁群施工！');
      }
    }

    if (!usedExternalBrain) {
      const result = await this.relayEngine.executeWithRelay({
        taskLabel: `${msTag}产品经理需求拆解`,
        role: 'architect',
        computeTier: 'high',
        systemPrompt,
        userPrompt,
        outputMode: 'json',
        maxRelayBatons,
        signal: this.abortController?.signal || null,
        simulationHandler: this.isSimulation
          ? () =>
              SimulationFactory.mockArchitectBlueprint(userGoal, this.dimensionKey, this.lang, {
                milestoneIndex: this.currentMilestoneIndex,
                totalMilestones: this.roadmap?.milestones?.length || 1,
                milestone,
                isIncremental,
                existingTitle: this.blueprint?.projectTitle || this.roadmap?.projectTitle || '',
                existingSchema: this.sharedSchema,
                activeBricks: this.enableModularAssembly ? this.activeBricks : [],
                activePackages: this.enableModularAssembly ? this.activePackages : []
              })
          : null
      });

      blueprint = RelayContinuationEngine.parseJsonSafe(result.content) as BlueprintSpec;
      this.lastArchitectMeta = result.nodesUsed[0] || null;
    }

    if (!blueprint || !Array.isArray(blueprint.departments) || blueprint.departments.length === 0) {
      throw new Error('产品经理未返回有效的部门拆解方案');
    }

    if (this.expBlindBlueprint && !isIncremental) {
      this.callbacks.onNestFeed?.('arch', '[盲写双蓝图] 蓝图 A 已完成，正在物理隔离调度异构评审员盲写替代架构 B...');
      this.callbacks.onLog?.('qa', '📐 [盲写双蓝图] 启动物理隔离盲写 B（不展示蓝图 A）');
      try {
        const blindBRes = await this.relayEngine.executeWithRelay({
          taskLabel: '异构评审员盲写替代架构B',
          role: 'reviewer',
          computeTier: 'medium',
          systemPrompt: [
            '你是独立异构架构评审员（无历史记忆）。请仅根据甲方原始需求与核心红线，独立盲写一份精简替代架构思路 B（核心架构路线、关键模块划分与独特亮点，控 Token）。',
            getLanguageOutputDirective(this.lang),
            '严格输出 JSON：{ "approach": "核心架构路线(60字内)", "modules": ["关键模块划分"], "highlights": ["独特架构亮点(30字内)"] }'
          ].join('\n'),
          userPrompt: `甲方原始需求：\n${goalPrep.effectiveGoal}${redlineNote}`,
          outputMode: 'json',
          maxRelayBatons: 2,
          signal: this.abortController?.signal || null,
          acquireOptions: {
            excludeModel: this.lastArchitectMeta?.model || null,
            excludeHost: this.lastArchitectMeta?.endpointHost || null
          },
          simulationHandler: this.isSimulation
            ? () => SimulationFactory.mockBlindBlueprintB(userGoal, this.dimensionKey, this.lang)
            : null
        });
        const blueprintB = RelayContinuationEngine.parseJsonSafe(blindBRes.content) as { highlights?: string[] } | null;
        this.callbacks.onNestFeed?.('arch', '[盲写双蓝图] 替代架构 B 已盲写完成，正在交由产品经理开盒融合定标...');

        const mergeRes = await this.relayEngine.executeWithRelay({
          taskLabel: '产品经理双蓝图开盒融合',
          role: 'architect',
          computeTier: 'high',
          systemPrompt: [
            '你是【产品经理】（无历史记忆）。请对比你的完整蓝图 A 与异构评审员独立盲写的替代架构 B，吸收 B 中更优的架构或亮点，输出融合后的最终完整蓝图 JSON（保持原 JSON 结构与合法性）。',
            getLanguageOutputDirective(this.lang)
          ].join('\n'),
          userPrompt: `【蓝图 A】：\n${JSON.stringify(blueprint, null, 2)}\n\n【异构盲写架构 B】：\n${JSON.stringify(
            blueprintB,
            null,
            2
          )}\n\n请输出融合后的最终蓝图 JSON：`,
          outputMode: 'json',
          maxRelayBatons,
          signal: this.abortController?.signal || null,
          simulationHandler: this.isSimulation
            ? () => SimulationFactory.mockDualBlueprintMerge(blueprint, blueprintB, this.lang)
            : null
        });
        const mergedBp = RelayContinuationEngine.parseJsonSafe(mergeRes.content) as BlueprintSpec | null;
        if (mergedBp && Array.isArray(mergedBp.departments) && mergedBp.departments.length > 0) {
          blueprint = mergedBp;
          this.lastArchitectMeta = mergeRes.nodesUsed[0] || this.lastArchitectMeta;
        }
        this.emitDramaEvent('blind_pitch', {
          project: blueprint.projectTitle || activeSpec.name
        });
        this.callbacks.onLog?.('qa', '📐 [盲写双蓝图] 双蓝图开盒融合定标完成');
      } catch (blindErr) {
        if (blindErr instanceof Error && blindErr.name === 'AbortError') throw blindErr;
        const msg = blindErr instanceof Error ? blindErr.message : String(blindErr);
        this.callbacks.onLog?.('qa', `⚠️ [盲写双蓝图] 融合降级保留蓝图 A：${msg}`);
      }
    }

    if (this.frozenSharedSchema && isIncremental) {
      blueprint.sharedSchema = this.frozenSharedSchema;
    }

    this._hydrateBlueprintState(blueprint, { incremental: isIncremental });
    this.milestoneBlueprintIndex = this.currentMilestoneIndex;

    const pmNode = this.lastArchitectMeta?.nodeName || '产品经理';
    const complexCount = blueprint.departments.filter(d => d.complexity === 'complex').length;
    const simpleCount = blueprint.departments.length - complexCount;
    this.callbacks.onLane?.('arch', '已定方案分活', `${msTag}简单组 ${simpleCount} · 复杂组 ${complexCount}`);
    this.callbacks.onNestFeed?.(
      'arch',
      `[产品经理 · ${pmNode}] ${msTag}方案已定！累计 ${this.taskRecords.size} 项工单（${simpleCount} 组简单活直派普通员工，${complexCount} 组复杂活${
        this.isSupervisorActive() ? '交部门主管二次细化' : '直派普通员工'
      }）`
    );
    this.callbacks.onLog?.(
      'qa',
      `👑 [产品经理 · ${pmNode}] ${msTag}方案已定：《${this.blueprint?.projectTitle || ''}》，共 ${
        this.blueprint?.departments.length || 0
      } 个部门、${this.taskRecords.size} 项工单`
    );
    this.emitDramaEvent('morning_standup', {
      project: this.blueprint?.projectTitle || activeSpec.name,
      stage: milestone ? `${milestone.id} ${milestone.title}` : '首轮',
      pm: pmNode
    });
    this.callbacks.onProgress?.(14, `${msTag}产品经理分活完毕，准备蓝图核验与派单...`);
    await this.persistCheckpoint(false);
    this.callbacks.onUpdate?.();
  }

  /** 依据蓝图辩论产出的纯共识执行指令单修订蓝图与共享契约（无记忆独立会话） */
  async reviseBlueprintWithConsensus(
    userGoal: string,
    consensusDirective: string,
    maxRelayBatons: number
  ): Promise<void> {
    if (!consensusDirective || !this.blueprint) return;
    this.callbacks.onLane?.('arch', '按共识修订蓝图', '正在将共识执行指令单合入蓝图与契约字典');
    this.callbacks.onNestFeed?.('arch', '[产品经理] 收到《蓝图共识执行指令单》，正在无记忆修订蓝图与全局契约...');

    const systemPrompt = [
      '你是【产品经理】（无历史记忆，仅按下方《共识执行指令单》精准修订现有蓝图 JSON 与 sharedSchema）。',
      getLanguageOutputDirective(this.lang),
      '请将共识意见直接融合进对应已有工单的 antInstruction 或 sharedSchema 中；严禁把“写作注意事项”“情感升华”“逻辑自洽检查”等指导意见拆成新的独立交付文件，除非甲方明确要求新增文件。',
      '保持原有合理部门、taskId 与 refFiles 结构，仅落实共识指令单中的修改或补充项，严格输出完整合法的蓝图 JSON。'
    ].join('\n');

    const userPrompt = [
      `甲方原始需求：\n${userGoal}`,
      `当前蓝图 JSON：\n${JSON.stringify(this.blueprint, null, 2)}`,
      consensusDirective,
      '请输出修订后的完整蓝图 JSON：'
    ].join('\n\n');

    const res = await this.relayEngine.executeWithRelay({
      taskLabel: '产品经理共识修订蓝图',
      role: 'architect',
      computeTier: 'high',
      systemPrompt,
      userPrompt,
      outputMode: 'json',
      maxRelayBatons,
      signal: this.abortController?.signal || null,
      simulationHandler: this.isSimulation
        ? async () => {
            await SimulationFactory.delay(280);
            const updated = JSON.parse(JSON.stringify(this.blueprint)) as BlueprintSpec;
            const cleanDirective = String(consensusDirective || '').trim();
            const extraNote = cleanDirective ? `\n# 蓝图共识约定\n${cleanDirective}` : '';
            updated.sharedSchema = `${String(updated.sharedSchema || '').trim()}${extraNote}`.trim();
            return { text: JSON.stringify(updated), finishReason: 'stop' };
          }
        : null
    });

    try {
      const revised = RelayContinuationEngine.parseJsonSafe(res.content) as BlueprintSpec | null;
      if (revised && Array.isArray(revised.departments) && revised.departments.length > 0) {
        this.lastArchitectMeta = res.nodesUsed[0] || this.lastArchitectMeta;
        this._hydrateBlueprintState(revised, { incremental: this.currentMilestoneIndex > 0 });
        this.callbacks.onLog?.(
          'qa',
          `👑 [产品经理 · ${this.lastArchitectMeta?.nodeName || '产品经理'}] 已按蓝图共识完成修订（${revised.departments.length} 部门 / ${this.taskRecords.size} 工单）`
        );
        await this.persistCheckpoint(false);
        this.callbacks.onUpdate?.();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.callbacks.onLog?.('qa', `⚠️ 蓝图共识修订 JSON 解析异常，已保留原蓝图并将共识指令并入全局契约：${msg}`);
      this.sharedSchema = [this.sharedSchema, consensusDirective].filter(Boolean).join('\n\n');
    }
  }

  /** 阶段 1.5：复杂任务由部门主管二次拆分/细化工单后再发给普通员工（可随时开关） */
  async runSupervisorTaskSplitIfEnabled(): Promise<void> {
    if (!this.isSupervisorActive() || !this.blueprint) return;
    const getPendingTasks = (dept: BlueprintDepartment): TaskRecordRuntime[] =>
      (dept.tasks || [])
        .map(t => this.taskRecords.get(t.id))
        .filter((r): r is TaskRecordRuntime =>
          Boolean(r && (!r.output || r.status === 'queued' || Boolean(r.baseContentForExtension)))
        );
    const complexDepts = this.blueprint.departments.filter(
      d => d.complexity === 'complex' && getPendingTasks(d).length > 0
    );
    if (complexDepts.length === 0) return;

    this.callbacks.onStep?.('supervisors_split');
    await Promise.all(
      complexDepts.map(async dept => {
        if (!this.isSupervisorActive()) return;
        const deptTasks = getPendingTasks(dept);
        if (deptTasks.length === 0) return;
        const dState = this.departmentStates.get(dept.id);
        if (!dState) return;
        dState.routedViaSupervisor = true;
        dState.supervisorStatus = 'splitting';
        this.activeSupervisors++;
        this.callbacks.onLane?.(
          'sup',
          `${this.activeSupervisors} 位部门主管拆活中`,
          `正在为「${dept.name}」细化普通员工工单`
        );
        this.callbacks.onNestFeed?.(
          'sup',
          `[部门主管 · ${dept.name}] 接手复杂板块，正在拆细成普通员工照做就能干的清晰工单...`
        );
        this.callbacks.onUpdate?.();

        try {
          const babelSupBlock = this._buildBabelProtocolBlock({ role: 'supervisor' });
          const systemPrompt = [
            `你是「${dept.name}」的【部门主管】（无历史记忆，仅针对本次工单拆解执行）。产品经理交给你一项复杂板块，请你把下面的工单细化为给普通员工最清晰、零歧义的执行要点（不改 taskId 和文件名）。`,
            getLanguageOutputDirective(this.lang),
            babelSupBlock,
            '严格输出 JSON：{ "planNote": "部门主管拆活思路(40字内)", "refined": [{ "taskId": "...", "refinedInstruction": "补充后的清晰执行要点" }] }'
          ]
            .filter(Boolean)
            .join('\n');
          const userPrompt = `本部门质量目标：${dept.supervisorGoal}\n待细化工单：\n${JSON.stringify(
            deptTasks.map(r => ({ taskId: r.id, title: r.title, filePath: r.filePath, antInstruction: r.antInstruction }))
          )}`;

          const res = await this.relayEngine.executeWithRelay({
            taskLabel: `部门主管拆活·${dept.name}`,
            role: 'supervisor',
            computeTier: 'medium',
            systemPrompt,
            userPrompt,
            outputMode: 'json',
            maxRelayBatons: 1,
            signal: this.abortController?.signal || null,
            simulationHandler: this.isSimulation
              ? async () => {
                  await SimulationFactory.delay(340);
                  return {
                    text: JSON.stringify({
                      planNote: `已将「${dept.name}」${deptTasks.length}项复杂活拆细明确交付标准，现下发普通员工并行干活`,
                      refined: deptTasks.map(r => ({
                        taskId: r.id,
                        refinedInstruction: `${r.antInstruction}（部门主管细化补充：请务必按标准结构分段输出，保证开箱即用）`
                      }))
                    }),
                    finishReason: 'stop'
                  };
                }
              : null
          });

          const supNode = res.nodesUsed[0]?.nodeName || '部门主管';
          dState.supervisorNode = supNode;
          let obj: Record<string, unknown> | null = null;
          try {
            const parsed = RelayContinuationEngine.parseJsonSafe(res.content);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              obj = parsed as Record<string, unknown>;
            }
          } catch {
            // 忽略畸形拆活响应
          }
          if (obj && Array.isArray(obj.refined)) {
            for (const rf of obj.refined as Array<Record<string, unknown>>) {
              const rec = this.taskRecords.get(String(rf?.taskId || ''));
              if (rec && rf?.refinedInstruction) {
                rec.antInstruction = String(rf.refinedInstruction);
              }
            }
          }
          dState.supervisorStatus = 'pending';
          this.callbacks.onNestFeed?.('sup', `[部门主管 · ${supNode}] 「${dept.name}」拆活完毕，已发给普通员工开工！`);
          this.callbacks.onLog?.(
            'qa',
            `🛡️ [部门主管拆活 · ${supNode}] ${String(obj?.planNote || `已将「${dept.name}」细化派发给普通员工`)}`
          );
        } finally {
          this.activeSupervisors = Math.max(0, this.activeSupervisors - 1);
          this.callbacks.onLane?.(
            'sup',
            this.activeSupervisors > 0 ? `${this.activeSupervisors} 位主管拆活中` : '等待员工交活',
            '部门完工即刻接管验收'
          );
          this.callbacks.onUpdate?.();
        }
      })
    );
  }

  /** 按蓝图任务自主指定的 minDepth 解析最小内容字数下限（仅超小窗口预算 <= compactBudgetChars 豁免强制扩写） */
  _resolveMinContentChars(rec: TaskRecordRuntime | null | undefined): number {
    const L = WorkerAntOrchestrator.LIMITS;
    if (this.getEffectiveReadLimit('ant') <= L.compactBudgetChars) return 0;
    const rawDepth = rec?.minDepth;
    if (rawDepth === undefined || rawDepth === null || String(rawDepth).trim() === '') return 0;
    if (typeof rawDepth === 'number' && Number.isFinite(rawDepth)) {
      return Math.max(0, Math.min(L.minDepthMaxChars, Math.round(rawDepth)));
    }
    const d = String(rawDepth).trim().toLowerCase();
    if (d === 'none' || d === 'exempt' || d === 'low' || d === 'light' || d === 'minimal' || d === '0') return 0;
    if (d === 'medium' || d === 'normal' || d === 'mid') return L.minDepthMediumChars;
    if (d === 'high' || d === 'deep' || d === 'core') return L.minDepthHighChars;
    const numeric = parseInt(d, 10);
    if (!Number.isNaN(numeric) && numeric >= 0) {
      return Math.min(L.minDepthMaxChars, numeric);
    }
    return 0;
  }

  /** 动态向蓝图与任务注册表追加新工单（彻底解决终审/打回时无法新增文件的问题） */
  _registerDynamicTask(taskSpec: Record<string, unknown>): TaskRecordRuntime | null {
    if (!this.blueprint || !Array.isArray(this.blueprint.departments) || this.blueprint.departments.length === 0) {
      return null;
    }
    const filePath = DecoherenceVerifier.normalizeVirtualPath(String(taskSpec?.filePath || ''));
    if (!filePath) return null;

    for (const existing of this.taskRecords.values()) {
      if (String(existing.filePath || '').trim().toLowerCase() === filePath.toLowerCase()) {
        return existing;
      }
    }

    const targetDept =
      this.blueprint.departments.find(d => d.id === taskSpec.deptId) ||
      this.blueprint.departments[this.blueprint.departments.length - 1];
    const rawId = String(taskSpec.id || '').trim();
    const safeId =
      rawId && !this.taskRecords.has(rawId)
        ? rawId
        : `task_new_${Date.now().toString(36)}_${this.taskRecords.size + 1}`;
    const dState = this.departmentStates.get(targetDept.id);
    const newTask: BlueprintTask = {
      id: safeId,
      title: String(taskSpec.title || `新增文件 ${filePath}`).trim(),
      filePath,
      dependsOn: Array.isArray(taskSpec.dependsOn) ? taskSpec.dependsOn.map(String).filter(Boolean) : [],
      refFiles: Array.isArray(taskSpec.refFiles) ? taskSpec.refFiles.map(String).filter(Boolean) : [],
      useBrick: typeof taskSpec.useBrick === 'string' ? taskSpec.useBrick.trim() : '',
      brickParams:
        taskSpec.brickParams && typeof taskSpec.brickParams === 'object' && !Array.isArray(taskSpec.brickParams)
          ? { ...(taskSpec.brickParams as Record<string, unknown>) }
          : null,
      brickNeedsCustomGlue: Boolean(taskSpec.brickNeedsCustomGlue),
      usePackages: Array.isArray(taskSpec.usePackages)
        ? taskSpec.usePackages.map(p => String(p || '').trim()).filter(Boolean)
        : [],
      useMcpTools: Array.isArray(taskSpec.useMcpTools)
        ? taskSpec.useMcpTools.map(m => String(m || '').trim()).filter(Boolean)
        : [],
      minDepth:
        typeof taskSpec.minDepth === 'string' || typeof taskSpec.minDepth === 'number' ? taskSpec.minDepth : '',
      interfaceContract: String(taskSpec.interfaceContract || `完整实现 ${filePath} 并与现有项目模块对齐`).trim(),
      antInstruction: String(taskSpec.antInstruction || taskSpec.reason || `按需求完整编写 ${filePath}`).trim()
    };

    targetDept.tasks = targetDept.tasks || [];
    targetDept.tasks.push(newTask);

    const rec: TaskRecordRuntime = {
      ...newTask,
      antNumber: this.taskRecords.size + 1,
      deptId: targetDept.id,
      deptName: targetDept.name,
      routedViaSupervisor: Boolean(dState?.routedViaSupervisor),
      milestoneIndex: this.currentMilestoneIndex,
      status: 'queued',
      output: '',
      isolatedPrompt: '',
      relayTrace: [],
      patchHistory: [],
      assignedNodes: [],
      supervisorNote: '',
      reworkCount: 0
    };
    this.taskRecords.set(rec.id, rec);
    return rec;
  }

  /** 动态创建新文件并立刻调度普通员工编写初稿 + 沙箱体检落盘 */
  async createAndExecuteNewTask(
    taskSpec: Record<string, unknown>,
    maxRelayBatons = 6
  ): Promise<TaskRecordRuntime | null> {
    const rec = this._registerDynamicTask(taskSpec);
    if (!rec) return null;
    if (!rec.output) {
      this.callbacks.onNestFeed?.('ant', `[动态新建文件] 正在新建并编写 ${rec.filePath}...`);
      this.callbacks.onLog?.('ant', `🆕 [动态新建工单] 新增文件 ${rec.filePath} (${rec.id})，已派发普通员工编写`);
      await this.executeSingleAntTask(rec.id, maxRelayBatons);
      const sb = await DecoherenceVerifier.runStaticAndWorkerCheck(
        rec.filePath,
        rec.output,
        rec.interfaceContract,
        this.enableWorkerSandbox
      );
      this.decoherenceResults.set(rec.id, {
        passed: sb.pass,
        votesPass: sb.pass ? 1 : 0,
        totalVotes: 1,
        sandbox: sb,
        voteDetails: []
      });
      rec.status = 'approved';
      this.callbacks.onUpdate?.();
    }
    return rec;
  }

  /** 按积木 ID 查找已挂载或内置预制积木 */
  _findActiveBrick(brickId: string): BrickEntry | null {
    const target = String(brickId || '').trim().toLowerCase();
    if (!target) return null;
    const activeList = Array.isArray(this.activeBricks) ? this.activeBricks : [];
    const hitActive = activeList.find(
      b => b && (String(b.id || '').toLowerCase() === target || String(b.name || '').toLowerCase() === target)
    );
    if (hitActive) return hitActive;
    const builtins = this.stores.bricks.getBuiltinBricks();
    return (
      builtins.find(
        b => b && (String(b.id || '').toLowerCase() === target || String(b.name || '').toLowerCase() === target)
      ) || null
    );
  }

  /** 按包 ID 查找已启用或白名单成熟包 */
  _findActivePackage(pkgId: string): ApprovedPackageEntry | null {
    const target = String(pkgId || '').trim().toLowerCase();
    if (!target) return null;
    const activeList = Array.isArray(this.activePackages) ? this.activePackages : [];
    const hitActive = activeList.find(
      p => p && (String(p.id || '').toLowerCase() === target || String(p.name || '').toLowerCase() === target)
    );
    if (hitActive) return hitActive;
    const allPkgs = this.stores.bricks.getAllPackages();
    return (
      allPkgs.find(
        p => p && (String(p.id || '').toLowerCase() === target || String(p.name || '').toLowerCase() === target)
      ) || null
    );
  }

  /** 为声明 usePackages 的工单生成精准锁定版本与 2 行胶水指引（防编造旧版 API） */
  _buildPackageGluePrompt(usePackages: string[] = []): string {
    if (!Array.isArray(usePackages) || usePackages.length === 0) return '';
    const items: string[] = [];
    const seen = new Set<string>();
    for (const rawId of usePackages) {
      const pkg = this._findActivePackage(rawId);
      if (!pkg || seen.has(pkg.id)) continue;
      seen.add(pkg.id);
      const glueLines = String(pkg.glueExample || '')
        .replace(/\r\n/g, '\n')
        .split('\n')
        .filter(Boolean)
        .slice(0, 2)
        .join('\n');
      items.push(
        [
          `- ${pkg.name}@${pkg.version} (${pkg.license || 'MIT'})`,
          pkg.cdnUrl ? `  CDN/ESM: ${pkg.cdnUrl}` : '',
          pkg.globalOrImport ? `  Import/Global: ${pkg.globalOrImport}` : '',
          glueLines ? `  Glue:\n${glueLines}` : ''
        ]
          .filter(Boolean)
          .join('\n')
      );
    }
    if (items.length === 0) return '';
    return `【本工单指定成熟包与胶水参考（严格使用锁定版本与 CDN/导入方式，严禁重造轮子或编造旧版 API）】：\n${items.join('\n')}`;
  }

  /** 提取预制积木 20 行精简接口摘要与冻结线之前的顶部可调 CONFIG 区 */
  _extractBrickGlueContext(
    brick: BrickEntry | null | undefined,
    assembledCode: string,
    filePath: string
  ): { marker: string; frozenIdx: number; ifaceLines: string; numberedHead: string } {
    const ifaceLines = String(
      brick?.interfaceSummary || FileOutlineAnalyzer.extractInterfaceSummary(filePath, assembledCode)
    )
      .replace(/\r\n/g, '\n')
      .split('\n')
      .slice(0, 20)
      .join('\n');
    const marker = BrickRegistryStore.FROZEN_MARKER;
    const frozenIdx = String(assembledCode || '').indexOf(marker);
    const headRaw =
      frozenIdx >= 0
        ? assembledCode.slice(0, frozenIdx).trimEnd()
        : String(assembledCode || '')
            .replace(/\r\n/g, '\n')
            .split('\n')
            .slice(0, 45)
            .join('\n');
    return {
      marker,
      frozenIdx,
      ifaceLines,
      numberedHead: FileOutlineAnalyzer.formatWithLineNumbers(headRaw, 1)
    };
  }

  /** 阶段二：普通员工编写初稿（无记忆：仅需求→执行；支持 0 Token 预制积木直装、成熟包胶水与端点自适应） */
  async executeSingleAntTask(taskId: string, maxRelayBatons = 6): Promise<void> {
    const rec = this.taskRecords.get(taskId);
    if (!rec) return;

    this.activeAntWorkers++;
    rec.status = 'running';
    this.callbacks.onLane?.(
      'ant',
      `${this.activeAntWorkers} 人并行干活`,
      `[普通员工 #${rec.antNumber}] 正在编写 ${rec.title}`
    );
    this.callbacks.onNestFeed?.(
      'ant',
      `[普通员工 #${rec.antNumber}] 领单编写初稿：${rec.title} (${rec.filePath})...`
    );
    this.callbacks.onUpdate?.();

    try {
      const antReadLimit = this.getEffectiveReadLimit('ant');
      const isCompactAntBudget = antReadLimit <= WorkerAntOrchestrator.LIMITS.compactBudgetChars;

      if (this.enableModularAssembly && rec.useBrick && !rec.baseContentForExtension) {
        const matchedBrick = this._findActiveBrick(rec.useBrick);
        if (matchedBrick && matchedBrick.code) {
          const assembled = BrickRegistryStore.assembleBrickCode(matchedBrick, rec.brickParams || {});
          this.brickAssemblyCount++;
          const compactIface = String(
            matchedBrick.interfaceSummary || FileOutlineAnalyzer.extractInterfaceSummary(rec.filePath, assembled.code)
          )
            .replace(/\r\n/g, '\n')
            .split('\n')
            .slice(0, 20)
            .join('\n');
          rec.assembledFromBrick = {
            id: matchedBrick.id,
            name: matchedBrick.name,
            appliedKeys: [...(assembled.appliedKeys || [])],
            interfaceSummary: compactIface
          };

          let finalBrickOutput = assembled.code;
          let brickNodesUsed: RelayNodeTraceEntry[] = [
            {
              baton: 1,
              nodeId: 'brick_assembler',
              nodeName: '🧱 0 Token 积木装配器',
              model: 'deterministic',
              endpointHost: 'local',
              shift: 0
            }
          ];

          if (rec.brickNeedsCustomGlue !== true) {
            rec.output = finalBrickOutput;
            rec.relayTrace = [];
            rec.assignedNodes = brickNodesUsed;
            rec.isolatedPrompt = `[0 Token 预制积木直装]\n积木：${matchedBrick.name} (${matchedBrick.id})\n目标文件：${rec.filePath}\n${assembled.summary}`;
            rec.status = 'submitted';
            this.deliverables.set(rec.filePath, {
              content: finalBrickOutput,
              taskId: rec.id,
              title: rec.title,
              deptName: rec.deptName,
              updatedAt: new Date().toLocaleTimeString(),
              relayCount: 0,
              patchCount: rec.patchHistory.length
            });
            this.callbacks.onNestFeed?.(
              'ant',
              `[0 Token 积木装配] 已直接粘贴检疫通过的积木「${matchedBrick.name}」➔ ${rec.filePath}（参数注入 ${assembled.appliedKeys.length} 项）`
            );
            this.callbacks.onLog?.(
              'ant',
              `🧱 [0 Token 积木装配] ${matchedBrick.name} (${matchedBrick.id}) ➔ ${rec.filePath}（${assembled.summary}）`
            );
            await this.persistCheckpoint(false);
            return;
          }

          rec.output = finalBrickOutput;
          this.deliverables.set(rec.filePath, {
            content: finalBrickOutput,
            taskId: rec.id,
            title: rec.title,
            deptName: rec.deptName,
            updatedAt: new Date().toLocaleTimeString(),
            relayCount: 0,
            patchCount: rec.patchHistory.length
          });
          this.callbacks.onNestFeed?.(
            'ant',
            `[0 Token 积木装配] 已直接粘贴检疫通过的积木「${matchedBrick.name}」➔ ${rec.filePath}（参数注入 ${assembled.appliedKeys.length} 项），正在由普通员工执行局部胶水微调...`
          );

          const glueCtx = this._extractBrickGlueContext(matchedBrick, finalBrickOutput, rec.filePath);
          const glueSysPrompt = [
            '你是工蚁系统中的【普通员工】（无历史记忆，仅对预制积木的顶部 CONFIG / 胶水区做局部微调）。',
            getLanguageOutputDirective(this.lang),
            `【冻结内核保护铁律】：严禁重写整个文件，严禁改动 ${glueCtx.marker} 之后的任何内核代码！`,
            '若当前顶部 CONFIG 与接口已满足工单要求，直接输出 NO_PATCH_NEEDED；',
            '若确需调整顶部 CONFIG 参数或轻量胶水导出，只输出标准 SEARCH/REPLACE 块（严禁携带行号前缀）：',
            '<<<<<<< SEARCH\n真实原文\n=======\n调整后内容\n>>>>>>> REPLACE'
          ].join('\n');
          const glueUsrPrompt = [
            `【目标文件】：${rec.filePath}（预制积木：${matchedBrick.name}）`,
            this.sharedSchema ? `【全局共享契约字典】：\n${this.sharedSchema}` : '',
            `【积木接口摘要（≤20行）】：\n${glueCtx.ifaceLines}`,
            `【顶部可调 CONFIG 区（带显式行号，输出补丁勿带行号前缀）】：\n${glueCtx.numberedHead}`,
            `【局部微调要求】：\n${rec.antInstruction}`
          ]
            .filter(Boolean)
            .join('\n\n');
          rec.isolatedPrompt = `[SYSTEM - 预制积木局部胶水微调]\n${glueSysPrompt}\n\n[USER]\n${glueUsrPrompt}`;

          const glueRes = await this.relayEngine.executeWithRelay({
            taskLabel: `普通员工 #${rec.antNumber} 积木胶水微调·${rec.title}`,
            role: 'ant',
            computeTier: 'low',
            systemPrompt: glueSysPrompt,
            userPrompt: glueUsrPrompt,
            outputMode: 'text',
            maxRelayBatons: 1,
            signal: this.abortController?.signal || null,
            simulationHandler: this.isSimulation
              ? async ({ doneSymbol }) => {
                  await SimulationFactory.delay(200);
                  return { text: `NO_PATCH_NEEDED\n${doneSymbol}`, finishReason: 'stop' };
                }
              : null
          });

          const rawPatch = String(glueRes.content || '').trim();
          if (rawPatch && !/^NO_PATCH_NEEDED$/i.test(rawPatch) && /<{5,}/.test(rawPatch)) {
            const applied = PrecisionPatchApplier.applySearchReplace(finalBrickOutput, rawPatch);
            let frozenIntact = true;
            if (glueCtx.frozenIdx >= 0) {
              const origTail = finalBrickOutput.slice(glueCtx.frozenIdx);
              const nextIdx = applied.patchedText.indexOf(glueCtx.marker);
              frozenIntact = nextIdx >= 0 && applied.patchedText.slice(nextIdx) === origTail;
            }
            const afterSb = DecoherenceVerifier.sandboxSelfCheck(
              rec.filePath,
              applied.patchedText,
              rec.interfaceContract
            );
            if (applied.appliedCount > 0 && frozenIntact && afterSb.pass) {
              finalBrickOutput = applied.patchedText;
              this.totalPatchesApplied++;
              this._recordPatchHistory(rec, {
                status: 'applied',
                authorRole: '积木胶水微调',
                authorName: glueRes.nodesUsed?.[0]?.nodeName || `员工#${rec.antNumber}`,
                reason: `基于积木 ${matchedBrick.name} 局部微调 CONFIG/胶水`,
                patchText: rawPatch,
                appliedDetails: applied.appliedDetails || [],
                unifiedDiff: applied.unifiedDiff || '',
                modeDesc: `预制积木局部 SEARCH/REPLACE 微调成功 (${applied.appliedCount}/${applied.totalBlocks} 块 · 冻结内核未触碰)`
              });
            } else {
              const rejectWhy = !frozenIntact
                ? '检测到企图改动冻结内核区，已自动拦截'
                : !afterSb.pass
                ? `微调引入语法异常 (${afterSb.detail})`
                : '局部补丁未精确命中原文';
              this.callbacks.onLog?.('relay', `🛡️ [积木内核保护] ${rec.filePath} 局部胶水微调已保留原积木：${rejectWhy}`);
            }
          }

          if (Array.isArray(glueRes.nodesUsed) && glueRes.nodesUsed.length > 0) {
            brickNodesUsed = [...brickNodesUsed, ...glueRes.nodesUsed];
          }
          rec.output = finalBrickOutput;
          rec.relayTrace = glueRes.relayTrace || [];
          rec.assignedNodes = brickNodesUsed;
          rec.status = 'submitted';
          this.deliverables.set(rec.filePath, {
            content: finalBrickOutput,
            taskId: rec.id,
            title: rec.title,
            deptName: rec.deptName,
            updatedAt: new Date().toLocaleTimeString(),
            relayCount: 0,
            patchCount: rec.patchHistory.length
          });
          this.callbacks.onLog?.('ant', `🧱 [积木装配+胶水微调] ${matchedBrick.name} ➔ ${rec.filePath} 完成落盘`);
          await this.persistCheckpoint(false);
          return;
        }
      }

      const isCodeOrHtml = /\.(?:html?|js|mjs|ts|tsx|jsx|css)$/i.test(rec.filePath || '');
      const isCreativeText = !isCodeOrHtml && !/\.json$/i.test(rec.filePath || '');
      const minDepthNorm = String(rec.minDepth || '').trim().toLowerCase();
      const isHighDepth = minDepthNorm === 'high' || minDepthNorm === 'deep' || minDepthNorm === 'core';
      const workerComputeTier: ComputeTier = isHighDepth && isCodeOrHtml ? 'medium' : 'low';

      const babelWorkerBlock = this.expBabelEngine
        ? this.babelApplyToWorkers
          ? `${this._buildBabelProtocolBlock({ role: 'ant', forWorker: false })}\n【出库纯净铁律】：你的最终成品正文严禁残留任何 § 巴别符号或 ⟦BBL 标记。`
          : this._buildBabelProtocolBlock({ role: 'ant', forWorker: true })
        : '';
      const systemPrompt = [
        '你是工蚁系统中的一名【普通员工】（无历史记忆，仅针对当前单一需求执行）。',
        getLanguageOutputDirective(this.lang),
        babelWorkerBlock,
        '【严格权限边界】：你只拥有“编写初稿”和“应用上级补丁”的权限，没有编写补丁的权限；也无需关心其他部门的事务。',
        isHighDepth
          ? '【高质量深度交付铁律】：本模块要求充实完整、可直接投入使用！严禁偷懒简化或使用 "// TODO"、"// 简化实现"、"..." 等占位敷衍；篇幅较长时请主动使用接力符号交棒续写。'
          : '【完整实现铁律】：必须交付完整可直接使用的内容，严禁省略关键逻辑或使用 TODO 占位符。',
        '【交付洁净铁律】：产出必须如原生一次写就般干净，严禁在代码、注释或正文中写入“初稿/终稿”“AI 审校备注”“按需求补充”等任何过程性施工痕迹。',
        '请直接输出该目标文件的完整成品内容，严禁输出多余寒暄或 Markdown 代码块包裹。'
      ]
        .filter(Boolean)
        .join('\n');

      const upstreamDigests: string[] = [];
      for (const depId of rec.dependsOn || []) {
        const upRec = this.taskRecords.get(depId);
        if (upRec && upRec.output) {
          const brickIface = upRec.assembledFromBrick?.interfaceSummary || '';
          if (brickIface) {
            const compactBrickIface = String(brickIface).replace(/\r\n/g, '\n').split('\n').slice(0, 20).join('\n');
            upstreamDigests.push(`【上游预制积木 ${upRec.filePath} 精简接口摘要】：\n${compactBrickIface}`);
          } else {
            upstreamDigests.push(FileOutlineAnalyzer.extractInterfaceSummary(upRec.filePath, upRec.output));
          }
        }
      }

      const autoSegOn = AutoSegmenter.isEnabled(this);

      const refDigests: string[] = [];
      const workerScopeMap = new Map<string, string>();
      let hasFoldedRef = false;
      const perRefDirect = Math.max(600, Math.min(Math.floor(antReadLimit * 0.45), 14000));

      if (this.refFilesMap instanceof Map && this.refFilesMap.size > 0) {
        for (const [rp, rc] of this.refFilesMap.entries()) {
          workerScopeMap.set(rp, rc);
        }
        if (Array.isArray(rec.refFiles)) {
          for (const rawRefPath of rec.refFiles) {
            const spec = FileOutlineAnalyzer.parseRefSpec(rawRefPath);
            const hit =
              FileOutlineAnalyzer.lookupScopeFile(this.refFilesMap, spec.path) ||
              FileOutlineAnalyzer.lookupScopeFile(this.refFilesMap, rawRefPath);
            if (!hit || typeof hit.content !== 'string') continue;
            const refKey = hit.key;
            const content = hit.content;

            if (spec.startLine !== null && spec.endLine !== null) {
              const span = spec.endLine - spec.startLine + 1;
              const sliceBlock = FileOutlineAnalyzer.readLineRange(
                refKey,
                content,
                spec.startLine,
                spec.endLine,
                Math.min(span, 1200)
              );
              if (sliceBlock.length <= antReadLimit * 0.7) {
                refDigests.push(sliceBlock);
              } else {
                hasFoldedRef = true;
                refDigests.push(FileOutlineAnalyzer.buildReferenceDigest(refKey, content, perRefDirect));
              }
            } else {
              if (content.length > perRefDirect) hasFoldedRef = true;
              refDigests.push(FileOutlineAnalyzer.buildReferenceDigest(refKey, content, perRefDirect));
            }
          }
        }
        if (
          this.refFilesMap.has('__client_full_brief.txt') &&
          !rec.refFiles?.some(r => String(r).includes('__client_full_brief.txt'))
        ) {
          hasFoldedRef = true;
        }
      }

      let skillGuidesBlock = '';
      if (Array.isArray(this.activeSkills) && this.activeSkills.length > 0) {
        if (isCompactAntBudget) {
          const perSkillCap = Math.min(600, Math.floor(antReadLimit * 0.22));
          let usedChars = 0;
          const compactSkillParts: string[] = [];
          for (const s of this.activeSkills.slice(0, 2)) {
            const remaining = 900 - usedChars;
            if (remaining <= 60) break;
            const snippet = String(s.content || '').slice(0, Math.min(perSkillCap, remaining));
            usedChars += snippet.length;
            compactSkillParts.push(`--- ${s.name} ---\n${snippet}`);
          }
          if (compactSkillParts.length > 0) {
            skillGuidesBlock = `【参考规范】：\n${compactSkillParts.join('\n\n')}`;
          }
        } else {
          skillGuidesBlock = `【已挂载的专业技能规范 (Skills，请严格遵循)】：\n${this.activeSkills
            .slice(0, 4)
            .map(
              s =>
                `--- Skill: ${s.name} ---\n${String(s.content || '').slice(
                  0,
                  Math.min(3600, Math.floor(antReadLimit * 0.25))
                )}`
            )
            .join('\n\n')}`;
        }
      }

      const packageGlueBlock =
        this.enableModularAssembly && Array.isArray(rec.usePackages) && rec.usePackages.length > 0
          ? this._buildPackageGluePrompt(rec.usePackages)
          : '';

      const workerMcpDigest =
        this.enableMcpTools && Array.isArray(this.activeMcpServers) && this.activeMcpServers.length > 0
          ? this.stores.mcp.buildMcpToolsPromptDigest(this.activeMcpServers, { isLocal: isCompactAntBudget })
          : '';
      const mcpTaskHintBlock =
        workerMcpDigest && Array.isArray(rec.useMcpTools) && rec.useMcpTools.length > 0
          ? `【总导演指定优先使用的外部 MCP 工具（请优先通过 needMcp 调用完成真实处理或生成）】：\n${rec.useMcpTools
              .map(t => `- ${t}`)
              .join('\n')}`
          : '';

      let baseExtensionBlock = '';
      if (rec.baseContentForExtension) {
        workerScopeMap.set(rec.filePath, rec.baseContentForExtension);
        if (rec.baseContentForExtension.length > antReadLimit) {
          hasFoldedRef = true;
        }
        const baseDigest = FileOutlineAnalyzer.buildReferenceDigest(
          rec.filePath,
          rec.baseContentForExtension,
          antReadLimit
        );
        baseExtensionBlock = [
          '【前序里程碑既有文件（增量扩展基线 · 严禁删减或破坏前序已验收功能、DOM 与导出接口）】：',
          baseDigest,
          '请务必在完整保留上述前序里程碑全部已有功能、DOM 结构与导出接口的前提下，增量扩展本阶段新功能并输出完整文件。'
        ].join('\n');
      }

      const geneRuntime = this._resolveGeneRuntimeOverrides({
        role: 'ant',
        isStrict: /\.json$/i.test(rec.filePath || '')
      });

      const workerSchemaText =
        this.expBabelEngine && this.babelApplyToWorkers
          ? this._encodeBabelInternalBlock(this.sharedSchema)
          : this.sharedSchema;
      const workerContractText =
        this.expBabelEngine && this.babelApplyToWorkers
          ? this._encodeBabelInternalBlock(rec.interfaceContract)
          : rec.interfaceContract;
      const userPrompt = [
        `【工单编号】：${rec.id} - ${rec.title}`,
        `【目标成品文件】：${rec.filePath}`,
        workerSchemaText
          ? `【全局共享契约字典（所有部门硬约定，严禁私自改名或偏离）】：\n${workerSchemaText}`
          : '',
        geneRuntime.genePromptBlock || '',
        skillGuidesBlock,
        packageGlueBlock,
        mcpTaskHintBlock,
        `【交接标准】：\n${workerContractText}`,
        baseExtensionBlock,
        refDigests.length > 0
          ? `【本工单关联参考资料（带显式行号，禁止在成品中保留行号前缀）】：\n${refDigests.join('\n\n')}`
          : '',
        upstreamDigests.length > 0
          ? `【上游已完工依赖文件真实结构摘要（请严格对齐其中的变量/字段/ID 名称）】：\n${upstreamDigests.join('\n\n')}`
          : '',
        `【本职执行要求】：\n${rec.antInstruction}`
      ]
        .filter(Boolean)
        .join('\n\n');

      rec.isolatedPrompt = `[SYSTEM - 无记忆独立工单]\n${systemPrompt}\n\n[USER]\n${userPrompt}`;
      const chunkTarget = autoSegOn
        ? AutoSegmenter.detectWholeFileChunkTarget(rec, this.refFilesMap, antReadLimit)
        : null;

      const res = chunkTarget
        ? await AutoSegmenter.executeChunkedReferenceDraft({
            rec,
            sourcePath: chunkTarget.path,
            sourceContent: chunkTarget.content,
            computeTier: workerComputeTier,
            antReadLimit,
            creative: isCreativeText,
            temperatureOverride: geneRuntime.temperatureOverride ?? null,
            topPOverride: geneRuntime.topPOverride ?? null,
            acquireOptions: (geneRuntime.acquireOptions || {}) as Record<string, unknown>,
            maxRelayBatons,
            orchestrator: this,
            relayEngine: this._asSegmentRelay(),
            signal: this.abortController?.signal || null,
            isSimulation: this.isSimulation,
            lang: this.lang,
            callbacks: this.callbacks
          })
        : await AutoSegmenter.executeWorkerWithPreRead({
            taskLabel: `普通员工 #${rec.antNumber} ${rec.title}`,
            computeTier: workerComputeTier,
            systemPrompt,
            initialUserPrompt: userPrompt,
            scopeFilesMap: workerScopeMap,
            hasFoldedRef: autoSegOn && hasFoldedRef,
            mcpToolsDigest: workerMcpDigest,
            onMcpToolCall: workerMcpDigest
              ? (srv, tool, args) => this.executeMcpToolCall(srv, tool, args, { role: 'ant' })
              : null,
            creative: isCreativeText,
            temperatureOverride: geneRuntime.temperatureOverride ?? null,
            topPOverride: geneRuntime.topPOverride ?? null,
            acquireOptions: (geneRuntime.acquireOptions || {}) as Record<string, unknown>,
            maxRelayBatons,
            relayEngine: this._asSegmentRelay(),
            signal: this.abortController?.signal || null,
            simulationHandler: this.isSimulation
              ? ctx =>
                  SimulationFactory.mockAntExecution(
                    rec,
                    ctx as unknown as { baton: number; contSymbol: string; doneSymbol: string },
                    this.lang
                  )
              : null,
            onBatonProgress: info => {
              const status = String(info.status || '');
              const baton = Number(info.baton) || 1;
              if (status === 'handoff') {
                rec.status = 'relaying';
                this.callbacks.onNestFeed?.(
                  'relay',
                  `[普通员工 #${rec.antNumber}] 正在写 ${rec.title} (${Number(info.estPct) || 62}% 触发接力暗号，已自动删暗号交棒)`
                );
                this.callbacks.onUpdate?.();
              } else if (baton > 1 && status === 'relaying') {
                const nodeObj = info.node as { name?: string } | undefined;
                rec.status = 'relaying';
                this.callbacks.onNestFeed?.(
                  'relay',
                  `[普通员工 · ${nodeObj?.name || '成员'}] 已接棒续写 ${rec.title} (第 ${baton} 棒)...`
                );
                this.callbacks.onUpdate?.();
              }
            },
            callbacks: this.callbacks
          });

      const hasLazyStub = /\/\/\s*(?:TODO|FIXME|省略|简化实现|待补充|placeholder)|\.\.\.\s*(?:其余|略)/i.test(
        res.content || ''
      );
      const minRequiredChars = this._resolveMinContentChars(rec);
      const contentLen = (res.content || '').trim().length;
      const isBelowMinDepth = minRequiredChars > 0 && contentLen < minRequiredChars;
      const needsDepthExpand =
        !this.isSimulation && !isCompactAntBudget && (isBelowMinDepth || (isCodeOrHtml && hasLazyStub));

      if (needsDepthExpand && !this.abortController?.signal?.aborted) {
        const triggerReason = hasLazyStub
          ? '含未完成占位符'
          : `仅 ${contentLen} 字 < 目标深度下限 ${minRequiredChars} 字`;
        this.callbacks.onNestFeed?.(
          'relay',
          `[防缩水扩写] ${rec.filePath} 初稿未达标（${triggerReason}），正在触发深度扩写接力！`
        );
        this.callbacks.onLog?.(
          'relay',
          `🔥 [防缩水强制扩写] ${rec.filePath}（${triggerReason}），自动升档要求补全完整实现与细节`
        );
        const expandRes = await this.relayEngine.executeWithRelay({
          taskLabel: `普通员工 #${rec.antNumber} 深度扩写·${rec.title}`,
          role: 'ant',
          computeTier: 'medium',
          systemPrompt,
          userPrompt: [
            userPrompt,
            `【上一版过于简陋（仅 ${(res.content || '').length} 字），已打回重写扩充】：\n${res.content}`,
            `【强制扩写要求】：请保留正确接口契约，彻底补齐所有缺失的完整功能、丰富细节、健壮容错与视觉/交互表现（严禁简化占位）。如果内容很长，请放心分段并使用接力符号 ${this.relayEngine.contSymbol} 交棒续写，不要为了单次写完而缩水！`
          ].join('\n\n'),
          outputMode: 'text',
          creative: isCreativeText,
          temperatureOverride: geneRuntime.temperatureOverride ?? null,
          topPOverride: geneRuntime.topPOverride ?? null,
          acquireOptions: geneRuntime.acquireOptions || {},
          maxRelayBatons,
          signal: this.abortController?.signal || null
        });
        if ((expandRes.content || '').length > (res.content || '').length) {
          res.content = expandRes.content;
          res.batonsUsed += expandRes.batonsUsed;
          res.relayTrace = [...res.relayTrace, ...expandRes.relayTrace];
          res.nodesUsed = [...res.nodesUsed, ...expandRes.nodesUsed];
        }
      }

      let finalOutput = res.content;
      if (
        rec.baseContentForExtension &&
        this.frozenFiles.has(rec.filePath) &&
        this.regressionAssertions.length > 0 &&
        this.enableWorkerSandbox
      ) {
        const entryPath = DecoherenceVerifier.findHtmlEntry(this.deliverables);
        if (entryPath) {
          const candidateMap = new Map<string, DeliverableEntry>(this.deliverables);
          const prevDeliv = this.deliverables.get(rec.filePath);
          candidateMap.set(rec.filePath, {
            taskId: rec.id,
            title: rec.title,
            deptName: rec.deptName,
            updatedAt: prevDeliv?.updatedAt || '',
            relayCount: prevDeliv?.relayCount || 0,
            patchCount: prevDeliv?.patchCount || 0,
            ...prevDeliv,
            content: finalOutput
          });
          const regProbe = await DecoherenceVerifier.runInIframeSandbox({
            entryPath,
            deliverablesMap: candidateMap,
            timeoutMs: this.isSimulation
              ? WorkerAntOrchestrator.LIMITS.iframeProbeTimeoutSimMs
              : WorkerAntOrchestrator.LIMITS.iframeProbeTimeoutRealMs,
            regressionAssertions: this.regressionAssertions,
            signal: this.abortController?.signal || null
          });
          if (regProbe && !regProbe.skipped && !regProbe.pass) {
            const failedTitles = (regProbe.regressionResults || [])
              .filter(r => !r.pass)
              .map(r => `${r.id}:${r.title}`)
              .join(', ');
            finalOutput = rec.baseContentForExtension;
            this.callbacks.onNestFeed?.(
              'relay',
              `[冻结回归保护] ${rec.filePath} 增量扩展触发回归失败（${failedTitles || regProbe.detail}），已回滚保留前序冻结版本！`
            );
            this.callbacks.onLog?.(
              'relay',
              `🛡️ [冻结回归回滚] ${rec.filePath} 增量扩展未通过回归断言（${failedTitles || regProbe.detail}），已恢复基线版本`
            );
          }
        }
      }
      delete rec.baseContentForExtension;

      if (this.expBabelEngine && this.babelStrictPurity) {
        const purity = BabelProtocolEngine.auditDeliverablePurity(rec.filePath, finalOutput);
        this.babelPurityWarnings = (this.babelPurityWarnings || []).filter(w => w.filePath !== rec.filePath);
        if (!purity.clean) {
          rec.babelPurityWarnings = [...purity.findings];
          this.babelPurityWarnings.push({
            filePath: rec.filePath,
            taskId: rec.id,
            findings: [...purity.findings],
            summary: purity.summary
          });
          this.callbacks.onNestFeed?.('relay', `[巴别纯净守卫] ⚠️ ${purity.summary}，已标记待终审清除！`);
          this.callbacks.onLog?.('qa', `🛡️ [巴别纯净守卫] ${purity.summary}`);
        } else {
          rec.babelPurityWarnings = [];
        }
      }

      rec.output = finalOutput;
      rec.relayTrace = (res.relayTrace || []) as RelayBatonTraceEntry[];
      rec.assignedNodes = (res.nodesUsed || []) as RelayNodeTraceEntry[];
      rec.status = 'submitted';
      if (res.batonsUsed > 1) {
        this.totalRelays += res.batonsUsed - 1;
      }

      this.deliverables.set(rec.filePath, {
        content: finalOutput,
        taskId: rec.id,
        title: rec.title,
        deptName: rec.deptName,
        updatedAt: new Date().toLocaleTimeString(),
        relayCount: Math.max(0, res.batonsUsed - 1),
        patchCount: rec.patchHistory.length
      });

      const nodeNames = rec.assignedNodes.map(n => n.nodeName).join(' ➔ ');
      this.callbacks.onNestFeed?.(
        'ant',
        `[普通员工 #${rec.antNumber}] 初稿完工提交 ${rec.filePath}${
          res.batonsUsed > 1 ? `（经 ${res.batonsUsed} 棒接力无损拼接）` : ''
        }`
      );
      this.callbacks.onLog?.(
        'ant',
        `👷 [普通员工交稿] ${rec.deptName} / ${rec.filePath}（共 ${res.batonsUsed} 棒，经手：${nodeNames}）`
      );
      await this.persistCheckpoint(false);
    } finally {
      this.activeAntWorkers = Math.max(0, this.activeAntWorkers - 1);
      this.callbacks.onLane?.(
        'ant',
        this.activeAntWorkers > 0 ? `${this.activeAntWorkers} 人并行干活` : '本批完工',
        this.activeAntWorkers > 0 ? '多人并行推进中...' : '等待验收或精准补丁'
      );
      this.callbacks.onUpdate?.();
    }
  }

  /** 按工单 ID 或规范化文件路径解析目标工单记录 */
  _resolveTaskRecord(taskIdOrPath: string): TaskRecordRuntime | null {
    const raw = String(taskIdOrPath || '').trim();
    if (!raw) return null;
    if (this.taskRecords.has(raw)) {
      return this.taskRecords.get(raw) || null;
    }
    const normPath = DecoherenceVerifier.normalizeVirtualPath(raw).toLowerCase();
    if (!normPath) return null;
    for (const rec of this.taskRecords.values()) {
      if (DecoherenceVerifier.normalizeVirtualPath(rec?.filePath || '').toLowerCase() === normPath) {
        return rec;
      }
    }
    return null;
  }

  /** 统一规范写入单条补丁历史记录 */
  _recordPatchHistory(
    rec: TaskRecordRuntime,
    entry: {
      status: string;
      authorRole: string;
      authorName: string;
      reason: string;
      patchText: string;
      appliedDetails?: PatchAppliedDetail[];
      unifiedDiff?: string;
      modeDesc?: string;
    }
  ): void {
    const {
      status,
      authorRole,
      authorName,
      reason,
      patchText,
      appliedDetails = [],
      unifiedDiff = '',
      modeDesc = ''
    } = entry;
    rec.patchHistory = rec.patchHistory || [];
    const normalizedDetails = Array.isArray(appliedDetails)
      ? appliedDetails.map(d => ({
          blockIndex: d.blockIndex,
          header: d.header || '',
          oldStart: d.oldStart,
          oldCount: d.oldCount,
          newStart: d.newStart,
          newCount: d.newCount,
          delta: d.delta,
          anchor: d.anchor || '',
          quality: d.quality || ''
        }))
      : [];
    rec.patchHistory.push({
      time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      status,
      authorRole,
      authorName: authorName || authorRole,
      reason: reason || '精准补丁更新',
      patchText: String(patchText || '').trim(),
      appliedDetails: normalizedDetails,
      unifiedDiff: String(unifiedDiff || ''),
      modeDesc
    });
  }

  /** 强制 SEARCH/REPLACE 模式未唯一命中时，附带显式行号诊断退回上级重开补丁 */
  async _retryStrictPatchWithAuthor(
    rec: TaskRecordRuntime,
    candidateText: string,
    patchText: string,
    applied: PatchApplyResult,
    { authorRole, reason }: { authorRole: string; reason: string }
  ): Promise<
    | { ok: false }
    | {
        ok: true;
        candidateText: string;
        activePatchText: string;
        retryDetails: PatchAppliedDetail[];
        retryUnifiedDiff: string;
        appliedCount: number;
        totalBlocks: number;
      }
  > {
    const fallbackDiagBlocks: Array<Pick<PatchBlock, 'searchLines' | 'replaceLines' | 'hintLine' | 'ambiguousLines'>> =
      applied.failedBlocks.length > 0
        ? applied.failedBlocks
        : [{ searchLines: [], replaceLines: [], hintLine: null, ambiguousLines: [] }];
    const diagList = fallbackDiagBlocks.map(fb =>
      PrecisionPatchApplier.buildFailedBlockDiagnostic(candidateText, fb, fb.ambiguousLines)
    );

    this.callbacks.onNestFeed?.(
      'relay',
      `[强制SR校验] ${rec.filePath} 有 ${Math.max(
        1,
        applied.failedBlocks.length
      )} 块未唯一命中，已附带显式行号原文退回「${authorRole}」重开精确补丁...`
    );

    const retryRole: RoleKey = authorRole === '产品经理' ? 'architect' : 'supervisor';
    const fixRes = await this.relayEngine.executeWithRelay({
      taskLabel: `${authorRole}重开精确补丁·${rec.filePath}`,
      role: retryRole,
      computeTier: 'medium',
      systemPrompt: [
        `你是【${authorRole}】（无历史记忆）。你刚才针对 ${rec.filePath} 编写的 SEARCH/REPLACE 补丁未能唯一命中原文。`,
        getLanguageOutputDirective(this.lang),
        '系统严禁普通员工模糊重写！请你严格从下方给出的【带显式行号真实原文】中一字不差复制唯一上下文行（严禁携带行号前缀），重新输出标准 SEARCH/REPLACE 补丁块：',
        WorkerAntOrchestrator.PROMPT_CLAUSES.searchReplaceFormat,
        WorkerAntOrchestrator.PROMPT_CLAUSES.cleanDeliveryPatch,
        '只输出补丁块本身，不要输出多余说明。'
      ].join('\n'),
      userPrompt: `修改意图：${reason || '应用补丁'}\n\n${diagList.join('\n\n')}`,
      outputMode: 'text',
      maxRelayBatons: 1,
      signal: this.abortController?.signal || null
    });

    const retryApplied = PrecisionPatchApplier.applySearchReplace(candidateText, fixRes.content);
    if (retryApplied.totalBlocks <= 0 || retryApplied.failedBlocks.length > 0) {
      return { ok: false };
    }

    return {
      ok: true,
      candidateText: retryApplied.patchedText,
      activePatchText: `${patchText}\n\n${fixRes.content}`,
      retryDetails: retryApplied.appliedDetails || [],
      retryUnifiedDiff: retryApplied.unifiedDiff || '',
      appliedCount: retryApplied.appliedCount,
      totalBlocks: retryApplied.totalBlocks
    };
  }

  /** 非强制模式下的局部带行号切片替换 */
  async _applySliceFallbackPatch(
    rec: TaskRecordRuntime,
    candidateText: string,
    patchText: string,
    failedBlocks: PatchBlock[],
    { authorRole, reason }: { authorRole: string; reason: string }
  ): Promise<{ candidateText: string; sliceFallbackCount: number }> {
    const blocksToFix: Array<Pick<PatchBlock, 'searchLines' | 'replaceLines' | 'hintLine'>> =
      failedBlocks.length > 0 ? failedBlocks : [{ searchLines: [], replaceLines: [], hintLine: null }];
    let nextText = candidateText;
    let sliceFallbackCount = 0;

    for (const fBlk of blocksToFix) {
      const sliceInfo = PrecisionPatchApplier.extractLocalSlice(nextText, fBlk, 28);
      const sliceSystemPrompt = [
        '你是工蚁系统中的【普通员工】（无历史记忆，仅执行局部代码/文本分片替换）。',
        getLanguageOutputDirective(this.lang),
        '【权限约束】：你无权自己设计补丁，只能严格按照上级/甲方给定的修改补丁，对下方【带显式行号的局部代码分片】进行精准替换！',
        WorkerAntOrchestrator.PROMPT_CLAUSES.cleanDeliveryPatch,
        '严禁删改无关行，严禁在输出中保留行号前缀，严禁输出任何解释或 Markdown 围栏，只返回替换后的该局部小分片纯正文。'
      ].join('\n');

      const blockStr =
        fBlk.searchLines.length > 0 || fBlk.replaceLines.length > 0
          ? `<<<<<<< SEARCH\n${fBlk.searchLines.join('\n')}\n=======\n${fBlk.replaceLines.join('\n')}\n>>>>>>> REPLACE`
          : `${patchText || reason}`;

      const sliceUserPrompt = [
        `目标文件: ${rec.filePath}（仅第 ${sliceInfo.start + 1} ~ ${sliceInfo.end} 行局部小分片，共 ${sliceInfo.totalLines} 行）`,
        `上级/甲方 (${authorRole}) 下发的精准补丁：\n${blockStr}`,
        `原始局部小分片（带显式行号，输出时必须去掉行号前缀）：\n${sliceInfo.numberedSliceText}`,
        '请直接输出应用该补丁后的局部小分片纯正文：'
      ].join('\n\n');

      const res = await this.relayEngine.executeWithRelay({
        taskLabel: `普通员工分片替换·${rec.filePath}`,
        role: 'ant',
        computeTier: 'low',
        systemPrompt: sliceSystemPrompt,
        userPrompt: sliceUserPrompt,
        outputMode: 'text',
        maxRelayBatons: 2,
        signal: this.abortController?.signal || null,
        simulationHandler: this.isSimulation
          ? async ({ doneSymbol }) => {
              await SimulationFactory.delay(320);
              const fallbackReplace =
                fBlk.replaceLines.length > 0
                  ? `${sliceInfo.sliceText}\n${fBlk.replaceLines.join('\n')}`
                  : sliceInfo.sliceText;
              return { text: `${fallbackReplace}\n${doneSymbol}`, finishReason: 'stop' };
            }
          : null
      });

      const strippedSlice = PrecisionPatchApplier.stripCopiedLineNumbers(String(res.content || '').split('\n')).lines.join(
        '\n'
      );
      nextText = PrecisionPatchApplier.spliceSliceBack(nextText, sliceInfo.start, sliceInfo.end, strippedSlice);
      sliceFallbackCount++;
      if (res.nodesUsed?.[0]) {
        rec.assignedNodes = [...(rec.assignedNodes || []), ...res.nodesUsed];
      }
    }

    return { candidateText: nextText, sliceFallbackCount };
  }

  /** 落盘前内存副本体积与语法校验、自动回滚保护及提交落盘 */
  async _verifyAndCommitPatch(
    rec: TaskRecordRuntime,
    originalSnapshot: string,
    beforeCheck: SandboxSelfCheckSummary,
    candidateText: string,
    meta: {
      activePatchText: string;
      appliedDetails: PatchAppliedDetail[];
      unifiedDiff: string;
      modeDesc: string;
      authorRole: string;
      authorName: string;
      reason: string;
      isFirstHit?: boolean;
    }
  ): Promise<boolean> {
    const {
      activePatchText,
      appliedDetails,
      unifiedDiff,
      modeDesc,
      authorRole,
      authorName,
      reason,
      isFirstHit = true
    } = meta;
    const L = WorkerAntOrchestrator.LIMITS;
    const afterCheck = DecoherenceVerifier.sandboxSelfCheck(rec.filePath, candidateText, rec.interfaceContract);
    const severelyTruncated =
      originalSnapshot.length > L.patchShrinkMinOrigChars &&
      candidateText.length < originalSnapshot.length * L.patchShrinkMinRatio;
    const brokeValidSyntax = beforeCheck.pass && !afterCheck.pass;

    let regressionRollbackReason = '';
    if (
      !severelyTruncated &&
      !brokeValidSyntax &&
      this.frozenFiles.has(rec.filePath) &&
      this.regressionAssertions.length > 0 &&
      this.enableWorkerSandbox
    ) {
      const entryPath = DecoherenceVerifier.findHtmlEntry(this.deliverables);
      if (entryPath) {
        const candidateMap = new Map<string, DeliverableEntry>(this.deliverables);
        const prevDeliv = this.deliverables.get(rec.filePath);
        candidateMap.set(rec.filePath, {
          taskId: rec.id,
          title: rec.title,
          deptName: rec.deptName,
          updatedAt: prevDeliv?.updatedAt || '',
          relayCount: prevDeliv?.relayCount || 0,
          patchCount: prevDeliv?.patchCount || 0,
          ...prevDeliv,
          content: candidateText
        });
        const regProbe = await DecoherenceVerifier.runInIframeSandbox({
          entryPath,
          deliverablesMap: candidateMap,
          timeoutMs: this.isSimulation ? L.iframeProbeTimeoutSimMs : L.iframeProbeTimeoutRealMs,
          regressionAssertions: this.regressionAssertions,
          signal: this.abortController?.signal || null
        });
        if (regProbe && !regProbe.skipped && !regProbe.pass) {
          const failedTitles = (regProbe.regressionResults || [])
            .filter(r => !r.pass)
            .map(r => `${r.id}:${r.title}`)
            .join(', ');
          regressionRollbackReason = failedTitles
            ? `破坏受保护冻结文件回归断言 (${failedTitles})`
            : `修改受保护冻结文件后触发沙箱运行异常 (${regProbe.detail})`;
        }
      }
    }

    if (severelyTruncated || brokeValidSyntax || regressionRollbackReason) {
      const rollbackReason = severelyTruncated
        ? `替换后文件体积异常骤减 (${originalSnapshot.length} -> ${candidateText.length} 字符)`
        : brokeValidSyntax
        ? `替换后引入语法/结构错误 (${afterCheck.detail})`
        : regressionRollbackReason;
      rec.status = 'submitted';
      this._recordPatchHistory(rec, {
        status: 'rolled_back',
        authorRole,
        authorName,
        reason,
        patchText: activePatchText,
        appliedDetails,
        unifiedDiff,
        modeDesc: `⚠️ 已自动回滚保留原文件（${rollbackReason}）`
      });
      this.callbacks.onNestFeed?.(
        'relay',
        `[回滚保护] ${rec.filePath} 补丁校验未通过（${rollbackReason}），已放弃覆盖并完整保留旧版本！`
      );
      this.callbacks.onLog?.(
        'relay',
        `🛡️ [补丁自动回滚] ${rec.filePath} 副本复检失败：${rollbackReason}，已回滚保护原文件`
      );
      if (authorRole !== '甲方用户') {
        this._recordDopamine('rollback', {
          taskId: rec.id,
          nodeId: rec.assignedNodes?.[0]?.nodeId || authorName || 'ant',
          memberName: authorName || rec.assignedNodes?.[0]?.nodeName || '成员',
          role: authorRole === '产品经理' ? 'architect' : 'supervisor',
          reason: rollbackReason
        });
      }
      return false;
    }

    if (this.expBabelEngine && this.babelStrictPurity) {
      const purity = BabelProtocolEngine.auditDeliverablePurity(rec.filePath, candidateText);
      this.babelPurityWarnings = (this.babelPurityWarnings || []).filter(w => w.filePath !== rec.filePath);
      if (!purity.clean) {
        rec.babelPurityWarnings = [...purity.findings];
        this.babelPurityWarnings.push({
          filePath: rec.filePath,
          taskId: rec.id,
          findings: [...purity.findings],
          summary: purity.summary
        });
        this.callbacks.onNestFeed?.('relay', `[巴别纯净守卫] ⚠️ 补丁后仍检出：${purity.summary}`);
        this.callbacks.onLog?.('qa', `🛡️ [巴别纯净守卫] ${purity.summary}`);
      } else {
        rec.babelPurityWarnings = [];
      }
    }

    rec.output = candidateText;
    rec.status = 'submitted';
    this.totalPatchesApplied++;
    const headers = PrecisionPatchApplier.extractHeaders(appliedDetails);
    const headerSummary = headers.length > 0 ? ` [${headers.join(' | ')}]` : '';
    this._recordPatchHistory(rec, {
      status: 'applied',
      authorRole,
      authorName,
      reason,
      patchText: activePatchText,
      appliedDetails,
      unifiedDiff,
      modeDesc: `${modeDesc}${headerSummary} · 副本复检通过`
    });

    this.deliverables.set(rec.filePath, {
      content: candidateText,
      taskId: rec.id,
      title: rec.title,
      deptName: rec.deptName,
      updatedAt: new Date().toLocaleTimeString(),
      relayCount: Math.max(0, (rec.relayTrace?.length || 1) - 1),
      patchCount: rec.patchHistory.length
    });

    this.callbacks.onNestFeed?.('relay', `[普通员工 #${rec.antNumber}] 补丁落盘完成！${rec.filePath} ➔ ${modeDesc}`);
    this.callbacks.onLog?.(
      'relay',
      `🩹 [精准补丁应用] ${authorRole}${authorName ? `(${authorName})` : ''} 编写补丁 ➔ 自动精准替换 ${rec.filePath}（${modeDesc}）`
    );
    if (isFirstHit && authorRole !== '甲方用户') {
      this._recordDopamine('patchFirstHit', {
        taskId: rec.id,
        nodeId: rec.assignedNodes?.[0]?.nodeId || authorName || 'ant',
        memberName: authorName || rec.assignedNodes?.[0]?.nodeName || '成员',
        role: authorRole === '产品经理' ? 'architect' : 'supervisor'
      });
    }
    await this.persistCheckpoint(false);
    return true;
  }

  /** 精准应用上级或甲方编写的 SEARCH/REPLACE 补丁（严禁全量重写） */
  async applyPatchByOrdinaryEmployee(
    taskId: string,
    patchText: string,
    {
      authorRole = '产品经理',
      authorName = '',
      reason = ''
    }: { authorRole?: string; authorName?: string; reason?: string } = {}
  ): Promise<boolean> {
    const rec = this._resolveTaskRecord(taskId);
    if (!rec || !rec.output) return false;

    this.activeAntWorkers++;
    rec.status = 'reworking';
    rec.reworkCount++;
    this.callbacks.onLane?.(
      'ant',
      `${this.activeAntWorkers} 人应用补丁中`,
      `[普通员工 #${rec.antNumber}] 正在精准替换 ${rec.filePath}`
    );
    this.callbacks.onNestFeed?.(
      'relay',
      `[普通员工 #${rec.antNumber}] 收到来自「${authorRole}」的精准补丁，正在对 ${rec.filePath} 执行 SEARCH/REPLACE 替换（非全量重写）...`
    );
    this.callbacks.onUpdate?.();

    const originalSnapshot = rec.output;
    const beforeCheck = DecoherenceVerifier.sandboxSelfCheck(rec.filePath, originalSnapshot, rec.interfaceContract);

    try {
      let activePatchText = patchText;
      const applied = PrecisionPatchApplier.applySearchReplace(originalSnapshot, activePatchText);
      let candidateText = applied.patchedText;
      const appliedDetails: PatchAppliedDetail[] = [...(applied.appliedDetails || [])];
      let unifiedDiff = applied.unifiedDiff || '';
      let modeDesc = '';

      if (applied.totalBlocks > 0 && applied.failedBlocks.length === 0) {
        modeDesc = `强制 SEARCH/REPLACE 自动精准替换成功 (${applied.appliedCount}/${applied.totalBlocks} 块 · 0 Token)`;
      } else if (this.strictSearchReplace) {
        if (authorRole !== '甲方用户' && !this.isSimulation) {
          const retryRes = await this._retryStrictPatchWithAuthor(rec, candidateText, patchText, applied, {
            authorRole,
            reason
          });
          if (!retryRes.ok) {
            const errMsg = `强制纯 SEARCH/REPLACE 模式下补丁未唯一命中原文（已退回 ${authorRole} 修正仍未匹配），为防错行已拒绝覆盖并保留原文件`;
            this._recordPatchHistory(rec, {
              status: 'failed',
              authorRole,
              authorName,
              reason,
              patchText,
              modeDesc: `⚠️ ${errMsg}`
            });
            this.callbacks.onLog?.('relay', `🛡️ [强制SR拦截] ${rec.filePath}：${errMsg}`);
            this.callbacks.onNestFeed?.('relay', `[强制SR拦截] ${rec.filePath} 补丁未唯一匹配，已拒收并保护原文件！`);
            this._recordDopamine('patchMiss', {
              taskId: rec.id,
              nodeId: authorName || 'patch_author',
              memberName: authorName || authorRole,
              role: authorRole === '产品经理' ? 'architect' : 'supervisor',
              reason: `补丁未命中 ${rec.filePath}`
            });
            rec.status = 'submitted';
            return false;
          }
          candidateText = retryRes.candidateText;
          activePatchText = retryRes.activePatchText;
          for (const d of retryRes.retryDetails) {
            appliedDetails.push({ ...d, blockIndex: appliedDetails.length + 1 });
          }
          unifiedDiff = [unifiedDiff, retryRes.retryUnifiedDiff].filter(Boolean).join('\n\n');
          modeDesc = `强制 SEARCH/REPLACE 自动执行成功（首轮命中 ${applied.appliedCount} 块 + 退回上级修正后命中 ${retryRes.appliedCount}/${retryRes.totalBlocks} 块）`;
        } else {
          const hasAmbiguous = applied.failedBlocks.some(b => b.failQuality === 'ambiguous');
          const errMsg =
            applied.totalBlocks === 0
              ? '未检测到合法的 <<<<<<< SEARCH / ======= / >>>>>>> REPLACE 块'
              : hasAmbiguous
              ? '存在多重命中歧义，请补充上下 2~4 行唯一上下文后重试'
              : `强制纯 SEARCH/REPLACE 模式下有 ${applied.failedBlocks.length}/${applied.totalBlocks} 块未精确命中原文，已拒绝模糊改写`;
          this._recordPatchHistory(rec, {
            status: 'failed',
            authorRole,
            authorName,
            reason,
            patchText,
            modeDesc: `⚠️ ${errMsg}`
          });
          if (authorRole === '甲方用户') {
            throw new Error(errMsg);
          }
          this.callbacks.onLog?.('relay', `🛡️ [强制SR拦截] ${rec.filePath}：${errMsg}`);
          rec.status = 'submitted';
          return false;
        }
      } else {
        const sliceRes = await this._applySliceFallbackPatch(rec, candidateText, patchText, applied.failedBlocks, {
          authorRole,
          reason
        });
        candidateText = sliceRes.candidateText;
        modeDesc = `SEARCH/REPLACE 命中 ${applied.appliedCount} 块 + 分片精准替换 ${sliceRes.sliceFallbackCount} 处（仅改局部切片，保留其余行原样）`;
      }

      return await this._verifyAndCommitPatch(rec, originalSnapshot, beforeCheck, candidateText, {
        activePatchText,
        appliedDetails,
        unifiedDiff,
        modeDesc,
        authorRole,
        authorName,
        reason,
        isFirstHit: applied.totalBlocks > 0 && applied.failedBlocks.length === 0
      });
    } finally {
      this.activeAntWorkers = Math.max(0, this.activeAntWorkers - 1);
      this.callbacks.onLane?.(
        'ant',
        this.activeAntWorkers > 0 ? `${this.activeAntWorkers} 人并行干活` : '补丁落盘完工',
        '仅局部精准替换，未全量重写'
      );
      this.callbacks.onUpdate?.();
    }
  }

  /** 授权通道：甲方（用户）直接给指定成品文件写 SEARCH/REPLACE 补丁并交由普通员工精准应用 */
  async applyUserPatchDirect(filePath: string, userPatchText: string): Promise<boolean> {
    const deliv =
      this.deliverables.get(filePath) ||
      this.deliverables.get(DecoherenceVerifier.normalizeVirtualPath(filePath));
    if (!deliv) throw new Error(`未找到成品文件：${filePath}`);
    if (!this.abortController || this.abortController.signal.aborted) {
      this.abortController = new AbortController();
    }
    return await this.applyPatchByOrdinaryEmployee(deliv.taskId, userPatchText, {
      authorRole: '甲方用户',
      authorName: '你',
      reason: '甲方亲手编写的 SEARCH/REPLACE 精准补丁'
    });
  }

  /** 阶段三：部门主管初审把关 + 若有问题由部门主管亲手写精准补丁，交普通员工应用 */
  async runDepartmentSupervisorAndDecoherence(
    dept: BlueprintDepartment,
    targetTaskIds: string[],
    maxRelayBatons: number
  ): Promise<void> {
    const deptState = this.departmentStates.get(dept.id);
    if (!deptState) return;
    const deptTasks = dept.tasks
      .filter(t => targetTaskIds.includes(t.id))
      .map(t => this.taskRecords.get(t.id))
      .filter((r): r is TaskRecordRuntime => Boolean(r));
    if (deptTasks.length === 0) {
      deptState.supervisorStatus = 'approved';
      return;
    }

    this.activeSupervisors++;
    deptState.supervisorStatus = 'checking';
    this.callbacks.onLane?.('sup', `${this.activeSupervisors} 部门初审中`, `正在核验「${dept.name}」成品`);
    this.callbacks.onNestFeed?.(
      'sup',
      `[部门主管 · ${dept.name}] 收到本部门 ${deptTasks.length} 份成品，立刻启动交叉质检与初审...`
    );
    this.callbacks.onUpdate?.();

    try {
      const supReadLimit = this.getEffectiveReadLimit('supervisor');

      for (const rec of deptTasks) {
        if ((rec.output || '').length > supReadLimit) {
          await this.runSlidingWindowReviewForFile(rec, '部门主管', maxRelayBatons);
        }
      }

      const decoChecks = await Promise.all(
        deptTasks.map(rec =>
          DecoherenceVerifier.voteFunctionalEquivalence({
            rec,
            pathsCount: this.decoherencePaths,
            enableWorkerSandbox: this.enableWorkerSandbox,
            directReadLimit: supReadLimit,
            relayEngine: this._asSegmentRelay(),
            isSimulation: this.isSimulation,
            signal: this.abortController?.signal || null,
            onLog: (cat, msg) => this.callbacks.onLog?.(cat, msg)
          }).then(v => {
            this.decoherenceResults.set(rec.id, v);
            this.callbacks.onNestFeed?.(
              'qa',
              `[沙箱质检] ${rec.filePath}：${v.votesPass}/${v.totalVotes} 核对 + 沙箱测试${
                v.passed ? '通过 ✅' : '发现缺陷 ⚠️'
              }`
            );
            const antMeta = rec.assignedNodes?.[0] || null;
            if (v.sandbox?.lazyStubWarnings?.length > 0) {
              this._recordDopamine('lazyStub', {
                taskId: rec.id,
                nodeId: antMeta?.nodeId || 'ant',
                memberName: antMeta?.nodeName || `员工#${rec.antNumber}`,
                role: 'ant',
                reason: v.sandbox.lazyStubWarnings[0]
              });
            } else if (v.passed) {
              this._recordDopamine('sandboxPass', {
                taskId: rec.id,
                nodeId: antMeta?.nodeId || 'ant',
                memberName: antMeta?.nodeName || `员工#${rec.antNumber}`,
                role: 'ant'
              });
            }
            return { rec, v };
          })
        )
      );

      const babelSupBlock = this._buildBabelProtocolBlock({ role: 'supervisor' });
      const systemPrompt = [
        `你是「${dept.name}」的【部门主管】（无历史记忆，仅针对本次提交初审）。`,
        getLanguageOutputDirective(this.lang),
        babelSupBlock,
        WorkerAntOrchestrator.PROMPT_CLAUSES.cleanDeliveryPatch,
        '【混合补丁输出协议】：先输出轻量元数据 JSON（不要把多行代码塞进 JSON 字符串里）：',
        '{ "approved": true/false, "summary": "部门主管初审评语(50字内)", "taskReviews": [{ "taskId": "...", "pass": true/false, "fixNote": "问题说明" }] }',
        '若有任何工单 pass=false，必须在 JSON 外部紧跟对应的 XML 补丁标签（严禁重写整个文件，严禁在 SEARCH/REPLACE 正文携带行号前缀，每块须含上下唯一上下文）：',
        '<patch taskId="工单ID" reason="问题简述">',
        WorkerAntOrchestrator.PROMPT_CLAUSES.searchReplaceFormat,
        '</patch>'
      ]
        .filter(Boolean)
        .join('\n');

      const scopeFilesMap = new Map<string, string>();
      this.appendRefFilesToScope(scopeFilesMap);
      const submissions = decoChecks
        .map(({ rec, v }) => {
          scopeFilesMap.set(rec.filePath, rec.output || '');
          const digest = FileOutlineAnalyzer.buildReviewDigest(rec.filePath, rec.output, v.sandbox, supReadLimit);
          return `=== 工单 ${rec.id} (${rec.filePath}) ===\n交接标准: ${rec.interfaceContract}\n自动沙箱体检: ${
            v.passed ? '通过' : '未通过 - ' + v.sandbox.detail
          }\n成品审查视图:\n${digest}`;
        })
        .join('\n\n');

      const tombstones = this.buildPatchTombstones(deptTasks);
      const userPrompt = [
        `本部门质量目标：${dept.supervisorGoal}`,
        this.sharedSchema ? `全局共享契约字典：\n${this.sharedSchema}` : '',
        tombstones,
        `普通员工提交列表：\n${submissions}`
      ]
        .filter(Boolean)
        .join('\n\n');

      const { res, parsed } = await this.executeReviewWithTools({
        taskLabel: `部门主管初审·${dept.name}`,
        role: 'supervisor',
        computeTier: 'medium',
        systemPrompt,
        initialUserPrompt: userPrompt,
        scopeFilesMap,
        outputMode: 'review_patch',
        maxToolRounds: 2,
        maxRelayBatons,
        simulationHandler: this.isSimulation
          ? () => SimulationFactory.mockSupervisorReview(dept, deptTasks, this.iteration, this.lang)
          : null
      });

      const supNode = res?.nodesUsed?.[0]?.nodeName || '部门主管';
      deptState.supervisorNode = supNode;

      let reviewObj: Record<string, unknown> = parsed || {
        approved: true,
        summary: '本部门成品符合交接标准',
        taskReviews: []
      };
      if (!parsed && res?.content) {
        try {
          reviewObj = RelayContinuationEngine.parseReviewResponse(res.content);
        } catch {
          // 忽略畸形初审响应
        }
      }

      deptState.supervisorReport = String(reviewObj.summary || '部门主管初审完成');

      const rawReviews = Array.isArray(reviewObj.taskReviews)
        ? (reviewObj.taskReviews as Array<Record<string, unknown>>)
        : [];
      const rejectedEntries: Array<{ rej: Record<string, unknown>; rec: TaskRecordRuntime }> = [];
      for (const r of rawReviews) {
        if (r?.pass !== false) continue;
        const rec = this._resolveTaskRecord(String(r.taskId || r.filePath || ''));
        if (rec) rejectedEntries.push({ rej: r, rec });
      }
      if (rejectedEntries.length > 0) {
        deptState.supervisorStatus = 'reworking';
        this.callbacks.onLog?.(
          'qa',
          `🛡️ [部门主管 · ${supNode}] 在「${dept.name}」发现 ${rejectedEntries.length} 处问题，已亲手开出 SEARCH/REPLACE 补丁派发给普通员工精准替换`
        );
        const rejectedIds = new Set<string>();
        for (const { rej, rec } of rejectedEntries) {
          rejectedIds.add(rec.id);
          rec.supervisorNote = String(rej.fixNote || '按部门主管补丁局部修正');
          await this.applyPatchByOrdinaryEmployee(
            rec.id,
            String(rej.searchReplacePatch || rej.fixNote || ''),
            {
              authorRole: '部门主管',
              authorName: supNode,
              reason: rec.supervisorNote
            }
          );
          const recheck = await DecoherenceVerifier.runStaticAndWorkerCheck(
            rec.filePath,
            rec.output,
            rec.interfaceContract,
            this.enableWorkerSandbox
          );
          const prevDeco = this.decoherenceResults.get(rec.id) || {
            passed: recheck.pass,
            votesPass: 1,
            totalVotes: 1,
            sandbox: recheck,
            voteDetails: []
          };
          this.decoherenceResults.set(rec.id, { ...prevDeco, passed: recheck.pass, sandbox: recheck });
          rec.status = 'approved';
        }
        for (const r of deptTasks) {
          if (!rejectedIds.has(r.id)) {
            r.status = 'approved';
            r.supervisorNote = r.supervisorNote || '部门主管初审 + 交叉质检通过';
          }
        }
      } else {
        for (const r of deptTasks) {
          r.status = 'approved';
          r.supervisorNote = '部门主管初审 + 交叉质检通过';
        }
      }

      deptState.supervisorStatus = 'approved';
      this._recordDopamine('reviewPass', {
        taskId: `sup_${dept.id}_i${this.iteration}`,
        nodeId: res?.nodesUsed?.[0]?.nodeId || supNode,
        memberName: supNode,
        role: 'supervisor'
      });
      this.callbacks.onLog?.('qa', `🛡️ [部门主管 · ${supNode}] 「${dept.name}」初审放行：${deptState.supervisorReport}`);
    } finally {
      this.activeSupervisors = Math.max(0, this.activeSupervisors - 1);
      this.callbacks.onLane?.(
        'sup',
        this.activeSupervisors > 0 ? `${this.activeSupervisors} 部门初审中` : '放行待命',
        this.activeSupervisors > 0 ? '与普通员工并行流水初审中...' : '已放行全部完工部门'
      );
      this.callbacks.onUpdate?.();
    }
  }

  /** 项目级隐形沙箱 iframe 实机探活：定位 HTML 入口并在隔离 sandbox 中真实运行，将运行时报错回灌至质检表与产品经理 */
  async runProjectIframeProbe(): Promise<IframeSandboxResult | null> {
    if (!this.enableWorkerSandbox || !this.deliverables || this.deliverables.size === 0) {
      this.latestIframeProbe = null;
      return null;
    }

    const entryPath = DecoherenceVerifier.findHtmlEntry(this.deliverables);
    if (!entryPath) {
      this.latestIframeProbe = null;
      return null;
    }

    const timeoutMs = this.isSimulation
      ? WorkerAntOrchestrator.LIMITS.iframeProbeTimeoutSimMs
      : WorkerAntOrchestrator.LIMITS.iframeProbeTimeoutRealMs;
    this.callbacks.onNestFeed?.(
      'qa',
      `[隐形 iframe 探活] 正在隔离沙箱中加载 ${entryPath} 及配套模块试运行 ${timeoutMs / 1000}s，监测运行时异常与帧循环活性...`
    );

    const probe = await DecoherenceVerifier.runInIframeSandbox({
      entryPath,
      deliverablesMap: this.deliverables,
      timeoutMs,
      regressionAssertions: this.regressionAssertions,
      signal: this.abortController?.signal || null
    });
    this.latestIframeProbe = probe;

    if (!probe || probe.skipped) return probe;

    this.callbacks.onNestFeed?.(
      probe.pass ? 'qa' : 'relay',
      `[隐形 iframe 探活] ${entryPath} ➔ ${probe.pass ? '✅ ' + probe.detail : '⚠️ ' + probe.detail}`
    );
    this.callbacks.onLog?.(
      'qa',
      `🧪 [隐形 iframe 探活] ${entryPath} ➔ ${probe.pass ? '✅ ' + probe.detail : '❌ ' + probe.detail}`
    );

    for (const [, deliv] of this.deliverables.entries()) {
      if (!deliv || !deliv.taskId) continue;
      const prev = this.decoherenceResults.get(deliv.taskId);
      if (!prev || !prev.sandbox) continue;
      const staticErrors = (Array.isArray(prev.sandbox.errors) ? prev.sandbox.errors : []).filter(
        e => !String(e || '').startsWith('[iframe运行时]')
      );
      const cleanedDetail = String(prev.sandbox.detail || '')
        .replace(/\s*\|\s*隐形 iframe 实机探活[\s\S]*$/, '')
        .replace(/^隐形 iframe 实机探活[\s\S]*$/, '')
        .trim();
      const staticPass = staticErrors.length === 0;
      this.decoherenceResults.set(deliv.taskId, {
        ...prev,
        passed: staticPass,
        sandbox: {
          ...prev.sandbox,
          pass: staticPass,
          errors: staticErrors,
          detail: cleanedDetail
        }
      });
    }

    const targetPaths = new Set<string>([entryPath, ...(probe.affectedFiles || [])]);
    for (const tp of targetPaths) {
      const deliv = this.deliverables.get(tp);
      if (!deliv) continue;
      const prev = this.decoherenceResults.get(deliv.taskId) || {
        passed: true,
        votesPass: 1,
        totalVotes: 1,
        sandbox: { pass: true, errors: [], warnings: [], errorLines: [], lazyStubWarnings: [], detail: '' },
        voteDetails: []
      };
      const fileErrs = (probe.errors || []).filter(e => e.filePath === tp || tp === entryPath);
      const mergedErrors = [...(prev.sandbox?.errors || [])];
      const mergedErrLines = new Set<number>(prev.sandbox?.errorLines || []);
      for (const fe of fileErrs) {
        const msg = `[iframe运行时] ${fe.message}${fe.lineno ? ` (L${fe.lineno})` : ''}`;
        if (!mergedErrors.includes(msg)) mergedErrors.push(msg);
        if (fe.lineno > 0) mergedErrLines.add(fe.lineno);
      }
      const staticPass = prev.sandbox?.pass !== false;
      const nextPass = probe.pass ? staticPass : fileErrs.length === 0 && staticPass;
      const nextSandbox: SandboxSelfCheckSummary = {
        ...(prev.sandbox || { pass: true, errors: [], warnings: [], errorLines: [], lazyStubWarnings: [], detail: '' }),
        pass: nextPass,
        errors: mergedErrors,
        errorLines: Array.from(mergedErrLines),
        detail: prev.sandbox?.detail ? `${prev.sandbox.detail} | ${probe.detail}` : probe.detail
      };
      this.decoherenceResults.set(deliv.taskId, {
        ...prev,
        passed: nextPass,
        sandbox: nextSandbox
      });
    }

    return probe;
  }

  /** 阶段四：产品经理全局终审验收，混合输出元数据 JSON 与外部 <patch> 标签 */
  async runArchitectFinalQA(
    userGoal: string,
    extraUserFeedback = '',
    maxRelayBatons = 6,
    consensusDirective = '',
    { skipRework = false }: { skipRework?: boolean } = {}
  ): Promise<QaReportData> {
    this.callbacks.onStep?.('qa');
    this.callbacks.onLane?.('arch', '产品经理终审中', `正在汇总第 ${this.iteration} 轮全部成品`);
    this.callbacks.onNestFeed?.('qa', `[产品经理] 正在汇总全部成品与质检记录，执行第 ${this.iteration} 轮终审验收...`);
    this.callbacks.onLog?.('qa', `👑 [产品经理] 正在对第 ${this.iteration} 轮全部成品进行全局联调验收...`);

    const pmReadLimit = this.getEffectiveReadLimit('architect');

    if (AutoSegmenter.isEnabled(this) && !skipRework) {
      const deliverableValues = Array.from(this.deliverables.values());
      for (const info of deliverableValues) {
        const rec = this.taskRecords.get(info.taskId);
        if (!rec || (rec.output || '').length <= pmReadLimit) continue;
        const dState = this.departmentStates.get(rec.deptId);
        if (dState?.supervisorStatus !== 'approved') {
          const sig = `${(rec.output || '').length}:${(rec.patchHistory || []).length}`;
          if (rec._slidingReviewedSig !== sig) {
            await this.runSlidingWindowReviewForFile(rec, '产品经理', maxRelayBatons);
            rec._slidingReviewedSig = `${(rec.output || '').length}:${(rec.patchHistory || []).length}`;
          }
        }
      }
    }

    const fileCount = Math.max(1, this.deliverables.size);
    const perFileLimit = Math.max(600, Math.min(pmReadLimit, Math.floor((pmReadLimit * 1.4) / fileCount)));

    const scopeFilesMap = new Map<string, string>();
    this.appendRefFilesToScope(scopeFilesMap);
    const allFilesText: string[] = [];
    for (const [path, info] of this.deliverables.entries()) {
      scopeFilesMap.set(path, info.content || '');
      const deco = this.decoherenceResults.get(info.taskId);
      const decoTag = deco
        ? `体检${deco.sandbox?.pass ? '通过' : '异常'} / 核对 ${deco.votesPass}/${deco.totalVotes}`
        : '已体检';
      const digest = FileOutlineAnalyzer.buildReviewDigest(path, info.content, deco?.sandbox, perFileLimit);
      allFilesText.push(
        `=== 成品文件: ${path} (工单ID: ${info.taskId}, 部门: ${info.deptName || ''}, ${decoTag}) ===\n${digest}`
      );
    }

    const redWhiteFallbackHint =
      this.expRedWhiteFace && !this.enableBlueprintDebate && !this.enableFinalDebate
        ? '【红白脸双视角终审约束】：请先正向锁定已验证合理、不可误伤的核心模块；再以严格故障排查视角深挖真实硬伤、契约断裂与占位符缺陷，不放过真问题也不吹毛求疵。'
        : '';
    const babelQaBlock = this._buildBabelProtocolBlock({ role: 'architect' });
    const systemPrompt = [
      '你是工蚁系统的【产品经理】（无历史记忆，仅针对本次汇总成品做全局终审验收）。',
      getLanguageOutputDirective(this.lang),
      babelQaBlock,
      redWhiteFallbackHint,
      '请对照甲方原始需求、全局共享契约字典、共识执行指令单及甲方补充修改意见全面审查各部门成品。',
      '【缺失文件必建与反糊弄铁律】：',
      '1. 若甲方要求生成某个当前成品列表里还不存在的文件（例如 index.html 启动入口），必须在元数据 JSON 的 newTasks 数组中明确下达新建工单，严禁只在 summary 里口头答应却不建单！',
      '2. 若甲方要求大型/完整实现但交付物过于简陋缩水，必须判 accepted: false 并给出具体补全要求。',
      WorkerAntOrchestrator.PROMPT_CLAUSES.cleanDeliveryPatch,
      '【混合补丁输出协议】：先输出轻量元数据 JSON（无需把多行代码转义塞进 JSON 字段）：',
      '{ "accepted": true/false, "score": 0~100, "summary": "产品经理总体验收评估(100字内，说人话)", "newTasks": [{ "id": "task_new_1", "title": "新建文件标题", "filePath": "index.html", "interfaceContract": "结构与导出要求", "antInstruction": "给普通员工的完整编写要求" }], "reworkOrders": [{ "taskId": "需打补丁的已有工单ID", "reason": "问题原因" }] }',
      '如需修改已有文件，严禁要求重写整个文件！必须在 JSON 外部紧跟对应的 XML 补丁标签（严禁携带行号前缀，每块须含上下唯一上下文）：',
      '<patch taskId="工单ID" reason="问题原因">',
      WorkerAntOrchestrator.PROMPT_CLAUSES.searchReplaceFormat,
      '</patch>',
      '若需核对被折叠文件的具体段落，先使用 needSearch（关键词搜行号）或 needRead（按行调阅），看完精确原文再出补丁。'
    ]
      .filter(Boolean)
      .join('\n');

    const tombstones = this.buildPatchTombstones(this.taskRecords);
    const isLocalArch = this.isUsingLocalEndpoint('architect');
    const keepTombstones = Math.max(1, Number(this.dopamineLedger?.config?.tombstoneKeepCount) || 3);
    const ledgerTombstonesLimit = isLocalArch ? Math.min(2, keepTombstones) : keepTombstones;
    const ledgerTombstones =
      this.expDopamine && this.dopamineLedger?.tombstones?.length > 0
        ? `【精炼警示墓碑（严防同类返工）】：\n${this.dopamineLedger.tombstones
            .slice(0, ledgerTombstonesLimit)
            .map((t, i) => `${i + 1}. ${t}`)
            .join('\n')}`
        : '';
    const preservedBlock =
      this.expRedWhiteFace && this.preservedStrengths.length > 0
        ? `【红脸正向锁定资产（修补时严禁破坏）】：\n${this.preservedStrengths.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
        : '';
    const skipDirective = skipRework
      ? '【甲方终审放行决定】：甲方已选择跳过本轮修改并直接放行交付。请直接给出总体验收评分与 accepted: true，不要开具 reworkOrders 或 <patch> 补丁。'
      : '';
    const iframeProbeBlock =
      this.latestIframeProbe && !this.latestIframeProbe.skipped
        ? this.latestIframeProbe.pass
          ? `【隐形沙箱 iframe 实机探活报告】：✅ ${this.latestIframeProbe.detail}`
          : `【隐形沙箱 iframe 实机探活报告（真实浏览器运行时报错，严禁直接 accepted: true，必须针对报错文件输出 SEARCH/REPLACE 补丁修复！）】：\n${this.latestIframeProbe.reportText || this.latestIframeProbe.detail}`
        : '';
    const babelPurityBlockerBlock =
      this.expBabelEngine && Array.isArray(this.babelPurityWarnings) && this.babelPurityWarnings.length > 0
        ? `【巴别纯净防泄露拦截（严禁在清除前判 accepted: true）】：\n以下成品检出残留巴别内部协议符号，必须通过 SEARCH/REPLACE 补丁彻底清除：\n${this.babelPurityWarnings
            .map((w, i) => `${i + 1}. ${w.filePath} (${w.taskId}): ${(w.findings || []).join(' | ')}`)
            .join('\n')}`
        : '';
    const userPrompt = [
      `甲方原始需求：\n${userGoal}`,
      this.sharedSchema ? `全局共享契约字典：\n${this.sharedSchema}` : '',
      this.effectivePreferenceDirective
        ? `【本单生效风格与避坑准则（核验成品是否贴合老板偏好、是否规避雷区；当次明确需求与甲方红线始终优先）】：\n${this.effectivePreferenceDirective}`
        : '',
      babelPurityBlockerBlock,
      preservedBlock,
      consensusDirective ? `${consensusDirective}` : '',
      skipDirective,
      iframeProbeBlock,
      extraUserFeedback ? `【甲方最新修改意见（必须通过精准补丁落实）】：\n${extraUserFeedback}` : '',
      tombstones,
      ledgerTombstones,
      `当前是第 ${this.iteration} 轮终审（最大轮次 ${this.maxIterations} · 当前单文件直读预算 ${perFileLimit} 字）。`,
      `全部成品汇总如下：\n\n${allFilesText.join('\n\n')}`
    ]
      .filter(Boolean)
      .join('\n\n');

    let qaNode = this.lastArchitectMeta?.nodeName || '产品经理';
    let qaObj: Record<string, unknown> | null = null;

    if (this.expExternalBrain && this.extBrainNodes?.finalQa && !skipRework) {
      this.callbacks.onNestFeed?.(
        'qa',
        '[外挂总脑交接桥] 已暂停在「终审验收」节点，等待网页大模型返回评审 JSON / <patch>...'
      );
      const handoffPackage = [
        `# 👑 外挂总脑交接包 · 第 ${this.iteration} 轮终审验收`,
        '## 角色与严格混合补丁输出协议',
        systemPrompt,
        '## 全部成品与体检摘要',
        userPrompt
      ].join('\n\n');
      const extDecision = await this._requestExternalBrainHandoff({
        stage: 'final_qa',
        expectMode: 'review_patch',
        fileName: `external_brain_final_qa_r${this.iteration}.md`,
        handoffPackage
      });
      if (extDecision?.action === 'apply' && extDecision.parsed) {
        qaObj = extDecision.parsed;
        qaNode = '👑 外挂总脑';
        this.lastArchitectMeta = {
          baton: 1,
          nodeId: 'external_brain',
          nodeName: '👑 外挂总脑',
          model: 'external-web-llm',
          endpointHost: 'web',
          shift: 0
        };
        this.callbacks.onLog?.('qa', '👑 [外挂总脑交接桥] 已载入网页大模型终审裁决与精准补丁！');
      }
    }

    if (!qaObj) {
      const { res, parsed } = await this.executeReviewWithTools({
        taskLabel: `产品经理第${this.iteration}轮终审`,
        role: 'architect',
        computeTier: 'high',
        systemPrompt,
        initialUserPrompt: userPrompt,
        scopeFilesMap,
        outputMode: 'review_patch',
        maxToolRounds: 2,
        maxRelayBatons,
        simulationHandler: this.isSimulation
          ? () =>
              SimulationFactory.mockArchitectQA(this.iteration, this.blueprint, extraUserFeedback, this.deliverables, {
                skipRework,
                lang: this.lang,
                milestoneIndex: this.currentMilestoneIndex
              })
          : null
      });

      this.lastArchitectMeta = res?.nodesUsed?.[0] || this.lastArchitectMeta;
      qaNode = this.lastArchitectMeta?.nodeName || '产品经理';
      if (parsed && typeof parsed === 'object') {
        qaObj = parsed;
      } else {
        try {
          qaObj = RelayContinuationEngine.parseReviewResponse(res?.content || '');
        } catch {
          qaObj = {
            accepted: false,
            score: 60,
            summary: '终审响应格式异常，请复核产物或重试',
            newTasks: [],
            reworkOrders: []
          };
        }
      }
    }

    const newTasks = skipRework
      ? []
      : qaObj && Array.isArray(qaObj.newTasks)
      ? (qaObj.newTasks as Array<Record<string, unknown>>).filter(t => t && t.filePath)
      : [];
    const reworkOrders = skipRework
      ? []
      : qaObj && Array.isArray(qaObj.reworkOrders)
      ? (qaObj.reworkOrders as Array<Record<string, unknown>>)
      : [];
    const hasBabelLeak = Boolean(
      this.expBabelEngine &&
        this.babelStrictPurity &&
        Array.isArray(this.babelPurityWarnings) &&
        this.babelPurityWarnings.length > 0
    );
    const iframeProbePassed =
      !this.latestIframeProbe || this.latestIframeProbe.skipped || Boolean(this.latestIframeProbe.pass);
    const parsedScore = DopamineRewardLedger._toFiniteNum(qaObj?.score);
    const score = parsedScore !== null ? Math.max(0, Math.min(100, Math.round(parsedScore))) : 90;
    this.latestQaReport = {
      iteration: this.iteration,
      nodeName: qaNode,
      accepted: skipRework
        ? true
        : Boolean(qaObj?.accepted) && newTasks.length === 0 && !hasBabelLeak && iframeProbePassed,
      score,
      summary: String(qaObj?.summary || '验收完成'),
      newTasks,
      reworkOrders
    };

    if (this.expDopamine && this.dopamineLedger?.enabled) {
      const ghostEval = this.dopamineLedger.evaluateAgainstGhostRival(this.latestQaReport.score);
      this.latestQaReport.ghostEval = ghostEval;
      this._recordDopamine(this.latestQaReport.accepted ? 'reviewPass' : 'patchMiss', {
        taskId: `qa_m${this.currentMilestoneIndex}_i${this.iteration}`,
        nodeId: this.lastArchitectMeta?.nodeId || qaNode,
        memberName: qaNode,
        role: 'architect',
        score: this.latestQaReport.score,
        reason: this.latestQaReport.accepted ? '' : this.latestQaReport.summary
      });
    }

    this.callbacks.onLog?.(
      'qa',
      `👑 [产品经理终审 · ${qaNode}] 第 ${this.iteration} 轮评分 ${this.latestQaReport.score}/100 | 结论：${
        this.latestQaReport.accepted
          ? '✅ 验收合格，准予交货'
          : `🩹 发现 ${this.latestQaReport.reworkOrders.length} 处优化点，已亲手编写精准补丁派发普通员工替换`
      }`
    );
    this.callbacks.onUpdate?.();
    return this.latestQaReport;
  }

  /** 拓扑并行编写初稿，并在部门完工时自动触发部门主管初审或直通沙箱体检 */
  async _runInitialDraftingStage(maxRelayBatons: number): Promise<void> {
    if (!this.blueprint) return;
    this.callbacks.onStep?.('ants');
    const deptRemaining = new Map<string, number>();
    const deptActiveTaskIds = new Map<string, string[]>();
    const deptById = new Map<string, BlueprintDepartment>();
    const activeTaskIds: string[] = [];
    for (const dept of this.blueprint.departments) {
      deptById.set(dept.id, dept);
      const pendingIds = (dept.tasks || [])
        .map(t => t.id)
        .filter(id => {
          const r = this.taskRecords.get(id);
          return Boolean(
            r &&
              (!r.output ||
                r.status === 'queued' ||
                r.status === 'running' ||
                r.status === 'relaying' ||
                Boolean(r.baseContentForExtension))
          );
        });
      if (pendingIds.length > 0) {
        deptRemaining.set(dept.id, pendingIds.length);
        deptActiveTaskIds.set(dept.id, pendingIds);
        activeTaskIds.push(...pendingIds);
      }
    }

    if (activeTaskIds.length === 0) {
      this.callbacks.onProgress?.(78, '成品与初审全部就绪，正在呈交产品经理终审...');
      return;
    }

    const supervisorPromises: Array<Promise<void>> = [];
    let finishedAnts = 0;

    try {
      await this.runTopologicalConcurrentPool(activeTaskIds, this.concurrencyLimit, async taskId => {
        await this.executeSingleAntTask(taskId, maxRelayBatons);

        finishedAnts++;
        const pct = 24 + Math.round((finishedAnts / Math.max(1, activeTaskIds.length)) * 42);
        this.callbacks.onProgress?.(pct, `普通员工并行干活中 (${finishedAnts}/${activeTaskIds.length})...`);

        const rec = this.taskRecords.get(taskId);
        if (!rec) return;

        const left = (deptRemaining.get(rec.deptId) || 1) - 1;
        deptRemaining.set(rec.deptId, left);
        if (left > 0) return;

        const dept = deptById.get(rec.deptId);
        if (!dept) return;
        const dState = this.departmentStates.get(dept.id);
        const tids = deptActiveTaskIds.get(dept.id) || [];
        if (tids.length === 0 || !dState) return;

        const needSupervisorCheck = this.isSupervisorActive() && dept.complexity === 'complex';
        if (needSupervisorCheck) {
          this.callbacks.onStep?.('supervisors');
          supervisorPromises.push(this.runDepartmentSupervisorAndDecoherence(dept, tids, maxRelayBatons));
          return;
        }

        dState.supervisorStatus = 'bypassed';
        dState.supervisorReport = !this.isSupervisorActive()
          ? '已按甲方要求跳过部门主管，直交产品经理终审'
          : '简单任务直通通道，沙箱体检通过后直交产品经理';
        for (const tid of tids) {
          const tr = this.taskRecords.get(tid);
          if (!tr) continue;
          const v = await DecoherenceVerifier.voteFunctionalEquivalence({
            rec: tr,
            pathsCount: this.decoherencePaths,
            enableWorkerSandbox: this.enableWorkerSandbox,
            directReadLimit: this.getEffectiveReadLimit('supervisor'),
            relayEngine: this._asSegmentRelay(),
            isSimulation: this.isSimulation,
            signal: this.abortController?.signal || null,
            onLog: (cat, msg) => this.callbacks.onLog?.(cat, msg)
          });
          this.decoherenceResults.set(tid, v);
          tr.status = 'approved';
          tr.supervisorNote = dState.supervisorReport;
          const antMeta = tr.assignedNodes?.[0] || null;
          if (v.sandbox?.lazyStubWarnings?.length > 0) {
            this._recordDopamine('lazyStub', {
              taskId: tr.id,
              nodeId: antMeta?.nodeId || 'ant',
              memberName: antMeta?.nodeName || `员工#${tr.antNumber}`,
              role: 'ant',
              reason: v.sandbox.lazyStubWarnings[0]
            });
          } else if (v.passed) {
            this._recordDopamine('sandboxPass', {
              taskId: tr.id,
              nodeId: antMeta?.nodeId || 'ant',
              memberName: antMeta?.nodeName || `员工#${tr.antNumber}`,
              role: 'ant'
            });
          }
        }
        this.callbacks.onNestFeed?.('ant', `[直通终审] 「${dept.name}」普通员工完工，无需中层审批，直交产品经理！`);
        this.callbacks.onUpdate?.();
      });
    } catch (err) {
      this.abortController?.abort();
      if (supervisorPromises.length > 0) {
        await Promise.allSettled(supervisorPromises);
      }
      throw err;
    }

    if (supervisorPromises.length > 0) {
      try {
        await Promise.all(supervisorPromises);
      } catch (err) {
        this.abortController?.abort();
        await Promise.allSettled(supervisorPromises);
        throw err;
      }
    }
    this.callbacks.onProgress?.(78, '成品与初审全部就绪，正在呈交产品经理终审...');
    await this.persistCheckpoint(false);
  }

  /** 终审共识辩论、产品经理终审出补丁与定向替换复核主循环 */
  async _runFinalQaReworkLoop({
    userGoal,
    userFeedback = '',
    maxRelayBatons = 6
  }: {
    userGoal: string;
    userFeedback?: string;
    maxRelayBatons?: number;
  }): Promise<void> {
    let pendingFeedback = userFeedback;

    while (this.iteration <= this.maxIterations && !this.userAcceptedEarly) {
      await this.runProjectIframeProbe();

      let finalConsensusDirective = '';
      let skipRework = false;
      const shouldRunFinalDebate =
        this.enableFinalDebate && (Boolean(pendingFeedback) || this.finalDebatedInIter === 0);

      if (shouldRunFinalDebate) {
        this.finalDebatedInIter = this.iteration;
        const qaScope = new Map<string, string>();
        this.appendRefFilesToScope(qaScope);
        for (const [p, info] of this.deliverables.entries()) {
          qaScope.set(p, info.content || '');
        }
        const qaLedger = await ConsensusDebateEngine.runDebate({
          stage: 'final_qa',
          mode: this.debateMode,
          redlines: this.userRedlines,
          preferenceDirective: this.effectivePreferenceDirective,
          babelDirective: this._buildBabelProtocolBlock({ role: 'reviewer' }),
          babelMode: this.babelMode,
          maxRounds: this.debateMaxRounds,
          redWhiteFace: this.expRedWhiteFace,
          userGoal: pendingFeedback ? `${userGoal}\n\n【甲方本轮补充意见】：${pendingFeedback}` : userGoal,
          blueprint: this.blueprint,
          sharedSchema: this.sharedSchema,
          deliverables: this.deliverables,
          decoherenceResults: this.decoherenceResults,
          scopeFilesMap: qaScope,
          drafterMeta: this.lastArchitectMeta,
          tombstonesText: this.buildPatchTombstones(this.taskRecords),
          orchestrator: this._asDebateOrchestrator(),
          relayEngine: this.relayEngine,
          requireUserApproval: this.requireUserApproval,
          onRequestUserApproval: this.callbacks.onRequestUserApproval,
          signal: this.abortController?.signal || null,
          isSimulation: this.isSimulation,
          simulationHooks: SimulationFactory.asDebateHooks(),
          lang: this.lang,
          callbacks: this.callbacks
        });
        this.userRedlines = [...qaLedger.redlines];
        this.debateHistory.push(qaLedger);
        if (this.expRedWhiteFace) {
          this._mergePreservedStrengths(qaLedger.preservedStrengths);
          this.emitDramaEvent('white_face_scold', {
            reviewer: qaLedger.reviewerNode || '评审员',
            stage: '终审成品',
            count: (qaLedger.items || []).length
          });
          this.emitDramaEvent('red_face_shield', {
            pm: qaLedger.pmNode || '产品经理',
            preservedCount: (qaLedger.preservedStrengths || []).length
          });
        }
        skipRework = Boolean(qaLedger.skippedByUser);
        finalConsensusDirective = qaLedger.consensusDirective || '';
        await this.persistCheckpoint(false);
      }

      const qa = await this.runArchitectFinalQA(userGoal, pendingFeedback, maxRelayBatons, finalConsensusDirective, {
        skipRework
      });
      pendingFeedback = '';

      const pendingNewTasks: Array<Record<string, unknown>> = [...(qa.newTasks || [])];
      const existingReworkOrders: Array<Record<string, unknown>> = [];
      for (const order of qa.reworkOrders || []) {
        const matchedRec =
          this._resolveTaskRecord(String(order?.taskId || '')) ||
          this._resolveTaskRecord(String(order?.filePath || ''));
        if (matchedRec) {
          existingReworkOrders.push({ ...order, taskId: matchedRec.id });
        } else if (order?.filePath) {
          pendingNewTasks.push({
            id: order.taskId,
            title: order.title || `新增文件 (${String(order.filePath)})`,
            filePath: order.filePath,
            interfaceContract: order.interfaceContract || '',
            antInstruction: order.fixInstruction || order.reason || `按要求完整编写 ${String(order.filePath)}`
          });
        }
      }

      const hasPendingActions = pendingNewTasks.length > 0 || existingReworkOrders.length > 0;
      if (
        (qa.accepted && !hasPendingActions) ||
        skipRework ||
        !hasPendingActions ||
        this.iteration >= this.maxIterations
      ) {
        this.callbacks.onLane?.('arch', '✅ 本轮终审通过', `评分 ${qa.score}/100 · 共 ${this.deliverables.size} 份成品`);
        this.callbacks.onLog?.(
          'qa',
          `✅ 本阶段终审合格（评分 ${qa.score}/100），当前累计 ${this.deliverables.size} 份成品就绪`
        );
        break;
      }

      this.iteration++;
      this.callbacks.onStep?.('ants');
      this.callbacks.onProgress?.(
        84,
        `第 ${this.iteration} 轮落地：新建 ${pendingNewTasks.length} 份文件 + 应用 ${existingReworkOrders.length} 份精准补丁...`
      );

      const affectedDeptTasks = new Map<string, string[]>();
      if (pendingNewTasks.length > 0) {
        await this.runConcurrentPool(pendingNewTasks, this.concurrencyLimit, async spec => {
          const createdRec = await this.createAndExecuteNewTask(spec, maxRelayBatons);
          if (createdRec) {
            if (!affectedDeptTasks.has(createdRec.deptId)) affectedDeptTasks.set(createdRec.deptId, []);
            const list = affectedDeptTasks.get(createdRec.deptId)!;
            if (!list.includes(createdRec.id)) {
              list.push(createdRec.id);
            }
          }
        });
      }

      if (existingReworkOrders.length > 0) {
        this.callbacks.onNestFeed?.(
          'arch',
          `[产品经理 · ${qa.nodeName}] 已亲手写出 ${existingReworkOrders.length} 份 SEARCH/REPLACE 精准补丁，下发普通员工局部替换！`
        );
      }
      await this.runConcurrentPool(existingReworkOrders, this.concurrencyLimit, async order => {
        const rec = this._resolveTaskRecord(String(order.taskId || order.filePath || ''));
        if (!rec) return;
        await this.applyPatchByOrdinaryEmployee(
          rec.id,
          String(order.searchReplacePatch || order.fixInstruction || order.reason || ''),
          {
            authorRole: '产品经理',
            authorName: qa.nodeName,
            reason: String(order.reason || '')
          }
        );
        if (!affectedDeptTasks.has(rec.deptId)) affectedDeptTasks.set(rec.deptId, []);
        const list = affectedDeptTasks.get(rec.deptId)!;
        if (!list.includes(rec.id)) {
          list.push(rec.id);
        }
      });

      const supervisorHandledDeptIds = new Set<string>();
      if (this.isSupervisorActive() && this.blueprint) {
        const complexAffectedDepts = this.blueprint.departments.filter(
          d => affectedDeptTasks.has(d.id) && d.complexity === 'complex'
        );
        if (complexAffectedDepts.length > 0) {
          this.callbacks.onStep?.('supervisors');
          complexAffectedDepts.forEach(d => supervisorHandledDeptIds.add(d.id));
          await Promise.all(
            complexAffectedDepts.map(d =>
              this.runDepartmentSupervisorAndDecoherence(d, affectedDeptTasks.get(d.id) || [], maxRelayBatons)
            )
          );
        }
      }

      for (const [deptId, tids] of affectedDeptTasks.entries()) {
        if (supervisorHandledDeptIds.has(deptId)) continue;
        for (const tid of tids) {
          const r = this.taskRecords.get(tid);
          if (!r) continue;
          const sb = await DecoherenceVerifier.runStaticAndWorkerCheck(
            r.filePath,
            r.output,
            r.interfaceContract,
            this.enableWorkerSandbox
          );
          this.decoherenceResults.set(r.id, {
            passed: sb.pass,
            votesPass: sb.pass ? 1 : 0,
            totalVotes: 1,
            sandbox: sb,
            voteDetails: []
          });
          r.status = 'approved';
        }
      }
    }
  }

  /** 为刚通过验收的里程碑生成并实跑验证 2~3 条浏览器回归断言 */
  async _generateMilestoneAssertions(
    milestone: MilestoneItem,
    { commit = false }: { commit?: boolean } = {}
  ): Promise<RegressionAssertionSpec[]> {
    const entryPath = DecoherenceVerifier.findHtmlEntry(this.deliverables);
    if (!entryPath) return [];

    const mIndex = milestone.index;
    const entryContent = this.deliverables.get(entryPath)?.content || '';
    const fallbackCandidates: Array<RegressionAssertionSpec & { id: string }> = [
      {
        id: `M${mIndex + 1}_dom_ready`,
        milestoneIndex: mIndex,
        title: `M${mIndex + 1} 入口页面主体渲染非空`,
        checkJs: 'return Boolean(document.body && (document.body.children.length > 0 || document.querySelector("canvas")));'
      }
    ];
    if (/<canvas\b/i.test(entryContent)) {
      fallbackCandidates.push({
        id: `M${mIndex + 1}_canvas_size`,
        milestoneIndex: mIndex,
        title: `M${mIndex + 1} 主画布尺寸正常`,
        checkJs:
          'const c = document.querySelector("canvas"); return Boolean(c && (c.width > 0 || c.clientWidth > 0) && (c.height > 0 || c.clientHeight > 0));'
      });
    }

    let candidates: Array<RegressionAssertionSpec & { id: string }> = fallbackCandidates;
    if (this.isSimulation) {
      const simList = SimulationFactory.mockRegressionAssertions(milestone, this.deliverables, this.lang);
      if (Array.isArray(simList) && simList.length > 0) {
        candidates = simList;
      }
    } else {
      try {
        const outline = FileOutlineAnalyzer.extractInterfaceSummary(entryPath, entryContent);
        const res = await this.relayEngine.executeWithRelay({
          taskLabel: `生成回归断言·${milestone.id}`,
          role: 'ant',
          computeTier: 'low',
          systemPrompt: [
            '你是前端自动化测试工程师（无历史记忆）。请基于入口 HTML 结构为本里程碑生成 2 条轻量、稳定、只读的浏览器回归断言 JS。',
            '每条 checkJs 是在 async 函数体内执行的代码，必须 return true/false（严禁修改页面核心状态或依赖外部网络）。',
            '严格输出 JSON：{ "assertions": [{ "id": "a1", "title": "简短检查名", "checkJs": "return Boolean(...);" }] }'
          ].join('\n'),
          userPrompt: `里程碑：${milestone.id} ${milestone.title}\n目标：${milestone.goal}\n${outline}`,
          outputMode: 'json',
          maxRelayBatons: 1,
          signal: this.abortController?.signal || null
        });
        const parsed = RelayContinuationEngine.parseJsonSafe(res.content);
        const parsedObj = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
        if (parsedObj && Array.isArray(parsedObj.assertions) && parsedObj.assertions.length > 0) {
          const llmList = (parsedObj.assertions as Array<Record<string, unknown>>)
            .filter(a => a && typeof a.checkJs === 'string' && a.checkJs.trim())
            .slice(0, 3)
            .map((a, idx) => ({
              id: `M${mIndex + 1}_${String(a.id || idx + 1).replace(/[^a-zA-Z0-9_-]/g, '')}`,
              milestoneIndex: mIndex,
              title: String(a.title || `回归检查#${idx + 1}`).slice(0, 50),
              checkJs: String(a.checkJs).trim()
            }));
          if (llmList.length > 0) candidates = llmList;
        }
      } catch {
        // 忽略断言生成异常，回退默认断言
      }
    }

    const verifyProbe = await DecoherenceVerifier.runInIframeSandbox({
      entryPath,
      deliverablesMap: this.deliverables,
      timeoutMs: this.isSimulation
        ? WorkerAntOrchestrator.LIMITS.iframeProbeTimeoutSimMs
        : WorkerAntOrchestrator.LIMITS.iframeProbeTimeoutRealMs,
      regressionAssertions: candidates,
      signal: this.abortController?.signal || null
    });

    const verified: RegressionAssertionSpec[] = [];
    const passIdSet = new Set((verifyProbe?.regressionResults || []).filter(r => r.pass).map(r => r.id));
    const existingIds = new Set(this.regressionAssertions.map(a => a.id).filter((id): id is string => Boolean(id)));
    for (const cand of candidates) {
      if ((verifyProbe?.skipped || passIdSet.has(cand.id)) && !existingIds.has(cand.id)) {
        if (commit) {
          this.regressionAssertions.push(cand);
        }
        existingIds.add(cand.id);
        verified.push(cand);
      }
    }
    return verified;
  }

  /** 监听 AbortSignal 等待导演试玩验收决策 */
  _waitForMilestoneDecision(report: Record<string, unknown>): Promise<MilestoneDecision> {
    const signal = this.abortController?.signal || null;
    if (typeof this.callbacks.onMilestoneReady !== 'function') {
      return Promise.resolve({ action: 'next' });
    }
    const handler = this.callbacks.onMilestoneReady;
    return ShiftSchedulerPool.awaitWithAbort<MilestoneDecision>(
      signal,
      () => handler(report, { signal }),
      { action: 'next' }
    );
  }

  /** 验收当前里程碑：先征询导演试玩决策，放行后再正式冻结核心文件、固化回归断言与里程碑快照 */
  async _finalizeMilestone(milestone: MilestoneItem): Promise<MilestoneDecision> {
    if (!this.roadmap) return { action: 'finish' };
    const candidateAssertions = await this._generateMilestoneAssertions(milestone, { commit: false });
    const hasNext = this.currentMilestoneIndex + 1 < this.roadmap.milestones.length;

    const vr = this.latestIframeProbe?.visualReport || null;
    const visualSummary = vr
      ? vr.canvasCount > 0
        ? `Canvas ${vr.canvasWidth}x${vr.canvasHeight} (${vr.visualPass ? '视觉正常' : '视觉异常'})`
        : '无 Canvas 元素'
      : '';

    let decision: MilestoneDecision = { action: hasNext ? 'next' : 'finish' };
    if (this.pauseBetweenMilestones && typeof this.callbacks.onMilestoneReady === 'function') {
      const previewFrozen = new Set<string>([...this.frozenFiles, ...this.deliverables.keys()]);
      const previewAssertions = [...this.regressionAssertions, ...candidateAssertions];
      const report: Record<string, unknown> = {
        milestone,
        milestoneIndex: this.currentMilestoneIndex,
        totalMilestones: this.roadmap.milestones.length,
        hasNext,
        deliverablesCount: this.deliverables.size,
        frozenFiles: Array.from(previewFrozen),
        qaReport: this.latestQaReport,
        iframeProbe: this.latestIframeProbe,
        regressionAssertions: previewAssertions,
        studioRaceReport: this.studioRaceReport
      };
      decision = (await this._waitForMilestoneDecision(report)) || decision;
      if (decision?.raceChoice && this.studioRaceReport) {
        this._applyRaceChoiceToMain(decision.raceChoice, decision.stitchMap || null);
      }
      if (decision?.action === 'rework_current') {
        this.studioRaceReport = null;
        this._recordDopamine('clientRework', {
          taskId: `rework_${milestone.id}_${Date.now()}`,
          nodeId: this.lastArchitectMeta?.nodeId || 'architect',
          memberName: this.lastArchitectMeta?.nodeName || '主力团队',
          role: 'architect',
          reason: String(decision.feedback || '导演打回重修').slice(0, 40)
        });
        return { action: 'rework_current', feedback: decision.feedback };
      }
    }

    this.studioRaceReport = null;

    if (this._getActiveExpFlags().expStageGate3A && milestone.gateStage === 2 && this.sharedSchema) {
      this.frozenSharedSchema = this.sharedSchema;
    }
    this._recordDopamine('gateAccept', {
      taskId: `gate_${milestone.id}`,
      nodeId: this.lastArchitectMeta?.nodeId || 'architect',
      memberName: this.lastArchitectMeta?.nodeName || '主力团队',
      role: 'architect',
      score: this.latestQaReport?.score ?? 92
    });

    const existingIds = new Set(this.regressionAssertions.map(a => a.id).filter((id): id is string => Boolean(id)));
    const newlyAddedAssertions: RegressionAssertionSpec[] = [];
    for (const cand of candidateAssertions) {
      if (cand.id && !existingIds.has(cand.id)) {
        this.regressionAssertions.push(cand);
        existingIds.add(cand.id);
        newlyAddedAssertions.push(cand);
      }
    }
    for (const fp of this.deliverables.keys()) {
      this.frozenFiles.add(fp);
    }
    if (Array.isArray(decision?.unlockFiles)) {
      for (const uf of decision.unlockFiles) {
        this.frozenFiles.delete(uf);
      }
    }

    const snapEntry: MilestoneSnapshotEntry = {
      index: milestone.index,
      id: milestone.id,
      title: milestone.title,
      completedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      deliverables: Array.from(this.deliverables.entries()).map(([p, info]) => [p, { ...info }]),
      sharedSchema: this.sharedSchema,
      qaScore: this.latestQaReport?.score ?? null,
      visualSummary,
      regressionCount: this.regressionAssertions.length
    };
    const existingSnapIdx = this.milestoneSnapshots.findIndex(s => s.index === milestone.index);
    if (existingSnapIdx >= 0) {
      this.milestoneSnapshots[existingSnapIdx] = snapEntry;
    } else {
      this.milestoneSnapshots.push(snapEntry);
    }

    milestone.status = 'completed';
    this.callbacks.onNestFeed?.(
      'done',
      `[里程碑固化 · ${milestone.id}] 「${milestone.title}」已冻结 ${this.frozenFiles.size} 份核心文件${
        newlyAddedAssertions.length > 0 ? `，新增 ${newlyAddedAssertions.length} 条回归断言` : ''
      }！`
    );
    this.callbacks.onLog?.(
      'qa',
      `🏁 [里程碑固化] ${milestone.id} (${milestone.title}) 验收固化完成，累计冻结 ${this.frozenFiles.size} 个文件、${this.regressionAssertions.length} 条回归断言`
    );

    if (decision?.action === 'append_milestone') {
      const nextIdx = this.roadmap.milestones.length;
      this.roadmap.milestones.push({
        index: nextIdx,
        id: `M${nextIdx + 1}`,
        title: String(decision.nextMilestoneTitle || `增量扩展里程碑 ${nextIdx + 1}`).trim(),
        goal: String(decision.nextMilestoneGoal || decision.feedback || '按导演指令推进下一阶段增量扩展').trim(),
        scopeNote: '导演动态追加增量里程碑',
        acceptanceCriteria: '零报错并通过全部累计回归断言',
        status: 'pending'
      });
      await this.persistCheckpoint(false);
      this.callbacks.onUpdate?.();
      return { action: 'next' };
    }

    await this.persistCheckpoint(false);
    this.callbacks.onUpdate?.();
    return decision || { action: hasNext ? 'next' : 'finish' };
  }

  /** 深拷贝单条工单记录（避免赛马分支与跨方案缝合互相污染引用） */
  _cloneTaskRecord(v: TaskRecordRuntime): TaskRecordRuntime {
    return {
      ...v,
      dependsOn: [...(v.dependsOn || [])],
      refFiles: [...(v.refFiles || [])],
      usePackages: [...(v.usePackages || [])],
      useMcpTools: [...(v.useMcpTools || [])],
      brickParams: v.brickParams && typeof v.brickParams === 'object' ? { ...v.brickParams } : null,
      assembledFromBrick:
        v.assembledFromBrick && typeof v.assembledFromBrick === 'object'
          ? {
              ...v.assembledFromBrick,
              appliedKeys: [...(v.assembledFromBrick.appliedKeys || [])]
            }
          : v.assembledFromBrick,
      relayTrace: (v.relayTrace || []).map(tr => ({ ...tr })),
      patchHistory: (v.patchHistory || []).map(ph => ({
        ...ph,
        appliedDetails: Array.isArray(ph?.appliedDetails) ? ph.appliedDetails.map(d => ({ ...d })) : []
      })),
      assignedNodes: (v.assignedNodes || []).map(an => ({ ...an }))
    };
  }

  /** 深拷贝蓝图及其部门与工单结构 */
  _cloneBlueprint(bp: BlueprintSpec | null): BlueprintSpec | null {
    if (!bp || typeof bp !== 'object') return null;
    return {
      ...bp,
      departments: Array.isArray(bp.departments)
        ? bp.departments.map(dept => ({
            ...dept,
            tasks: Array.isArray(dept?.tasks)
              ? dept.tasks.map(t => ({
                  ...t,
                  dependsOn: [...(t?.dependsOn || [])],
                  refFiles: [...(t?.refFiles || [])],
                  usePackages: [...(t?.usePackages || [])],
                  useMcpTools: [...(t?.useMcpTools || [])],
                  brickParams: t?.brickParams && typeof t.brickParams === 'object' ? { ...t.brickParams } : null
                }))
              : []
          }))
        : []
    };
  }

  /** 克隆当前交付与工单快照（供双工作室赛马隔离施工使用） */
  _cloneExecutionState(): StudioExecutionStateSnapshot {
    return {
      blueprint: this._cloneBlueprint(this.blueprint),
      iteration: Number(this.iteration) || 1,
      finalDebatedInIter: Number(this.finalDebatedInIter) || 0,
      deliverables: new Map(Array.from(this.deliverables.entries()).map(([k, v]) => [k, { ...v }])),
      taskRecords: new Map(Array.from(this.taskRecords.entries()).map(([k, v]) => [k, this._cloneTaskRecord(v)])),
      departmentStates: new Map(Array.from(this.departmentStates.entries()).map(([k, v]) => [k, { ...v }])),
      decoherenceResults: new Map(Array.from(this.decoherenceResults.entries()).map(([k, v]) => [k, { ...v }])),
      latestQaReport: this.latestQaReport ? { ...this.latestQaReport } : null,
      latestIframeProbe: this.latestIframeProbe ? { ...this.latestIframeProbe } : null,
      babelPurityWarnings: Array.isArray(this.babelPurityWarnings)
        ? this.babelPurityWarnings.map(w => ({ ...w, findings: [...(w?.findings || [])] }))
        : []
    };
  }

  /** 恢复指定执行快照至主干 */
  _restoreExecutionState(state: StudioExecutionStateSnapshot | null): void {
    if (!state) return;
    if (state.blueprint !== undefined) {
      this.blueprint = this._cloneBlueprint(state.blueprint);
    }
    if (state.iteration !== undefined) {
      this.iteration = Number(state.iteration) || 1;
    }
    if (state.finalDebatedInIter !== undefined) {
      this.finalDebatedInIter = Number(state.finalDebatedInIter) || 0;
    }
    this.deliverables = new Map(Array.from(state.deliverables.entries()).map(([k, v]) => [k, { ...v }]));
    this.taskRecords = new Map(Array.from(state.taskRecords.entries()).map(([k, v]) => [k, this._cloneTaskRecord(v)]));
    this.departmentStates = new Map(Array.from(state.departmentStates.entries()).map(([k, v]) => [k, { ...v }]));
    this.decoherenceResults = new Map(Array.from(state.decoherenceResults.entries()).map(([k, v]) => [k, { ...v }]));
    this.latestQaReport = state.latestQaReport ? { ...state.latestQaReport } : null;
    this.latestIframeProbe = state.latestIframeProbe ? { ...state.latestIframeProbe } : null;
    if (state.babelPurityWarnings !== undefined) {
      this.babelPurityWarnings = Array.isArray(state.babelPurityWarnings)
        ? state.babelPurityWarnings.map(w => ({ ...w, findings: [...(w?.findings || [])] }))
        : [];
    }
  }

  /** 演化策略基因（支持仅开清盘重生未开多巴胺时的独立轮换变异） */
  _evolveStrategyGeneForRebirth(
    baseGene: StrategyGeneResult | null | undefined,
    failedReasons: string[] = [],
    isLocal = false
  ): StrategyGeneResult {
    if (this.dopamineLedger?.enabled) {
      return this.dopamineLedger.mutateStrategyGene(
        { ...(baseGene || {}), isWinner: false },
        this.pool?.nodes || [],
        failedReasons,
        { isLocal, forceMutate: true }
      );
    }
    const genes = DopamineRewardLedger.STRATEGY_GENES;
    const baseId = String(baseGene?.strategyId || 'steady_engineering');
    const curIdx = Math.max(
      0,
      genes.findIndex(g => g.id === baseId)
    );
    const nextCard = genes[(curIdx + 1) % genes.length];
    const maxTemp = isLocal ? WorkerAntOrchestrator.LIMITS.localMaxTemp : WorkerAntOrchestrator.LIMITS.cloudMaxTemp;
    const baseTemp = DopamineRewardLedger._toFiniteNum(baseGene?.temperature) ?? 0.2;
    const delta = Number(this.devParams?.tempDelta ?? 0.35) * 0.45;
    const nextTemp =
      Math.round(Math.max(0.08, Math.min(maxTemp, baseTemp + delta + (Number(nextCard.tempOffset) || 0))) * 1000) /
      1000;
    const tombstones = Array.from(
      new Set(
        [
          ...(Array.isArray(failedReasons) ? failedReasons : []),
          ...(Array.isArray(baseGene?.tombstones) ? baseGene.tombstones : [])
        ]
          .map(r => String(r || '').replace(/\s+/g, ' ').trim().slice(0, 40))
          .filter(Boolean)
      )
    ).slice(0, isLocal ? 2 : 3);
    return {
      strategyId: nextCard.id,
      strategyLabel: nextCard.label,
      directive: nextCard.directive,
      temperature: nextTemp,
      topP: Number(baseGene?.topP) || 0.95,
      preferredModel: baseGene?.preferredModel || null,
      tombstones,
      mutated: true
    };
  }

  /** 双工作室赛马：隔离运行甲组与乙组并生成匿名方案 A / 方案 B 对比报告 */
  async _runHorseRaceForMilestone(milestone: MilestoneItem, userGoal: string, maxRelayBatons: number): Promise<void> {
    const teamNames = TheaterScriptEngine.getTeamNames(this.lang);
    const baseline = this._cloneExecutionState();
    const isLocal = this.isUsingLocalEndpoint('ant');
    const tempDelta = Number(this.dopamineLedger?.config?.tempDelta ?? 0.35);
    const maxBetaTemp = isLocal
      ? WorkerAntOrchestrator.LIMITS.localMaxTemp
      : WorkerAntOrchestrator.LIMITS.cloudMaxTemp;

    this.studioGenes.studio_alpha.temperature = 0.2;
    this.studioGenes.studio_beta.temperature = Math.min(maxBetaTemp, Math.round((0.2 + tempDelta) * 100) / 100);

    this.emitDramaEvent('horse_race_start', {
      teamA: teamNames.alpha,
      teamB: teamNames.beta,
      target: milestone?.title || this.blueprint?.projectTitle || '核心模块'
    });
    this.callbacks.onNestFeed?.(
      'arch',
      `[双工作室赛马] 「${teamNames.alpha}」与「${teamNames.beta}」已克隆隔离工作区，开始背靠背冲刺！`
    );

    const runStudio = async (studioKey: 'studio_alpha' | 'studio_beta', studioName: string) => {
      this._restoreExecutionState(baseline);
      this.iteration = 1;
      this.finalDebatedInIter = 0;
      this.activeStrategyGene = { ...this.studioGenes[studioKey] };
      await this._runInitialDraftingStage(maxRelayBatons);
      await this._runFinalQaReworkLoop({
        userGoal: `${userGoal}\n\n【当前里程碑 ${milestone.id}】：${milestone.title} — ${milestone.goal}`,
        userFeedback: '',
        maxRelayBatons
      });
      const snap = this._cloneExecutionState();
      const score = Number(snap.latestQaReport?.score) || 88;
      const probePass =
        !snap.latestIframeProbe || snap.latestIframeProbe.skipped || Boolean(snap.latestIframeProbe.pass);
      return {
        studioKey,
        studioName,
        score,
        probePass,
        fileCount: snap.deliverables.size,
        files: Array.from(snap.deliverables.keys()),
        summary: snap.latestQaReport?.summary || '',
        state: snap
      };
    };

    const prevActiveGene = this.activeStrategyGene ? { ...this.activeStrategyGene } : null;
    let resA: Awaited<ReturnType<typeof runStudio>>;
    let resB: Awaited<ReturnType<typeof runStudio>>;
    this._isHorseRacingActive = true;
    try {
      resA = await runStudio('studio_alpha', teamNames.alpha);
      if (this.userAcceptedEarly || this.abortController?.signal?.aborted) {
        return;
      }
      resB = await runStudio('studio_beta', teamNames.beta);
    } catch (err) {
      if (prevActiveGene) this.activeStrategyGene = prevActiveGene;
      throw err;
    } finally {
      this._isHorseRacingActive = false;
    }

    const winner =
      resA.probePass !== resB.probePass
        ? resA.probePass
          ? resA
          : resB
        : resA.score >= resB.score
        ? resA
        : resB;
    const runnerUp = winner === resA ? resB : resA;
    this.activeStrategyGene = { ...this.studioGenes[winner.studioKey] };

    this.studioRaceReport = {
      milestoneId: milestone.id,
      planA: {
        label: '方案 A',
        studioKey: resA.studioKey,
        studioName: resA.studioName,
        score: resA.score,
        probePass: resA.probePass,
        fileCount: resA.fileCount,
        files: resA.files,
        summary: resA.summary
      },
      planB: {
        label: '方案 B',
        studioKey: resB.studioKey,
        studioName: resB.studioName,
        score: resB.score,
        probePass: resB.probePass,
        fileCount: resB.fileCount,
        files: resB.files,
        summary: resB.summary
      },
      recommended: winner === resA ? 'A' : 'B',
      _states: { A: resA.state, B: resB.state }
    };

    let appliedExternalRace = false;
    if (this.expExternalBrain && this.extBrainNodes?.race) {
      this.callbacks.onNestFeed?.('qa', '[外挂总脑交接桥] 已暂停在「赛马裁决」节点，等待网页大模型对方案 A / B 拍板...');
      const handoffPackage = [
        `# 👑 外挂总脑交接包 · 双工作室赛马匿名裁决 (${milestone.id})`,
        '请对比下方匿名方案 A 与方案 B 的实机探活、评分、文件清单与评语，决定整套采纳 A、整套采纳 B 或按文件跨方案缝合。',
        '## 严格 JSON 输出协议：',
        '```json',
        '{ "choice": "A" | "B" | "stitch", "reason": "一句话裁决理由", "stitchMap": { "filePath": "A" | "B" } }',
        '```',
        `## 方案 A\n- 评分：${resA.score}/100 | 探活：${resA.probePass ? '通过' : '异常'} | 文件数：${resA.fileCount}\n- 文件：${resA.files.join(', ')}\n- 摘要：${resA.summary}`,
        `## 方案 B\n- 评分：${resB.score}/100 | 探活：${resB.probePass ? '通过' : '异常'} | 文件数：${resB.fileCount}\n- 文件：${resB.files.join(', ')}\n- 摘要：${resB.summary}`
      ].join('\n\n');
      const extDecision = await this._requestExternalBrainHandoff({
        stage: 'race',
        expectMode: 'race_verdict',
        fileName: `external_brain_race_verdict_${milestone.id}.md`,
        handoffPackage
      });
      if (extDecision?.action === 'apply' && extDecision.parsed?.choice) {
        const rawChoice = extDecision.parsed.choice;
        const c: 'A' | 'B' | 'stitch' = rawChoice === 'B' || rawChoice === 'stitch' ? rawChoice : 'A';
        if (c === 'A' || c === 'B') this.studioRaceReport.recommended = c;
        const stitchMap =
          extDecision.parsed.stitchMap && typeof extDecision.parsed.stitchMap === 'object'
            ? (extDecision.parsed.stitchMap as Record<string, 'A' | 'B'>)
            : null;
        this._applyRaceChoiceToMain(c, stitchMap);
        appliedExternalRace = true;
        this.callbacks.onLog?.(
          'qa',
          `👑 [外挂总脑交接桥] 赛马裁决已采纳 ${c}（${String(extDecision.parsed.reason || '外挂总脑拍板')}）`
        );
      }
    }

    if (!appliedExternalRace) {
      this._restoreExecutionState(winner.state);
    }
    this.emitDramaEvent('horse_race_verdict', {
      winner: winner.studioName,
      runnerUp: runnerUp.studioName,
      score: winner.score
    });

    if (this.expElimination) {
      const mutated = this._evolveStrategyGeneForRebirth(
        this.studioGenes[winner.studioKey],
        [runnerUp.summary || '赛马落败复盘变异'],
        isLocal
      );
      this.studioGenes[runnerUp.studioKey] = mutated;
      this.emitDramaEvent('elimination_rebirth', {
        score: runnerUp.score,
        threshold: this.dopamineLedger?.config?.fuseThreshold ?? 60,
        strategy: mutated.strategyLabel || mutated.strategyId
      });
      this.callbacks.onLog?.(
        'qa',
        `🔥 [末位清盘重组] 「${runnerUp.studioName}」已清盘废稿并拉取胜者基线，切换变异基因「${mutated.strategyLabel}」(T=${mutated.temperature})`
      );
    }
  }

  /** 按导演选择将方案 A、方案 B 或跨队按文件缝合结果合入主干 */
  _applyRaceChoiceToMain(
    choice: 'A' | 'B' | 'stitch' = 'A',
    stitchMap: Record<string, 'A' | 'B'> | null = null
  ): void {
    const states = this.studioRaceReport?._states;
    if (!states) return;
    if (choice === 'B' && states.B) {
      this._restoreExecutionState(states.B);
    } else if (choice === 'A' && states.A) {
      this._restoreExecutionState(states.A);
    } else if (choice === 'stitch' && stitchMap && typeof stitchMap === 'object') {
      if (states.A) {
        this._restoreExecutionState(states.A);
      }
      for (const [filePath, side] of Object.entries(stitchMap)) {
        const src = side === 'B' ? states.B : states.A;
        if (!src?.deliverables?.has(filePath)) continue;
        const d = src.deliverables.get(filePath);
        if (!d) continue;
        this.deliverables.set(filePath, { ...d });
        const srcRec = src.taskRecords?.get(d.taskId) || null;
        let rec = this.taskRecords.get(d.taskId) || this._resolveTaskRecord(filePath);
        if (rec) {
          rec.output = d.content;
          if (srcRec) {
            rec.relayTrace = (srcRec.relayTrace || []).map(tr => ({ ...tr }));
            rec.patchHistory = (srcRec.patchHistory || []).map(ph => ({
              ...ph,
              appliedDetails: Array.isArray(ph?.appliedDetails) ? ph.appliedDetails.map(it => ({ ...it })) : []
            }));
            rec.assignedNodes = (srcRec.assignedNodes || []).map(an => ({ ...an }));
          }
        } else if (srcRec) {
          rec = this._cloneTaskRecord(srcRec);
          rec.output = d.content;
          this.taskRecords.set(d.taskId, rec);
          if (this.blueprint && Array.isArray(this.blueprint.departments) && this.blueprint.departments.length > 0) {
            const existsInBp = this.blueprint.departments.some(
              dept => Array.isArray(dept.tasks) && dept.tasks.some(t => t && t.id === rec!.id)
            );
            if (!existsInBp) {
              const targetDept =
                this.blueprint.departments.find(dept => dept.id === rec!.deptId) ||
                this.blueprint.departments[this.blueprint.departments.length - 1];
              targetDept.tasks = Array.isArray(targetDept.tasks) ? targetDept.tasks : [];
              targetDept.tasks.push({
                id: rec.id,
                title: rec.title,
                filePath: rec.filePath,
                dependsOn: [...(rec.dependsOn || [])],
                refFiles: [...(rec.refFiles || [])],
                useBrick: rec.useBrick || '',
                brickParams: rec.brickParams && typeof rec.brickParams === 'object' ? { ...rec.brickParams } : null,
                brickNeedsCustomGlue: Boolean(rec.brickNeedsCustomGlue),
                usePackages: [...(rec.usePackages || [])],
                useMcpTools: [...(rec.useMcpTools || [])],
                minDepth: rec.minDepth !== undefined ? rec.minDepth : '',
                interfaceContract: rec.interfaceContract || '',
                antInstruction: rec.antInstruction || ''
              });
            }
          }
        }
        const deco = src.decoherenceResults?.get(d.taskId);
        if (deco) {
          this.decoherenceResults.set(d.taskId, { ...deco });
        }
      }
    }
    this.callbacks.onUpdate?.();
  }

  /** 单队熔断清盘重生（仅当 expElimination && !expHorseRacing 时生效，单里程碑最多自动触发 1 次防死循环） */
  _trySingleTeamFuseRebirth(milestone: MilestoneItem): boolean {
    if (!this.expElimination || this._getActiveExpFlags().expHorseRacing) return false;
    const mKey = milestone?.id || `M${this.currentMilestoneIndex + 1}`;
    const used = Number(this.milestoneFuseCount[mKey]) || 0;
    if (used >= WorkerAntOrchestrator.LIMITS.maxFusePerMilestone) return false;

    const threshold = Number(this.dopamineLedger?.config?.fuseThreshold ?? 60);
    const curScore = Number(this.latestQaReport?.score ?? this.dopamineLedger?.teamScore ?? 100);
    const shouldFuse = this.pendingFuseReset || curScore < threshold;
    if (!shouldFuse) return false;

    this.milestoneFuseCount[mKey] = used + 1;
    this.pendingFuseReset = false;

    const prevSnap = this.milestoneSnapshots[this.milestoneSnapshots.length - 1] || null;
    if (prevSnap && Array.isArray(prevSnap.deliverables)) {
      this.deliverables = new Map(prevSnap.deliverables.map(([k, v]) => [k, { ...v }]));
    } else {
      for (const fp of Array.from(this.deliverables.keys())) {
        if (!this.frozenFiles.has(fp)) this.deliverables.delete(fp);
      }
    }
    const resetDeptIds = new Set<string>();
    for (const rec of this.taskRecords.values()) {
      if (!this.frozenFiles.has(rec.filePath)) {
        rec.output = '';
        rec.status = 'queued';
        this.decoherenceResults.delete(rec.id);
        if (rec.deptId) resetDeptIds.add(rec.deptId);
      } else if (this.deliverables.has(rec.filePath)) {
        rec.output = String(this.deliverables.get(rec.filePath)?.content ?? rec.output);
      }
    }
    for (const deptId of resetDeptIds) {
      const dState = this.departmentStates.get(deptId);
      if (dState) {
        dState.supervisorStatus = 'pending';
      }
    }
    const lastQaSummary = String(this.latestQaReport?.summary || '').trim();
    this.finalDebatedInIter = 0;
    this.latestQaReport = null;
    this.latestIframeProbe = null;
    this.babelPurityWarnings = (this.babelPurityWarnings || []).filter(w => this.frozenFiles.has(w.filePath));

    const isLocal = this.isUsingLocalEndpoint('ant');
    const mutated = this._evolveStrategyGeneForRebirth(
      this.activeStrategyGene,
      [lastQaSummary || `得分 ${curScore} 跌破熔断线 ${threshold}`],
      isLocal
    );
    this.activeStrategyGene = mutated;
    this.emitDramaEvent('elimination_rebirth', {
      score: curScore,
      threshold,
      strategy: mutated.strategyLabel || mutated.strategyId
    });
    this.callbacks.onNestFeed?.(
      'relay',
      `[单队熔断清盘] 本阶段评分 ${curScore} 跌破熔断线 ${threshold}，已清盘未冻结草稿并切换基因「${mutated.strategyLabel}」重组再战！`
    );
    return true;
  }

  /** 规范化中断现场状态，将进行中的工单与部门状态回退为可续跑状态 */
  _normalizeInFlightStateForResume(): void {
    this.activeAntWorkers = 0;
    this.activeSupervisors = 0;
    for (const rec of this.taskRecords.values()) {
      if (rec.status === 'running' || rec.status === 'relaying') {
        rec.status = rec.baseContentForExtension || !rec.output ? 'queued' : 'submitted';
      } else if (rec.status === 'reworking') {
        rec.status = 'submitted';
      }
    }
    for (const dState of this.departmentStates.values()) {
      if (['checking', 'splitting', 'reworking'].includes(dState.supervisorStatus)) {
        dState.supervisorStatus = 'pending';
      }
    }
  }

  /** 运行统一里程碑增量筑巢流水线（单里程碑与多里程碑完全统一路径，支持断点续跑与无限追加里程碑） */
  async runPipeline(params: PipelineRunParams): Promise<void> {
    const {
      userGoal,
      refFilesMap,
      dimensionKey = 'general_office',
      scenePreset = this.scenePreset,
      concurrencyLimit = 4,
      decoherencePaths = 1,
      directReadLimit = 0,
      strictSearchReplace = true,
      enableWorkerSandbox = true,
      autoSegment = true,
      debateMode = this.debateMode,
      enableBlueprintDebate = this.enableBlueprintDebate,
      enableFinalDebate = this.enableFinalDebate,
      requireUserApproval = this.requireUserApproval,
      userRedlines = this.userRedlines,
      activeSkills = [],
      debateMaxRounds = this.debateMaxRounds,
      lang = this.lang,
      maxIterations = 3,
      maxRelayBatons = 6,
      milestoneMode = this.milestoneMode,
      targetMilestones = this.targetMilestones,
      pauseBetweenMilestones = this.pauseBetweenMilestones,
      expDopamine = this.expDopamine,
      expRedWhiteFace = this.expRedWhiteFace,
      expBlindBlueprint = this.expBlindBlueprint,
      expHorseRacing = this.expHorseRacing,
      expElimination = this.expElimination,
      expStageGate3A = this.expStageGate3A,
      expDramaScript = this.expDramaScript,
      expExternalBrain = this.expExternalBrain,
      extBrainNodes = this.extBrainNodes,
      expBabelEngine = this.expBabelEngine,
      babelMode = this.babelMode,
      babelApplyToWorkers = this.babelApplyToWorkers,
      babelAutoGlossary = this.babelAutoGlossary,
      babelStrictPurity = this.babelStrictPurity,
      dramaTheaterMode = this.dramaTheaterMode,
      devParams = this.devParams,
      enableModularAssembly = this.enableModularAssembly,
      activeBricks = this.activeBricks,
      activePackages = this.activePackages,
      enableMcpTools = this.enableMcpTools,
      activeMcpServers = this.activeMcpServers,
      enableCollectiveMemory = this.enableCollectiveMemory,
      collectiveMemoryProfile = this.collectiveMemoryProfile,
      userFeedback = '',
      resumeFromCheckpoint: initialResume = false
    } = params;

    let resumeFromCheckpoint = initialResume;
    this.abortController = new AbortController();
    this.userAcceptedEarly = false;
    this.stoppedByUser = false;
    this.discarded = false;
    this.userGoal = userGoal;
    this.refFilesMap = refFilesMap instanceof Map ? new Map(refFilesMap) : this.refFilesMap;
    this.applyRuntimeOptions({
      dimensionKey,
      scenePreset,
      concurrencyLimit,
      decoherencePaths,
      directReadLimit,
      strictSearchReplace,
      enableWorkerSandbox,
      autoSegment,
      debateMode,
      enableBlueprintDebate,
      enableFinalDebate,
      requireUserApproval,
      userRedlines,
      activeSkills,
      debateMaxRounds,
      lang,
      maxIterations,
      milestoneMode,
      targetMilestones,
      pauseBetweenMilestones,
      expDopamine,
      expRedWhiteFace,
      expBlindBlueprint,
      expHorseRacing,
      expElimination,
      expStageGate3A,
      expDramaScript,
      expExternalBrain,
      extBrainNodes,
      expBabelEngine,
      babelMode,
      babelApplyToWorkers,
      babelAutoGlossary,
      babelStrictPurity,
      dramaTheaterMode,
      devParams,
      enableModularAssembly,
      activeBricks,
      activePackages,
      enableMcpTools,
      activeMcpServers,
      enableCollectiveMemory,
      collectiveMemoryProfile
    });
    const baseMaxIterations = this.maxIterations;
    const baseDebateMode = this.debateMode;
    const baseStrictSearchReplace = this.strictSearchReplace;
    if (resumeFromCheckpoint) {
      this._normalizeInFlightStateForResume();
    }
    if (!resumeFromCheckpoint && !userFeedback && !this.blueprint) {
      this.brickAssemblyCount = 0;
      this.mcpCallLogs = [];
      this.babelPurityWarnings = [];
    }
    this._soloSuspendedFlags = new Set();

    if (this.scenePreset === 'solo') {
      if (this.expHorseRacing) this._soloSuspendedFlags.add('expHorseRacing');
      if (this.expStageGate3A) this._soloSuspendedFlags.add('expStageGate3A');
      if (this._soloSuspendedFlags.size > 0) {
        this.callbacks.onNestFeed?.(
          'arch',
          '[极速单兵保护] 当前为极速单兵档位，本次运行已自动临时挂起「双工作室赛马 / 3A 四道阶段门控」以保持轻量直出！'
        );
      }
    }
    this._syncDopamineLedger();

    if (this.relayEngine) {
      if (!resumeFromCheckpoint) {
        this.relayEngine.resetRuntimeCaps?.();
      }
      this.relayEngine.onContextOverflow = ({ node, attempt, cap }) => {
        const nodeName = node?.name || '模型节点';
        this.callbacks.onNestFeed?.(
          'relay',
          `[上下文降维] ${nodeName} 触及上下文上限（第 ${attempt} 次），后续直读预算已同步收紧至 ${cap} 字`
        );
        this.callbacks.onLog?.(
          'relay',
          `📉 [动态降维联动] ${nodeName} 上下文溢出，后续直读上限已同步收紧至 ${cap} 字`
        );
      };
    }

    try {
      if (!this.roadmap || !Array.isArray(this.roadmap.milestones) || this.roadmap.milestones.length === 0) {
        await this.planMilestoneRoadmap(userGoal, maxRelayBatons);
      }

      const roadmap = this.roadmap!;
      const hasDeliveredArtifacts = Boolean(this.blueprint && this.deliverables && this.deliverables.size > 0);
      const curMsObj = roadmap.milestones[this.currentMilestoneIndex];
      const isPostDeliveryRework =
        Boolean(String(userFeedback || '').trim()) &&
        hasDeliveredArtifacts &&
        (this.currentMilestoneIndex >= roadmap.milestones.length || curMsObj?.status === 'completed');

      let pendingFeedback = userFeedback;

      if (isPostDeliveryRework) {
        this.maxIterations = Math.max(this.maxIterations, this.iteration + 1);
        await this._runFinalQaReworkLoop({
          userGoal,
          userFeedback: pendingFeedback,
          maxRelayBatons
        });
        pendingFeedback = '';
        for (const fp of this.deliverables.keys()) {
          this.frozenFiles.add(fp);
        }
        if (this.milestoneSnapshots.length > 0) {
          const lastSnap = this.milestoneSnapshots[this.milestoneSnapshots.length - 1];
          lastSnap.completedAt = new Date().toLocaleTimeString('zh-CN', { hour12: false });
          lastSnap.deliverables = Array.from(this.deliverables.entries()).map(([p, info]) => [p, { ...info }]);
          lastSnap.sharedSchema = this.sharedSchema;
          lastSnap.qaScore = this.latestQaReport?.score ?? lastSnap.qaScore;
        }
      }

      while (!isPostDeliveryRework && this.currentMilestoneIndex < roadmap.milestones.length && !this.userAcceptedEarly) {
        const milestone = roadmap.milestones[this.currentMilestoneIndex];
        milestone.status = 'running';

        const totalMsCount = Math.max(1, roadmap.milestones.length);
        const progressRatio = totalMsCount > 1 ? this.currentMilestoneIndex / (totalMsCount - 1) : 0;
        const stageMode =
          milestone.gateStage === 1 ? 'prototype' : milestone.gateStage === 4 ? 'polish' : 'production';
        this.dopamineLedger?.setExecutionContext({ progressRatio, stageMode });

        if (this._getActiveExpFlags().expStageGate3A && milestone.gateStage) {
          if (milestone.gateStage === 1) {
            this.debateMode = 'co_create';
            this.strictSearchReplace = baseStrictSearchReplace;
          } else if (milestone.gateStage === 4) {
            this.debateMode = 'critique_only';
            this.strictSearchReplace = true;
          } else {
            this.debateMode = baseDebateMode;
            this.strictSearchReplace = baseStrictSearchReplace;
          }
        }

        const needDesignForCurrent = !this.blueprint || this.milestoneBlueprintIndex < this.currentMilestoneIndex;
        if (needDesignForCurrent) {
          this.iteration = 1;
          this.maxIterations = baseMaxIterations;
          this.blueprintDebateCompleted = false;
          this.supervisorSplitCompleted = false;
          this.finalDebatedInIter = 0;
          this.studioRaceReport = null;
          await this.runArchitectDesign(userGoal, this.refFilesMap, maxRelayBatons, milestone);
          const isMicroSingleTask =
            this.scenePreset !== 'heavy' &&
            this.milestoneMode !== 'multi' &&
            (roadmap.milestones.length || 1) <= 1 &&
            !this._getActiveExpFlags().expStageGate3A &&
            this.taskRecords.size === 1 &&
            (this.blueprint?.departments || []).every(d => d.complexity !== 'complex');
          if (isMicroSingleTask) {
            this.blueprintDebateCompleted = true;
            this.supervisorSplitCompleted = true;
            this.finalDebatedInIter = 1;
            this.callbacks.onNestFeed?.(
              'arch',
              '[智能直通] 识别为轻量单文件任务，已自动跳过冗余审批与辩论直出成品！'
            );
            this.callbacks.onLog?.(
              'qa',
              '⚡ [智能直通] 识别为轻量单文件任务，已自动跳过冗余审批与辩论直出成品！'
            );
            await this.persistCheckpoint(false);
          }
        }

        if (this.blueprint && this.enableBlueprintDebate && !this.blueprintDebateCompleted) {
          const bpScope = new Map<string, string>();
          this.appendRefFilesToScope(bpScope);
          const bpLedger = await ConsensusDebateEngine.runDebate({
            stage: 'blueprint',
            mode: this.debateMode,
            redlines: this.userRedlines,
            preferenceDirective: this.effectivePreferenceDirective,
            babelDirective: this._buildBabelProtocolBlock({ role: 'reviewer' }),
            babelMode: this.babelMode,
            maxRounds: this.debateMaxRounds,
            redWhiteFace: this.expRedWhiteFace,
            userGoal: `${userGoal}\n\n【当前里程碑 ${milestone.id}】：${milestone.title} — ${milestone.goal}`,
            blueprint: this.blueprint,
            sharedSchema: this.sharedSchema,
            scopeFilesMap: bpScope,
            drafterMeta: this.lastArchitectMeta,
            orchestrator: this._asDebateOrchestrator(),
            relayEngine: this.relayEngine,
            requireUserApproval: this.requireUserApproval,
            onRequestUserApproval: this.callbacks.onRequestUserApproval,
            signal: this.abortController?.signal || null,
            isSimulation: this.isSimulation,
            simulationHooks: SimulationFactory.asDebateHooks(),
            lang: this.lang,
            callbacks: this.callbacks
          });
          this.userRedlines = [...bpLedger.redlines];
          this.debateHistory.push(bpLedger);
          if (this.expRedWhiteFace) {
            this._mergePreservedStrengths(bpLedger.preservedStrengths);
            this.emitDramaEvent('white_face_scold', {
              reviewer: bpLedger.reviewerNode || '评审员',
              stage: '蓝图方案',
              count: (bpLedger.items || []).length
            });
            this.emitDramaEvent('red_face_shield', {
              pm: bpLedger.pmNode || '产品经理',
              preservedCount: (bpLedger.preservedStrengths || []).length
            });
          }
          this.blueprintDebateCompleted = true;
          if (bpLedger.consensusDirective) {
            await this.reviseBlueprintWithConsensus(userGoal, bpLedger.consensusDirective, maxRelayBatons);
          } else {
            await this.persistCheckpoint(false);
          }
        }

        if (this.blueprint && !this.supervisorSplitCompleted) {
          await this.runSupervisorTaskSplitIfEnabled();
          this.supervisorSplitCompleted = true;
          await this.persistCheckpoint(false);
        }

        const hasUnfinishedInitialTasks = Array.from(this.taskRecords.values()).some(
          r =>
            !r.output ||
            r.status === 'queued' ||
            r.status === 'running' ||
            r.status === 'relaying' ||
            Boolean(r.baseContentForExtension)
        );

        if (this._getActiveExpFlags().expHorseRacing && hasUnfinishedInitialTasks && !pendingFeedback) {
          await this._runHorseRaceForMilestone(milestone, userGoal, maxRelayBatons);
          resumeFromCheckpoint = false;
        } else {
          if (hasUnfinishedInitialTasks || resumeFromCheckpoint) {
            await this._runInitialDraftingStage(maxRelayBatons);
            resumeFromCheckpoint = false;
          }

          await this._runFinalQaReworkLoop({
            userGoal: `${userGoal}\n\n【当前里程碑 ${milestone.id}】：${milestone.title} — ${milestone.goal}`,
            userFeedback: pendingFeedback,
            maxRelayBatons
          });
          pendingFeedback = '';

          if (this._trySingleTeamFuseRebirth(milestone)) {
            this.iteration = 1;
            continue;
          }
        }

        if (this.userAcceptedEarly) break;

        const decision = await this._finalizeMilestone(milestone);
        if (decision?.action === 'rework_current') {
          pendingFeedback = String(decision.feedback || '请按导演试玩反馈优化当前里程碑成品').trim();
          this.maxIterations = this.iteration + 1;
          continue;
        }
        if (decision?.action === 'finish') {
          break;
        }
        this.currentMilestoneIndex++;
      }

      if (!this.stoppedByUser && !this.discarded) {
        const finalScore = this.latestQaReport?.score ?? 95;
        this.emitDramaEvent('year_end_bonus', {
          member: this.lastArchitectMeta?.nodeName || '主力团队',
          bonus: this.dopamineLedger?.config?.rewards?.gateAccept ?? 80
        });
        this.callbacks.onStep?.('delivered');
        this.callbacks.onLane?.('arch', '✅ 全部里程碑完工', `评分 ${finalScore}/100 · 已就绪待甲方收货`);
        this.callbacks.onProgress?.(
          100,
          `全部里程碑验收交货就绪！共 ${this.deliverables.size} 份成品（精准补丁 ${this.totalPatchesApplied} 次）`
        );
        this.callbacks.onNestFeed?.(
          'done',
          `[交货就绪] 全部 ${this.deliverables.size} 份成品已完成全部里程碑验收（${finalScore}分），等待甲方最终收货！`
        );
        this.callbacks.onLog?.(
          'qa',
          `🎉 项目《${this.blueprint?.projectTitle || this.roadmap?.projectTitle || '项目'}》全部里程碑完工，共 ${
            this.deliverables.size
          } 份成品就绪！`
        );
        await this.persistCheckpoint(true);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        if (this.discarded) {
          return;
        }
        if (this.userAcceptedEarly) {
          await this.persistCheckpoint(true);
          return;
        }
        this.stoppedByUser = true;
        this._normalizeInFlightStateForResume();
        await this.persistCheckpoint(false);
        this.callbacks.onNestFeed?.(
          'relay',
          '[调度中心] 团队已按甲方指令暂停停工，可随时点击「▶️ 继续干活」恢复进度。'
        );
        this.callbacks.onLog?.('shift', '⏸️ 团队已按指令暂停停工，断点已保存。');
      } else {
        this.abortController?.abort();
        if (this.discarded) {
          return;
        }
        this._normalizeInFlightStateForResume();
        await this.persistCheckpoint(false);
        this.callbacks.onNestFeed?.(
          'relay',
          '[断点已保留] 执行过程遭遇异常中断，当前进度已自动保存，点击「▶️ 继续干活」即可原地无缝续跑。'
        );
        this.callbacks.onLog?.('shift', '💾 执行异常中断，现场状态已规范并自动保存断点。');
        throw err;
      }
    } finally {
      if (!this.discarded) {
        this.callbacks.onUpdate?.();
      }
    }
  }
}
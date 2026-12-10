/* ============================================================================
 * 模块 4：绩效进化、职场剧场、轮岗调度、接力传输、共识辩论与双轨归档层
 * （DopamineRewardLedger / TheaterScriptEngine / ShiftSchedulerPool）
 * ============================================================================ */

import {
  BrowserFileAdapter,
  FetchTransportAdapter,
  type ApiNodeConfig,
  type BlueprintSpec,
  type DebateItem,
  type DebateLedgerData,
  type DeliverableEntry,
  type IFileAdapter,
  type IStorageAdapter,
  type ITransportAdapter,
  type LangCode,
  type RoleKey,
  type SwarmLogCategory,
  type ZipEntryInput
} from './adapters';
import { MODEL_CATALOG, getLanguageOutputDirective } from './config-i18n';
import { ApiBatchImporter, fetchTextViaTransport, parseJsonLoose } from './stores';
import {
  AutoSegmenter,
  DecoherenceVerifier,
  FileOutlineAnalyzer,
  PrecisionPatchApplier,
  stripOuterCodeFence,
  type AutoSegmentCallbacks,
  type AutoSegmentRelayResult,
  type SandboxSelfCheckSummary
} from './analysis-patch';

export {
  BrowserFileAdapter,
  FetchTransportAdapter,
  MODEL_CATALOG,
  getLanguageOutputDirective,
  ApiBatchImporter,
  fetchTextViaTransport,
  parseJsonLoose,
  AutoSegmenter,
  DecoherenceVerifier,
  FileOutlineAnalyzer,
  PrecisionPatchApplier,
  stripOuterCodeFence
};
export type {
  ApiNodeConfig,
  BlueprintSpec,
  DebateItem,
  DebateLedgerData,
  DeliverableEntry,
  IFileAdapter,
  IStorageAdapter,
  ITransportAdapter,
  LangCode,
  RoleKey,
  SwarmLogCategory,
  ZipEntryInput,
  AutoSegmentCallbacks,
  AutoSegmentRelayResult,
  SandboxSelfCheckSummary
};

/* ----------------------------------------------------------------------------
 * 1. 核心共享类型定义
 * ---------------------------------------------------------------------------- */

export interface StrategyGeneCard {
  id: string;
  label: string;
  labelEn: string;
  tempOffset: number;
  directive: string;
}

export interface DopamineRewardWeights {
  sandboxPass: number;
  patchFirstHit: number;
  reviewPass: number;
  patchMiss: number;
  rollback: number;
  lazyStub: number;
  gateAccept: number;
  clientRework: number;
  manualPenaltyStep: number;
  manualBonusStep: number;
  [key: string]: number;
}

export interface DopamineConfig {
  adaptiveMath: boolean;
  algorithm: 'ucb1' | 'ema';
  ucbC: number;
  emaAlpha: number;
  ghostLeadPct: number;
  mutationRate: number;
  tempDelta: number;
  topP: number;
  allowCrossModelMutation: boolean;
  fuseThreshold: number;
  baseScore: number;
  tombstoneKeepCount: number;
  storageKey: string;
  rewards: DopamineRewardWeights;
}

export interface DopamineArmStats {
  key: string;
  nodeId: string;
  role: string;
  strategyId: string;
  pulls: number;
  emaScore: number;
  meanNorm: number;
  m2: number;
  totalDelta: number;
  firstPassCount: number;
  rollbackCount: number;
  lastUpdated: number;
}

export interface DopamineAdaptiveTelemetry {
  ucbC: number;
  emaAlpha: number;
  mutationRate: number;
  ghostGamma: number;
  tempEff: number;
}

export interface DopamineGhostEval {
  beatGhost: boolean;
  delta: number;
  ghostTarget: number;
  teamScore: number;
}

export interface StrategyGeneResult {
  strategyId: string;
  strategyLabel: string;
  directive: string;
  temperature: number;
  topP: number;
  preferredModel: string | null;
  tombstones: string[];
  mutated: boolean;
}

export interface DopamineEventResult {
  recorded: boolean;
  duplicate: boolean;
  type: string;
  delta: number;
  teamScore: number;
  arm: DopamineArmStats | null;
  leaderChanged: boolean;
  fused: boolean;
  ghostEval: DopamineGhostEval | null;
}

export interface DopamineEventHistoryEntry {
  time: string;
  type: string;
  taskId: string;
  nodeId: string;
  role: string;
  strategyId: string;
  delta: number;
  emaScore: number;
  teamScore: number;
  reason: string;
}

export interface DopamineLedgerOptions {
  enabled?: boolean;
  autoLoad?: boolean;
  storage?: IStorageAdapter | null;
  devParams?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ApiNodeRuntime extends ApiNodeConfig {
  callsInCurrentShift: number;
  totalCalls: number;
  totalChars: number;
  activeTasks: number;
  activeModel: string | null;
  cooldownUntil: number;
  restReason: null | 'quota_shift' | 'rate_limit';
  supportsReasoningEffort: boolean;
  supportsStreaming: boolean;
  _autoDetectedModel?: string | null;
  status: 'idle' | 'busy' | 'resting' | 'disabled';
  lastRole: RoleKey | null;
  errorCount: number;
}

export type ShiftStrategy = 'shift_rotate' | 'tier_match' | 'drain_first';

export type ComputeTier = 'high' | 'medium' | 'low';

export interface ShiftAcquireOptions {
  excludeModel?: string | null;
  excludeHost?: string | null;
  preferredModel?: string | null;
  signal?: AbortSignal | null;
}

export interface ShiftSchedulerPoolOptions {
  strategy?: ShiftStrategy;
  enforceModelWhitelist?: boolean;
  allowedModels?: string[];
  onEvent?: ((type: string, msg: string | null) => void) | null;
  dopamineLedger?: DopamineRewardLedger | null;
}

export interface DopamineSnapshotData {
  enabled: boolean;
  config: DopamineConfig;
  totalPulls: number;
  teamScore: number;
  currentLeaderKey: string;
  progressRatio: number;
  stageMode: 'prototype' | 'production' | 'polish';
  consecutiveFailures: number;
  stagnationCount: number;
  lastAdaptiveTelemetry: DopamineAdaptiveTelemetry;
  recentScores: number[];
  tombstones: string[];
  awardedKeys: string[];
  arms: Array<[string, DopamineArmStats]>;
  eventHistory: DopamineEventHistoryEntry[];
}

export interface TheaterScriptEntry {
  icon: string;
  requiredFlags: readonly string[];
  'zh-CN': { tag: string; template: string };
  'en-US': { tag: string; template: string };
}

/* ----------------------------------------------------------------------------
 * 2. DopamineRewardLedger（归一化 UCB1/EMA 多巴胺绩效奖惩账本）
 * ---------------------------------------------------------------------------- */

/** 归一化 UCB1/EMA 多巴胺绩效奖惩账本（总开关默认关闭，关闭时零副作用空转） */
export class DopamineRewardLedger {
  static readonly STORAGE_KEY = 'worker_ant_dopamine_reward_ledger_v1';

  static readonly STRATEGY_GENES: readonly StrategyGeneCard[] = [
    {
      id: 'steady_engineering',
      label: '稳健工程',
      labelEn: 'Steady Engineering',
      tempOffset: 0,
      directive: '以稳定可靠、契约严密与零回归风险为首要目标，严控冗余改动。'
    },
    {
      id: 'agile_minimal',
      label: '精简敏捷',
      labelEn: 'Agile Minimal',
      tempOffset: 0.15,
      directive: '聚焦核心主路径与最小闭环交付，剔除冗余中间抽象，快速跑通验证。'
    },
    {
      id: 'edge_hardening',
      label: '边界加固',
      labelEn: 'Edge Hardening',
      tempOffset: -0.05,
      directive: '优先加固空值兜底、异常分支、状态机边界与跨模块契约一致性校验。'
    }
  ];

  static readonly DEFAULT_PARAMS: Readonly<DopamineConfig & { enabled: boolean }> = {
    enabled: false,
    adaptiveMath: true,
    algorithm: 'ucb1',
    ucbC: 1.414,
    emaAlpha: 0.30,
    ghostLeadPct: 0.12,
    mutationRate: 0.20,
    tempDelta: 0.35,
    topP: 0.95,
    allowCrossModelMutation: true,
    fuseThreshold: 60,
    baseScore: 100,
    tombstoneKeepCount: 3,
    storageKey: DopamineRewardLedger.STORAGE_KEY,
    rewards: {
      sandboxPass: 10,
      patchFirstHit: 15,
      reviewPass: 15,
      patchMiss: -20,
      rollback: -30,
      lazyStub: -35,
      gateAccept: 80,
      clientRework: -50,
      manualPenaltyStep: -25,
      manualBonusStep: 20
    }
  };

  public enabled: boolean;
  public config: DopamineConfig;
  public arms: Map<string, DopamineArmStats>;
  public awardedKeys: Set<string>;
  public recentScores: number[];
  public tombstones: string[];
  public totalPulls: number;
  public teamScore: number;
  public currentLeaderKey: string;
  public eventHistory: DopamineEventHistoryEntry[];
  public progressRatio: number;
  public stageMode: 'prototype' | 'production' | 'polish';
  public consecutiveFailures: number;
  public stagnationCount: number;
  public lastAdaptiveTelemetry: DopamineAdaptiveTelemetry;
  private readonly storage: IStorageAdapter | null;

  /** 严格解析有限数值（拒绝 null / undefined / 空串 / 布尔值） */
  static _toFiniteNum(v: unknown): number | null {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
    if (typeof v === 'string' && v.trim() === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  constructor(options: DopamineLedgerOptions = {}) {
    const merged: Record<string, unknown> = {
      ...(options && typeof options === 'object' ? options : {}),
      ...(options?.devParams && typeof options.devParams === 'object' ? options.devParams : {})
    };
    const def = DopamineRewardLedger.DEFAULT_PARAMS;
    this.storage = options?.storage ?? null;
    this.enabled = Boolean(merged.enabled);
    this.config = {
      adaptiveMath: def.adaptiveMath,
      algorithm: merged.algorithm === 'ema' ? 'ema' : def.algorithm,
      ucbC: def.ucbC,
      emaAlpha: def.emaAlpha,
      ghostLeadPct: def.ghostLeadPct,
      mutationRate: def.mutationRate,
      tempDelta: def.tempDelta,
      topP: def.topP,
      allowCrossModelMutation: def.allowCrossModelMutation,
      fuseThreshold: def.fuseThreshold,
      baseScore: def.baseScore,
      tombstoneKeepCount: def.tombstoneKeepCount,
      storageKey: String(merged.storageKey || def.storageKey),
      rewards: { ...def.rewards }
    };
    this.applyDevParams(merged);

    this.arms = new Map();
    this.awardedKeys = new Set();
    this.recentScores = [];
    this.tombstones = [];
    this.totalPulls = 0;
    this.teamScore = this.config.baseScore;
    this.currentLeaderKey = '';
    this.eventHistory = [];
    this.progressRatio = 0;
    this.stageMode = 'production';
    this.consecutiveFailures = 0;
    this.stagnationCount = 0;
    this.lastAdaptiveTelemetry = { ucbC: 0.7, emaAlpha: 0.3, mutationRate: 0.2, ghostGamma: 0.3, tempEff: 0.2 };

    if (this.enabled && options.autoLoad !== false) {
      this.loadFromStorage();
    }
  }

  setEnabled(flag: boolean): boolean {
    this.enabled = Boolean(flag);
    return this.enabled;
  }

  /** 更新里程碑执行进度与门控阶段，驱动分层有界数学自适应控制律 */
  setExecutionContext(params: { progressRatio?: number; stageMode?: string } = {}): {
    progressRatio: number;
    stageMode: 'prototype' | 'production' | 'polish';
  } {
    const p = DopamineRewardLedger._toFiniteNum(params.progressRatio);
    if (p !== null) {
      this.progressRatio = Math.max(0, Math.min(1, p));
    }
    if (params.stageMode === 'prototype' || params.stageMode === 'production' || params.stageMode === 'polish') {
      this.stageMode = params.stageMode;
    }
    return { progressRatio: this.progressRatio, stageMode: this.stageMode };
  }

  /** 应用外部实验超参覆盖（不硬编码锁定常量） */
  applyDevParams(devParams: Record<string, unknown> = {}): DopamineConfig {
    if (!devParams || typeof devParams !== 'object') return this.config;
    const toNum = DopamineRewardLedger._toFiniteNum;
    if (devParams.enabled !== undefined) this.enabled = Boolean(devParams.enabled);
    if (devParams.adaptiveMath !== undefined) this.config.adaptiveMath = Boolean(devParams.adaptiveMath);
    if (devParams.algorithm === 'ucb1' || devParams.algorithm === 'ema') {
      this.config.algorithm = devParams.algorithm;
    }
    const ucbC = toNum(devParams.ucbC);
    if (ucbC !== null) {
      this.config.ucbC = Math.max(0, Math.min(5, ucbC));
    }
    const emaAlpha = toNum(devParams.emaAlpha);
    if (emaAlpha !== null) {
      this.config.emaAlpha = Math.max(0.05, Math.min(0.95, emaAlpha));
    }
    const ghostLeadPct = toNum(devParams.ghostLeadPct);
    if (ghostLeadPct !== null) {
      this.config.ghostLeadPct = Math.max(0, Math.min(0.5, ghostLeadPct));
    }
    const mutationRate = toNum(devParams.mutationRate);
    if (mutationRate !== null) {
      this.config.mutationRate = Math.max(0, Math.min(1, mutationRate));
    }
    const tempDelta = toNum(devParams.tempDelta);
    if (tempDelta !== null) {
      this.config.tempDelta = Math.max(0.05, Math.min(0.8, tempDelta));
    }
    const topP = toNum(devParams.topP);
    if (topP !== null) {
      this.config.topP = Math.max(0.1, Math.min(1, topP));
    }
    if (devParams.allowCrossModelMutation !== undefined) {
      this.config.allowCrossModelMutation = Boolean(devParams.allowCrossModelMutation);
    }
    const fuseThreshold = toNum(devParams.fuseThreshold);
    if (fuseThreshold !== null) {
      this.config.fuseThreshold = Math.max(0, Math.min(100, fuseThreshold));
    }
    const baseScore = toNum(devParams.baseScore);
    if (baseScore !== null) {
      this.config.baseScore = Math.max(50, Math.min(100, baseScore));
    }
    const tombstoneKeepCount = toNum(devParams.tombstoneKeepCount);
    if (tombstoneKeepCount !== null) {
      this.config.tombstoneKeepCount = Math.max(1, Math.min(10, Math.round(tombstoneKeepCount)));
    }
    if (devParams.rewards && typeof devParams.rewards === 'object') {
      const nextRewards: DopamineRewardWeights = { ...this.config.rewards };
      for (const [k, v] of Object.entries(devParams.rewards as Record<string, unknown>)) {
        const rv = toNum(v);
        if (rv !== null) {
          nextRewards[k] = rv;
        }
      }
      this.config.rewards = nextRewards;
    }
    return this.config;
  }

  static makeArmKey(nodeId: string, role = 'ant', strategyId = 'steady_engineering'): string {
    return `${String(nodeId || 'unknown')}::${String(role || 'ant')}::${String(strategyId || 'steady_engineering')}`;
  }

  private _getOrCreateArm(nodeId: string, role = 'ant', strategyId = 'steady_engineering'): DopamineArmStats {
    const key = DopamineRewardLedger.makeArmKey(nodeId, role, strategyId);
    let arm = this.arms.get(key);
    if (!arm) {
      arm = {
        key,
        nodeId: String(nodeId || 'unknown'),
        role: String(role || 'ant'),
        strategyId: String(strategyId || 'steady_engineering'),
        pulls: 0,
        emaScore: 75,
        meanNorm: 0.75,
        m2: 0,
        totalDelta: 0,
        firstPassCount: 0,
        rollbackCount: 0,
        lastUpdated: Date.now()
      };
      this.arms.set(key, arm);
    }
    if (DopamineRewardLedger._toFiniteNum(arm.meanNorm) === null) {
      arm.meanNorm = Math.max(0, Math.min(1, (DopamineRewardLedger._toFiniteNum(arm.emaScore) ?? 75) / 100));
    }
    const m2Val = DopamineRewardLedger._toFiniteNum(arm.m2);
    if (m2Val === null || m2Val < 0) {
      arm.m2 = 0;
    }
    return arm;
  }

  /** 计算节点或节点×策略的严格归一化 [0,1] UCB1-Tuned / EMA 路由分（总开关关闭时零副作用返回 0） */
  getNodeRouteScore(nodeId: string, role = 'ant', strategyId: string | null = null): number {
    if (!this.enabled) return 0;

    let avgScore = 75;
    let armPulls = 0;
    let sampleVar = 0.25;

    if (strategyId) {
      const arm = this.arms.get(DopamineRewardLedger.makeArmKey(nodeId, role, strategyId));
      if (arm && arm.pulls > 0) {
        avgScore = arm.emaScore;
        armPulls = arm.pulls;
        const m2 = Math.max(0, DopamineRewardLedger._toFiniteNum(arm.m2) ?? 0);
        sampleVar = arm.pulls > 1 ? m2 / (arm.pulls - 1) : 0.25;
      }
    } else {
      const prefix = `${String(nodeId || 'unknown')}::${String(role || 'ant')}::`;
      let weightedSum = 0;
      let pullSum = 0;
      let combinedMean = 0;
      let combinedM2 = 0;
      for (const arm of this.arms.values()) {
        if (!arm.key.startsWith(prefix) || arm.pulls <= 0) continue;
        const nB = arm.pulls;
        const meanB =
          DopamineRewardLedger._toFiniteNum(arm.meanNorm) ?? Math.max(0, Math.min(1, arm.emaScore / 100));
        const m2B = Math.max(0, DopamineRewardLedger._toFiniteNum(arm.m2) ?? 0);
        weightedSum += arm.emaScore * nB;
        if (pullSum === 0) {
          combinedMean = meanB;
          combinedM2 = m2B;
        } else {
          const deltaMean = meanB - combinedMean;
          const nextPulls = pullSum + nB;
          combinedMean += deltaMean * (nB / nextPulls);
          combinedM2 += m2B + deltaMean * deltaMean * ((pullSum * nB) / nextPulls);
        }
        pullSum += nB;
      }
      if (pullSum > 0) {
        avgScore = weightedSum / pullSum;
        armPulls = pullSum;
        sampleVar = pullSum > 1 ? Math.max(0, combinedM2 / (pullSum - 1)) : 0.25;
      }
    }

    const normMean = Math.max(0, Math.min(1, avgScore / 100));
    if (this.config.algorithm === 'ema') {
      return normMean;
    }

    const totalT = Math.max(2, this.totalPulls);
    const effN = Math.max(1, armPulls);
    let effC = this.config.ucbC;
    if (this.config.adaptiveMath) {
      const vBound = Math.min(0.25, sampleVar + Math.sqrt((2 * Math.log(totalT)) / effN));
      const p = Math.max(0, Math.min(1, this.progressRatio));
      const anneal = 0.55 + 0.45 * ((1 + Math.cos(Math.PI * p)) / 2);
      const upperC = Math.max(0.25, this.config.ucbC);
      effC = Math.max(0.25, Math.min(upperC, Math.sqrt(Math.max(0, vBound)) * anneal));
      this.lastAdaptiveTelemetry.ucbC = Math.round(effC * 1000) / 1000;
    }
    return normMean + effC * Math.sqrt(Math.log(totalT) / effN);
  }

  /** 失败计数阶梯升温控制律（严格约束在代码崩溃线以下） */
  computeAdaptiveTemperature(params: {
    isLocal?: boolean;
    isStrict?: boolean;
    strategyId?: string;
    failureCount?: number | null;
  } = {}): number {
    const { isLocal = false, isStrict = false, strategyId = 'steady_engineering', failureCount = null } = params;
    const genes = DopamineRewardLedger.STRATEGY_GENES;
    const card = genes.find(g => g.id === strategyId) || genes[0];
    const parsedFail = DopamineRewardLedger._toFiniteNum(failureCount);
    const f = Math.max(0, Math.round(parsedFail !== null ? parsedFail : this.consecutiveFailures));

    let tBase = 0.20;
    let stepDelta = Math.max(0.10, Math.min(0.25, this.config.tempDelta * 0.45));
    let tMax = 0.80;

    if (isStrict || this.stageMode === 'polish') {
      tBase = 0.10;
      stepDelta = 0.08;
      tMax = 0.30;
    } else if (isLocal) {
      tBase = 0.15;
      stepDelta = Math.max(0.08, Math.min(0.20, this.config.tempDelta * 0.35));
      tMax = 0.65;
    }

    const raw = tBase + stepDelta * f + (Number(card.tempOffset) || 0);
    const eff = Math.round(Math.max(0.08, Math.min(tMax, raw)) * 1000) / 1000;
    this.lastAdaptiveTelemetry.tempEff = eff;
    return eff;
  }

  /** 停滞驱动策略变异率（领先稳态低探索 0.05，连续停滞线性升温至 0.45 破局） */
  getEffectiveMutationRate(currentScore: number | null = null): number {
    if (!this.config.adaptiveMath) {
      return this.config.mutationRate;
    }
    const ghost = this.evaluateAgainstGhostRival(currentScore);
    let rate: number;
    if (ghost.beatGhost && this.stagnationCount === 0) {
      rate = 0.05;
    } else {
      rate = Math.max(0.05, Math.min(0.45, 0.10 + 0.12 * Math.max(0, this.stagnationCount)));
    }
    rate = Math.round(rate * 1000) / 1000;
    this.lastAdaptiveTelemetry.mutationRate = rate;
    return rate;
  }

  /** 动态幽灵标杆对比（冷启动默认 82 分，自适应模式按剩余空间比例 γ 缩放，绝对封顶 95 分） */
  evaluateAgainstGhostRival(currentScore?: number | null): DopamineGhostEval {
    const parsedScore = DopamineRewardLedger._toFiniteNum(currentScore);
    const teamScore = parsedScore !== null ? parsedScore : this.teamScore;
    if (!this.enabled) {
      return { beatGhost: false, delta: 0, ghostTarget: 82, teamScore };
    }
    const recent = this.recentScores.slice(-8);
    let ghostTarget = 82;
    if (recent.length > 0) {
      const avg = recent.reduce((acc, v) => acc + v, 0) / recent.length;
      if (this.config.adaptiveMath) {
        const gamma = Math.max(0.25, Math.min(0.40, 0.18 + this.config.ghostLeadPct));
        this.lastAdaptiveTelemetry.ghostGamma = Math.round(gamma * 1000) / 1000;
        ghostTarget = Math.min(95, Math.round(avg + gamma * (100 - avg)));
      } else {
        ghostTarget = Math.min(95, Math.round(avg * (1 + this.config.ghostLeadPct)));
      }
    }
    const delta = Math.round((teamScore - ghostTarget) * 10) / 10;
    return {
      beatGhost: teamScore >= ghostTarget,
      delta,
      ghostTarget,
      teamScore
    };
  }

  /** 精英继承与强制变异（严禁删除或停用任何 API 节点，仅演化策略卡、温度、异构备选模型与精炼墓碑） */
  mutateStrategyGene(
    winnerGene: {
      strategyId?: string;
      temperature?: number;
      preferredModel?: string | null;
      model?: string;
      score?: number | null;
      isWinner?: boolean;
      allowExploration?: boolean;
    } = {},
    poolNodes: Array<Pick<ApiNodeConfig, 'enabled' | 'model'>> = [],
    failedReasons: string[] = [],
    opts: { isLocal?: boolean; forceMutate?: boolean; isStrict?: boolean } = {}
  ): StrategyGeneResult {
    const { isLocal = false, forceMutate = false, isStrict = false } = opts;
    const genes = DopamineRewardLedger.STRATEGY_GENES;
    const baseId = String(winnerGene?.strategyId || 'steady_engineering');
    const baseCard = genes.find(g => g.id === baseId) || genes[0];
    const parsedBaseTemp = DopamineRewardLedger._toFiniteNum(winnerGene?.temperature);
    const baseTemp = parsedBaseTemp !== null ? parsedBaseTemp : 0.2;
    const steadyMaxTemp = this.config.adaptiveMath
      ? isStrict || this.stageMode === 'polish'
        ? 0.30
        : isLocal
        ? 0.65
        : 0.80
      : isLocal
      ? 0.75
      : 1.05;

    if (!this.enabled) {
      return {
        strategyId: baseCard.id,
        strategyLabel: baseCard.label,
        directive: baseCard.directive,
        temperature: Math.min(steadyMaxTemp, baseTemp),
        topP: this.config.topP,
        preferredModel: winnerGene?.preferredModel || null,
        tombstones: [],
        mutated: false
      };
    }

    const keepLimit = isLocal ? Math.min(2, this.config.tombstoneKeepCount) : this.config.tombstoneKeepCount;
    const mergedReasons = [...(Array.isArray(failedReasons) ? failedReasons : []), ...this.tombstones]
      .map(r => String(r || '').replace(/\s+/g, ' ').trim().slice(0, 40))
      .filter(Boolean);
    const dedupTombstones = Array.from(new Set(mergedReasons)).slice(0, keepLimit);

    const hasFailures = Array.isArray(failedReasons) && failedReasons.length > 0;
    const effMutationRate = this.getEffectiveMutationRate(winnerGene?.score ?? null);
    const shouldMutate =
      Boolean(forceMutate) ||
      hasFailures ||
      !winnerGene?.isWinner ||
      (winnerGene?.allowExploration === true && Math.random() < effMutationRate);

    if (!shouldMutate) {
      return {
        strategyId: baseCard.id,
        strategyLabel: baseCard.label,
        directive: baseCard.directive,
        temperature: Math.min(steadyMaxTemp, baseTemp),
        topP: this.config.topP,
        preferredModel: winnerGene?.preferredModel || null,
        tombstones: dedupTombstones,
        mutated: false
      };
    }

    const curIdx = Math.max(0, genes.findIndex(g => g.id === baseCard.id));
    const nextCard = genes[(curIdx + 1) % genes.length];
    let nextTemp: number;
    if (this.config.adaptiveMath) {
      nextTemp = this.computeAdaptiveTemperature({
        isLocal,
        isStrict,
        strategyId: nextCard.id,
        failureCount: Math.max(1, this.consecutiveFailures)
      });
    } else {
      const maxTemp = isLocal ? 0.75 : 1.05;
      const rawTemp = baseTemp + this.config.tempDelta + nextCard.tempOffset;
      nextTemp =
        rawTemp > maxTemp
          ? Math.max(0.08, Math.round((baseTemp - this.config.tempDelta * 0.5) * 100) / 100)
          : Math.max(0.05, Math.min(maxTemp, Math.round(rawTemp * 100) / 100));
    }

    let preferredModel: string | null = winnerGene?.preferredModel || null;
    if (this.config.allowCrossModelMutation && Array.isArray(poolNodes) && poolNodes.length > 1) {
      const curModelNorm = String(winnerGene?.model || winnerGene?.preferredModel || '').trim().toLowerCase();
      const altNode = poolNodes.find(n => {
        if (!n || !n.enabled) return false;
        const firstModel = String(n.model || '').split(/[,，;；\n]+/)[0]?.trim().toLowerCase() || '';
        return Boolean(firstModel) && firstModel !== curModelNorm;
      });
      if (altNode) {
        preferredModel = String(altNode.model || '').split(/[,，;；\n]+/)[0]?.trim() || preferredModel;
      }
    }

    return {
      strategyId: nextCard.id,
      strategyLabel: nextCard.label,
      directive: nextCard.directive,
      temperature: nextTemp,
      topP: this.config.topP,
      preferredModel,
      tombstones: dedupTombstones,
      mutated: true
    };
  }

  /** 两级绩效事件入账（单工单幂等防刷分、自适应 EMA/Welford 更新、软阻尼计分、榜首易主与熔断检测） */
  recordEvent(
    type: string,
    payload: {
      taskId?: string;
      nodeId?: string;
      role?: string;
      strategyId?: string;
      delta?: number;
      score?: number;
      reason?: string;
    } = {}
  ): DopamineEventResult {
    if (!this.enabled) {
      return {
        recorded: false,
        duplicate: false,
        type,
        delta: 0,
        teamScore: this.teamScore,
        arm: null,
        leaderChanged: false,
        fused: false,
        ghostEval: null
      };
    }

    const idempotentPositiveTypes = new Set(['sandboxPass', 'patchFirstHit', 'reviewPass']);
    const taskId = String(payload?.taskId || '').trim();
    if (taskId && idempotentPositiveTypes.has(type)) {
      const idemKey = `${taskId}::${type}`;
      if (this.awardedKeys.has(idemKey)) {
        return {
          recorded: false,
          duplicate: true,
          type,
          delta: 0,
          teamScore: this.teamScore,
          arm: null,
          leaderChanged: false,
          fused: false,
          ghostEval: null
        };
      }
      this.awardedKeys.add(idemKey);
    }

    const nodeId = String(payload?.nodeId || 'unknown');
    const role = String(payload?.role || 'ant');
    const strategyId = String(payload?.strategyId || 'steady_engineering');
    const explicitDelta = DopamineRewardLedger._toFiniteNum(payload?.delta);
    const delta = explicitDelta !== null ? explicitDelta : Number(this.config.rewards[type] ?? 0);
    const explicitScoreRaw = DopamineRewardLedger._toFiniteNum(payload?.score);
    const explicitScore = explicitScoreRaw !== null ? Math.max(0, Math.min(100, explicitScoreRaw)) : null;

    const arm = this._getOrCreateArm(nodeId, role, strategyId);
    const prevPulls = arm.pulls;
    arm.pulls += 1;
    this.totalPulls += 1;
    arm.totalDelta += delta;
    arm.lastUpdated = Date.now();

    if (type === 'sandboxPass' || type === 'patchFirstHit' || type === 'reviewPass') {
      arm.firstPassCount += 1;
    } else if (type === 'rollback') {
      arm.rollbackCount += 1;
    }

    const observedScore =
      explicitScore !== null ? explicitScore : Math.max(0, Math.min(100, arm.emaScore + delta * 0.5));
    const residual = Math.abs(observedScore - arm.emaScore);
    let alphaEff = this.config.emaAlpha;
    if (this.config.adaptiveMath) {
      const n = arm.pulls;
      const alphaInit = Math.max(Math.min(0.25, this.config.emaAlpha), 1 / (n + 1));
      if (residual > 20) {
        alphaEff = Math.min(0.55, alphaInit + 0.01 * (residual - 20));
      } else if (residual <= 10 && n >= 3) {
        alphaEff = Math.max(0.15, alphaInit * 0.85);
      } else {
        alphaEff = Math.max(0.15, Math.min(0.55, alphaInit));
      }
      alphaEff = Math.max(0.15, Math.min(0.55, alphaEff));
      this.lastAdaptiveTelemetry.emaAlpha = Math.round(alphaEff * 1000) / 1000;
    }
    arm.emaScore = Math.round((alphaEff * observedScore + (1 - alphaEff) * arm.emaScore) * 10) / 10;

    const xNorm = observedScore / 100;
    if (prevPulls === 0) {
      arm.meanNorm = xNorm;
      arm.m2 = 0;
    } else {
      const d1 = xNorm - arm.meanNorm;
      arm.meanNorm += d1 / arm.pulls;
      const d2 = xNorm - arm.meanNorm;
      arm.m2 = Math.max(0, arm.m2 + d1 * d2);
    }

    if (explicitScore !== null) {
      this.teamScore = explicitScore;
    } else {
      const dampedStep = Math.max(-25, Math.min(20, Math.round(delta * 0.4 * 10) / 10));
      this.teamScore = Math.max(0, Math.min(100, Math.round((this.teamScore + dampedStep) * 10) / 10));
    }

    const failureTypes = new Set(['rollback', 'patchMiss', 'lazyStub', 'clientRework']);
    if (failureTypes.has(type) || delta < 0) {
      this.consecutiveFailures += 1;
    } else if ((type === 'gateAccept' || type === 'reviewPass') && delta > 0) {
      this.consecutiveFailures = 0;
    }

    let ghostEval: DopamineGhostEval | null = null;
    if (explicitScore !== null) {
      const prevScore = this.recentScores.length > 0 ? this.recentScores[this.recentScores.length - 1] : null;
      ghostEval = this.evaluateAgainstGhostRival(explicitScore);
      const gain = prevScore !== null ? explicitScore - prevScore : Infinity;
      if (ghostEval.beatGhost && (prevScore === null || gain >= 2 || explicitScore >= 95)) {
        this.stagnationCount = 0;
      } else if (!ghostEval.beatGhost || gain < 2) {
        this.stagnationCount += 1;
      }
      this.recentScores.push(explicitScore);
      if (this.recentScores.length > 20) this.recentScores.shift();
    }

    if (delta < 0 && payload?.reason) {
      const compactReason = String(payload.reason).replace(/\s+/g, ' ').trim().slice(0, 40);
      if (compactReason) {
        this.tombstones = [compactReason, ...this.tombstones.filter(t => t !== compactReason)].slice(0, 12);
      }
    }

    let bestKey = this.currentLeaderKey;
    let bestWeight = -Infinity;
    for (const [k, a] of this.arms.entries()) {
      const w = this.getNodeRouteScore(a.nodeId, a.role, a.strategyId);
      if (w > bestWeight) {
        bestWeight = w;
        bestKey = k;
      }
    }
    const leaderChanged = Boolean(bestKey && this.currentLeaderKey && bestKey !== this.currentLeaderKey);
    if (bestKey) this.currentLeaderKey = bestKey;

    const fused = this.teamScore < this.config.fuseThreshold;

    this.eventHistory.unshift({
      time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      type,
      taskId,
      nodeId,
      role,
      strategyId,
      delta,
      emaScore: arm.emaScore,
      teamScore: this.teamScore,
      reason: String(payload?.reason || '').slice(0, 60)
    });
    if (this.eventHistory.length > 80) this.eventHistory.pop();

    this.saveToStorage();
    return {
      recorded: true,
      duplicate: false,
      type,
      delta,
      teamScore: this.teamScore,
      arm: { ...arm },
      leaderChanged,
      fused,
      ghostEval
    };
  }

  exportSnapshot(): DopamineSnapshotData {
    return {
      enabled: this.enabled,
      config: { ...this.config, rewards: { ...this.config.rewards } },
      totalPulls: this.totalPulls,
      teamScore: this.teamScore,
      currentLeaderKey: this.currentLeaderKey,
      progressRatio: this.progressRatio,
      stageMode: this.stageMode,
      consecutiveFailures: this.consecutiveFailures,
      stagnationCount: this.stagnationCount,
      lastAdaptiveTelemetry: { ...this.lastAdaptiveTelemetry },
      recentScores: [...this.recentScores],
      tombstones: [...this.tombstones],
      awardedKeys: Array.from(this.awardedKeys),
      arms: Array.from(this.arms.entries()),
      eventHistory: [...this.eventHistory]
    };
  }

  importSnapshot(snap: unknown, { preserveConfig = false }: { preserveConfig?: boolean } = {}): boolean {
    if (!snap || typeof snap !== 'object') return false;
    const raw = snap as Record<string, unknown>;
    const toNum = DopamineRewardLedger._toFiniteNum;
    if (!preserveConfig && raw.config && typeof raw.config === 'object') {
      this.applyDevParams(raw.config as Record<string, unknown>);
    }
    const pulls = toNum(raw.totalPulls);
    this.totalPulls = pulls !== null ? Math.max(0, Math.round(pulls)) : 0;
    const snapTeamScore = toNum(raw.teamScore);
    this.teamScore = snapTeamScore !== null ? Math.max(0, Math.min(100, snapTeamScore)) : this.config.baseScore;
    this.currentLeaderKey = String(raw.currentLeaderKey || '');
    const snapProgress = toNum(raw.progressRatio);
    this.progressRatio = snapProgress !== null ? Math.max(0, Math.min(1, snapProgress)) : 0;
    this.stageMode =
      raw.stageMode === 'prototype' || raw.stageMode === 'production' || raw.stageMode === 'polish'
        ? raw.stageMode
        : 'production';
    const snapFails = toNum(raw.consecutiveFailures);
    this.consecutiveFailures = snapFails !== null ? Math.max(0, Math.round(snapFails)) : 0;
    const snapStag = toNum(raw.stagnationCount);
    this.stagnationCount = snapStag !== null ? Math.max(0, Math.round(snapStag)) : 0;
    const rawTel =
      raw.lastAdaptiveTelemetry && typeof raw.lastAdaptiveTelemetry === 'object'
        ? (raw.lastAdaptiveTelemetry as Record<string, unknown>)
        : null;
    this.lastAdaptiveTelemetry = rawTel
      ? {
          ucbC: toNum(rawTel.ucbC) ?? 0.7,
          emaAlpha: toNum(rawTel.emaAlpha) ?? 0.3,
          mutationRate: toNum(rawTel.mutationRate) ?? 0.2,
          ghostGamma: toNum(rawTel.ghostGamma) ?? 0.3,
          tempEff: toNum(rawTel.tempEff) ?? 0.2
        }
      : { ucbC: 0.7, emaAlpha: 0.3, mutationRate: 0.2, ghostGamma: 0.3, tempEff: 0.2 };
    this.recentScores = Array.isArray(raw.recentScores)
      ? raw.recentScores
          .map(v => toNum(v))
          .filter((v): v is number => v !== null)
          .map(v => Math.max(0, Math.min(100, v)))
          .slice(-20)
      : [];
    this.tombstones = Array.isArray(raw.tombstones) ? raw.tombstones.map(t => String(t)).slice(0, 12) : [];
    this.awardedKeys = new Set(Array.isArray(raw.awardedKeys) ? raw.awardedKeys.map(k => String(k)) : []);
    const rawArms = Array.isArray(raw.arms) ? raw.arms : [];
    const nextArms = new Map<string, DopamineArmStats>();
    for (const entry of rawArms) {
      if (!Array.isArray(entry) || entry.length !== 2 || !entry[1] || typeof entry[1] !== 'object') continue;
      const k = String(entry[0]);
      const a = entry[1] as Record<string, unknown>;
      const emaScore = toNum(a.emaScore) ?? 75;
      const meanNorm = toNum(a.meanNorm) ?? Math.max(0, Math.min(1, emaScore / 100));
      const m2 = Math.max(0, toNum(a.m2) ?? 0);
      nextArms.set(k, {
        key: String(a.key || k),
        nodeId: String(a.nodeId || 'unknown'),
        role: String(a.role || 'ant'),
        strategyId: String(a.strategyId || 'steady_engineering'),
        pulls: Math.max(0, Math.round(toNum(a.pulls) ?? 0)),
        emaScore,
        meanNorm,
        m2,
        totalDelta: toNum(a.totalDelta) ?? 0,
        firstPassCount: Math.max(0, Math.round(toNum(a.firstPassCount) ?? 0)),
        rollbackCount: Math.max(0, Math.round(toNum(a.rollbackCount) ?? 0)),
        lastUpdated: toNum(a.lastUpdated) ?? Date.now()
      });
    }
    this.arms = nextArms;
    this.eventHistory = Array.isArray(raw.eventHistory)
      ? (raw.eventHistory.slice(0, 80) as DopamineEventHistoryEntry[])
      : [];
    return true;
  }

  saveToStorage(): boolean {
    if (!this.enabled || !this.storage) return false;
    try {
      this.storage.setItem(this.config.storageKey, JSON.stringify(this.exportSnapshot()));
      return true;
    } catch {
      return false;
    }
  }

  loadFromStorage({ preserveConfig = true }: { preserveConfig?: boolean } = {}): boolean {
    if (!this.enabled || !this.storage) return false;
    try {
      const raw = this.storage.getItem(this.config.storageKey);
      if (!raw) return false;
      return this.importSnapshot(JSON.parse(raw), { preserveConfig });
    } catch {
      return false;
    }
  }

  reset(): void {
    this.arms.clear();
    this.awardedKeys.clear();
    this.recentScores = [];
    this.tombstones = [];
    this.totalPulls = 0;
    this.teamScore = this.config.baseScore;
    this.currentLeaderKey = '';
    this.eventHistory = [];
    this.progressRatio = 0;
    this.stageMode = 'production';
    this.consecutiveFailures = 0;
    this.stagnationCount = 0;
    this.lastAdaptiveTelemetry = { ucbC: 0.7, emaAlpha: 0.3, mutationRate: 0.2, ghostGamma: 0.3, tempEff: 0.2 };
    if (this.enabled && this.storage) {
      try {
        this.storage.removeItem(this.config.storageKey);
      } catch {
        // 忽略受限存储异常
      }
    }
  }
}

/* ----------------------------------------------------------------------------
 * 3. TheaterScriptEngine（能力门控职场剧本引擎）
 * ---------------------------------------------------------------------------- */

/** 能力门控职场剧本引擎（按实验开关严格隔离，缺任一开关立即静默拦截防串戏） */
export class TheaterScriptEngine {
  static readonly TEAM_NAMES: Readonly<Record<LangCode, { alpha: string; beta: string }>> = {
    'zh-CN': {
      alpha: '甲组 · 稳健工程工作室',
      beta: '乙组 · 创新探索工作室'
    },
    'en-US': {
      alpha: 'Studio Alpha (Engineering)',
      beta: 'Studio Beta (Exploration)'
    }
  };

  static readonly SCRIPTS: Readonly<Record<string, TheaterScriptEntry>> = {
    morning_standup: {
      icon: '🌅',
      requiredFlags: ['expDramaScript'],
      'zh-CN': {
        tag: '晨会点名',
        template: '🌅 【晨会点名】项目《{project}》{stage}开工立项，由「{pm}」宣贯交付红线与排期，全员就位领单！'
      },
      'en-US': {
        tag: 'Morning Standup',
        template: '🌅 [Morning Standup] Project "{project}" ({stage}) kicks off under {pm}. Core redlines and milestones are locked.'
      }
    },
    blind_pitch: {
      icon: '📐',
      requiredFlags: ['expDramaScript', 'expBlindBlueprint'],
      'zh-CN': {
        tag: '闭门盲写比稿会',
        template: '📐 【闭门盲写比稿会】「{teamA}」与「{teamB}」已完成背靠背蓝图盲写，现呈交评审团执行匿名打分融合定标。'
      },
      'en-US': {
        tag: 'Blind Blueprint Pitch',
        template: '📐 [Blind Blueprint Pitch] {teamA} and {teamB} submitted independent blueprints for anonymous scoring and synthesis.'
      }
    },
    white_face_scold: {
      icon: '🗯️',
      requiredFlags: ['expDramaScript', 'expRedWhiteFace'],
      'zh-CN': {
        tag: '白脸质检训斥',
        template: '🗯️ 【白脸质检训斥】评审官「{reviewer}」针对{stage}发起强对抗排雷，直指 {count} 处硬伤风险，严禁带病上线！'
      },
      'en-US': {
        tag: 'White-Face Audit',
        template: '🗯️ [White-Face Audit] Reviewer {reviewer} ran an adversarial failure-first check on {stage} and flagged {count} concrete defect(s).'
      }
    },
    red_face_shield: {
      icon: '🤝',
      requiredFlags: ['expDramaScript', 'expRedWhiteFace'],
      'zh-CN': {
        tag: '红脸护盘保人',
        template: '🤝 【红脸护盘保人】产品经理「{pm}」已正向锁定 {preservedCount} 项已达标核心资产原样保留，并驳回越权吹毛求疵项。'
      },
      'en-US': {
        tag: 'Red-Face Shield',
        template: '🤝 [Red-Face Shield] PM {pm} locked {preservedCount} verified core strength(s) against regression and pushed back on scope creep.'
      }
    },
    kpi_report: {
      icon: '📊',
      requiredFlags: ['expDramaScript', 'expDopamine'],
      'zh-CN': {
        tag: '实时绩效通报',
        template: '📊 【实时绩效通报】「{member}」({role}) 本次核算 {delta} 分，团队分 {teamScore}（幽灵标杆 {ghostTarget} 分）。'
      },
      'en-US': {
        tag: 'Live KPI Report',
        template: '📊 [Live KPI Report] {member} ({role}) logged {delta} pts; team score {teamScore} (ghost benchmark: {ghostTarget}).'
      }
    },
    promotion: {
      icon: '👑',
      requiredFlags: ['expDramaScript', 'expDopamine'],
      'zh-CN': {
        tag: '升职加薪',
        template: '👑 【升职加薪通告】「{member}」凭借稳健交付登顶 UCB1 绩效榜首（EMA {ema} 分），路由优先级上调！'
      },
      'en-US': {
        tag: 'Promotion',
        template: '👑 [Promotion] {member} took the #1 UCB1 routing spot (EMA {ema}) with clean execution and earned priority dispatch.'
      }
    },
    year_end_bonus: {
      icon: '💰',
      requiredFlags: ['expDramaScript', 'expDopamine'],
      'zh-CN': {
        tag: '发放年终奖',
        template: '💰 【发放年终奖】甲方验收收货通过！主力团队与骨干「{member}」全员获发终极激励 +{bonus} 分，载入绩效荣誉榜。'
      },
      'en-US': {
        tag: 'Year-End Bonus',
        template: '💰 [Year-End Bonus] Client acceptance achieved! Key contributor {member} and team awarded +{bonus} pts.'
      }
    },
    boss_penalty: {
      icon: '📉',
      requiredFlags: ['expDramaScript', 'expDopamine'],
      'zh-CN': {
        tag: '老板绩效约谈',
        template: '📉 【老板绩效约谈】针对「{reason}」已执行绩效扣分 {delta} 分，教训已刻入警示墓碑，严防同类返工。'
      },
      'en-US': {
        tag: 'Executive Penalty',
        template: '📉 [Executive Penalty] Logged {delta} pts for "{reason}". Warning tombstone recorded to prevent repeat regressions.'
      }
    },
    horse_race_start: {
      icon: '🐎',
      requiredFlags: ['expDramaScript', 'expHorseRacing'],
      'zh-CN': {
        tag: '内部赛马开闸',
        template: '🐎 【双工作室内部赛马开闸】「{teamA}」与「{teamB}」围绕核心模块「{target}」背靠背并行冲刺！'
      },
      'en-US': {
        tag: 'Horse Race Start',
        template: '🐎 [Internal Horse Race] {teamA} and {teamB} launched parallel builds for "{target}".'
      }
    },
    horse_race_verdict: {
      icon: '🐎',
      requiredFlags: ['expDramaScript', 'expHorseRacing'],
      'zh-CN': {
        tag: '匿名翻牌裁决',
        template: '🐎 【赛马匿名翻牌裁决】经沙箱实测与异构评定，「{winner}」以 {score} 分胜出合入主干，「{runnerUp}」进入复盘变异。'
      },
      'en-US': {
        tag: 'Blind Race Verdict',
        template: '🐎 [Blind Race Verdict] After sandbox verification, {winner} won at {score} pts and merged to main; {runnerUp} enters mutation.'
      }
    },
    elimination_rebirth: {
      icon: '🔥',
      requiredFlags: ['expDramaScript', 'expElimination'],
      'zh-CN': {
        tag: '末位清盘重组',
        template: '🔥 【末位辞退与清盘重组】当前质量分 {score} 跌破熔断线 {threshold}，已清盘旧稿并切换变异基因「{strategy}」重组再战！'
      },
      'en-US': {
        tag: 'Elimination & Rebirth',
        template: '🔥 [Elimination & Rebirth] Score {score} breached fuse threshold {threshold}. Draft cleared; rebooting with mutated strategy "{strategy}".'
      }
    }
  };

  static _normalizeLang(lang?: string): LangCode {
    return String(lang || '').trim().toLowerCase().startsWith('en') ? 'en-US' : 'zh-CN';
  }

  static getTeamNames(lang = 'zh-CN'): { alpha: string; beta: string } {
    return this.TEAM_NAMES[this._normalizeLang(lang)] || this.TEAM_NAMES['zh-CN'];
  }

  /** 能力门控校验：所列 requiredFlags 必须全部严格为 true */
  static canEmit(eventKey: string, activeFlags: Record<string, unknown> = {}): boolean {
    const spec = this.SCRIPTS[eventKey];
    if (!spec || !activeFlags || typeof activeFlags !== 'object') return false;
    return spec.requiredFlags.every(flag => activeFlags[flag] === true);
  }

  /** 按当前语言与能力门控生成职场播报文案（缺任一开关立即返回 null 静默拦截） */
  static format(
    eventKey: string,
    payload: Record<string, unknown> = {},
    activeFlags: Record<string, unknown> = {},
    lang = 'zh-CN'
  ): string | null {
    if (!this.canEmit(eventKey, activeFlags)) return null;
    const spec = this.SCRIPTS[eventKey];
    const normLang = this._normalizeLang(lang);
    const loc = spec[normLang] || spec['zh-CN'];
    const teams = this.getTeamNames(normLang);
    const safePayload: Record<string, unknown> = {
      teamA: teams.alpha,
      teamB: teams.beta,
      ...(payload && typeof payload === 'object' ? payload : {})
    };
    return loc.template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match: string, k: string) =>
      safePayload[k] !== undefined && safePayload[k] !== null ? String(safePayload[k]) : '--'
    );
  }

  /** 构造解耦解说员轻量提示词（严格截断至 150 字内客观战果摘要，严禁触碰业务代码） */
  static buildCommentatorPrompt(
    eventKey: string,
    payload: Record<string, unknown> = {},
    lang = 'zh-CN'
  ): { systemPrompt: string; userPrompt: string; summary: string } {
    const normLang = this._normalizeLang(lang);
    const isEn = normLang === 'en-US';
    const spec = this.SCRIPTS[eventKey];
    const tag = spec ? spec[normLang]?.tag || eventKey : String(eventKey || 'update');
    const teams = this.getTeamNames(normLang);

    const rawParts: string[] = [];
    if (payload && typeof payload === 'object') {
      for (const [k, v] of Object.entries(payload)) {
        if (v === undefined || v === null) continue;
        const s = String(v).replace(/```[\s\S]*?```/g, '').replace(/\s+/g, ' ').trim();
        if (!s || /function\s*\(|=>\s*\{|<\/?script/i.test(s)) continue;
        rawParts.push(`${k}=${s.slice(0, 32)}`);
      }
    }
    const objectiveSummary = `[${tag}] ${rawParts.join('; ')}`.slice(0, 150);

    const systemPrompt = isEn
      ? [
          'You are a concise workplace announcer for an AI engineering team.',
          `Official studio names: "${teams.alpha}" and "${teams.beta}". Never mention any external real-world company or studio.`,
          'Write ONE punchy single-line status broadcast (max 100 chars) strictly from the objective summary below. Do not output code or modify any deliverables.'
        ].join('\n')
      : [
          '你是工蚁系统研发团队的播报解说员（仅做旁白播报，严禁触碰或修改任何业务代码）。',
          `双队官方正式名称为「${teams.alpha}」与「${teams.beta}」，严禁出现任何外部真实公司或第三方工作室名称。`,
          '请仅基于下方客观战果摘要，用一句干练自然的职场口播（60字内）进行实时播报，不要输出代码块或多余解释。'
        ].join('\n');

    return {
      systemPrompt,
      userPrompt: objectiveSummary,
      summary: objectiveSummary
    };
  }
}

/* ----------------------------------------------------------------------------
 * 4. ShiftSchedulerPool（全员无记忆轮岗、异构盲审与限流隔离调度池）
 * ---------------------------------------------------------------------------- */

/** 全员无记忆轮岗、异构盲审与限流隔离调度池 */
export class ShiftSchedulerPool {
  public nodes: ApiNodeRuntime[];
  public shiftCount: number;
  public activeShift: number;
  public strategy: ShiftStrategy;
  public rrCursor: number;
  public handoverCount: number;
  public onEvent: ((type: string, msg: string | null) => void) | null;
  public dopamineLedger: DopamineRewardLedger | null;
  public enforceModelWhitelist: boolean;
  public allowedModels: Set<string>;

  /** 统一成员节点构造工厂（杜绝手动拼装缺字段） */
  static createNode(n: Partial<ApiNodeRuntime> = {}): ApiNodeRuntime {
    const enabled = n.enabled !== false;
    return {
      id: n.id || `api_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: n.name || '未命名节点',
      endpoint: n.endpoint || 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      apiKey: n.apiKey || '',
      model: (n.model && String(n.model).trim()) || 'auto',
      roles:
        Array.isArray(n.roles) && n.roles.length > 0
          ? [...n.roles]
          : ['architect', 'supervisor', 'reviewer', 'ant'],
      shiftIndex: Math.max(1, Number(n.shiftIndex) || 1),
      maxCallsPerShift: Math.max(1, Number(n.maxCallsPerShift) || 5),
      cooldownSec: Math.max(5, Number(n.cooldownSec) || 25),
      enabled,
      isSimDemo: Boolean(n.isSimDemo),
      callsInCurrentShift: 0,
      totalCalls: 0,
      totalChars: 0,
      activeTasks: 0,
      activeModel: null,
      cooldownUntil: 0,
      restReason: null,
      supportsReasoningEffort: n.supportsReasoningEffort !== false,
      supportsStreaming: n.supportsStreaming !== false,
      _autoDetectedModel: n._autoDetectedModel ?? null,
      status: enabled ? 'idle' : 'disabled',
      lastRole: null,
      errorCount: 0
    };
  }

  constructor(nodes: Array<Partial<ApiNodeRuntime>> = [], options: ShiftSchedulerPoolOptions = {}) {
    this.nodes = nodes.map(n => ShiftSchedulerPool.createNode(n));
    this.shiftCount = 1;
    this.activeShift = 1;
    this.strategy = options.strategy || 'shift_rotate';
    this.rrCursor = 0;
    this.handoverCount = 0;
    this.onEvent = options.onEvent || null;
    this.dopamineLedger = options.dopamineLedger || null;
    this.enforceModelWhitelist = Boolean(options.enforceModelWhitelist);
    this.allowedModels = new Set(
      Array.isArray(options.allowedModels)
        ? options.allowedModels.map(m => ShiftSchedulerPool.normalizeModelId(m)).filter(Boolean)
        : []
    );
    this.autoRebalanceShifts();
  }

  /** 重置全部成员的运行时状态（清空重来时统一调用） */
  resetRuntimeStats(): void {
    this.handoverCount = 0;
    this.activeShift = 1;
    this.rrCursor = 0;
    for (const n of this.nodes) {
      n.callsInCurrentShift = 0;
      n.totalCalls = 0;
      n.totalChars = 0;
      n.activeTasks = 0;
      n.activeModel = null;
      n.cooldownUntil = 0;
      n.restReason = null;
      n.lastRole = null;
      n.errorCount = 0;
      n.status = n.enabled ? 'idle' : 'disabled';
    }
    this.autoRebalanceShifts();
  }

  static normalizeModelId(id?: string | null): string {
    return String(id || '').trim().toLowerCase();
  }

  /** 拆解成员配置的单个或多个（逗号/分号/换行分隔）候选模型版本 */
  static parseNodeModelList(modelField?: string | null): string[] {
    const raw = String(modelField || '').trim();
    if (!raw) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const token of raw.split(/[,，;；\n]+/)) {
      const clean = token.trim();
      const norm = this.normalizeModelId(clean);
      if (clean && !seen.has(norm)) {
        seen.add(norm);
        list.push(clean);
      }
    }
    return list;
  }

  /** 更新全局允许分配的大模型版本范围 */
  setModelPolicy({
    enforceModelWhitelist = false,
    allowedModels = []
  }: { enforceModelWhitelist?: boolean; allowedModels?: string[] } = {}): void {
    this.enforceModelWhitelist = Boolean(enforceModelWhitelist);
    this.allowedModels = new Set(
      (Array.isArray(allowedModels) ? allowedModels : [])
        .map(m => ShiftSchedulerPool.normalizeModelId(m))
        .filter(Boolean)
    );
    this.autoRebalanceShifts();
  }

  /** 判断单个模型 ID 是否在允许范围内 */
  isModelAllowed(modelName: string): boolean {
    if (!this.enforceModelWhitelist) return true;
    if (this.allowedModels.size === 0) return false;
    return this.allowedModels.has(ShiftSchedulerPool.normalizeModelId(modelName));
  }

  /** 判断是否为本机/局域网模型端点（免 API Key、免白名单阻拦） */
  static isLocalEndpoint(rawUrl?: string | null): boolean {
    const host = this.extractEndpointHost(rawUrl).replace(/:\d+$/, '');
    if (!host) return false;
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      /^192\.168\.\d+\.\d+$/.test(host) ||
      /^10\.\d+\.\d+\.\d+$/.test(host) ||
      /^172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host)
    );
  }

  /** 获取某成员在当前白名单约束下实际可用的候选模型版本列表 */
  getEligibleModelsForNode(node?: Pick<ApiNodeRuntime, 'model' | 'endpoint'> | null): string[] {
    const candidates = ShiftSchedulerPool.parseNodeModelList(node?.model);
    if (candidates.length === 0) return ['auto'];
    if (!this.enforceModelWhitelist || ShiftSchedulerPool.isLocalEndpoint(node?.endpoint)) return candidates;
    if (candidates.length === 1 && ShiftSchedulerPool.normalizeModelId(candidates[0]) === 'auto') return candidates;
    return candidates.filter(m => ShiftSchedulerPool.normalizeModelId(m) === 'auto' || this.isModelAllowed(m));
  }

  /** 判断某成员是否至少有一个模型版本满足当前白名单（内置模拟演练成员与本机端点不受云端白名单阻拦） */
  isNodeAllowedByModelPolicy(node?: Pick<ApiNodeRuntime, 'isSimDemo' | 'endpoint' | 'model'> | null): boolean {
    if (node?.isSimDemo || ShiftSchedulerPool.isLocalEndpoint(node?.endpoint)) return true;
    if (!this.enforceModelWhitelist) return true;
    return this.getEligibleModelsForNode(node).length > 0;
  }

  /** 按任务算力档位从成员允许的模型版本中精准挑选一个版本（支持 preferredModel 优先匹配与异构避让） */
  resolveModelForNode(
    node: Pick<ApiNodeRuntime, 'model' | 'endpoint'>,
    computeTier: ComputeTier = 'medium',
    excludeModel: string | null = null,
    preferredModel: string | null = null
  ): string {
    const allowed = this.getEligibleModelsForNode(node);
    if (allowed.length === 0) return ShiftSchedulerPool.parseNodeModelList(node?.model)[0] || node?.model || '';
    const exNorm = ShiftSchedulerPool.normalizeModelId(excludeModel);
    const filtered = exNorm ? allowed.filter(m => ShiftSchedulerPool.normalizeModelId(m) !== exNorm) : allowed;
    const pool = filtered.length > 0 ? filtered : allowed;
    const prefNorm = ShiftSchedulerPool.normalizeModelId(preferredModel);
    if (prefNorm) {
      const matchedPref = pool.find(m => ShiftSchedulerPool.normalizeModelId(m) === prefNorm);
      if (matchedPref) return matchedPref;
    }
    if (pool.length === 1) return pool[0];
    const targetPower = computeTier === 'high' ? 3 : computeTier === 'medium' ? 2 : 1;
    return [...pool].sort(
      (a, b) =>
        Math.abs(ShiftSchedulerPool.estimateModelPower(a) - targetPower) -
        Math.abs(ShiftSchedulerPool.estimateModelPower(b) - targetPower)
    )[0];
  }

  static extractEndpointHost(rawUrl?: string | null): string {
    const urlStr = String(rawUrl || '').trim();
    if (!urlStr) return '';
    try {
      return new URL(urlStr).host.toLowerCase();
    } catch {
      const m = urlStr.match(/^https?:\/\/([^/]+)/i);
      return m ? m[1].toLowerCase() : urlStr.toLowerCase();
    }
  }

  static _sleepAbortable(ms: number, signal: AbortSignal | null = null): Promise<void> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('用户终止任务', 'AbortError'));
    }
    return new Promise<void>((resolve, reject) => {
      const onAbort = (): void => {
        clearTimeout(timer);
        reject(new DOMException('用户终止任务', 'AbortError'));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  /** 通用可中止异步等待工具（统一处理 AbortSignal 监听、防重复 settle 与资源清理） */
  static awaitWithAbort<T>(
    signal: AbortSignal | null,
    executor: ((sig: AbortSignal | null) => Promise<T> | T) | Promise<T> | T,
    fallbackValue?: T
  ): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('用户终止任务', 'AbortError'));
    }
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const cleanup = (): void => {
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('用户终止任务', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      Promise.resolve()
        .then(() =>
          typeof executor === 'function'
            ? (executor as (sig: AbortSignal | null) => Promise<T> | T)(signal)
            : executor
        )
        .then(value => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(value !== undefined && value !== null ? value : (fallbackValue as T));
        })
        .catch(err => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        });
    });
  }

  /** 监听网络恢复事件，断网时可中止挂起等待重连 */
  static async _waitForOnlineAbortable(
    signal: AbortSignal | null = null,
    maxWaitMs = 180000,
    transport: ITransportAdapter | null = null
  ): Promise<void> {
    if (transport) {
      await transport.waitForOnline(signal, maxWaitMs);
      return;
    }
    if (signal?.aborted) {
      throw new DOMException('用户终止任务', 'AbortError');
    }
    if (typeof window === 'undefined' || typeof navigator === 'undefined' || navigator.onLine !== false) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const cleanup = (): void => {
        clearTimeout(timeoutTimer);
        clearInterval(pollTimer);
        window.removeEventListener('online', onOnline);
        signal?.removeEventListener('abort', onAbort);
      };
      const onOnline = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onAbort = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('用户终止任务', 'AbortError'));
      };
      const timeoutTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      }, Math.max(5000, Number(maxWaitMs) || 180000));
      const pollTimer = setInterval(() => {
        if (navigator.onLine !== false) onOnline();
      }, 1500);
      window.addEventListener('online', onOnline, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  /** 系统全自动计算轮岗分组（仅对允许在岗的有效成员排班，避免空班次） */
  autoRebalanceShifts(): number {
    const enabledNodes = this.nodes.filter(n => n.enabled);
    const policyNodes = enabledNodes.filter(n => this.isNodeAllowedByModelPolicy(n));
    const activeList = policyNodes.length > 0 ? policyNodes : enabledNodes;
    const count = activeList.length;
    const optimalShifts = count <= 2 ? 1 : Math.max(2, Math.ceil(count / 3));
    this.shiftCount = optimalShifts;
    activeList.forEach((n, idx) => {
      n.shiftIndex = (idx % optimalShifts) + 1;
    });
    if (this.activeShift > this.shiftCount) this.activeShift = 1;
    return this.shiftCount;
  }

  /** 根据成员模型实力一键锁定分岗：强模型主责统筹与评审，中等主责部门与评审，轻量主责一线执行 */
  autoAssignRolesByStrength(): void {
    const enabled = this.nodes.filter(n => n.enabled);
    if (enabled.length === 0) return;
    const scored = enabled.map(n => ({ node: n, power: this.estimateNodePower(n) }));
    const maxPower = Math.max(...scored.map(s => s.power));
    const minPower = Math.min(...scored.map(s => s.power));

    for (const { node, power } of scored) {
      if (enabled.length <= 2 || maxPower === minPower) {
        node.roles = ['architect', 'supervisor', 'reviewer', 'ant'];
      } else if (power >= maxPower) {
        node.roles = ['architect', 'supervisor', 'reviewer'];
      } else if (power <= minPower) {
        node.roles = ['ant'];
      } else {
        node.roles = ['supervisor', 'reviewer', 'ant'];
      }
    }
    const allRoles: RoleKey[] = ['architect', 'supervisor', 'reviewer', 'ant'];
    for (const role of allRoles) {
      if (!enabled.some(n => n.roles.includes(role))) {
        enabled[0].roles.push(role);
      }
    }
    this.autoRebalanceShifts();
  }

  /** 刷新冷却状态：休班倒计时归零的节点自动恢复待命并重置本班额度 */
  refreshCooldowns(): boolean {
    const now = Date.now();
    let changed = false;
    for (const node of this.nodes) {
      if (!node.enabled) {
        node.status = 'disabled';
        continue;
      }
      if (node.status === 'resting' && node.cooldownUntil <= now) {
        node.status = 'idle';
        node.restReason = null;
        node.cooldownUntil = 0;
        node.callsInCurrentShift = 0;
        changed = true;
      }
    }
    return changed;
  }

  /** 手动或自动切换至下一个班次（交接班） */
  advanceShift(reason = '当前班次额度已达上限'): number {
    if (this.shiftCount <= 1) return this.activeShift;
    const prevShift = this.activeShift;
    this.activeShift = (this.activeShift % this.shiftCount) + 1;
    this.handoverCount++;
    const now = Date.now();

    for (const node of this.nodes) {
      if (node.enabled && node.shiftIndex === prevShift && node.callsInCurrentShift > 0 && node.status !== 'busy') {
        node.status = 'resting';
        node.restReason = node.restReason || 'quota_shift';
        node.cooldownUntil = Math.max(node.cooldownUntil, now + node.cooldownSec * 1000);
      }
      if (node.enabled && node.shiftIndex === this.activeShift && node.status === 'idle') {
        node.callsInCurrentShift = 0;
      }
    }

    this.onEvent?.('shift', `🔄 触发交接班：第 ${prevShift} 班下班休整 ➔ 第 ${this.activeShift} 班正式接岗（原因：${reason}）`);
    return this.activeShift;
  }

  /** 估算单个模型 ID 的算力档位（3=强脑力，2=均衡，1=快手轻量） */
  static estimateModelPower(modelId: string): 1 | 2 | 3 {
    const m = this.normalizeModelId(modelId);
    if (!m) return 1;
    for (const grp of MODEL_CATALOG) {
      const hit = grp.models.find(item => this.normalizeModelId(item.id) === m);
      if (hit) return hit.tier;
    }
    if (
      /gemini-4-(?:neon|hydrogen|carbon)|pro|gpt-4o|gpt-4\.1|gpt-5|o3|o1|o4|reasoner|r1|max|sonnet|opus|claude-3\.7|claude-4/.test(
        m
      ) &&
      !/mini|lite|haiku/.test(m)
    ) {
      return 3;
    }
    if (/gemini-4-argon|deepseek-chat|v3|plus|2\.5-flash(?!-lite)|2\.0-flash(?!-lite)|flash-latest|medium/.test(m)) {
      return 2;
    }
    return 1;
  }

  /** 估算节点算力偏好分（若配置多版本，取当前允许版本中的最高档位） */
  estimateNodePower(node: Pick<ApiNodeRuntime, 'model' | 'endpoint'>): 1 | 2 | 3 {
    const models = this.getEligibleModelsForNode(node);
    const list = models.length > 0 ? models : ShiftSchedulerPool.parseNodeModelList(node?.model);
    if (list.length === 0) return 1;
    return Math.max(...list.map(m => ShiftSchedulerPool.estimateModelPower(m))) as 1 | 2 | 3;
  }

  /** 为指定角色领取一个可用的 API 节点（严格受自定义模型白名单约束，支持异构模型/域名排除与可中止冷却等待） */
  async acquireNode(
    role: RoleKey,
    computeTier: ComputeTier = 'medium',
    preferDifferentFromId: string | null = null,
    options: ShiftAcquireOptions = {}
  ): Promise<ApiNodeRuntime> {
    if (options?.signal?.aborted) {
      throw new DOMException('用户终止任务', 'AbortError');
    }
    this.refreshCooldowns();

    const enabledNodes = this.nodes.filter(n => n.enabled);
    if (enabledNodes.length === 0) {
      throw new Error('团队中没有可用的在岗成员，请先在「👥 团队成员管理」中添加或启用成员');
    }

    const policyEligible = enabledNodes.filter(n => this.isNodeAllowedByModelPolicy(n));
    if (policyEligible.length === 0) {
      const allowedPreview = Array.from(this.allowedModels).slice(0, 6).join(', ') || '（空）';
      throw new Error(
        `当前没有在岗成员命中「允许自动分配的模型版本范围」（已允许：${allowedPreview}）。请在「👥 团队成员管理」中放开对应模型版本或调整成员模型！`
      );
    }

    const roleEligible = policyEligible.filter(n => n.roles.includes(role));
    const picked = await this._pickFromCandidates(
      roleEligible.length > 0 ? roleEligible : policyEligible,
      role,
      computeTier,
      preferDifferentFromId,
      options
    );
    picked.activeModel = this.resolveModelForNode(
      picked,
      computeTier,
      options?.excludeModel || null,
      options?.preferredModel || null
    );
    return picked;
  }

  private _filterHeterogeneous(
    candidates: ApiNodeRuntime[],
    excludeModel?: string | null,
    excludeHost?: string | null
  ): ApiNodeRuntime[] {
    const exModel = ShiftSchedulerPool.normalizeModelId(excludeModel);
    const exHost = String(excludeHost || '').trim().toLowerCase();
    if (!exModel && !exHost) return candidates;

    const hasAlternativeModel = (n: ApiNodeRuntime): boolean => {
      if (!exModel) return true;
      const models = this.getEligibleModelsForNode(n);
      return models.some(m => ShiftSchedulerPool.normalizeModelId(m) !== exModel);
    };

    const diffBoth = candidates.filter(n => {
      const h = ShiftSchedulerPool.extractEndpointHost(n.endpoint);
      return hasAlternativeModel(n) && (!exHost || h !== exHost);
    });
    if (diffBoth.length > 0) return diffBoth;

    const diffEither = candidates.filter(n => {
      const h = ShiftSchedulerPool.extractEndpointHost(n.endpoint);
      return (Boolean(exModel) && hasAlternativeModel(n)) || (Boolean(exHost) && h !== exHost);
    });
    return diffEither.length > 0 ? diffEither : candidates;
  }

  /** 统一按算力接近度 + 可选归一化绩效路由 + 负载均衡 + 组内轮询选出最优节点 */
  private _selectBestByTier(
    pool: ApiNodeRuntime[],
    computeTier: ComputeTier,
    preferDifferentFromId: string | null,
    rotateEqualTier = true,
    role: RoleKey = 'ant'
  ): ApiNodeRuntime {
    const targetPower = computeTier === 'high' ? 3 : computeTier === 'medium' ? 2 : 1;
    const ledger = this.dopamineLedger;
    const useDopamineRouting = Boolean(ledger && ledger.enabled === true);
    const ranked = [...pool].sort((a, b) => {
      const diffA = Math.abs(this.estimateNodePower(a) - targetPower);
      const diffB = Math.abs(this.estimateNodePower(b) - targetPower);
      if (diffA !== diffB) return diffA - diffB;
      if (useDopamineRouting && ledger) {
        const scoreA = ledger.getNodeRouteScore(a.id, role);
        const scoreB = ledger.getNodeRouteScore(b.id, role);
        if (Math.abs(scoreB - scoreA) > 1e-4) return scoreB - scoreA;
      }
      return a.totalCalls - b.totalCalls;
    });

    if (useDopamineRouting && ledger && ranked.length > 1) {
      const bestPower = this.estimateNodePower(ranked[0]);
      const sameTier = ranked.filter(n => this.estimateNodePower(n) === bestPower);
      if (sameTier.length > 1) {
        const topScore = ledger.getNodeRouteScore(sameTier[0].id, role);
        const secondScore = ledger.getNodeRouteScore(sameTier[1].id, role);
        if (Math.abs(topScore - secondScore) > 1e-4) {
          return sameTier.find(n => n.id !== preferDifferentFromId) || sameTier[0];
        }
      }
    }

    if (rotateEqualTier && ranked.length > 1) {
      const bestPower = this.estimateNodePower(ranked[0]);
      const sameTier = ranked.filter(n => this.estimateNodePower(n) === bestPower);
      if (sameTier.length > 1) {
        let chosen = sameTier[this.rrCursor % sameTier.length];
        if (chosen.id === preferDifferentFromId) {
          chosen = sameTier[(this.rrCursor + 1) % sameTier.length];
        }
        this.rrCursor++;
        return chosen;
      }
    }
    return ranked.find(n => n.id !== preferDifferentFromId) || ranked[0];
  }

  private async _pickFromCandidates(
    eligible: ApiNodeRuntime[],
    role: RoleKey,
    computeTier: ComputeTier,
    preferDifferentFromId: string | null,
    options: ShiftAcquireOptions = {}
  ): Promise<ApiNodeRuntime> {
    const now = Date.now();
    const { excludeModel = null, excludeHost = null, preferredModel = null, signal = null } = options || {};
    const allReady = eligible.filter(n => n.status === 'idle' && n.callsInCurrentShift < n.maxCallsPerShift);
    const ready = this._filterHeterogeneous(allReady, excludeModel, excludeHost);

    const prefNorm = ShiftSchedulerPool.normalizeModelId(preferredModel);
    if (prefNorm && ready.length > 0) {
      const prefReady = ready.filter(n =>
        this.getEligibleModelsForNode(n).some(m => ShiftSchedulerPool.normalizeModelId(m) === prefNorm)
      );
      if (prefReady.length > 0) {
        return this._markBusy(
          this._selectBestByTier(prefReady, computeTier, preferDifferentFromId, true, role),
          role
        );
      }
    }

    if (this.strategy === 'shift_rotate' && this.shiftCount > 1) {
      let shiftReady = ready.filter(n => n.shiftIndex === this.activeShift);

      if (shiftReady.length === 0) {
        for (let step = 0; step < this.shiftCount; step++) {
          const candidateShift = ((this.activeShift - 1 + step + 1) % this.shiftCount) + 1;
          const nextReady = ready.filter(n => n.shiftIndex === candidateShift);
          if (nextReady.length > 0) {
            this.activeShift = candidateShift;
            this.handoverCount++;
            this.onEvent?.('shift', `🔄 第 ${candidateShift} 班自动顶班接岗（原班次无空闲或额度用尽）`);
            shiftReady = nextReady;
            break;
          }
        }
      }

      if (shiftReady.length > 0) {
        return this._markBusy(
          this._selectBestByTier(shiftReady, computeTier, preferDifferentFromId, true, role),
          role
        );
      }
    }

    if (this.strategy === 'drain_first' && ready.length > 0) {
      const sameShift = ready.filter(n => n.shiftIndex === this.activeShift);
      const pool = sameShift.length > 0 ? sameShift : ready;
      pool.sort((a, b) => b.callsInCurrentShift - a.callsInCurrentShift);
      const chosen = pool.find(n => n.id !== preferDifferentFromId) || pool[0];
      return this._markBusy(chosen, role);
    }

    if (this.strategy === 'tier_match' && ready.length > 0) {
      return this._markBusy(
        this._selectBestByTier(ready, computeTier, preferDifferentFromId, false, role),
        role
      );
    }

    if (ready.length > 0) {
      let chosen = ready[this.rrCursor % ready.length];
      if (chosen.id === preferDifferentFromId && ready.length > 1) {
        chosen = ready[(this.rrCursor + 1) % ready.length];
      }
      this.rrCursor++;
      return this._markBusy(chosen, role);
    }

    const resting = eligible.filter(n => n.status === 'resting').sort((a, b) => a.cooldownUntil - b.cooldownUntil);
    if (resting.length > 0) {
      const quotaShiftResting = resting.filter(n => n.restReason !== 'rate_limit');
      const allRateLimited = quotaShiftResting.length === 0;
      const earliest = allRateLimited ? resting[0] : quotaShiftResting[0];
      const remainingMs = Math.max(0, earliest.cooldownUntil - now);
      const waitMs = allRateLimited
        ? Math.min(60000, Math.max(500, remainingMs))
        : Math.min(3000, Math.max(300, remainingMs));

      this.onEvent?.(
        'shift',
        allRateLimited
          ? `⏳ 全员处于 429 真实限流冷却，遵守剩余冷却等待 ${Math.ceil(waitMs / 1000)}s 后恢复 [${earliest.name}]...`
          : `⏳ 当前班次轮休中，等待 ${Math.ceil(waitMs / 1000)}s 后提前唤醒 [${earliest.name}] 顶班...`
      );

      await ShiftSchedulerPool._sleepAbortable(waitMs, signal);
      this.refreshCooldowns();
      const nowAfter = Date.now();
      const canWakeEarliest =
        earliest.enabled &&
        (earliest.status === 'idle' ||
          (earliest.status === 'resting' &&
            (!allRateLimited || earliest.cooldownUntil <= nowAfter) &&
            !(earliest.restReason === 'rate_limit' && earliest.cooldownUntil > nowAfter)));
      if (canWakeEarliest) {
        earliest.status = 'idle';
        earliest.restReason = null;
        earliest.cooldownUntil = 0;
        earliest.callsInCurrentShift = 0;
        return this._markBusy(earliest, role);
      }
      const activeAfter = eligible.filter(n => n.enabled);
      const idleAfter = activeAfter.filter(n => n.status === 'idle');
      if (idleAfter.length > 0) {
        const heteroIdle = this._filterHeterogeneous(idleAfter, excludeModel, excludeHost);
        return this._markBusy(
          this._selectBestByTier(heteroIdle, computeTier, preferDifferentFromId, true, role),
          role
        );
      }
      const fallbackPool = activeAfter.length > 0 ? activeAfter : eligible;
      const sortedAfter = [...fallbackPool].sort((a, b) => a.totalCalls - b.totalCalls);
      const nextNode = sortedAfter.find(n => n.id !== preferDifferentFromId) || sortedAfter[0];
      return this._markBusy(nextNode, role);
    }

    const busyCandidates = this._filterHeterogeneous(eligible, excludeModel, excludeHost);
    const prefBusy = prefNorm
      ? busyCandidates.filter(n =>
          this.getEligibleModelsForNode(n).some(m => ShiftSchedulerPool.normalizeModelId(m) === prefNorm)
        )
      : [];
    const sortedBusy = [...(prefBusy.length > 0 ? prefBusy : busyCandidates)].sort(
      (a, b) => a.totalCalls - b.totalCalls
    );
    const fallback = sortedBusy.find(n => n.id !== preferDifferentFromId) || sortedBusy[0];
    return this._markBusy(fallback, role);
  }

  private _markBusy(node: ApiNodeRuntime, role: RoleKey): ApiNodeRuntime {
    const prevRole = node.lastRole;
    const roleCn: Record<RoleKey, string> = {
      architect: '产品经理',
      supervisor: '部门主管',
      reviewer: '交叉评审员',
      ant: '普通员工'
    };
    if (prevRole && prevRole !== role) {
      const rank: Record<RoleKey, number> = { architect: 3, supervisor: 2, reviewer: 2, ant: 1 };
      const dir = (rank[role] || 1) < (rank[prevRole] || 1) ? '降级干活' : '升岗顶班';
      this.onEvent?.(
        'shift',
        `🎭 无记忆变身(${dir})：成员 [${node.name}] 干完${roleCn[prevRole] || prevRole}即忘 ➔ 变身「${roleCn[role] || role}」接单`
      );
    }
    node.activeTasks = (node.activeTasks || 0) + 1;
    node.status = 'busy';
    node.lastRole = role;
    this.onEvent?.('update', null);
    return node;
  }

  /** 释放节点并清空角色会话记忆：支持并发引用计数与限流/轮休原因隔离 */
  releaseNode(
    nodeId: string,
    {
      charsGenerated = 0,
      hitRateLimit = false,
      error = false
    }: { charsGenerated?: number; hitRateLimit?: boolean; error?: boolean } = {}
  ): void {
    const node = this.nodes.find(n => n.id === nodeId);
    if (!node) return;

    node.activeTasks = Math.max(0, (node.activeTasks || 1) - 1);
    node.callsInCurrentShift += 1;
    node.totalCalls += 1;
    node.totalChars += charsGenerated;
    if (error) node.errorCount += 1;

    if (!node.enabled) {
      node.status = 'disabled';
      node.restReason = null;
      this.onEvent?.('update', null);
      return;
    }

    const now = Date.now();
    if (hitRateLimit) {
      node.status = 'resting';
      node.restReason = 'rate_limit';
      node.cooldownUntil = Math.max(node.cooldownUntil || 0, now + Math.max(node.cooldownSec, 30) * 1000);
      this.onEvent?.('shift', `⚠️ 成员 [${node.name}] 触发频控上限，真实冷却 ${Math.max(node.cooldownSec, 30)}s`);
    } else if (node.activeTasks > 0) {
      node.status = 'busy';
    } else if (node.restReason === 'rate_limit' && node.cooldownUntil > now) {
      node.status = 'resting';
    } else if (node.callsInCurrentShift >= node.maxCallsPerShift) {
      node.status = 'resting';
      node.restReason = 'quota_shift';
      node.cooldownUntil = now + node.cooldownSec * 1000;
      this.onEvent?.(
        'shift',
        `☕ 成员 [${node.name}] 本轮精力已满 (${node.callsInCurrentShift}/${node.maxCallsPerShift})，轮休回血 ${node.cooldownSec}s`
      );
    } else {
      node.status = 'idle';
      node.restReason = null;
    }

    if (this.strategy === 'shift_rotate' && this.shiftCount > 1) {
      const currentShiftNodes = this.nodes.filter(n => n.enabled && n.shiftIndex === this.activeShift);
      const hasRemainingCapacity = currentShiftNodes.some(
        n => n.status !== 'resting' && n.callsInCurrentShift < n.maxCallsPerShift
      );
      if (currentShiftNodes.length > 0 && !hasRemainingCapacity) {
        this.advanceShift(`第 ${this.activeShift} 班全员额度用尽`);
      }
    }

    this.onEvent?.('update', null);
  }
}

/* ----------------------------------------------------------------------------
 * 5. 下半部核心类型定义（接力传输 / 共识辩论 / 双轨归档）
 * ---------------------------------------------------------------------------- */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | string;
  content: string;
}

export interface ModelCallResult {
  text: string;
  finishReason: 'stop' | 'length';
}

export interface RelayEngineOptions {
  contSymbol?: string;
  doneSymbol?: string;
  maxTokensPerBaton?: number;
  autoExtendBatons?: boolean;
  onLog?: (category: SwarmLogCategory, msg: string) => void;
  onContextOverflow?: ((info: { node: ApiNodeRuntime; attempt: number; cap: number }) => void) | null;
  transport?: ITransportAdapter;
}

export interface RelayNodeTraceEntry {
  baton: number;
  nodeId: string;
  nodeName: string;
  model: string;
  endpointHost: string;
  shift: number;
  [key: string]: unknown;
}

export interface RelayBatonTraceEntry {
  baton: number;
  nodeName: string;
  model: string;
  shiftIndex: number;
  chars: number;
  detectedContSymbol: boolean;
  detectedDoneSymbol: boolean;
  hitLengthCap: boolean;
  tailPreview: string;
  [key: string]: unknown;
}

export interface RelayRunResult {
  content: string;
  batonsUsed: number;
  relayTrace: RelayBatonTraceEntry[];
  nodesUsed: RelayNodeTraceEntry[];
}

export interface RelayRunParams {
  taskLabel: string;
  role: RoleKey;
  computeTier: ComputeTier;
  systemPrompt: string;
  userPrompt: string;
  outputMode?: 'text' | 'json' | 'review_patch' | null;
  expectJson?: boolean;
  creative?: boolean;
  temperatureOverride?: number | null;
  topPOverride?: number | null;
  maxRelayBatons?: number;
  signal?: AbortSignal | null;
  acquireOptions?: ShiftAcquireOptions;
  simulationHandler?:
    | ((ctx: {
        baton: number;
        node: ApiNodeRuntime;
        messages: ChatMessage[];
        contSymbol: string;
        doneSymbol: string;
      }) => Promise<{ text: string; finishReason?: 'stop' | 'length' | string }>)
    | null;
  onBatonProgress?:
    | ((info: {
        baton: number;
        maxRounds: number;
        node: ApiNodeRuntime;
        status: 'running' | 'relaying' | 'handoff';
        estPct?: number;
      }) => void)
    | null;
}

export interface DebateSimulationHooks {
  mockClientConsultation?: (ctx: {
    question: string;
    target: string;
    roleKey: 'pm' | 'reviewer';
    ledger: DebateLedgerData;
    lang: string;
  }) => Promise<{ text: string; finishReason?: 'stop' | 'length' | string }>;
  mockReviewerProposals?: (
    stage: 'blueprint' | 'final_qa',
    mode: 'co_create' | 'critique_only',
    ctx: {
      blueprint: BlueprintSpec | null;
      deliverables: Map<string, DeliverableEntry> | null;
      redlines: string[];
    },
    lang: string
  ) => Promise<{ text: string; finishReason?: 'stop' | 'length' | string }>;
  mockPmRebuttal?: (
    ledger: DebateLedgerData,
    openItems: DebateItem[],
    lang: string
  ) => Promise<{ text: string; finishReason?: 'stop' | 'length' | string }>;
  mockReviewerReconsider?: (
    ledger: DebateLedgerData,
    contested: DebateItem[],
    lang: string
  ) => Promise<{ text: string; finishReason?: 'stop' | 'length' | string }>;
}

export interface UserApprovalDecision {
  action?: 'confirm' | 'redebate' | 'skip';
  decisions?: Record<string, 'adopt' | 'reject' | 'pending'>;
  addedItems?: Array<{ proposal?: string; category?: string; targetFile?: string }>;
  addedRedlines?: string[];
}

export interface DebateOrchestratorLike {
  lastArchitectMeta?: { model?: string | null; endpointHost?: string | null } | null;
  getEffectiveReadLimit: (role: RoleKey) => number;
  executeReviewWithTools: (params: Record<string, unknown>) => Promise<{
    res?: RelayRunResult;
    parsed?: Record<string, unknown> | null;
  }>;
}

export interface DebateCallbacks extends AutoSegmentCallbacks {
  onStep?: (step: string) => void;
  onDebateUpdate?: (ledger: DebateLedgerData) => void;
}

export interface AuditPatchHistoryEntry {
  time?: string;
  authorRole?: string;
  authorName?: string;
  status?: string;
  reason?: string;
  modeDesc?: string;
  unifiedDiff?: string;
  patchText?: string;
  appliedDetails?: Array<{ header: string }>;
}

export interface AuditTaskRecordLike {
  id: string;
  title: string;
  filePath: string;
  deptName?: string;
  status?: string;
  reworkCount?: number;
  assignedNodes?: Array<{ nodeName?: string; model?: string; shift?: number }>;
  relayTrace?: Array<{
    baton?: number;
    nodeName?: string;
    model?: string;
    shiftIndex?: number;
    chars?: number;
    detectedContSymbol?: boolean;
    detectedDoneSymbol?: boolean;
    hitLengthCap?: boolean;
  }>;
  isolatedPrompt?: string;
  patchHistory?: AuditPatchHistoryEntry[];
}

export interface AuditOrchestratorLike {
  blueprint?: Partial<BlueprintSpec> | null;
  deliverables?: ReadonlyMap<string, DeliverableEntry> | null;
  taskRecords?: ReadonlyMap<string, AuditTaskRecordLike> | null;
  userGoal?: string;
  userRedlines?: string[];
  sharedSchema?: string;
  debateHistory?: DebateLedgerData[];
  decoherenceResults?: ReadonlyMap<
    string,
    { passed?: boolean; votesPass?: number; totalVotes?: number; sandbox?: Partial<SandboxSelfCheckSummary> }
  > | null;
  departmentStates?: ReadonlyMap<string, unknown> | Record<string, unknown> | null;
  iteration?: number;
  maxIterations?: number;
  totalRelays?: number;
  totalPatchesApplied?: number;
  latestIframeProbe?: {
    skipped?: boolean;
    pass?: boolean;
    detail?: string;
    visualReport?: unknown;
    regressionResults?: unknown[];
  } | null;
  latestQaReport?: {
    score?: number;
    accepted?: boolean;
    nodeName?: string;
  } | null;
  expBabelEngine?: boolean;
  babelMode?: string;
  babelPurityWarnings?: unknown[];
  effectivePreferenceDirective?: string;
  preferenceAlignmentReport?: { skippedConflicts?: string[] } | null;
  milestoneMode?: string;
  targetMilestones?: number;
  currentMilestoneIndex?: number;
  roadmap?: {
    milestones?: Array<{
      title?: string;
      status?: string;
      goal?: string;
      acceptanceCriteria?: string;
    }>;
  } | null;
  frozenFiles?: ReadonlySet<string> | null;
  regressionAssertions?: Array<{ id?: string; milestoneIndex?: number; title?: string }>;
  milestoneSnapshots?: Array<{
    index?: number;
    title?: string;
    completedAt?: string;
    qaScore?: number | null;
    deliverables?: unknown[];
    regressionCount?: number;
    visualSummary?: string;
  }>;
}

export interface AuditRuntimeRecords {
  logs?: Array<{ time?: string; category?: string; message?: string }>;
  feedItems?: Array<{ time?: string; type?: string; text?: string }>;
}

interface RelayHttpError extends Error {
  status?: number;
  isSseApiError?: boolean;
  isTransientNetwork?: boolean;
  isNetworkOrCors?: boolean;
}

interface TierConfigResult {
  label: string;
  temperature: number;
  reasoningEffort: 'high' | 'medium' | 'low';
  topP?: number;
}

/** 纯同构增量 SSE 行消费器（处理跨 chunk 拆行与 data: 载荷提取） */
function createSseLineConsumer(onPayload: (payload: string) => void): {
  push: (chunk: string) => void;
  flush: () => void;
} {
  let buffer = '';
  const processLine = (rawLine: string): void => {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    onPayload(payload);
  };
  return {
    push(chunk: string): void {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        processLine(line);
      }
    },
    flush(): void {
      if (buffer.trim()) {
        for (const line of buffer.split(/\r?\n/)) {
          processLine(line);
        }
      }
      buffer = '';
    }
  };
}

/* ----------------------------------------------------------------------------
 * 6. RelayContinuationEngine（多棒接力防截断通信与混合响应解析引擎）
 * ---------------------------------------------------------------------------- */

/** 多棒接力防截断通信与混合响应解析引擎 */
export class RelayContinuationEngine {
  public readonly pool: ShiftSchedulerPool;
  public readonly transport: ITransportAdapter;
  public contSymbol: string;
  public doneSymbol: string;
  public maxTokensPerBaton: number;
  public autoExtendBatons: boolean;
  public onLog: (category: SwarmLogCategory, msg: string) => void;
  public dynamicReadLimitCap: number;
  public onContextOverflow: ((info: { node: ApiNodeRuntime; attempt: number; cap: number }) => void) | null;

  constructor(pool: ShiftSchedulerPool, options: RelayEngineOptions = {}) {
    this.pool = pool;
    this.transport = options.transport ?? new FetchTransportAdapter();
    this.contSymbol = options.contSymbol || '<<<ANT_RELAY_CONT>>>';
    this.doneSymbol = options.doneSymbol || '<<<ANT_TASK_DONE>>>';
    this.maxTokensPerBaton = Number(options.maxTokensPerBaton) || 0;
    this.autoExtendBatons = options.autoExtendBatons !== false;
    this.onLog = options.onLog || (() => {});
    this.dynamicReadLimitCap = 0;
    this.onContextOverflow = options.onContextOverflow || null;
  }

  /** 重置运行时动态直读上限（新一轮任务开工时调用） */
  resetRuntimeCaps(): void {
    this.dynamicReadLimitCap = 0;
  }

  /** 算力档位映射表：架构师(high) / 主管(medium) / 工蚁(low)，支持实证最优基准温度、安全覆盖与按需 top_p 透传 */
  static getTierConfig(
    computeTier: ComputeTier | string,
    options: {
      creative?: boolean;
      isLocal?: boolean;
      temperatureOverride?: number | null;
      topPOverride?: number | null;
    } = {}
  ): TierConfigResult {
    const creative = Boolean(options?.creative);
    const isLocal = Boolean(options?.isLocal);
    const base: { label: string; temperature: number; reasoningEffort: 'high' | 'medium' | 'low' } =
      computeTier === 'high'
        ? { label: '高算力', temperature: creative ? 0.70 : 0.25, reasoningEffort: 'high' }
        : computeTier === 'low'
        ? { label: '低算力', temperature: creative ? 0.70 : 0.20, reasoningEffort: 'low' }
        : { label: '中算力', temperature: creative ? 0.70 : 0.20, reasoningEffort: 'medium' };

    let temperature = base.temperature;
    const rawTempOv = options?.temperatureOverride;
    if (rawTempOv !== null && rawTempOv !== undefined && Number.isFinite(Number(rawTempOv))) {
      temperature = Math.max(0, Math.min(1.2, Number(rawTempOv)));
    }
    if (isLocal) {
      temperature = Math.min(0.75, temperature);
    }

    const config: TierConfigResult = {
      label: base.label,
      temperature: Math.round(temperature * 1000) / 1000,
      reasoningEffort: base.reasoningEffort
    };

    const rawTopPOv = options?.topPOverride;
    if (rawTopPOv !== null && rawTopPOv !== undefined && Number.isFinite(Number(rawTopPOv))) {
      const clampedTopP = Math.max(0.05, Math.min(1, Number(rawTopPOv)));
      if (Math.abs(clampedTopP - 0.95) > 1e-6) {
        config.topP = Math.round(clampedTopP * 1000) / 1000;
      }
    }
    return config;
  }

  /** 规范化 OpenAI 兼容与 Anthropic Claude 原生端点 */
  static resolveEndpointUrl(rawUrl?: string | null): string {
    const url = (rawUrl || 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions')
      .trim()
      .replace(/\/+$/, '');
    if (url.endsWith('/chat/completions') || url.endsWith('/messages')) return url;
    if (/^https?:\/\/api\.anthropic\.com(?:\/v1)?$/i.test(url)) {
      return 'https://api.anthropic.com/v1/messages';
    }
    if (url.endsWith('/v1') || url.endsWith('/openai')) return `${url}/chat/completions`;
    return `${url}/v1/chat/completions`;
  }

  /** 推导 OpenAI 兼容与 Anthropic 原生的 /v1/models 探测地址 */
  static resolveModelsEndpointUrl(rawUrl?: string | null): string {
    const chatUrl = this.resolveEndpointUrl(rawUrl);
    if (chatUrl.endsWith('/chat/completions')) {
      return chatUrl.replace(/\/chat\/completions$/, '/models');
    }
    if (chatUrl.endsWith('/messages')) {
      return chatUrl.replace(/\/messages$/, '/models');
    }
    return `${chatUrl.replace(/\/+$/, '')}/models`;
  }

  /** 探测端点当前已加载的模型 ID 列表（适用于本机 127.0.0.1:8080 / Ollama / LM Studio 及云端兼容接口） */
  static async fetchAvailableModels(
    endpoint: string,
    apiKey = '',
    signal: AbortSignal | null = null,
    transport: ITransportAdapter = new FetchTransportAdapter()
  ): Promise<string[]> {
    const resolvedUrl = this.resolveEndpointUrl(endpoint);
    const modelsUrl = this.resolveModelsEndpointUrl(endpoint);
    const headers: Record<string, string> = {};
    const cleanKey = apiKey ? String(apiKey).trim() : '';
    if (this.isAnthropicMessagesEndpoint(resolvedUrl)) {
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      if (cleanKey) {
        headers['x-api-key'] = cleanKey;
      }
    } else if (cleanKey) {
      headers['Authorization'] = `Bearer ${cleanKey}`;
    }
    const rawText = await fetchTextViaTransport(transport, modelsUrl, {
      headers,
      readTimeoutMs: 25000,
      signal
    });
    const data = JSON.parse(rawText || '{}') as Record<string, unknown>;
    const rawList: unknown[] = Array.isArray(data?.data)
      ? data.data
      : Array.isArray(data?.models)
      ? data.models
      : Array.isArray(data)
      ? data
      : [];
    return rawList
      .map(item => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          return String(obj.id || obj.name || obj.model || '');
        }
        return '';
      })
      .map(s => String(s || '').trim())
      .filter(Boolean);
  }

  /** 解析非流式 OpenAI 兼容 JSON 响应 */
  static _parseOpenAiJson(rawBody: string): ModelCallResult {
    let data: Record<string, unknown> | null = null;
    try {
      data = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      throw new Error(`接口未返回合法 JSON（疑似代理返回网页/错误页）：${String(rawBody || '').slice(0, 120)}`);
    }
    const choices = Array.isArray(data?.choices) ? (data.choices as Array<Record<string, unknown>>) : [];
    const choice = choices[0];
    const msgObj = choice?.message && typeof choice.message === 'object' ? (choice.message as Record<string, unknown>) : null;
    const text = msgObj?.content;
    if (typeof text !== 'string') {
      throw new Error('接口返回的 choices[0].message.content 为空');
    }
    return {
      text,
      finishReason: /^(?:length|max_tokens)$/i.test(String(choice?.finish_reason || '')) ? 'length' : 'stop'
    };
  }

  /** 解析非流式 Anthropic Messages JSON 响应 */
  static _parseAnthropicJson(rawBody: string): ModelCallResult {
    let data: Record<string, unknown> | null = null;
    try {
      data = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      throw new Error(`Claude 接口未返回合法 JSON：${String(rawBody || '').slice(0, 120)}`);
    }
    const text = Array.isArray(data?.content)
      ? (data.content as Array<Record<string, unknown>>)
          .filter(b => b && b.type === 'text' && typeof b.text === 'string')
          .map(b => String(b.text))
          .join('')
      : '';
    if (!text) {
      throw new Error('Claude 接口返回的 content 文本为空');
    }
    return { text, finishReason: data?.stop_reason === 'max_tokens' ? 'length' : 'stop' };
  }

  /** 统一识别并封装网络断连、超时与浏览器 CORS 跨域错误 */
  static _wrapNetworkError(
    err: unknown,
    apiUrl: string,
    hintText = '请检查网络连接或换用支持 CORS 的代理地址'
  ): RelayHttpError | null {
    const netRe =
      /failed to fetch|networkerror|load failed|sockettimeout|connectexception|unknownhost|unable to resolve host|failed to connect|connection abort|offline|timeout/i;
    const msg = err instanceof Error ? err.message : String(err || '');
    if (err instanceof TypeError || netRe.test(msg)) {
      const wrapped = new Error(`网络请求被拦截或连接失败 (${apiUrl})：${hintText}`) as RelayHttpError;
      wrapped.isNetworkOrCors = true;
      wrapped.isTransientNetwork = true;
      return wrapped;
    }
    return null;
  }

  /** 判断是否为 Anthropic Messages 原生协议端点 */
  static isAnthropicMessagesEndpoint(url: string): boolean {
    const u = String(url || '').toLowerCase();
    return u.endsWith('/messages') || (u.includes('api.anthropic.com') && !u.endsWith('/chat/completions'));
  }

  /** 智能拼接两棒输出：删除残余符号并消除多行重叠、半行重打及字符级接缝重叠 */
  stitchChunks(accumulated: string, incoming: string): string {
    let chunk = String(incoming || '');
    chunk = chunk.replaceAll(this.contSymbol, '').replaceAll(this.doneSymbol, '');
    if (!accumulated) return chunk;
    if (!chunk) return accumulated;

    const normAcc = accumulated.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const normChunk = chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const accLines = normAcc.split('\n');
    const inLines = normChunk.split('\n');

    const maxOverlap = Math.min(24, accLines.length, inLines.length);
    for (let k = maxOverlap; k >= 1; k--) {
      let allMatch = true;
      for (let j = 0; j < k; j++) {
        if (accLines[accLines.length - k + j].trimEnd() !== inLines[j].trimEnd()) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) {
        const rest = inLines.slice(k).join('\n');
        if (!rest) return normAcc;
        return normAcc.endsWith('\n') ? normAcc + rest : normAcc + '\n' + rest;
      }
    }

    const lastAccLine = accLines[accLines.length - 1] || '';
    const firstInLine = inLines[0] || '';
    if (!normAcc.endsWith('\n') && lastAccLine.length >= 3 && firstInLine.startsWith(lastAccLine)) {
      const tailPart = firstInLine.slice(lastAccLine.length);
      const rest = inLines.slice(1);
      return normAcc + tailPart + (rest.length > 0 ? '\n' + rest.join('\n') : '');
    }

    const maxCharOverlap = Math.min(120, normAcc.length, normChunk.length);
    for (let len = maxCharOverlap; len >= 8; len--) {
      if (normAcc.endsWith(normChunk.slice(0, len))) {
        return normAcc + normChunk.slice(len);
      }
    }

    return normAcc + normChunk;
  }

  /** 检测文本/代码/HTML/JSON 是否存在未闭合截断（兜底中转站提前返回 stop 但内容残缺的场景） */
  static looksTruncated(text: string): boolean {
    const raw = String(text || '').trim();
    if (raw.length < 40) return false;

    const fenceCount = (raw.match(/^```/gm) || []).length;
    if (fenceCount % 2 === 1) return true;

    const s = this.stripOuterCodeFence(raw, false);

    if (s.startsWith('{') || s.startsWith('[')) {
      try {
        JSON.parse(s);
        return false;
      } catch {
        if (!/[}\]]\s*$/.test(s)) return true;
        const bal = DecoherenceVerifier.checkDelimiterBalance(s);
        if (!bal.ok && /未正确闭合/.test(bal.message || '')) return true;
      }
    }

    if (/^(?:<!doctype\s+html|<html\b)/i.test(s)) {
      if (!/<\/html>\s*$/i.test(s)) return true;
      const openScript = (s.match(/<script\b[^>]*>/gi) || []).length;
      const closeScript = (s.match(/<\/script>/gi) || []).length;
      if (openScript > closeScript) return true;
      const openStyle = (s.match(/<style\b[^>]*>/gi) || []).length;
      const closeStyle = (s.match(/<\/style>/gi) || []).length;
      if (openStyle > closeStyle) return true;
      return false;
    }

    const looksLikeCode =
      /^(?:\/\*|\/\/|import\s+|export\s+|const\s+|let\s+|var\s+|function\s+|async\s+function\s+|class\s+|interface\s+|type\s+|'use strict'|"use strict"|\(function|\(\s*\)\s*=>|window\.|document\.|self\.|module\.exports\b)/.test(
        s
      ) && !/^#{1,6}\s+/m.test(s.slice(0, 200));
    if (looksLikeCode) {
      const bal = DecoherenceVerifier.checkDelimiterBalance(s);
      if (!bal.ok && /未正确闭合/.test(bal.message || '')) return true;
    }

    return false;
  }

  /** 单次真实 Anthropic Claude 原生 Messages API 请求（统一经 ITransportAdapter） */
  async callAnthropicMessages(
    node: Partial<ApiNodeRuntime>,
    apiUrl: string,
    resolvedModel: string,
    messages: ChatMessage[],
    tier: TierConfigResult,
    signal: AbortSignal | null = null
  ): Promise<ModelCallResult> {
    const systemParts: string[] = [];
    const anthMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    for (const msg of messages || []) {
      const text = String(msg?.content ?? '');
      if (msg?.role === 'system') {
        if (text.trim()) systemParts.push(text.trim());
        continue;
      }
      const role: 'user' | 'assistant' = msg?.role === 'assistant' ? 'assistant' : 'user';
      if (anthMessages.length > 0 && anthMessages[anthMessages.length - 1].role === role) {
        anthMessages[anthMessages.length - 1].content += `\n\n${text}`;
      } else {
        anthMessages.push({ role, content: text || 'Continue' });
      }
    }
    if (anthMessages.length === 0 || anthMessages[0].role !== 'user') {
      anthMessages.unshift({ role: 'user', content: 'Please proceed.' });
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    };
    if (node.apiKey && node.apiKey.trim()) {
      headers['x-api-key'] = node.apiKey.trim();
    }

    const body: Record<string, unknown> = {
      model: resolvedModel,
      max_tokens: this.maxTokensPerBaton > 0 ? this.maxTokensPerBaton : 8192,
      temperature: tier.temperature,
      messages: anthMessages
    };
    if (Number.isFinite(tier?.topP)) {
      body.top_p = tier.topP;
    }
    if (systemParts.length > 0) {
      body.system = systemParts.join('\n\n');
    }

    const isNative = this.transport.isNative();

    try {
      if (isNative) {
        const res = await this.transport.request({
          url: apiUrl,
          method: 'POST',
          headers,
          body,
          connectTimeoutMs: 30000,
          readTimeoutMs: 300000,
          signal
        });
        if (!res.ok) {
          const err = new Error(`HTTP ${res.status}: ${res.text.slice(0, 180)}`) as RelayHttpError;
          err.status = res.status;
          throw err;
        }
        return RelayContinuationEngine._parseAnthropicJson(res.text);
      }

      const streamAttempts = node.supportsStreaming !== false ? [true, false] : [false];
      let lastErr: unknown = null;
      for (const useStream of streamAttempts) {
        if (signal?.aborted) throw new DOMException('用户终止任务', 'AbortError');
        const reqBody = useStream ? { ...body, stream: true } : { ...body, stream: false };
        try {
          if (!useStream) {
            const res = await this.transport.request({
              url: apiUrl,
              method: 'POST',
              headers,
              body: reqBody,
              connectTimeoutMs: 30000,
              readTimeoutMs: 180000,
              signal
            });
            if (!res.ok) {
              const err = new Error(`HTTP ${res.status}: ${res.text.slice(0, 180)}`) as RelayHttpError;
              err.status = res.status;
              throw err;
            }
            return RelayContinuationEngine._parseAnthropicJson(res.text);
          }

          let fullText = '';
          let finishReason: 'stop' | 'length' = 'stop';
          let sawSseEvent = false;
          const sseConsumer = createSseLineConsumer(payload => {
            let evt: Record<string, unknown> | null = null;
            try {
              evt = JSON.parse(payload) as Record<string, unknown>;
            } catch {
              return;
            }
            sawSseEvent = true;
            if (evt?.type === 'error' || evt?.error) {
              const rawErr = (evt.error || evt) as Record<string, unknown>;
              const errType = String(rawErr?.type || '').toLowerCase();
              const errMsg = String(rawErr?.message || errType || 'Claude SSE stream error');
              const err = new Error(`Claude SSE Error: ${errMsg}`) as RelayHttpError;
              const numStatus = Number(rawErr?.status);
              if (Number.isFinite(numStatus) && numStatus >= 400) {
                err.status = numStatus;
              } else if (errType.includes('rate_limit_error') || /rate_limit|quota|429/i.test(errMsg)) {
                err.status = 429;
              } else if (errType.includes('overloaded_error') || /overloaded/i.test(errMsg)) {
                err.status = 503;
              }
              err.isSseApiError = true;
              throw err;
            }
            const delta = evt?.delta && typeof evt.delta === 'object' ? (evt.delta as Record<string, unknown>) : null;
            if (evt?.type === 'content_block_delta' && delta?.type === 'text_delta' && typeof delta.text === 'string') {
              fullText += delta.text;
            } else if (evt?.type === 'message_delta' && delta?.stop_reason) {
              finishReason = delta.stop_reason === 'max_tokens' ? 'length' : 'stop';
            }
          });

          const res = await this.transport.requestStream({
            url: apiUrl,
            method: 'POST',
            headers,
            body: reqBody,
            connectTimeoutMs: 30000,
            readTimeoutMs: 180000,
            idleTimeoutMs: 180000,
            signal,
            onChunk: chunk => sseConsumer.push(chunk)
          });
          sseConsumer.flush();

          if (!res.ok) {
            const err = new Error(`HTTP ${res.status}: ${res.text.slice(0, 180)}`) as RelayHttpError;
            err.status = res.status;
            if ((res.status === 400 || res.status === 422) && !RelayContinuationEngine.isContextOverflowError(err)) {
              node.supportsStreaming = false;
              lastErr = err;
              continue;
            }
            throw err;
          }

          const contentType = String(res.headers['content-type'] || '').toLowerCase();
          if (!contentType.includes('text/event-stream') && !sawSseEvent) {
            return RelayContinuationEngine._parseAnthropicJson(res.text);
          }
          if (!fullText) {
            throw new Error('Claude 流式响应未返回有效文本内容');
          }
          return { text: fullText, finishReason };
        } catch (err) {
          const rErr = err as RelayHttpError;
          if (signal?.aborted) {
            throw new DOMException('用户终止任务', 'AbortError');
          }
          if (rErr?.name === 'AbortError') throw rErr;
          if (
            useStream &&
            !rErr?.status &&
            !rErr?.isSseApiError &&
            !rErr?.isTransientNetwork &&
            !(rErr instanceof TypeError)
          ) {
            node.supportsStreaming = false;
            lastErr = rErr;
            continue;
          }
          throw rErr;
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error('Claude 请求失败');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      const netErr = RelayContinuationEngine._wrapNetworkError(
        err,
        apiUrl,
        '请检查网络连接或换用支持 CORS 的代理地址'
      );
      if (netErr) throw netErr;
      throw err;
    }
  }

  /** 单次真实 API 请求（自动兼容 OpenAI 协议与 Anthropic Claude 原生 Messages 协议，支持 auto 自动探测分配模型） */
  async callOpenAiCompatible(
    node: Partial<ApiNodeRuntime>,
    messages: ChatMessage[],
    computeTier: ComputeTier | string,
    signal: AbortSignal | null = null,
    callOptions: {
      creative?: boolean;
      temperatureOverride?: number | null;
      topPOverride?: number | null;
      resolvedModelOverride?: string | null;
    } = {}
  ): Promise<ModelCallResult> {
    const apiUrl = RelayContinuationEngine.resolveEndpointUrl(node.endpoint);
    const isLocal = ShiftSchedulerPool.isLocalEndpoint(node.endpoint);
    const tier = RelayContinuationEngine.getTierConfig(computeTier, { ...callOptions, isLocal });
    let resolvedModel =
      (callOptions?.resolvedModelOverride && String(callOptions.resolvedModelOverride).trim()) ||
      (node.activeModel && String(node.activeModel).trim()) ||
      ShiftSchedulerPool.parseNodeModelList(node.model)[0] ||
      node.model ||
      'auto';

    if (!resolvedModel || resolvedModel.toLowerCase() === 'auto') {
      if (node._autoDetectedModel) {
        resolvedModel = node._autoDetectedModel;
      } else {
        try {
          const detected = await RelayContinuationEngine.fetchAvailableModels(
            node.endpoint || '',
            node.apiKey || '',
            signal,
            this.transport
          );
          if (detected.length > 0) {
            resolvedModel = detected[0];
            node._autoDetectedModel = resolvedModel;
            if (!node.model || node.model.trim().toLowerCase() === 'auto') {
              node.model = resolvedModel;
            }
          } else {
            resolvedModel = isLocal
              ? 'default'
              : ApiBatchImporter.inferLightModel(node.endpoint || '', 'gpt-4o-mini');
          }
        } catch {
          resolvedModel = isLocal
            ? 'default'
            : ApiBatchImporter.inferLightModel(node.endpoint || '', 'gpt-4o-mini');
        }
      }
    }

    if (RelayContinuationEngine.isAnthropicMessagesEndpoint(apiUrl)) {
      return await this.callAnthropicMessages(node, apiUrl, resolvedModel, messages, tier, signal);
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (node.apiKey && node.apiKey.trim()) {
      headers['Authorization'] = `Bearer ${node.apiKey.trim()}`;
    }

    const basePayload: Record<string, unknown> = {
      model: resolvedModel,
      messages,
      temperature: tier.temperature
    };
    if (Number.isFinite(tier?.topP)) {
      basePayload.top_p = tier.topP;
    }
    if (this.maxTokensPerBaton > 0) {
      basePayload.max_tokens = this.maxTokensPerBaton;
    }

    const payloads: Array<Record<string, unknown>> =
      !isLocal && node.supportsReasoningEffort !== false
        ? [{ ...basePayload, reasoning_effort: tier.reasoningEffort }, basePayload]
        : [basePayload];

    const isNative = this.transport.isNative();

    let lastErr: unknown = null;
    let droppedReasoningEffort = false;
    for (const body of payloads) {
      try {
        if (isNative) {
          const res = await this.transport.request({
            url: apiUrl,
            method: 'POST',
            headers,
            body,
            connectTimeoutMs: 30000,
            readTimeoutMs: 300000,
            signal
          });
          if (!res.ok) {
            const err = new Error(`HTTP ${res.status}: ${res.text.slice(0, 180)}`) as RelayHttpError;
            err.status = res.status;
            if (
              (res.status === 400 || res.status === 422) &&
              body.reasoning_effort &&
              !RelayContinuationEngine.isContextOverflowError(err)
            ) {
              droppedReasoningEffort = true;
              lastErr = err;
              continue;
            }
            throw err;
          }
          const parsed = RelayContinuationEngine._parseOpenAiJson(res.text);
          if (droppedReasoningEffort) {
            node.supportsReasoningEffort = false;
          }
          return parsed;
        }

        const streamAttempts = node.supportsStreaming !== false ? [true, false] : [false];
        let retryNextPayload = false;
        for (const useStream of streamAttempts) {
          if (signal?.aborted) throw new DOMException('用户终止任务', 'AbortError');
          const reqBody = useStream ? { ...body, stream: true } : { ...body, stream: false };
          try {
            if (!useStream) {
              const res = await this.transport.request({
                url: apiUrl,
                method: 'POST',
                headers,
                body: reqBody,
                connectTimeoutMs: 30000,
                readTimeoutMs: 180000,
                signal
              });
              if (!res.ok) {
                const err = new Error(`HTTP ${res.status}: ${res.text.slice(0, 180)}`) as RelayHttpError;
                err.status = res.status;
                const isOverflow = RelayContinuationEngine.isContextOverflowError(err);
                if ((res.status === 400 || res.status === 422) && body.reasoning_effort && !isOverflow) {
                  droppedReasoningEffort = true;
                  lastErr = err;
                  retryNextPayload = true;
                  break;
                }
                throw err;
              }
              const parsed = RelayContinuationEngine._parseOpenAiJson(res.text);
              if (droppedReasoningEffort) {
                node.supportsReasoningEffort = false;
              }
              return parsed;
            }

            let fullText = '';
            let finishReason: 'stop' | 'length' = 'stop';
            let sawSseEvent = false;
            const sseConsumer = createSseLineConsumer(payload => {
              let evt: Record<string, unknown> | null = null;
              try {
                evt = JSON.parse(payload) as Record<string, unknown>;
              } catch {
                return;
              }
              sawSseEvent = true;
              if (evt?.error) {
                const rawErr = evt.error;
                const errObj = rawErr && typeof rawErr === 'object' ? (rawErr as Record<string, unknown>) : null;
                const errMsg =
                  typeof rawErr === 'string'
                    ? rawErr
                    : String(errObj?.message || errObj?.type || errObj?.code || 'SSE stream error');
                const err = new Error(`SSE Error: ${errMsg}`) as RelayHttpError;
                const codeStr = String(errObj?.code || errObj?.type || errMsg).toLowerCase();
                const numStatus = Number(errObj?.status || errObj?.code);
                if (Number.isFinite(numStatus) && numStatus >= 400) {
                  err.status = numStatus;
                } else if (/rate_limit|quota|429/.test(codeStr)) {
                  err.status = 429;
                }
                err.isSseApiError = true;
                throw err;
              }
              const choices = Array.isArray(evt?.choices) ? (evt.choices as Array<Record<string, unknown>>) : [];
              const choice = choices[0];
              if (!choice) return;
              const delta = choice.delta && typeof choice.delta === 'object' ? (choice.delta as Record<string, unknown>) : null;
              const message =
                choice.message && typeof choice.message === 'object' ? (choice.message as Record<string, unknown>) : null;
              if (typeof delta?.content === 'string') fullText += delta.content;
              else if (typeof message?.content === 'string') fullText += message.content;
              if (choice.finish_reason) {
                finishReason = /^(?:length|max_tokens)$/i.test(String(choice.finish_reason || '')) ? 'length' : 'stop';
              }
            });

            const res = await this.transport.requestStream({
              url: apiUrl,
              method: 'POST',
              headers,
              body: reqBody,
              connectTimeoutMs: 30000,
              readTimeoutMs: 180000,
              idleTimeoutMs: 180000,
              signal,
              onChunk: chunk => sseConsumer.push(chunk)
            });
            sseConsumer.flush();

            if (!res.ok) {
              const err = new Error(`HTTP ${res.status}: ${res.text.slice(0, 180)}`) as RelayHttpError;
              err.status = res.status;
              const isOverflow = RelayContinuationEngine.isContextOverflowError(err);
              if ((res.status === 400 || res.status === 422) && body.reasoning_effort && !isOverflow) {
                droppedReasoningEffort = true;
                lastErr = err;
                retryNextPayload = true;
                break;
              }
              if ((res.status === 400 || res.status === 422) && !isOverflow) {
                node.supportsStreaming = false;
                lastErr = err;
                continue;
              }
              throw err;
            }

            const contentType = String(res.headers['content-type'] || '').toLowerCase();
            let parsed: ModelCallResult;
            if (!contentType.includes('text/event-stream') && !sawSseEvent) {
              parsed = RelayContinuationEngine._parseOpenAiJson(res.text);
            } else {
              if (!fullText) {
                throw new Error('流式响应未返回有效文本内容');
              }
              parsed = { text: fullText, finishReason };
            }
            if (droppedReasoningEffort) {
              node.supportsReasoningEffort = false;
            }
            return parsed;
          } catch (streamErr) {
            const sErr = streamErr as RelayHttpError;
            if (signal?.aborted) {
              throw new DOMException('用户终止任务', 'AbortError');
            }
            if (sErr?.name === 'AbortError') throw sErr;
            if (
              useStream &&
              !sErr?.status &&
              !sErr?.isSseApiError &&
              !sErr?.isTransientNetwork &&
              !(sErr instanceof TypeError)
            ) {
              node.supportsStreaming = false;
              lastErr = sErr;
              continue;
            }
            throw sErr;
          }
        }
        if (retryNextPayload) continue;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') throw err;
        const netErr = RelayContinuationEngine._wrapNetworkError(
          err,
          apiUrl,
          '可能是目标接口不支持浏览器前端 CORS 跨域或网络瞬时中断'
        );
        if (netErr) {
          lastErr = netErr;
          throw netErr;
        }
        lastErr = err;
        throw err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('OpenAI 兼容接口调用失败');
  }

  /** 识别上下文窗口溢出错误（兼容本机 llama.cpp / Ollama 与云端各厂商报错文案） */
  static isContextOverflowError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err || '');
    return /context is full|context length|maximum context|too many tokens|n_ctx|prompt is too long|context_length_exceeded|exceeds the context|token limit/i.test(
      msg
    );
  }

  /** 上下文溢出时按比例裁剪消息中的超长参考/前置上下文，保留首尾核心指令 */
  static shrinkMessagesForRetry(messages: ChatMessage[], ratio = 0.55): ChatMessage[] {
    const safeRatio = Math.max(0.25, Math.min(0.85, Number(ratio) || 0.55));
    const trimBlock = (text: string, targetLen: number): string => {
      const s = String(text || '');
      if (s.length <= targetLen) return s;
      const headLen = Math.max(240, Math.floor(targetLen * 0.62));
      const tailLen = Math.max(160, targetLen - headLen - 40);
      return `${s.slice(0, headLen)}\n\n...（为适配模型上下文窗口，中间次要内容已自动精简）...\n\n${s.slice(-tailLen)}`;
    };

    return (Array.isArray(messages) ? messages : []).map(msg => {
      const content = String(msg?.content ?? '');
      if (msg?.role === 'system') {
        return content.length > 2600
          ? { ...msg, content: trimBlock(content, Math.max(1200, Math.floor(content.length * safeRatio))) }
          : msg;
      }
      if (msg?.role === 'assistant') {
        const cap = Math.max(400, Math.floor(content.length * safeRatio));
        return content.length > cap ? { ...msg, content: content.slice(-cap) } : msg;
      }
      if (msg?.role === 'user') {
        const targetLen = Math.max(700, Math.floor(content.length * safeRatio));
        return content.length > targetLen ? { ...msg, content: trimBlock(content, targetLen) } : msg;
      }
      return msg;
    });
  }

  /** 剥离推理小模型输出的 <think>...</think> 或未闭合 <think> 思考片段 */
  static stripThinkingTags(text: string): string {
    let s = String(text || '');
    if (!/<think\b/i.test(s)) return s;
    s = s.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '');
    s = s.replace(/<think\b[^>]*>[\s\S]*$/gi, '');
    return s.trim();
  }

  /** 检测文本中是否存在未闭合的 <patch> 标签或未闭合的 SEARCH/REPLACE 块 */
  static hasUnclosedPatchBlock(text: string): boolean {
    const src = String(text || '');
    const openTags = (src.match(/<patch\b[^>]*>/gi) || []).length;
    const closeTags = (src.match(/<\/patch>/gi) || []).length;
    if (openTags > closeTags) return true;
    if (/<patch\b[^>]*$/i.test(src.trimEnd())) return true;

    const lines = src.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    let blockMode: null | 'search' | 'replace' = null;
    for (const line of lines) {
      const trimmed = line.trim();
      if (blockMode === 'search') {
        if (/^={5,}\s*$/.test(trimmed)) blockMode = 'replace';
      } else if (blockMode === 'replace') {
        if (/^>{5,}\s*(?:REPLACE|NEW|UPDATED)?(?:\s.*)?$/i.test(trimmed)) blockMode = null;
      } else if (/^<{5,}\s*(?:SEARCH|ORIGINAL|OLD|FIND)?(?:\s.*)?$/i.test(trimmed)) {
        blockMode = 'search';
      }
    }
    return blockMode !== null;
  }

  /** 执行带接力防截断协议的调用，支持 text / json / review_patch 三种输出模式 */
  async executeWithRelay(params: RelayRunParams): Promise<RelayRunResult> {
    const {
      taskLabel,
      role,
      computeTier,
      systemPrompt,
      userPrompt,
      outputMode = null,
      expectJson = false,
      creative = false,
      temperatureOverride = null,
      topPOverride = null,
      maxRelayBatons = 6,
      signal = null,
      acquireOptions = {},
      simulationHandler = null,
      onBatonProgress = null
    } = params;

    const resolvedMode =
      outputMode === 'json' || outputMode === 'review_patch' || outputMode === 'text'
        ? outputMode
        : expectJson
        ? 'json'
        : 'text';
    const isJsonOnly = resolvedMode === 'json';
    const isReviewPatch = resolvedMode === 'review_patch';

    let relayProtocolNote = '';
    if (isJsonOnly) {
      relayProtocolNote = '\n【输出规范】：请严格只输出合法 JSON，禁止包含 Markdown 代码块围栏或多余解释。';
    } else if (isReviewPatch) {
      relayProtocolNote = `\n【混合审查与补丁输出协议】：
1. 先输出轻量元数据 JSON，随后在 JSON 外部紧跟标准 <patch taskId="..." reason="...">...</patch> 块（块内放标准 SEARCH/REPLACE 块）。
2. 全部 JSON 与所有 <patch> 块彻底输出完成后，必须在末尾新行单独输出完工符号：${this.doneSymbol}
3. 如果你感觉即将触发 Token 上限或尚有未写完的补丁，请在安全位置停止并在最末尾输出接力符号：${this.contSymbol}，下一棒将从断点无缝接续。`;
    } else {
      relayProtocolNote = `\n【超长上下文接力符号协议（反缩水铁律）】：
1. 严禁为了在一轮内写完而偷懒缩水、删减功能、简化实现或使用 "// TODO" / "此处省略" 占位！你拥有多棒无损接力能力，请放心把代码与内容写足、写细、写完整。
2. 当输出较长或即将触及单次输出上限时，请在安全的换行处暂停并在末尾新行输出接力符号：${this.contSymbol}（下一棒将自动删除该符号并无缝续写剩余部分）。
3. 只有在全部功能、细节与收尾都彻底写透且达到最后一行时，才在末尾新行单独输出完工符号：${this.doneSymbol}。`;
    }

    const fullSystemPrompt = (systemPrompt || '') + relayProtocolNote;
    const baseMessages: ChatMessage[] = [
      { role: 'system', content: fullSystemPrompt },
      { role: 'user', content: userPrompt }
    ];

    let accumulated = '';
    let lastNodeId: string | null = null;
    const relayTrace: RelayBatonTraceEntry[] = [];
    const nodesUsed: RelayNodeTraceEntry[] = [];
    const maxRounds = isJsonOnly ? Math.min(6, Math.max(2, maxRelayBatons)) : Math.max(1, maxRelayBatons);
    let effectiveMaxRounds = maxRounds;
    const hardMaxRounds = isJsonOnly ? Math.max(maxRounds, 8) : Math.max(maxRounds, 20);
    const tryAutoExtendBatons = (reasonLabel: string): boolean => {
      if (!this.autoExtendBatons || effectiveMaxRounds >= hardMaxRounds) return false;
      effectiveMaxRounds = Math.min(hardMaxRounds, effectiveMaxRounds + 2);
      this.onLog(
        'relay',
        `🧩 [${taskLabel}] ${reasonLabel}，已自动延长分段接力上限至 ${effectiveMaxRounds} 棒继续无缝续写...`
      );
      return true;
    };
    let rateLimitRetries = 0;
    const maxRateLimitRetries = 3;
    let transientRetries = 0;
    const maxTransientRetries = 4;
    let contextOverflowRetries = 0;
    const maxContextOverflowRetries = 2;
    let jsonMalformedRetries = 0;
    let retryMessagesOverride: ChatMessage[] | null = null;
    let jsonRepairHint = '';

    for (let baton = 1; baton <= effectiveMaxRounds; baton++) {
      if (signal?.aborted) throw new DOMException('用户终止任务', 'AbortError');

      const node = await this.pool.acquireNode(role, computeTier, baton > 1 ? lastNodeId : null, {
        ...acquireOptions,
        signal
      });
      lastNodeId = node.id;
      const activeModelId = node.activeModel || ShiftSchedulerPool.parseNodeModelList(node.model)[0] || node.model;

      onBatonProgress?.({ baton, maxRounds: effectiveMaxRounds, node, status: baton > 1 ? 'relaying' : 'running' });

      let messages: ChatMessage[] = retryMessagesOverride ? retryMessagesOverride : [...baseMessages];
      if (!retryMessagesOverride) {
        if (jsonRepairHint && baton === 1) {
          messages = [baseMessages[0], { role: 'user', content: `${baseMessages[1].content}\n\n${jsonRepairHint}` }];
        } else if (baton > 1) {
          if (isJsonOnly) {
            const tailPreview = accumulated.slice(-1800);
            messages.push(
              { role: 'assistant', content: tailPreview },
              {
                role: 'user',
                content: `【JSON 接力续写 · 第 ${baton}/${effectiveMaxRounds} 棒】上一棒输出因长度上限中断。请紧接着上述末尾最后一个字符无缝继续输出剩余 JSON 内容直至彻底闭合，严禁重复已输出字段、严禁添加 Markdown 代码块标记或解释文字。`
              }
            );
          } else if (isReviewPatch) {
            const accLines = accumulated.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
            const tailAnchor = accLines.slice(-40).join('\n');
            const compactPrev =
              accLines.length > 70
                ? `${accLines.slice(0, 15).join('\n')}\n/* ...前文已累计输出 ${accLines.length} 行，此处保留末尾接缝锚点... */\n${tailAnchor}`
                : accumulated;

            messages.push(
              { role: 'assistant', content: compactPrev },
              {
                role: 'user',
                content: `【审查与补丁接力续写 · 第 ${baton}/${effectiveMaxRounds} 棒】上一棒在输出元数据或 <patch> 块时中断。请紧接着上述末尾精确断点无缝继续输出剩余内容直至所有 <patch> 与 SEARCH/REPLACE 块完整闭合，严禁重复已输出内容！全部完成后在末尾新行输出 ${this.doneSymbol}。`
              }
            );
          } else {
            const accLines = accumulated.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
            const tailAnchor = accLines.slice(-35).join('\n');
            const compactPrev =
              accLines.length > 60
                ? `${accLines.slice(0, 12).join('\n')}\n/* ...前文已累计完成 ${accLines.length} 行，此处保留末尾接缝锚点... */\n${tailAnchor}`
                : accumulated;

            messages.push(
              { role: 'assistant', content: compactPrev },
              {
                role: 'user',
                content: `【接力续写 · 第 ${baton}/${effectiveMaxRounds} 棒】上一棒 API 在末尾留下了接力符号 ${this.contSymbol}，系统现已删除该符号。请紧接着上述末尾最后一行（精确断点处）无缝继续往下写，严禁重复已写代码、严禁省略折叠！如果写完请输出 ${this.doneSymbol}，若仍快到上限请再次输出 ${this.contSymbol} 交接给下一棒。`
              }
            );
          }
        }
      }
      retryMessagesOverride = null;

      let rawText = '';
      let finishReason: 'stop' | 'length' = 'stop';
      try {
        if (typeof simulationHandler === 'function') {
          const simRes = await simulationHandler({
            baton,
            node,
            messages,
            contSymbol: this.contSymbol,
            doneSymbol: this.doneSymbol
          });
          rawText = simRes.text;
          finishReason = simRes.finishReason === 'length' ? 'length' : 'stop';
        } else {
          const res = await this.callOpenAiCompatible(node, messages, computeTier, signal, {
            creative: Boolean(creative) && !isJsonOnly && !isReviewPatch,
            temperatureOverride,
            topPOverride,
            resolvedModelOverride: activeModelId
          });
          rawText = res.text;
          finishReason = res.finishReason;
        }
        this.pool.releaseNode(node.id, { charsGenerated: rawText.length, hitRateLimit: false });
      } catch (err) {
        const rErr = err as RelayHttpError;
        const is429 = rErr?.status === 429 || /rate limit|quota|429/i.test(rErr?.message || '');
        this.pool.releaseNode(node.id, { hitRateLimit: is429, error: true });
        if (rErr?.name === 'AbortError') throw rErr;

        if (RelayContinuationEngine.isContextOverflowError(rErr) && contextOverflowRetries < maxContextOverflowRetries) {
          contextOverflowRetries++;
          const shrinkRatio = contextOverflowRetries === 1 ? 0.55 : 0.32;
          const nextCap = contextOverflowRetries === 1 ? 3000 : 1800;
          this.dynamicReadLimitCap = this.dynamicReadLimitCap > 0 ? Math.min(this.dynamicReadLimitCap, nextCap) : nextCap;
          retryMessagesOverride = RelayContinuationEngine.shrinkMessagesForRetry(messages, shrinkRatio);
          this.onLog(
            'relay',
            `📉 [${taskLabel}] 成员 ${node.name} 触发上下文上限溢出，已自动降维至 ${Math.round(shrinkRatio * 100)}%（直读上限收紧至 ${this.dynamicReadLimitCap} 字）并重试 (${contextOverflowRetries}/${maxContextOverflowRetries})`
          );
          this.onContextOverflow?.({ node, attempt: contextOverflowRetries, cap: this.dynamicReadLimitCap });
          baton--;
          continue;
        }

        if (is429 && rateLimitRetries < maxRateLimitRetries) {
          rateLimitRetries++;
          const backoffMs = 1000 * Math.pow(2, rateLimitRetries - 1);
          this.onLog(
            'shift',
            `⚠️ [${taskLabel}] 成员 ${node.name} 触发 429 限流，退避 ${backoffMs / 1000}s 后换人重试 (${rateLimitRetries}/${maxRateLimitRetries})`
          );
          await ShiftSchedulerPool._sleepAbortable(backoffMs, signal);
          baton--;
          continue;
        }
        if (is429) {
          throw new Error(
            `全池多次触发 429 限流/配额耗尽（已重试 ${maxRateLimitRetries} 次仍失败），已自动熔断：${rErr?.message || ''}`
          );
        }

        const isTransientHttp = [408, 502, 503, 504, 522, 524].includes(Number(rErr?.status));
        const isOffline = !this.transport.isOnline();
        if ((isTransientHttp || rErr?.isTransientNetwork || isOffline) && transientRetries < maxTransientRetries) {
          transientRetries++;
          if (!this.transport.isOnline()) {
            this.onLog(
              'shift',
              `📡 [${taskLabel}] 检测到网络断开，已挂起等待网络恢复后自动续跑 (${transientRetries}/${maxTransientRetries})...`
            );
            await this.transport.waitForOnline(signal);
            this.onLog('shift', `✅ [${taskLabel}] 网络已恢复，正在自动重连继续执行当前棒...`);
          } else {
            const backoffMs = 2000 * Math.pow(2, transientRetries - 1);
            this.onLog(
              'shift',
              `🔄 [${taskLabel}] 遭遇临时网络/网关异常 (${rErr?.status || 'network'})，退避 ${backoffMs / 1000}s 后自动重连 (${transientRetries}/${maxTransientRetries})`
            );
            await ShiftSchedulerPool._sleepAbortable(backoffMs, signal);
          }
          baton--;
          continue;
        }
        throw rErr;
      }

      nodesUsed.push({
        baton,
        nodeId: node.id,
        nodeName: node.name,
        model: activeModelId,
        endpointHost: ShiftSchedulerPool.extractEndpointHost(node.endpoint),
        shift: node.shiftIndex
      });

      const hitLengthCap = finishReason === 'length';
      let visibleText = String(rawText || '').replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '');
      if (!hitLengthCap) {
        visibleText = visibleText.replace(/<think\b[^>]*>[\s\S]*$/gi, '');
      }
      const hasContSymbol = !isJsonOnly && visibleText.includes(this.contSymbol);
      const hasDoneSymbol = !isJsonOnly && visibleText.includes(this.doneSymbol);

      let cleanedPiece = isJsonOnly
        ? visibleText
        : visibleText.replaceAll(this.contSymbol, '').replaceAll(this.doneSymbol, '');

      if (baton > 1) {
        cleanedPiece = cleanedPiece
          .replace(/^\s*```(?:json|javascript|js|html|css|ts|python|md|markdown|txt|[a-zA-Z0-9_-]*)?\r?\n/i, '')
          .replace(/\r?\n```\s*$/, '');
      }

      const canContinueMore = baton < effectiveMaxRounds || (this.autoExtendBatons && effectiveMaxRounds < hardMaxRounds);
      if (resolvedMode === 'text' && hitLengthCap && !hasContSymbol && !hasDoneSymbol && canContinueMore) {
        const pieceLines = cleanedPiece.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
        if (pieceLines.length > 6) {
          const trimCount = cleanedPiece.endsWith('\n') ? 1 : 2;
          cleanedPiece = pieceLines.slice(0, pieceLines.length - trimCount).join('\n') + '\n';
        }
      }
      accumulated = this.stitchChunks(accumulated, cleanedPiece);

      relayTrace.push({
        baton,
        nodeName: node.name,
        model: activeModelId,
        shiftIndex: node.shiftIndex,
        chars: cleanedPiece.length,
        detectedContSymbol: hasContSymbol,
        detectedDoneSymbol: hasDoneSymbol,
        hitLengthCap,
        tailPreview: cleanedPiece.trimEnd().slice(-90)
      });

      if (isJsonOnly) {
        try {
          RelayContinuationEngine.parseJsonSafe(accumulated);
          break;
        } catch {
          const strippedForCheck = RelayContinuationEngine.stripOuterCodeFence(
            RelayContinuationEngine.stripThinkingTags(accumulated),
            true
          );
          const bal = DecoherenceVerifier.checkDelimiterBalance(strippedForCheck);
          const isUnclosedJson = hitLengthCap || (!bal.ok && /未正确闭合/.test(bal.message || ''));

          if (isUnclosedJson) {
            if (baton >= effectiveMaxRounds) {
              tryAutoExtendBatons('JSON 尚未闭合');
            }
            if (baton < effectiveMaxRounds) {
              this.onLog(
                'relay',
                `🔁 [${taskLabel}] 第 ${baton} 棒 JSON 尚未闭合（${hitLengthCap ? '触及长度上限' : '疑似提前截断'}），正在自动接力续写 (${baton}/${effectiveMaxRounds})...`
              );
              continue;
            }
            break;
          }

          if (jsonMalformedRetries < 1) {
            jsonMalformedRetries++;
            accumulated = '';
            relayTrace.length = 0;
            nodesUsed.length = 0;
            jsonRepairHint =
              '【格式纠偏】：你刚才的输出不是合法 JSON。请严禁输出任何思考过程、解释或 Markdown 围栏，仅返回一个严格合法、双引号键名且无多余尾逗号的 JSON 对象。';
            this.onLog('relay', `⚠️ [${taskLabel}] 模型已正常结束但返回畸形 JSON，正在清空并附带格式纠偏提示重试 1 次...`);
            baton = 0;
            continue;
          }
          break;
        }
      }

      if (isReviewPatch) {
        const hasUnclosedPatch = RelayContinuationEngine.hasUnclosedPatchBlock(accumulated);
        let hasBrokenReviewMeta = false;
        if (!hasUnclosedPatch) {
          try {
            RelayContinuationEngine.parseReviewResponse(accumulated);
          } catch {
            hasBrokenReviewMeta = true;
          }
        }
        if (hasDoneSymbol && !hasUnclosedPatch && !hasBrokenReviewMeta) {
          if (baton > 1) {
            this.onLog(
              'relay',
              `🏁 [${taskLabel}] 第 ${baton} 棒 (${node.name} · 第${node.shiftIndex}班) 检测到完工符号 ${this.doneSymbol}，补丁接力彻底完工！`
            );
          }
          break;
        }
        if (hitLengthCap || hasUnclosedPatch || hasBrokenReviewMeta || hasContSymbol) {
          if (baton >= effectiveMaxRounds) {
            tryAutoExtendBatons('补丁输出尚未闭合');
          }
          if (baton < effectiveMaxRounds) {
            const reasonTxt = hasUnclosedPatch
              ? '检测到未闭合的 <patch> 或 SEARCH/REPLACE 块'
              : hasBrokenReviewMeta
              ? '检测到审查元数据 JSON 尚未闭合'
              : hasContSymbol
              ? `检测到接力符号 ${this.contSymbol}`
              : '触发 Token 长度上限截断';
            this.onLog(
              'relay',
              `🔁 [${taskLabel}] 第 ${baton} 棒 (${node.name} · 第${node.shiftIndex}班) ${reasonTxt} ➔ 正在自动接力续写 (${baton}/${effectiveMaxRounds})...`
            );
            onBatonProgress?.({ baton, maxRounds: effectiveMaxRounds, node, status: 'handoff' });
            continue;
          }
        }
        break;
      }

      if (hasDoneSymbol) {
        if (baton > 1) {
          this.onLog(
            'relay',
            `🏁 [${taskLabel}] 第 ${baton} 棒 (${node.name} · 第${node.shiftIndex}班) 检测到完工符号 ${this.doneSymbol}，接力彻底完工！`
          );
        }
        break;
      }

      const hasImplicitTruncation = !hasDoneSymbol && RelayContinuationEngine.looksTruncated(accumulated);

      if (hasContSymbol || hitLengthCap || hasImplicitTruncation) {
        if (baton >= effectiveMaxRounds) {
          tryAutoExtendBatons('检测到内容仍在续写或未闭合');
        }
        if (baton < effectiveMaxRounds) {
          const estPct = Math.min(92, Math.max(45, Math.round((baton / (baton + 0.6)) * 100)));
          const reasonTxt = hasContSymbol
            ? `(${estPct}% 触发接力符号 ${this.contSymbol}，已自动删除符号)`
            : hitLengthCap
            ? `(${estPct}% 触发 Token 上限截断)`
            : `(${estPct}% 检测到未闭合截断，自动触发续写)`;
          this.onLog(
            'relay',
            `🔁 [${taskLabel}] 第 ${baton} 棒 (${node.name} · 第${node.shiftIndex}班) ${reasonTxt} ➔ 正在交棒给下一位值班成员无缝续写...`
          );
          onBatonProgress?.({ baton, maxRounds: effectiveMaxRounds, node, status: 'handoff', estPct });
          continue;
        }
      }

      break;
    }

    const noThink = RelayContinuationEngine.stripThinkingTags(accumulated);
    const finalClean = RelayContinuationEngine.stripOuterCodeFence(noThink, isJsonOnly);
    return {
      content: finalClean,
      batonsUsed: relayTrace.length,
      relayTrace,
      nodesUsed
    };
  }

  static stripOuterCodeFence(text: string, isJson = false): string {
    return stripOuterCodeFence(text, isJson);
  }

  /** 容错提取模型返回的 JSON 对象或数组（委托同构解析器） */
  static parseJsonSafe(rawText: string): unknown {
    return parseJsonLoose(rawText);
  }

  /** 混合响应解析器：提取 JSON 外部的 <patch taskId="..." reason="..."> 块并归并至元数据 JSON，向后兼容内嵌补丁 */
  static parseReviewResponse(rawText: string): Record<string, unknown> {
    const source = this.stripThinkingTags(rawText);
    const externalPatches: Array<{ taskId: string; reason: string; patchBody: string }> = [];
    const patchTagRe = /<patch\b([^>]*)>([\s\S]*?)<\/patch>/gi;

    const metaText = source.replace(patchTagRe, (_full: string, rawAttrs: string, rawBody: string) => {
      const getAttr = (name: string): string => {
        const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
        const m = String(rawAttrs || '').match(re);
        return m ? (m[1] ?? m[2] ?? '').trim() : '';
      };
      const taskId = getAttr('taskId') || getAttr('filePath') || getAttr('file');
      const reason = getAttr('reason') || getAttr('fixNote') || '';
      const patchBody = String(rawBody || '').replace(/^\r?\n/, '').replace(/\r?\n[ \t]*$/, '');
      if (taskId && patchBody.trim()) {
        externalPatches.push({ taskId, reason, patchBody });
      }
      return '';
    });

    let parsed: Record<string, unknown> | null = null;
    try {
      const rawParsed = this.parseJsonSafe(metaText);
      if (rawParsed && typeof rawParsed === 'object' && !Array.isArray(rawParsed)) {
        parsed = rawParsed as Record<string, unknown>;
      } else {
        throw new Error('审查响应不是 JSON 对象');
      }
    } catch (err) {
      if (externalPatches.length === 0) throw err;
      parsed = { accepted: false, approved: false, summary: '已提取外部精准补丁', reworkOrders: [] };
    }

    if (externalPatches.length === 0 || !parsed) {
      return parsed || {};
    }

    const grouped = new Map<string, { taskId: string; reasons: string[]; patches: string[] }>();
    for (const ep of externalPatches) {
      if (!grouped.has(ep.taskId)) {
        grouped.set(ep.taskId, { taskId: ep.taskId, reasons: [], patches: [] });
      }
      const entry = grouped.get(ep.taskId)!;
      if (ep.reason && !entry.reasons.includes(ep.reason)) entry.reasons.push(ep.reason);
      entry.patches.push(ep.patchBody);
    }

    const mergePatchBody = (existing: unknown, incoming: string): string => {
      const a = String(existing || '').trim();
      const b = String(incoming || '').trim();
      if (!a) return b;
      if (!b || a.includes(b)) return a;
      return `${a}\n\n${b}`;
    };

    if (Array.isArray(parsed.taskReviews)) {
      const reviews = parsed.taskReviews as Array<Record<string, unknown>>;
      for (const entry of grouped.values()) {
        const combinedPatch = entry.patches.join('\n\n');
        const combinedReason = entry.reasons.join('；');
        const existing = reviews.find(r => r && r.taskId === entry.taskId);
        if (existing) {
          existing.pass = false;
          existing.searchReplacePatch = mergePatchBody(existing.searchReplacePatch, combinedPatch);
          if (!existing.fixNote && combinedReason) existing.fixNote = combinedReason;
        } else {
          reviews.push({
            taskId: entry.taskId,
            pass: false,
            fixNote: combinedReason || '按外部精准补丁修正',
            searchReplacePatch: combinedPatch
          });
        }
      }
      parsed.approved = false;
      return parsed;
    }

    if (!Array.isArray(parsed.reworkOrders)) {
      parsed.reworkOrders = [];
    }
    const orders = parsed.reworkOrders as Array<Record<string, unknown>>;
    for (const entry of grouped.values()) {
      const combinedPatch = entry.patches.join('\n\n');
      const combinedReason = entry.reasons.join('；');
      const existing = orders.find(o => o && o.taskId === entry.taskId);
      if (existing) {
        existing.searchReplacePatch = mergePatchBody(existing.searchReplacePatch, combinedPatch);
        if (!existing.reason && combinedReason) existing.reason = combinedReason;
      } else {
        orders.push({
          taskId: entry.taskId,
          reason: combinedReason || '按外部精准补丁修正',
          searchReplacePatch: combinedPatch
        });
      }
    }
    if ('accepted' in parsed) {
      parsed.accepted = false;
    }
    return parsed;
  }
}

/* ----------------------------------------------------------------------------
 * 7. ConsensusDebateEngine（无记忆异构评审团 × 产品经理 × 甲方拍板共识辩论引擎）
 * ---------------------------------------------------------------------------- */

/** 无记忆异构评审团 × 产品经理 × 甲方拍板共识辩论引擎 */
export class ConsensusDebateEngine {
  static createLedger(params: {
    stage?: 'blueprint' | 'final_qa';
    mode?: 'co_create' | 'critique_only' | string;
    redlines?: string[];
    maxRounds?: number;
    redWhiteFace?: boolean;
  } = {}): DebateLedgerData {
    const {
      stage = 'blueprint',
      mode = 'critique_only',
      redlines = [],
      maxRounds = 2,
      redWhiteFace = false
    } = params;
    const safeMode: 'co_create' | 'critique_only' = mode === 'co_create' ? 'co_create' : 'critique_only';
    const cleanRedlines = Array.isArray(redlines)
      ? Array.from(new Set(redlines.map(r => String(r || '').trim()).filter(Boolean)))
      : [];
    return {
      id: `debate_${stage}_${Date.now()}`,
      stage,
      mode: safeMode,
      redlines: cleanRedlines,
      preservedStrengths: [],
      redWhiteFaceEnabled: Boolean(redWhiteFace),
      round: 0,
      maxRounds: Math.max(1, Math.min(3, Number(maxRounds) || 2)),
      items: [],
      consultations: [],
      userApprovalRecords: [],
      skippedByUser: false,
      consensusDirective: '',
      reviewerNode: '',
      pmNode: ''
    };
  }

  /** 将已达成共识的采纳项、红脸正向锁定资产与甲方红线浓缩为纯执行指令（丢弃中间反驳、争议与拍板问答记录） */
  static buildConsensusDirective(ledger: DebateLedgerData | null | undefined): string {
    const adopted = (ledger?.items || []).filter(item => item && item.finalStatus === 'consensus_adopt');
    const redlines = Array.isArray(ledger?.redlines) ? ledger.redlines.filter(Boolean) : [];
    const preserved = Array.isArray(ledger?.preservedStrengths) ? ledger.preservedStrengths.filter(Boolean) : [];
    if (adopted.length === 0 && redlines.length === 0 && preserved.length === 0) return '';

    const sections: string[] = [];
    if (preserved.length > 0) {
      sections.push(
        `【红脸正向锁定资产（已达标，修改时请原样保留严禁破坏）】：\n${preserved.map((p, i) => `${i + 1}. ${p}`).join('\n')}`
      );
    }
    if (redlines.length > 0) {
      sections.push(
        `【甲方核心红线与附加设定（必须无条件遵守）】：\n${redlines.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
      );
    }
    if (adopted.length > 0) {
      const lines = adopted.map((item, idx) => {
        const target = item.targetFile ? `[目标: ${item.targetFile}] ` : '';
        const cat = item.category ? `(${item.category}) ` : '';
        return `${idx + 1}. ${cat}${target}${item.proposal}`;
      });
      sections.push(`【共识执行指令单（仅执行以下已拍板条目）】：\n${lines.join('\n')}`);
    }
    return sections.join('\n\n');
  }

  /** 监听 AbortSignal 的安全甲方拍板门控等待，透传多轮答疑协商回调 consult(question, target) */
  static waitForUserApproval(
    ledger: DebateLedgerData,
    onRequestUserApproval: (
      ledger: DebateLedgerData,
      ctx: {
        signal: AbortSignal | null;
        consult: ((question: string, target?: string, consultLang?: string) => Promise<Record<string, unknown>>) | null;
      }
    ) => Promise<UserApprovalDecision> | UserApprovalDecision,
    context:
      | {
          signal?: AbortSignal | null;
          consult?: ((question: string, target?: string, consultLang?: string) => Promise<Record<string, unknown>>) | null;
        }
      | AbortSignal = {}
  ): Promise<UserApprovalDecision> {
    const signal = context instanceof AbortSignal ? context : context?.signal || null;
    const consult = !(context instanceof AbortSignal) && typeof context?.consult === 'function' ? context.consult : null;
    return ShiftSchedulerPool.awaitWithAbort<UserApprovalDecision>(
      signal,
      () => onRequestUserApproval(ledger, { signal, consult }),
      { action: 'confirm', decisions: {}, addedItems: [], addedRedlines: [] }
    );
  }

  /** 甲方拍板前多轮自由答疑协商（仅存在于拍板会话与审计档案中，不进入下游执行层） */
  static async consultWithClient(params: {
    ledger: DebateLedgerData;
    question: string;
    target?: string;
    artifactContext?: string;
    orchestrator?: DebateOrchestratorLike | null;
    relayEngine: RelayContinuationEngine;
    signal?: AbortSignal | null;
    isSimulation?: boolean;
    simulationHooks?: DebateSimulationHooks | null;
    lang?: string;
    callbacks?: DebateCallbacks;
  }): Promise<Record<string, unknown>> {
    const {
      ledger,
      question,
      target = 'pm',
      artifactContext = '',
      orchestrator = null,
      relayEngine,
      signal = null,
      isSimulation = true,
      simulationHooks = null,
      lang = 'zh-CN',
      callbacks = {}
    } = params;

    if (!ledger) throw new Error('缺少当前辩论议题板上下文');
    const cleanQuestion = String(question || '').trim();
    if (!cleanQuestion) throw new Error('提问内容不能为空');
    if (signal?.aborted) throw new DOMException('用户终止任务', 'AbortError');

    const safeTarget: 'pm' | 'reviewer' | 'both' =
      target === 'reviewer' || target === 'both' ? target : 'pm';
    const isEn = String(lang || '').toLowerCase().startsWith('en');
    ledger.consultations = Array.isArray(ledger.consultations) ? ledger.consultations : [];

    const stageLabel =
      ledger.stage === 'blueprint'
        ? isEn
          ? 'Blueprint Plan'
          : '蓝图方案'
        : isEn
        ? 'Final Deliverables'
        : '终审成品';

    const recentHistory = ledger.consultations
      .slice(-4)
      .map((c, idx) => {
        const rawAnswers = Array.isArray(c.answers) ? (c.answers as Array<Record<string, unknown>>) : [];
        const ansTxt = rawAnswers
          .map(
            a =>
              `  - [${a.role === 'pm' ? (isEn ? 'PM' : '产品经理') : isEn ? 'Reviewer' : '评审团'}${a.nodeName ? `/${String(a.nodeName)}` : ''}] ${String(a.content || '')}`
          )
          .join('\n');
        return `${isEn ? `Round ${idx + 1} Q` : `第 ${idx + 1} 轮提问`}: ${String(c.question || '')}\n${ansTxt}`;
      })
      .join('\n\n');

    const redlineBlock =
      Array.isArray(ledger.redlines) && ledger.redlines.length > 0
        ? (isEn ? 'Client Core Redlines:\n' : '【甲方核心红线与附加设定】：\n') +
          ledger.redlines.map((r, i) => `${i + 1}. ${r}`).join('\n')
        : '';

    const ledgerItemsDigest = JSON.stringify(
      (ledger.items || []).map(it => ({
        id: it.id,
        category: it.category,
        targetFile: it.targetFile,
        proposal: it.proposal,
        pmPosition: it.pmPosition,
        pmRationale: it.pmRationale,
        reviewerVerdict: it.reviewerVerdict,
        reviewerFollowup: it.reviewerFollowup,
        finalStatus: it.finalStatus
      }))
    );

    const artifactSnippet = AutoSegmenter.buildFocusedContext(artifactContext, cleanQuestion, 24000);
    const rolesToAsk: Array<'pm' | 'reviewer'> = safeTarget === 'both' ? ['pm', 'reviewer'] : [safeTarget];

    const askSingleRole = async (
      roleKey: 'pm' | 'reviewer'
    ): Promise<{
      answerEntry: { role: 'pm' | 'reviewer'; nodeName: string; content: string };
      suggestedItem: { proposal: string; targetFile: string; category: string } | null;
    }> => {
      const isPm = roleKey === 'pm';
      const roleTitle = isPm
        ? isEn
          ? 'Product Manager'
          : '产品经理'
        : isEn
        ? 'Independent Reviewer'
        : '独立异构评审员';

      const systemPrompt = isEn
        ? [
            `You are the ${roleTitle} in a client approval consultation for the ${stageLabel}.`,
            'Speak in plain, accessible language for a business/non-technical client. Translate technical terms, explain pros/cons, cost/effort impact, and consequences of not adopting a proposal. Do not hide behind jargon.',
            'If the conversation yields a concrete actionable decision or improvement, distill it into one concise sentence in "suggestedDirective"; if the question is purely explanatory, leave "suggestedDirective" empty "".',
            'Strictly output JSON: { "answer": "clear plain-language answer", "suggestedDirective": "one-sentence actionable item or empty string", "targetFile": "related file path or empty string" }'
          ].join('\n')
        : [
            `你是本次「${stageLabel}」拍板协商中的【${roleTitle}】。`,
            '【说人话铁律】：请站在非技术/业务背景甲方的视角，用通俗易懂的大白话解释辩论中出现的专业名词、方案利弊、额外成本/工作量影响以及不采纳某项建议的实际后果，严禁堆砌术语敷衍。',
            '【可执行建议提炼】：若本次对话形成了明确共识或可落地调整意向，请在 suggestedDirective 中提炼为一句可直接执行的条目；若只是纯概念解释或利弊咨询，suggestedDirective 必须留空字符串 ""。',
            '严格输出 JSON：{ "answer": "通俗清晰的解答与建议", "suggestedDirective": "若对话形成明确共识，提炼成一句话可执行条目；纯概念解释则留空", "targetFile": "关联文件或空" }'
          ].join('\n');

      const userPrompt = [
        redlineBlock,
        `${isEn ? 'Current Debate Ledger Items' : '【当前共识议题板】'}:\n${ledgerItemsDigest}`,
        artifactSnippet ? `${isEn ? 'Objective Artifact Summary' : '【客观产物摘要】'}:\n${artifactSnippet}` : '',
        recentHistory
          ? `${isEn ? 'Recent Consultation History (up to 4 rounds)' : '【最近协商问答摘要（最多 4 轮）】'}:\n${recentHistory}`
          : '',
        `${isEn ? 'Client Question' : '【甲方最新提问】'}:\n${cleanQuestion}`
      ]
        .filter(Boolean)
        .join('\n\n');

      const acquireOptions: ShiftAcquireOptions = isPm
        ? {}
        : {
            excludeModel: orchestrator?.lastArchitectMeta?.model || null,
            excludeHost: orchestrator?.lastArchitectMeta?.endpointHost || null
          };

      const simHandler = isSimulation
        ? async () => {
            if (simulationHooks?.mockClientConsultation) {
              return await simulationHooks.mockClientConsultation({
                question: cleanQuestion,
                target: roleKey,
                roleKey,
                ledger,
                lang
              });
            }
            return {
              text: JSON.stringify({
                answer: isEn ? 'Consultation acknowledged.' : '已收到提问，当前方案核心约束保持一致。',
                suggestedDirective: '',
                targetFile: ''
              }),
              finishReason: 'stop'
            };
          }
        : null;

      const res = await relayEngine.executeWithRelay({
        taskLabel: `甲方答疑(${isPm ? '产品经理' : '评审团'})·${stageLabel}`,
        role: isPm ? 'architect' : 'reviewer',
        computeTier: isPm ? 'high' : 'medium',
        systemPrompt,
        userPrompt,
        outputMode: 'json',
        maxRelayBatons: 2,
        signal,
        acquireOptions,
        simulationHandler: simHandler
      });

      const nodeName = res.nodesUsed?.[0]?.nodeName || roleTitle;
      let parsed: Record<string, unknown> | null = null;
      try {
        const obj = RelayContinuationEngine.parseJsonSafe(res.content);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          parsed = obj as Record<string, unknown>;
        }
      } catch {
        parsed = { answer: String(res.content || '').trim(), suggestedDirective: '', targetFile: '' };
      }

      const answerText =
        String(parsed?.answer || '').trim() || (isEn ? 'No response generated.' : '暂未生成有效答复。');
      const directive = String(parsed?.suggestedDirective || '').trim();
      const targetFile = String(parsed?.targetFile || '').trim();

      return {
        answerEntry: { role: roleKey, nodeName, content: answerText },
        suggestedItem: directive
          ? {
              proposal: directive,
              targetFile,
              category: isPm ? (isEn ? 'PM Suggestion' : '产品经理建议') : isEn ? 'Reviewer Suggestion' : '评审团建议'
            }
          : null
      };
    };

    let results: Array<{
      answerEntry: { role: 'pm' | 'reviewer'; nodeName: string; content: string };
      suggestedItem: { proposal: string; targetFile: string; category: string } | null;
    }>;
    if (rolesToAsk.length > 1) {
      let failedCount = 0;
      let lastErr: unknown = null;
      results = await Promise.all(
        rolesToAsk.map(roleKey =>
          askSingleRole(roleKey).catch(err => {
            if ((err instanceof Error && err.name === 'AbortError') || signal?.aborted) throw err;
            failedCount++;
            lastErr = err;
            const roleLabel =
              roleKey === 'pm'
                ? isEn
                  ? 'Product Manager'
                  : '产品经理'
                : isEn
                ? 'Independent Reviewer'
                : '独立评审员';
            const msg = err instanceof Error ? err.message : String(err);
            const errText = isEn
              ? `Unable to respond due to temporary error: ${msg}`
              : `因临时异常暂未返回答复：${msg}`;
            return {
              answerEntry: { role: roleKey, nodeName: roleLabel, content: errText },
              suggestedItem: null
            };
          })
        )
      );
      if (failedCount >= rolesToAsk.length) {
        throw lastErr instanceof Error ? lastErr : new Error(isEn ? 'All consultation roles failed.' : '双方答疑均发生异常');
      }
    } else {
      results = await Promise.all(rolesToAsk.map(roleKey => askSingleRole(roleKey)));
    }
    const answers = results.map(r => r.answerEntry);
    const suggestedItems = results
      .map(r => r.suggestedItem)
      .filter((s): s is { proposal: string; targetFile: string; category: string } => s !== null);

    const record: Record<string, unknown> = {
      id: `C${ledger.consultations.length + 1}`,
      time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      target: safeTarget,
      question: cleanQuestion,
      answers,
      suggestedItems
    };
    ledger.consultations.push(record);

    callbacks.onLog?.(
      'qa',
      `💬 [甲方拍板协商 · ${stageLabel}] 提问「${cleanQuestion.slice(0, 32)}」➔ ${answers.map(a => a.nodeName).join(' & ')} 已答复`
    );
    callbacks.onDebateUpdate?.(ledger);
    return record;
  }

  /** 按统一契约将甲方拍板结果回写至议题板并沉淀拍板审计记录 */
  static applyUserDecisionToLedger(ledger: DebateLedgerData, decision: UserApprovalDecision = {}): void {
    if (!ledger || !decision || typeof decision !== 'object') return;

    const action: 'confirm' | 'redebate' | 'skip' =
      decision.action === 'redebate' || decision.action === 'skip' ? decision.action : 'confirm';
    const decisions = decision.decisions && typeof decision.decisions === 'object' ? decision.decisions : {};
    const addedItems = Array.isArray(decision.addedItems) ? decision.addedItems : [];
    const addedRedlines = Array.isArray(decision.addedRedlines)
      ? Array.from(new Set(decision.addedRedlines.map(r => String(r || '').trim()).filter(Boolean)))
      : [];

    ledger.userApprovalRecords = Array.isArray(ledger.userApprovalRecords) ? ledger.userApprovalRecords : [];

    if (action === 'skip') {
      ledger.skippedByUser = true;
      for (const item of ledger.items) {
        item.finalStatus = 'consensus_reject';
      }
      ledger.userApprovalRecords.push({
        time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        action: 'skip',
        adoptedIds: [],
        rejectedIds: ledger.items.map(it => it.id),
        addedProposals: [],
        addedRedlines: []
      });
      return;
    }

    ledger.skippedByUser = false;

    for (const line of addedRedlines) {
      if (!ledger.redlines.includes(line)) {
        ledger.redlines.push(line);
      }
    }

    for (const item of ledger.items) {
      const choice = decisions[item.id];
      if (choice === 'adopt') {
        item.finalStatus = 'consensus_adopt';
      } else if (choice === 'reject') {
        item.finalStatus = 'consensus_reject';
      } else if (choice === 'pending') {
        item.finalStatus = 'pending';
      }
    }

    const recordedProposals: string[] = [];
    for (const entry of addedItems) {
      const proposal = String(entry?.proposal || '').trim();
      if (!proposal) continue;
      recordedProposals.push(proposal);
      const nextNum = ledger.items.length + 1;
      ledger.items.push({
        id: `user_${nextNum}`,
        source: 'user',
        category: String(entry?.category || '甲方设定').trim(),
        targetFile: String(entry?.targetFile || '').trim(),
        proposal,
        pmPosition: action === 'redebate' ? '' : 'accept',
        pmRationale: action === 'redebate' ? '' : '甲方直接拍板纳入',
        reviewerVerdict: '',
        reviewerFollowup: '',
        finalStatus: action === 'redebate' ? 'pending' : 'consensus_adopt'
      });
    }

    if (action === 'redebate') {
      const hasOpen = ledger.items.some(it => it.finalStatus === 'pending' || it.finalStatus === 'user_decide');
      if (!hasOpen && ledger.items.length > 0) {
        const disputed = ledger.items.filter(it => it.pmPosition === 'rebut' || it.reviewerVerdict === 'insist');
        const reopenTargets = disputed.length > 0 ? disputed : ledger.items;
        for (const item of reopenTargets) {
          item.finalStatus = 'pending';
        }
      }
    } else {
      for (const item of ledger.items) {
        if (item.finalStatus === 'user_decide' || item.finalStatus === 'pending') {
          item.finalStatus =
            item.pmPosition === 'accept' || item.pmPosition === 'amend' ? 'consensus_adopt' : 'consensus_reject';
        }
      }
    }

    ledger.userApprovalRecords.push({
      time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      action,
      adoptedIds: ledger.items.filter(it => it.finalStatus === 'consensus_adopt').map(it => it.id),
      rejectedIds: ledger.items.filter(it => it.finalStatus === 'consensus_reject').map(it => it.id),
      addedProposals: recordedProposals,
      addedRedlines
    });
  }

  /** 构造用于辩论的客观产物视图 */
  static buildObjectiveArtifactView(params: {
    stage: 'blueprint' | 'final_qa';
    blueprint?: BlueprintSpec | null;
    sharedSchema?: string;
    deliverables?: Map<string, DeliverableEntry> | null;
    decoherenceResults?: Map<string, { sandbox?: Partial<SandboxSelfCheckSummary> }> | null;
    perFileLimit: number;
  }): string {
    const { stage, blueprint, sharedSchema, deliverables, decoherenceResults, perFileLimit } = params;
    if (stage === 'blueprint') {
      return JSON.stringify(
        {
          projectTitle: blueprint?.projectTitle || '',
          architectureSummary: blueprint?.architectureSummary || '',
          sharedSchema: sharedSchema || '',
          departments: (blueprint?.departments || []).map(d => ({
            id: d.id,
            name: d.name,
            complexity: d.complexity,
            supervisorGoal: d.supervisorGoal,
            tasks: (d.tasks || []).map(t => ({
              id: t.id,
              title: t.title,
              filePath: t.filePath,
              dependsOn: t.dependsOn || [],
              refFiles: t.refFiles || [],
              minDepth: t.minDepth || '',
              interfaceContract: t.interfaceContract,
              antInstruction: t.antInstruction
            }))
          }))
        },
        null,
        2
      );
    }

    const blocks: string[] = [];
    for (const [path, info] of (deliverables || new Map<string, DeliverableEntry>()).entries()) {
      const deco = decoherenceResults?.get(info.taskId);
      const decoTag = deco ? `体检${deco.sandbox?.pass ? '通过' : '异常'}` : '已体检';
      const digest = FileOutlineAnalyzer.buildReviewDigest(path, info.content, deco?.sandbox, perFileLimit);
      blocks.push(
        `=== 成品文件: ${path} (工单ID: ${info.taskId}, 部门: ${info.deptName || ''}, ${decoTag}) ===\n${digest}`
      );
    }
    return blocks.join('\n\n');
  }

  /** 执行完整无记忆共识辩论闭环：评审团盲审提案 -> 产品经理逐条答辩 -> 评审团分歧复议 -> 甲方多轮协商与拍板门控 -> 浓缩指令 */
  static async runDebate(params: {
    stage?: 'blueprint' | 'final_qa';
    mode?: 'co_create' | 'critique_only' | string;
    redlines?: string[];
    preferenceDirective?: string;
    babelDirective?: string;
    babelMode?: string;
    maxRounds?: number;
    redWhiteFace?: boolean;
    userGoal?: string;
    blueprint?: BlueprintSpec | null;
    sharedSchema?: string;
    deliverables?: Map<string, DeliverableEntry> | null;
    decoherenceResults?: Map<string, { sandbox?: Partial<SandboxSelfCheckSummary> }> | null;
    scopeFilesMap?: Map<string, string>;
    drafterMeta?: { model?: string | null; endpointHost?: string | null } | null;
    tombstonesText?: string;
    orchestrator: DebateOrchestratorLike;
    relayEngine: RelayContinuationEngine;
    requireUserApproval?: boolean;
    onRequestUserApproval?:
      | ((
          ledger: DebateLedgerData,
          ctx: {
            signal: AbortSignal | null;
            consult: ((question: string, target?: string, consultLang?: string) => Promise<Record<string, unknown>>) | null;
          }
        ) => Promise<UserApprovalDecision> | UserApprovalDecision)
      | null;
    signal?: AbortSignal | null;
    isSimulation?: boolean;
    simulationHooks?: DebateSimulationHooks | null;
    lang?: string;
    callbacks?: DebateCallbacks;
  }): Promise<DebateLedgerData> {
    const {
      stage = 'blueprint',
      mode = 'critique_only',
      redlines = [],
      preferenceDirective = '',
      babelDirective = '',
      babelMode = 'symbolic_lite',
      maxRounds = 2,
      redWhiteFace = false,
      userGoal = '',
      blueprint = null,
      sharedSchema = '',
      deliverables = null,
      decoherenceResults = null,
      scopeFilesMap = new Map<string, string>(),
      drafterMeta = null,
      tombstonesText = '',
      orchestrator,
      relayEngine,
      requireUserApproval = false,
      onRequestUserApproval = null,
      signal = null,
      isSimulation = true,
      simulationHooks = null,
      lang = 'zh-CN',
      callbacks = {}
    } = params;

    const ledger = this.createLedger({ stage, mode, redlines, maxRounds, redWhiteFace });
    const stageCn = stage === 'blueprint' ? '蓝图方案' : '终审成品';
    const modeCn = ledger.mode === 'co_create' ? '挑刺 + 合理构想' : '只挑刺';
    const reviewerLimit = orchestrator ? orchestrator.getEffectiveReadLimit('reviewer') : 45000;
    const pmLimit = orchestrator ? orchestrator.getEffectiveReadLimit('architect') : 45000;
    const fileCount = Math.max(1, deliverables?.size || 1);
    const perFileLimit = Math.max(600, Math.min(reviewerLimit, Math.floor((reviewerLimit * 1.4) / fileCount)));
    const pmPerFileLimit = Math.max(600, Math.min(pmLimit, Math.floor((pmLimit * 1.4) / fileCount)));

    const artifactView = this.buildObjectiveArtifactView({
      stage,
      blueprint,
      sharedSchema,
      deliverables,
      decoherenceResults,
      perFileLimit
    });
    const pmArtifactView =
      stage === 'final_qa'
        ? this.buildObjectiveArtifactView({
            stage,
            blueprint,
            sharedSchema,
            deliverables,
            decoherenceResults,
            perFileLimit: pmPerFileLimit
          })
        : artifactView;

    const getRedlineBlock = (): string =>
      ledger.redlines.length > 0
        ? `【甲方核心红线与固定设定（不可越权推翻）】：\n${ledger.redlines.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
        : '';
    const prefBlock = String(preferenceDirective || '').trim()
      ? `【本单生效风格与避坑准则（次于当次明确需求与甲方红线）】：\n${String(preferenceDirective).trim()}`
      : '';

    callbacks.onStep?.('debate');
    callbacks.onNestFeed?.('qa', `[异构评审团] 启动${stageCn}无记忆共识辩论（模式：${modeCn}）...`);
    callbacks.onLog?.('qa', `⚖️ [共识辩论·${stageCn}] 启动异构盲审（模式：${modeCn}，最多 ${ledger.maxRounds} 轮）`);

    const modeInstruction =
      ledger.mode === 'co_create'
        ? '【模式：挑刺 + 合理构想 (co_create)】：除了指出缺陷、逻辑漏洞、契约冲突、遗漏边界与语法风险外，还可以提出有价值的设定补充、体验优化或架构构想供产品经理评估。'
        : '【模式：只挑刺 (critique_only)】：你只允许挑出缺陷、逻辑漏洞、契约冲突、遗漏边界与语法风险；严禁扩充需求、严禁擅自加新功能或新设定！';

    const langDirective = getLanguageOutputDirective(lang);
    const babelDebateBlock = String(babelDirective || '').trim()
      ? `${String(babelDirective).trim()}\n【甲方可读性铁律（${babelMode}）】：输出给甲方拍板台查看的 proposal、rationale、note 字段必须保持人类可读自然语言，严禁向甲方输出天书符号或 § 内部标记。`
      : '';
    const whiteFaceInstruction = redWhiteFace
      ? '【白脸强对抗检错约束】：假设本方案上线将直接引发严重故障，你的唯一目标是找出真实会导致崩溃、逻辑断裂、违背需求或空壳假数据的硬伤；严禁说客套话，若确实扎实无漏洞则直接返回空数组 items: []，严禁硬凑废话。'
      : '';
    const proposalSystemPrompt = [
      `你是工蚁系统的【独立异构评审员】（无历史记忆，仅基于客观${stageCn}进行盲审）。`,
      modeInstruction,
      whiteFaceInstruction,
      babelDebateBlock,
      langDirective,
      '最多提出 6 条高价值议题；如无问题可返回空数组 items: []。',
      '严格输出 JSON：',
      '{ "items": [{ "id": "R1", "category": "缺陷|契约冲突|边界遗漏|构想优化", "targetFile": "关联文件路径或空字符串", "proposal": "具体可执行的指出或建议(80字内)" }] }'
    ]
      .filter(Boolean)
      .join('\n');

    const proposalUserPrompt = [
      `甲方原始需求：\n${userGoal}`,
      getRedlineBlock(),
      prefBlock,
      tombstonesText,
      `待盲审的客观${stageCn}：\n${artifactView}`
    ]
      .filter(Boolean)
      .join('\n\n');

    const reviewerExclude = {
      excludeModel: drafterMeta?.model || null,
      excludeHost: drafterMeta?.endpointHost || null
    };

    const proposalRun = await orchestrator.executeReviewWithTools({
      taskLabel: `异构盲审·${stageCn}`,
      role: 'reviewer',
      computeTier: 'medium',
      systemPrompt: proposalSystemPrompt,
      initialUserPrompt: proposalUserPrompt,
      scopeFilesMap,
      outputMode: 'json',
      maxToolRounds: stage === 'final_qa' ? 2 : 1,
      maxRelayBatons: 2,
      excludeModel: reviewerExclude.excludeModel,
      excludeHost: reviewerExclude.excludeHost,
      simulationHandler: isSimulation
        ? async () => {
            if (simulationHooks?.mockReviewerProposals) {
              return await simulationHooks.mockReviewerProposals(
                stage,
                ledger.mode,
                { blueprint, deliverables, redlines: ledger.redlines },
                lang
              );
            }
            return { text: JSON.stringify({ items: [] }), finishReason: 'stop' };
          }
        : null
    });

    const revMeta = proposalRun.res?.nodesUsed?.[0] || null;
    ledger.reviewerNode = revMeta?.nodeName || '评审员';
    const rawItems = Array.isArray(proposalRun.parsed?.items)
      ? (proposalRun.parsed.items as Array<Record<string, unknown>>)
      : [];
    ledger.items = rawItems
      .filter(it => it && String(it.proposal || '').trim())
      .slice(0, 6)
      .map((it, idx): DebateItem => ({
        id: String(it.id || `R${idx + 1}`),
        source: 'reviewer',
        category: String(it.category || (ledger.mode === 'co_create' ? '构想优化' : '缺陷')),
        targetFile: String(it.targetFile || ''),
        proposal: String(it.proposal).trim(),
        pmPosition: '',
        pmRationale: '',
        reviewerVerdict: '',
        reviewerFollowup: '',
        finalStatus: 'pending'
      }));

    callbacks.onLog?.('qa', `⚖️ [异构盲审 · ${ledger.reviewerNode}] 提交 ${ledger.items.length} 条${stageCn}议题`);
    callbacks.onDebateUpdate?.(ledger);

    const runOneDebateExchange = async (roundNo: number, allowInsistToUserDecide: boolean): Promise<boolean> => {
      if (signal?.aborted) {
        throw new DOMException('用户终止任务', 'AbortError');
      }
      ledger.round = roundNo;
      const openItems = ledger.items.filter(it => it.finalStatus === 'pending' || it.finalStatus === 'user_decide');
      if (openItems.length === 0) return false;

      const redFaceInstruction = redWhiteFace
        ? '【红脸正向护盘约束】：请先正向锚定当前方案中已验证合理、必须原样保留的优点或核心模块并写入 preservedStrengths，防止后续局部修补误伤已达标资产；再逐条据理驳回吹毛求疵或越权加戏的条目。'
        : '';
      const pmJsonContract = redWhiteFace
        ? '严格输出 JSON：{ "preservedStrengths": ["已验证合理、必须原样保留的优点或核心模块(30字内)"], "responses": [{ "id": "R1", "position": "accept|rebut|amend", "rationale": "简短客观理由(45字内)", "amendedProposal": "position为amend时填写修订后的纯执行建议" }] }'
        : '严格输出 JSON：{ "responses": [{ "id": "R1", "position": "accept|rebut|amend", "rationale": "简短客观理由(45字内)", "amendedProposal": "position为amend时填写修订后的纯执行建议" }] }';
      const pmSystemPrompt = [
        '你是【产品经理】（无历史记忆，仅针对当前议题板逐条答辩）。',
        langDirective,
        redFaceInstruction,
        babelDebateBlock,
        '请对照客观产物与甲方红线，对每条待决议题给出明确立场：',
        '- "accept"：有道理且值得改，直接采纳；',
        '- "rebut"：不符合需求、越权加设定或违反甲方红线，据理反驳；',
        '- "amend"：方向对但需收敛范围，给出折中后的 amendedProposal。',
        pmJsonContract
      ]
        .filter(Boolean)
        .join('\n');

      const pmUserPrompt = [
        `甲方原始需求：\n${userGoal}`,
        getRedlineBlock(),
        prefBlock,
        tombstonesText,
        `客观${stageCn}：\n${pmArtifactView}`,
        `当前第 ${roundNo} 轮待答辩议题板：\n${JSON.stringify(
          openItems.map(it => ({
            id: it.id,
            source: it.source,
            category: it.category,
            targetFile: it.targetFile,
            proposal: it.proposal,
            reviewerFollowup: it.reviewerFollowup
          }))
        )}`
      ]
        .filter(Boolean)
        .join('\n\n');

      const pmSimHandler = isSimulation
        ? async () => {
            if (simulationHooks?.mockPmRebuttal) {
              return await simulationHooks.mockPmRebuttal(ledger, openItems, lang);
            }
            return {
              text: JSON.stringify({
                responses: openItems.map(it => ({ id: it.id, position: 'accept', rationale: '同意采纳' }))
              }),
              finishReason: 'stop'
            };
          }
        : null;

      let pmRes: RelayRunResult | undefined;
      let pmObj: Record<string, unknown> | null = null;
      if (stage === 'final_qa' && orchestrator) {
        const pmRun = await orchestrator.executeReviewWithTools({
          taskLabel: `产品经理答辩#${roundNo}·${stageCn}`,
          role: 'architect',
          computeTier: 'high',
          systemPrompt: pmSystemPrompt,
          initialUserPrompt: pmUserPrompt,
          scopeFilesMap,
          outputMode: 'json',
          maxToolRounds: 2,
          maxRelayBatons: 2,
          simulationHandler: pmSimHandler
        });
        pmRes = pmRun.res;
        pmObj = pmRun.parsed || null;
      } else {
        pmRes = await relayEngine.executeWithRelay({
          taskLabel: `产品经理答辩#${roundNo}·${stageCn}`,
          role: 'architect',
          computeTier: 'high',
          systemPrompt: pmSystemPrompt,
          userPrompt: pmUserPrompt,
          outputMode: 'json',
          maxRelayBatons: 2,
          signal,
          simulationHandler: pmSimHandler
        });
      }

      const pmMeta = pmRes?.nodesUsed?.[0] || null;
      ledger.pmNode = pmMeta?.nodeName || '产品经理';
      if (!pmObj && pmRes?.content) {
        try {
          const parsed = RelayContinuationEngine.parseJsonSafe(pmRes.content);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            pmObj = parsed as Record<string, unknown>;
          }
        } catch {
          // 忽略畸形答辩响应
        }
      }

      if (redWhiteFace && Array.isArray(pmObj?.preservedStrengths)) {
        const seenStrengths = new Set(ledger.preservedStrengths || []);
        for (const s of pmObj.preservedStrengths) {
          const clean = String(s || '').trim().slice(0, 48);
          if (clean && !seenStrengths.has(clean)) {
            seenStrengths.add(clean);
            ledger.preservedStrengths.push(clean);
          }
        }
      }

      const respList = Array.isArray(pmObj?.responses) ? (pmObj.responses as Array<Record<string, unknown>>) : [];
      for (const item of openItems) {
        const targetIdNorm = String(item.id || '').trim().toLowerCase();
        const matched = respList.find(r => r && String(r.id || '').trim().toLowerCase() === targetIdNorm);
        if (!matched) {
          item.pmPosition = '';
          item.pmRationale = '（产品经理未针对该条单独回应，转交待确认）';
          item.finalStatus = allowInsistToUserDecide ? 'user_decide' : 'pending';
          continue;
        }
        const pos: 'accept' | 'rebut' | 'amend' =
          matched.position === 'rebut' || matched.position === 'amend' ? matched.position : 'accept';
        item.pmPosition = pos;
        item.pmRationale = String(matched.rationale || '').trim();
        if (pos === 'accept') {
          item.finalStatus = 'consensus_adopt';
        } else if (pos === 'amend') {
          if (matched.amendedProposal && String(matched.amendedProposal).trim()) {
            item.proposal = String(matched.amendedProposal).trim();
          }
          item.finalStatus = 'pending';
        } else {
          item.finalStatus = 'pending';
        }
      }

      callbacks.onDebateUpdate?.(ledger);

      const contested = openItems.filter(
        it => it.finalStatus === 'pending' && (it.pmPosition === 'rebut' || it.pmPosition === 'amend')
      );
      if (contested.length === 0) {
        return true;
      }

      const revFollowSystemPrompt = [
        '你是【独立异构评审员】（无历史记忆，仅对产品经理反驳或折中修改的条目做分歧复议）。',
        langDirective,
        babelDebateBlock,
        '请客观评估产品经理的答辩理由与甲方红线：',
        '- 若产品经理说得在理或折中方案已解决核心问题，返回 "agree"；',
        '- 若确有严重遗漏或缺陷仍未解决，返回 "insist" 并用一句话补充关键依据。',
        '严格输出 JSON：{ "followups": [{ "id": "R1", "verdict": "agree|insist", "note": "简短复议说明(40字内)" }] }'
      ]
        .filter(Boolean)
        .join('\n');

      const revFollowUserPrompt = [
        getRedlineBlock(),
        `待复议分歧议题：\n${JSON.stringify(
          contested.map(it => ({
            id: it.id,
            category: it.category,
            targetFile: it.targetFile,
            proposal: it.proposal,
            pmPosition: it.pmPosition,
            pmRationale: it.pmRationale
          }))
        )}`
      ]
        .filter(Boolean)
        .join('\n\n');

      const followRes = await relayEngine.executeWithRelay({
        taskLabel: `评审团复议#${roundNo}·${stageCn}`,
        role: 'reviewer',
        computeTier: 'medium',
        systemPrompt: revFollowSystemPrompt,
        userPrompt: revFollowUserPrompt,
        outputMode: 'json',
        maxRelayBatons: 2,
        signal,
        acquireOptions: {
          excludeModel: pmMeta?.model || reviewerExclude.excludeModel,
          excludeHost: pmMeta?.endpointHost || reviewerExclude.excludeHost
        },
        simulationHandler: isSimulation
          ? async () => {
              if (simulationHooks?.mockReviewerReconsider) {
                return await simulationHooks.mockReviewerReconsider(ledger, contested, lang);
              }
              return {
                text: JSON.stringify({
                  followups: contested.map(it => ({ id: it.id, verdict: 'agree', note: '认可答辩' }))
                }),
                finishReason: 'stop'
              };
            }
          : null
      });

      let followObj: Record<string, unknown> | null = null;
      try {
        const parsed = RelayContinuationEngine.parseJsonSafe(followRes.content);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          followObj = parsed as Record<string, unknown>;
        }
      } catch {
        // 忽略畸形复议响应
      }

      const followList = Array.isArray(followObj?.followups)
        ? (followObj.followups as Array<Record<string, unknown>>)
        : [];
      for (const item of contested) {
        const targetIdNorm = String(item.id || '').trim().toLowerCase();
        const matched = followList.find(f => f && String(f.id || '').trim().toLowerCase() === targetIdNorm);
        const verdict: 'agree' | 'insist' = matched?.verdict === 'insist' ? 'insist' : 'agree';
        item.reviewerVerdict = verdict;
        item.reviewerFollowup = String(matched?.note || '').trim();
        if (verdict === 'agree') {
          item.finalStatus = item.pmPosition === 'rebut' ? 'consensus_reject' : 'consensus_adopt';
        } else if (allowInsistToUserDecide) {
          item.finalStatus = 'user_decide';
        }
      }

      callbacks.onDebateUpdate?.(ledger);
      return !ledger.items.some(it => it.finalStatus === 'pending');
    };

    if (ledger.items.length > 0) {
      for (let r = 1; r <= ledger.maxRounds; r++) {
        const settled = await runOneDebateExchange(r, r >= ledger.maxRounds);
        if (settled) break;
      }
    }

    let skippedByUser = false;
    if (requireUserApproval && typeof onRequestUserApproval === 'function') {
      let extraDebateCount = 0;
      const maxExtraDebates = 2;
      const consult = (question: string, target = 'pm', consultLang = lang): Promise<Record<string, unknown>> =>
        this.consultWithClient({
          ledger,
          question,
          target,
          artifactContext: pmArtifactView,
          orchestrator,
          relayEngine,
          signal,
          isSimulation,
          simulationHooks,
          lang: consultLang,
          callbacks
        });

      while (true) {
        callbacks.onNestFeed?.(
          'qa',
          `[等待甲方拍板] ${stageCn}辩论已生成 ${ledger.items.length} 条议题，支持随时提问协商或直接拍板...`
        );
        const userDecision = await this.waitForUserApproval(ledger, onRequestUserApproval, { signal, consult });
        const reachedExtraLimit = userDecision?.action === 'redebate' && extraDebateCount >= maxExtraDebates;
        const effectiveDecision: UserApprovalDecision = reachedExtraLimit
          ? { ...userDecision, action: 'confirm' }
          : userDecision;
        if (reachedExtraLimit) {
          callbacks.onLog?.(
            'qa',
            `⚖️ [共识辩论·${stageCn}] 已达最大追加讨论轮次（${maxExtraDebates} 轮），已将本次勾选与补充设定直接锁定为最终共识`
          );
        }
        this.applyUserDecisionToLedger(ledger, effectiveDecision);
        callbacks.onDebateUpdate?.(ledger);

        if (effectiveDecision?.action === 'skip') {
          skippedByUser = true;
          break;
        }
        if (effectiveDecision?.action === 'redebate') {
          extraDebateCount++;
          callbacks.onLog?.('qa', `🔁 [共识辩论·${stageCn}] 甲方要求退回再辩论第 ${extraDebateCount} 轮`);
          await runOneDebateExchange(ledger.round + 1, true);
          continue;
        }
        break;
      }
    } else {
      for (const item of ledger.items) {
        if (item.finalStatus === 'user_decide' || item.finalStatus === 'pending') {
          item.finalStatus = item.pmPosition === 'amend' ? 'consensus_adopt' : 'consensus_reject';
        }
      }
    }

    ledger.skippedByUser = skippedByUser;
    ledger.consensusDirective = skippedByUser ? '' : this.buildConsensusDirective(ledger);
    const adoptedCnt = ledger.items.filter(it => it.finalStatus === 'consensus_adopt').length;
    const rejectedCnt = ledger.items.filter(it => it.finalStatus === 'consensus_reject').length;
    callbacks.onNestFeed?.(
      'qa',
      skippedByUser
        ? `[甲方放行 · ${stageCn}] 已跳过本次修改直接放行！`
        : `[共识落锤 · ${stageCn}] 辩论结束（共 ${ledger.round} 轮）：采纳 ${adoptedCnt} 条，驳回 ${rejectedCnt} 条，已浓缩为纯执行指令！`
    );
    callbacks.onLog?.(
      'qa',
      skippedByUser
        ? `⏭️ [共识放行·${stageCn}] 甲方选择跳过本次修改直接放行`
        : `✅ [共识落锤·${stageCn}] 采纳 ${adoptedCnt} 条 / 驳回 ${rejectedCnt} 条${ledger.consensusDirective ? '，已生成浓缩执行指令' : '，无须额外改动'}`
    );
    callbacks.onDebateUpdate?.(ledger);
    return ledger;
  }
}

/* ----------------------------------------------------------------------------
 * 8. AuditArchiveExporter（纯净业务交付包与全流程工作审计档案双轨导出器）
 * ---------------------------------------------------------------------------- */

/** 纯净业务交付包与全流程工作审计档案双轨导出器 */
export class AuditArchiveExporter {
  static _buildCleanProjectReadme(orchestrator: AuditOrchestratorLike | null | undefined): string {
    const title = orchestrator?.blueprint?.projectTitle || '项目交付成品';
    const summary = orchestrator?.blueprint?.architectureSummary || '';
    const files = Array.from((orchestrator?.deliverables || new Map<string, DeliverableEntry>()).keys()).sort((a, b) =>
      a.localeCompare(b, 'zh-CN', { numeric: true })
    );
    const sections = [`# ${title}`];
    if (summary) {
      sections.push(`## 项目简介\n\n${summary}`);
    }
    sections.push(
      `## 交付文件清单\n\n${files.length > 0 ? files.map(p => `- \`${p}\``).join('\n') : '- 暂无文件'}`
    );
    return sections.join('\n\n') + '\n';
  }

  /** 构建纯净交付包 ZIP（仅含业务成品与可选简洁项目说明，不含任何内部调试与过程痕迹） */
  static async buildCleanDeliveryZip(
    orchestrator: AuditOrchestratorLike | null | undefined,
    options: { includeReadme?: boolean; files?: IFileAdapter } = {}
  ): Promise<Blob> {
    const deliverables = orchestrator?.deliverables;
    if (!deliverables || deliverables.size === 0) {
      throw new Error('当前暂无可导出的交付成品');
    }
    const entries: ZipEntryInput[] = [];
    const writtenPaths = new Set<string>();
    for (const [filePath, info] of deliverables.entries()) {
      const safePath = DecoherenceVerifier.normalizeVirtualPath(filePath);
      if (!safePath) continue;
      writtenPaths.add(safePath.toLowerCase());
      entries.push({ path: safePath, content: String(info?.content ?? '') });
    }
    if (options.includeReadme === true && !writtenPaths.has('readme.md')) {
      entries.push({ path: 'README.md', content: this._buildCleanProjectReadme(orchestrator) });
    }
    const fileAdapter = options?.files ?? new BrowserFileAdapter();
    return await fileAdapter.createZipBlob(entries);
  }

  /** 汇总全部工单由解析器确定性重算生成的 Unified Diff 补丁集 */
  static buildRecomputedDiffBundle(orchestrator: AuditOrchestratorLike | null | undefined): string {
    const records = Array.from((orchestrator?.taskRecords || new Map<string, AuditTaskRecordLike>()).values());
    const chunks: string[] = [];

    for (const rec of records) {
      const hist = Array.isArray(rec?.patchHistory) ? rec.patchHistory : [];
      hist.forEach((entry, idx) => {
        const unified = String(entry?.unifiedDiff || '').trim();
        const status = entry?.status || 'applied';
        const headerMeta = [
          `# File: ${rec.filePath} (Task: ${rec.id}) | Patch #${idx + 1}`,
          `# Author: ${entry?.authorRole || '未知'}${entry?.authorName ? ` (${entry.authorName})` : ''} | Status: ${status} | Time: ${entry?.time || ''}`,
          `# Reason: ${entry?.reason || ''}`
        ];
        const headers = PrecisionPatchApplier.extractHeaders(entry?.appliedDetails);
        if (headers.length > 0) {
          headerMeta.push(`# Recomputed Headers: ${headers.join(' | ')}`);
        }
        if (unified) {
          chunks.push(`${headerMeta.join('\n')}\n--- a/${rec.filePath}\n+++ b/${rec.filePath}\n${unified}`);
        } else if (entry?.patchText) {
          chunks.push(`${headerMeta.join('\n')}\n# Mode: ${entry?.modeDesc || ''}\n${String(entry.patchText).trim()}`);
        }
      });
    }

    return chunks.length > 0
      ? chunks.join('\n\n' + '='.repeat(72) + '\n\n') + '\n'
      : '# 本次交付未产生补丁修订记录\n';
  }

  /** 生成结构化全流程工作审计报告 WORKFLOW_AUDIT_REPORT.md */
  static buildFullWorkflowReportMarkdown(
    orchestrator: AuditOrchestratorLike | null | undefined,
    runtimeRecords: AuditRuntimeRecords = {}
  ): string {
    const bp = orchestrator?.blueprint || {};
    const redlines = Array.isArray(orchestrator?.userRedlines) ? orchestrator.userRedlines : [];
    const debates = Array.isArray(orchestrator?.debateHistory) ? orchestrator.debateHistory : [];
    const taskRecords = Array.from((orchestrator?.taskRecords || new Map<string, AuditTaskRecordLike>()).values());
    const decoMap = orchestrator?.decoherenceResults || new Map();
    const logs = Array.isArray(runtimeRecords?.logs) ? runtimeRecords.logs : [];
    const feedItems = Array.isArray(runtimeRecords?.feedItems) ? runtimeRecords.feedItems : [];
    const generatedAt = new Date().toLocaleString('zh-CN', { hour12: false });

    const md: string[] = [];
    md.push(`# 全流程工作审计档案 · ${bp.projectTitle || '未命名项目'}`);
    md.push(
      `- 生成时间：${generatedAt}\n- 迭代轮次：${orchestrator?.iteration || 0} / ${orchestrator?.maxIterations || 0}\n- 交付成品数：${orchestrator?.deliverables?.size || 0}\n- 接力续写次数：${orchestrator?.totalRelays || 0}\n- 精准补丁应用次数：${orchestrator?.totalPatchesApplied || 0}${
        orchestrator?.latestIframeProbe && !orchestrator.latestIframeProbe.skipped
          ? `\n- 隐形 iframe 实机探活：${orchestrator.latestIframeProbe.pass ? '✅ 通过' : '⚠️ 捕获运行时异常'}（${orchestrator.latestIframeProbe.detail || ''}）`
          : ''
      }${
        orchestrator?.latestQaReport
          ? `\n- 终审评分：${orchestrator.latestQaReport.score}/100（${orchestrator.latestQaReport.accepted ? '验收通过' : '未结项'} · ${orchestrator.latestQaReport.nodeName || ''}）`
          : ''
      }${
        orchestrator?.expBabelEngine === true
          ? `\n- 巴别语引擎：已开启（模式：${orchestrator.babelMode || 'symbolic_lite'} · 纯净防泄露守卫：${
              Array.isArray(orchestrator.babelPurityWarnings) && orchestrator.babelPurityWarnings.length > 0
                ? `⚠️ 检出 ${orchestrator.babelPurityWarnings.length} 处告警`
                : '✅ 0 处泄露'
            }）`
          : ''
      }`
    );

    md.push('## 1. 甲方原始需求与核心红线');
    md.push(`### 原始需求\n\n${orchestrator?.userGoal || '（无）'}`);
    md.push(
      `### 核心红线与附加设定\n\n${
        redlines.length > 0 ? redlines.map((r, i) => `${i + 1}. ${r}`).join('\n') : '（未配置额外红线）'
      }`
    );
    if (orchestrator?.effectivePreferenceDirective) {
      const skipped = Array.isArray(orchestrator?.preferenceAlignmentReport?.skippedConflicts)
        ? orchestrator.preferenceAlignmentReport.skippedConflicts.filter(Boolean)
        : [];
      const skippedSection =
        skipped.length > 0
          ? `\n\n**因与当次需求冲突而豁免的历史偏好：**\n${skipped.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
          : '';
      md.push(`### 生效集体记忆偏好与冲突豁免\n\n${orchestrator.effectivePreferenceDirective}${skippedSection}`);
    }

    md.push('## 2. 最终蓝图与全局共享契约字典');
    md.push(`### 总体架构说明\n\n${bp.architectureSummary || '（无）'}`);
    if (orchestrator?.sharedSchema) {
      md.push(`### 全局共享契约字典 (sharedSchema)\n\n\`\`\`text\n${orchestrator.sharedSchema}\n\`\`\``);
    }
    md.push(`### 最终蓝图结构 (JSON)\n\n\`\`\`json\n${JSON.stringify(bp, null, 2)}\n\`\`\``);

    md.push('## 3. 无记忆共识辩论与甲方拍板记录');
    if (debates.length === 0) {
      md.push('本次运行未执行共识辩论。');
    } else {
      debates.forEach((ledger, idx) => {
        const stageLabel = ledger.stage === 'blueprint' ? '蓝图方案阶段' : '终审成品阶段';
        const modeLabel = ledger.mode === 'co_create' ? '挑刺 + 合理构想 (co_create)' : '只挑刺 (critique_only)';
        md.push(
          `### 3.${idx + 1} ${stageLabel}（${modeLabel} · 共 ${ledger.round || 0}/${ledger.maxRounds || 0} 轮）\n- 异构评审节点：${ledger.reviewerNode || '未知'}\n- 产品经理节点：${ledger.pmNode || '未知'}`
        );
        const items = Array.isArray(ledger.items) ? ledger.items : [];
        if (items.length === 0) {
          md.push('本轮评审团未提出修改议题。');
        } else {
          for (const item of items) {
            md.push(
              `- **[${item.id}] (${item.category || '议题'} / 来源: ${item.source || 'reviewer'}${item.targetFile ? ` / 目标: \`${item.targetFile}\`` : ''})** — 最终状态：\`${item.finalStatus}\`\n  - 提案内容：${item.proposal}\n  - 产品经理答辩：\`${item.pmPosition || '未答辩'}\`${item.pmRationale ? ` — ${item.pmRationale}` : ''}${
                item.reviewerVerdict
                  ? `\n  - 评审团复议：\`${item.reviewerVerdict}\`${item.reviewerFollowup ? ` — ${item.reviewerFollowup}` : ''}`
                  : ''
              }`
            );
          }
        }
        const consultations = Array.isArray(ledger.consultations) ? ledger.consultations : [];
        if (consultations.length > 0) {
          const targetLabelMap: Record<string, string> = {
            pm: '产品经理',
            reviewer: '评审团',
            both: '产品经理 + 评审团'
          };
          const roleLabelMap: Record<string, string> = { pm: '产品经理', reviewer: '评审团' };
          const consultBlocks = consultations.map((c, cIdx) => {
            const targetKey = String(c.target || 'pm');
            const targetTxt = targetLabelMap[targetKey] || targetKey;
            const rawAnswers = Array.isArray(c.answers) ? (c.answers as Array<Record<string, unknown>>) : [];
            const ansLines = rawAnswers.map(
              a =>
                `  - ${roleLabelMap[String(a.role || '')] || String(a.role || '成员')}${a.nodeName ? `（${String(a.nodeName)}）` : ''}：${String(a.content || '')}`
            );
            const rawSugs = Array.isArray(c.suggestedItems) ? (c.suggestedItems as Array<Record<string, unknown>>) : [];
            const sugLines = rawSugs
              .filter(s => s && s.proposal)
              .map(
                s =>
                  `  - 提炼可执行建议${s.targetFile ? `（\`${String(s.targetFile)}\`）` : ''}：${String(s.proposal)}`
              );
            return [
              `${cIdx + 1}. **[${String(c.time || '')}] 甲方提问（咨询：${targetTxt}）**：${String(c.question || '')}`,
              ...ansLines,
              ...sugLines
            ].join('\n');
          });
          md.push(`#### 甲方拍板前多轮答疑协商记录 (${consultations.length} 轮)\n${consultBlocks.join('\n')}`);
        }
        const approvals = Array.isArray(ledger.userApprovalRecords) ? ledger.userApprovalRecords : [];
        if (approvals.length > 0) {
          md.push(
            `#### 甲方拍板记录${ledger.skippedByUser ? '（已跳过本轮修改直接放行）' : ''}\n${approvals
              .map((a, i) => {
                const adoptedIds = Array.isArray(a.adoptedIds) ? a.adoptedIds.map(String) : [];
                const rejectedIds = Array.isArray(a.rejectedIds) ? a.rejectedIds.map(String) : [];
                const addedProposals = Array.isArray(a.addedProposals) ? a.addedProposals.map(String) : [];
                return `${i + 1}. [${String(a.time || '')}] 动作：\`${String(a.action || '')}\` | 采纳：${adoptedIds.join(', ') || '无'} | 驳回：${rejectedIds.join(', ') || '无'}${
                  addedProposals.length ? ` | 现场追加：${addedProposals.join('；')}` : ''
                }`;
              })
              .join('\n')}`
          );
        }
        if (ledger.consensusDirective) {
          md.push(`#### 浓缩《共识执行指令单》\n\n\`\`\`text\n${ledger.consensusDirective}\n\`\`\``);
        }
      });
    }

    md.push('## 4. 工单无记忆执行与沙箱体检明细');
    if (taskRecords.length === 0) {
      md.push('（无工单执行记录）');
    } else {
      for (const rec of taskRecords) {
        const nodesStr = (rec.assignedNodes || [])
          .map(n => `${n.nodeName || ''} (${n.model || ''}, 第${n.shift || 1}班)`)
          .join(' -> ');
        const deco = decoMap.get(rec.id);
        const decoLine = deco
          ? `${deco.passed ? '通过' : '未通过'} (${deco.votesPass ?? 0}/${deco.totalVotes ?? 0}) — ${deco.sandbox?.detail || ''}`
          : '未记录';
        md.push(`### 工单 \`${rec.id}\` · ${rec.title} (\`${rec.filePath}\`)`);
        md.push(
          `- 所属部门：${rec.deptName || ''}\n- 状态：\`${rec.status || ''}\` | 返工次数：${rec.reworkCount || 0}\n- 经手节点链：${nodesStr || '无'}\n- 沙箱与质检结果：${decoLine}`
        );
        if (Array.isArray(rec.relayTrace) && rec.relayTrace.length > 0) {
          md.push(
            `#### 接力交棒轨迹\n${rec.relayTrace
              .map(
                t =>
                  `- 第 ${t.baton || 1} 棒：${t.nodeName || ''} (${t.model || ''}, 第${t.shiftIndex || 1}班) · ${t.chars || 0} 字符 · ${
                    t.detectedContSymbol
                      ? '触发接力符号'
                      : t.detectedDoneSymbol
                      ? '触发完工符号'
                      : t.hitLengthCap
                      ? '触及长度上限'
                      : '自然结束'
                  }`
              )
              .join('\n')}`
          );
        }
        if (rec.isolatedPrompt) {
          md.push(`#### 无记忆隔离提示词\n\n\`\`\`text\n${rec.isolatedPrompt}\n\`\`\``);
        }
      }
    }

    md.push('## 5. 精准补丁历史与重算 @@ 头部审计');
    let totalPatchEntries = 0;
    for (const rec of taskRecords) {
      const hist = Array.isArray(rec.patchHistory) ? rec.patchHistory : [];
      if (hist.length === 0) continue;
      md.push(`### \`${rec.filePath}\` (${rec.id})`);
      hist.forEach((p, idx) => {
        totalPatchEntries++;
        const headerList = PrecisionPatchApplier.extractHeaders(p.appliedDetails);
        md.push(
          `- **补丁 #${idx + 1}** [${p.time || ''}] · 编写人：${p.authorRole || ''} (${p.authorName || ''}) · 状态：\`${p.status || 'applied'}\`\n  - 原因：${p.reason || ''}\n  - 结果：${p.modeDesc || ''}${
            headerList.length > 0 ? `\n  - 重算 \`@@\` 头部：${headerList.map(h => `\`${h}\``).join(' / ')}` : ''
          }`
        );
        const diffText = p.unifiedDiff || '';
        if (diffText) {
          md.push(`\`\`\`diff\n${diffText}\n\`\`\``);
        } else if (p.patchText) {
          md.push(`\`\`\`text\n${p.patchText}\n\`\`\``);
        }
      });
    }
    if (totalPatchEntries === 0) {
      md.push('本次交付无补丁修改记录。');
    }

    md.push('## 6. 里程碑演进路线图、冻结快照与视觉/回归断言报告');
    const roadmap = orchestrator?.roadmap;
    const snapshots = Array.isArray(orchestrator?.milestoneSnapshots) ? orchestrator.milestoneSnapshots : [];
    const frozenList = orchestrator?.frozenFiles instanceof Set ? Array.from(orchestrator.frozenFiles) : [];
    const assertions = Array.isArray(orchestrator?.regressionAssertions) ? orchestrator.regressionAssertions : [];
    if (roadmap && Array.isArray(roadmap.milestones) && roadmap.milestones.length > 0) {
      md.push(
        `### 里程碑路线图（共 ${roadmap.milestones.length} 个）\n` +
          roadmap.milestones
            .map(
              (m, idx) =>
                `${idx + 1}. **[M${idx + 1} · ${m.title || ''}]** (\`${m.status || ''}\`) — 目标：${m.goal || ''}${m.acceptanceCriteria ? `；验收标准：${m.acceptanceCriteria}` : ''}`
            )
            .join('\n')
      );
    } else {
      md.push('（无多阶段里程碑路线图记录）');
    }
    if (snapshots.length > 0) {
      md.push(
        `### 里程碑冻结快照 (${snapshots.length} 个)\n` +
          snapshots
            .map(
              s =>
                `- **M${(s.index || 0) + 1} · ${s.title || ''}** [${s.completedAt || ''}] · 终审评分：${s.qaScore ?? '--'} · 成品数：${(s.deliverables || []).length} · 回归断言：${s.regressionCount || 0} 条${s.visualSummary ? ` · 视觉探活：${s.visualSummary}` : ''}`
            )
            .join('\n')
      );
    }
    if (frozenList.length > 0) {
      md.push(`### 受保护冻结核心文件 (${frozenList.length} 个)\n${frozenList.map(p => `- \`${p}\``).join('\n')}`);
    }
    if (assertions.length > 0) {
      md.push(
        `### 累计浏览器回归断言清单 (${assertions.length} 条)\n` +
          assertions
            .map(a => `- \`${a.id || ''}\` (M${(a.milestoneIndex || 0) + 1})：${a.title || ''}`)
            .join('\n')
      );
    }

    md.push('## 7. 全流程调度与实况时间线日志');
    const orderedLogs = [...logs].reverse();
    if (orderedLogs.length > 0) {
      md.push(
        `### 调度遥测日志 (${orderedLogs.length} 条)\n\n\`\`\`text\n${orderedLogs
          .map(l => `[${l.time || ''}] [${l.category || 'info'}] ${l.message || ''}`)
          .join('\n')}\n\`\`\``
      );
    }
    if (feedItems.length > 0) {
      md.push(
        `### 流水线实况流 (${feedItems.length} 条)\n\n\`\`\`text\n${feedItems
          .map(f => `[${f.time || ''}] [${f.type || 'info'}] ${f.text || ''}`)
          .join('\n')}\n\`\`\``
      );
    }
    if (orderedLogs.length === 0 && feedItems.length === 0) {
      md.push('（暂无运行日志）');
    }

    return md.join('\n\n') + '\n';
  }

  /** 构建全流程工作档案包 ZIP（纯净 deliverables/ 与完整 audit/ 目录彻底分离） */
  static async buildFullAuditZip(
    orchestrator: AuditOrchestratorLike | null | undefined,
    runtimeRecords: AuditRuntimeRecords = {},
    options: { files?: IFileAdapter } = {}
  ): Promise<Blob> {
    const entries: ZipEntryInput[] = [];

    const deliverables = orchestrator?.deliverables || new Map<string, DeliverableEntry>();
    for (const [filePath, info] of deliverables.entries()) {
      const safePath = DecoherenceVerifier.normalizeVirtualPath(filePath);
      if (!safePath) continue;
      entries.push({ path: `deliverables/${safePath}`, content: String(info?.content ?? '') });
    }

    const reportMd = this.buildFullWorkflowReportMarkdown(orchestrator, runtimeRecords);
    entries.push({ path: 'audit/WORKFLOW_AUDIT_REPORT.md', content: reportMd });

    const debateLedgers = Array.isArray(orchestrator?.debateHistory) ? orchestrator.debateHistory : [];
    entries.push({ path: 'audit/debate_ledgers.json', content: JSON.stringify(debateLedgers, null, 2) });

    const recomputedDiff = this.buildRecomputedDiffBundle(orchestrator);
    entries.push({ path: 'audit/patches_recomputed.diff', content: recomputedDiff });

    const taskRecordsExport = {
      projectTitle: orchestrator?.blueprint?.projectTitle || '',
      userGoal: orchestrator?.userGoal || '',
      userRedlines: orchestrator?.userRedlines || [],
      sharedSchema: orchestrator?.sharedSchema || '',
      blueprint: orchestrator?.blueprint || null,
      latestQaReport: orchestrator?.latestQaReport || null,
      departmentStates:
        orchestrator?.departmentStates instanceof Map
          ? Object.fromEntries(orchestrator.departmentStates)
          : orchestrator?.departmentStates && typeof orchestrator.departmentStates === 'object'
          ? orchestrator.departmentStates
          : {},
      decoherenceResults:
        orchestrator?.decoherenceResults instanceof Map
          ? Object.fromEntries(orchestrator.decoherenceResults)
          : orchestrator?.decoherenceResults && typeof orchestrator.decoherenceResults === 'object'
          ? orchestrator.decoherenceResults
          : {},
      taskRecords: Array.from((orchestrator?.taskRecords || new Map<string, AuditTaskRecordLike>()).values())
    };
    entries.push({ path: 'audit/task_records.json', content: JSON.stringify(taskRecordsExport, null, 2) });

    const milestonesExport = {
      milestoneMode: orchestrator?.milestoneMode || 'auto',
      targetMilestones: orchestrator?.targetMilestones || 0,
      currentMilestoneIndex: orchestrator?.currentMilestoneIndex || 0,
      roadmap: orchestrator?.roadmap || null,
      frozenFiles: orchestrator?.frozenFiles instanceof Set ? Array.from(orchestrator.frozenFiles) : [],
      regressionAssertions: Array.isArray(orchestrator?.regressionAssertions) ? orchestrator.regressionAssertions : [],
      latestVisualReport: orchestrator?.latestIframeProbe?.visualReport || null,
      latestRegressionResults: orchestrator?.latestIframeProbe?.regressionResults || [],
      milestoneSnapshots: Array.isArray(orchestrator?.milestoneSnapshots) ? orchestrator.milestoneSnapshots : []
    };
    entries.push({ path: 'audit/milestones.json', content: JSON.stringify(milestonesExport, null, 2) });

    const orderedLogs = Array.isArray(runtimeRecords?.logs) ? [...runtimeRecords.logs].reverse() : [];
    const feedItems = Array.isArray(runtimeRecords?.feedItems) ? runtimeRecords.feedItems : [];
    const logTextParts: string[] = [];
    if (orderedLogs.length > 0) {
      logTextParts.push('=== 调度遥测日志 ===');
      logTextParts.push(
        orderedLogs.map(l => `[${l.time || ''}] [${l.category || 'info'}] ${l.message || ''}`).join('\n')
      );
    }
    if (feedItems.length > 0) {
      logTextParts.push('=== 流水线实况流 ===');
      logTextParts.push(
        feedItems.map(f => `[${f.time || ''}] [${f.type || 'info'}] ${f.text || ''}`).join('\n')
      );
    }
    entries.push({
      path: 'audit/runtime_logs.txt',
      content: (logTextParts.join('\n\n') || '（无运行日志）') + '\n'
    });

    const fileAdapter = options?.files ?? new BrowserFileAdapter();
    return await fileAdapter.createZipBlob(entries);
  }
}
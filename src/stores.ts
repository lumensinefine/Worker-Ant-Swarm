/* ============================================================================
 * 模块 2：持久化存储、安全检疫与外部适配器层
 * （ApiBatchImporter / SwarmCheckpointStore / SkillHubStore / BrickQuarantineGate）
 * ============================================================================ */

import type {
  ApiNodeConfig,
  ApprovedPackageEntry,
  BrickConfigField,
  BrickEntry,
  CollectiveMemoryProfile,
  IStorageAdapter,
  ITransportAdapter,
  LangCode,
  McpServerConfig,
  McpToolSchema,
  MemorySignal,
  MemoryTrait,
  RoleKey,
  RuntimeAdapters,
  SkillEntry
} from './adapters';
import { I18nManager } from './config-i18n';

export type {
  ApiNodeConfig,
  ApprovedPackageEntry,
  BrickConfigField,
  BrickEntry,
  CollectiveMemoryProfile,
  IStorageAdapter,
  ITransportAdapter,
  LangCode,
  McpServerConfig,
  McpToolSchema,
  MemorySignal,
  MemoryTrait,
  RoleKey,
  RuntimeAdapters,
  SkillEntry
};

/* ----------------------------------------------------------------------------
 * 1. 共享类型、钩子契约与同构纯工具函数
 * ---------------------------------------------------------------------------- */

export type ImportedApiNodeDraft = Omit<ApiNodeConfig, 'id'>;

export interface ProviderProfile {
  endpoint: string;
  lightModel: string;
  label: string;
}

export interface ExternalCatalogLike {
  version?: string;
  APPROVED_PACKAGES?: ApprovedPackageEntry[];
  BUILTIN_BRICKS?: BrickEntry[];
  MCP_PRESET_PLUGINS?: Array<Record<string, unknown>>;
}

export interface RelayExecuteRequest {
  taskLabel: string;
  role: RoleKey;
  computeTier: 'high' | 'medium' | 'low';
  systemPrompt: string;
  userPrompt: string;
  outputMode?: 'text' | 'json' | 'review_patch' | null;
  maxRelayBatons?: number;
  signal?: AbortSignal | null;
  simulationHandler?: (() => Promise<{ text: string; finishReason?: string }>) | null;
}

export interface RelayExecutorLike {
  callOpenAiCompatible?: (
    node: Partial<ApiNodeConfig>,
    messages: Array<{ role: string; content: string }>,
    computeTier: 'high' | 'medium' | 'low',
    signal?: AbortSignal | null
  ) => Promise<{ text: string; finishReason?: string }>;
  executeWithRelay?: (opts: RelayExecuteRequest) => Promise<{ content: string }>;
}

export interface BrickSandboxHooks {
  sandboxSelfCheck?: (
    filePath: string,
    code: string
  ) => {
    pass: boolean;
    detail?: string;
    errors?: string[];
    lazyStubWarnings?: string[];
  };
  runInWorkerSandbox?: (
    filePath: string,
    code: string,
    timeoutMs?: number
  ) => Promise<{
    pass: boolean;
    skipped?: boolean;
    detail?: string;
  }>;
}

export interface BrickQuarantineCheck {
  gate: 'meta_license' | 'malware_scan' | 'coupling_complexity' | 'sandbox_exec';
  status: 'pass' | 'warn' | 'blocked';
  detail: string;
}

export interface BrickQuarantineReport {
  passed: boolean;
  riskLevel: 'safe' | 'warn' | 'blocked';
  score: number;
  checks: BrickQuarantineCheck[];
  blockers: string[];
  warnings: string[];
  metrics: {
    lines: number;
    chars: number;
    importsCount: number;
    maxFnLines: number;
  };
  [key: string]: unknown;
}

export interface SwarmCheckpointSnapshot {
  userGoal?: string;
  dimensionKey?: string;
  lang: LangCode;
  debateMode: 'co_create' | 'critique_only';
  userRedlines: string[];
  debateHistory: Array<Record<string, unknown>>;
  milestoneMode: 'auto' | 'single' | 'multi';
  targetMilestones: number;
  pauseBetweenMilestones: boolean;
  roadmap: Record<string, unknown> | null;
  currentMilestoneIndex: number;
  frozenFiles: string[];
  milestoneSnapshots: unknown[];
  regressionAssertions: unknown[];
  savedAt?: number;
  [key: string]: unknown;
}

export interface FeaturedSkillRepo {
  repo: string;
  branch: string;
  title: string;
  category: string;
  desc: string;
}

export interface BrickInspectInput {
  name?: string;
  filePath?: string;
  code?: string;
  license?: string;
  allowNetwork?: boolean;
}

/** 宽松解析模型返回的 JSON（剥离围栏与前后噪声，支持平衡括号提取） */
export function parseJsonLoose(rawText: string): unknown {
  let cleaned = String(rawText ?? '').trim();
  if (!cleaned) {
    throw new Error('空 JSON 文本');
  }

  cleaned = cleaned.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = cleaned.match(/^```(?:json|javascript|js|txt)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }

  const tryParse = (candidate: string): { ok: boolean; value: unknown } => {
    try {
      return { ok: true, value: JSON.parse(candidate) };
    } catch {
      try {
        const noTrailingComma = candidate.replace(/,\s*([}\]])/g, '$1');
        return { ok: true, value: JSON.parse(noTrailingComma) };
      } catch {
        return { ok: false, value: null };
      }
    }
  };

  const direct = tryParse(cleaned);
  if (direct.ok) return direct.value;

  const firstObj = cleaned.indexOf('{');
  const firstArr = cleaned.indexOf('[');
  const startIdx =
    firstObj === -1 ? firstArr : firstArr === -1 ? firstObj : Math.min(firstObj, firstArr);

  if (startIdx >= 0) {
    const openCh = cleaned[startIdx];
    const closeCh = openCh === '{' ? '}' : ']';
    let depth = 0;
    let inStr = false;
    let escaped = false;
    for (let i = startIdx; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inStr) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inStr = false;
        }
        continue;
      }
      if (ch === '"') {
        inStr = true;
        continue;
      }
      if (ch === openCh) {
        depth++;
      } else if (ch === closeCh) {
        depth--;
        if (depth === 0) {
          const slice = cleaned.slice(startIdx, i + 1);
          const parsed = tryParse(slice);
          if (parsed.ok) return parsed.value;
          break;
        }
      }
    }
  }

  throw new Error(`无法解析合法 JSON：${cleaned.slice(0, 120)}`);
}

/** 规范化虚拟文件路径，拒绝路径穿越、空字节、控制字符与盘符路径 */
export function normalizeVirtualPath(rawPath: string): string {
  const raw = String(rawPath ?? '').trim();
  if (!raw) return '';
  if (/[\0\r\n\t]/.test(raw) || /[\x00-\x1f\x7f]/.test(raw)) return '';
  if (/^[a-zA-Z]:[\\/]/.test(raw)) return '';

  const unified = raw.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
  if (!unified) return '';

  const segments = unified.split('/');
  const safeSegments: string[] = [];
  for (const seg of segments) {
    const clean = seg.trim();
    if (!clean || clean === '.') continue;
    if (clean === '..') return '';
    safeSegments.push(clean);
  }
  return safeSegments.join('/');
}

/** 统一通过 ITransportAdapter 执行 GET 文本拉取 */
export async function fetchTextViaTransport(
  transport: ITransportAdapter,
  url: string,
  opts: { headers?: Record<string, string>; readTimeoutMs?: number; signal?: AbortSignal | null } = {}
): Promise<string> {
  const res = await transport.request({
    url,
    method: 'GET',
    headers: opts.headers,
    readTimeoutMs: opts.readTimeoutMs ?? 30000,
    signal: opts.signal ?? null
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.text || '';
}

/** 安全探测宿主环境中的外置目录对象 */
export function resolveExternalCatalog(override?: ExternalCatalogLike | null): ExternalCatalogLike | null {
  if (override && typeof override === 'object') {
    return override;
  }
  try {
    const host = globalThis as { WORKER_ANT_CATALOG?: ExternalCatalogLike };
    return host.WORKER_ANT_CATALOG ?? null;
  } catch {
    return null;
  }
}

function delayMs(ms: number, signal: AbortSignal | null = null): Promise<void> {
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
    }, Math.max(0, ms));
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function checkBasicDelimiterBalance(code: string): { pass: boolean; detail: string } {
  const stack: string[] = [];
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closers = new Set([')', ']', '}']);
  let inStr: string | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];
    if (ch === '\n') {
      inLineComment = false;
      continue;
    }
    if (inLineComment) continue;
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inStr) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch in pairs) {
      stack.push(pairs[ch]);
    } else if (closers.has(ch)) {
      if (stack.length === 0 || stack.pop() !== ch) {
        return { pass: false, detail: `基础静态校验发现未匹配的闭合符号 ${ch}` };
      }
    }
  }
  if (inBlockComment) return { pass: false, detail: '基础静态校验发现未闭合的块注释 /*' };
  if (inStr) return { pass: false, detail: `基础静态校验发现未闭合的字符串 ${inStr}` };
  if (stack.length > 0) return { pass: false, detail: `基础静态校验发现未闭合的符号 ${stack[stack.length - 1]}` };
  return { pass: true, detail: '基础括号平衡静态校验通过（已跳过 Worker 真跑）' };
}

/* ----------------------------------------------------------------------------
 * 2. ApiBatchImporter（批量与非标文本 API 节点导入解析器）
 * ---------------------------------------------------------------------------- */

const DEFAULT_ROLES: RoleKey[] = ['architect', 'supervisor', 'reviewer', 'ant'];

function normalizeRoleList(raw: unknown): RoleKey[] {
  if (!Array.isArray(raw)) return [...DEFAULT_ROLES];
  const valid = raw.filter(
    (r): r is RoleKey => r === 'architect' || r === 'supervisor' || r === 'reviewer' || r === 'ant'
  );
  return valid.length > 0 ? valid : [...DEFAULT_ROLES];
}

/** 批量与非标文本 API 节点导入解析器 */
export class ApiBatchImporter {
  static readonly PROVIDER_MAP: Readonly<Record<string, ProviderProfile>> = {
    gemini: {
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      lightModel: 'gemini-flash-lite-latest',
      label: 'Gemini'
    },
    claude: {
      endpoint: 'https://api.anthropic.com/v1/messages',
      lightModel: 'claude-3-5-haiku-latest',
      label: 'Claude'
    },
    deepseek: {
      endpoint: 'https://api.deepseek.com/v1/chat/completions',
      lightModel: 'deepseek-chat',
      label: 'DeepSeek'
    },
    openai: {
      endpoint: 'https://api.openai.com/v1/chat/completions',
      lightModel: 'gpt-4o-mini',
      label: 'OpenAI'
    },
    qwen: {
      endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
      lightModel: 'qwen-turbo',
      label: 'Qwen'
    },
    siliconflow: {
      endpoint: 'https://api.siliconflow.cn/v1/chat/completions',
      lightModel: 'Qwen/Qwen2.5-7B-Instruct',
      label: 'SiliconFlow'
    },
    openrouter: {
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      lightModel: 'google/gemini-2.0-flash-lite-001',
      label: 'OpenRouter'
    }
  };

  static guessProviderByKey(key: string, fallbackProvider = 'auto'): ProviderProfile {
    const k = String(key || '').trim();
    if (fallbackProvider && fallbackProvider !== 'auto' && this.PROVIDER_MAP[fallbackProvider]) {
      return this.PROVIDER_MAP[fallbackProvider];
    }
    if (/^AIza[0-9A-Za-z\-_]{16,}/.test(k)) return this.PROVIDER_MAP.gemini;
    if (/^sk-ant-/i.test(k)) return this.PROVIDER_MAP.claude;
    if (/^sk-or-/.test(k)) return this.PROVIDER_MAP.openrouter;
    if (/^sk-proj-/.test(k)) return this.PROVIDER_MAP.openai;
    return this.PROVIDER_MAP.deepseek;
  }

  /** 根据已有端点推断该厂商最轻量的解析模型 */
  static inferLightModel(endpoint: string, fallbackModel = ''): string {
    const raw = String(endpoint || '').trim().toLowerCase();
    if (raw) {
      let targetHost = raw;
      try {
        targetHost = new URL(raw).hostname.toLowerCase();
      } catch {
        // 保留原始文本用于子串匹配
      }
      for (const prov of Object.values(this.PROVIDER_MAP)) {
        if (!prov?.endpoint) continue;
        let provHost = '';
        try {
          provHost = new URL(prov.endpoint).hostname.toLowerCase();
        } catch {
          provHost = String(prov.endpoint).toLowerCase();
        }
        if (provHost && (targetHost === provHost || raw.includes(provHost))) {
          return prov.lightModel;
        }
      }
    }
    return fallbackModel || 'gemini-flash-lite-latest';
  }

  /** 本地极速解析：兼容 JSON、key|https://...|model、.env 以及任意符号分隔格式 */
  static parseLocally(
    rawText: string,
    defaultProvider = 'auto',
    shiftCount = 3,
    startIndex = 0
  ): ImportedApiNodeDraft[] {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) return [];

    // 1. 尝试直接解析标准 JSON 数组或对象
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown> | Array<Record<string, unknown>>;
        const arr: Array<Record<string, unknown>> = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.nodes)
          ? (parsed.nodes as Array<Record<string, unknown>>)
          : [parsed];
        const valid = arr
          .filter(item => item && (item.apiKey || item.key || item.token))
          .map((item, i): ImportedApiNodeDraft => {
            const key = String(item.apiKey || item.key || item.token).trim();
            const prov = this.guessProviderByKey(key, defaultProvider);
            return {
              name: String(item.name || `${prov.label}-导入#${startIndex + i + 1}`),
              apiKey: key,
              endpoint: String(item.endpoint || item.baseUrl || item.url || prov.endpoint),
              model: String(item.model || prov.lightModel),
              roles: normalizeRoleList(item.roles),
              shiftIndex: ((startIndex + i) % Math.max(1, shiftCount)) + 1,
              maxCallsPerShift: Number(item.maxCallsPerShift) || 4,
              cooldownSec: Number(item.cooldownSec) || 20,
              enabled: true
            };
          });
        if (valid.length > 0) return valid;
      } catch {
        // 非标准 JSON 回退后续文本解析
      }
    }

    const results: ImportedApiNodeDraft[] = [];
    const seenKeys = new Set<string>();
    const pushNode = (key: string, customEndpoint = '', customModel = '', tag = '导入'): void => {
      const cleanKey = String(key || '').trim();
      if (!cleanKey || seenKeys.has(cleanKey)) return;
      seenKeys.add(cleanKey);
      const prov = this.guessProviderByKey(cleanKey, defaultProvider);
      const idx = startIndex + results.length;
      results.push({
        name: `${prov.label}-${tag}#${idx + 1}`,
        apiKey: cleanKey,
        endpoint: customEndpoint || prov.endpoint,
        model: customModel || prov.lightModel,
        roles: [...DEFAULT_ROLES],
        shiftIndex: (idx % Math.max(1, shiftCount)) + 1,
        maxCallsPerShift: 4,
        cooldownSec: 20,
        enabled: true
      });
    };

    // 2. 先识别标准三段式 key|https://endpoint|model
    const remainingLines: string[] = [];
    for (const line of trimmed.replace(/\r\n/g, '\n').split('\n')) {
      const tLine = line.trim();
      if (/^[^|\s]+\s*\|\s*https?:\/\/[^|\s]+/i.test(tLine)) {
        const parts = tLine.split('|').map(s => s.trim());
        const key = parts[0].replace(/^["'`]+|["'`]+$/g, '');
        if (key.length >= 10) {
          pushNode(key, parts[1] || '', parts[2] || '', '批量');
          continue;
        }
      }
      remainingLines.push(line);
    }

    // 3. 通用任意符号分隔解析
    let scanText = remainingLines.join('\n');
    scanText = scanText.replace(/https?:\/\/[^\s"'<>|]+/gi, ' ');
    scanText = scanText.replace(
      /([^\s])(?=(?:AIza|sk-(?:or-|proj-|ant-|svcacct-)?|gsk_|xai-|nvapi-|hf_))/g,
      '$1 '
    );
    const normalizedTokens = scanText
      .replace(/(?:-{3,}|_{3,}|\.{2,})/g, ' ')
      .replace(/[^A-Za-z0-9_\-.]+/g, ' ')
      .split(/\s+/)
      .map(t => t.replace(/^[-_.]+|[-_.]+$/g, ''))
      .filter(Boolean);

    const knownPrefixRe =
      /^(?:AIza[0-9A-Za-z\-_]{16,}|sk-(?:or-|proj-|ant-|svcacct-)?[0-9A-Za-z\-_]{12,}|(?:gsk_|xai-|nvapi-|hf_|ak-|pk-|key-)[0-9A-Za-z\-_.]{10,})$/i;

    for (const candidateKey of normalizedTokens) {
      if (/^bearer$/i.test(candidateKey)) continue;
      if (
        /^(?:gemini|deepseek|gpt|claude|qwen|llama|mistral|anthropic|openai|model|version|v?\d+\.\d+)/i.test(
          candidateKey
        )
      ) {
        continue;
      }
      const isKnownPrefix = knownPrefixRe.test(candidateKey);
      const isGenericKey =
        candidateKey.length >= 12 &&
        /^[A-Za-z0-9_\-.]+$/.test(candidateKey) &&
        /[A-Za-z]/.test(candidateKey) &&
        /[0-9]/.test(candidateKey);

      if (isKnownPrefix || isGenericKey) {
        pushNode(candidateKey, '', '', '导入');
      }
    }

    return results;
  }

  /** 使用最轻量模型解析用户以任意形式提供的 API 文件/杂乱文本 */
  static async parseWithLightweightAI(params: {
    rawText: string;
    bootstrapKey?: string;
    defaultProvider?: string;
    poolNodes?: ApiNodeConfig[];
    relayEngine?: RelayExecutorLike | null;
    shiftCount?: number;
    startIndex?: number;
    signal?: AbortSignal | null;
    parseJson?: (text: string) => unknown;
  }): Promise<ImportedApiNodeDraft[]> {
    const {
      rawText,
      bootstrapKey = '',
      defaultProvider = 'auto',
      poolNodes = [],
      relayEngine,
      shiftCount = 3,
      startIndex = 0,
      signal = null,
      parseJson = parseJsonLoose
    } = params;

    if (!relayEngine || typeof relayEngine.callOpenAiCompatible !== 'function') {
      throw new Error('轻量 AI 解析缺少可用的调用引擎实例');
    }

    let parserEndpoint = '';
    let parserKey = String(bootstrapKey || '').trim();
    let parserModel = '';

    if (parserKey) {
      const prov = this.guessProviderByKey(parserKey, defaultProvider);
      parserEndpoint = prov.endpoint;
      parserModel = prov.lightModel;
    } else {
      const existing = poolNodes.find(n => n.enabled && n.apiKey && n.apiKey.trim());
      if (existing) {
        parserKey = existing.apiKey.trim();
        parserEndpoint = existing.endpoint;
        parserModel = this.inferLightModel(existing.endpoint, existing.model);
      } else {
        const firstMatch = String(rawText || '').match(
          /(?:AIza[0-9A-Za-z\-_]{16,}|sk-(?:or-|proj-|ant-|svcacct-)?[0-9A-Za-z\-_]{12,}|(?:gsk_|xai-|nvapi-|hf_)[0-9A-Za-z\-_.]{10,})/
        );
        if (firstMatch) {
          parserKey = firstMatch[0];
          const prov = this.guessProviderByKey(parserKey, defaultProvider);
          parserEndpoint = prov.endpoint;
          parserModel = prov.lightModel;
        }
      }
    }

    if (!parserKey) {
      throw new Error(
        '请先在「引导解析 Key」输入一个可用的 API Key，或在排班池中先保存至少一个带 Key 的节点，再启用轻量 AI 智能解析'
      );
    }

    const parserNode: Partial<ApiNodeConfig> = {
      name: '轻量AI导入助手',
      endpoint: parserEndpoint,
      apiKey: parserKey,
      model: parserModel
    };

    const systemPrompt = [
      '你是一个极速 API 配置提取器。用户会给你一段任意格式（空格、逗号、表格、Markdown、.env、JSON、杂乱备忘录等）的 API 文件内容。',
      '请提取其中所有 API 密钥及其可能附带的接口地址(endpoint)、模型名(model)与别名(name)。',
      '若未写明 endpoint 或 model，请根据 Key 前缀合理补全（如 AIza 开头用 https://generativelanguage.googleapis.com/v1beta/openai/chat/completions 与 gemini-flash-lite-latest；sk-ant- 开头用 https://api.anthropic.com/v1/messages 与 claude-3-5-haiku-latest；sk- 开头默认用对应厂商 OpenAI 兼容端点）。',
      '请严格只输出一个 JSON 对象，不要包含 Markdown 代码块：',
      '{ "nodes": [{ "name": "别名", "apiKey": "密钥", "endpoint": "完整URL", "model": "模型ID" }] }'
    ].join('\n');

    const fullText = String(rawText || '');
    const chunkSize = 12000;
    const chunks: string[] = [];
    for (let pos = 0; pos < fullText.length; pos += chunkSize) {
      chunks.push(fullText.slice(pos, pos + chunkSize));
    }

    const allExtracted: Array<Record<string, unknown>> = [];
    for (const piece of chunks) {
      const res = await relayEngine.callOpenAiCompatible(
        parserNode,
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `请提取以下文本中的全部 API 节点：\n\n${piece}` }
        ],
        'low',
        signal
      );
      const parsedObj = parseJson(res.text) as Record<string, unknown> | Array<Record<string, unknown>> | null;
      const arr = Array.isArray((parsedObj as Record<string, unknown> | null)?.nodes)
        ? ((parsedObj as Record<string, unknown>).nodes as Array<Record<string, unknown>>)
        : Array.isArray(parsedObj)
        ? parsedObj
        : [];
      allExtracted.push(...arr);
    }

    const deduped: Array<Record<string, unknown> & { apiKey: string }> = [];
    const seenKeys = new Set<string>();
    for (const item of allExtracted) {
      const cleanKey = String(item?.apiKey || '').trim();
      if (!cleanKey || seenKeys.has(cleanKey)) continue;
      seenKeys.add(cleanKey);
      deduped.push({ ...item, apiKey: cleanKey });
    }

    return deduped.map((item, i): ImportedApiNodeDraft => {
      const prov = this.guessProviderByKey(item.apiKey, defaultProvider);
      const idx = startIndex + i;
      return {
        name: String(item.name || `${prov.label}-AI导入#${idx + 1}`),
        apiKey: item.apiKey,
        endpoint: String(item.endpoint || prov.endpoint),
        model: String(item.model || prov.lightModel),
        roles: [...DEFAULT_ROLES],
        shiftIndex: (idx % Math.max(1, shiftCount)) + 1,
        maxCallsPerShift: 4,
        cooldownSec: 20,
        enabled: true
      };
    });
  }
}

/* ----------------------------------------------------------------------------
 * 3. SwarmCheckpointStore（断点存档与恢复存储，依赖注入 IStorageAdapter）
 * ---------------------------------------------------------------------------- */

/** 断点存档与恢复存储 */
export class SwarmCheckpointStore {
  static readonly NAMESPACE = 'checkpoints';
  static readonly KEY_LATEST = 'latest_run';

  constructor(private readonly storage: IStorageAdapter) {}

  async save(snapshot: Record<string, unknown>): Promise<boolean> {
    try {
      await this.storage.writeRecord(SwarmCheckpointStore.NAMESPACE, SwarmCheckpointStore.KEY_LATEST, {
        ...snapshot,
        savedAt: Date.now()
      });
      return true;
    } catch {
      return false;
    }
  }

  async load(): Promise<SwarmCheckpointSnapshot | null> {
    try {
      const data = await this.storage.readRecord<Record<string, unknown>>(
        SwarmCheckpointStore.NAMESPACE,
        SwarmCheckpointStore.KEY_LATEST
      );
      if (!data || typeof data !== 'object') return null;

      const rawDebate = Array.isArray(data.debateHistory) ? data.debateHistory : [];
      const debateHistory = rawDebate.map(entry => {
        const ledger = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
        return {
          ...ledger,
          consultations: Array.isArray(ledger.consultations) ? ledger.consultations : [],
          userApprovalRecords: Array.isArray(ledger.userApprovalRecords) ? ledger.userApprovalRecords : [],
          skippedByUser: Boolean(ledger.skippedByUser)
        };
      });

      const rawMilestoneMode = String(data.milestoneMode || '');
      const milestoneMode: 'auto' | 'single' | 'multi' =
        rawMilestoneMode === 'single' || rawMilestoneMode === 'multi' ? rawMilestoneMode : 'auto';
      const rawRoadmap =
        data.roadmap && typeof data.roadmap === 'object' && Array.isArray((data.roadmap as Record<string, unknown>).milestones)
          ? (data.roadmap as Record<string, unknown>)
          : null;

      return {
        ...data,
        lang: I18nManager.normalizeLang(typeof data.lang === 'string' ? data.lang : undefined),
        debateMode: data.debateMode === 'co_create' ? 'co_create' : 'critique_only',
        userRedlines: Array.isArray(data.userRedlines) ? data.userRedlines.map(r => String(r)) : [],
        debateHistory,
        milestoneMode,
        targetMilestones: Math.max(0, Number(data.targetMilestones) || 0),
        pauseBetweenMilestones: Boolean(data.pauseBetweenMilestones),
        roadmap: rawRoadmap,
        currentMilestoneIndex: Math.max(0, Number(data.currentMilestoneIndex) || 0),
        frozenFiles: Array.isArray(data.frozenFiles) ? data.frozenFiles.map(f => String(f)) : [],
        milestoneSnapshots: Array.isArray(data.milestoneSnapshots) ? data.milestoneSnapshots : [],
        regressionAssertions: Array.isArray(data.regressionAssertions) ? data.regressionAssertions : []
      };
    } catch {
      return null;
    }
  }

  async clear(): Promise<void> {
    try {
      await this.storage.deleteRecord(SwarmCheckpointStore.NAMESPACE, SwarmCheckpointStore.KEY_LATEST);
    } catch {
      // 忽略清理异常
    }
  }
}

/* ----------------------------------------------------------------------------
 * 4. SkillHubStore（开源 Skill 技能与资源库，依赖注入 Storage + Transport）
 * ---------------------------------------------------------------------------- */

/** 著名开源 Skill 技能与资源库：离线存储 + GitHub/jsDelivr 一键下载与三遍漏斗蒸馏器 */
export class SkillHubStore {
  static readonly NAMESPACE = 'skills';

  static readonly FEATURED_REPOS: readonly FeaturedSkillRepo[] = [
    {
      repo: 'anthropics/skills',
      branch: 'main',
      title: 'Anthropic 官方 Agent Skills',
      category: '官方标杆',
      desc: '覆盖文档生成（DOCX/PDF/PPTX/XLSX）、前端设计、创意与企业级工作流规范。'
    },
    {
      repo: 'obra/superpowers',
      branch: 'main',
      title: 'Superpowers 工程技能库',
      category: '研发方法论',
      desc: '包含任务规划、TDD 测试驱动开发、系统化排障与严格代码审查全套技能。'
    },
    {
      repo: 'VoltAgent/awesome-agent-skills',
      branch: 'main',
      title: 'Awesome Agent Skills 总目录',
      category: '综合大全',
      desc: '汇总社区与各大研发团队的实战 Agent Skills 精华目录与最佳实践。'
    },
    {
      repo: 'multica-ai/andrej-karpathy-skills',
      branch: 'main',
      title: 'Karpathy 极简编码准则',
      category: '精简代码',
      desc: '抑制过度设计与冗余改动的高信噪比编码与重构原则。'
    },
    {
      repo: 'addyosmani/agent-skills',
      branch: 'main',
      title: 'Addy Osmani 工程质检技能',
      category: '前端与性能',
      desc: '代码评审、简化重构、前端性能优化与安全核查清单。'
    },
    {
      repo: 'mattpocock/skills',
      branch: 'main',
      title: 'Matt Pocock 架构与交接技能',
      category: '架构设计',
      desc: '访谈式需求澄清、类型安全设计、TDD 与清晰模块交接规范。'
    },
    {
      repo: 'vercel-labs/agent-skills',
      branch: 'main',
      title: 'Vercel Labs 前端工程技能',
      category: '前端框架',
      desc: 'React / Next.js / 现代 Web 应用官方推荐工程规范。'
    },
    {
      repo: 'trailofbits/skills',
      branch: 'main',
      title: 'Trail of Bits 安全审计技能',
      category: '安全审计',
      desc: '专业安全团队沉淀的漏洞排查、静态分析与安全审计工作流。'
    }
  ];

  constructor(
    private readonly storage: IStorageAdapter,
    private readonly transport: ITransportAdapter
  ) {}

  async getAll(): Promise<SkillEntry[]> {
    try {
      const rows = await this.storage.listRecords<SkillEntry>(SkillHubStore.NAMESPACE);
      return [...rows].sort((a, b) => (b.downloadedAt || 0) - (a.downloadedAt || 0));
    } catch {
      return [];
    }
  }

  async saveMany(items: SkillEntry[] = []): Promise<void> {
    for (const it of items) {
      if (it && it.id) {
        await this.storage.writeRecord(SkillHubStore.NAMESPACE, it.id, it);
      }
    }
  }

  async remove(id: string): Promise<void> {
    await this.storage.deleteRecord(SkillHubStore.NAMESPACE, id);
  }

  async clearAll(): Promise<void> {
    await this.storage.clearNamespace(SkillHubStore.NAMESPACE);
  }

  static normalizeRepoSlug(raw: string): string {
    const s = String(raw || '').trim();
    const m = s.match(/(?:github\.com\/)?([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i);
    return m ? m[1].replace(/\.git$/i, '') : '';
  }

  /** 解析 SKILL.md 的 YAML frontmatter 与标题摘要 */
  static parseSkillMarkdown(rawMd: string, fallbackName = 'Skill', repo = 'local', filePath = ''): SkillEntry {
    const text = String(rawMd || '').replace(/\r\n/g, '\n').trim();
    let name = fallbackName;
    let description = '';
    let body = text;

    const fmMatch = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (fmMatch) {
      const fm = fmMatch[1];
      body = (fmMatch[2] || '').trim();
      const nameM = fm.match(/^name\s*:\s*["']?(.+?)["']?\s*$/m);
      const descM = fm.match(/^description\s*:\s*["']?(.+?)["']?\s*$/m);
      if (nameM && nameM[1]) name = nameM[1].trim();
      if (descM && descM[1]) description = descM[1].trim();
    }
    if (!description) {
      const firstPara =
        body
          .split('\n')
          .map(l => l.trim())
          .find(l => l && !l.startsWith('#') && !l.startsWith('```') && !l.startsWith('![')) || '';
      description = firstPara.slice(0, 120);
    }
    if (name === fallbackName) {
      const h1 = body.match(/^#\s+(.+)$/m);
      if (h1 && h1[1]) name = h1[1].trim().slice(0, 60);
    }

    return {
      id: `${repo}::${filePath || name}`.toLowerCase(),
      name,
      description: description || `${repo} 开源技能`,
      repo,
      filePath,
      content: text.slice(0, 18000),
      downloadedAt: Date.now()
    };
  }

  /** 带 jsDelivr 自动镜像兜底的原始文件拉取器 */
  async fetchRawFromGitHub(repo: string, branch: string, filePath: string, signal: AbortSignal | null = null): Promise<string> {
    const cleanPath = String(filePath || '').replace(/^\/+/, '');
    const urls = [
      `https://raw.githubusercontent.com/${repo}/${branch}/${cleanPath}`,
      `https://cdn.jsdelivr.net/gh/${repo}@${branch}/${cleanPath}`
    ];
    let lastErr: unknown = null;
    for (const u of urls) {
      try {
        return await fetchTextViaTransport(this.transport, u, { readTimeoutMs: 30000, signal });
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('拉取失败');
  }

  /** 一键拉取指定 GitHub 仓库中的全部 SKILL.md（无 SKILL.md 时降级拉取 README.md），最多取前 12 个高价值技能 */
  async downloadFromGitHubRepo(
    rawRepo: string,
    preferredBranch = 'main',
    signal: AbortSignal | null = null
  ): Promise<SkillEntry[]> {
    const repo = SkillHubStore.normalizeRepoSlug(rawRepo);
    if (!repo) throw new Error('请输入合法的 GitHub 仓库格式，如 anthropics/skills');

    let branch = preferredBranch || 'main';
    let skillPaths: string[] = [];

    for (const br of Array.from(new Set([branch, 'main', 'master']))) {
      try {
        const treeUrl = `https://api.github.com/repos/${repo}/git/trees/${br}?recursive=1`;
        const treeText = await fetchTextViaTransport(this.transport, treeUrl, {
          headers: { Accept: 'application/vnd.github+json' },
          readTimeoutMs: 30000,
          signal
        });
        const treeData = JSON.parse(treeText || '{}') as { tree?: Array<{ type?: string; path?: string }> };
        if (Array.isArray(treeData?.tree)) {
          branch = br;
          skillPaths = treeData.tree
            .filter(node => node.type === 'blob' && typeof node.path === 'string' && /(?:^|\/)SKILL\.md$/i.test(node.path))
            .map(node => node.path as string);
          if (skillPaths.length === 0) {
            skillPaths = treeData.tree
              .filter(
                node =>
                  node.type === 'blob' &&
                  typeof node.path === 'string' &&
                  /(?:^|\/)(?:README|CLAUDE|AGENTS)\.md$/i.test(node.path)
              )
              .map(node => node.path as string)
              .slice(0, 3);
          }
          break;
        }
      } catch {
        // 尝试下一候选分支
      }
    }

    let usedFallbackPaths = false;
    if (skillPaths.length === 0) {
      usedFallbackPaths = true;
      skillPaths = ['SKILL.md', 'README.md'];
    }

    const picked = skillPaths.slice(0, 12);
    const branchesToTry = usedFallbackPaths && branch !== 'master' ? [branch, 'master'] : [branch];
    const downloaded: SkillEntry[] = [];
    for (const br of branchesToTry) {
      for (const p of picked) {
        try {
          const md = await this.fetchRawFromGitHub(repo, br, p, signal);
          if (!md || md.trim().length < 20) continue;
          const folderName = p.includes('/') ? p.split('/').slice(-2, -1)[0] : repo.split('/')[1];
          downloaded.push(SkillHubStore.parseSkillMarkdown(md, folderName || repo, repo, p));
        } catch {
          // 跳过单个不可读文件
        }
      }
      if (downloaded.length > 0) break;
    }

    if (downloaded.length === 0) {
      throw new Error('未能拉取到有效 SKILL.md / README.md（请检查网络或稍后重试）');
    }
    await this.saveMany(downloaded);
    return downloaded;
  }

  /** 构造 Skill 三遍漏斗蒸馏交接包（供内置 API 或网页订阅版大模型共用） */
  static buildDistillHandoffPackage(skills: SkillEntry[] = [], lang = 'zh-CN'): string {
    const list = Array.isArray(skills) ? skills.filter(Boolean) : [];
    const isEn = String(lang || '').toLowerCase().startsWith('en');
    const sourceBlocks = list
      .map(
        (s, idx) =>
          `### Source Skill #${idx + 1}: ${s.name} (${s.repo || 'local'})\n${String(s.content || '').slice(0, 14000)}`
      )
      .join('\n\n---\n\n');

    if (isEn) {
      return [
        '# 3-Pass Funnel Skill Distillation Package',
        'You are a Senior Knowledge Distillation Architect. Compress the verbose source skill(s) below into ultra-dense **Micro Skill Cards** (500–1000 characters per card) so 2K/4K local small models can load them safely without context overflow.',
        '## Mandatory 3-Pass Funnel:',
        '1. **Pass 1 (Coarse Filter & Index)**: Strip greetings, motivation stories, redundant prose, and boilerplate tutorials.',
        '2. **Pass 2 (Hard-Bone Extraction)**: Keep only architecture patterns, non-negotiable redlines, concrete anti-patterns, and exact interface/file signatures.',
        '3. **Pass 3 (Disambiguation & Contract Lock)**: Resolve any overlap or conflict across skills and emit authoritative Micro Skill Cards (strictly 500–1000 chars each).',
        '## Strict JSON Output Protocol (No Markdown fence or extra commentary):',
        '```json',
        '{ "cards": [{ "name": "Concise Micro Card Name", "description": "One-sentence scope (<=60 chars)", "content": "500-1000 char high-density rules, redlines, anti-patterns & signatures" }] }',
        '```',
        '## Source Skills:',
        sourceBlocks
      ].join('\n\n');
    }

    return [
      '# 🌪️ Skill 三遍漏斗蒸馏交接包',
      '你是资深工程规范蒸馏专家。请将下方冗长的开源 Skill 资料压缩为高密度《微缩技能卡》（每张严格控制在 500~1000 字），确保 2K/4K 手机本地小模型可直接挂载且绝不爆窗。',
      '## 必须严格执行三遍漏斗蒸馏：',
      '1. **第一遍（粗筛建目砍废话）**：剔除寒暄背景、泛泛而谈的说教、重复示例与冗余解释。',
      '2. **第二遍（抽硬骨头）**：只保留核心架构模式、不可突破的硬红线、典型反例避坑与精确接口/文件签名。',
      '3. **第三遍（消歧拍板定契约）**：合并多个技能间的重叠或冲突规则，产出权威、无歧义的《微缩技能卡》（每张 500~1000 字）。',
      '## 严格 JSON 输出协议（禁止输出多余解释）：',
      '```json',
      '{ "cards": [{ "name": "精简微缩技能卡名称", "description": "一句话适用范围(40字内)", "content": "500~1000字高密度硬核规范：架构模式 / 核心红线 / 反例 / 签名" }] }',
      '```',
      '## 待蒸馏原始技能内容：',
      sourceBlocks
    ].join('\n\n');
  }

  /** 解析蒸馏 JSON 并封装为带 isDistilled: true 标记的微缩技能卡 */
  static parseDistilledCardsResponse(rawText: string, sourceSkills: SkillEntry[] = []): SkillEntry[] {
    const parsed = parseJsonLoose(rawText) as Record<string, unknown> | Array<Record<string, unknown>> | null;
    const rawCards: Array<Record<string, unknown>> = Array.isArray((parsed as Record<string, unknown> | null)?.cards)
      ? ((parsed as Record<string, unknown>).cards as Array<Record<string, unknown>>)
      : Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && 'content' in parsed
      ? [parsed]
      : [];

    if (rawCards.length === 0) {
      throw new Error('未在回复中识别到有效的 cards 数组');
    }
    const sourceNames = sourceSkills.map(s => s?.name).filter((n): n is string => Boolean(n));
    const now = Date.now();
    const cards: SkillEntry[] = rawCards
      .filter(c => c && String(c.content || '').trim().length >= 30)
      .map((c, idx) => {
        const cleanContent = String(c.content || '').trim().slice(0, 1400);
        const cleanName = String(c.name || `微缩技能卡 #${idx + 1}`).trim().slice(0, 60);
        return {
          id: `distilled::${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          name: cleanName,
          description: String(c.description || `蒸馏自：${sourceNames.slice(0, 3).join('、')}`).trim().slice(0, 120),
          repo: 'distilled',
          filePath: 'MICRO_SKILL.md',
          content: cleanContent,
          isDistilled: true,
          charCount: cleanContent.length,
          sourceSkillNames: sourceNames,
          downloadedAt: now
        };
      });
    if (cards.length === 0) {
      throw new Error('未识别到有效内容（每张微缩技能卡须不少于 30 字符）');
    }
    return cards;
  }

  /** 使用内置 API（或模拟模式）一键执行三遍漏斗蒸馏并落盘存储 */
  async distillWithBuiltInApi(params: {
    skills: SkillEntry[];
    relayEngine?: RelayExecutorLike | null;
    isSimulation?: boolean;
    lang?: string;
    signal?: AbortSignal | null;
    simulationHandler?: () => Promise<{ text: string; finishReason?: string }>;
  }): Promise<SkillEntry[]> {
    const {
      skills = [],
      relayEngine,
      isSimulation = true,
      lang = 'zh-CN',
      signal = null,
      simulationHandler
    } = params;

    if (!Array.isArray(skills) || skills.length === 0) {
      throw new Error('请先选择至少 1 个技能');
    }
    if (!relayEngine || typeof relayEngine.executeWithRelay !== 'function') {
      throw new Error('技能蒸馏缺少可用的执行引擎实例');
    }

    const pkg = SkillHubStore.buildDistillHandoffPackage(skills, lang);
    const isEn = String(lang || '').toLowerCase().startsWith('en');

    const defaultSimHandler = async (): Promise<{ text: string; finishReason: string }> => {
      await delayMs(320, signal);
      const mergedTitle =
        skills.length === 1
          ? `${skills[0].name} (微缩版)`
          : `${skills[0].name} 等${skills.length}项融合微缩卡`;
      const sampleBody = isEn
        ? `[Architecture] Enforce modular separation and explicit contracts across ${skills.map(s => s.name).join(', ')}.\n[Redlines] Zero placeholders/TODOs; preserve verified interfaces; validate all edge inputs before mutation.\n[Anti-Patterns] Avoid monolithic files, implicit globals, and unverified refactors.\n[Signatures] Export deterministic pure functions and schema-aligned JSON/ESM entry points.`
        : `【架构模式】融合 ${skills.map(s => s.name).join('、')} 核心规范：严格分层解耦，所有跨文件依赖通过显式契约对齐。\n【核心红线】1. 严禁 TODO/空壳占位符；2. 变更已有接口前必须核验下游引用；3. 关键状态流转必须带边界兜底。\n【反例避坑】禁止整文件盲目重写、禁止隐式全局状态污染、禁止跳过沙箱语法校验。\n【签名约定】统一导出纯净 ESM 函数/类与标准 JSON 契约结构，确保 2K/4K 小模型零爆窗直接执行。`;
      return {
        text: JSON.stringify({
          cards: [
            {
              name: mergedTitle,
              description: isEn ? '3-pass distilled micro skill card' : '三遍漏斗蒸馏产出的高密度微缩技能卡',
              content: sampleBody
            }
          ]
        }),
        finishReason: 'stop'
      };
    };

    const res = await relayEngine.executeWithRelay({
      taskLabel: 'Skill 三遍漏斗蒸馏',
      role: 'architect',
      computeTier: 'medium',
      systemPrompt: isEn
        ? 'Execute the 3-pass funnel distillation and return strict JSON { "cards": [...] } with 500-1000 chars per card.'
        : '请严格执行三遍漏斗蒸馏，仅输出合法 JSON { "cards": [...] }，每张微缩技能卡控制在 500~1000 字。',
      userPrompt: pkg,
      outputMode: 'json',
      maxRelayBatons: 2,
      signal,
      simulationHandler: isSimulation ? simulationHandler ?? defaultSimHandler : null
    });

    const cards = SkillHubStore.parseDistilledCardsResponse(res.content, skills);
    await this.saveMany(cards);
    return cards;
  }
}

/* ----------------------------------------------------------------------------
 * 5. BrickQuarantineGate（预制积木四道安全检疫网关）
 * ---------------------------------------------------------------------------- */

/** 预制积木四道安全检疫网关（元检 / 毒理后门 / 耦合复杂度 / 断网沙箱真跑） */
export class BrickQuarantineGate {
  static readonly ALLOWED_LICENSES: ReadonlySet<string> = new Set([
    'mit',
    'apache-2.0',
    'bsd-2-clause',
    'bsd-3-clause',
    'isc',
    'unlicense',
    'cc0-1.0'
  ]);

  static _isPrivateIpv4(ip: string): boolean {
    const parts = String(ip || '')
      .split('.')
      .map(n => parseInt(n, 10));
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    return false;
  }

  static _measureStructureMetrics(code: string): {
    lines: number;
    chars: number;
    importsCount: number;
    maxFnLines: number;
    maxBraceDepth: number;
  } {
    const text = String(code || '').replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    const relImportMatches =
      text.match(/\b(?:import\s+(?:[\s\S]*?\s+from\s+)?|require\s*\(\s*)['"]\.\.?\/[^'"]+['"]/g) || [];
    const importsCount = relImportMatches.length;

    const regexPrecedingKeywords = new Set([
      'return',
      'case',
      'throw',
      'else',
      'do',
      'in',
      'instanceof',
      'typeof',
      'void',
      'delete',
      'new',
      'yield',
      'await',
      'of'
    ]);
    let depth = 0;
    let maxBraceDepth = 0;
    let inStr: string | null = null;
    let inLineComment = false;
    let inBlockComment = false;
    let inRegex = false;
    let inRegexClass = false;
    let canStartRegex = true;
    let afterDot = false;
    let lineNo = 1;
    const fnStarts: Array<{ depth: number; startLine: number }> = [];
    let maxFnLines = 0;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      if (ch === '\n') {
        lineNo++;
        inLineComment = false;
        if (inRegex) {
          inRegex = false;
          inRegexClass = false;
        }
        continue;
      }
      if (inLineComment) continue;
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i++;
        }
        continue;
      }
      if (inStr) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === inStr) {
          inStr = null;
          canStartRegex = false;
          afterDot = false;
        }
        continue;
      }
      if (inRegex) {
        if (ch === '\\') {
          if (i + 1 < text.length && text[i + 1] !== '\n') i++;
          continue;
        }
        if (ch === '[' && !inRegexClass) {
          inRegexClass = true;
          continue;
        }
        if (ch === ']' && inRegexClass) {
          inRegexClass = false;
          continue;
        }
        if (ch === '/' && !inRegexClass) {
          inRegex = false;
          canStartRegex = false;
          afterDot = false;
        }
        continue;
      }
      if (ch === '/' && next === '/') {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
      if (ch === '/') {
        if (canStartRegex) {
          inRegex = true;
          inRegexClass = false;
        } else {
          canStartRegex = true;
          afterDot = false;
        }
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        inStr = ch;
        afterDot = false;
        continue;
      }
      if (/\s/.test(ch)) continue;

      if (ch === '{') {
        const lookback = text.slice(Math.max(0, i - 120), i);
        const isFnOpen =
          /(?:function\b[^{};]*\([^)]*\)|=>\s*|\b[A-Za-z_$][\w$]*\s*\([^)]*\)\s*)$/.test(lookback.trim()) &&
          !/\b(?:if|for|while|switch|catch)\s*\([^)]*\)\s*$/.test(lookback.trim());
        depth++;
        if (depth > maxBraceDepth) maxBraceDepth = depth;
        if (isFnOpen) {
          fnStarts.push({ depth, startLine: lineNo });
        }
        canStartRegex = true;
        afterDot = false;
      } else if (ch === '}') {
        if (fnStarts.length > 0 && fnStarts[fnStarts.length - 1].depth === depth) {
          const fnInfo = fnStarts.pop();
          if (fnInfo) {
            const span = lineNo - fnInfo.startLine + 1;
            if (span > maxFnLines) maxFnLines = span;
          }
        }
        depth = Math.max(0, depth - 1);
        canStartRegex = true;
        afterDot = false;
      } else if (ch === '(' || ch === '[') {
        canStartRegex = true;
        afterDot = false;
      } else if (ch === ')' || ch === ']') {
        canStartRegex = false;
        afterDot = false;
      } else if (/[A-Za-z_$]/.test(ch)) {
        const start = i;
        while (i + 1 < text.length && /[\w$]/.test(text[i + 1])) i++;
        const word = text.slice(start, i + 1);
        canStartRegex = !afterDot && regexPrecedingKeywords.has(word);
        afterDot = false;
      } else if (/[0-9]/.test(ch)) {
        while (i + 1 < text.length && /[\w.]/.test(text[i + 1])) i++;
        canStartRegex = false;
        afterDot = false;
      } else if (ch === '.') {
        canStartRegex = false;
        afterDot = true;
      } else if ((ch === '+' && next === '+') || (ch === '-' && next === '-')) {
        i++;
        afterDot = false;
      } else {
        canStartRegex = true;
        afterDot = false;
      }
    }

    return {
      lines: lines.length,
      chars: text.length,
      importsCount,
      maxFnLines,
      maxBraceDepth
    };
  }

  /** 执行四道安全检疫网关并返回结构化检疫报告 */
  static async inspectBrick(
    input: BrickInspectInput = {},
    sandboxHooks?: BrickSandboxHooks
  ): Promise<BrickQuarantineReport> {
    const {
      name = '',
      filePath = 'brick.js',
      code = '',
      license = '',
      allowNetwork = false
    } = input;

    const text = String(code || '').replace(/\r\n/g, '\n');
    const trimmed = text.trim();
    const checks: BrickQuarantineCheck[] = [];
    const blockers: string[] = [];
    const warnings: string[] = [];
    const struct = this._measureStructureMetrics(text);

    // 第 1 闸：协议与体积元检
    const gate1Issues: string[] = [];
    if (trimmed.length < 20) {
      const msg = '积木源码为空或不足 20 字符';
      blockers.push(msg);
      gate1Issues.push(msg);
    }
    const byteSize = typeof Blob !== 'undefined' ? new Blob([text]).size : text.length;
    if (byteSize > 200 * 1024) {
      const msg = `积木体积超过 200KB（当前约 ${Math.round(byteSize / 1024)}KB）`;
      warnings.push(msg);
      gate1Issues.push(msg);
    }
    const licNorm = String(license || '').trim().toLowerCase();
    if (licNorm) {
      if (/\b(?:a|l)?gpl(?:-[\d.]+)?\b/i.test(licNorm)) {
        const msg = `检测到 Copyleft 协议 (${license})，商业集成请注意合规`;
        warnings.push(msg);
        gate1Issues.push(msg);
      } else if (!this.ALLOWED_LICENSES.has(licNorm)) {
        const msg = `非标准白名单开源协议 (${license})`;
        warnings.push(msg);
        gate1Issues.push(msg);
      }
    }
    checks.push({
      gate: 'meta_license',
      status: blockers.length > 0 ? 'blocked' : gate1Issues.length > 0 ? 'warn' : 'pass',
      detail:
        gate1Issues.length > 0
          ? gate1Issues.join('；')
          : `体积 ${struct.chars} 字符（${struct.lines} 行），协议${license ? ` ${license}` : '合规'}通过`
    });

    // 第 2 闸：毒理后门静态扫描（高危一票否决）
    const gate2Blockers: string[] = [];
    if (/\beval\s*\(/.test(text)) {
      gate2Blockers.push('检测到高危动态执行调用 eval(');
    }
    if (/\bnew\s+Function\s*\(/.test(text)) {
      gate2Blockers.push('检测到高危动态执行调用 new Function(');
    } else if (/(?:^|[^\w$.])Function\s*\(/.test(text)) {
      gate2Blockers.push('检测到高危动态函数构造调用 Function(');
    }
    if (/\b(?:window|globalThis|self)\s*\[\s*['"`](?:eval|Function)['"`]\s*\]/.test(text)) {
      gate2Blockers.push('检测到间接动态执行变体 window/globalThis["eval"/"Function"]');
    }
    if (/\.constructor\s*\.\s*constructor\b|\[\s*['"`]constructor['"`]\s*\]/.test(text)) {
      gate2Blockers.push('检测到间接动态执行变体 constructor.constructor / ["constructor"]');
    }
    if (/\bimportScripts\s*\(/.test(text)) {
      gate2Blockers.push('检测到高危动态脚本加载调用 importScripts(');
    }
    if (/\b(?:setTimeout|setInterval)\s*\(\s*['"`]/.test(text)) {
      gate2Blockers.push('检测到字符串动态执行 setTimeout/setInterval("...")');
    }

    const rawLines = text.split('\n');
    const longLineIdx = rawLines.findIndex(l => l.length > 1800);
    if (longLineIdx !== -1) {
      gate2Blockers.push(`第 ${longLineIdx + 1} 行长度达 ${rawLines[longLineIdx].length} 字符（疑似压缩/混淆载荷）`);
    }
    if (/\batob\s*\(/.test(text) && /[A-Za-z0-9+/]{401,}={0,2}/.test(text)) {
      gate2Blockers.push('检测到超过 400 位连续 Base64 载荷并伴随 atob 解码');
    }
    const hexEscapes = text.match(/(?:\\x[0-9a-fA-F]{2}|\\u[0-9a-fA-F]{4}|\\u\{[0-9a-fA-F]+\})/g) || [];
    if (hexEscapes.length > 25) {
      gate2Blockers.push(`全文件 \\x/\\u 十六进制转义达 ${hexEscapes.length} 处（超过 25 处阈值）`);
    }

    if (allowNetwork !== true) {
      if (/\bfetch\s*\(/.test(text)) {
        gate2Blockers.push('未声明网络权限时禁止出现 fetch(');
      }
      if (/\bXMLHttpRequest\b/.test(text)) {
        gate2Blockers.push('未声明网络权限时禁止出现 XMLHttpRequest');
      }
      if (/\bnew\s+WebSocket\b/.test(text)) {
        gate2Blockers.push('未声明网络权限时禁止出现 new WebSocket');
      }
      if (/\bEventSource\b/.test(text)) {
        gate2Blockers.push('未声明网络权限时禁止出现 EventSource');
      }
      if (/\bnavigator\.sendBeacon\b/.test(text)) {
        gate2Blockers.push('未声明网络权限时禁止出现 navigator.sendBeacon');
      }
      if (/\bimport\s*\(\s*['"`]https?:\/\//i.test(text)) {
        gate2Blockers.push('未声明网络权限时禁止动态加载远程模块 import("http(s)://...")');
      }
      const ipv4Hits = text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || [];
      const publicIps = ipv4Hits.filter(ip => !this._isPrivateIpv4(ip));
      if (publicIps.length > 0) {
        gate2Blockers.push(`未声明网络权限时检测到硬编码公网 IPv4 地址：${publicIps[0]}`);
      }
    }
    if (/\bdocument\.cookie\b/.test(text)) {
      gate2Blockers.push('检测到敏感 Cookie 读取行为 document.cookie');
    }
    if (/\bindexedDB\b/.test(text)) {
      gate2Blockers.push('检测到敏感持久化存储访问 indexedDB');
    }
    if (
      /(?:Object\.(?:keys|entries|values)|Reflect\.ownKeys)\s*\(\s*(?:(?:window|self|globalThis)\.)?(?:local|session)Storage\b|\b(?:local|session)Storage\s*\.\s*key\s*\(|\bfor\s*\([^)]*\bin\s+(?:(?:window|self|globalThis)\.)?(?:local|session)Storage\b/.test(
        text
      )
    ) {
      gate2Blockers.push('检测到敏感本地存储键遍历行为（localStorage / sessionStorage）');
    }
    if (/worker_ant_(?:swarm_pool|mcp_servers|collective_memory|dopamine_reward|custom_packages)/i.test(text)) {
      gate2Blockers.push('检测到读取应用敏感存储键（worker_ant_*）');
    }
    if (/\bchild_process\b/.test(text) || /\bprocess\.env\b/.test(text)) {
      gate2Blockers.push('检测到高危系统/环境变量访问 child_process 或 process.env');
    }

    blockers.push(...gate2Blockers);
    checks.push({
      gate: 'malware_scan',
      status: gate2Blockers.length > 0 ? 'blocked' : 'pass',
      detail:
        gate2Blockers.length > 0
          ? gate2Blockers.join('；')
          : '未发现动态执行、混淆载荷或未授权外连/敏感窃取特征'
    });

    // 第 3 闸：耦合度与复杂度体检
    const gate3Warnings: string[] = [];
    if (struct.importsCount > 3) {
      gate3Warnings.push(`相对路径 import/require 达 ${struct.importsCount} 个（建议 ≤3 个以保持高内聚）`);
    }
    if (struct.maxFnLines > 180) {
      gate3Warnings.push(`最大函数跨度约 ${struct.maxFnLines} 行（超过 180 行阈值）`);
    }
    if (struct.maxBraceDepth > 6) {
      gate3Warnings.push(`最大大括号嵌套深度达 ${struct.maxBraceDepth} 层（超过 6 层阈值）`);
    }
    warnings.push(...gate3Warnings);
    checks.push({
      gate: 'coupling_complexity',
      status: gate3Warnings.length > 0 ? 'warn' : 'pass',
      detail:
        gate3Warnings.length > 0
          ? gate3Warnings.join('；')
          : `相对依赖 ${struct.importsCount} 个，最大函数 ${struct.maxFnLines} 行，最大嵌套 ${struct.maxBraceDepth} 层`
    });

    // 第 4 闸：断网沙箱真跑验证
    const gate4Blockers: string[] = [];
    const gate4Notes: string[] = [];
    if (gate2Blockers.length > 0) {
      checks.push({
        gate: 'sandbox_exec',
        status: 'blocked',
        detail: '第 2 闸检出高危毒理特征，已禁止送入沙箱运行'
      });
    } else if (trimmed.length < 20) {
      checks.push({
        gate: 'sandbox_exec',
        status: 'blocked',
        detail: '源码为空或不足 20 字符，未满足沙箱运行前置条件'
      });
    } else {
      const safePath = String(filePath || `${name || 'brick'}.js`).trim() || 'brick.js';
      if (sandboxHooks?.sandboxSelfCheck) {
        const staticRes = sandboxHooks.sandboxSelfCheck(safePath, text);
        if (!staticRes.pass) {
          gate4Blockers.push(...(staticRes.errors || [staticRes.detail || '静态语法体检未通过']));
        } else {
          gate4Notes.push(staticRes.detail || '静态语法通过');
          if (Array.isArray(staticRes.lazyStubWarnings) && staticRes.lazyStubWarnings.length > 0) {
            warnings.push(`检测到 ${staticRes.lazyStubWarnings.length} 处空壳/TODO 占位`);
          }
          const ext = (safePath.split('.').pop() || '').toLowerCase();
          if ((ext === 'js' || ext === 'mjs') && sandboxHooks.runInWorkerSandbox) {
            const workerRes = await sandboxHooks.runInWorkerSandbox(safePath, text, 1500);
            if (!workerRes.skipped && !workerRes.pass) {
              gate4Blockers.push(workerRes.detail || '隔离 Web Worker 执行失败');
            } else if (workerRes.detail) {
              gate4Notes.push(workerRes.detail);
            }
          }
        }
      } else {
        const basicRes = checkBasicDelimiterBalance(text);
        if (!basicRes.pass) {
          gate4Blockers.push(basicRes.detail);
        } else {
          gate4Notes.push(basicRes.detail);
        }
      }
      blockers.push(...gate4Blockers);
      checks.push({
        gate: 'sandbox_exec',
        status: gate4Blockers.length > 0 ? 'blocked' : 'pass',
        detail: gate4Blockers.length > 0 ? gate4Blockers.join('；') : gate4Notes.join(' + ')
      });
    }

    const riskLevel: 'safe' | 'warn' | 'blocked' =
      blockers.length > 0 ? 'blocked' : warnings.length > 0 ? 'warn' : 'safe';
    const passed = blockers.length === 0;
    let score = 100 - blockers.length * 35 - warnings.length * 10;
    if (!passed) score = Math.min(45, score);
    score = Math.max(0, Math.min(100, score));

    return {
      passed,
      riskLevel,
      score,
      checks,
      blockers,
      warnings,
      metrics: {
        lines: struct.lines,
        chars: struct.chars,
        importsCount: struct.importsCount,
        maxFnLines: struct.maxFnLines
      }
    };
  }
}

/* ----------------------------------------------------------------------------
 * 6. BrickRegistryStore（成熟包白名单与预制积木注册表 + 0 Token 参数注入装配器）
 * ---------------------------------------------------------------------------- */

export interface BrickRegistryStoreOptions {
  catalog?: ExternalCatalogLike | null;
  sandboxHooks?: BrickSandboxHooks;
  extractInterfaceSummary?: (filePath: string, code: string) => string;
}

export interface BrickImportInput {
  name?: string;
  filePath?: string;
  code?: string;
  license?: string;
  source?: string;
  allowNetwork?: boolean;
  category?: string;
  description?: string;
}

export interface BrickImportResult {
  accepted: boolean;
  saved: boolean;
  brick: BrickEntry | null;
  quarantineReport: BrickQuarantineReport;
}

export interface BrickAssemblyResult {
  code: string;
  appliedKeys: string[];
  summary: string;
}

interface ConfigObjectBounds {
  braceStart: number;
  braceEnd: number;
  frozenIdx: number;
}

interface TopLevelConfigEntry {
  key: string;
  valueStart: number;
  valueEnd: number;
  rawValue: string;
  comment: string;
}

function fallbackExtractInterfaceSummary(filePath: string, code: string): string {
  const lines = String(code || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const exportsList: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^export\s+(?:default\s+)?(?:async\s+)?(?:class|function|const|let|var|interface|type)\b/.test(trimmed)) {
      exportsList.push(trimmed.slice(0, 120));
      if (exportsList.length >= 12) break;
    }
  }
  return exportsList.length > 0 ? exportsList.join('\n') : `Module: ${filePath}`;
}

/** 成熟包白名单与预制积木纯逻辑注册表 + 0 Token 参数注入装配器 */
export class BrickRegistryStore {
  static readonly PACKAGES_STORAGE_KEY = 'worker_ant_custom_packages_v1';
  static readonly NAMESPACE = 'bricks';
  static readonly FROZEN_MARKER = '// === BRICK_CORE_FROZEN ===';

  constructor(
    private readonly storage: IStorageAdapter,
    private readonly transport: ITransportAdapter,
    private readonly options: BrickRegistryStoreOptions = {}
  ) {}

  /** 安全读取外置目录对象（缺失外置文件时返回 null，绝不抛错） */
  getExternalCatalog(): ExternalCatalogLike | null {
    return resolveExternalCatalog(this.options.catalog);
  }

  isCatalogLoaded(): boolean {
    return Boolean(this.getExternalCatalog());
  }

  /** 获取外置内置成熟包列表 */
  getBuiltinPackages(): ApprovedPackageEntry[] {
    const list = this.getExternalCatalog()?.APPROVED_PACKAGES;
    return Array.isArray(list) ? list.map(item => ({ ...item, builtin: true })) : [];
  }

  /** 读取用户自定义成熟包列表 */
  getCustomPackages(): ApprovedPackageEntry[] {
    try {
      const raw = this.storage.getItem(BrickRegistryStore.PACKAGES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed)
        ? (parsed.filter((p): p is ApprovedPackageEntry => Boolean(p && typeof p === 'object' && 'id' in p)) as ApprovedPackageEntry[])
        : [];
    } catch {
      return [];
    }
  }

  /** 合并内置与用户自定义成熟包（按 id 去重，自定义可覆盖同名项） */
  getAllPackages(): ApprovedPackageEntry[] {
    const map = new Map<string, ApprovedPackageEntry>();
    for (const pkg of this.getBuiltinPackages()) {
      if (pkg && pkg.id) map.set(String(pkg.id), pkg);
    }
    for (const pkg of this.getCustomPackages()) {
      if (pkg && pkg.id) map.set(String(pkg.id), { ...pkg, builtin: false });
    }
    return Array.from(map.values());
  }

  saveCustomPackage(pkg: Partial<ApprovedPackageEntry>): ApprovedPackageEntry {
    if (!pkg || !String(pkg.name || pkg.id || '').trim()) {
      throw new Error('成熟包至少需要提供名称或 ID');
    }
    const rawSlug = String(pkg.id || pkg.name)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const id = rawSlug || `pkg_${Date.now().toString(36)}`;
    const normalized: ApprovedPackageEntry = {
      id,
      name: String(pkg.name || id).trim(),
      version: String(pkg.version || 'latest').trim(),
      license: String(pkg.license || 'MIT').trim(),
      category: String(pkg.category || 'Custom').trim(),
      cdnUrl: String(pkg.cdnUrl || '').trim(),
      globalOrImport: String(pkg.globalOrImport || '').trim(),
      summary: String(pkg.summary || '').trim(),
      glueExample: String(pkg.glueExample || '').trim(),
      builtin: false,
      addedAt: Date.now()
    };
    const current = this.getCustomPackages().filter(p => String(p.id) !== id);
    current.push(normalized);
    this.storage.setItem(BrickRegistryStore.PACKAGES_STORAGE_KEY, JSON.stringify(current));
    return normalized;
  }

  removeCustomPackage(id: string): ApprovedPackageEntry[] {
    const target = String(id || '').trim();
    const next = this.getCustomPackages().filter(p => String(p.id) !== target);
    this.storage.setItem(BrickRegistryStore.PACKAGES_STORAGE_KEY, JSON.stringify(next));
    return next;
  }

  /** 生成供产品经理选包与胶水参考的精简成熟包清单 */
  buildPackageCatalogSummary(packages: ApprovedPackageEntry[] | null = null, maxChars = 1800): string {
    const list = Array.isArray(packages) ? packages : this.getAllPackages();
    if (list.length === 0) return '';
    const cap = Math.max(300, Number(maxChars) || 1800);
    const lines: string[] = [];
    let used = 0;
    for (const p of list) {
      const line = `- [${p.id}] ${p.name}@${p.version} (${p.license}, ${p.category}): ${String(p.summary || '').slice(0, 72)} | ${p.globalOrImport || p.cdnUrl}`;
      if (used + line.length + 1 > cap) break;
      lines.push(line);
      used += line.length + 1;
    }
    return lines.join('\n');
  }

  /** 获取外置内置预制积木列表 */
  getBuiltinBricks(): BrickEntry[] {
    const list = this.getExternalCatalog()?.BUILTIN_BRICKS;
    return Array.isArray(list) ? list.map(item => ({ ...item, builtin: true })) : [];
  }

  async getCustomBricks(): Promise<BrickEntry[]> {
    try {
      const rows = await this.storage.listRecords<BrickEntry>(BrickRegistryStore.NAMESPACE);
      return [...rows].sort((a, b) => (b.importedAt || 0) - (a.importedAt || 0));
    } catch {
      return [];
    }
  }

  /** 合并内置与自定义预制积木 */
  async getAllBricks(): Promise<BrickEntry[]> {
    const map = new Map<string, BrickEntry>();
    for (const b of this.getBuiltinBricks()) {
      if (b && b.id) map.set(String(b.id), b);
    }
    for (const b of await this.getCustomBricks()) {
      if (b && b.id) map.set(String(b.id), { ...b, builtin: false });
    }
    return Array.from(map.values());
  }

  async saveBrick(brick: BrickEntry): Promise<BrickEntry> {
    if (!brick || !brick.id) throw new Error('积木对象缺少 id');
    await this.storage.writeRecord(BrickRegistryStore.NAMESPACE, brick.id, brick);
    return brick;
  }

  async removeBrick(id: string): Promise<void> {
    await this.storage.deleteRecord(BrickRegistryStore.NAMESPACE, id);
  }

  async clearCustomBricks(): Promise<void> {
    await this.storage.clearNamespace(BrickRegistryStore.NAMESPACE);
  }

  /** 定位冻结区之前的 export const CONFIG = { ... } 区间范围 */
  static _findConfigObjectBounds(code: string): ConfigObjectBounds | null {
    const text = String(code || '');
    const frozenIdx = text.indexOf(this.FROZEN_MARKER);
    const searchHead = frozenIdx >= 0 ? text.slice(0, frozenIdx) : text;
    const declRe = /export\s+const\s+CONFIG\s*=\s*\{/;
    const match = declRe.exec(searchHead);
    if (!match) return null;
    const braceStart = match.index + match[0].length - 1;
    let depth = 0;
    let inStr: string | null = null;
    let inLineComment = false;
    let inBlockComment = false;
    for (let i = braceStart; i < searchHead.length; i++) {
      const ch = searchHead[i];
      const next = searchHead[i + 1];
      if (inLineComment) {
        if (ch === '\n') inLineComment = false;
        continue;
      }
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i++;
        }
        continue;
      }
      if (inStr) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === '/' && next === '/') {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        inStr = ch;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          return { braceStart, braceEnd: i, frozenIdx };
        }
      }
    }
    return null;
  }

  /** 词法扫描 CONFIG 对象体顶层键值对的精确起止偏移、原始值与同行注释 */
  static _parseTopLevelConfigEntries(configBody: string): TopLevelConfigEntry[] {
    const src = String(configBody || '');
    const len = src.length;
    const entries: TopLevelConfigEntry[] = [];
    let i = 0;

    const skipWsAndComments = (): void => {
      while (i < len) {
        const ch = src[i];
        const next = src[i + 1];
        if (/\s/.test(ch)) {
          i++;
          continue;
        }
        if (ch === '/' && next === '/') {
          i += 2;
          while (i < len && src[i] !== '\n') i++;
          continue;
        }
        if (ch === '/' && next === '*') {
          i += 2;
          while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
          if (i < len) i += 2;
          continue;
        }
        break;
      }
    };

    while (i < len) {
      skipWsAndComments();
      if (i >= len) break;
      if (src[i] === ',') {
        i++;
        continue;
      }

      let key = '';
      if (/[A-Za-z_$]/.test(src[i])) {
        const kStart = i;
        i++;
        while (i < len && /[\w$]/.test(src[i])) i++;
        key = src.slice(kStart, i);
      } else if (src[i] === '"' || src[i] === "'") {
        const q = src[i++];
        const kStart = i;
        while (i < len && src[i] !== q) {
          if (src[i] === '\\') i++;
          i++;
        }
        key = src.slice(kStart, i);
        if (i < len) i++;
      } else {
        while (i < len && src[i] !== ',' && src[i] !== '\n') i++;
        continue;
      }

      skipWsAndComments();
      if (i >= len || src[i] !== ':') {
        while (i < len && src[i] !== ',' && src[i] !== '\n') i++;
        continue;
      }
      i++;
      skipWsAndComments();

      const rawValStart = i;
      let depthBrace = 0;
      let depthBracket = 0;
      let depthParen = 0;
      let inStr: string | null = null;
      let valueEnd = i;
      let lastCodeEnd = i;

      while (i < len) {
        const ch = src[i];
        const next = src[i + 1];
        if (inStr) {
          if (ch === '\\') {
            i += 2;
            lastCodeEnd = Math.min(i, len);
            continue;
          }
          if (ch === inStr) inStr = null;
          i++;
          lastCodeEnd = i;
          continue;
        }
        if (ch === '/' && next === '/') {
          if (depthBrace === 0 && depthBracket === 0 && depthParen === 0) {
            valueEnd = lastCodeEnd;
            break;
          }
          i += 2;
          while (i < len && src[i] !== '\n') i++;
          continue;
        }
        if (ch === '/' && next === '*') {
          i += 2;
          while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
          if (i < len) i += 2;
          continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
          inStr = ch;
          i++;
          lastCodeEnd = i;
          continue;
        }
        if (ch === '{') depthBrace++;
        else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
        else if (ch === '[') depthBracket++;
        else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
        else if (ch === '(') depthParen++;
        else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
        else if (ch === ',' && depthBrace === 0 && depthBracket === 0 && depthParen === 0) {
          valueEnd = lastCodeEnd;
          i++;
          break;
        }

        i++;
        if (!/\s/.test(ch)) {
          lastCodeEnd = i;
        }
        valueEnd = lastCodeEnd;
      }

      let comment = '';
      let cPos = i;
      while (cPos < len && (src[cPos] === ' ' || src[cPos] === '\t')) cPos++;
      if (src[cPos] === '/' && src[cPos + 1] === '/') {
        const cStart = cPos + 2;
        let cEnd = cStart;
        while (cEnd < len && src[cEnd] !== '\n') cEnd++;
        comment = src.slice(cStart, cEnd).trim();
        i = cEnd;
      }

      const sliceRaw = src.slice(rawValStart, valueEnd);
      const rawValue = sliceRaw.trim();
      if (key && rawValue) {
        const leadOffset = sliceRaw.search(/\S/);
        const exactStart = leadOffset >= 0 ? rawValStart + leadOffset : rawValStart;
        const exactEnd = exactStart + rawValue.length;
        entries.push({
          key,
          valueStart: exactStart,
          valueEnd: exactEnd,
          rawValue,
          comment
        });
      }
    }
    return entries;
  }

  /** 安全解析 CONFIG 内的 JS 简单数组字面量（兼容单引号、注释与尾逗号） */
  static _parseJsArrayLiteral(rawVal: string): unknown[] {
    const text = String(rawVal || '').trim();
    try {
      const direct = JSON.parse(text) as unknown;
      if (Array.isArray(direct)) return direct;
    } catch {
      // 回退至 JS 字面量规范化解析
    }

    let normalized = '';
    let inStr: string | null = null;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      if (inStr) {
        if (ch === '\\' && i + 1 < text.length) {
          if (inStr === "'" && next === "'") {
            normalized += "'";
          } else {
            normalized += ch + next;
          }
          i++;
          continue;
        }
        if (ch === inStr) {
          normalized += '"';
          inStr = null;
          continue;
        }
        if (inStr === "'" && ch === '"') {
          normalized += '\\"';
          continue;
        }
        normalized += ch;
        continue;
      }
      if (ch === '/' && next === '/') {
        while (i < text.length && text[i] !== '\n') i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"') {
        inStr = ch;
        normalized += '"';
        continue;
      }
      normalized += ch;
    }

    try {
      const parsed = JSON.parse(normalized.replace(/,\s*\]/g, ']')) as unknown;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  /** 安全解析单/双引号 JS 字符串字面量 */
  static _parseJsStringLiteral(rawVal: string): string {
    const text = String(rawVal || '').trim();
    if (text.startsWith('"') && text.endsWith('"')) {
      try {
        return String(JSON.parse(text));
      } catch {
        return text.slice(1, -1);
      }
    }
    if (text.startsWith("'") && text.endsWith("'")) {
      return text.slice(1, -1).replace(/\\(['"\\nrt])/g, (_match, ch: string) => {
        if (ch === 'n') return '\n';
        if (ch === 'r') return '\r';
        if (ch === 't') return '\t';
        return ch;
      });
    }
    return text;
  }

  /** 从积木顶部 CONFIG 块提取可调参数 Schema */
  static extractConfigSchemaFromCode(code: string): BrickConfigField[] {
    const bounds = this._findConfigObjectBounds(code);
    if (!bounds) return [];
    const inner = String(code || '').slice(bounds.braceStart + 1, bounds.braceEnd);
    const entries = this._parseTopLevelConfigEntries(inner);
    const schema: BrickConfigField[] = [];
    for (const entry of entries) {
      const key = entry.key;
      const rawVal = entry.rawValue;
      const desc = entry.comment || '';
      let type: BrickConfigField['type'] = 'string';
      let defaultVal: unknown = rawVal;
      if (/^(?:true|false)$/.test(rawVal)) {
        type = 'boolean';
        defaultVal = rawVal === 'true';
      } else if (/^-?\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?$/.test(rawVal)) {
        type = 'number';
        if (rawVal.includes('/')) {
          const [num, den] = rawVal.split('/').map(Number);
          defaultVal = den ? Math.round((num / den) * 1000000) / 1000000 : 0;
        } else {
          defaultVal = Number(rawVal);
        }
      } else if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
        type = 'array';
        defaultVal = this._parseJsArrayLiteral(rawVal);
      } else if (
        (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
        (rawVal.startsWith("'") && rawVal.endsWith("'"))
      ) {
        type = 'string';
        defaultVal = this._parseJsStringLiteral(rawVal);
      } else if (rawVal.startsWith('{') && rawVal.endsWith('}')) {
        type = 'object';
        defaultVal = rawVal;
      }
      schema.push({ key, type, defaultVal, desc: desc || `Configurable ${key}` });
    }
    return schema;
  }

  /** 强制四道检疫并入库自定义积木（blocked 拒绝自动入库） */
  async importAndQuarantineBrick(input: BrickImportInput = {}): Promise<BrickImportResult> {
    const {
      name = '',
      filePath = '',
      code = '',
      license = 'MIT',
      source = 'local',
      allowNetwork = false,
      category = 'Custom',
      description = ''
    } = input;

    const normalizedInputPath = normalizeVirtualPath(String(filePath || '').trim());
    const fallbackBaseName = normalizedInputPath
      ? (normalizedInputPath.split('/').pop() || 'customBrick').replace(/\.[^.]+$/, '')
      : 'customBrick';
    const cleanName = String(name || fallbackBaseName).trim() || 'customBrick';
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40) || 'brick';
    const cleanPath =
      normalizedInputPath || normalizeVirtualPath(`modules/${slug}.js`) || `modules/${slug}.js`;

    const report = await BrickQuarantineGate.inspectBrick(
      {
        name: cleanName,
        filePath: cleanPath,
        code,
        license,
        allowNetwork
      },
      this.options.sandboxHooks
    );

    const configSchema = BrickRegistryStore.extractConfigSchemaFromCode(code);
    const extractor = this.options.extractInterfaceSummary ?? fallbackExtractInterfaceSummary;
    const outlineSummary = extractor(cleanPath, code);
    const compactSummary = [
      `Module: ${cleanPath}`,
      configSchema.length > 0 ? `CONFIG keys: ${configSchema.map(c => `${c.key} (${c.type})`).join(', ')}` : '',
      outlineSummary.split('\n').slice(0, 14).join('\n')
    ]
      .filter(Boolean)
      .join('\n');

    if (report.riskLevel === 'blocked') {
      return {
        accepted: false,
        saved: false,
        brick: null,
        quarantineReport: report
      };
    }

    const brick: BrickEntry = {
      id: `custom_${slug}_${Date.now().toString(36)}`,
      name: cleanName,
      category: String(category || 'Custom').trim(),
      defaultPath: cleanPath,
      license: String(license || 'MIT').trim(),
      source: String(source || 'local').trim(),
      description: String(description || `Imported brick (${cleanPath})`).trim(),
      configSchema,
      interfaceSummary: compactSummary,
      builtin: false,
      quarantineReport: report,
      code: String(code || ''),
      importedAt: Date.now()
    };

    await this.saveBrick(brick);
    return {
      accepted: true,
      saved: true,
      brick,
      quarantineReport: report
    };
  }

  /** 解析 GitHub Blob/Raw/jsDelivr/简写路径并自动走镜像兜底拉取后强制检疫 */
  async fetchGitHubFileAsBrick(
    rawUrlOrSlug: string,
    options: Omit<BrickImportInput, 'code' | 'source'> & { signal?: AbortSignal | null } = {}
  ): Promise<BrickImportResult> {
    const raw = String(rawUrlOrSlug || '').trim().replace(/[?#][\s\S]*$/, '').trim();
    if (!raw) throw new Error('请输入 GitHub 文件地址或 owner/repo/path');

    const candidateUrls: string[] = [];
    let filePath = 'modules/githubBrick.js';
    let sourceLabel = raw;

    const blobMatch = raw.match(/^https?:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/blob\/([^/]+)\/(.+)$/i);
    const rawGhMatch = raw.match(/^https?:\/\/raw\.githubusercontent\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/([^/]+)\/(.+)$/i);
    const jsdMatch = raw.match(/^https?:\/\/cdn\.jsdelivr\.net\/gh\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([^/]+)\/(.+)$/i);

    if (blobMatch) {
      const [, repo, branch, path] = blobMatch;
      filePath = `modules/${path.split('/').pop() || 'githubBrick.js'}`;
      sourceLabel = `github:${repo}@${branch}/${path}`;
      candidateUrls.push(
        `https://raw.githubusercontent.com/${repo}/${branch}/${path}`,
        `https://cdn.jsdelivr.net/gh/${repo}@${branch}/${path}`
      );
    } else if (rawGhMatch) {
      const [, repo, branch, path] = rawGhMatch;
      filePath = `modules/${path.split('/').pop() || 'githubBrick.js'}`;
      sourceLabel = `github:${repo}@${branch}/${path}`;
      candidateUrls.push(raw, `https://cdn.jsdelivr.net/gh/${repo}@${branch}/${path}`);
    } else if (jsdMatch) {
      const [, repo, branch, path] = jsdMatch;
      filePath = `modules/${path.split('/').pop() || 'githubBrick.js'}`;
      sourceLabel = `github:${repo}@${branch}/${path}`;
      candidateUrls.push(raw, `https://raw.githubusercontent.com/${repo}/${branch}/${path}`);
    } else if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/.+/.test(raw)) {
      const parts = raw.split('/');
      const repo = `${parts[0]}/${parts[1]}`;
      const path = parts.slice(2).join('/');
      filePath = `modules/${path.split('/').pop() || 'githubBrick.js'}`;
      sourceLabel = `github:${repo}/${path}`;
      for (const br of ['main', 'master']) {
        candidateUrls.push(
          `https://raw.githubusercontent.com/${repo}/${br}/${path}`,
          `https://cdn.jsdelivr.net/gh/${repo}@${br}/${path}`
        );
      }
    } else {
      throw new Error('不支持的地址格式，请提供 GitHub blob/raw 链接或 owner/repo/path');
    }

    let fetchedCode = '';
    let lastErr: unknown = null;
    for (const url of candidateUrls) {
      try {
        const text = await fetchTextViaTransport(this.transport, url, {
          readTimeoutMs: 30000,
          signal: options.signal ?? null
        });
        if (text) {
          fetchedCode = text;
          break;
        }
      } catch (err) {
        lastErr = err;
      }
    }

    if (!fetchedCode) {
      throw lastErr instanceof Error ? lastErr : new Error('未能拉取远程积木源码（请检查网络或文件路径）');
    }

    return await this.importAndQuarantineBrick({
      name: options.name || (filePath.split('/').pop() || 'githubBrick').replace(/\.[^.]+$/, ''),
      filePath: options.filePath || filePath,
      code: fetchedCode,
      license: options.license || 'MIT',
      source: sourceLabel,
      allowNetwork: Boolean(options.allowNetwork),
      category: options.category || 'GitHub',
      description: options.description || `Fetched from ${sourceLabel}`
    });
  }

  static _isSafeScalarOrSimpleArray(val: unknown): boolean {
    const isScalar = (v: unknown): boolean =>
      v === null ||
      typeof v === 'string' ||
      typeof v === 'boolean' ||
      (typeof v === 'number' && Number.isFinite(v));
    if (isScalar(val)) return true;
    if (Array.isArray(val) && val.length <= 64 && val.every(isScalar)) return true;
    return false;
  }

  /** 0 Token 确定性参数注入装配器：仅安全替换冻结线前 CONFIG 块内已有同名标量/简单数组键 */
  static assembleBrickCode(
    brick: Pick<BrickEntry, 'code'> | null | undefined,
    paramOverrides: Record<string, unknown> = {}
  ): BrickAssemblyResult {
    const rawCode = String(brick?.code || '');
    if (!rawCode) {
      return { code: '', appliedKeys: [], summary: '积木源码为空' };
    }
    const overrides = paramOverrides && typeof paramOverrides === 'object' ? paramOverrides : {};
    const overrideKeys = Object.keys(overrides);
    if (overrideKeys.length === 0) {
      return { code: rawCode, appliedKeys: [], summary: '使用默认 CONFIG 参数零改动装配' };
    }

    const bounds = this._findConfigObjectBounds(rawCode);
    if (!bounds) {
      return { code: rawCode, appliedKeys: [], summary: '未检测到可替换 CONFIG 块，已原样装配' };
    }

    const frozenSplit = bounds.frozenIdx >= 0 ? bounds.frozenIdx : rawCode.length;
    const beforeConfig = rawCode.slice(0, bounds.braceStart + 1);
    let configBody = rawCode.slice(bounds.braceStart + 1, bounds.braceEnd);
    const afterConfigBeforeFrozen = rawCode.slice(bounds.braceEnd, frozenSplit);
    const frozenTail = rawCode.slice(frozenSplit);

    const entries = this._parseTopLevelConfigEntries(configBody);
    const entryByKey = new Map<string, TopLevelConfigEntry>();
    for (const entry of entries) {
      if (!entryByKey.has(entry.key)) {
        entryByKey.set(entry.key, entry);
      }
    }

    const appliedKeys: string[] = [];
    const replacements: Array<{ start: number; end: number; serialized: string }> = [];
    for (const key of overrideKeys) {
      if (!/^[A-Za-z_$][\w$]*$/.test(key)) continue;
      const nextVal = overrides[key];
      if (!this._isSafeScalarOrSimpleArray(nextVal)) continue;
      const targetEntry = entryByKey.get(key);
      if (!targetEntry) continue;
      replacements.push({
        start: targetEntry.valueStart,
        end: targetEntry.valueEnd,
        serialized: JSON.stringify(nextVal)
      });
      appliedKeys.push(key);
    }

    replacements.sort((a, b) => b.start - a.start);
    for (const rep of replacements) {
      configBody = configBody.slice(0, rep.start) + rep.serialized + configBody.slice(rep.end);
    }

    const finalCode = `${beforeConfig}${configBody}${afterConfigBeforeFrozen}${frozenTail}`;
    return {
      code: finalCode,
      appliedKeys,
      summary:
        appliedKeys.length > 0
          ? `已确定性注入 ${appliedKeys.length} 项 CONFIG 参数（${appliedKeys.join(', ')}），冻结内核区零触碰`
          : '未命中可替换 CONFIG 键，已保留默认参数装配'
    };
  }

  /** 生成供 Prompt 挂载的预制积木目录摘要（严禁注入完整源码） */
  static buildBrickCatalogForPrompt(bricks: BrickEntry[] = [], maxChars = 2200): string {
    const list = Array.isArray(bricks) ? bricks.filter(Boolean) : [];
    if (list.length === 0) return '';
    const cap = Math.max(400, Number(maxChars) || 2200);
    const blocks: string[] = [];
    let used = 0;

    for (const b of list) {
      const keysStr =
        Array.isArray(b.configSchema) && b.configSchema.length > 0
          ? b.configSchema.map(c => `${c.key}=${JSON.stringify(c.defaultVal)}`).join(', ')
          : 'none';
      const ifaceLines = String(b.interfaceSummary || '')
        .split('\n')
        .slice(0, 10)
        .join('\n');
      const block = [
        `### Brick [${b.id}] (${b.name}) -> defaultPath: ${b.defaultPath || 'modules/brick.js'}`,
        `Desc: ${String(b.description || '').slice(0, 100)}`,
        `CONFIG keys: ${keysStr}`,
        ifaceLines
      ]
        .filter(Boolean)
        .join('\n');

      if (used + block.length + 2 > cap) break;
      blocks.push(block);
      used += block.length + 2;
    }
    return blocks.join('\n\n');
  }
}

/* ----------------------------------------------------------------------------
 * 7. McpClientManager（标准 MCP 客户端管理器，依赖注入 Storage + Transport）
 * ---------------------------------------------------------------------------- */

export interface McpToolCallResult {
  ok: boolean;
  isError: boolean;
  text: string;
  truncated: boolean;
  rawChars: number;
  serverId: string;
  toolName: string;
}

export interface McpAddCustomServerInput extends Partial<McpServerConfig> {
  clearAuth?: boolean;
  defaultEndpoint?: string;
}

/** 标准 MCP 客户端管理器（Streamable HTTP JSON-RPC 2.0 + SSE 解析 + 统一传输层） */
export class McpClientManager {
  static readonly STORAGE_KEY = 'worker_ant_mcp_servers_v1';
  static readonly PROTOCOL_VERSION = '2024-11-05';

  private rpcSeq = 1;
  private readonly initializedInSession = new Set<string>();

  constructor(
    private readonly storage: IStorageAdapter,
    private readonly transport: ITransportAdapter,
    private readonly catalog?: ExternalCatalogLike | null
  ) {}

  getPresetPlugins(): Array<Record<string, unknown>> {
    const list = resolveExternalCatalog(this.catalog)?.MCP_PRESET_PLUGINS;
    return Array.isArray(list) ? list.map(p => ({ ...p })) : [];
  }

  static _normalizeServer(raw: Record<string, unknown> = {}): McpServerConfig {
    const id = String(raw.id || `mcp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`).trim();
    const rawStatus = String(raw.status || '');
    const status: McpServerConfig['status'] =
      rawStatus === 'connected' || rawStatus === 'error' ? rawStatus : 'idle';
    const rawTools = Array.isArray(raw.tools) ? raw.tools : [];
    const tools: McpToolSchema[] = rawTools
      .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object' && 'name' in t))
      .map(t => ({
        name: String(t.name || '').trim(),
        description: String(t.description || '').trim(),
        inputSchema:
          t.inputSchema && typeof t.inputSchema === 'object'
            ? (t.inputSchema as Record<string, unknown>)
            : { type: 'object', properties: {} }
      }))
      .filter(t => Boolean(t.name));

    return {
      id,
      presetId: String(raw.presetId || '').trim(),
      name: String(raw.name || id).trim(),
      endpoint: String(raw.endpoint || raw.defaultEndpoint || '').trim(),
      transport: raw.transport === 'sse' ? 'sse' : 'streamable_http',
      apiKey: String(raw.apiKey || '').trim(),
      authHeader: String(raw.authHeader || '').trim(),
      enabled: raw.enabled !== false,
      readOnlySafe: raw.readOnlySafe !== false,
      maxResultChars: Math.max(500, Math.min(30000, Number(raw.maxResultChars) || 10000)),
      bridgeCmd: String(raw.bridgeCmd || '').trim(),
      sessionId: String(raw.sessionId || '').trim(),
      status,
      lastError: String(raw.lastError || ''),
      lastConnectedAt: Number(raw.lastConnectedAt) || 0,
      tools,
      disabledTools: Array.isArray(raw.disabledTools) ? raw.disabledTools.map(x => String(x)) : []
    };
  }

  loadServers(): McpServerConfig[] {
    try {
      const raw = this.storage.getItem(McpClientManager.STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed)
        ? parsed.map(s => McpClientManager._normalizeServer(s && typeof s === 'object' ? (s as Record<string, unknown>) : {}))
        : [];
    } catch {
      return [];
    }
  }

  saveServers(list: McpServerConfig[] = []): McpServerConfig[] {
    const normalized = (Array.isArray(list) ? list : []).map(s =>
      McpClientManager._normalizeServer(s as unknown as Record<string, unknown>)
    );
    try {
      this.storage.setItem(McpClientManager.STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // 忽略受限存储异常
    }
    return normalized;
  }

  addFromPreset(
    presetId: string,
    overrides: Partial<McpServerConfig> & { allowDuplicate?: boolean } = {}
  ): McpServerConfig {
    const preset = this.getPresetPlugins().find(p => String(p.presetId || '') === presetId);
    if (!preset) {
      throw new Error(`未找到预设 MCP 插件：${presetId}`);
    }
    const servers = this.loadServers();
    const existing = servers.find(s => s.presetId === presetId && !overrides.allowDuplicate);
    if (existing) {
      const nextEndpoint = String(overrides.endpoint || existing.endpoint || preset.defaultEndpoint || '');
      const nextApiKey = overrides.apiKey !== undefined ? overrides.apiKey : existing.apiKey;
      if (nextEndpoint !== existing.endpoint || nextApiKey !== existing.apiKey) {
        this.initializedInSession.delete(`${existing.id}::${existing.endpoint}`);
        existing.sessionId = '';
      }
      Object.assign(existing, {
        endpoint: nextEndpoint,
        apiKey: nextApiKey,
        enabled: overrides.enabled !== undefined ? Boolean(overrides.enabled) : true
      });
      this.saveServers(servers);
      return existing;
    }
    const created = McpClientManager._normalizeServer({
      id: `mcp_${String(preset.presetId)}_${Date.now().toString(36)}`,
      presetId: preset.presetId,
      name: overrides.name || preset.name,
      endpoint: overrides.endpoint || preset.defaultEndpoint,
      transport: overrides.transport || preset.transport || 'streamable_http',
      readOnlySafe: preset.readOnlySafe,
      maxResultChars: overrides.maxResultChars || preset.maxResultChars,
      bridgeCmd: preset.bridgeCmd,
      apiKey: overrides.apiKey || '',
      authHeader: overrides.authHeader || '',
      enabled: overrides.enabled !== false
    });
    servers.push(created);
    this.saveServers(servers);
    return created;
  }

  addCustomServer(cfg: McpAddCustomServerInput = {}): McpServerConfig {
    if (!cfg || !String(cfg.endpoint || '').trim()) {
      throw new Error('请填写 MCP 服务的 Streamable HTTP 端点地址');
    }
    const servers = this.loadServers();
    const targetId = String(cfg.id || '').trim();
    const existingIdx = targetId ? servers.findIndex(s => s.id === targetId) : -1;
    if (existingIdx >= 0) {
      const prev = servers[existingIdx];
      const clearAuth = cfg.clearAuth === true;
      const nextAuthHeader = clearAuth ? '' : String(cfg.authHeader || '').trim();
      const nextApiKey = clearAuth ? '' : String(cfg.apiKey || '').trim();
      const nextEndpoint = String(cfg.endpoint).trim();
      const endpointChanged = nextEndpoint !== prev.endpoint;
      const authChanged =
        clearAuth ||
        (Boolean(nextAuthHeader) && nextAuthHeader !== prev.authHeader) ||
        (Boolean(nextApiKey) && nextApiKey !== prev.apiKey);
      if (endpointChanged || authChanged) {
        this.initializedInSession.delete(`${prev.id}::${prev.endpoint}`);
      }
      const updated = McpClientManager._normalizeServer({
        ...prev,
        presetId: cfg.presetId !== undefined && String(cfg.presetId).trim() ? cfg.presetId : prev.presetId,
        name: String(cfg.name || cfg.endpoint || prev.name).trim(),
        endpoint: nextEndpoint,
        transport: cfg.transport === 'sse' ? 'sse' : 'streamable_http',
        maxResultChars: cfg.maxResultChars ?? prev.maxResultChars,
        bridgeCmd: cfg.bridgeCmd !== undefined ? cfg.bridgeCmd : prev.bridgeCmd,
        authHeader: clearAuth ? '' : nextAuthHeader || (nextApiKey ? '' : prev.authHeader),
        apiKey: clearAuth ? '' : nextApiKey || (nextAuthHeader ? '' : prev.apiKey),
        sessionId: endpointChanged || authChanged ? '' : prev.sessionId,
        tools: endpointChanged ? [] : prev.tools,
        disabledTools: endpointChanged ? [] : prev.disabledTools,
        status: endpointChanged ? 'idle' : prev.status,
        lastError: endpointChanged ? '' : prev.lastError
      });
      servers[existingIdx] = updated;
      this.saveServers(servers);
      return updated;
    }
    const created = McpClientManager._normalizeServer({
      ...cfg,
      id: targetId || `mcp_custom_${Date.now().toString(36)}`,
      name: cfg.name || cfg.endpoint
    });
    servers.push(created);
    this.saveServers(servers);
    return created;
  }

  removeServer(id: string): McpServerConfig[] {
    for (const key of Array.from(this.initializedInSession)) {
      if (key.startsWith(`${id}::`)) {
        this.initializedInSession.delete(key);
      }
    }
    const next = this.loadServers().filter(s => s.id !== id);
    return this.saveServers(next);
  }

  toggleServer(id: string, enabled: boolean): McpServerConfig | null {
    const servers = this.loadServers();
    const target = servers.find(s => s.id === id);
    if (target) {
      target.enabled = Boolean(enabled);
      this.saveServers(servers);
    }
    return target || null;
  }

  toggleTool(serverId: string, toolName: string, enabled: boolean): McpServerConfig | null {
    const servers = this.loadServers();
    const target = servers.find(s => s.id === serverId);
    if (!target || !toolName) return null;
    const disabledSet = new Set(target.disabledTools || []);
    if (enabled) disabledSet.delete(toolName);
    else disabledSet.add(toolName);
    target.disabledTools = Array.from(disabledSet);
    this.saveServers(servers);
    return target;
  }

  static _parseSseJsonRpc(rawText: string): Record<string, unknown> | null {
    const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
    let lastJson: Record<string, unknown> | null = null;
    let dataBuf: string[] = [];
    const flush = (): void => {
      if (dataBuf.length === 0) return;
      const payload = dataBuf.join('\n').trim();
      dataBuf = [];
      if (!payload || payload === '[DONE]') return;
      try {
        const obj = JSON.parse(payload) as unknown;
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          lastJson = obj as Record<string, unknown>;
        }
      } catch {
        // 忽略非 JSON 事件行
      }
    };
    for (const line of lines) {
      if (!line.trim()) {
        flush();
        continue;
      }
      if (line.startsWith('data:')) {
        dataBuf.push(line.slice(5).trimStart());
      }
    }
    flush();
    return lastJson;
  }

  static _parseRpcBody(rawText: string, contentType = ''): Record<string, unknown> | null {
    const text = String(rawText || '').trim();
    if (!text) return null;
    if (contentType.toLowerCase().includes('text/event-stream') || /^event:|^data:/m.test(text)) {
      const fromSse = this._parseSseJsonRpc(text);
      if (fromSse) return fromSse;
    }
    try {
      const parsed = JSON.parse(text) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      throw new Error(`MCP 服务端返回非合法 JSON 响应：${text.slice(0, 120)}`);
    }
  }

  private async _sendJsonRpc(
    server: McpServerConfig,
    method: string,
    params: Record<string, unknown> | undefined = undefined,
    opts: { isNotification?: boolean; signal?: AbortSignal | null; timeoutMs?: number } = {}
  ): Promise<unknown> {
    const { isNotification = false, signal = null, timeoutMs = 25000 } = opts;
    if (signal?.aborted) {
      throw new DOMException('用户终止任务', 'AbortError');
    }
    const endpoint = String(server?.endpoint || '').trim();
    if (!endpoint) throw new Error('MCP 服务缺少端点地址');
    if (!/^https?:\/\//i.test(endpoint)) {
      throw new Error(`非法 MCP 端点协议（仅允许 http:// 或 https://）：${endpoint}`);
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream'
    };
    if (server.sessionId) {
      headers['Mcp-Session-Id'] = String(server.sessionId).replace(/[\r\n]+/g, '').trim();
    }
    if (server.authHeader && server.authHeader.includes(':')) {
      const sanitizedHeader = String(server.authHeader).replace(/[\r\n]+/g, '');
      const idx = sanitizedHeader.indexOf(':');
      const headerName = sanitizedHeader.slice(0, idx).trim();
      const headerValue = sanitizedHeader.slice(idx + 1).trim();
      if (headerName && /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(headerName)) {
        headers[headerName] = headerValue;
      }
    } else if (server.apiKey) {
      headers['Authorization'] = `Bearer ${String(server.apiKey).replace(/[\r\n]+/g, '').trim()}`;
    }

    const payload: Record<string, unknown> = { jsonrpc: '2.0', method };
    if (!isNotification) {
      payload.id = this.rpcSeq++;
    }
    if (params !== undefined) {
      payload.params = params;
    }

    const res = await this.transport.request({
      url: endpoint,
      method: 'POST',
      headers,
      body: payload,
      connectTimeoutMs: 15000,
      readTimeoutMs: timeoutMs,
      signal
    });

    const sid = res.headers['mcp-session-id'] || '';
    if (sid) server.sessionId = sid;
    const contentType = res.headers['content-type'] || '';
    const rawText = res.text || '';

    if (!res.ok) {
      throw new Error(`MCP HTTP ${res.status}: ${rawText.slice(0, 160)}`);
    }

    if (isNotification && !rawText.trim()) {
      return null;
    }
    const rpcObj = McpClientManager._parseRpcBody(rawText, contentType);
    const rpcErr = rpcObj?.error as { code?: unknown; message?: unknown } | undefined;
    if (rpcErr) {
      throw new Error(`MCP Error ${rpcErr.code ?? ''}: ${String(rpcErr.message || 'Unknown RPC error')}`);
    }
    return rpcObj && 'result' in rpcObj ? rpcObj.result : rpcObj;
  }

  private _persistServerUpdate(updated: McpServerConfig): void {
    if (!updated || !updated.id) return;
    const list = this.loadServers();
    const idx = list.findIndex(s => s.id === updated.id);
    if (idx >= 0) {
      list[idx] = McpClientManager._normalizeServer(updated as unknown as Record<string, unknown>);
      this.saveServers(list);
    }
  }

  /** 握手连接 MCP 服务器并拉取可用工具列表（initialize -> notifications/initialized -> tools/list） */
  async connectAndListTools(
    serverOrId: string | McpServerConfig,
    signal: AbortSignal | null = null
  ): Promise<{ server: McpServerConfig; tools: McpToolSchema[] }> {
    const servers = this.loadServers();
    const server =
      typeof serverOrId === 'string' ? servers.find(s => s.id === serverOrId) : serverOrId;
    if (!server) throw new Error('未找到指定的 MCP 服务配置');

    try {
      server.sessionId = '';
      await this._sendJsonRpc(
        server,
        'initialize',
        {
          protocolVersion: McpClientManager.PROTOCOL_VERSION,
          capabilities: { tools: {} },
          clientInfo: { name: 'worker-ant-swarm', version: '2.2.0' }
        },
        { signal }
      );
      try {
        await this._sendJsonRpc(
          server,
          'notifications/initialized',
          {},
          { isNotification: true, signal, timeoutMs: 8000 }
        );
      } catch {
        // 部分服务端不对 notification 返回响应体
      }

      const listRes = (await this._sendJsonRpc(server, 'tools/list', {}, { signal })) as {
        tools?: Array<Record<string, unknown>>;
      } | null;
      const rawTools = Array.isArray(listRes?.tools) ? listRes.tools : [];
      server.tools = rawTools
        .filter(t => Boolean(t && t.name))
        .map(t => ({
          name: String(t.name).trim(),
          description: String(t.description || '').trim(),
          inputSchema:
            t.inputSchema && typeof t.inputSchema === 'object'
              ? (t.inputSchema as Record<string, unknown>)
              : { type: 'object', properties: {} }
        }));
      server.status = 'connected';
      server.lastError = '';
      server.lastConnectedAt = Date.now();
      this.initializedInSession.add(`${server.id}::${server.endpoint}`);
      this._persistServerUpdate(server);
      return { server, tools: server.tools };
    } catch (err) {
      server.status = 'error';
      server.lastError = err instanceof Error ? err.message : String(err);
      this.initializedInSession.delete(`${server.id}::${server.endpoint}`);
      this._persistServerUpdate(server);
      throw err;
    }
  }

  /** 调用指定 MCP 工具并按窗口预算截断结果防爆窗 */
  async callTool(
    serverOrId: string | McpServerConfig,
    toolName: string,
    args: Record<string, unknown> = {},
    signal: AbortSignal | null = null,
    options: { autoInit?: boolean; timeoutMs?: number; maxResultChars?: number; isLocal?: boolean } = {}
  ): Promise<McpToolCallResult> {
    const servers = this.loadServers();
    const server =
      typeof serverOrId === 'string' ? servers.find(s => s.id === serverOrId) : serverOrId;
    if (!server) throw new Error('未找到目标 MCP 服务');
    if (!server.enabled) throw new Error(`MCP 服务 [${server.name}] 当前未启用`);

    const cleanTool = String(toolName || '').trim();
    if (!cleanTool) throw new Error('缺少待调用的 MCP 工具名');
    const disabled = new Set(server.disabledTools || []);
    if (disabled.has(cleanTool)) {
      throw new Error(`MCP 工具 [${cleanTool}] 已被管理员禁用`);
    }

    const prevSid = server.sessionId;
    const initKey = `${server.id}::${server.endpoint}`;
    const alreadyInit = this.initializedInSession.has(initKey);
    if (!server.sessionId && options.autoInit !== false && !alreadyInit) {
      try {
        await this.connectAndListTools(server, signal);
      } catch {
        // 握手失败时仍允许直接尝试 tools/call
      }
    }

    const callParams = {
      name: cleanTool,
      arguments: args && typeof args === 'object' ? args : {}
    };
    const callOpts = { signal, timeoutMs: Number(options.timeoutMs) || 35000 };
    let result: unknown;
    try {
      result = await this._sendJsonRpc(server, 'tools/call', callParams, callOpts);
    } catch (err) {
      if ((err instanceof Error && err.name === 'AbortError') || options.autoInit === false) throw err;
      this.initializedInSession.delete(initKey);
      try {
        await this.connectAndListTools(server, signal);
      } catch {
        throw err;
      }
      result = await this._sendJsonRpc(server, 'tools/call', callParams, callOpts);
    }

    if (server.sessionId && server.sessionId !== prevSid) {
      this._persistServerUpdate(server);
    }

    const resultObj = result && typeof result === 'object' ? (result as Record<string, unknown>) : null;
    let fullText = '';
    if (resultObj && Array.isArray(resultObj.content)) {
      fullText = resultObj.content
        .map((block: unknown) => {
          if (!block || typeof block !== 'object') return '';
          const b = block as Record<string, unknown>;
          if (typeof b.text === 'string') return b.text;
          const resBlock = b.resource as Record<string, unknown> | undefined;
          if (resBlock && typeof resBlock.text === 'string') return resBlock.text;
          return JSON.stringify(b);
        })
        .filter(Boolean)
        .join('\n');
    } else if (typeof result === 'string') {
      fullText = result;
    } else if (result !== null && result !== undefined) {
      fullText = JSON.stringify(result, null, 2);
    }

    const baseCap = Math.max(400, Number(options.maxResultChars) || Number(server.maxResultChars) || 10000);
    const finalCap = options.isLocal ? Math.min(1500, baseCap) : baseCap;
    const truncated = fullText.length > finalCap;
    const safeText = truncated
      ? `${fullText.slice(0, finalCap)}\n...[MCP output truncated from ${fullText.length} to ${finalCap} chars]`
      : fullText;

    const isError = Boolean(resultObj?.isError);
    return {
      ok: !isError,
      isError,
      text: safeText,
      truncated,
      rawChars: fullText.length,
      serverId: server.id,
      toolName: cleanTool
    };
  }

  /** 仅汇总已启用 MCP 服务器的可用工具清单（每条 ≤80 字，未启用时返回空串零 Token 损耗） */
  buildMcpToolsPromptDigest(
    servers: McpServerConfig[] | null = null,
    { isLocal = false }: { isLocal?: boolean } = {}
  ): string {
    const list = (Array.isArray(servers) ? servers : this.loadServers()).filter(
      s => s && s.enabled && Array.isArray(s.tools) && s.tools.length > 0
    );
    if (list.length === 0) return '';

    const maxTotalChars = isLocal ? 900 : 2000;
    const lines: string[] = [];
    let used = 0;

    for (const srv of list) {
      const disabledSet = new Set(srv.disabledTools || []);
      for (const tool of srv.tools) {
        if (!tool || !tool.name || disabledSet.has(tool.name)) continue;
        const prefix = `- ${srv.id}/${tool.name}: `;
        const remainForDesc = Math.max(12, 80 - prefix.length);
        const desc = String(tool.description || 'MCP tool')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, remainForDesc);
        const line = `${prefix}${desc}`.slice(0, 80);
        if (used + line.length + 1 > maxTotalChars) break;
        lines.push(line);
        used += line.length + 1;
      }
      if (used >= maxTotalChars) break;
    }

    return lines.join('\n');
  }
}

/* ----------------------------------------------------------------------------
 * 8. CollectiveMemoryStore（工蚁集体记忆持久化与信息素抽象引擎）
 * ---------------------------------------------------------------------------- */

export interface MemoryDistillResult {
  traits: MemoryTrait[];
  distilledBrief: string;
}

export interface MemoryMergeOutcome {
  profile: CollectiveMemoryProfile;
  addedCount: number;
  updatedCount: number;
}

/** 工蚁集体记忆：独立持久化偏好档案与信息素抽象引擎 */
export class CollectiveMemoryStore {
  static readonly NAMESPACE = 'memory';
  static readonly KEY_MAIN = 'collective_memory_v1';
  static readonly MIRROR_STORAGE_KEY = 'worker_ant_collective_memory_mirror_v1';
  static readonly MAX_TRAITS = 48;
  static readonly MAX_SIGNALS = 120;

  static readonly VALID_CATEGORIES: ReadonlySet<MemoryTrait['category']> = new Set([
    'style',
    'architecture',
    'content',
    'interaction',
    'workflow'
  ]);
  static readonly VALID_SOURCES: ReadonlySet<string> = new Set([
    'boss_bonus',
    'boss_penalty',
    'deliverable_like',
    'deliverable_dislike',
    'client_rework',
    'director_rework',
    'approval_decision',
    'race_choice',
    'manual'
  ]);

  constructor(private readonly storage: IStorageAdapter) {}

  static _normalizeTrait(raw: Partial<MemoryTrait> & Record<string, unknown> = {}, now = Date.now()): MemoryTrait | null {
    const rule = String(raw?.rule || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!rule) return null;
    const scope = String(raw?.scope || 'global').trim() || 'global';
    const polarity: 'prefer' | 'avoid' = raw?.polarity === 'avoid' ? 'avoid' : 'prefer';
    const rawCat = String(raw?.category || '');
    const category: MemoryTrait['category'] = this.VALID_CATEGORIES.has(rawCat as MemoryTrait['category'])
      ? (rawCat as MemoryTrait['category'])
      : 'workflow';
    const rawWeight = Number(raw?.weight);
    const weight = Number.isFinite(rawWeight)
      ? Math.max(0.5, Math.min(10, Math.round(rawWeight * 100) / 100))
      : polarity === 'avoid'
      ? 7
      : 5;
    const createdAt = Number(raw?.createdAt) || now;
    const updatedAt = Number(raw?.updatedAt) || createdAt;
    const lastHitAt = Number(raw?.lastHitAt) || updatedAt;
    const lastDecayedAt = Number(raw?.lastDecayedAt) || lastHitAt;
    return {
      id: String(raw?.id || `trait_${now}_${Math.random().toString(36).slice(2, 7)}`).trim(),
      scope,
      polarity,
      category,
      rule,
      rationale: String(raw?.rationale || '').replace(/\s+/g, ' ').trim().slice(0, 120),
      weight,
      hits: Math.max(1, Math.floor(Number(raw?.hits) || 1)),
      pinned: Boolean(raw?.pinned),
      createdAt,
      updatedAt,
      lastHitAt,
      lastDecayedAt
    };
  }

  static _normalizeSignal(raw: Partial<MemorySignal> & Record<string, unknown> = {}, now = Date.now()): MemorySignal | null {
    const text = String(raw?.text || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!text) return null;
    const rawSrc = String(raw?.source || '');
    const source = this.VALID_SOURCES.has(rawSrc) ? rawSrc : 'manual';
    const polarity: 'prefer' | 'avoid' = raw?.polarity === 'avoid' ? 'avoid' : 'prefer';
    return {
      id: String(raw?.id || `sig_${now}_${Math.random().toString(36).slice(2, 7)}`).trim(),
      source,
      polarity,
      domain: String(raw?.domain || 'global').trim() || 'global',
      text,
      contextTag: String(raw?.contextTag || '').replace(/\s+/g, ' ').trim().slice(0, 80),
      createdAt: Number(raw?.createdAt) || now,
      distilled: Boolean(raw?.distilled)
    };
  }

  static _normalizeProfile(raw: unknown = null): CollectiveMemoryProfile {
    const now = Date.now();
    const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const traits = Array.isArray(src.traits)
      ? src.traits
          .map(t => this._normalizeTrait(t && typeof t === 'object' ? (t as Record<string, unknown>) : {}, now))
          .filter((t): t is MemoryTrait => t !== null)
      : [];
    const signals = Array.isArray(src.signals)
      ? src.signals
          .map(s => this._normalizeSignal(s && typeof s === 'object' ? (s as Record<string, unknown>) : {}, now))
          .filter((s): s is MemorySignal => s !== null)
      : [];
    return {
      version: 1,
      updatedAt: Number(src.updatedAt) || now,
      traits,
      signals,
      distilledBrief: String(src.distilledBrief || '').trim().slice(0, 600)
    };
  }

  private _loadMirror(): unknown {
    try {
      const raw = this.storage.getItem(CollectiveMemoryStore.MIRROR_STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  private _saveMirror(profile: CollectiveMemoryProfile): void {
    try {
      const compact = {
        version: 1,
        updatedAt: profile.updatedAt,
        traits: profile.traits.slice(0, CollectiveMemoryStore.MAX_TRAITS),
        signals: profile.signals.slice(-CollectiveMemoryStore.MAX_SIGNALS),
        distilledBrief: profile.distilledBrief
      };
      this.storage.setItem(CollectiveMemoryStore.MIRROR_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // 忽略镜像存储配额异常
    }
  }

  async loadProfile(): Promise<CollectiveMemoryProfile> {
    let data: unknown = null;
    try {
      data = await this.storage.readRecord<CollectiveMemoryProfile>(
        CollectiveMemoryStore.NAMESPACE,
        CollectiveMemoryStore.KEY_MAIN
      );
    } catch {
      // 降级读取 KV 镜像
    }
    if (!data) {
      data = this._loadMirror();
    }
    return CollectiveMemoryStore._normalizeProfile(data);
  }

  static decayAndPrune(profile: CollectiveMemoryProfile): CollectiveMemoryProfile {
    const norm = this._normalizeProfile(profile);
    const now = Date.now();
    const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

    for (const t of norm.traits) {
      if (t.pinned) continue;
      const refTs = Number(t.lastDecayedAt) || Number(t.lastHitAt) || Number(t.updatedAt) || Number(t.createdAt) || now;
      const elapsed = Math.max(0, now - refTs);
      const periods = Math.floor(elapsed / FOURTEEN_DAYS_MS);
      if (periods > 0) {
        const step = t.polarity === 'avoid' ? 0.25 : 0.5;
        const decayed = t.weight - periods * step;
        t.weight = Math.max(0.5, Math.round(decayed * 100) / 100);
        t.lastDecayedAt = refTs + periods * FOURTEEN_DAYS_MS;
      }
    }

    if (norm.traits.length > this.MAX_TRAITS) {
      const scoreTrait = (t: MemoryTrait): number =>
        (t.pinned ? 100 : 0) + (t.polarity === 'avoid' ? 1.5 : 0) + (Number(t.weight) || 0);
      norm.traits = [...norm.traits]
        .sort((a, b) => {
          const diff = scoreTrait(b) - scoreTrait(a);
          if (diff !== 0) return diff;
          return (b.lastHitAt || 0) - (a.lastHitAt || 0);
        })
        .slice(0, this.MAX_TRAITS);
    }

    if (norm.signals.length > this.MAX_SIGNALS) {
      norm.signals = [...norm.signals]
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
        .slice(-this.MAX_SIGNALS);
    }

    norm.updatedAt = now;
    return norm;
  }

  async saveProfile(profile: CollectiveMemoryProfile): Promise<CollectiveMemoryProfile> {
    const cleaned = CollectiveMemoryStore.decayAndPrune(profile);
    try {
      await this.storage.writeRecord(CollectiveMemoryStore.NAMESPACE, CollectiveMemoryStore.KEY_MAIN, cleaned);
    } catch {
      // 主存储受限时保留 KV 镜像
    }
    this._saveMirror(cleaned);
    return cleaned;
  }

  async recordSignal(signalInput: Partial<MemorySignal> & Record<string, unknown>): Promise<CollectiveMemoryProfile> {
    const profile = await this.loadProfile();
    const now = Date.now();
    const sig = CollectiveMemoryStore._normalizeSignal(signalInput, now);
    if (!sig) return profile;

    const TEN_MIN_MS = 10 * 60 * 1000;
    const normText = sig.text.toLowerCase();
    const isDup = profile.signals.some(
      s =>
        s.polarity === sig.polarity &&
        s.domain === sig.domain &&
        String(s.text || '').toLowerCase() === normText &&
        Math.abs(now - (Number(s.createdAt) || 0)) <= TEN_MIN_MS
    );
    if (isDup) return profile;

    profile.signals.push(sig);
    return await this.saveProfile(profile);
  }

  async addTrait(traitInput: Partial<MemoryTrait> & Record<string, unknown>): Promise<CollectiveMemoryProfile> {
    const profile = await this.loadProfile();
    const trait = CollectiveMemoryStore._normalizeTrait(traitInput, Date.now());
    if (!trait) return profile;
    profile.traits.push(trait);
    return await this.saveProfile(profile);
  }

  async updateTrait(
    id: string,
    patch: Partial<MemoryTrait> & Record<string, unknown> = {}
  ): Promise<CollectiveMemoryProfile> {
    const profile = await this.loadProfile();
    const target = profile.traits.find(t => t.id === id);
    if (!target) return profile;
    const now = Date.now();
    const merged = CollectiveMemoryStore._normalizeTrait(
      { ...target, ...patch, id: target.id, createdAt: target.createdAt, updatedAt: now },
      now
    );
    if (merged) {
      Object.assign(target, merged);
    }
    return await this.saveProfile(profile);
  }

  async removeTrait(id: string): Promise<CollectiveMemoryProfile> {
    const profile = await this.loadProfile();
    profile.traits = profile.traits.filter(t => t.id !== id);
    return await this.saveProfile(profile);
  }

  async removeSignal(id: string): Promise<CollectiveMemoryProfile> {
    const profile = await this.loadProfile();
    profile.signals = profile.signals.filter(s => s.id !== id);
    return await this.saveProfile(profile);
  }

  async clearSignals(onlyDistilled = false): Promise<CollectiveMemoryProfile> {
    const profile = await this.loadProfile();
    profile.signals = onlyDistilled ? profile.signals.filter(s => !s.distilled) : [];
    return await this.saveProfile(profile);
  }

  async clearAll(): Promise<CollectiveMemoryProfile> {
    return await this.saveProfile({
      version: 1,
      updatedAt: Date.now(),
      traits: [],
      signals: [],
      distilledBrief: ''
    });
  }

  static getRelevantTraits(
    profile: CollectiveMemoryProfile | null | undefined,
    dimensionKey = 'custom',
    { maxItems = 16 }: { maxItems?: number } = {}
  ): MemoryTrait[] {
    const norm = this._normalizeProfile(profile);
    const dim = String(dimensionKey || 'custom').trim() || 'custom';
    const filtered = norm.traits.filter(t => t.scope === 'global' || t.scope === dim);
    filtered.sort((a, b) => {
      const aDomain = a.scope === dim && dim !== 'global' ? 1 : 0;
      const bDomain = b.scope === dim && dim !== 'global' ? 1 : 0;
      if (bDomain !== aDomain) return bDomain - aDomain;
      const aAvoid = a.polarity === 'avoid' ? 1 : 0;
      const bAvoid = b.polarity === 'avoid' ? 1 : 0;
      if (bAvoid !== aAvoid) return bAvoid - aAvoid;
      const aPin = a.pinned ? 1 : 0;
      const bPin = b.pinned ? 1 : 0;
      if (bPin !== aPin) return bPin - aPin;
      if ((b.weight || 0) !== (a.weight || 0)) return (b.weight || 0) - (a.weight || 0);
      return (b.lastHitAt || 0) - (a.lastHitAt || 0);
    });
    return filtered.slice(0, Math.max(1, Number(maxItems) || 16));
  }

  static formatMemoryForPrompt(
    profile: CollectiveMemoryProfile | null | undefined,
    dimensionKey = 'custom',
    { compact = false, maxChars = 0 }: { compact?: boolean; maxChars?: number } = {}
  ): string {
    const norm = this._normalizeProfile(profile);
    const dim = String(dimensionKey || 'custom').trim() || 'custom';
    const traits = this.getRelevantTraits(norm, dim, { maxItems: compact ? 8 : 20 });
    const brief = norm.distilledBrief;
    if (traits.length === 0 && !brief) return '';

    if (compact) {
      const cap = Math.max(160, Number(maxChars) || 420);
      if (brief) {
        const header = '【集体记忆·微缩信息素卡】\n';
        return `${header}${brief}`.slice(0, cap);
      }
      const lines = ['【集体记忆·精简偏好与禁区】'];
      let used = lines[0].length;
      for (const t of traits.slice(0, 8)) {
        const tag = t.polarity === 'avoid' ? '禁' : '好';
        const scopeTag = t.scope === 'global' ? '全局' : t.scope;
        const line = `- [${tag}/${scopeTag}] ${t.rule.slice(0, 45)}`;
        if (used + line.length + 1 > cap) break;
        lines.push(line);
        used += line.length + 1;
      }
      return lines.join('\n');
    }

    const cap = Math.max(400, Number(maxChars) || 1800);
    const avoids = traits.filter(t => t.polarity === 'avoid');
    const prefers = traits.filter(t => t.polarity !== 'avoid');
    const sections: string[] = [];

    const buildGroup = (title: string, items: MemoryTrait[]): string => {
      if (items.length === 0) return '';
      const rows = [title];
      for (const t of items) {
        const scopeLabel = t.scope === 'global' ? '[全局]' : `[${t.scope}]`;
        const pinLabel = t.pinned ? '📌' : '';
        const rationalePart = t.rationale ? `（依据：${t.rationale}）` : '';
        rows.push(`- ${pinLabel}${scopeLabel} (权重 ${t.weight}/10 · ${t.category}) ${t.rule}${rationalePart}`);
      }
      return rows.join('\n');
    };

    const avoidBlock = buildGroup('【避坑红线/点踩禁区 (avoid)】', avoids);
    const preferBlock = buildGroup('【偏好风格/工程习惯 (prefer)】', prefers);
    if (avoidBlock) sections.push(avoidBlock);
    if (preferBlock) sections.push(preferBlock);
    if (sections.length === 0 && brief) {
      sections.push(`【微缩信息素总览】\n${brief}`);
    }

    const joined = sections.join('\n\n');
    return joined.length > cap ? `${joined.slice(0, cap - 1)}…` : joined;
  }

  static buildDistillHandoffPackage(profile: CollectiveMemoryProfile | null | undefined, lang = 'zh-CN'): string {
    const norm = this._normalizeProfile(profile);
    const isEn = String(lang || '').toLowerCase().startsWith('en');
    const pendingSignals = norm.signals.filter(s => !s.distilled);
    const existingTraits = norm.traits;

    const signalsText =
      pendingSignals.length > 0
        ? pendingSignals
            .map(
              (s, idx) =>
                `${idx + 1}. [${s.polarity.toUpperCase()} | domain=${s.domain} | source=${s.source}${s.contextTag ? ` | tag=${s.contextTag}` : ''}] ${s.text}`
            )
            .join('\n')
        : isEn
        ? '(No new raw signals; consolidate and calibrate existing traits below.)'
        : '（暂无新增原始信号，请对下方既有偏好档案进行去重合并与权重校准。）';

    const traitsText =
      existingTraits.length > 0
        ? existingTraits
            .map(
              (t, idx) =>
                `${idx + 1}. [${t.scope} | ${t.polarity} | ${t.category} | weight=${t.weight}${t.pinned ? ' | PINNED' : ''}] ${t.rule}${t.rationale ? ` (${t.rationale})` : ''}`
            )
            .join('\n')
        : isEn
        ? '(None)'
        : '（暂无既有条目）';

    if (isEn) {
      return [
        '# Worker-Ant Collective Memory · Pheromone Abstraction & Distillation Package',
        'You are a Principal Preference Abstraction Architect. Distill the raw feedback signals and existing traits below into reusable, cross-project preference & pitfall rules.',
        '## Mandatory Abstraction Rules:',
        '1. **Strip Project-Specific Nouns**: NEVER retain one-off business entities, character names, or brand names (e.g., hospital, head nurse, specific product titles). Abstract them into transferable style, layout, interaction, architecture, writing, or engineering habits.',
        '2. **Scope Bucketing**: Classify universal rules under `scope: "global"` and domain-specific rules under the matching `dimensionKey` (e.g. `software_dev`, `game_3d`, `content_writing`, `video_edit`, etc.).',
        '3. **Merge & Weight Calibration**: Deduplicate overlapping rules, mark negative pitfalls as `polarity: "avoid"` with higher weights (7–10), and produce a high-density `distilledBrief` (<=320 chars) for low-context local models.',
        '4. **Strict JSON Output Only (No Markdown fence or extra commentary)**:',
        '{ "traits": [{ "scope": "global|dimensionKey", "polarity": "prefer|avoid", "category": "style|architecture|content|interaction|workflow", "rule": "Abstract actionable rule (<=60 chars)", "rationale": "Brief reason (<=40 chars)", "weight": 1 }], "distilledBrief": "High-density micro pheromone card (<=320 chars)" }',
        '## Pending Raw Signals:',
        signalsText,
        '## Existing Traits:',
        traitsText
      ].join('\n\n');
    }

    return [
      '# 工蚁集体记忆 · 信息素抽象提炼与低窗蒸馏交接包',
      '你是资深偏好抽象与工程习惯提炼专家。请将下方老板与系统的原始反馈信号，结合既有记忆档案，抽象提炼为可跨项目复用的风格偏好与避坑红线。',
      '## 必须严格遵守以下四条铁律：',
      '1. **剥离具体业务名词**：严禁保留单次项目的专有名词（如医院、护士长、具体品牌或某次任务标题等），必须抽象为可跨项目迁移的视觉风格、排版、交互、架构、文风或工程习惯。',
      '2. **分桶归类**：通用习惯标注 `scope: "global"`，行业专属习惯标注对应的 `dimensionKey`（如 `software_dev`、`game_3d`、`content_writing`、`video_edit` 等）。',
      '3. **冲突合并与权重校准**：合并同义或冲突条目；负向踩雷规则必须标 `polarity: "avoid"` 并给予更高权重（7~10）；同时产出 ≤320 字的高密度 `distilledBrief`（微缩信息素卡，供低窗模式直读）。',
      '4. **严格返回纯 JSON（禁止输出多余解释或 Markdown 围栏）**：',
      '{ "traits": [{ "scope": "global|领域key", "polarity": "prefer|avoid", "category": "style|architecture|content|interaction|workflow", "rule": "抽象后的可执行偏好或禁区(60字内)", "rationale": "简短依据(40字内)", "weight": 1~10 }], "distilledBrief": "320字内高密度微缩信息素总览" }',
      '## 待提炼原始反馈信号：',
      signalsText,
      '## 既有偏好档案：',
      traitsText
    ].join('\n\n');
  }

  static parseDistillResponse(rawText: string): MemoryDistillResult {
    const parsed = parseJsonLoose(rawText) as Record<string, unknown> | Array<Record<string, unknown>> | null;
    const rawTraits: Array<Record<string, unknown>> = Array.isArray((parsed as Record<string, unknown> | null)?.traits)
      ? ((parsed as Record<string, unknown>).traits as Array<Record<string, unknown>>)
      : Array.isArray(parsed)
      ? parsed
      : [];
    const now = Date.now();
    const traits = rawTraits
      .map(item => this._normalizeTrait(item, now))
      .filter((t): t is MemoryTrait => Boolean(t && t.rule.length >= 4));
    if (traits.length === 0) {
      throw new Error('未在提炼结果中识别到有效的 traits 偏好规则（每条 rule 须不少于 4 字符）');
    }
    const rawBrief = parsed && !Array.isArray(parsed) ? parsed.distilledBrief : '';
    const distilledBrief = String(rawBrief || '').replace(/\s+/g, ' ').trim().slice(0, 360);
    return { traits, distilledBrief };
  }

  static _isSimilarRule(ruleA: string, ruleB: string): boolean {
    const a = String(ruleA || '').toLowerCase().replace(/[\s，。、；：！？,.;:!?\-_/()（）[\]【】]+/g, '');
    const b = String(ruleB || '').toLowerCase().replace(/[\s，。、；：！？,.;:!?\-_/()（）[\]【】]+/g, '');
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.length >= 6 && b.length >= 6 && (a.includes(b) || b.includes(a))) return true;
    const grams = (str: string): Set<string> => {
      const set = new Set<string>();
      for (let i = 0; i < str.length - 1; i++) set.add(str.slice(i, i + 2));
      return set;
    };
    const gA = grams(a);
    const gB = grams(b);
    if (gA.size === 0 || gB.size === 0) return false;
    let inter = 0;
    for (const g of gA) {
      if (gB.has(g)) inter++;
    }
    const union = gA.size + gB.size - inter;
    return union > 0 && inter / union >= 0.68;
  }

  async mergeDistilledIntoProfile(
    profile: CollectiveMemoryProfile,
    distilledResult: MemoryDistillResult
  ): Promise<MemoryMergeOutcome> {
    const norm = CollectiveMemoryStore._normalizeProfile(profile);
    const now = Date.now();
    const incomingTraits = Array.isArray(distilledResult?.traits) ? distilledResult.traits : [];
    let addedCount = 0;
    let updatedCount = 0;

    for (const inc of incomingTraits) {
      const clean = CollectiveMemoryStore._normalizeTrait(inc as unknown as Record<string, unknown>, now);
      if (!clean) continue;
      const match = norm.traits.find(
        t =>
          t.scope === clean.scope &&
          t.polarity === clean.polarity &&
          CollectiveMemoryStore._isSimilarRule(t.rule, clean.rule)
      );
      if (match) {
        match.weight = Math.min(10, Math.round(Math.max(match.weight, clean.weight) * 100 + 50) / 100);
        match.hits = (Number(match.hits) || 1) + 1;
        match.lastHitAt = now;
        match.updatedAt = now;
        match.lastDecayedAt = now;
        if (!match.pinned) {
          if (clean.rule.length >= match.rule.length) match.rule = clean.rule;
          if (clean.rationale) match.rationale = clean.rationale;
          match.category = clean.category;
        }
        updatedCount++;
      } else {
        norm.traits.push(clean);
        addedCount++;
      }
    }

    for (const sig of norm.signals) {
      if (!sig.distilled) sig.distilled = true;
    }
    if (distilledResult?.distilledBrief) {
      norm.distilledBrief = String(distilledResult.distilledBrief).trim().slice(0, 360);
    }

    const saved = await this.saveProfile(norm);
    return { profile: saved, addedCount, updatedCount };
  }

  async distillWithBuiltInApi(params: {
    profile?: CollectiveMemoryProfile | null;
    relayEngine?: RelayExecutorLike | null;
    isSimulation?: boolean;
    lang?: string;
    signal?: AbortSignal | null;
    simulationHandler?: () => Promise<{ text: string; finishReason?: string }>;
  } = {}): Promise<MemoryMergeOutcome> {
    const {
      profile = null,
      relayEngine,
      isSimulation = true,
      lang = 'zh-CN',
      signal = null,
      simulationHandler
    } = params;

    if (!relayEngine || typeof relayEngine.executeWithRelay !== 'function') {
      throw new Error('集体记忆提炼缺少可用的执行引擎实例');
    }

    const curProfile = profile
      ? CollectiveMemoryStore._normalizeProfile(profile)
      : await this.loadProfile();
    const pkg = CollectiveMemoryStore.buildDistillHandoffPackage(curProfile, lang);
    const isEn = String(lang || '').toLowerCase().startsWith('en');

    const defaultSimHandler = async (): Promise<{ text: string; finishReason: string }> => {
      await delayMs(280, signal);
      const hasAvoid = curProfile.signals.some(s => s && s.polarity === 'avoid');
      return {
        text: JSON.stringify(
          isEn
            ? {
                traits: [
                  {
                    scope: 'global',
                    polarity: 'prefer',
                    category: 'style',
                    rule: 'Prefer clean layout hierarchy and crisp visual contrast',
                    rationale: 'Distilled from positive delivery ratings',
                    weight: 7
                  },
                  {
                    scope: 'global',
                    polarity: 'avoid',
                    category: 'workflow',
                    rule: 'Never emit TODO stubs or unrequested filler files',
                    rationale: hasAvoid ? 'Distilled from rework and penalty signals' : 'Core quality baseline',
                    weight: 9
                  }
                ],
                distilledBrief:
                  'Prefer clean hierarchy, modular structure, and direct actionable output. Strictly avoid TODO stubs and filler files.'
              }
            : {
                traits: [
                  {
                    scope: 'global',
                    polarity: 'prefer',
                    category: 'style',
                    rule: '偏好层次清晰、留白克制、重点一眼可读的排版与现代视觉质感',
                    rationale: '提炼自历史正向点赞与加分反馈',
                    weight: 7
                  },
                  {
                    scope: 'global',
                    polarity: 'avoid',
                    category: 'workflow',
                    rule: '严禁输出空壳占位、TODO 敷衍或凭空拆分无关凑数文件',
                    rationale: hasAvoid ? '提炼自历史打回与扣分避坑信号' : '通用工程交付红线',
                    weight: 9
                  }
                ],
                distilledBrief:
                  '偏好：排版层次清晰、模块化高内聚、交付直接可用。禁区：严禁 TODO 空壳占位、禁止堆砌废话与无关凑数文件。'
              }
        ),
        finishReason: 'stop'
      };
    };

    const res = await relayEngine.executeWithRelay({
      taskLabel: isEn ? 'Collective Memory Distillation' : '工蚁集体记忆信息素提炼',
      role: 'architect',
      computeTier: 'medium',
      systemPrompt: isEn
        ? 'Abstract user preference signals into cross-project rules and return strict JSON { "traits": [...], "distilledBrief": "..." }.'
        : '请剥离单次项目专有名词，提炼跨项目可复用偏好与避坑规则，仅输出合法 JSON { "traits": [...], "distilledBrief": "..." }。',
      userPrompt: pkg,
      outputMode: 'json',
      maxRelayBatons: 2,
      signal,
      simulationHandler: isSimulation ? simulationHandler ?? defaultSimHandler : null
    });
    const parsed = CollectiveMemoryStore.parseDistillResponse(res.content);
    return await this.mergeDistilledIntoProfile(curProfile, parsed);
  }

  static exportAsJson(profile: CollectiveMemoryProfile): string {
    const norm = this._normalizeProfile(profile);
    return JSON.stringify(
      {
        format: 'worker-ant-collective-memory',
        version: 1,
        exportedAt: new Date().toISOString(),
        traits: norm.traits,
        signals: norm.signals,
        distilledBrief: norm.distilledBrief
      },
      null,
      2
    );
  }

  async importFromJson(
    jsonText: string | Record<string, unknown>,
    { merge = true }: { merge?: boolean } = {}
  ): Promise<CollectiveMemoryProfile> {
    let parsed: Record<string, unknown>;
    try {
      const raw = typeof jsonText === 'string' ? (JSON.parse(jsonText) as unknown) : jsonText;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('导入的记忆档案结构无效');
      }
      parsed = raw as Record<string, unknown>;
    } catch (err) {
      if (err instanceof Error && err.message === '导入的记忆档案结构无效') throw err;
      throw new Error('导入文件不是合法的 JSON 格式');
    }

    if (parsed.format && parsed.format !== 'worker-ant-collective-memory') {
      throw new Error(`不支持的档案格式：${String(parsed.format)}`);
    }
    if (!Array.isArray(parsed.traits) && !Array.isArray(parsed.signals) && typeof parsed.distilledBrief !== 'string') {
      throw new Error('档案缺少有效的 traits、signals 或 distilledBrief 字段');
    }

    const incoming = CollectiveMemoryStore._normalizeProfile(parsed);
    if (!merge) {
      return await this.saveProfile(incoming);
    }

    const current = await this.loadProfile();
    const now = Date.now();
    for (const t of incoming.traits) {
      const hit = current.traits.find(
        x =>
          x.scope === t.scope &&
          x.polarity === t.polarity &&
          CollectiveMemoryStore._isSimilarRule(x.rule, t.rule)
      );
      if (hit) {
        hit.weight = Math.max(hit.weight, t.weight);
        hit.hits = Math.max(hit.hits, t.hits);
        hit.pinned = hit.pinned || t.pinned;
        hit.updatedAt = now;
        hit.lastHitAt = Math.max(hit.lastHitAt || 0, t.lastHitAt || 0);
        hit.lastDecayedAt = Math.max(hit.lastDecayedAt || 0, t.lastDecayedAt || 0, now);
      } else {
        current.traits.push(t);
      }
    }
    const sigKeys = new Set(
      current.signals.map(s => `${s.polarity}::${s.domain}::${String(s.text || '').toLowerCase()}`)
    );
    for (const s of incoming.signals) {
      const k = `${s.polarity}::${s.domain}::${String(s.text || '').toLowerCase()}`;
      if (!sigKeys.has(k)) {
        sigKeys.add(k);
        current.signals.push(s);
      }
    }
    if (incoming.distilledBrief && !current.distilledBrief) {
      current.distilledBrief = incoming.distilledBrief;
    }
    return await this.saveProfile(current);
  }

  static exportAsMarkdown(profile: CollectiveMemoryProfile, lang = 'zh-CN'): string {
    const norm = this._normalizeProfile(profile);
    const isEn = String(lang || '').toLowerCase().startsWith('en');
    const lines: string[] = [
      isEn ? '# Worker-Ant Collective Memory · Preference & Pitfall Archive' : '# 工蚁集体记忆 · 老板偏好与避坑档案',
      isEn
        ? `> Updated: ${new Date(norm.updatedAt).toLocaleString()} | Traits: ${norm.traits.length} | Signals: ${norm.signals.length}`
        : `> 更新时间：${new Date(norm.updatedAt).toLocaleString()} ｜ 提炼规则：${norm.traits.length} 条 ｜ 原始信号：${norm.signals.length} 条`,
      ''
    ];

    if (norm.distilledBrief) {
      lines.push(isEn ? '## Micro Pheromone Card (Low-Window Digest)' : '## 微缩信息素卡（低窗直读摘要）');
      lines.push(norm.distilledBrief, '');
    }

    const formatItem = (t: MemoryTrait): string =>
      `- ${t.pinned ? '📌 ' : ''}**[${t.category} · ${t.weight}/10]** ${t.rule}${t.rationale ? ` — *${t.rationale}*` : ''}`;

    const globalAvoid = norm.traits.filter(t => t.scope === 'global' && t.polarity === 'avoid');
    const globalPrefer = norm.traits.filter(t => t.scope === 'global' && t.polarity === 'prefer');
    const domainScopes = Array.from(new Set(norm.traits.filter(t => t.scope !== 'global').map(t => t.scope)));

    lines.push(isEn ? '## Global Pitfalls (Avoid)' : '## 全局避坑红线 (Avoid)');
    lines.push(...(globalAvoid.length > 0 ? globalAvoid.map(formatItem) : [isEn ? '- (None)' : '- （暂无）']), '');

    lines.push(isEn ? '## Global Preferences (Prefer)' : '## 全局偏好习惯 (Prefer)');
    lines.push(...(globalPrefer.length > 0 ? globalPrefer.map(formatItem) : [isEn ? '- (None)' : '- （暂无）']), '');

    if (domainScopes.length > 0) {
      lines.push(isEn ? '## Domain-Specific Rules' : '## 分领域偏好与避坑');
      for (const scope of domainScopes) {
        const dAvoid = norm.traits.filter(t => t.scope === scope && t.polarity === 'avoid');
        const dPrefer = norm.traits.filter(t => t.scope === scope && t.polarity === 'prefer');
        lines.push(`### ${scope}`);
        if (dAvoid.length > 0) {
          lines.push(isEn ? '**Avoid:**' : '**避坑红线：**', ...dAvoid.map(formatItem));
        }
        if (dPrefer.length > 0) {
          lines.push(isEn ? '**Prefer:**' : '**偏好习惯：**', ...dPrefer.map(formatItem));
        }
        lines.push('');
      }
    }

    return lines.join('\n');
  }
}

/* ----------------------------------------------------------------------------
 * 9. 统一存储与适配器服务装配工厂
 * ---------------------------------------------------------------------------- */

export interface SwarmStores {
  checkpoints: SwarmCheckpointStore;
  skills: SkillHubStore;
  bricks: BrickRegistryStore;
  mcp: McpClientManager;
  memory: CollectiveMemoryStore;
}

export interface CreateStoresOptions {
  catalog?: ExternalCatalogLike | null;
  sandboxHooks?: BrickSandboxHooks;
  extractInterfaceSummary?: (filePath: string, code: string) => string;
}

/** 基于可插拔 RuntimeAdapters 一次性装配全部持久化与外部工具服务 */
export function createStores(adapters: RuntimeAdapters, options: CreateStoresOptions = {}): SwarmStores {
  return {
    checkpoints: new SwarmCheckpointStore(adapters.storage),
    skills: new SkillHubStore(adapters.storage, adapters.transport),
    bricks: new BrickRegistryStore(adapters.storage, adapters.transport, {
      catalog: options.catalog,
      sandboxHooks: options.sandboxHooks,
      extractInterfaceSummary: options.extractInterfaceSummary
    }),
    mcp: new McpClientManager(adapters.storage, adapters.transport, options.catalog),
    memory: new CollectiveMemoryStore(adapters.storage)
  };
}
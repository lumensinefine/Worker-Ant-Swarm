/* ============================================================================
 * 模块 3：巴别语协议、文档分析、自动分段、沙箱体检与确定性补丁层
 * （BabelProtocolEngine / FileOutlineAnalyzer / AutoSegmenter）
 * ============================================================================ */

import type { LangCode, SwarmLogCategory } from './adapters';
import { getLanguageOutputDirective } from './config-i18n';
import { parseJsonLoose, type RelayExecutorLike } from './stores';

export { parseJsonLoose };
export type { LangCode, SwarmLogCategory, RelayExecutorLike };

/* ----------------------------------------------------------------------------
 * 1. 共享类型与同构纯工具函数
 * ---------------------------------------------------------------------------- */

export type BabelMode = 'symbolic_lite' | 'ultra_dense';

export interface BabelPurityAuditResult {
  clean: boolean;
  findings: string[];
  summary: string;
}

export interface FileOutlineResult {
  totalLines: number;
  totalChars: number;
  totalOutlineCount: number;
  outlineLines: string[];
}

export interface SlidingWindowChunk {
  windowIndex: number;
  startLine: number;
  endLine: number;
  totalLines: number;
  text: string;
  numberedText: string;
}

export interface ParsedRefSpec {
  path: string;
  startLine: number | null;
  endLine: number | null;
}

export interface SandboxSelfCheckSummary {
  pass: boolean;
  errors: string[];
  warnings: string[];
  errorLines: number[];
  lazyStubWarnings: string[];
  detail: string;
}

export interface AutoSegmentRelayResult {
  content: string;
  batonsUsed: number;
  relayTrace: Array<Record<string, unknown>>;
  nodesUsed: Array<Record<string, unknown>>;
}

export interface AutoSegmentRelayLike extends RelayExecutorLike {
  executeWithRelay: (opts: Record<string, unknown>) => Promise<AutoSegmentRelayResult>;
  stitchChunks?: (accumulated: string, incoming: string) => string;
}

export interface AutoSegmentOrchestratorLike {
  autoSegment?: boolean;
  concurrencyLimit?: number;
  refFilesMap?: Map<string, string>;
  sharedSchema?: string;
  runConcurrentPool: <T>(items: T[], limit: number, worker: (item: T) => Promise<void>) => Promise<void>;
}

export interface AutoSegmentCallbacks {
  onNestFeed?: (type: string, text: string) => void;
  onLog?: (category: SwarmLogCategory, msg: string) => void;
}

export interface McpToolExecutionOutcome {
  ok?: boolean;
  serverName?: string;
  toolName?: string;
  text?: string;
}

export interface WorkerToolRequest {
  needSearch?: Array<{ filePath?: string; keyword?: string }>;
  needRead?: Array<{ filePath?: string; startLine?: number; endLine?: number }>;
  needMcp?: Array<{
    server?: string;
    serverId?: string;
    tool?: string;
    name?: string;
    arguments?: Record<string, unknown>;
  }>;
}

export interface ChunkedTaskRecordLike {
  filePath: string;
  interfaceContract: string;
  antInstruction: string;
  segmentProcess?: boolean;
  refFiles?: string[];
}

/** 规范化项目内虚拟相对路径（去查询/锚点、统一斜杠、消解相对段） */
export function normalizeRelativeVirtualPath(rawPath: string): string {
  const clean = String(rawPath || '')
    .trim()
    .replace(/[?#][\s\S]*$/, '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  const parts: string[] = [];
  for (const seg of clean.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

/** 剥离最外层 Markdown 代码围栏 */
export function stripOuterCodeFence(text: string, isJson = false): string {
  const trimmed = String(text || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^```[a-zA-Z0-9_-]*[ \t]*\r?\n([\s\S]*?)\r?\n```$/);
  if (match) {
    return match[1].trim();
  }
  if (isJson) {
    const looseMatch = trimmed.match(/^```(?:json)?[ \t]*\r?\n?([\s\S]*?)\r?\n?```$/i);
    if (looseMatch) {
      return looseMatch[1].trim();
    }
  }
  return trimmed;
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

/* ----------------------------------------------------------------------------
 * 2. BabelProtocolEngine（巴别语协议引擎）
 * ---------------------------------------------------------------------------- */

/** 巴别语协议引擎：AI 间高密度符号方言、0 Token 确定性上下文压缩与出库纯净守卫 */
export class BabelProtocolEngine {
  static readonly PROTOCOL_TAG = '⟦BBL:v1⟧';

  static readonly GLYPH_DICT = Object.freeze({
    domains: Object.freeze({
      '§G': { zh: '目标', en: 'Goal' },
      '§R': { zh: '红线', en: 'Redline' },
      '§C': { zh: '契约', en: 'Contract' },
      '§D': { zh: '依赖', en: 'DependsOn' },
      '§F': { zh: '文件', en: 'File' },
      '§S': { zh: '共享字典', en: 'SharedSchema' },
      '§P': { zh: '偏好', en: 'Prefer' },
      '§X': { zh: '避坑', en: 'Avoid' },
      '§A': { zh: '动作', en: 'Action' },
      '§V': { zh: '验收', en: 'Verify' },
      '§E': { zh: '风险/异常', en: 'Error/Risk' }
    }),
    operators: Object.freeze({
      '=>': { zh: '流向/产出', en: 'Produces' },
      '|': { zh: '并列分隔', en: 'And/Sep' },
      '!': { zh: '严禁', en: 'Forbid' },
      '?': { zh: '分歧待决', en: 'Disputed' },
      '+': { zh: '采纳/新增', en: 'Adopt/Add' },
      '-': { zh: '驳回/删减', en: 'Reject/Remove' },
      '~': { zh: '折中修订', en: 'Amend' }
    })
  });

  /** 生成面向不同角色与密度的巴别语协议说明 */
  static buildProtocolPrompt(params: {
    mode?: BabelMode | string;
    compact?: boolean;
    forWorker?: boolean;
    allowAutoGlossary?: boolean;
    lang?: string;
  } = {}): string {
    const {
      mode = 'symbolic_lite',
      compact = false,
      forWorker = false,
      allowAutoGlossary = false,
      lang = 'zh-CN'
    } = params;
    const isEn = String(lang || '').trim().toLowerCase().startsWith('en');
    const dense = mode === 'ultra_dense';

    if (forWorker) {
      if (isEn) {
        return [
          `[${this.PROTOCOL_TAG} Decode Only]`,
          'Upstream instructions may use shorthand: §G Goal | §R Redline | §C Contract | §D Depends | §F File | §S Schema | §P Prefer | §X Avoid | §A Action | §V Verify | §E Risk; ops => | ! ? + - ~.',
          'STRICT PURITY RULE: Decode these symbols to understand the brief, but NEVER emit any § symbol or ⟦BBL tag in your final deliverable. Output 100% clean natural language or source code.'
        ].join('\n');
      }
      return [
        `【${this.PROTOCOL_TAG} 仅解码阅读】`,
        '上级指令可能含简写：§G目标 §R红线 §C契约 §D依赖 §F文件 §S共享字典 §P偏好 §X避坑 §A动作 §V验收 §E风险；算子 =>产出 |分隔 !严禁 ?待决 +采纳 -驳回 ~折中。',
        '【出库纯净铁律】：仅用于读懂上级下发的 §G/§R/§C/§A 符号，你的最终成品输出严禁包含任何 § 巴别符号或 ⟦BBL 标记，必须交付 100% 纯净自然语言或源码。'
      ].join('\n');
    }

    if (isEn) {
      const legend = compact
        ? `${this.PROTOCOL_TAG} §G Goal|§R Redline|§C Contract|§D Dep|§F File|§S Schema|§P Prefer|§X Avoid|§A Action|§V Verify|§E Risk; ops: => | ! ? + - ~.`
        : `${this.PROTOCOL_TAG} Internal Symbolic Dialect: §G=Goal | §R=Redline | §C=Contract | §D=DependsOn | §F=File | §S=SharedSchema | §P=Prefer | §X=Avoid | §A=Action | §V=Verify | §E=Risk; Ops: =>(flow) |(sep) !(forbid) ?(disputed) +(adopt) -(reject) ~(amend).`;
      const styleRule = dense
        ? 'Ultra-dense mode: compress internal fields (sharedSchema, antInstruction, interfaceContract, rationale) into telegraphic prose with § glyphs and operators; keep JSON keys, file paths, and <patch>/SEARCH/REPLACE syntax strictly intact.'
        : 'Use these glyphs to read and concisely author internal notes/summaries without breaking strict JSON keys, file paths, <patch>/SEARCH/REPLACE syntax, or client-facing clarity.';
      const glossaryRule = allowAutoGlossary
        ? 'You may define up to 5 temporary round aliases at the top via §MAP:k=v.'
        : 'Do NOT invent custom aliases or undefined shorthand.';
      return `${legend}\n${styleRule} ${glossaryRule}`;
    }

    const legend = compact
      ? `${this.PROTOCOL_TAG} §G目标|§R红线|§C契约|§D依赖|§F文件|§S字典|§P偏好|§X避坑|§A动作|§V验收|§E风险；=>|!?+-~`
      : `${this.PROTOCOL_TAG} 内部符号协议：§G目标 | §R红线 | §C契约 | §D依赖 | §F文件 | §S共享字典 | §P偏好 | §X避坑 | §A动作 | §V验收 | §E风险；算子 =>产出 |分隔 !严禁 ?待决 +采纳 -驳回 ~折中。`;
    const styleRule = dense
      ? '极简电报体：内部字段（sharedSchema/antInstruction/interfaceContract/rationale）尽量去虚词并用 § 算子压缩；严禁破坏 JSON 键名、文件路径及 <patch>/SEARCH/REPLACE 语法。'
      : '可读懂并在内部说明/摘要字段用巴别符号精简表达，但严禁破坏严格 JSON 键名、文件路径、<patch>/SEARCH/REPLACE 语法或面向甲方的可读性。';
    const glossaryRule = allowAutoGlossary
      ? '允许在内部通信头部用 §MAP:k=v 定义最多 5 个本轮临时缩写。'
      : '严禁自造未定义缩写词表。';
    return `${legend}\n${styleRule}${glossaryRule}`;
  }

  /** 0 Token 本地确定性上下文压缩器（保护代码块与纯代码/JSON 正文） */
  static compressText(
    rawText: string,
    { mode = 'symbolic_lite', maxChars = 0 }: { mode?: BabelMode | string; maxChars?: number } = {}
  ): string {
    const src = String(rawText ?? '');
    if (!src.trim()) return '';

    const trimmed = src.trim();
    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
      /^<!doctype\s+html|^<html\b/i.test(trimmed)
    ) {
      return maxChars > 0 && trimmed.length > maxChars ? `${trimmed.slice(0, maxChars - 1)}…` : trimmed;
    }

    const dense = mode === 'ultra_dense';
    const normalized = src.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const segments = normalized.split(/(```[\s\S]*?```)/g);
    let replaced = false;

    const headingRules: Array<[RegExp, string]> = [
      [/【(?:核心目标|任务目标|目标)】\s*[:：]?/g, '§G:'],
      [/【(?:甲方当次核心红线|甲方核心红线|核心红线|验收红线)】\s*[:：]?/g, '§R:'],
      [/【(?:交接标准|接口契约|契约)】\s*[:：]?/g, '§C:'],
      [/【(?:全局共享契约字典|全局共享数据契约|共享契约字典)[^】]*】\s*[:：]?/g, '§S:'],
      [/【(?:避坑禁区|避坑红线|避坑红线\/点踩禁区\s*\(avoid\))】\s*[:：]?/g, '§X:'],
      [/【(?:偏好风格|偏好风格\/工程习惯\s*\(prefer\))】\s*[:：]?/g, '§P:'],
      [/【(?:验收标准|本里程碑验收标准)】\s*[:：]?/g, '§V:'],
      [/【(?:本职执行要求|执行要求|操作步骤)】\s*[:：]?/g, '§A:'],
      [/(^|\n)\s*(?:Objective|Core Goal|Goal)\s*:\s*/gi, '$1§G:'],
      [/(^|\n)\s*(?:Client Core Redlines|Core Redlines|Redlines)\s*:\s*/gi, '$1§R:'],
      [/(^|\n)\s*(?:Interface Contract|Contract)\s*:\s*/gi, '$1§C:'],
      [/(^|\n)\s*(?:SharedSchema|Shared Schema)\s*:\s*/gi, '$1§S:'],
      [/(^|\n)\s*(?:Avoid Rules|Avoid)\s*:\s*/gi, '$1§X:'],
      [/(^|\n)\s*(?:Prefer|Preferences)\s*:\s*/gi, '$1§P:'],
      [/(^|\n)\s*(?:Acceptance Criteria|Acceptance)\s*:\s*/gi, '$1§V:'],
      [/(^|\n)\s*(?:Instruction|Task Brief)\s*:\s*/gi, '$1§A:']
    ];

    const fillerPatterns: RegExp[] = [
      /(?:请务必注意|需要注意的是|请注意|请严格按照以下要求|请确保严格遵循以下要求)[，,：:\s]*/g,
      /(?:Please note that|Please make sure to|Be sure to strictly follow)\s*/gi
    ];

    const transformedSegments = segments.map((seg, idx) => {
      if (idx % 2 === 1) return seg;

      let out = seg
        .split('\n')
        .map(l => l.replace(/[ \t]+$/g, ''))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n');

      for (const [re, target] of headingRules) {
        const next = out.replace(re, target);
        if (next !== out) {
          replaced = true;
          out = next;
        }
      }

      if (dense) {
        for (const re of fillerPatterns) {
          const next = out.replace(re, '');
          if (next !== out) {
            replaced = true;
            out = next;
          }
        }

        const lines = out.split('\n');
        const compactLines: string[] = [];
        let listBuf: string[] = [];
        const flushList = (): void => {
          if (listBuf.length === 0) return;
          if (listBuf.length >= 2) {
            compactLines.push(listBuf.join(' | '));
            replaced = true;
          } else {
            compactLines.push(listBuf[0]);
          }
          listBuf = [];
        };
        for (const line of lines) {
          const m = line.match(/^\s*(?:[-*•]|\d+[.)、])\s+(.+)$/);
          if (m && m[1].trim().length > 0 && m[1].trim().length <= 48 && !/[{}[\]]/.test(m[1])) {
            listBuf.push(m[1].trim());
          } else {
            flushList();
            compactLines.push(line);
          }
        }
        flushList();
        out = compactLines.join('\n').replace(/\n{3,}/g, '\n\n');
      }

      return out;
    });

    let result = transformedSegments.join('').trim();
    if (!result) return '';
    if (replaced && !result.startsWith(this.PROTOCOL_TAG)) {
      result = `${this.PROTOCOL_TAG}\n${result}`;
    }
    if (maxChars > 0 && result.length > maxChars) {
      result = `${result.slice(0, Math.max(16, maxChars - 1))}…`;
    }
    return result;
  }

  /** 出库纯净防泄露检测器：拦截意外混入成品的巴别内部协议标记 */
  static auditDeliverablePurity(filePath: string, content: string): BabelPurityAuditResult {
    const text = String(content ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = text.split('\n');
    const tagRe = /⟦BBL(?::v\d+)?⟧/;
    const glyphRe = /(?:^|[\s(>\[【"'`*_#-])§(?:G|R|C|D|F|S|P|X|A|V|E|MAP)\s*[:：]/;
    const findings: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (tagRe.test(line) || glyphRe.test(line)) {
        findings.push(`L${i + 1}: ${line.trim().slice(0, 90)}`);
        if (findings.length >= 6) break;
      }
    }

    const clean = findings.length === 0;
    const label = String(filePath || 'deliverable');
    return {
      clean,
      findings,
      summary: clean
        ? `${label} 出库纯净校验通过`
        : `${label} 检测到 ${findings.length} 处巴别协议标记泄露（${findings[0]}）`
    };
  }
}

/* ----------------------------------------------------------------------------
 * 3. FileOutlineAnalyzer（文件结构大纲提取、关键词检索与滑动窗口切分器）
 * ---------------------------------------------------------------------------- */

/** 文件结构大纲提取、关键词检索、按行调阅与滑动窗口切分器 */
export class FileOutlineAnalyzer {
  /** 按模型能力或用户手动配置动态决定单文件直读上限 */
  static getDynamicDirectReadLimit(
    modelName = '',
    userSetting = 0,
    _options: Record<string, unknown> = {}
  ): number {
    const manual = Number(userSetting) || 0;
    if (manual > 0) return manual;
    const m = String(modelName || '').toLowerCase();
    if (/gemini/.test(m)) return 80000;
    if (/claude|sonnet|opus|gpt-4|gpt-5|o1|o3|o4|deepseek|qwen-max|qwen-plus|qwen3|llama-3\.[1-3]|70b|72b|32b|128k/.test(m)) {
      return 45000;
    }
    return 16000;
  }

  /** 统一为文本添加显式行号前缀（${lineNo}: ${line}） */
  static formatWithLineNumbers(text: string, startLine = 1): string {
    const baseLine = Math.max(1, Number(startLine) || 1);
    const lines = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    return lines.map((line, idx) => `${baseLine + idx}: ${line}`).join('\n');
  }

  /** 提取单文件的结构化大纲（默认支持 400+ 章节/符号，超长时首尾+均匀采样保留全局目录） */
  static extractOutline(filePath: string, content: string, maxItems = 400): FileOutlineResult {
    const text = String(content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = text.split('\n');
    const ext = (String(filePath || '').split('.').pop() || '').toLowerCase();
    const items: string[] = [];

    if (ext === 'json') {
      try {
        const parsed = JSON.parse(text) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (Array.isArray(v)) {
              const sampleIds = v
                .slice(0, 8)
                .map(x => {
                  if (!x || typeof x !== 'object') return '';
                  const obj = x as Record<string, unknown>;
                  return String(obj.id || obj.name || '');
                })
                .filter(Boolean);
              items.push(`key "${k}": Array(${v.length})${sampleIds.length ? ` [含: ${sampleIds.join(', ')}]` : ''}`);
            } else if (v && typeof v === 'object') {
              items.push(`key "${k}": Object{${Object.keys(v as Record<string, unknown>).slice(0, 12).join(', ')}}`);
            } else {
              items.push(`key "${k}": ${JSON.stringify(v).slice(0, 70)}`);
            }
          }
        } else if (Array.isArray(parsed)) {
          items.push(`Root Array(${parsed.length})`);
        }
      } catch {
        items.push('JSON 解析失败，按行扫描顶层键：');
        lines.forEach((l, i) => {
          if (/^\s{0,4}"[^"]+"\s*:/.test(l)) {
            items.push(`L${i + 1}: ${l.trim().slice(0, 90)}`);
          }
        });
      }
    } else if (['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx'].includes(ext)) {
      lines.forEach((l, i) => {
        const t = l.trim();
        if (
          /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:class|function|interface|type)\s+/.test(t) ||
          /^export\s+(?:const|let|var|\{|\*)/.test(t) ||
          /^\s{2,4}(?:static\s+)?(?:async\s+)?[a-zA-Z_$][\w$]*\s*\([^)]*\)\s*\{/.test(l)
        ) {
          if (!/^\s*(?:if|for|while|switch|catch)\s*\(/.test(l)) {
            items.push(`L${i + 1}: ${t.slice(0, 110)}`);
          }
        }
      });
    } else if (ext === 'py') {
      lines.forEach((l, i) => {
        if (/^\s*(?:async\s+def|def|class)\s+/.test(l)) {
          items.push(`L${i + 1}: ${l.trim().slice(0, 110)}`);
        }
      });
    } else if (ext === 'html' || ext === 'htm') {
      const ids: string[] = [];
      lines.forEach((l, i) => {
        const idMatches = l.match(/\bid=["']([^"']+)["']/g);
        if (idMatches) {
          idMatches.forEach(m => ids.push(`#${m.replace(/^id=["']|["']$/g, '')}(L${i + 1})`));
        }
        if (/^\s*<(?:section|header|main|footer|nav|script|style)\b/i.test(l)) {
          items.push(`L${i + 1}: ${l.trim().slice(0, 100)}`);
        }
      });
      if (ids.length > 0) items.push(`DOM IDs (${ids.length}个): ${ids.slice(0, 80).join(', ')}`);
    } else if (ext === 'md' || ext === 'markdown' || ext === 'txt') {
      lines.forEach((l, i) => {
        const trimmed = l.trim();
        if (/^#{1,4}\s+/.test(trimmed) || /^第[一二三四五六七八九十百千万0-9]+[章回节卷幕]/.test(trimmed)) {
          items.push(`L${i + 1}: ${trimmed.slice(0, 100)}`);
        }
      });
    } else {
      const step = Math.max(1, Math.floor(lines.length / 40));
      for (let i = 0; i < lines.length; i += step) {
        if (lines[i].trim()) items.push(`L${i + 1}: ${lines[i].trim().slice(0, 90)}`);
      }
    }

    let finalOutline = items;
    if (items.length > maxItems) {
      const headCnt = Math.floor(maxItems * 0.4);
      const tailCnt = Math.floor(maxItems * 0.4);
      const midBudget = maxItems - headCnt - tailCnt;
      const midPool = items.slice(headCnt, items.length - tailCnt);
      const midPicked: string[] = [];
      const stride = Math.max(1, Math.floor(midPool.length / Math.max(1, midBudget)));
      for (let i = 0; i < midPool.length && midPicked.length < midBudget; i += stride) {
        midPicked.push(midPool[i]);
      }
      finalOutline = [
        ...items.slice(0, headCnt),
        `...（中间共 ${midPool.length} 条目录，抽样展示 ${midPicked.length} 条，可用 needSearch 关键词精确检索）...`,
        ...midPicked,
        ...items.slice(items.length - tailCnt)
      ];
    }

    return {
      totalLines: lines.length,
      totalChars: text.length,
      totalOutlineCount: items.length,
      outlineLines: finalOutline
    };
  }

  /** AI 版 Ctrl+F：在指定文件中按关键词或正则全文搜索匹配行号及上下文 */
  static searchKeyword(
    filePath: string,
    content: string,
    keyword: string,
    maxMatches = 12,
    contextRadius = 2
  ): string {
    const kw = String(keyword || '').trim();
    if (!kw) return `【检索结果 ${filePath}】：关键词为空`;
    const lines = String(content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const kwLower = kw.toLowerCase();
    let regex: RegExp | null = null;
    if (kw.startsWith('/') && kw.lastIndexOf('/') > 0) {
      try {
        const lastSlash = kw.lastIndexOf('/');
        const rawFlags = kw.slice(lastSlash + 1);
        if (/^[gimsuy]*$/.test(rawFlags)) {
          const safeFlags = rawFlags.replace(/[gy]/g, '') || 'i';
          regex = new RegExp(kw.slice(1, lastSlash), safeFlags);
        }
      } catch {
        regex = null;
      }
    }

    const hits: string[] = [];
    let totalHits = 0;
    for (let i = 0; i < lines.length; i++) {
      const matched = regex ? regex.test(lines[i]) : lines[i].toLowerCase().includes(kwLower);
      if (matched) {
        totalHits++;
        if (hits.length < maxMatches) {
          const s = Math.max(0, i - contextRadius);
          const e = Math.min(lines.length, i + contextRadius + 1);
          const snippet = this.formatWithLineNumbers(lines.slice(s, e).join('\n'), s + 1);
          hits.push(`--- 命中第 ${i + 1} 行 ---\n${snippet}`);
        }
      }
    }

    if (totalHits === 0) {
      return `【Ctrl+F 检索 ${filePath} 关键词 "${kw}"】：未找到任何匹配行（共 ${lines.length} 行）。`;
    }
    return `【Ctrl+F 检索 ${filePath} 关键词 "${kw}"】：共命中 ${totalHits} 处（展示前 ${hits.length} 处）：\n${hits.join('\n')}`;
  }

  /** AI 按行号精确调阅原文（统一显式行号格式，方便精确构造 SEARCH 块） */
  static readLineRange(
    filePath: string,
    content: string,
    startLine = 1,
    endLine = 120,
    maxLines = 220
  ): string {
    const lines = String(content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const total = lines.length;
    const s = Math.max(1, Math.min(total, Number(startLine) || 1));
    const rawEnd = Math.max(s, Number(endLine) || s + 100);
    const e = Math.min(total, rawEnd, s + maxLines - 1);
    const body = this.formatWithLineNumbers(lines.slice(s - 1, e).join('\n'), s);
    return `【精确调阅原文 ${filePath} · L${s}~L${e} / 共 ${total} 行】\n${body}`;
  }

  /** 将超长单文件按行边界切分为带重叠的滑动窗口，供并行无记忆分片审查 */
  static splitSlidingWindows(content: string, windowChars = 48000, overlapChars = 2000): SlidingWindowChunk[] {
    const text = String(content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const safeWinChars = Math.max(200, Number(windowChars) || 48000);
    const safeOverlap = Math.max(0, Math.min(Number(overlapChars) || 0, Math.floor(safeWinChars * 0.4)));
    const lines = text.split('\n');
    const windows: SlidingWindowChunk[] = [];
    let startIdx = 0;

    while (startIdx < lines.length) {
      let charAcc = 0;
      let endIdx = startIdx;
      while (endIdx < lines.length && (charAcc < safeWinChars || endIdx === startIdx)) {
        charAcc += lines[endIdx].length + 1;
        endIdx++;
      }
      const sliceText = lines.slice(startIdx, endIdx).join('\n');
      windows.push({
        windowIndex: windows.length + 1,
        startLine: startIdx + 1,
        endLine: endIdx,
        totalLines: lines.length,
        text: sliceText,
        numberedText: this.formatWithLineNumbers(sliceText, startIdx + 1)
      });
      if (endIdx >= lines.length) break;
      let backChars = 0;
      let nextStart = endIdx;
      while (nextStart > startIdx + 1 && backChars < safeOverlap) {
        nextStart--;
        backChars += lines[nextStart].length + 1;
      }
      startIdx = nextStart;
    }
    return windows;
  }

  /** 解析带可选行号区间的参考路径语法（如 ref/app.html#L801-1600 或 app.html#L1-800） */
  static parseRefSpec(rawSpec: string): ParsedRefSpec {
    const cleaned = String(rawSpec || '').trim().replace(/^ref\//i, '');
    const match = cleaned.match(/^(.*?)(?:#L?(\d+)(?:\s*[-~:]\s*L?(\d+))?)?$/i);
    if (!match) return { path: cleaned, startLine: null, endLine: null };
    const path = String(match[1] || '').trim();
    const startLine = match[2] ? Math.max(1, parseInt(match[2], 10)) : null;
    const endLine = match[3] ? Math.max(startLine || 1, parseInt(match[3], 10)) : startLine;
    return { path, startLine, endLine };
  }

  /** 按原路径、规范路径、ref/ 前缀与去 ref/ 前缀顺序从调阅池检索文件 */
  static lookupScopeFile(
    scopeFilesMap: Map<string, string> | null | undefined,
    rawPath: string
  ): { key: string; content: string } | null {
    if (!(scopeFilesMap instanceof Map)) return null;
    const raw = String(rawPath || '').trim();
    if (!raw) return null;
    if (scopeFilesMap.has(raw)) {
      return { key: raw, content: scopeFilesMap.get(raw) ?? '' };
    }
    const normPath = normalizeRelativeVirtualPath(raw);
    if (!normPath) return null;
    const strippedRef = normPath.replace(/^ref\//i, '');
    const candidates = [normPath, `ref/${normPath}`, strippedRef];
    for (const cand of candidates) {
      if (cand && scopeFilesMap.has(cand)) {
        return { key: cand, content: scopeFilesMap.get(cand) ?? '' };
      }
    }
    return null;
  }

  /** 为普通员工与评审员构建带显式行号的参考文件摘要：小文件直传全文，超限文件输出大纲、分段索引与首尾锚点 */
  static buildReferenceDigest(filePath: string, content: string, maxDirectChars = 6000): string {
    const text = String(content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = text.split('\n');
    if (text.length <= maxDirectChars) {
      return `【参考文件 ${filePath}（共 ${lines.length} 行 / ${text.length} 字符，完整原文）】：\n${this.formatWithLineNumbers(text, 1)}`;
    }

    const { outlineLines, totalOutlineCount } = this.extractOutline(filePath, text, 140);
    const segSize = Math.max(1000, Math.min(24000, maxDirectChars * 2));
    const segments = this.splitSlidingWindows(text, segSize, 0);
    const segIndexLines = segments.map(seg => {
      const segOut = this.extractOutline(filePath, seg.text, 4).outlineLines.slice(0, 3);
      const hint = segOut.length > 0 ? segOut.join(' | ') : seg.text.trim().split('\n')[0]?.slice(0, 70) || '';
      return `- ${filePath}#L${seg.startLine}-${seg.endLine} (${seg.text.length}字): ${hint}`;
    });

    const headCount = Math.min(25, lines.length);
    const tailStart = Math.max(headCount, lines.length - 25);
    const sections = [
      `【参考文件 ${filePath}（共 ${lines.length} 行 / ${text.length} 字符，自动分段索引与大纲）】：`,
      `--- 可派发/可调阅分段地图（共 ${segments.length} 段，可用 needSearch/needRead 或 #L起-止 精准读取） ---\n${segIndexLines.join('\n')}`,
      `--- 结构大纲（共 ${totalOutlineCount} 项） ---\n${outlineLines.length > 0 ? outlineLines.join('\n') : '(无显式符号大纲)'}`,
      `--- 头部锚点 (L1~L${headCount}) ---\n${this.formatWithLineNumbers(lines.slice(0, headCount).join('\n'), 1)}`
    ];
    if (tailStart < lines.length) {
      sections.push(
        `--- 尾部锚点 (L${tailStart + 1}~L${lines.length}) ---\n${this.formatWithLineNumbers(lines.slice(tailStart).join('\n'), tailStart + 1)}`
      );
    }
    return sections.join('\n\n');
  }

  /** 为下游普通员工生成上游已完工文件的精简真实接口/结构摘要（不塞全量源码） */
  static extractInterfaceSummary(filePath: string, content: string): string {
    const info = this.extractOutline(filePath, content, 60);
    const outlineStr =
      info.outlineLines.length > 0
        ? info.outlineLines.slice(0, 45).join('\n')
        : this.formatWithLineNumbers(String(content || '').slice(0, 1200), 1);
    return `【上游已完工文件 ${filePath}（${info.totalLines}行）真实结构与导出摘要】：\n${outlineStr}`;
  }

  /**
   * 为部门主管与产品经理构建全覆盖审查视图：
   * - <= maxChars：直传带显式行号的完整原文；
   * - > maxChars：传「完整不截断目录大纲 + 沙箱报错上下文 + 首尾锚点」，支持 needSearch / needRead 精准调阅。
   */
  static buildReviewDigest(
    filePath: string,
    content: string,
    sandboxResult: Partial<SandboxSelfCheckSummary> | null = null,
    maxChars = 45000
  ): string {
    const text = String(content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = text.split('\n');
    if (text.length <= maxChars) {
      return `[完整原文直读模式：共 ${lines.length} 行 / ${text.length} 字符，上限 ${maxChars} 字]\n${this.formatWithLineNumbers(text, 1)}`;
    }

    const { outlineLines, totalOutlineCount } = this.extractOutline(filePath, text, 400);
    const sections = [
      `[超长文件大纲视图：共 ${lines.length} 行 / ${text.length} 字符（超出直读上限 ${maxChars} 字）。如需查看中间段落再开补丁，请先返回 needSearch(关键词检索) 或 needRead(按行号调阅)！]`,
      `--- 1. 全文结构大纲（共 ${totalOutlineCount} 项，含精确行号） ---\n${outlineLines.length > 0 ? outlineLines.join('\n') : '(无显式符号大纲)'}`
    ];

    const errLines = Array.isArray(sandboxResult?.errorLines) ? sandboxResult.errorLines : [];
    if (errLines.length > 0) {
      const ctxBlocks = errLines.slice(0, 4).map(ln => {
        const s = Math.max(0, ln - 18);
        const e = Math.min(lines.length, ln + 18);
        const snippet = this.formatWithLineNumbers(lines.slice(s, e).join('\n'), s + 1);
        return `【沙箱报错第 ${ln} 行附近上下文 (L${s + 1}~L${e})】\n${snippet}`;
      });
      sections.push(`--- 2. 沙箱定位异常上下文 ---\n${ctxBlocks.join('\n\n')}`);
    }

    const headCount = Math.min(35, lines.length);
    const tailStart = Math.max(headCount, lines.length - 35);
    sections.push(
      `--- 3. 文件头部锚点 (L1~L${headCount}) ---\n${this.formatWithLineNumbers(lines.slice(0, headCount).join('\n'), 1)}`
    );
    if (tailStart < lines.length) {
      sections.push(
        `--- 4. 文件尾部锚点 (L${tailStart + 1}~L${lines.length}) ---\n${this.formatWithLineNumbers(lines.slice(tailStart).join('\n'), tailStart + 1)}`
      );
    }

    return sections.join('\n\n');
  }
}

/* ----------------------------------------------------------------------------
 * 4. AutoSegmenter（全链路智能自动分段引擎）
 * ---------------------------------------------------------------------------- */

/** 全链路智能自动分段引擎（超长需求 Map-Reduce 提炼 / 大参考文件分段地图 / 员工按需调阅与分片协同成稿 / 关键词聚焦上下文） */
export class AutoSegmenter {
  static isEnabled(orchestrator: { autoSegment?: boolean } | null = null): boolean {
    return orchestrator?.autoSegment !== false;
  }

  /** 1. 超长甲方需求自动分段提炼 */
  static async prepareOversizedGoal(params: {
    userGoal: string;
    pmReadLimit?: number;
    orchestrator: AutoSegmentOrchestratorLike;
    relayEngine: AutoSegmentRelayLike;
    signal?: AbortSignal | null;
    isSimulation?: boolean;
    lang?: string;
    callbacks?: AutoSegmentCallbacks;
  }): Promise<{ effectiveGoal: string; segmented: boolean; windowCount?: number }> {
    const {
      userGoal,
      pmReadLimit = 45000,
      orchestrator,
      relayEngine,
      signal = null,
      isSimulation = true,
      lang = 'zh-CN',
      callbacks = {}
    } = params;

    const text = String(userGoal || '');
    const goalBudget = Math.max(1200, Math.floor(pmReadLimit * 0.45));
    if (!this.isEnabled(orchestrator) || text.length <= goalBudget) {
      return { effectiveGoal: text, segmented: false };
    }

    if (orchestrator?.refFilesMap instanceof Map) {
      orchestrator.refFilesMap.set('__client_full_brief.txt', text);
    }

    const winChars = Math.max(1000, Math.min(18000, Math.floor(goalBudget * 0.65)));
    const windows = FileOutlineAnalyzer.splitSlidingWindows(text, winChars, 500);
    callbacks.onNestFeed?.(
      'arch',
      `[自动分段 · 超长需求] 需求书共 ${text.length} 字（超过直读预算 ${goalBudget} 字），已自动拆为 ${windows.length} 段并行提炼，全文已挂载至 ref/__client_full_brief.txt！`
    );
    callbacks.onLog?.(
      'qa',
      `🧩 [自动分段·需求提炼] 甲方需求 ${text.length} 字 ➔ 切分为 ${windows.length} 段并行提炼核心要点与红线`
    );

    const digests: string[] = new Array<string>(windows.length);
    const sysPrompt = [
      '你是工蚁系统的【需求分段提炼员】（无历史记忆，仅提炼下方这一段甲方需求书的核心信息）。',
      getLanguageOutputDirective(lang),
      '请原样保留所有硬性红线、具体文件名、数据指标、专有名词与核心功能要求，压缩冗余措辞，输出 180~350 字精炼要点（纯文本条目，勿输出多余寒暄）。'
    ].join('\n');

    await orchestrator.runConcurrentPool(
      windows,
      Math.min(orchestrator.concurrencyLimit || 4, windows.length),
      async win => {
        const usrPrompt = `这是完整甲方需求书的第 ${win.windowIndex}/${windows.length} 段（行号 L${win.startLine}~L${win.endLine} / 共 ${win.totalLines} 行）：\n\n${win.text}`;
        const res = await relayEngine.executeWithRelay({
          taskLabel: `需求分段提炼#${win.windowIndex}`,
          role: 'ant',
          computeTier: 'low',
          systemPrompt: sysPrompt,
          userPrompt: usrPrompt,
          outputMode: 'text',
          maxRelayBatons: 1,
          signal,
          simulationHandler: isSimulation
            ? async ({ doneSymbol }: { doneSymbol?: string }) => {
                await delayMs(140, signal);
                const preview = win.text
                  .split('\n')
                  .map(s => s.trim())
                  .filter(Boolean)
                  .slice(0, 6)
                  .join('；')
                  .slice(0, 260);
                return { text: `${preview}\n${doneSymbol || ''}`, finishReason: 'stop' };
              }
            : null
        });
        digests[win.windowIndex - 1] = `### 需求第 ${win.windowIndex}/${windows.length} 段（原文 ref/__client_full_brief.txt#L${win.startLine}-${win.endLine}）\n${String(res.content || '').trim()}`;
      }
    );

    const effectiveGoal = [
      `【系统已对超长甲方需求（原长 ${text.length} 字 / ${windows[0]?.totalLines || 0} 行）自动分段提炼为以下结构化需求地图；完整原文已挂载为 ref/__client_full_brief.txt，任意工单可通过 refFiles: ["__client_full_brief.txt#L起-止"] 精准读取原段】：`,
      digests.filter(Boolean).join('\n\n')
    ].join('\n\n');

    return { effectiveGoal, segmented: true, windowCount: windows.length };
  }

  /** 2. 超大参考资料自动分段地图构建 */
  static async buildSegmentedReferenceAtlas(params: {
    refFilesMap?: Map<string, string> | null;
    pmReadLimit?: number;
    antReadLimit?: number;
    orchestrator?: AutoSegmentOrchestratorLike | null;
    relayEngine?: AutoSegmentRelayLike | null;
    signal?: AbortSignal | null;
    isSimulation?: boolean;
    lang?: string;
    callbacks?: AutoSegmentCallbacks;
  }): Promise<string> {
    const {
      refFilesMap,
      pmReadLimit = 45000,
      antReadLimit = 16000,
      orchestrator = null,
      relayEngine = null,
      signal = null,
      isSimulation = true,
      lang = 'zh-CN',
      callbacks = {}
    } = params;

    if (!(refFilesMap instanceof Map) || refFilesMap.size === 0) return '';

    const totalBudget = Math.max(1200, Math.floor(pmReadLimit * 0.45));
    const perFileDirect = Math.max(800, Math.min(6000, Math.floor(totalBudget / Math.max(1, refFilesMap.size))));
    const segSize = Math.max(1200, Math.min(24000, Math.floor(antReadLimit * 0.55)));
    const parts: string[] = [];

    for (const [p, rawContent] of refFilesMap.entries()) {
      const content = String(rawContent || '');
      if (!this.isEnabled(orchestrator) || content.length <= perFileDirect) {
        parts.push(FileOutlineAnalyzer.buildReferenceDigest(p, content, perFileDirect));
        continue;
      }

      const segments = FileOutlineAnalyzer.splitSlidingWindows(content, segSize, 0);
      const outlinesPerSeg = segments.map(seg => FileOutlineAnalyzer.extractOutline(p, seg.text, 6).outlineLines);
      const sparseSegments = outlinesPerSeg.filter(o => o.length === 0).length;
      const needsAiIndex = content.length > 24000 && sparseSegments > segments.length * 0.5 && segments.length <= 16;

      const segSummaries: string[] = new Array<string>(segments.length);
      if (needsAiIndex && relayEngine && orchestrator) {
        callbacks.onNestFeed?.(
          'arch',
          `[自动分段 · 参考档案] ${p}（${content.length}字，无显式目录），正自动切分为 ${segments.length} 段建立语义导航地图...`
        );
        await orchestrator.runConcurrentPool(
          segments,
          Math.min(orchestrator.concurrencyLimit || 4, segments.length),
          async seg => {
            const res = await relayEngine.executeWithRelay({
              taskLabel: `参考分段索引#${seg.windowIndex}·${p}`,
              role: 'ant',
              computeTier: 'low',
              systemPrompt: `你是文档分段索引员。用一句话（35字内）概括下方片段的主题、关键实体或功能模块。${getLanguageOutputDirective(lang)}`,
              userPrompt: `文件 ${p} 第 ${seg.windowIndex}/${segments.length} 段（L${seg.startLine}~L${seg.endLine}）：\n${seg.text.slice(0, 6000)}`,
              outputMode: 'text',
              maxRelayBatons: 1,
              signal,
              simulationHandler: isSimulation
                ? async ({ doneSymbol }: { doneSymbol?: string }) => {
                    await delayMs(140, signal);
                    return {
                      text: `${seg.text.trim().split('\n')[0]?.slice(0, 50) || '正文片段'}\n${doneSymbol || ''}`,
                      finishReason: 'stop'
                    };
                  }
                : null
            });
            segSummaries[seg.windowIndex - 1] = String(res.content || '').replace(/\s+/g, ' ').slice(0, 80);
          }
        );
      }

      const mapLines = segments.map((seg, idx) => {
        const localSyms = outlinesPerSeg[idx].slice(0, 4).join(' | ');
        const desc = segSummaries[idx] || localSyms || seg.text.trim().split('\n')[0]?.slice(0, 70) || '(空白段)';
        return `- ${p}#L${seg.startLine}-${seg.endLine}（${seg.endLine - seg.startLine + 1}行 / ${seg.text.length}字）：${desc}`;
      });

      const totalLines = segments[0]?.totalLines || content.split('\n').length;
      const allLines = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
      const headCount = Math.min(20, allLines.length);
      const tailStart = Math.max(headCount, allLines.length - 20);
      parts.push(
        [
          `【超大参考文件 ${p}（共 ${totalLines} 行 / ${content.length} 字符，已自动切为 ${segments.length} 段导航地图）】：`,
          `--- 可直接按段派单的区间地图（tasks[].refFiles 支持填 "${p}#L起始行-结束行"） ---\n${mapLines.join('\n')}`,
          `--- 头部锚点 (L1~L${headCount}) ---\n${FileOutlineAnalyzer.formatWithLineNumbers(allLines.slice(0, headCount).join('\n'), 1)}`,
          tailStart < allLines.length
            ? `--- 尾部锚点 (L${tailStart + 1}~L${allLines.length}) ---\n${FileOutlineAnalyzer.formatWithLineNumbers(allLines.slice(tailStart).join('\n'), tailStart + 1)}`
            : ''
        ]
          .filter(Boolean)
          .join('\n\n')
      );
    }

    return `\n甲方附带的参考资料与自动分段地图（超大文件可按 "文件名#L起-止" 精准分派给不同员工，或在单工单上设 "segmentProcess": true 触发全文件分片协同改写）：\n${parts.join('\n\n')}`;
  }

  /** 3. 判断某普通员工工单的纯文本返回是否为工具调用（needSearch / needRead / needMcp） */
  static parseWorkerToolRequest(rawText: string): WorkerToolRequest | null {
    const cleaned = stripOuterCodeFence(rawText, true);
    if (!cleaned.startsWith('{') || !cleaned.endsWith('}')) return null;
    try {
      const parsed = JSON.parse(cleaned) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      const obj = parsed as Record<string, unknown>;
      const keys = Object.keys(obj);
      if (keys.length === 0 || !keys.every(k => k === 'needSearch' || k === 'needRead' || k === 'needMcp')) {
        return null;
      }
      const hasSearch = Array.isArray(obj.needSearch) && obj.needSearch.length > 0;
      const hasRead = Array.isArray(obj.needRead) && obj.needRead.length > 0;
      const hasMcp = Array.isArray(obj.needMcp) && obj.needMcp.length > 0;
      return hasSearch || hasRead || hasMcp ? (obj as WorkerToolRequest) : null;
    } catch {
      return null;
    }
  }

  /** 4. 普通员工带自主按需调阅（needSearch / needRead）与受控外部 MCP 工具（needMcp）执行器 */
  static async executeWorkerWithPreRead(params: {
    taskLabel: string;
    computeTier?: string;
    systemPrompt: string;
    initialUserPrompt: string;
    scopeFilesMap?: Map<string, string> | null;
    hasFoldedRef?: boolean;
    mcpToolsDigest?: string;
    onMcpToolCall?: ((serverRef: string, toolName: string, args: Record<string, unknown>) => Promise<McpToolExecutionOutcome | string> | McpToolExecutionOutcome | string) | null;
    creative?: boolean;
    temperatureOverride?: number | null;
    topPOverride?: number | null;
    acquireOptions?: Record<string, unknown>;
    maxRelayBatons?: number;
    relayEngine: AutoSegmentRelayLike;
    signal?: AbortSignal | null;
    simulationHandler?: ((ctx: Record<string, unknown>) => Promise<{ text: string; finishReason?: string }>) | null;
    onBatonProgress?: ((info: Record<string, unknown>) => void) | null;
    callbacks?: AutoSegmentCallbacks;
  }): Promise<AutoSegmentRelayResult> {
    const {
      taskLabel,
      computeTier = 'low',
      systemPrompt,
      initialUserPrompt,
      scopeFilesMap = null,
      hasFoldedRef = false,
      mcpToolsDigest = '',
      onMcpToolCall = null,
      creative = false,
      temperatureOverride = null,
      topPOverride = null,
      acquireOptions = {},
      maxRelayBatons = 6,
      relayEngine,
      signal = null,
      simulationHandler = null,
      onBatonProgress = null,
      callbacks = {}
    } = params;

    const canRefRead = Boolean(hasFoldedRef && scopeFilesMap instanceof Map && scopeFilesMap.size > 0);
    const canMcpCall = Boolean(mcpToolsDigest && typeof onMcpToolCall === 'function');
    if (!canRefRead && !canMcpCall) {
      return await relayEngine.executeWithRelay({
        taskLabel,
        role: 'ant',
        computeTier,
        systemPrompt,
        userPrompt: initialUserPrompt,
        outputMode: 'text',
        creative,
        temperatureOverride,
        topPOverride,
        acquireOptions,
        maxRelayBatons,
        signal,
        simulationHandler,
        onBatonProgress
      });
    }

    const toolGuideParts: string[] = [];
    if (canRefRead && scopeFilesMap) {
      const refPaths = Array.from(scopeFilesMap.keys()).slice(0, 8).join('、');
      toolGuideParts.push(
        `【参考资料按需分段调阅协议（已挂载：${refPaths}）】：`,
        '若需先核对超大参考文件的中间具体段落再动笔，可只返回以下纯 JSON（仅含 needSearch/needRead 键）：',
        '{ "needSearch": [{ "filePath": "文件路径", "keyword": "关键词" }], "needRead": [{ "filePath": "文件路径", "startLine": 100, "endLine": 260 }] }',
        '系统将用 0 Token 立刻递送带显式行号的原文片段；输出最终成品正文时严禁夹带任何调阅 JSON 或行号前缀。'
      );
    }
    if (canMcpCall) {
      toolGuideParts.push(
        '【外部 MCP 工具按需调用协议（最多 2 轮，调用结果仅限本工单使用）】：',
        '若需调用外部 MCP 插件执行音视频/图像处理、查证文档或生成素材，可只返回以下纯 JSON：',
        '{ "needMcp": [{ "server": "服务器ID或名称", "tool": "工具名", "arguments": {} }] }',
        `当前可用 MCP 工具清单：\n${mcpToolsDigest}`,
        '如信息与产物已够用，请直接输出最终成品正文（严禁夹带任何调用 JSON）。'
      );
    }
    const toolGuide = toolGuideParts.join('\n');

    const accumulatedSnippets: string[] = [];
    const seenQueries = new Set<string>();
    let currentPrompt = initialUserPrompt;
    const maxToolRounds = 2;

    for (let round = 0; round <= maxToolRounds; round++) {
      const res = await relayEngine.executeWithRelay({
        taskLabel: round === 0 ? taskLabel : `${taskLabel}·工具返回后成稿#${round}`,
        role: 'ant',
        computeTier,
        systemPrompt: round < maxToolRounds ? `${systemPrompt}\n\n${toolGuide}` : systemPrompt,
        userPrompt: currentPrompt,
        outputMode: 'text',
        creative,
        temperatureOverride,
        topPOverride,
        acquireOptions,
        maxRelayBatons,
        signal,
        simulationHandler: round === 0 ? simulationHandler : null,
        onBatonProgress
      });

      if (round >= maxToolRounds) return res;
      const toolReq = this.parseWorkerToolRequest(res.content);
      if (!toolReq) return res;

      let added = 0;
      let mcpExecuted = 0;
      if (canRefRead && scopeFilesMap) {
        for (const q of (toolReq.needSearch || []).slice(0, 5)) {
          const rawP = String(q?.filePath || '').trim();
          const kw = String(q?.keyword || '').trim();
          const key = `s::${rawP}::${kw}`;
          if (!rawP || !kw || seenQueries.has(key)) continue;
          seenQueries.add(key);
          added++;
          const hit = FileOutlineAnalyzer.lookupScopeFile(scopeFilesMap, rawP);
          accumulatedSnippets.push(
            hit && typeof hit.content === 'string'
              ? FileOutlineAnalyzer.searchKeyword(hit.key, hit.content, kw, 10, 2)
              : `【检索失败】：未找到参考文件 ${rawP}`
          );
        }
        for (const r of (toolReq.needRead || []).slice(0, 5)) {
          const rawP = String(r?.filePath || '').trim();
          const sLine = Number(r?.startLine) || 1;
          const eLine = Number(r?.endLine) || sLine + 140;
          const key = `r::${rawP}::${sLine}::${eLine}`;
          if (!rawP || seenQueries.has(key)) continue;
          seenQueries.add(key);
          added++;
          const hit = FileOutlineAnalyzer.lookupScopeFile(scopeFilesMap, rawP);
          accumulatedSnippets.push(
            hit && typeof hit.content === 'string'
              ? FileOutlineAnalyzer.readLineRange(hit.key, hit.content, sLine, eLine, 260)
              : `【按行调阅失败】：未找到参考文件 ${rawP}`
          );
        }
      }

      if (canMcpCall && onMcpToolCall && Array.isArray(toolReq.needMcp) && toolReq.needMcp.length > 0) {
        const pendingCalls: Array<{ srvRef: string; tName: string; tArgs: Record<string, unknown> }> = [];
        for (const item of toolReq.needMcp.slice(0, 4)) {
          const srvRef = String(item?.server || item?.serverId || '').trim();
          const tName = String(item?.tool || item?.name || '').trim();
          const tArgs = item?.arguments && typeof item.arguments === 'object' ? item.arguments : {};
          if (!srvRef || !tName) continue;
          const key = `mcp::${srvRef}::${tName}::${JSON.stringify(tArgs)}`;
          if (seenQueries.has(key)) continue;
          seenQueries.add(key);
          pendingCalls.push({ srvRef, tName, tArgs });
        }
        if (pendingCalls.length > 0) {
          const mcpResults = await Promise.all(
            pendingCalls.map(c =>
              Promise.resolve()
                .then(() => onMcpToolCall(c.srvRef, c.tName, c.tArgs))
                .catch((err: unknown): McpToolExecutionOutcome => {
                  if ((err instanceof Error && err.name === 'AbortError') || signal?.aborted) throw err;
                  return {
                    ok: false,
                    serverName: c.srvRef,
                    toolName: c.tName,
                    text: err instanceof Error ? err.message : String(err || 'MCP 调用失败')
                  };
                })
            )
          );
          for (let idx = 0; idx < mcpResults.length; idx++) {
            const mr = mcpResults[idx];
            const req = pendingCalls[idx];
            added++;
            mcpExecuted++;
            const isObj = typeof mr === 'object' && mr !== null;
            const srvLabel = (isObj ? mr.serverName : undefined) || req.srvRef;
            const toolLabel = (isObj ? mr.toolName : undefined) || req.tName;
            const okFlag = isObj ? mr.ok !== false : true;
            const resultText = typeof mr === 'string' ? mr : String(mr?.text ?? '');
            accumulatedSnippets.push(
              `【MCP 工具结果 ${srvLabel}/${toolLabel} (${okFlag ? '成功' : '失败'})】\n${resultText}`
            );
          }
        }
      }

      if (added === 0) return res;
      const refAdded = added - mcpExecuted;
      const summaryParts = [
        refAdded > 0 ? `参考原文 ${refAdded} 段` : '',
        mcpExecuted > 0 ? `MCP 工具 ${mcpExecuted} 次` : ''
      ]
        .filter(Boolean)
        .join(' + ');
      callbacks.onNestFeed?.('ant', `[员工工具调用] ${taskLabel} 已获取 ${summaryParts}，准备正式成稿...`);
      callbacks.onLog?.('ant', `🔎 [员工工具调用] ${taskLabel}：已获取 ${summaryParts}`);
      currentPrompt = `${initialUserPrompt}\n\n=== 系统已按你的要求递送以下客观参考与工具结果（输出成品时切勿保留行号前缀或调用协议） ===\n${accumulatedSnippets.join('\n\n')}`;
    }

    throw new Error('executeWorkerWithPreRead 意外终止');
  }

  /** 5. 判断普通员工工单是否应自动启用“整文件分片并行改写/翻译/重构”模式 */
  static detectWholeFileChunkTarget(
    rec: ChunkedTaskRecordLike | null | undefined,
    refFilesMap: Map<string, string> | null | undefined,
    antReadLimit: number
  ): { path: string; content: string } | null {
    if (
      !rec ||
      rec.segmentProcess !== true ||
      !(refFilesMap instanceof Map) ||
      !Array.isArray(rec.refFiles) ||
      rec.refFiles.length !== 1
    ) {
      return null;
    }
    const spec = FileOutlineAnalyzer.parseRefSpec(rec.refFiles[0]);
    if (spec.startLine !== null) return null;
    const hit = FileOutlineAnalyzer.lookupScopeFile(refFilesMap, spec.path);
    if (!hit || typeof hit.content !== 'string' || hit.content.length <= antReadLimit) return null;
    return { path: hit.key, content: hit.content };
  }

  /** 6. 超大单文件自动分片协同成稿引擎 */
  static async executeChunkedReferenceDraft(params: {
    rec: ChunkedTaskRecordLike;
    sourcePath: string;
    sourceContent: string;
    computeTier?: string;
    antReadLimit?: number;
    creative?: boolean;
    temperatureOverride?: number | null;
    topPOverride?: number | null;
    acquireOptions?: Record<string, unknown>;
    maxRelayBatons?: number;
    orchestrator: AutoSegmentOrchestratorLike;
    relayEngine: AutoSegmentRelayLike;
    signal?: AbortSignal | null;
    isSimulation?: boolean;
    lang?: string;
    callbacks?: AutoSegmentCallbacks;
  }): Promise<AutoSegmentRelayResult> {
    const {
      rec,
      sourcePath,
      sourceContent,
      computeTier = 'low',
      antReadLimit = 16000,
      creative = false,
      temperatureOverride = null,
      topPOverride = null,
      acquireOptions = {},
      maxRelayBatons = 6,
      orchestrator,
      relayEngine,
      signal = null,
      isSimulation = true,
      lang = 'zh-CN',
      callbacks = {}
    } = params;

    const normText = String(sourceContent || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const allLines = normText.split('\n');
    const chunkChars = Math.max(1000, Math.min(24000, Math.floor(antReadLimit * 0.45)));
    const chunks = FileOutlineAnalyzer.splitSlidingWindows(normText, chunkChars, 0);

    callbacks.onNestFeed?.(
      'ant',
      `[自动分段成稿] ${rec.filePath} 依赖超大源文件 ${sourcePath}（${normText.length}字 > 上限 ${antReadLimit}字），已自动切分为 ${chunks.length} 个完整行分段并行处理并无缝缝合！`
    );
    callbacks.onLog?.(
      'ant',
      `🧩 [自动分段成稿] ${rec.filePath} ➔ 将 ${sourcePath} 拆为 ${chunks.length} 段并行改造`
    );

    const chunkOutputs: Array<string | undefined> = new Array<string | undefined>(chunks.length);
    const allNodesUsed: Array<Record<string, unknown>> = [];
    const allRelayTraces: Array<Record<string, unknown>> = [];

    const sysPrompt = [
      '你是工蚁系统的【分段改造专员】（无历史记忆，仅负责把下方“待处理核心段落”按要求改写/处理并原样输出）。',
      getLanguageOutputDirective(lang),
      '【分段零重复铁律】：',
      '1. 仅输出“待处理核心段落”对应的改造后正文，严禁重复输出“前文只读接缝”或“后文只读接缝”！',
      '2. 保持与前后接缝的缩进、变量名、语法结构与风格完全连贯，严禁输出解释说明、行号前缀或外层 Markdown 代码围栏。'
    ].join('\n');

    await orchestrator.runConcurrentPool(
      chunks,
      Math.min(orchestrator.concurrencyLimit || 4, chunks.length),
      async chunk => {
        const prevStart = Math.max(0, chunk.startLine - 1 - 12);
        const prevCtx = chunk.startLine > 1 ? allLines.slice(prevStart, chunk.startLine - 1).join('\n') : '';
        const nextEnd = Math.min(allLines.length, chunk.endLine + 12);
        const nextCtx = chunk.endLine < allLines.length ? allLines.slice(chunk.endLine, nextEnd).join('\n') : '';

        const usrPrompt = [
          `【目标成品】：${rec.filePath}（分段 ${chunk.windowIndex}/${chunks.length} · 源文件 ${sourcePath} 第 ${chunk.startLine}~${chunk.endLine} 行 / 共 ${chunk.totalLines} 行）`,
          orchestrator.sharedSchema ? `【全局共享契约字典】：\n${orchestrator.sharedSchema}` : '',
          `【交接标准】：${rec.interfaceContract}`,
          `【本职执行要求】：${rec.antInstruction}`,
          prevCtx ? `--- [前文只读接缝参考，禁止重复输出] ---\n${prevCtx}` : '',
          `--- [请处理并仅输出以下核心段落 (L${chunk.startLine}~L${chunk.endLine})] ---\n${chunk.text}`,
          nextCtx ? `--- [后文只读接缝参考，禁止提前输出] ---\n${nextCtx}` : ''
        ]
          .filter(Boolean)
          .join('\n\n');

        const res = await relayEngine.executeWithRelay({
          taskLabel: `分段成稿#${chunk.windowIndex}/${chunks.length}·${rec.filePath}`,
          role: 'ant',
          computeTier,
          systemPrompt: sysPrompt,
          userPrompt: usrPrompt,
          outputMode: 'text',
          creative,
          temperatureOverride,
          topPOverride,
          acquireOptions,
          maxRelayBatons: Math.max(2, maxRelayBatons),
          signal,
          simulationHandler: isSimulation
            ? async ({ doneSymbol }: { doneSymbol?: string }) => {
                await delayMs(220, signal);
                return { text: `${chunk.text}\n${doneSymbol || ''}`, finishReason: 'stop' };
              }
            : null
        });

        chunkOutputs[chunk.windowIndex - 1] = res.content;
        allNodesUsed.push(...(res.nodesUsed || []));
        (res.relayTrace || []).forEach(tr => {
          allRelayTraces.push({ ...tr, baton: allRelayTraces.length + 1 });
        });
      }
    );

    let stitched = '';
    for (const piece of chunkOutputs) {
      if (typeof piece !== 'string') continue;
      if (!stitched) {
        stitched = piece;
      } else {
        const joined = stitched.endsWith('\n') ? stitched : `${stitched}\n`;
        stitched = relayEngine.stitchChunks ? relayEngine.stitchChunks(joined, piece) : `${joined}${piece}`;
      }
    }

    return {
      content: stitched,
      batonsUsed: Math.max(1, chunks.length),
      relayTrace: allRelayTraces,
      nodesUsed: allNodesUsed
    };
  }

  /** 7. 关键词聚焦分段上下文提取 */
  static buildFocusedContext(fullText: string, query: string, maxChars = 24000): string {
    const text = String(fullText || '');
    if (text.length <= maxChars) return text;

    const q = String(query || '');
    const keywords = Array.from(
      new Set(
        [...(q.match(/[\u4e00-\u9fa5]{2,}/g) || []), ...(q.match(/[A-Za-z0-9_./-]{2,}/g) || [])]
          .map(k => k.toLowerCase())
          .filter(k => k.length >= 2)
      )
    );

    const blocks = FileOutlineAnalyzer.splitSlidingWindows(text, 1800, 0);
    if (blocks.length <= 2 || keywords.length === 0) {
      const head = Math.floor(maxChars * 0.6);
      const tail = maxChars - head - 60;
      return `${text.slice(0, head)}\n\n...（中间内容已自动折叠，总长 ${text.length} 字）...\n\n${text.slice(-tail)}`;
    }

    const scored = blocks.map((blk, idx) => {
      const lower = blk.text.toLowerCase();
      let score = idx === 0 ? 5 : idx === blocks.length - 1 ? 2 : 0;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += Math.min(6, kw.length);
      }
      return { idx, blk, score };
    });

    const selectedIdx = new Set<number>([0]);
    let budget = blocks[0].text.length;
    for (const item of [...scored].sort((a, b) => b.score - a.score)) {
      if (selectedIdx.has(item.idx)) continue;
      if (budget + item.blk.text.length + 80 <= maxChars) {
        selectedIdx.add(item.idx);
        budget += item.blk.text.length + 80;
      }
    }

    return Array.from(selectedIdx)
      .sort((a, b) => a - b)
      .map(i => `--- [聚焦片段 L${blocks[i].startLine}~L${blocks[i].endLine}] ---\n${blocks[i].text}`)
      .join('\n\n');
  }
}

/* ----------------------------------------------------------------------------
 * 5. DecoherenceVerifier（静态语法体检、隔离 Worker、隐形 iframe 探活与多路核对）
 * ---------------------------------------------------------------------------- */

export interface DelimiterBalanceResult {
  ok: boolean;
  line: number | null;
  message: string;
}

export interface WorkerSandboxResult {
  skipped: boolean;
  pass: boolean;
  detail: string;
}

export interface RegressionAssertionSpec {
  id?: string;
  milestoneIndex?: number;
  title?: string;
  checkJs: string;
}

export interface RegressionAssertionResult {
  id: string;
  milestoneIndex: number;
  title: string;
  pass: boolean;
  message: string;
}

export interface IframeVisualReport {
  stage: string;
  canvasCount: number;
  canvasWidth: number;
  canvasHeight: number;
  bodyTextLen: number;
  nonTransparentRatio: number;
  dominantRatio: number;
  colorVariance: number;
  visualPass: boolean;
  visualReadbackRestricted: boolean;
  visualWarnings: string[];
  canvasSnapshot: string;
}

export interface IframeRuntimeErrorEntry {
  kind: string;
  filePath: string;
  lineno: number;
  colno?: number;
  message: string;
  stack?: string;
}

export interface IframeSandboxResult {
  skipped: boolean;
  pass: boolean;
  entryPath: string;
  elapsed?: number;
  hbCount?: number;
  rafTicks?: number;
  errors: IframeRuntimeErrorEntry[];
  errorLines?: number[];
  warnings: string[];
  affectedFiles: string[];
  visualReport: IframeVisualReport | null;
  regressionResults: RegressionAssertionResult[];
  detail: string;
  reportText?: string;
}

export interface DecoherenceTaskRecordLike {
  filePath: string;
  output: string;
  interfaceContract: string;
  antInstruction: string;
}

export interface FunctionalVoteDetail {
  path: number;
  nodeName: string;
  equivalent: boolean;
  note: string;
}

export interface FunctionalVoteResult {
  passed: boolean;
  votesPass: number;
  totalVotes: number;
  sandbox: SandboxSelfCheckSummary;
  voteDetails: FunctionalVoteDetail[];
}

export type DeliverableMapLike = Map<string, string | { content?: string }>;

/** 静态语法体检、隔离 Web Worker 试运行与可选多路功能核对器 */
export class DecoherenceVerifier {
  /** 通用代码括号与引号配对平衡检查（识别字符串、注释与 JS 正则字面量） */
  static checkDelimiterBalance(code: string): DelimiterBalanceResult {
    const stack: Array<{ ch: string; line: number }> = [];
    const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
    const closing: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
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
    let inStr: string | null = null;
    let strStartLine = 1;
    let inLineComment = false;
    let inBlockComment = false;
    let blockCommentStartLine = 1;
    let inRegex = false;
    let inRegexClass = false;
    let canStartRegex = true;
    let afterDot = false;
    let line = 1;

    for (let i = 0; i < code.length; i++) {
      const ch = code[i];
      const next = code[i + 1];
      if (ch === '\n') {
        line++;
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
        if (inStr === '`' && ch === '$' && next === '{') {
          stack.push({ ch: '${', line });
          inStr = null;
          i++;
          canStartRegex = true;
          afterDot = false;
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
          if (i + 1 < code.length && code[i + 1] !== '\n') i++;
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
        blockCommentStartLine = line;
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
        strStartLine = line;
        afterDot = false;
        continue;
      }
      if (/\s/.test(ch)) continue;

      if (pairs[ch]) {
        stack.push({ ch, line });
        canStartRegex = true;
        afterDot = false;
      } else if (closing[ch]) {
        if (ch === '}' && stack.length > 0 && stack[stack.length - 1].ch === '${') {
          stack.pop();
          inStr = '`';
          strStartLine = line;
          continue;
        }
        const top = stack.pop();
        if (!top || top.ch !== closing[ch]) {
          return { ok: false, line, message: `第 ${line} 行出现多余或不匹配的闭合符号 "${ch}"` };
        }
        canStartRegex = ch === '}';
        afterDot = false;
      } else if (/[A-Za-z_$]/.test(ch)) {
        const start = i;
        while (i + 1 < code.length && /[\w$]/.test(code[i + 1])) i++;
        const word = code.slice(start, i + 1);
        canStartRegex = !afterDot && regexPrecedingKeywords.has(word);
        afterDot = false;
      } else if (/[0-9]/.test(ch)) {
        while (i + 1 < code.length && /[\w.]/.test(code[i + 1])) i++;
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

    if (inBlockComment) {
      return {
        ok: false,
        line: blockCommentStartLine,
        message: `第 ${blockCommentStartLine} 行的块注释 "/*" 未正确闭合（疑似代码截断）`
      };
    }
    if (inStr) {
      return {
        ok: false,
        line: strStartLine,
        message: `第 ${strStartLine} 行的字符串/模板字面量未正确闭合（疑似代码截断）`
      };
    }
    if (stack.length > 0) {
      const unclosed = stack[stack.length - 1];
      return {
        ok: false,
        line: unclosed.line,
        message: `第 ${unclosed.line} 行的 "${unclosed.ch}" 未正确闭合（疑似代码截断）`
      };
    }
    return { ok: true, line: null, message: '' };
  }

  /** 判断是否包含 TypeScript 类型语法或 JSX，避免误用原生 JS 引擎误杀 */
  static looksLikeTsOrJsx(filePath: string, text: string): boolean {
    const ext = (String(filePath || '').split('.').pop() || '').toLowerCase();
    if (ext === 'ts' || ext === 'tsx' || ext === 'jsx') return true;
    if (/\b(?:interface|type)\s+[A-Z][A-Za-z0-9_]*\s*(?:<[^>]+>)?\s*(?:=|extends|\{)/.test(text)) return true;
    if (/:\s*(?:string|number|boolean|unknown|any|void|never|Record<|Array<|Promise<)\b/.test(text)) return true;
    if (/return\s*\(\s*<[A-Za-z]/.test(text)) return true;
    return false;
  }

  /** 稳健剥离标准 ESM import/export 声明（保留原行号分布便于定位） */
  static stripEsmForSyntaxCheck(text: string): string {
    const keepNewlines = (match: string): string => match.replace(/[^\n]/g, ' ');
    return text
      .replace(
        /(?:^|\n)[ \t]*import\s+(?:type\s+)?(?:[^;]*?\s+from\s+)?['"][^'"]+['"](?:\s*(?:with|assert)\s*\{[^}]*\})?\s*;?/g,
        keepNewlines
      )
      .replace(
        /(?:^|\n)[ \t]*export\s+\*(?:\s+as\s+[A-Za-z0-9_$]+)?\s+from\s+['"][^'"]+['"](?:\s*(?:with|assert)\s*\{[^}]*\})?\s*;?/g,
        keepNewlines
      )
      .replace(
        /(?:^|\n)[ \t]*export\s+(?:type\s+)?\{[\s\S]*?\}(?:\s*from\s*['"][^'"]+['"](?:\s*(?:with|assert)\s*\{[^}]*\})?)?\s*;?/g,
        keepNewlines
      )
      .replace(/(^|\n)([ \t]*)export\s+default\s+(?=(?:async\s+)?(?:function|class)\s+[A-Za-z0-9_$]+)/g, '$1$2')
      .replace(/(^|\n)([ \t]*)export\s+default\s+/g, '$1$2void (0); const __ant_default_export__ = ')
      .replace(/(^|\n)([ \t]*)export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/g, '$1$2')
      .replace(/\bimport\.meta\b/g, '({ url: "" })');
  }

  /** 确定性占位注释与空壳函数体静态检测（仅拦截显式 TODO/FIXME/此处省略与完全空函数体） */
  static detectLazyStubs(codeText: string): string[] {
    const normalized = String(codeText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const findings: string[] = [];
    const seen = new Set<string>();
    const pushFinding = (msg: string): void => {
      if (msg && !seen.has(msg)) {
        seen.add(msg);
        findings.push(msg);
      }
    };

    const lines = normalized.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/\/\/\s*TODO\b/i.test(line)) {
        pushFinding(`L${i + 1}: 显式未完成注释 // TODO`);
      } else if (/\/\*\s*TODO\b/i.test(line)) {
        pushFinding(`L${i + 1}: 显式未完成注释 /* TODO`);
      } else if (/(?:\/\/|\/\*)\s*FIXME\b/i.test(line)) {
        pushFinding(`L${i + 1}: 显式待修复注释 FIXME`);
      } else if (/(?:\/\/|\/\*)\s*[^\n]*此处省略/.test(line)) {
        pushFinding(`L${i + 1}: 显式省略占位注释（此处省略）`);
      }
    }

    const controlKeywords = new Set([
      'if',
      'else',
      'for',
      'while',
      'switch',
      'catch',
      'try',
      'finally',
      'with',
      'do'
    ]);
    const emptyFnPatterns = [
      /(?:^|[^\w$])(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{\s*(?:\/\/[^\n]*)?\s*\}/g,
      /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{\s*(?:\/\/[^\n]*)?\s*\}/g,
      /(?:^|\n)[ \t]{2,6}(?:static\s+)?(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{\s*(?:\/\/[^\n]*)?\s*\}/g
    ];
    for (const re of emptyFnPatterns) {
      let match: RegExpExecArray | null;
      while ((match = re.exec(normalized)) !== null) {
        const fnName = String(match[1] || '').trim();
        if (!fnName || controlKeywords.has(fnName)) continue;
        const lineNo = normalized.slice(0, match.index).split('\n').length;
        pushFinding(`L${lineNo}: 空函数体 ${fnName}()`);
      }
    }

    return findings.slice(0, 12);
  }

  static sandboxSelfCheck(
    filePath: string,
    content: string,
    interfaceContract = ''
  ): SandboxSelfCheckSummary {
    const errors: string[] = [];
    const warnings: string[] = [];
    const errorLines: number[] = [];
    const lazyStubWarnings: string[] = [];
    const ext = (String(filePath || '').split('.').pop() || '').toLowerCase();
    const text = String(content || '').trim();

    if (!text || text.length < 15) {
      errors.push('产物内容过短或为空');
      return { pass: false, errors, warnings, errorLines, lazyStubWarnings, detail: '沙箱自检失败：产物为空' };
    }

    if (ext === 'json') {
      try {
        JSON.parse(text);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const posMatch = errMsg.match(/position\s+(\d+)/i);
        let lineNum: number | null = null;
        if (posMatch) {
          const pos = parseInt(posMatch[1], 10);
          lineNum = text.slice(0, pos).split('\n').length;
          errorLines.push(lineNum);
        }
        errors.push(`JSON 语法错误${lineNum ? ` (约第 ${lineNum} 行)` : ''}: ${errMsg}`);
      }
    } else if (['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx'].includes(ext)) {
      const isTsJsx = this.looksLikeTsOrJsx(filePath, text);
      if (isTsJsx) {
        const bal = this.checkDelimiterBalance(text);
        if (!bal.ok) {
          errors.push(`代码结构不完整：${bal.message}`);
          if (bal.line) errorLines.push(bal.line);
        } else {
          warnings.push('检测到 TS/JSX 语法，已执行括号平衡体检通过（跳过纯 ES5 解析以防误杀）');
        }
      } else {
        try {
          const sanitized = this.stripEsmForSyntaxCheck(text);
          new Function(`return (async () => {\n${sanitized}\n});`);
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          const errStack = err instanceof Error ? err.stack || '' : '';
          const bal = this.checkDelimiterBalance(text);
          if (!bal.ok) {
            errors.push(`代码结构不完整：${bal.message}`);
            if (bal.line) errorLines.push(bal.line);
          }
          const lnMatch = (errStack || errMsg).match(/<anonymous>:(\d+)/);
          const approxLine = lnMatch ? Math.max(1, parseInt(lnMatch[1], 10) - 2) : null;
          if (approxLine && !errorLines.includes(approxLine)) errorLines.push(approxLine);
          errors.push(`JS 静态语法错误${approxLine ? ` (约第 ${approxLine} 行)` : ''}: ${errMsg}`);
        }
      }
      const stubHits = this.detectLazyStubs(text);
      if (stubHits.length > 0) {
        lazyStubWarnings.push(...stubHits);
        warnings.push(`检测到 ${stubHits.length} 处确定性未完成占位/空函数体（${stubHits.slice(0, 2).join('；')}）`);
      }
    } else if (ext === 'html' || ext === 'htm') {
      try {
        const inlineScriptCodes: string[] = [];
        if (typeof DOMParser === 'undefined') {
          const scriptTagRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
          let scMatch: RegExpExecArray | null;
          while ((scMatch = scriptTagRe.exec(text)) !== null) {
            const attrs = scMatch[1] || '';
            if (/\bsrc\s*=/i.test(attrs)) continue;
            const typeMatch = attrs.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
            const scType = (typeMatch ? typeMatch[1] || typeMatch[2] || typeMatch[3] || '' : '').toLowerCase();
            if (!scType || scType.includes('javascript') || scType === 'module') {
              inlineScriptCodes.push(scMatch[2] || '');
            }
          }
        } else {
          const parser = new DOMParser();
          const doc = parser.parseFromString(text, 'text/html');
          if (!doc || !doc.body) {
            errors.push('HTML 文档结构不完整');
          } else {
            const scripts = Array.from(doc.querySelectorAll('script:not([src])'));
            for (const sc of scripts) {
              const scType = (sc.getAttribute('type') || '').toLowerCase();
              if (!scType || scType.includes('javascript') || scType === 'module') {
                inlineScriptCodes.push(sc.textContent || '');
              }
            }
          }
        }

        for (const scCode of inlineScriptCodes) {
          const bal = this.checkDelimiterBalance(scCode);
          if (!bal.ok) {
            errors.push(`HTML 内联脚本疑似截断/括号不匹配：${bal.message}`);
          }
          const stubHits = this.detectLazyStubs(scCode);
          if (stubHits.length > 0) {
            lazyStubWarnings.push(...stubHits);
          }
        }
        if (lazyStubWarnings.length > 0) {
          warnings.push(`HTML 内联脚本检测到 ${lazyStubWarnings.length} 处确定性未完成占位/空函数体`);
        }
      } catch (err) {
        errors.push(`HTML 校验异常: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const contractSymbols = (
      String(interfaceContract || '').match(/\b(?:class|function|const|let|var)\s+([A-Za-z0-9_$]+)/g) || []
    ).map(m => m.split(/\s+/).pop());
    for (const sym of contractSymbols) {
      if (sym && !text.includes(sym)) {
        warnings.push(`未检测到契约示例符号 "${sym}"（请确认是否改名导出）`);
      }
    }

    const detailParts: string[] = [];
    if (errors.length > 0) detailParts.push(errors.join('; '));
    else detailParts.push(`沙箱静态体检通过 (${ext.toUpperCase() || 'TEXT'})`);
    if (warnings.length > 0) detailParts.push(`提示: ${warnings.join('; ')}`);

    return {
      pass: errors.length === 0,
      errors,
      warnings,
      errorLines,
      lazyStubWarnings,
      detail: detailParts.join(' | ')
    };
  }

  /** 提取静态 ESM import 语句中声明的全部外部绑定标识符（默认、命名解构、命名空间） */
  static extractEsmImportBindings(text: string): Set<string> {
    const bindings = new Set<string>();
    const src = String(text || '');
    const importRe = /(?:^|\n)[ \t]*import\s+(?!type\b)([\s\S]*?)\s+from\s+['"][^'"]+['"]\s*;?/g;
    let match: RegExpExecArray | null;
    while ((match = importRe.exec(src)) !== null) {
      let clause = match[1].trim();
      if (!clause) continue;

      clause = clause.replace(/\*\s+as\s+([A-Za-z_$][\w$]*)/g, (_full, nsName: string) => {
        bindings.add(nsName);
        return '';
      });

      clause = clause.replace(/\{([\s\S]*?)\}/g, (_full, namedInner: string) => {
        const cleanedInner = namedInner.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
        for (const part of cleanedInner.split(',')) {
          const item = part.trim();
          if (!item || /^type\s+/.test(item)) continue;
          const asMatch = item.match(/^[A-Za-z_$][\w$]*\s+as\s+([A-Za-z_$][\w$]*)$/);
          if (asMatch) {
            bindings.add(asMatch[1]);
          } else if (/^[A-Za-z_$][\w$]*$/.test(item)) {
            bindings.add(item);
          }
        }
        return '';
      });

      const defaultPart = clause.replace(/,/g, '').trim();
      if (/^[A-Za-z_$][\w$]*$/.test(defaultPart)) {
        bindings.add(defaultPart);
      }
    }
    return bindings;
  }

  /**
   * 隔离 Web Worker 真实试运行沙箱（硬隔离无 DOM/无存储/禁用网络 + 异步执行 + 超时熔断）：
   * 支持合法顶层 await，并将已剥离的外部 ESM 导入绑定触发的 ReferenceError 降级放行
   */
  static async runInWorkerSandbox(
    filePath: string,
    content: string,
    timeoutMs = 1600
  ): Promise<WorkerSandboxResult> {
    const ext = (String(filePath || '').split('.').pop() || '').toLowerCase();
    if (!['js', 'mjs'].includes(ext) || typeof Worker === 'undefined') {
      return { skipped: true, pass: true, detail: '' };
    }
    const text = String(content || '');
    if (this.looksLikeTsOrJsx(filePath, text)) {
      return { skipped: true, pass: true, detail: 'TS/JSX 跳过原生 Worker 执行' };
    }
    if (/\b(?:document|window|localStorage|sessionStorage|HTMLElement)\b/.test(text)) {
      return { skipped: true, pass: true, detail: '含浏览器 DOM API（将由隐形 iframe 沙箱实机探活接管）' };
    }

    const importedBindings = this.extractEsmImportBindings(text);
    const sanitized = this.stripEsmForSyntaxCheck(text);
    const workerCode = `
      const __post = self.postMessage.bind(self);
      (function lockSandboxGlobals() {
        const blockFn = label => function() { throw new Error('Sandbox: ' + label + ' blocked'); };
        const defineLocked = (name, value) => {
          let proto = Object.getPrototypeOf(self);
          while (proto && proto !== Object.prototype) {
            if (Object.prototype.hasOwnProperty.call(proto, name)) {
              try {
                delete proto[name];
              } catch (_) {
                try {
                  Object.defineProperty(proto, name, { value, writable: false, configurable: false });
                } catch (__) {}
              }
            }
            proto = Object.getPrototypeOf(proto);
          }
          try {
            Object.defineProperty(self, name, { value, writable: false, configurable: false });
          } catch (_) {}
        };
        defineLocked('postMessage', blockFn('postMessage'));
        defineLocked('fetch', blockFn('network'));
        defineLocked('XMLHttpRequest', blockFn('XHR'));
        defineLocked('WebSocket', blockFn('WebSocket'));
        defineLocked('importScripts', blockFn('importScripts'));
        defineLocked('EventSource', blockFn('EventSource'));
        defineLocked('BroadcastChannel', blockFn('BroadcastChannel'));
        defineLocked('WebTransport', blockFn('WebTransport'));
        defineLocked('indexedDB', undefined);
        defineLocked('caches', undefined);
      })();
      (async () => {
        try {
          const __run = new Function(${JSON.stringify(`return (async () => {\n"use strict";\n${sanitized}\n})();`)});
          await __run();
          __post({ pass: true, detail: '隔离 Web Worker 真实加载执行通过' });
        } catch (err) {
          const errName = err && err.name ? String(err.name) : '';
          const errMessage = err && err.message ? String(err.message) : String(err);
          __post({
            pass: false,
            errorName: errName,
            errorMessage: errMessage,
            detail: 'Worker 运行时异常: ' + errMessage
          });
        }
      })();
    `;

    const matchExternalImportRefError = (errName: string, errMessage: string): string | null => {
      if (importedBindings.size === 0) return null;
      const msg = String(errMessage || '');
      const isRefError =
        errName === 'ReferenceError' ||
        /ReferenceError/i.test(msg) ||
        /is not defined|Can't find variable/i.test(msg);
      if (!isRefError) return null;
      const v8Match = msg.match(/(?:ReferenceError:\s*)?([A-Za-z_$][\w$]*)\s+is not defined/);
      const safariMatch = msg.match(/Can't find variable:\s*([A-Za-z_$][\w$]*)/);
      const missingIdent = (v8Match && v8Match[1]) || (safariMatch && safariMatch[1]) || '';
      return missingIdent && importedBindings.has(missingIdent) ? missingIdent : null;
    };

    const blob = new Blob([workerCode], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    return await new Promise<WorkerSandboxResult>(resolve => {
      let settled = false;
      let worker: Worker | null = null;
      const finish = (res: WorkerSandboxResult): void => {
        if (settled) return;
        settled = true;
        try {
          worker?.terminate();
        } catch {
          // 忽略终止异常
        }
        URL.revokeObjectURL(url);
        resolve(res);
      };
      const timer = setTimeout(() => {
        finish({ skipped: false, pass: false, detail: `Worker 执行超时 (${timeoutMs}ms，疑似死循环)` });
      }, timeoutMs);

      try {
        worker = new Worker(url);
        worker.onmessage = (e: MessageEvent): void => {
          clearTimeout(timer);
          const payload = (e.data && typeof e.data === 'object' ? e.data : {}) as {
            pass?: boolean;
            errorName?: string;
            errorMessage?: string;
            detail?: string;
          };
          if (!payload.pass) {
            const extIdent = matchExternalImportRefError(
              String(payload.errorName || ''),
              String(payload.errorMessage || '')
            );
            if (extIdent) {
              finish({ skipped: true, pass: true, detail: `引用外部导入绑定 "${extIdent}"，已按静态体检放行` });
              return;
            }
          }
          finish({ skipped: false, pass: Boolean(payload.pass), detail: String(payload.detail || '') });
        };
        worker.onerror = (err: ErrorEvent): void => {
          clearTimeout(timer);
          const extIdent = matchExternalImportRefError('', String(err.message || ''));
          if (extIdent) {
            finish({ skipped: true, pass: true, detail: `引用外部导入绑定 "${extIdent}"，已按静态体检放行` });
            return;
          }
          finish({ skipped: false, pass: false, detail: `Worker 报错: ${err.message || '未知错误'}` });
        };
      } catch (err) {
        clearTimeout(timer);
        const msg = err instanceof Error ? err.message : String(err);
        finish({ skipped: true, pass: true, detail: `Worker 初始化受限已降级静态体检 (${msg})` });
      }
    });
  }

  /** 规范化项目内虚拟相对路径 */
  static normalizeVirtualPath(rawPath: string): string {
    return normalizeRelativeVirtualPath(rawPath);
  }

  /** 解析相对路径（基于当前文件所在目录） */
  static resolveRelativePath(baseFilePath: string, relRef: string): string {
    const raw = String(relRef || '').trim().replace(/[?#][\s\S]*$/, '');
    if (!raw) return '';
    if (raw.startsWith('/')) return this.normalizeVirtualPath(raw);
    const baseNorm = this.normalizeVirtualPath(baseFilePath);
    const dir = baseNorm.includes('/') ? baseNorm.slice(0, baseNorm.lastIndexOf('/')) : '';
    return this.normalizeVirtualPath(dir ? `${dir}/${raw}` : raw);
  }

  static isExternalUrl(url: string): boolean {
    return /^(?:https?:|\/\/|data:|blob:|mailto:|tel:|#)/i.test(String(url || '').trim());
  }

  /** 查找本地交付文件（自动补全 .js / .mjs / /index.js 扩展名） */
  static findLocalFileInMap(
    fileMap: Map<string, string>,
    baseFilePath: string,
    specifier: string
  ): string | null {
    if (!specifier || this.isExternalUrl(specifier)) return null;
    const resolved = this.resolveRelativePath(baseFilePath, specifier);
    const directNorm = this.normalizeVirtualPath(specifier);
    const candidates = [
      resolved,
      `${resolved}.js`,
      `${resolved}.mjs`,
      `${resolved}/index.js`,
      directNorm,
      `${directNorm}.js`,
      `${directNorm}.mjs`
    ];
    for (const cand of candidates) {
      if (cand && fileMap.has(cand)) return cand;
    }
    return null;
  }

  /** 定位交付物中的主 HTML 入口路径（优先 index.html / index.htm，其次首个 HTML 文件） */
  static findHtmlEntry(deliverablesMap: DeliverableMapLike | null | undefined): string {
    if (!(deliverablesMap instanceof Map) || deliverablesMap.size === 0) return '';
    const paths = Array.from(deliverablesMap.keys());
    return paths.find(p => /(?:^|\/)index\.html?$/i.test(p)) || paths.find(p => /\.html?$/i.test(p)) || '';
  }

  /** 递归将本地 ES Module 相对导入改写为自包含 data: URL（突破 opaque-origin iframe 对 blob: URL 的跨域封锁） */
  static rewriteModuleSpecifiersToDataUrls(
    filePath: string,
    code: string,
    fileMap: Map<string, string>,
    urlCache: Map<string, string> = new Map(),
    visiting: Set<string> = new Set()
  ): string {
    const normPath = this.normalizeVirtualPath(filePath);
    const makeDataUrl = (targetPath: string, jsText: string): string =>
      `data:text/javascript;charset=utf-8,${encodeURIComponent(`${jsText}\n//# sourceURL=sandbox/${targetPath}`)}`;

    const resolveSpecToDataUrl = (rawSpec: string): string | null => {
      const matchedPath = this.findLocalFileInMap(fileMap, normPath, rawSpec);
      if (!matchedPath) return null;
      if (urlCache.has(matchedPath)) return urlCache.get(matchedPath) ?? null;
      if (visiting.has(matchedPath)) {
        return makeDataUrl(matchedPath, `/* circular import guard: ${matchedPath} */ export default {};`);
      }
      visiting.add(matchedPath);
      const rawContent = fileMap.get(matchedPath) || '';
      let dataUrl = '';
      if (/\.json$/i.test(matchedPath)) {
        dataUrl = makeDataUrl(matchedPath, `export default ${rawContent};`);
      } else {
        const rewritten = this.rewriteModuleSpecifiersToDataUrls(
          matchedPath,
          rawContent,
          fileMap,
          urlCache,
          visiting
        );
        dataUrl = makeDataUrl(matchedPath, rewritten);
      }
      visiting.delete(matchedPath);
      urlCache.set(matchedPath, dataUrl);
      return dataUrl;
    };

    let out = String(code || '');
    out = out.replace(
      /(^|[;\n])([ \t]*import\s+(?:(?:type\s+)?[\w$*,\s{}]+?\s+from\s+)?)(['"])([^'"]+)\3(\s*(?:with|assert)\s*\{[^}]*\})?/g,
      (full: string, lead: string, prefix: string, quote: string, spec: string) => {
        const mapped = resolveSpecToDataUrl(spec);
        if (!mapped) return full;
        return `${lead}${prefix}${quote}${mapped}${quote}`;
      }
    );
    out = out.replace(
      /(^|[;\n])([ \t]*export\s+(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s+from\s+)(['"])([^'"]+)\3(\s*(?:with|assert)\s*\{[^}]*\})?/g,
      (full: string, lead: string, prefix: string, quote: string, spec: string) => {
        const mapped = resolveSpecToDataUrl(spec);
        if (!mapped) return full;
        return `${lead}${prefix}${quote}${mapped}${quote}`;
      }
    );
    out = out.replace(
      /(\bimport\s*\(\s*)(['"])([^'"]+)\2(\s*\))/g,
      (full: string, prefix: string, quote: string, spec: string, suffix: string) => {
        const mapped = resolveSpecToDataUrl(spec);
        if (!mapped) return full;
        return `${prefix}${quote}${mapped}${quote}${suffix}`;
      }
    );
    return out;
  }

  /** 内联本地 CSS/JS/ESM 并收集本地静态资源映射（供探活沙箱与导演试玩台共用） */
  static _bundleSelfContainedHtml(
    entryPath: string,
    deliverablesMap: DeliverableMapLike | null | undefined
  ): {
    html: string;
    normEntry: string;
    localAssets: Record<string, string>;
    escapeInlineScript: (js: string) => string;
  } {
    const fileMap = new Map<string, string>();
    if (deliverablesMap instanceof Map) {
      for (const [rawPath, val] of deliverablesMap.entries()) {
        const norm = this.normalizeVirtualPath(rawPath);
        if (!norm) continue;
        fileMap.set(norm, typeof val === 'string' ? val : String(val?.content ?? ''));
      }
    }

    const normEntry = this.normalizeVirtualPath(entryPath);
    let html = fileMap.get(normEntry) || '';
    const urlCache = new Map<string, string>();
    const escapeInlineScript = (js: string): string => String(js || '').replace(/<\/script/gi, '<\\/script');
    const escapeAttr = (s: string): string =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const localAssets: Record<string, string> = {};
    let totalAssetBytes = 0;
    for (const [p, content] of fileMap.entries()) {
      if (p === normEntry) continue;
      if (!/\.(?:json|txt|csv|svg|xml|md|glsl|vert|frag|css|html?)$/i.test(p)) continue;
      if (content.length > 512 * 1024 || totalAssetBytes + content.length > 3 * 1024 * 1024) continue;
      localAssets[p] = content;
      totalAssetBytes += content.length;
    }

    html = html.replace(/<link\b([^>]*?)>/gi, (full: string, attrs: string) => {
      if (!/\brel\s*=\s*['"]?stylesheet['"]?/i.test(attrs)) return full;
      const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const href = hrefMatch ? (hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '').trim() : '';
      const matchedPath = this.findLocalFileInMap(fileMap, normEntry, href);
      if (!matchedPath) return full;
      const cssText = String(fileMap.get(matchedPath) || '').replace(/<\/style/gi, '<\\/style');
      return `<style data-probe-src="${escapeAttr(matchedPath)}">\n${cssText}\n</style>`;
    });

    html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (full: string, attrs: string, body: string) => {
      const isModule = /\btype\s*=\s*['"]?module['"]?/i.test(attrs);
      const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const src = srcMatch ? (srcMatch[1] || srcMatch[2] || srcMatch[3] || '').trim() : '';

      if (src) {
        if (this.isExternalUrl(src)) return full;
        const matchedPath = this.findLocalFileInMap(fileMap, normEntry, src);
        if (!matchedPath) return full;
        const rawJs = fileMap.get(matchedPath) || '';
        const finalJs = isModule
          ? this.rewriteModuleSpecifiersToDataUrls(matchedPath, rawJs, fileMap, urlCache, new Set([matchedPath]))
          : rawJs;
        return `<script${isModule ? ' type="module"' : ''} data-probe-src="${escapeAttr(matchedPath)}">\n${escapeInlineScript(finalJs)}\n//# sourceURL=sandbox/${matchedPath}\n<\/script>`;
      }

      if (isModule && body && body.trim()) {
        const rewrittenInline = this.rewriteModuleSpecifiersToDataUrls(normEntry, body, fileMap, urlCache, new Set());
        return `<script${attrs}>\n${escapeInlineScript(rewrittenInline)}\n//# sourceURL=sandbox/${normEntry}\n<\/script>`;
      }
      return full;
    });

    return { html, normEntry, localAssets, escapeInlineScript };
  }

  /** 生成沙箱内共享环境垫片（内存 Storage 兜底、可选静音弹窗及本地资源 fetch 代理） */
  static _buildSandboxEnvShimJs(
    localAssets: Record<string, string>,
    { muteDialogs = false }: { muteDialogs?: boolean } = {}
  ): string {
    const dialogMuteBlock = muteDialogs
      ? `
  try {
    window.alert = function() {};
    window.confirm = function() { return true; };
    window.prompt = function(_, def) { return def || ''; };
  } catch (_) {}`
      : '';
    return `
  var ASSETS = ${JSON.stringify(localAssets || {})};
  var makeMemStorage = function() {
    var map = Object.create(null);
    return {
      getItem: function(k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
      setItem: function(k, v) { map[String(k)] = String(v); },
      removeItem: function(k) { delete map[String(k)]; },
      clear: function() { map = Object.create(null); },
      key: function(i) { return Object.keys(map)[i] || null; },
      get length() { return Object.keys(map).length; }
    };
  };
  ['localStorage', 'sessionStorage'].forEach(function(prop) {
    try { void window[prop]; } catch (_) {
      try {
        var mem = makeMemStorage();
        Object.defineProperty(window, prop, { configurable: true, get: function() { return mem; } });
      } catch (__) {}
    }
  });${dialogMuteBlock}
  if (typeof window.fetch === 'function') {
    var nativeFetch = window.fetch.bind(window);
    window.fetch = function(input, init) {
      try {
        var rawUrl = typeof input === 'string' ? input : (input && input.url) || '';
        if (rawUrl && !/^(?:https?:|\/\/|data:|blob:)/i.test(rawUrl)) {
          var rawClean = rawUrl.replace(/[?#][\\s\\S]*$/, '').replace(/\\\\/g, '/').replace(/^\\/+/, '');
          var parts = [];
          var segs = rawClean.split('/');
          for (var si = 0; si < segs.length; si++) {
            var seg = segs[si];
            if (!seg || seg === '.') continue;
            if (seg === '..') { parts.pop(); } else { parts.push(seg); }
          }
          var clean = parts.join('/');
          if (clean && Object.prototype.hasOwnProperty.call(ASSETS, clean)) {
            var mime = /\\.json$/i.test(clean) ? 'application/json;charset=utf-8'
              : /\\.css$/i.test(clean) ? 'text/css;charset=utf-8'
              : /\\.svg$/i.test(clean) ? 'image/svg+xml'
              : 'text/plain;charset=utf-8';
            return Promise.resolve(new Response(ASSETS[clean], { status: 200, headers: { 'Content-Type': mime } }));
          }
        }
      } catch (_) {}
      return nativeFetch(input, init);
    };
  }`;
  }

  /** 将脚本或标签安全注入 HTML 文档头部 */
  static _injectHeadTag(html: string, tag: string): string {
    if (/<head\b[^>]*>/i.test(html)) {
      return html.replace(/<head\b[^>]*>/i, m => `${m}\n${tag}`);
    }
    if (/<html\b[^>]*>/i.test(html)) {
      return html.replace(/<html\b[^>]*>/i, m => `${m}\n<head>${tag}</head>`);
    }
    return `${tag}\n${html}`;
  }

  /** 为导演试玩验收台构建自包含可交互试玩 HTML（内联本地 CSS/JS/ESM 与本地 fetch 代理，无探活退出噪音） */
  static buildPlayablePreviewHtml(entryPath: string, deliverablesMap: DeliverableMapLike): string {
    const { html, localAssets, escapeInlineScript } = this._bundleSelfContainedHtml(entryPath, deliverablesMap);
    if (!html.trim()) return '';
    const previewShimJs = `(function() {${this._buildSandboxEnvShimJs(localAssets, { muteDialogs: false })}\n})();`;
    const shimTag = `<script data-ant-preview="1">\n${escapeInlineScript(previewShimJs)}\n<\/script>`;
    return this._injectHeadTag(html, shimTag);
  }

  /** 为隐形沙箱 iframe 构建自包含探活文档（内联本地 CSS/JS/ESM、Canvas 像素视觉探活与累计回归断言执行器） */
  static buildIframeProbeDocument(
    entryPath: string,
    deliverablesMap: DeliverableMapLike,
    probeToken: string,
    regressionAssertions: RegressionAssertionSpec[] = []
  ): string {
    const { html: bundled, normEntry, localAssets, escapeInlineScript } = this._bundleSelfContainedHtml(
      entryPath,
      deliverablesMap
    );
    const safeAssertions = Array.isArray(regressionAssertions)
      ? regressionAssertions
          .filter(a => a && typeof a.checkJs === 'string' && a.checkJs.trim())
          .map((a, idx) => ({
            id: String(a.id || `reg_${idx + 1}`),
            milestoneIndex: Number(a.milestoneIndex) || 0,
            title: String(a.title || `回归检查#${idx + 1}`),
            checkJs: String(a.checkJs)
          }))
      : [];

    const probeBootstrapJs = `
(function() {
  var TOKEN = ${JSON.stringify(probeToken)};
  var ENTRY = ${JSON.stringify(normEntry)};
  var ASSERTIONS = ${JSON.stringify(safeAssertions)};
  var post = function(payload) {
    try { window.parent.postMessage(Object.assign({ token: TOKEN }, payload), '*'); } catch (_) {}
  };

  try {
    if (typeof HTMLCanvasElement !== 'undefined' && HTMLCanvasElement.prototype && typeof HTMLCanvasElement.prototype.getContext === 'function') {
      var origGetContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type) {
        if (!this.__antCtxType && type) {
          this.__antCtxType = String(type);
        }
        return origGetContext.apply(this, arguments);
      };
    }
  } catch (_) {}
${this._buildSandboxEnvShimJs(localAssets, { muteDialogs: true })}

  window.addEventListener('error', function(ev) {
    if (ev && ev.target && ev.target !== window && (ev.target.tagName === 'SCRIPT' || ev.target.tagName === 'LINK')) {
      post({
        type: 'ant_probe_resource_error',
        tag: ev.target.tagName,
        src: ev.target.src || ev.target.href || ''
      });
      return;
    }
    var errObj = ev && ev.error;
    post({
      type: 'ant_probe_error',
      kind: 'onerror',
      message: (ev && ev.message) || (errObj && errObj.message) || String(errObj || 'Unknown runtime error'),
      filename: (ev && ev.filename) || ENTRY,
      lineno: (ev && ev.lineno) || 0,
      colno: (ev && ev.colno) || 0,
      stack: (errObj && errObj.stack) ? String(errObj.stack).slice(0, 800) : ''
    });
  }, true);

  window.addEventListener('unhandledrejection', function(ev) {
    var reason = ev && ev.reason;
    var msg = (reason && reason.message) ? String(reason.message) : String(reason || 'Unhandled promise rejection');
    var stack = (reason && reason.stack) ? String(reason.stack).slice(0, 800) : '';
    post({
      type: 'ant_probe_error',
      kind: 'unhandledrejection',
      message: msg,
      filename: ENTRY,
      lineno: 0,
      colno: 0,
      stack: stack
    });
  });

  if (window.console && typeof window.console.error === 'function') {
    var origConsoleError = window.console.error.bind(window.console);
    window.console.error = function() {
      try {
        var parts = Array.prototype.slice.call(arguments).map(function(a) {
          if (a instanceof Error) return a.message + (a.stack ? '\\n' + a.stack : '');
          return typeof a === 'object' ? JSON.stringify(a) : String(a);
        });
        post({ type: 'ant_probe_console_error', message: parts.join(' ').slice(0, 400) });
      } catch (_) {}
      return origConsoleError.apply(null, arguments);
    };
  }

  var runVisualProbe = function(stageTag) {
    try {
      var canvases = Array.prototype.slice.call(document.querySelectorAll('canvas'));
      var bodyTextLen = ((document.body && document.body.innerText) || '').trim().length;
      if (canvases.length === 0) {
        post({
          type: 'ant_probe_visual',
          stage: stageTag,
          canvasCount: 0,
          canvasWidth: 0,
          canvasHeight: 0,
          bodyTextLen: bodyTextLen,
          visualPass: true,
          visualReadbackRestricted: false,
          visualWarnings: [],
          canvasSnapshot: ''
        });
        return;
      }

      var primary = canvases[0];
      var primaryArea = -1;
      var cw = 0;
      var ch = 0;
      for (var ci = 0; ci < canvases.length; ci++) {
        var cItem = canvases[ci];
        var cRect = cItem.getBoundingClientRect ? cItem.getBoundingClientRect() : { width: 0, height: 0 };
        var w = Number(cItem.width) || Math.round(cRect.width) || 0;
        var h = Number(cItem.height) || Math.round(cRect.height) || 0;
        var area = w * h;
        if (area > primaryArea) {
          primaryArea = area;
          primary = cItem;
          cw = w;
          ch = h;
        }
      }
      var warnings = [];
      var visualPass = true;
      var readbackRestricted = false;
      var nonTransparentRatio = 0;
      var dominantRatio = 0;
      var colorVariance = 0;
      var snapshot = '';

      if (cw <= 0 || ch <= 0) {
        visualPass = false;
        warnings.push('主 <canvas> 宽高为 0（' + cw + 'x' + ch + '），画布未正确初始化或被样式折叠');
      } else {
        try {
          var sample = document.createElement('canvas');
          sample.width = 64;
          sample.height = 64;
          var sctx = sample.getContext('2d');
          sctx.drawImage(primary, 0, 0, 64, 64);
          var imgData = sctx.getImageData(0, 0, 64, 64).data;
          var totalPx = 64 * 64;
          var nonTrans = 0;
          var bucketCounts = Object.create(null);
          var maxBucket = 0;
          var sumLuma = 0;
          var sumLumaSq = 0;
          for (var i = 0; i < imgData.length; i += 4) {
            var r = imgData[i];
            var g = imgData[i + 1];
            var b = imgData[i + 2];
            var a = imgData[i + 3];
            if (a > 10) nonTrans++;
            var key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
            var cnt = (bucketCounts[key] || 0) + 1;
            bucketCounts[key] = cnt;
            if (cnt > maxBucket) maxBucket = cnt;
            var luma = 0.299 * r + 0.587 * g + 0.114 * b;
            sumLuma += luma;
            sumLumaSq += luma * luma;
          }
          nonTransparentRatio = Math.round((nonTrans / totalPx) * 1000) / 1000;
          dominantRatio = Math.round((maxBucket / totalPx) * 1000) / 1000;
          var mean = sumLuma / totalPx;
          colorVariance = Math.round(Math.max(0, sumLumaSq / totalPx - mean * mean) * 10) / 10;

          try {
            var thumbW = Math.min(320, cw);
            var thumbH = Math.max(1, Math.round((ch / cw) * thumbW));
            var thumb = document.createElement('canvas');
            thumb.width = thumbW;
            thumb.height = thumbH;
            var tctx = thumb.getContext('2d');
            tctx.drawImage(primary, 0, 0, thumbW, thumbH);
            snapshot = thumb.toDataURL('image/jpeg', 0.65);
          } catch (_) {}

          var ctxType = String(primary.__antCtxType || '').toLowerCase();
          var isLikely2d = ctxType === '2d';

          if (isLikely2d && (nonTrans === 0 || (dominantRatio >= 0.998 && colorVariance < 0.5)) && bodyTextLen === 0) {
            visualPass = false;
            warnings.push('2D Canvas 采样为 100% 单色/空白死屏（非透明占比 ' + Math.round(nonTransparentRatio * 100) + '%，主色占比 ' + Math.round(dominantRatio * 100) + '%）且无可见 DOM 文本');
          } else if (dominantRatio >= 0.998 && colorVariance < 0.5) {
            warnings.push('Canvas 当前帧主色占比 ' + Math.round(dominantRatio * 100) + '%（若为 WebGL preserveDrawingBuffer:false 可忽略）');
          }
        } catch (readErr) {
          readbackRestricted = true;
        }
      }

      post({
        type: 'ant_probe_visual',
        stage: stageTag,
        canvasCount: canvases.length,
        canvasWidth: cw,
        canvasHeight: ch,
        bodyTextLen: bodyTextLen,
        nonTransparentRatio: nonTransparentRatio,
        dominantRatio: dominantRatio,
        colorVariance: colorVariance,
        visualPass: visualPass,
        visualReadbackRestricted: readbackRestricted,
        visualWarnings: warnings,
        canvasSnapshot: snapshot
      });
    } catch (_) {}
  };

  var assertionsStarted = false;
  var runRegressionAssertions = function() {
    if (assertionsStarted) return;
    assertionsStarted = true;
    if (!ASSERTIONS || ASSERTIONS.length === 0) {
      post({ type: 'ant_probe_regressions', results: [] });
      return;
    }
    var runOne = function(item) {
      return new Promise(function(resolve) {
        var done = false;
        var finishOne = function(pass, message) {
          if (done) return;
          done = true;
          clearTimeout(t);
          resolve({
            id: item.id,
            milestoneIndex: item.milestoneIndex,
            title: item.title,
            pass: Boolean(pass),
            message: String(message || (pass ? 'OK' : '断言返回 false'))
          });
        };
        var t = setTimeout(function() {
          finishOne(false, '回归断言执行超时 (600ms)');
        }, 600);
        try {
          var fn = new Function('return (async () => {\n' + item.checkJs + '\n})();');
          Promise.resolve(fn()).then(
            function(res) {
              if (res && typeof res === 'object') {
                finishOne(Boolean(res.pass), res.message || (res.pass ? 'OK' : '断言未通过'));
              } else {
                finishOne(Boolean(res), res ? 'OK' : '断言返回 false');
              }
            },
            function(err) {
              finishOne(false, (err && err.message) ? err.message : String(err));
            }
          );
        } catch (err) {
          finishOne(false, (err && err.message) ? err.message : String(err));
        }
      });
    };

    var results = [];
    var idx = 0;
    var next = function() {
      if (idx >= ASSERTIONS.length) {
        post({ type: 'ant_probe_regressions', results: results });
        return;
      }
      runOne(ASSERTIONS[idx++]).then(function(r) {
        results.push(r);
        next();
      });
    };
    next();
  };

  var rafTicks = 0;
  var hbCount = 0;
  var rafLoop = function() {
    rafTicks++;
    if (rafTicks < 240) window.requestAnimationFrame(rafLoop);
  };
  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(rafLoop);
  }
  var earlyVisualDone = false;
  var triggerEarlyVisual = function() {
    if (earlyVisualDone) return;
    earlyVisualDone = true;
    runVisualProbe('early');
  };
  var loadFired = false;

  post({ type: 'ant_probe_boot' });
  document.addEventListener('DOMContentLoaded', function() {
    setTimeout(function() {
      if (!loadFired) {
        triggerEarlyVisual();
        runRegressionAssertions();
      }
    }, 900);
  });
  window.addEventListener('load', function() {
    loadFired = true;
    post({ type: 'ant_probe_loaded', rafTicks: rafTicks });
    setTimeout(triggerEarlyVisual, 220);
    setTimeout(function() { runRegressionAssertions(); }, 320);
    setTimeout(function() { runVisualProbe('late'); }, 900);
  });
  setInterval(function() {
    hbCount++;
    post({ type: 'ant_probe_hb', hbCount: hbCount, rafTicks: rafTicks });
  }, 240);
})();
`;

    const preambleTag = `<script data-ant-probe="1">\n${escapeInlineScript(probeBootstrapJs)}\n<\/script>`;
    return this._injectHeadTag(bundled, preambleTag);
  }

  /**
   * 隐形沙箱 iframe 实机探活器（<iframe sandbox="allow-scripts">）：
   * 真跑生成的 HTML 与配套 JS/CSS/JSON 模块，捕获运行时报错、主线程死锁、Canvas 视觉像素探活与累计回归断言。
   */
  static async runInIframeSandbox(params: {
    entryPath?: string;
    deliverablesMap?: DeliverableMapLike;
    timeoutMs?: number;
    regressionAssertions?: RegressionAssertionSpec[];
    signal?: AbortSignal | null;
  } = {}): Promise<IframeSandboxResult> {
    const {
      entryPath = '',
      deliverablesMap,
      timeoutMs = 2000,
      regressionAssertions = [],
      signal = null
    } = params;

    if (typeof document === 'undefined' || typeof window === 'undefined' || !document.body) {
      return {
        skipped: true,
        pass: true,
        entryPath: entryPath || '',
        errors: [],
        warnings: [],
        affectedFiles: [],
        visualReport: null,
        regressionResults: [],
        detail: '非浏览器环境，跳过 iframe 探活'
      };
    }
    const normEntry = this.normalizeVirtualPath(entryPath);
    if (!normEntry || !(deliverablesMap instanceof Map)) {
      return {
        skipped: true,
        pass: true,
        entryPath: normEntry,
        errors: [],
        warnings: [],
        affectedFiles: [],
        visualReport: null,
        regressionResults: [],
        detail: ''
      };
    }

    const probeToken = `ant_probe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const bundledHtml = this.buildIframeProbeDocument(normEntry, deliverablesMap, probeToken, regressionAssertions);
    if (!bundledHtml.trim()) {
      return {
        skipped: true,
        pass: true,
        entryPath: normEntry,
        errors: [],
        warnings: [],
        affectedFiles: [],
        visualReport: null,
        regressionResults: [],
        detail: ''
      };
    }

    const extractMappedFile = (filename: string, stack: string): string => {
      const combined = `${filename || ''}\n${stack || ''}`;
      const m = combined.match(/sandbox\/([^\s:)'"]+\.(?:js|mjs|html?))/i);
      if (m && m[1]) return this.normalizeVirtualPath(m[1]);
      return normEntry;
    };

    return await new Promise<IframeSandboxResult>((resolve, reject) => {
      let settled = false;
      const startedAt = Date.now();
      let booted = false;
      let loaded = false;
      let hbCount = 0;
      let rafTicks = 0;
      const runtimeErrors: IframeRuntimeErrorEntry[] = [];
      const seenErrSigs = new Set<string>();
      const externalResourceErrors: string[] = [];
      const envWarnings: string[] = [];
      const consoleErrors: string[] = [];
      const affectedFilesSet = new Set<string>();
      let visualReport: IframeVisualReport | null = null;
      let regressionResults: RegressionAssertionResult[] = [];
      let regressionDone = false;
      let iframe: HTMLIFrameElement | null = null;
      let mainTimer: ReturnType<typeof setTimeout> | null = null;
      let earlyErrorTimer: ReturnType<typeof setTimeout> | null = null;
      let earlySuccessTimer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = (): void => {
        if (mainTimer !== null) clearTimeout(mainTimer);
        if (earlyErrorTimer !== null) clearTimeout(earlyErrorTimer);
        if (earlySuccessTimer !== null) clearTimeout(earlySuccessTimer);
        window.removeEventListener('message', onMessage);
        signal?.removeEventListener('abort', onAbort);
        try {
          iframe?.remove();
        } catch {
          // 忽略 DOM 移除异常
        }
        iframe = null;
      };

      const finish = (): void => {
        if (settled) return;
        settled = true;
        const elapsed = Math.max(0, Date.now() - startedAt);
        cleanup();

        const deadlocked = runtimeErrors.length === 0 && (!booted || (hbCount === 0 && !loaded));
        if (deadlocked) {
          runtimeErrors.push({
            kind: 'timeout',
            filePath: normEntry,
            lineno: 0,
            message: `隐形沙箱在 ${timeoutMs}ms 内未收到有效心跳（疑似同步死循环、脚本卡死主线程或动画循环死锁）`
          });
          affectedFilesSet.add(normEntry);
        }

        if (visualReport && visualReport.visualPass === false) {
          const vMsg = (visualReport.visualWarnings || []).join('; ') || 'Canvas 视觉探活异常';
          runtimeErrors.push({
            kind: 'visual',
            filePath: normEntry,
            lineno: 0,
            message: `[视觉探活] ${vMsg}`
          });
          affectedFilesSet.add(normEntry);
        }

        const failedRegressions = regressionResults.filter(r => !r.pass);
        for (const fr of failedRegressions) {
          runtimeErrors.push({
            kind: 'regression',
            filePath: normEntry,
            lineno: 0,
            message: `[回归断言失败 M${(fr.milestoneIndex || 0) + 1}/${fr.id}] ${fr.title}：${fr.message}`
          });
          affectedFilesSet.add(normEntry);
        }

        const pass = runtimeErrors.length === 0;
        const errorLines = runtimeErrors.map(e => Number(e.lineno) || 0).filter(n => n > 0);
        const errorSummaries = runtimeErrors.slice(0, 8).map(
          (e, idx) =>
            `${idx + 1}. [${e.filePath}${e.lineno ? `:L${e.lineno}` : ''}] (${e.kind}) ${e.message}`
        );

        const warnParts: string[] = [];
        if (externalResourceErrors.length > 0) {
          warnParts.push(`外部资源加载失败(${externalResourceErrors.slice(0, 2).join(', ')})`);
        }
        if (envWarnings.length > 0) {
          warnParts.push(envWarnings[0]);
        }
        if (
          visualReport &&
          visualReport.visualPass !== false &&
          Array.isArray(visualReport.visualWarnings) &&
          visualReport.visualWarnings.length > 0
        ) {
          warnParts.push(visualReport.visualWarnings[0]);
        }

        const visualTag =
          visualReport && visualReport.canvasCount > 0
            ? ` · Canvas ${visualReport.canvasWidth}x${visualReport.canvasHeight}${visualReport.visualReadbackRestricted ? '(WebGL受限)' : ''}`
            : '';
        const regTag =
          regressionResults.length > 0
            ? ` · 回归断言 ${regressionResults.length - failedRegressions.length}/${regressionResults.length}`
            : '';

        const detail = pass
          ? `隐形 iframe 实机探活通过 (${elapsed}ms · 0 运行时报错 · 心跳 ${hbCount} / 帧循环 ${rafTicks}${visualTag}${regTag}${warnParts.length ? ` · 提示: ${warnParts.join('; ')}` : ''})`
          : `隐形 iframe 实机探活捕获 ${runtimeErrors.length} 处异常：${errorSummaries.join(' | ')}`;

        const reportText = pass
          ? detail
          : [
              `入口文件：${normEntry}（运行探活 ${elapsed}ms）`,
              ...errorSummaries,
              consoleErrors.length > 0 ? `console.error 补充线索：${consoleErrors.slice(0, 3).join(' ; ')}` : '',
              warnParts.length > 0 ? `环境提示：${warnParts.join(' ; ')}` : ''
            ]
              .filter(Boolean)
              .join('\n');

        resolve({
          skipped: false,
          pass,
          entryPath: normEntry,
          elapsed,
          hbCount,
          rafTicks,
          errors: runtimeErrors,
          errorLines,
          warnings: warnParts,
          affectedFiles: Array.from(affectedFilesSet),
          visualReport,
          regressionResults,
          detail,
          reportText
        });
      };

      const onAbort = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('用户终止任务', 'AbortError'));
      };

      const maybeFinishEarly = (): void => {
        if (settled || earlySuccessTimer !== null) return;
        if (loaded && visualReport && regressionDone && runtimeErrors.length === 0) {
          earlySuccessTimer = setTimeout(finish, 200);
        }
      };

      const onMessage = (ev: MessageEvent): void => {
        if (!iframe || ev.source !== iframe.contentWindow) return;
        if (!ev.data || typeof ev.data !== 'object') return;
        const data = ev.data as Record<string, unknown>;
        if (data.token !== probeToken) return;

        if (data.type === 'ant_probe_boot') {
          booted = true;
        } else if (data.type === 'ant_probe_loaded') {
          booted = true;
          loaded = true;
          if (Number(data.rafTicks) > rafTicks) rafTicks = Number(data.rafTicks);
          maybeFinishEarly();
        } else if (data.type === 'ant_probe_hb') {
          booted = true;
          hbCount = Math.max(hbCount, Number(data.hbCount) || 0);
          rafTicks = Math.max(rafTicks, Number(data.rafTicks) || 0);
        } else if (data.type === 'ant_probe_visual') {
          const rawSnapshot = typeof data.canvasSnapshot === 'string' ? data.canvasSnapshot : '';
          const safeSnapshot =
            rawSnapshot.length <= 350000 &&
            /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(rawSnapshot)
              ? rawSnapshot
              : '';
          visualReport = {
            stage: String(data.stage || 'early'),
            canvasCount: Number(data.canvasCount) || 0,
            canvasWidth: Number(data.canvasWidth) || 0,
            canvasHeight: Number(data.canvasHeight) || 0,
            bodyTextLen: Number(data.bodyTextLen) || 0,
            nonTransparentRatio: Number(data.nonTransparentRatio) || 0,
            dominantRatio: Number(data.dominantRatio) || 0,
            colorVariance: Number(data.colorVariance) || 0,
            visualPass: data.visualPass !== false,
            visualReadbackRestricted: Boolean(data.visualReadbackRestricted),
            visualWarnings: Array.isArray(data.visualWarnings) ? data.visualWarnings.map(w => String(w)) : [],
            canvasSnapshot: safeSnapshot
          };
          maybeFinishEarly();
        } else if (data.type === 'ant_probe_regressions') {
          regressionResults = Array.isArray(data.results) ? (data.results as RegressionAssertionResult[]) : [];
          regressionDone = true;
          maybeFinishEarly();
        } else if (data.type === 'ant_probe_resource_error') {
          const src = String(data.src || '').trim();
          if (src && !externalResourceErrors.includes(src)) {
            externalResourceErrors.push(src);
          }
        } else if (data.type === 'ant_probe_console_error') {
          const msg = String(data.message || '').trim();
          if (msg && consoleErrors.length < 6) consoleErrors.push(msg);
        } else if (data.type === 'ant_probe_error') {
          const msg = String(data.message || 'Runtime error').trim();
          if (/Error creating WebGL context|WebGL not supported|Failed to create WebGL/i.test(msg)) {
            envWarnings.push(`当前测试环境无可用 WebGL 上下文（${msg}）`);
            return;
          }
          const mappedFile = extractMappedFile(String(data.filename || ''), String(data.stack || ''));
          const lineno = Number(data.lineno) || 0;
          const sig = `${mappedFile}:${lineno}:${msg}`;
          if (!seenErrSigs.has(sig)) {
            seenErrSigs.add(sig);
            runtimeErrors.push({
              kind: String(data.kind || 'onerror'),
              filePath: mappedFile,
              lineno,
              colno: Number(data.colno) || 0,
              message: msg,
              stack: String(data.stack || '').slice(0, 400)
            });
            affectedFilesSet.add(mappedFile);
          }
          if (runtimeErrors.length >= 5) {
            finish();
          } else if (earlyErrorTimer === null) {
            earlyErrorTimer = setTimeout(finish, 450);
          }
        }
      };

      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener('abort', onAbort, { once: true });
      window.addEventListener('message', onMessage);

      try {
        iframe = document.createElement('iframe');
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.setAttribute('aria-hidden', 'true');
        iframe.style.cssText =
          'position:fixed;left:-9999px;top:-9999px;width:640px;height:480px;opacity:0;pointer-events:none;border:0;visibility:hidden;';
        iframe.srcdoc = bundledHtml;
        document.body.appendChild(iframe);
        mainTimer = setTimeout(finish, Math.max(1500, Number(timeoutMs) || 2800));
      } catch (err) {
        cleanup();
        settled = true;
        const msg = err instanceof Error ? err.message : String(err);
        resolve({
          skipped: true,
          pass: true,
          entryPath: normEntry,
          errors: [],
          warnings: [msg],
          affectedFiles: [],
          visualReport: null,
          regressionResults: [],
          detail: `隐形 iframe 初始化受限已降级 (${msg})`
        });
      }
    });
  }

  /** 执行静态语法体检与可选隔离 Web Worker 真实试运行，返回合并体检结果 */
  static async runStaticAndWorkerCheck(
    filePath: string,
    content: string,
    interfaceContract = '',
    enableWorkerSandbox = true
  ): Promise<SandboxSelfCheckSummary> {
    const sandbox = this.sandboxSelfCheck(filePath, content, interfaceContract);
    if (sandbox.pass && enableWorkerSandbox) {
      const workerRes = await this.runInWorkerSandbox(filePath, content);
      if (!workerRes.skipped) {
        if (!workerRes.pass) {
          sandbox.pass = false;
          sandbox.errors.push(workerRes.detail);
          sandbox.detail = `${sandbox.detail} | ${workerRes.detail}`;
        } else if (workerRes.detail) {
          sandbox.detail = `${sandbox.detail} + ${workerRes.detail}`;
        }
      }
    }
    return sandbox;
  }

  /** 静态体检 + 隔离 Web Worker 真实试运行 + 可选多路核对 */
  static async voteFunctionalEquivalence(params: {
    rec: DecoherenceTaskRecordLike;
    pathsCount?: number;
    enableWorkerSandbox?: boolean;
    directReadLimit?: number;
    relayEngine: AutoSegmentRelayLike;
    isSimulation?: boolean;
    signal?: AbortSignal | null;
    onLog?: (category: SwarmLogCategory, msg: string) => void;
  }): Promise<FunctionalVoteResult> {
    const {
      rec,
      pathsCount = 1,
      enableWorkerSandbox = true,
      directReadLimit = 45000,
      relayEngine,
      isSimulation = true,
      signal = null,
      onLog = () => {}
    } = params;

    const sandbox = await this.runStaticAndWorkerCheck(
      rec.filePath,
      rec.output,
      rec.interfaceContract,
      enableWorkerSandbox
    );

    if (pathsCount <= 1) {
      onLog(
        'qa',
        `🧪 [沙箱体检] ${rec.filePath} ➔ ${sandbox.pass ? '✅ 通过' : '⚠️ 发现问题'}（${sandbox.detail}）`
      );
      return {
        passed: sandbox.pass,
        votesPass: sandbox.pass ? 1 : 0,
        totalVotes: 1,
        sandbox,
        voteDetails: [{ path: 1, nodeName: '静态+Worker沙箱', equivalent: sandbox.pass, note: sandbox.detail }]
      };
    }

    const reviewDigest = FileOutlineAnalyzer.buildReviewDigest(rec.filePath, rec.output, sandbox, directReadLimit);
    const systemPrompt = [
      '你是工蚁系统“交叉质检组”的独立评审成员（干完即忘）。',
      '【核心评审准则】：基于下方提供的【全文结构大纲与首尾/异常上下文】，判断产物在功能逻辑、数据结构、接口契约上是否完整达标。',
      '注意：只要功能等价且无阻塞 Bug 即可通过，严禁因为代码风格或命名偏好误判不通过！',
      '严格输出 JSON：{ "equivalent": true/false, "reason": "简短技术判定(35字内)" }'
    ].join('\n');

    const userPrompt = [
      `目标文件: ${rec.filePath}`,
      `接口契约: ${rec.interfaceContract}`,
      `功能需求: ${rec.antInstruction}`,
      `本地沙箱预检结果: ${sandbox.pass ? '通过' : '发现问题 - ' + sandbox.detail}`,
      `待验收产物（全覆盖摘要）:\n${reviewDigest}`
    ].join('\n\n');

    const tasks = Array.from({ length: pathsCount }, (_, idx) =>
      relayEngine
        .executeWithRelay({
          taskLabel: `交叉核对#${idx + 1}·${rec.filePath}`,
          role: 'supervisor',
          computeTier: 'low',
          systemPrompt,
          userPrompt,
          outputMode: 'json',
          maxRelayBatons: 1,
          signal,
          simulationHandler: isSimulation
            ? async () => {
                await delayMs(240 + idx * 120, signal);
                return {
                  text: JSON.stringify({
                    equivalent: sandbox.pass,
                    reason: sandbox.pass
                      ? `第${idx + 1}路全文大纲核验一致，契约与边界符合规范`
                      : `沙箱发现异常：${sandbox.detail}`
                  }),
                  finishReason: 'stop'
                };
              }
            : null
        })
        .then((res): FunctionalVoteDetail => {
          let parsed: { equivalent?: unknown; reason?: unknown } = { equivalent: sandbox.pass, reason: '默认放行' };
          try {
            const obj = parseJsonLoose(res.content);
            if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
              parsed = obj as { equivalent?: unknown; reason?: unknown };
            }
          } catch {
            // 解析失败回退沙箱判定
          }
          const firstNode = res.nodesUsed?.[0] as { nodeName?: string } | undefined;
          return {
            path: idx + 1,
            nodeName: firstNode?.nodeName || `质检成员#${idx + 1}`,
            equivalent: Boolean(parsed.equivalent) && sandbox.pass,
            note: String(parsed.reason || '')
          };
        })
        .catch((err: unknown): FunctionalVoteDetail => {
          if ((err instanceof Error && err.name === 'AbortError') || signal?.aborted) throw err;
          const msg = err instanceof Error ? err.message : String(err || '');
          return {
            path: idx + 1,
            nodeName: '节点异常',
            equivalent: sandbox.pass,
            note: `投票降级参考沙箱：${msg.slice(0, 30)}`
          };
        })
    );

    const voteDetails = await Promise.all(tasks);
    const votesPass = voteDetails.filter(v => v.equivalent).length;
    const majorityNeeded = Math.ceil(pathsCount / 2);
    const passed = sandbox.pass && votesPass >= majorityNeeded;

    onLog(
      'qa',
      `🧪 [交叉质检] ${rec.filePath} 多路大纲核对 ${votesPass}/${pathsCount}（沙箱${sandbox.pass ? '通过' : '失败'}）➔ ${
        passed ? '✅ 多数派一致，准予固化' : '⚠️ 未达多数派共识，交上级出补丁'
      }`
    );

    return { passed, votesPass, totalVotes: pathsCount, sandbox, voteDetails };
  }
}

/* ----------------------------------------------------------------------------
 * 6. PrecisionPatchApplier（确定性 SEARCH/REPLACE 替换与 Unified Diff 重算器）
 * ---------------------------------------------------------------------------- */

export interface PatchBlock {
  searchLines: string[];
  replaceLines: string[];
  rawSearchLines: string[];
  rawReplaceLines: string[];
  strippedSearchLines: string[];
  strippedReplaceLines: string[];
  hasStrippedLineNumbers: boolean;
  hintLine: number | null;
  rawHeader: string;
  failQuality?: PatchFindResult['quality'];
  ambiguousLines?: number[];
}

export interface PatchFindResult {
  index: number;
  quality: 'append' | 'none' | 'exact' | 'trimEnd' | 'trimBoth' | 'ambiguous';
  ambiguousLines: number[];
  hintLine?: number | null;
}

export interface PatchAppliedDetail {
  blockIndex: number;
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  delta: number;
  anchor: string;
  quality: PatchFindResult['quality'];
  searchLines: string[];
  replaceLines: string[];
}

export interface PatchApplyResult {
  patchedText: string;
  appliedCount: number;
  totalBlocks: number;
  failedBlocks: PatchBlock[];
  qualityList: Array<PatchFindResult['quality']>;
  appliedDetails: PatchAppliedDetail[];
  unifiedDiff: string;
}

export interface LocalSliceResult {
  start: number;
  end: number;
  sliceText: string;
  numberedSliceText: string;
  totalLines: number;
  confidence: number;
}

/** 确定性 SEARCH/REPLACE 替换、唯一性校验与 Unified Diff 重算器 */
export class PrecisionPatchApplier {
  /** 检测并剥离块内从显式行号源码误抄的行号前缀（如 120: 、L120: 、120| ），同时保留原始代码缩进与首行号锚点 */
  static stripCopiedLineNumbers(rawLines: string[]): {
    lines: string[];
    stripped: boolean;
    firstLineNum: number | null;
  } {
    const lines = Array.isArray(rawLines) ? rawLines : [];
    const prefixRe = /^\s*(?:L)?(\d+)\s*[:|](?: |$)/;
    const nonEmpty: string[] = [];
    const matchedNums: number[] = [];

    for (const line of lines) {
      if (!line.trim()) continue;
      nonEmpty.push(line);
      const m = line.match(prefixRe);
      if (m) {
        matchedNums.push(parseInt(m[1], 10));
      }
    }

    if (nonEmpty.length === 0 || matchedNums.length === 0) {
      return { lines: [...lines], stripped: false, firstLineNum: null };
    }

    const ratio = matchedNums.length / nonEmpty.length;
    if (ratio < 0.7) {
      return { lines: [...lines], stripped: false, firstLineNum: null };
    }

    if (matchedNums.length >= 2) {
      for (let i = 1; i < matchedNums.length; i++) {
        if (matchedNums[i] < matchedNums[i - 1]) {
          return { lines: [...lines], stripped: false, firstLineNum: null };
        }
      }
    } else {
      const single = nonEmpty[0];
      const strongSingleRe =
        /^\s*(?:L\d+\s*:\s|\d+\s*\|\s|\d+\s*:\s+(?:import|export|const|let|var|function|async|class|if|else|for|while|switch|return|try|catch|\/\/|\/\*|<|\{|\}|\s))/;
      if (!strongSingleRe.test(single)) {
        return { lines: [...lines], stripped: false, firstLineNum: null };
      }
    }

    const cleaned = lines.map(line => (prefixRe.test(line) ? line.replace(/^\s*(?:L)?\d+\s*[:|] ?/, '') : line));
    return { lines: cleaned, stripped: true, firstLineNum: matchedNums[0] };
  }

  /** 解析文本中的全部补丁块（支持可选 @@ 头部、标准 SEARCH/REPLACE 块及自动剥离误抄行号） */
  static parseBlocks(patchText: string): PatchBlock[] {
    const lines = String(patchText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const blocks: PatchBlock[] = [];
    let mode: null | 'search' | 'replace' = null;
    let searchLines: string[] = [];
    let replaceLines: string[] = [];
    let pendingHeader = '';
    let pendingHintLine: number | null = null;

    for (const line of lines) {
      if (mode === 'search') {
        if (/^={5,}\s*$/.test(line.trim())) {
          mode = 'replace';
          continue;
        }
        searchLines.push(line);
        continue;
      }
      if (mode === 'replace') {
        if (/^>{5,}\s*(?:REPLACE|NEW|UPDATED)?(?:\s.*)?$/i.test(line.trim())) {
          const rawSearchLines = [...searchLines];
          const rawReplaceLines = [...replaceLines];
          const cleanedSearch = this.stripCopiedLineNumbers(rawSearchLines);
          const cleanedReplace = this.stripCopiedLineNumbers(rawReplaceLines);
          blocks.push({
            searchLines: rawSearchLines,
            replaceLines: rawReplaceLines,
            rawSearchLines,
            rawReplaceLines,
            strippedSearchLines: cleanedSearch.lines,
            strippedReplaceLines: cleanedReplace.lines,
            hasStrippedLineNumbers: Boolean(cleanedSearch.stripped || cleanedReplace.stripped),
            hintLine: cleanedSearch.firstLineNum || pendingHintLine || null,
            rawHeader: pendingHeader
          });
          mode = null;
          searchLines = [];
          replaceLines = [];
          pendingHeader = '';
          pendingHintLine = null;
          continue;
        }
        replaceLines.push(line);
        continue;
      }

      const headerMatch = line.trim().match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)$/);
      if (headerMatch) {
        pendingHeader = line.trim();
        pendingHintLine = parseInt(headerMatch[1], 10) || null;
        continue;
      }

      if (/^<{5,}\s*(?:SEARCH|ORIGINAL|OLD|FIND)?(?:\s.*)?$/i.test(line.trim())) {
        mode = 'search';
        searchLines = [];
        replaceLines = [];
      }
    }
    return blocks;
  }

  /** 全文件唯一性定位 SEARCH 块（exact -> trimEnd -> trimBoth；多重命中返回 ambiguous 禁止盲改） */
  static findBlockIndex(
    lines: string[],
    searchLines: string[],
    hintLine: number | null = null
  ): PatchFindResult {
    if (searchLines.length === 0) return { index: lines.length, quality: 'append', ambiguousLines: [] };
    const maxStart = lines.length - searchLines.length;
    if (maxStart < 0) return { index: -1, quality: 'none', ambiguousLines: [] };

    const checkAt = (startIdx: number, mode: 'exact' | 'trimEnd' | 'trimBoth'): boolean => {
      for (let i = 0; i < searchLines.length; i++) {
        const a = lines[startIdx + i];
        const b = searchLines[i];
        if (mode === 'exact' && a !== b) return false;
        if (mode === 'trimEnd' && a.trimEnd() !== b.trimEnd()) return false;
        if (mode === 'trimBoth' && a.trim() !== b.trim()) return false;
      }
      return true;
    };

    const modes: Array<'exact' | 'trimEnd' | 'trimBoth'> = ['exact', 'trimEnd', 'trimBoth'];
    for (const mode of modes) {
      const matches: number[] = [];
      for (let startIdx = 0; startIdx <= maxStart; startIdx++) {
        if (checkAt(startIdx, mode)) {
          matches.push(startIdx);
        }
      }
      if (matches.length === 1) {
        return { index: matches[0], quality: mode, ambiguousLines: [] };
      }
      if (matches.length > 1) {
        return {
          index: -1,
          quality: 'ambiguous',
          ambiguousLines: matches.map(i => i + 1),
          hintLine
        };
      }
    }
    return { index: -1, quality: 'none', ambiguousLines: [] };
  }

  /** 向上回溯寻找最近的类、函数、方法签名或 Markdown 标题作为锚点标签 */
  static resolveSectionAnchor(lines: string[] = [], lineIdx = 0): string {
    if (!Array.isArray(lines) || lines.length === 0) return '';
    const scanStart = Math.min(Math.max(0, Number(lineIdx) || 0), lines.length - 1);
    for (let i = scanStart; i >= 0; i--) {
      const raw = String(lines[i] || '');
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (
        /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:class|function|interface|type)\s+/.test(trimmed) ||
        /^(?:async\s+)?def\s+/.test(trimmed) ||
        /^#{1,4}\s+/.test(trimmed) ||
        /^\s{2,4}(?:static\s+)?(?:async\s+)?[a-zA-Z_$][\w$]*\s*\([^)]*\)\s*\{/.test(raw) ||
        /^\s{0,4}"[^"]+"\s*:\s*[\{\[]/.test(raw)
      ) {
        if (!/^\s*(?:if|for|while|switch|catch)\s*\(/.test(raw)) {
          return trimmed.slice(0, 72);
        }
      }
    }
    return '';
  }

  /** 基于真实文件行号与锚点标签生成标准 Unified Diff @@ 头部 */
  static computeUnifiedHeader(
    oldStartIdx: number,
    oldCount: number,
    newStartIdx: number,
    newCount: number,
    anchorText: string | string[] = ''
  ): string {
    const safeOldIdx = Math.max(0, Number(oldStartIdx) || 0);
    const safeNewIdx = Math.max(0, Number(newStartIdx) || 0);
    const oldStart = oldCount === 0 ? safeOldIdx : safeOldIdx + 1;
    const newStart = newCount === 0 ? safeNewIdx : safeNewIdx + 1;
    const resolvedAnchor = Array.isArray(anchorText)
      ? this.resolveSectionAnchor(anchorText, safeOldIdx)
      : String(anchorText || '').trim();
    return `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@${resolvedAnchor ? ' ' + resolvedAnchor : ''}`;
  }

  /** 从 appliedDetails 列表提取全部重算后的标准 @@ 头部 */
  static extractHeaders(appliedDetails: Array<Pick<PatchAppliedDetail, 'header'>> = []): string[] {
    if (!Array.isArray(appliedDetails)) return [];
    return appliedDetails.map(d => d?.header).filter((h): h is string => Boolean(h));
  }

  /** 将程序重算后的补丁应用明细序列化为标准 Unified Diff 文本 */
  static formatRecomputedPatch(appliedRecords: PatchAppliedDetail[] = []): string {
    if (!Array.isArray(appliedRecords) || appliedRecords.length === 0) return '';
    return appliedRecords
      .map(rec => {
        const oldSeg = rec.searchLines || [];
        const newSeg = rec.replaceLines || [];
        let prefixLen = 0;
        while (prefixLen < oldSeg.length && prefixLen < newSeg.length && oldSeg[prefixLen] === newSeg[prefixLen]) {
          prefixLen++;
        }
        let suffixLen = 0;
        while (
          suffixLen < oldSeg.length - prefixLen &&
          suffixLen < newSeg.length - prefixLen &&
          oldSeg[oldSeg.length - 1 - suffixLen] === newSeg[newSeg.length - 1 - suffixLen]
        ) {
          suffixLen++;
        }

        const bodyLines: string[] = [];
        for (let i = 0; i < prefixLen; i++) bodyLines.push(` ${oldSeg[i]}`);
        for (let i = prefixLen; i < oldSeg.length - suffixLen; i++) bodyLines.push(`-${oldSeg[i]}`);
        for (let i = prefixLen; i < newSeg.length - suffixLen; i++) bodyLines.push(`+${newSeg[i]}`);
        for (let i = oldSeg.length - suffixLen; i < oldSeg.length; i++) bodyLines.push(` ${oldSeg[i]}`);

        return `${rec.header}\n${bodyLines.join('\n')}`;
      })
      .join('\n\n');
  }

  /** 执行本地极速 SEARCH/REPLACE 精准替换，自动校验唯一性并基于真实行偏移重算 @@ 头部与锚点 */
  static applySearchReplace(originalText: string, patchText: string): PatchApplyResult {
    const lineEnding = String(originalText || '').includes('\r\n') ? '\r\n' : '\n';
    const originalLines = String(originalText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const workingLines = [...originalLines];
    const origIndexMap: number[] = originalLines.map((_, idx) => idx);
    const blocks = this.parseBlocks(patchText);
    if (blocks.length === 0) {
      return {
        patchedText: originalText,
        appliedCount: 0,
        totalBlocks: 0,
        failedBlocks: [],
        qualityList: [],
        appliedDetails: [],
        unifiedDiff: ''
      };
    }

    let appliedCount = 0;
    let lineDelta = 0;
    const failedBlocks: PatchBlock[] = [];
    const qualityList: Array<PatchFindResult['quality']> = [];
    const appliedDetails: PatchAppliedDetail[] = [];

    for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
      const blk = blocks[bIdx];
      let activeSearchLines = blk.searchLines;
      let activeReplaceLines = blk.replaceLines;
      let found = this.findBlockIndex(workingLines, activeSearchLines, blk.hintLine);
      if (found.index === -1 && found.quality === 'none' && blk.hasStrippedLineNumbers === true) {
        const fallbackFound = this.findBlockIndex(workingLines, blk.strippedSearchLines, blk.hintLine);
        if (fallbackFound.index !== -1 || fallbackFound.quality === 'ambiguous') {
          found = fallbackFound;
          activeSearchLines = blk.strippedSearchLines;
          activeReplaceLines = blk.strippedReplaceLines;
        }
      }
      if (found.index !== -1) {
        const newStartIdx = found.index;
        const mappedOrig = newStartIdx < origIndexMap.length ? origIndexMap[newStartIdx] : -1;
        const oldStartIdx = mappedOrig >= 0 ? mappedOrig : Math.max(0, newStartIdx - lineDelta);
        const oldCount = activeSearchLines.length;
        const newCount = activeReplaceLines.length;
        const anchor = this.resolveSectionAnchor(originalLines, oldStartIdx);
        const header = this.computeUnifiedHeader(oldStartIdx, oldCount, newStartIdx, newCount, anchor);

        workingLines.splice(newStartIdx, oldCount, ...activeReplaceLines);
        origIndexMap.splice(newStartIdx, oldCount, ...new Array<number>(newCount).fill(-1));
        lineDelta += newCount - oldCount;
        appliedCount++;
        qualityList.push(found.quality);

        appliedDetails.push({
          blockIndex: bIdx + 1,
          header,
          oldStart: oldCount === 0 ? oldStartIdx : oldStartIdx + 1,
          oldCount,
          newStart: newCount === 0 ? newStartIdx : newStartIdx + 1,
          newCount,
          delta: newCount - oldCount,
          anchor,
          quality: found.quality,
          searchLines: activeSearchLines,
          replaceLines: activeReplaceLines
        });
      } else {
        failedBlocks.push({
          ...blk,
          searchLines: activeSearchLines,
          replaceLines: activeReplaceLines,
          failQuality: found.quality,
          ambiguousLines: found.ambiguousLines || []
        });
      }
    }

    const unifiedDiff = this.formatRecomputedPatch(appliedDetails);
    return {
      patchedText: workingLines.join(lineEnding),
      appliedCount,
      totalBlocks: blocks.length,
      failedBlocks,
      qualityList,
      appliedDetails,
      unifiedDiff
    };
  }

  /**
   * 为未直接命中的补丁块提取局部小分片（±radius 行）：
   * 过滤高频低区分度通用行，采用滑动窗口多行累计得分，并同步返回带显式行号的片段
   */
  static extractLocalSlice(
    text: string,
    failedBlock: Pick<PatchBlock, 'searchLines' | 'hintLine'> | null | undefined,
    radius = 28
  ): LocalSliceResult {
    const lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    if (lines.length === 0) {
      return { start: 0, end: 0, sliceText: '', numberedSliceText: '', totalLines: 0, confidence: 0 };
    }

    const commonNoise = new Set([
      'return;',
      'return null;',
      'return true;',
      'return false;',
      'break;',
      'continue;',
      'else {',
      '} else {',
      'try {',
      '} catch (_) {}'
    ]);
    const needles = (failedBlock?.searchLines || [])
      .map(l => l.trim())
      .filter(l => l.length >= 5 && !commonNoise.has(l) && !/^[\{\}\[\]\(\);,]+$/.test(l));

    let bestIdx = failedBlock?.hintLine
      ? Math.max(0, Math.min(lines.length - 1, Number(failedBlock.hintLine) - 1))
      : Math.max(0, lines.length - 1);
    let bestScore = 0;

    if (needles.length > 0) {
      const span = Math.max(6, (failedBlock?.searchLines?.length || 6) + 6);
      for (let i = 0; i < lines.length; i++) {
        let windowScore = 0;
        const winEnd = Math.min(lines.length, i + span);
        const matchedNeedles = new Set<number>();

        for (let j = i; j < winEnd; j++) {
          const trimmed = lines[j].trim();
          if (!trimmed || commonNoise.has(trimmed)) continue;
          for (let k = 0; k < needles.length; k++) {
            if (matchedNeedles.has(k)) continue;
            const n = needles[k];
            if (trimmed === n) {
              windowScore += Math.min(6, 3 + Math.floor(n.length / 15));
              matchedNeedles.add(k);
              break;
            }
            const keyWord = n.slice(0, Math.min(22, n.length));
            if (keyWord.length >= 6 && trimmed.includes(keyWord)) {
              windowScore += 2;
              matchedNeedles.add(k);
              break;
            }
          }
        }

        if (windowScore > bestScore) {
          bestScore = windowScore;
          bestIdx = i;
        }
      }
    }

    const start = Math.max(0, bestIdx - radius);
    const end = Math.min(lines.length, bestIdx + (failedBlock?.searchLines?.length || 10) + radius);
    const sliceText = lines.slice(start, end).join('\n');
    return {
      start,
      end,
      sliceText,
      numberedSliceText: FileOutlineAnalyzer.formatWithLineNumbers(sliceText, start + 1),
      totalLines: lines.length,
      confidence: bestScore
    };
  }

  /** 生成补丁匹配失败或多重歧义诊断（包含带显式行号的精确上下文原文） */
  static buildFailedBlockDiagnostic(
    originalText: string,
    failedBlock: Pick<PatchBlock, 'searchLines' | 'replaceLines' | 'hintLine' | 'ambiguousLines'> | null | undefined,
    ambiguousLines: number[] = []
  ): string {
    const lines = String(originalText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const dupLines =
      Array.isArray(ambiguousLines) && ambiguousLines.length > 0
        ? ambiguousLines
        : Array.isArray(failedBlock?.ambiguousLines)
        ? failedBlock.ambiguousLines
        : [];

    const blockDisplay = `<<<<<<< SEARCH\n${(failedBlock?.searchLines || []).join('\n')}\n=======\n${(failedBlock?.replaceLines || []).join('\n')}\n>>>>>>> REPLACE`;

    if (dupLines.length > 1) {
      const searchLen = Math.max(1, (failedBlock?.searchLines || []).length);
      const snippets = dupLines.slice(0, 6).map((ln, idx) => {
        const s = Math.max(0, ln - 1 - 6);
        const e = Math.min(lines.length, ln - 1 + searchLen + 6);
        const numbered = FileOutlineAnalyzer.formatWithLineNumbers(lines.slice(s, e).join('\n'), s + 1);
        return `--- 重复命中 #${idx + 1}（起始第 ${ln} 行，上下文 L${s + 1}~L${e}） ---\n${numbered}`;
      });
      return [
        `⚠️ SEARCH 块存在多重命中歧义（共命中 ${dupLines.length} 处：第 ${dupLines.join('、')} 行），已禁止盲改！`,
        blockDisplay,
        '📌 请补充上下各 2~4 行唯一上下文重新构造 SEARCH 块（注意不要把行号前缀写进 SEARCH/REPLACE 正文）：',
        snippets.join('\n\n')
      ].join('\n');
    }

    const slice = this.extractLocalSlice(originalText, failedBlock, 14);
    return [
      '❌ 未命中 SEARCH 块：',
      blockDisplay,
      `📌 原文件中最接近区域的精确真实原文（L${slice.start + 1}~L${slice.end}，请一字不差从下方复制正文构造 SEARCH，勿带行号前缀）：`,
      slice.numberedSliceText
    ].join('\n');
  }

  /** 将替换好的局部小分片无缝缝合回原文件 */
  static spliceSliceBack(originalText: string, start: number, end: number, newSliceText: string): string {
    const lineEnding = String(originalText || '').includes('\r\n') ? '\r\n' : '\n';
    const lines = String(originalText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const sliceLines = String(newSliceText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    lines.splice(start, Math.max(0, end - start), ...sliceLines);
    return lines.join(lineEnding);
  }
}
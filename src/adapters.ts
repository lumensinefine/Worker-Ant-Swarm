/* ============================================================================
 * 核心基础设施层：共享域类型定义与可插拔三适配器（Storage / Transport / File）
 * ============================================================================ */

/* ----------------------------------------------------------------------------
 * 1. 核心共享域类型定义
 * ---------------------------------------------------------------------------- */

export type LangCode = 'zh-CN' | 'en-US';

export type RoleKey = 'architect' | 'supervisor' | 'reviewer' | 'ant';

export type SwarmLogCategory = 'relay' | 'shift' | 'qa' | 'ant' | 'system';

export interface ApiNodeConfig {
  id: string;
  name: string;
  endpoint: string;
  apiKey: string;
  model: string;
  roles: RoleKey[];
  shiftIndex: number;
  maxCallsPerShift: number;
  cooldownSec: number;
  enabled: boolean;
  isSimDemo?: boolean;
}

export interface BlueprintTask {
  id: string;
  title: string;
  filePath: string;
  dependsOn?: string[];
  refFiles?: string[];
  useBrick?: string;
  brickParams?: Record<string, unknown> | null;
  brickNeedsCustomGlue?: boolean;
  usePackages?: string[];
  useMcpTools?: string[];
  segmentProcess?: boolean;
  minDepth?: string | number;
  interfaceContract: string;
  antInstruction: string;
}

export interface BlueprintDepartment {
  id: string;
  name: string;
  complexity: 'simple' | 'complex';
  supervisorGoal: string;
  tasks: BlueprintTask[];
}

export interface BlueprintSpec {
  projectTitle: string;
  architectureSummary: string;
  sharedSchema: string;
  departments: BlueprintDepartment[];
}

export interface DeliverableEntry {
  content: string;
  taskId: string;
  title: string;
  relayCount: number;
  patchCount: number;
  updatedAt: string;
  deptName?: string;
}

export interface DebateItem {
  id: string;
  source: 'reviewer' | 'user';
  category: string;
  targetFile: string;
  proposal: string;
  pmPosition: '' | 'accept' | 'rebut' | 'amend';
  pmRationale: string;
  reviewerVerdict: '' | 'agree' | 'insist';
  reviewerFollowup: string;
  finalStatus: 'pending' | 'consensus_adopt' | 'consensus_reject' | 'user_decide';
}

export interface DebateLedgerData {
  id: string;
  stage: 'blueprint' | 'final_qa';
  mode: 'co_create' | 'critique_only';
  redlines: string[];
  preservedStrengths: string[];
  redWhiteFaceEnabled: boolean;
  round: number;
  maxRounds: number;
  items: DebateItem[];
  consultations: Array<Record<string, unknown>>;
  userApprovalRecords: Array<Record<string, unknown>>;
  skippedByUser: boolean;
  consensusDirective: string;
  reviewerNode: string;
  pmNode: string;
}

export interface MemorySignal {
  id: string;
  source: string;
  polarity: 'prefer' | 'avoid';
  domain: string;
  text: string;
  contextTag: string;
  createdAt: number;
  distilled: boolean;
}

export interface MemoryTrait {
  id: string;
  scope: string;
  polarity: 'prefer' | 'avoid';
  category: 'style' | 'architecture' | 'content' | 'interaction' | 'workflow';
  rule: string;
  rationale: string;
  weight: number;
  hits: number;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  lastHitAt: number;
  lastDecayedAt?: number;
}

export interface CollectiveMemoryProfile {
  version: number;
  updatedAt: number;
  traits: MemoryTrait[];
  signals: MemorySignal[];
  distilledBrief: string;
}

export interface McpToolSchema {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpServerConfig {
  id: string;
  presetId: string;
  name: string;
  endpoint: string;
  transport: 'streamable_http' | 'sse';
  apiKey: string;
  authHeader: string;
  enabled: boolean;
  readOnlySafe: boolean;
  maxResultChars: number;
  bridgeCmd: string;
  sessionId: string;
  status: 'idle' | 'connected' | 'error';
  lastError: string;
  lastConnectedAt: number;
  tools: McpToolSchema[];
  disabledTools: string[];
}

export interface BrickConfigField {
  key: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  defaultVal: unknown;
  desc: string;
}

export interface BrickEntry {
  id: string;
  name: string;
  category: string;
  defaultPath: string;
  license: string;
  source?: string;
  description: string;
  configSchema: BrickConfigField[];
  interfaceSummary: string;
  builtin: boolean;
  quarantineReport?: Record<string, unknown>;
  code: string;
  importedAt?: number;
}

export interface ApprovedPackageEntry {
  id: string;
  name: string;
  version: string;
  license: string;
  category: string;
  cdnUrl: string;
  globalOrImport: string;
  summary: string;
  glueExample: string;
  builtin?: boolean;
  addedAt?: number;
}

export interface SkillEntry {
  id: string;
  name: string;
  description: string;
  repo: string;
  filePath: string;
  content: string;
  isDistilled?: boolean;
  charCount?: number;
  sourceSkillNames?: string[];
  downloadedAt: number;
}

export interface IdbNamespaceBinding {
  dbName: string;
  storeName: string;
  keyPath?: string;
}

/* ----------------------------------------------------------------------------
 * 2. 三大可插拔适配器接口
 * ---------------------------------------------------------------------------- */

export type RuntimePlatform = 'web' | 'capacitor' | 'tauri-desktop' | 'tauri-android' | 'headless';

export interface CloudBridgeConfig {
  baseUrl: string;
  authToken?: string;
  headers?: Record<string, string>;
  enabled?: boolean;
}

export interface ICloudBridgeAdapter {
  isEnabled(): boolean;
  getConfig(): CloudBridgeConfig | null;
  setConfig(config: CloudBridgeConfig | null): void;
  invokeRemote<T = unknown>(
    endpointPath: string,
    payload?: Record<string, unknown>,
    signal?: AbortSignal | null
  ): Promise<T>;
}

/** 持久化存储适配器（同步 KV + 异步结构化命名空间，可平替为 SQLite） */
export interface IStorageAdapter {
  ready?(): Promise<void>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readRecord<T = unknown>(namespace: string, key: string): Promise<T | null>;
  writeRecord<T = unknown>(namespace: string, key: string, value: T): Promise<void>;
  deleteRecord(namespace: string, key: string): Promise<void>;
  listRecords<T = unknown>(namespace: string): Promise<T[]>;
  clearNamespace(namespace: string): Promise<void>;
}

export interface TransportRequestOptions {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD';
  headers?: Record<string, string>;
  body?: string | Record<string, unknown> | null;
  connectTimeoutMs?: number;
  readTimeoutMs?: number;
  signal?: AbortSignal | null;
}

export interface TransportResponse {
  ok: boolean;
  status: number;
  text: string;
  headers: Record<string, string>;
}

export interface TransportStreamOptions extends TransportRequestOptions {
  onChunk?: (chunkText: string) => void;
  idleTimeoutMs?: number;
}

export interface TransportStreamResult extends TransportResponse {
  streamed: boolean;
}

/** 网络通信适配器（支持原生免 CORS 通道、流式读取与断网恢复等待） */
export interface ITransportAdapter {
  isNative(): boolean;
  isOnline(): boolean;
  waitForOnline(signal?: AbortSignal | null, maxWaitMs?: number): Promise<boolean>;
  request(options: TransportRequestOptions): Promise<TransportResponse>;
  requestStream(options: TransportStreamOptions): Promise<TransportStreamResult>;
}

export interface ZipEntryInput {
  path: string;
  content: string | Uint8Array | Blob;
}

/** 文件与设备能力适配器（导出、ZIP 读写与防息屏唤醒锁） */
export interface IFileAdapter {
  exportBlob(blob: Blob, fileName: string): Promise<void>;
  exportText(content: string, fileName: string, mimeType?: string): Promise<void>;
  createZipBlob(entries: ZipEntryInput[]): Promise<Blob>;
  readZipTextEntries(source: Blob | ArrayBuffer | Uint8Array): Promise<Array<{ path: string; content: string }>>;
  acquireWakeLock(): Promise<void>;
  releaseWakeLock(): Promise<void>;
}

export interface RuntimeAdapters {
  storage: IStorageAdapter;
  transport: ITransportAdapter;
  files: IFileAdapter;
  cloud?: ICloudBridgeAdapter;
  platform?: RuntimePlatform;
}

/* ----------------------------------------------------------------------------
 * 宿主运行期轻量结构化接口探测
 * ---------------------------------------------------------------------------- */

interface CapacitorHttpPluginLike {
  request(opts: {
    url: string;
    method: string;
    headers?: Record<string, string>;
    data?: unknown;
    connectTimeout?: number;
    readTimeout?: number;
    responseType?: string;
  }): Promise<{
    status?: number;
    data?: unknown;
    headers?: Record<string, string>;
  }>;
}

interface CapacitorFilesystemPluginLike {
  writeFile(opts: {
    path: string;
    data: string;
    directory: string;
    recursive?: boolean;
  }): Promise<unknown>;
  getUri(opts: { path: string; directory: string }): Promise<{ uri?: string }>;
}

interface CapacitorSharePluginLike {
  share(opts: { title?: string; files?: string[]; dialogTitle?: string }): Promise<unknown>;
}

interface CapacitorGlobalLike {
  isNativePlatform?: () => boolean;
  Plugins?: {
    CapacitorHttp?: CapacitorHttpPluginLike;
    Filesystem?: CapacitorFilesystemPluginLike;
    Share?: CapacitorSharePluginLike;
    [key: string]: unknown;
  };
}

interface JsZipEntryLike {
  dir?: boolean;
  async(type: 'string'): Promise<string>;
}

interface JsZipInstanceLike {
  files: Record<string, JsZipEntryLike>;
  file(path: string, data: string | Uint8Array | Blob): void;
  generateAsync(opts: { type: 'blob' }): Promise<Blob>;
}

interface JsZipCtorLike {
  new (): JsZipInstanceLike;
  loadAsync(data: Blob | ArrayBuffer | Uint8Array): Promise<JsZipInstanceLike>;
}

interface WakeLockSentinelLike {
  release(): Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

interface WakeLockNavigatorLike {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinelLike>;
  };
}

interface HostGlobalScope {
  Capacitor?: CapacitorGlobalLike;
  JSZip?: JsZipCtorLike;
}

function getHostGlobal(): HostGlobalScope {
  return globalThis as unknown as HostGlobalScope;
}

function getCapacitor(): CapacitorGlobalLike | null {
  return getHostGlobal().Capacitor ?? null;
}

function isCapacitorNativeRuntime(): boolean {
  const cap = getCapacitor();
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in globalThis || '__TAURI__' in globalThis);
}

export function detectRuntimePlatform(): RuntimePlatform {
  if (typeof window === 'undefined') {
    return 'headless';
  }
  if (isTauriRuntime()) {
    const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '';
    return /android/i.test(ua) ? 'tauri-android' : 'tauri-desktop';
  }
  if (isCapacitorNativeRuntime()) {
    return 'capacitor';
  }
  return 'web';
}

/** 端云切分上云桥接适配器（默认关闭，零副作用） */
export class CloudBridgeAdapter implements ICloudBridgeAdapter {
  private config: CloudBridgeConfig | null;

  constructor(
    private readonly transport: ITransportAdapter,
    initialConfig: CloudBridgeConfig | null = null
  ) {
    this.config = initialConfig ? { ...initialConfig } : null;
  }

  isEnabled(): boolean {
    return Boolean(this.config && this.config.enabled === true && String(this.config.baseUrl || '').trim());
  }

  getConfig(): CloudBridgeConfig | null {
    if (!this.config) return null;
    return {
      ...this.config,
      headers: this.config.headers ? { ...this.config.headers } : undefined
    };
  }

  setConfig(config: CloudBridgeConfig | null): void {
    this.config = config
      ? {
          ...config,
          headers: config.headers ? { ...config.headers } : undefined
        }
      : null;
  }

  async invokeRemote<T = unknown>(
    endpointPath: string,
    payload: Record<string, unknown> = {},
    signal: AbortSignal | null = null
  ): Promise<T> {
    if (!this.isEnabled() || !this.config) {
      throw new Error('云端桥接未启用或缺少 baseUrl 配置');
    }
    const base = String(this.config.baseUrl || '').trim().replace(/\/+$/, '');
    const suffix = String(endpointPath || '').trim().replace(/^\/+/, '');
    const url = suffix ? `${base}/${suffix}` : base;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(this.config.headers ?? {})
    };
    const token = String(this.config.authToken || '').trim();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await this.transport.request({
      url,
      method: 'POST',
      headers,
      body: payload,
      signal
    });
    if (!res.ok) {
      throw new Error(`云端桥接请求失败 (HTTP ${res.status}): ${res.text.slice(0, 180)}`);
    }
    const rawText = res.text.trim();
    if (!rawText) {
      return {} as T;
    }
    return JSON.parse(rawText) as T;
  }
}

function headersToRecord(headers: Headers | Record<string, string> | undefined | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (typeof (headers as Headers).forEach === 'function') {
    (headers as Headers).forEach((value, key) => {
      out[key.toLowerCase()] = value;
    });
    return out;
  }
  for (const [k, v] of Object.entries(headers)) {
    if (typeof v === 'string') {
      out[k.toLowerCase()] = v;
    }
  }
  return out;
}

function createAbortError(message = '用户终止任务'): DOMException {
  return new DOMException(message, 'AbortError');
}

function createTimeoutError(timeoutMs: number, url: string): Error & { isTransientNetwork: boolean } {
  const err = new Error(`请求响应超时 (${Math.round(timeoutMs / 1000)}s): ${url}`) as Error & {
    isTransientNetwork: boolean;
  };
  err.isTransientNetwork = true;
  return err;
}

async function blobToBase64Chunked(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  throw new Error('当前环境缺少 btoa 编码能力，无法转换 Base64 数据');
}

/* ----------------------------------------------------------------------------
 * 3. 默认浏览器 / Capacitor 适配器实现
 * ---------------------------------------------------------------------------- */

export const DEFAULT_IDB_BINDINGS: Readonly<Record<string, IdbNamespaceBinding>> = Object.freeze({
  checkpoints: { dbName: 'worker_ant_swarm_checkpoints_db', storeName: 'checkpoints' },
  skills: { dbName: 'worker_ant_skills_db', storeName: 'skills', keyPath: 'id' },
  bricks: { dbName: 'worker_ant_bricks_db', storeName: 'bricks', keyPath: 'id' },
  memory: { dbName: 'worker_ant_collective_memory_db', storeName: 'memory_profile' }
});

/** 浏览器与 Capacitor 持久化存储适配器（localStorage + IndexedDB，受限时自动降级内存 Map） */
export class BrowserStorageAdapter implements IStorageAdapter {
  private readonly bindings: Map<string, IdbNamespaceBinding>;
  private readonly dbCache = new Map<string, Promise<IDBDatabase>>();
  private readonly kvFallback = new Map<string, string>();
  private readonly recordFallback = new Map<string, Map<string, unknown>>();

  constructor(customBindings: Record<string, IdbNamespaceBinding> = {}) {
    this.bindings = new Map<string, IdbNamespaceBinding>(Object.entries(DEFAULT_IDB_BINDINGS));
    for (const [ns, binding] of Object.entries(customBindings)) {
      this.bindings.set(ns, binding);
    }
  }

  getItem(key: string): string | null {
    if (typeof localStorage !== 'undefined') {
      try {
        return localStorage.getItem(key);
      } catch {
        // 隐私模式或存储受限时自动回退内存 Map
      }
    }
    return this.kvFallback.has(key) ? (this.kvFallback.get(key) ?? null) : null;
  }

  setItem(key: string, value: string): void {
    const strVal = String(value);
    this.kvFallback.set(key, strVal);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(key, strVal);
      } catch {
        // 存储配额满或禁用时保留内存副本
      }
    }
  }

  removeItem(key: string): void {
    this.kvFallback.delete(key);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(key);
      } catch {
        // 忽略受限存储异常
      }
    }
  }

  private resolveBinding(namespace: string): IdbNamespaceBinding {
    const hit = this.bindings.get(namespace);
    if (hit) return hit;
    return { dbName: `WorkerAnt_${namespace}_DB`, storeName: namespace };
  }

  private getFallbackBucket(namespace: string): Map<string, unknown> {
    let bucket = this.recordFallback.get(namespace);
    if (!bucket) {
      bucket = new Map<string, unknown>();
      this.recordFallback.set(namespace, bucket);
    }
    return bucket;
  }

  private openDatabase(binding: IdbNamespaceBinding): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB unavailable'));
    }
    const existing = this.dbCache.get(binding.dbName);
    if (existing) return existing;

    const promise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(binding.dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(binding.storeName)) {
          if (binding.keyPath) {
            db.createObjectStore(binding.storeName, { keyPath: binding.keyPath });
          } else {
            db.createObjectStore(binding.storeName);
          }
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          this.dbCache.delete(binding.dbName);
        };
        db.onclose = () => {
          this.dbCache.delete(binding.dbName);
        };
        resolve(db);
      };
      req.onerror = () => {
        this.dbCache.delete(binding.dbName);
        reject(req.error ?? new Error(`Failed to open IndexedDB ${binding.dbName}`));
      };
    });

    this.dbCache.set(binding.dbName, promise);
    return promise;
  }

  async readRecord<T = unknown>(namespace: string, key: string): Promise<T | null> {
    const binding = this.resolveBinding(namespace);
    try {
      const db = await this.openDatabase(binding);
      return await new Promise<T | null>((resolve, reject) => {
        const tx = db.transaction(binding.storeName, 'readonly');
        const req = tx.objectStore(binding.storeName).get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      const bucket = this.getFallbackBucket(namespace);
      return bucket.has(key) ? ((bucket.get(key) as T) ?? null) : null;
    }
  }

  async writeRecord<T = unknown>(namespace: string, key: string, value: T): Promise<void> {
    const binding = this.resolveBinding(namespace);
    this.getFallbackBucket(namespace).set(key, value);
    try {
      const db = await this.openDatabase(binding);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(binding.storeName, 'readwrite');
        const store = tx.objectStore(binding.storeName);
        if (binding.keyPath) {
          const payload =
            value && typeof value === 'object' && !(binding.keyPath in (value as Record<string, unknown>))
              ? { ...(value as Record<string, unknown>), [binding.keyPath]: key }
              : value;
          store.put(payload);
        } else {
          store.put(value, key);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // IndexedDB 不可用时已写入内存降级桶
    }
  }

  async deleteRecord(namespace: string, key: string): Promise<void> {
    const binding = this.resolveBinding(namespace);
    this.getFallbackBucket(namespace).delete(key);
    try {
      const db = await this.openDatabase(binding);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(binding.storeName, 'readwrite');
        tx.objectStore(binding.storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // 忽略降级模式下的删除异常
    }
  }

  async listRecords<T = unknown>(namespace: string): Promise<T[]> {
    const binding = this.resolveBinding(namespace);
    try {
      const db = await this.openDatabase(binding);
      return await new Promise<T[]>((resolve, reject) => {
        const tx = db.transaction(binding.storeName, 'readonly');
        const req = tx.objectStore(binding.storeName).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return Array.from(this.getFallbackBucket(namespace).values()) as T[];
    }
  }

  async clearNamespace(namespace: string): Promise<void> {
    const binding = this.resolveBinding(namespace);
    this.getFallbackBucket(namespace).clear();
    try {
      const db = await this.openDatabase(binding);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(binding.storeName, 'readwrite');
        tx.objectStore(binding.storeName).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // 忽略降级模式下的清空异常
    }
  }
}

/** 浏览器与 Capacitor 原生 HTTP 通信适配器 */
export class BrowserTransportAdapter implements ITransportAdapter {
  isNative(): boolean {
    const cap = getCapacitor();
    return isCapacitorNativeRuntime() && Boolean(cap?.Plugins?.CapacitorHttp?.request);
  }

  isOnline(): boolean {
    if (typeof navigator === 'undefined') return true;
    return navigator.onLine !== false;
  }

  waitForOnline(signal: AbortSignal | null = null, maxWaitMs = 180000): Promise<boolean> {
    if (signal?.aborted) {
      return Promise.reject(createAbortError());
    }
    if (this.isOnline() || typeof window === 'undefined') {
      return Promise.resolve(true);
    }

    return new Promise<boolean>((resolve, reject) => {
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
        resolve(true);
      };
      const onAbort = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(createAbortError());
      };

      const timeoutTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(this.isOnline());
      }, Math.max(5000, Number(maxWaitMs) || 180000));

      const pollTimer = setInterval(() => {
        if (this.isOnline()) onOnline();
      }, 1500);

      window.addEventListener('online', onOnline, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private async nativeRequest(options: TransportRequestOptions): Promise<TransportResponse> {
    const signal = options.signal ?? null;
    if (signal?.aborted) throw createAbortError();

    const httpPlugin = getCapacitor()?.Plugins?.CapacitorHttp;
    if (!httpPlugin || typeof httpPlugin.request !== 'function') {
      throw new Error('CapacitorHttp 插件不可用');
    }

    const connectTimeout = Math.max(1000, Number(options.connectTimeoutMs) || 30000);
    const readTimeout = Math.max(1000, Number(options.readTimeoutMs) || 300000);

    let dataPayload: unknown = undefined;
    if (options.body !== null && options.body !== undefined) {
      if (typeof options.body === 'string') {
        try {
          dataPayload = JSON.parse(options.body);
        } catch {
          dataPayload = options.body;
        }
      } else {
        dataPayload = options.body;
      }
    }

    const res = await new Promise<{ status?: number; data?: unknown; headers?: Record<string, string> }>(
      (resolve, reject) => {
        let settled = false;
        const cleanup = (): void => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
        };
        const onAbort = (): void => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(createAbortError());
        };
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(createTimeoutError(readTimeout, options.url));
        }, readTimeout);

        signal?.addEventListener('abort', onAbort, { once: true });

        Promise.resolve(
          httpPlugin.request({
            url: options.url,
            method: options.method ?? 'GET',
            headers: options.headers ?? {},
            data: dataPayload,
            connectTimeout,
            readTimeout,
            responseType: 'text'
          })
        ).then(
          result => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(result);
          },
          err => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
          }
        );
      }
    );

    const status = Number(res?.status) || 0;
    const text =
      typeof res?.data === 'string'
        ? res.data
        : res?.data === null || res?.data === undefined
        ? ''
        : JSON.stringify(res.data);

    return {
      ok: status >= 200 && status < 300,
      status,
      text,
      headers: headersToRecord(res?.headers)
    };
  }

  async request(options: TransportRequestOptions): Promise<TransportResponse> {
    if (options.signal?.aborted) throw createAbortError();
    if (this.isNative()) {
      return await this.nativeRequest(options);
    }

    const timeoutMs = Math.max(1000, Number(options.readTimeoutMs) || 180000);
    const ctrl = new AbortController();
    let timedOut = false;
    const onOuterAbort = (): void => ctrl.abort();
    options.signal?.addEventListener('abort', onOuterAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);

    try {
      const serializedBody =
        options.body === null || options.body === undefined
          ? undefined
          : typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body);

      const res = await fetch(options.url, {
        method: options.method ?? 'GET',
        headers: options.headers,
        body: serializedBody,
        signal: ctrl.signal
      });
      const text = await res.text();
      return {
        ok: res.ok,
        status: res.status,
        text,
        headers: headersToRecord(res.headers)
      };
    } catch (err) {
      if (options.signal?.aborted) throw createAbortError();
      if (timedOut) throw createTimeoutError(timeoutMs, options.url);
      throw err;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onOuterAbort);
    }
  }

  async requestStream(options: TransportStreamOptions): Promise<TransportStreamResult> {
    if (options.signal?.aborted) throw createAbortError();

    // Capacitor 原生通道不支持浏览器 ReadableStream，退回缓冲响应并触发单次 onChunk
    if (this.isNative()) {
      const buffered = await this.nativeRequest(options);
      if (buffered.text) {
        options.onChunk?.(buffered.text);
      }
      return { ...buffered, streamed: false };
    }

    const headTimeoutMs = Math.max(1000, Number(options.readTimeoutMs) || 180000);
    const idleTimeoutMs = Math.max(5000, Number(options.idleTimeoutMs) || 180000);
    const ctrl = new AbortController();
    let timedOut = false;
    const onOuterAbort = (): void => ctrl.abort();
    options.signal?.addEventListener('abort', onOuterAbort, { once: true });
    const headTimer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, headTimeoutMs);

    try {
      const serializedBody =
        options.body === null || options.body === undefined
          ? undefined
          : typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body);

      const res = await fetch(options.url, {
        method: options.method ?? 'POST',
        headers: options.headers,
        body: serializedBody,
        signal: ctrl.signal
      });
      clearTimeout(headTimer);

      const resHeaders = headersToRecord(res.headers);
      if (!res.ok || !res.body || typeof res.body.getReader !== 'function') {
        const text = await res.text();
        if (res.ok && text) {
          options.onChunk?.(text);
        }
        return {
          ok: res.ok,
          status: res.status,
          text,
          headers: resHeaders,
          streamed: false
        };
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let fullText = '';

      const readNext = (): Promise<ReadableStreamReadResult<Uint8Array>> =>
        new Promise((resolve, reject) => {
          if (options.signal?.aborted) {
            reject(createAbortError());
            return;
          }
          let settled = false;
          const cleanup = (): void => {
            clearTimeout(idleTimer);
            options.signal?.removeEventListener('abort', onStreamAbort);
          };
          const onStreamAbort = (): void => {
            if (settled) return;
            settled = true;
            cleanup();
            reader.cancel().catch(() => {});
            reject(createAbortError());
          };
          const idleTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            reader.cancel().catch(() => {});
            reject(createTimeoutError(idleTimeoutMs, options.url));
          }, idleTimeoutMs);

          options.signal?.addEventListener('abort', onStreamAbort, { once: true });
          reader.read().then(
            chunk => {
              if (settled) return;
              settled = true;
              cleanup();
              resolve(chunk);
            },
            err => {
              if (settled) return;
              settled = true;
              cleanup();
              reject(options.signal?.aborted ? createAbortError() : err);
            }
          );
        });

      try {
        while (true) {
          const { done, value } = await readNext();
          if (done) break;
          const piece = decoder.decode(value, { stream: true });
          if (piece) {
            fullText += piece;
            options.onChunk?.(piece);
          }
        }
        const tail = decoder.decode();
        if (tail) {
          fullText += tail;
          options.onChunk?.(tail);
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // 忽略释放锁异常
        }
      }

      return {
        ok: true,
        status: res.status,
        text: fullText,
        headers: resHeaders,
        streamed: true
      };
    } catch (err) {
      if (options.signal?.aborted) throw createAbortError();
      if (timedOut) throw createTimeoutError(headTimeoutMs, options.url);
      throw err;
    } finally {
      clearTimeout(headTimer);
      options.signal?.removeEventListener('abort', onOuterAbort);
    }
  }
}

/** 浏览器与 Capacitor 文件导出、ZIP 处理及防息屏唤醒锁适配器 */
export class BrowserFileAdapter implements IFileAdapter {
  private wakeLockSentinel: WakeLockSentinelLike | null = null;
  private wakeLockActive = false;
  private wakeLockVisHandler: (() => void) | null = null;

  async exportBlob(blob: Blob, fileName: string): Promise<void> {
    const safeFileName = String(fileName || 'export.txt').replace(/[\\/:*?"<>|]+/g, '_');

    if (isCapacitorNativeRuntime()) {
      const cap = getCapacitor();
      const fsPlugin = cap?.Plugins?.Filesystem;
      if (fsPlugin && typeof fsPlugin.writeFile === 'function') {
        const base64 = await blobToBase64Chunked(blob);
        let fileUri = '';
        try {
          await fsPlugin.writeFile({
            path: safeFileName,
            data: base64,
            directory: 'CACHE',
            recursive: true
          });
          const uriRes = await fsPlugin.getUri({ path: safeFileName, directory: 'CACHE' });
          fileUri = uriRes?.uri ?? '';
        } catch (cacheErr) {
          try {
            await fsPlugin.writeFile({
              path: safeFileName,
              data: base64,
              directory: 'DOCUMENTS',
              recursive: true
            });
            const docUriRes = await fsPlugin.getUri({ path: safeFileName, directory: 'DOCUMENTS' });
            fileUri = docUriRes?.uri ?? '';
          } catch (docErr) {
            const msg = docErr instanceof Error ? docErr.message : cacheErr instanceof Error ? cacheErr.message : '未知错误';
            throw new Error(`原生文件系统写入失败：${msg}`);
          }
        }

        const sharePlugin = cap?.Plugins?.Share;
        if (sharePlugin && typeof sharePlugin.share === 'function' && fileUri) {
          try {
            await sharePlugin.share({
              title: fileName,
              files: [fileUri],
              dialogTitle: fileName
            });
          } catch (shareErr) {
            const msg = String(shareErr instanceof Error ? shareErr.message : shareErr ?? '');
            if (!/cancel|dismiss|abort/i.test(msg)) {
              throw shareErr;
            }
          }
        }
        return;
      }
    }

    if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      throw new Error('当前环境不支持浏览器文件下载');
    }

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safeFileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  async exportText(content: string, fileName: string, mimeType = 'text/plain;charset=utf-8'): Promise<void> {
    const blob = new Blob([content], { type: mimeType });
    await this.exportBlob(blob, fileName);
  }

  async createZipBlob(entries: ZipEntryInput[]): Promise<Blob> {
    const ZipCtor = getHostGlobal().JSZip;
    if (!ZipCtor) {
      throw new Error('未检测到 JSZip 运行环境，无法生成 ZIP 压缩包 (JSZip unavailable)');
    }
    const zip = new ZipCtor();
    for (const entry of entries) {
      const cleanPath = String(entry.path || '').replace(/^\/+/, '');
      if (!cleanPath) continue;
      zip.file(cleanPath, entry.content);
    }
    return await zip.generateAsync({ type: 'blob' });
  }

  async readZipTextEntries(source: Blob | ArrayBuffer | Uint8Array): Promise<Array<{ path: string; content: string }>> {
    const ZipCtor = getHostGlobal().JSZip;
    if (!ZipCtor) {
      throw new Error('未检测到 JSZip 运行环境，无法解压 ZIP 文件 (JSZip unavailable)');
    }
    const zip = await ZipCtor.loadAsync(source);
    const out: Array<{ path: string; content: string }> = [];
    for (const rawPath of Object.keys(zip.files)) {
      const entry = zip.files[rawPath];
      if (!entry || entry.dir || rawPath.startsWith('__MACOSX/')) continue;
      const content = await entry.async('string');
      out.push({ path: rawPath, content });
    }
    return out;
  }

  async acquireWakeLock(): Promise<void> {
    this.wakeLockActive = true;
    const requestSentinel = async (): Promise<void> => {
      if (!this.wakeLockActive || typeof navigator === 'undefined') return;
      const wl = (navigator as unknown as WakeLockNavigatorLike).wakeLock;
      if (!wl || typeof wl.request !== 'function' || this.wakeLockSentinel) return;
      try {
        const sentinel = await wl.request('screen');
        if (!this.wakeLockActive) {
          await sentinel.release().catch(() => {});
          return;
        }
        this.wakeLockSentinel = sentinel;
        sentinel.addEventListener?.('release', () => {
          if (this.wakeLockSentinel === sentinel) {
            this.wakeLockSentinel = null;
          }
        });
      } catch {
        // 设备省电策略或权限限制时静默降级
      }
    };

    if (typeof document !== 'undefined' && !this.wakeLockVisHandler) {
      this.wakeLockVisHandler = () => {
        if (document.visibilityState === 'visible' && this.wakeLockActive && !this.wakeLockSentinel) {
          void requestSentinel();
        }
      };
      document.addEventListener('visibilitychange', this.wakeLockVisHandler);
    }

    await requestSentinel();
  }

  async releaseWakeLock(): Promise<void> {
    this.wakeLockActive = false;
    if (typeof document !== 'undefined' && this.wakeLockVisHandler) {
      try {
        document.removeEventListener('visibilitychange', this.wakeLockVisHandler);
      } catch {
        // 忽略移除监听异常
      }
      this.wakeLockVisHandler = null;
    }
    const sentinel = this.wakeLockSentinel;
    this.wakeLockSentinel = null;
    if (sentinel && typeof sentinel.release === 'function') {
      await sentinel.release().catch(() => {});
    }
  }
}

/* ----------------------------------------------------------------------------
 * 4. 纯内存 / 无头同构适配器实现（Node.js 20+ 与自动化测试）
 * ---------------------------------------------------------------------------- */

/** 纯内存持久化适配器（零 DOM / IndexedDB 依赖） */
export class MemoryStorageAdapter implements IStorageAdapter {
  private readonly kv = new Map<string, string>();
  private readonly namespaces = new Map<string, Map<string, unknown>>();

  getItem(key: string): string | null {
    return this.kv.has(key) ? (this.kv.get(key) ?? null) : null;
  }

  setItem(key: string, value: string): void {
    this.kv.set(key, String(value));
  }

  removeItem(key: string): void {
    this.kv.delete(key);
  }

  private getBucket(namespace: string): Map<string, unknown> {
    let bucket = this.namespaces.get(namespace);
    if (!bucket) {
      bucket = new Map<string, unknown>();
      this.namespaces.set(namespace, bucket);
    }
    return bucket;
  }

  async readRecord<T = unknown>(namespace: string, key: string): Promise<T | null> {
    const bucket = this.getBucket(namespace);
    return bucket.has(key) ? ((bucket.get(key) as T) ?? null) : null;
  }

  async writeRecord<T = unknown>(namespace: string, key: string, value: T): Promise<void> {
    this.getBucket(namespace).set(key, value);
  }

  async deleteRecord(namespace: string, key: string): Promise<void> {
    this.getBucket(namespace).delete(key);
  }

  async listRecords<T = unknown>(namespace: string): Promise<T[]> {
    return Array.from(this.getBucket(namespace).values()) as T[];
  }

  async clearNamespace(namespace: string): Promise<void> {
    this.getBucket(namespace).clear();
  }
}

/** 纯标准 Fetch 同构通信适配器（适用于 Node.js 20+ 与云端运行时） */
export class FetchTransportAdapter implements ITransportAdapter {
  isNative(): boolean {
    return false;
  }

  isOnline(): boolean {
    return true;
  }

  async waitForOnline(signal: AbortSignal | null = null): Promise<boolean> {
    if (signal?.aborted) throw createAbortError();
    return true;
  }

  async request(options: TransportRequestOptions): Promise<TransportResponse> {
    if (options.signal?.aborted) throw createAbortError();
    const timeoutMs = Math.max(1000, Number(options.readTimeoutMs) || 180000);
    const ctrl = new AbortController();
    let timedOut = false;
    const onOuterAbort = (): void => ctrl.abort();
    options.signal?.addEventListener('abort', onOuterAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);

    try {
      const serializedBody =
        options.body === null || options.body === undefined
          ? undefined
          : typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body);

      const res = await fetch(options.url, {
        method: options.method ?? 'GET',
        headers: options.headers,
        body: serializedBody,
        signal: ctrl.signal
      });
      const text = await res.text();
      return {
        ok: res.ok,
        status: res.status,
        text,
        headers: headersToRecord(res.headers)
      };
    } catch (err) {
      if (options.signal?.aborted) throw createAbortError();
      if (timedOut) throw createTimeoutError(timeoutMs, options.url);
      throw err;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onOuterAbort);
    }
  }

  async requestStream(options: TransportStreamOptions): Promise<TransportStreamResult> {
    const res = await this.request(options);
    if (res.ok && res.text) {
      options.onChunk?.(res.text);
    }
    return { ...res, streamed: false };
  }
}

/** 无头空操作文件适配器（记录导出历史，支持无 DOM 仿真单测） */
export class NoopFileAdapter implements IFileAdapter {
  public readonly exportedFiles: Array<{ fileName: string; size: number; mimeType: string }> = [];

  async exportBlob(blob: Blob, fileName: string): Promise<void> {
    this.exportedFiles.push({
      fileName: String(fileName || 'export.bin'),
      size: blob.size,
      mimeType: blob.type || 'application/octet-stream'
    });
  }

  async exportText(content: string, fileName: string, mimeType = 'text/plain;charset=utf-8'): Promise<void> {
    const blob = new Blob([content], { type: mimeType });
    await this.exportBlob(blob, fileName);
  }

  async createZipBlob(entries: ZipEntryInput[]): Promise<Blob> {
    const ZipCtor = getHostGlobal().JSZip;
    if (!ZipCtor) {
      const manifest = JSON.stringify(entries.map(e => ({ path: e.path })));
      return new Blob([manifest], { type: 'application/json' });
    }
    const zip = new ZipCtor();
    for (const entry of entries) {
      const cleanPath = String(entry.path || '').replace(/^\/+/, '');
      if (cleanPath) zip.file(cleanPath, entry.content);
    }
    return await zip.generateAsync({ type: 'blob' });
  }

  async readZipTextEntries(source: Blob | ArrayBuffer | Uint8Array): Promise<Array<{ path: string; content: string }>> {
    const ZipCtor = getHostGlobal().JSZip;
    if (!ZipCtor) {
      throw new Error('NoopFileAdapter: JSZip unavailable in headless runtime');
    }
    const zip = await ZipCtor.loadAsync(source);
    const out: Array<{ path: string; content: string }> = [];
    for (const rawPath of Object.keys(zip.files)) {
      const entry = zip.files[rawPath];
      if (!entry || entry.dir || rawPath.startsWith('__MACOSX/')) continue;
      out.push({ path: rawPath, content: await entry.async('string') });
    }
    return out;
  }

  async acquireWakeLock(): Promise<void> {
    // 无头环境下无需屏幕唤醒锁
  }

  async releaseWakeLock(): Promise<void> {
    // 无头环境下无需释放唤醒锁
  }
}

/* ----------------------------------------------------------------------------
 * 4.5 Tauri v2 桌面端与安卓端原生适配器实现（按需动态导入插件）
 * ---------------------------------------------------------------------------- */

interface TauriSqlDatabaseLike {
  execute(query: string, bindValues?: unknown[]): Promise<unknown>;
  select<T>(query: string, bindValues?: unknown[]): Promise<T>;
}

interface TauriSqlModuleLike {
  default: {
    load(path: string): Promise<TauriSqlDatabaseLike>;
  };
}

interface TauriHttpModuleLike {
  fetch(
    input: string,
    init?: RequestInit & { connectTimeout?: number }
  ): Promise<Response>;
}

interface TauriDialogModuleLike {
  save(options?: { defaultPath?: string }): Promise<string | null>;
}

interface TauriFsModuleLike {
  writeFile(
    path: string,
    data: Uint8Array,
    options?: { baseDir?: number }
  ): Promise<void>;
  BaseDirectory: {
    Download: number;
    Document: number;
  };
}

function loadOptionalModule<T>(specifier: string): Promise<T> {
  return import(/* @vite-ignore */ specifier) as Promise<T>;
}

/** Tauri v2 SQLite 持久化适配器（同步 KV 写穿缓存 + 首次自动迁移旧 IndexedDB/localStorage） */
export class TauriStorageAdapter implements IStorageAdapter {
  private static readonly MIGRATION_MARKER_KEY = '__worker_ant_migrated_idb_v1';

  private readonly dbUrl: string;
  private readonly fallback = new BrowserStorageAdapter();
  private readonly kvCache = new Map<string, string>();
  private dbPromise: Promise<TauriSqlDatabaseLike | null> | null = null;

  constructor(dbUrl = 'sqlite:worker_ant_swarm.db') {
    this.dbUrl = dbUrl;
    if (isTauriRuntime()) {
      void this.ready().catch(() => {});
    }
  }

  private getDb(): Promise<TauriSqlDatabaseLike | null> {
    if (!this.dbPromise) {
      this.dbPromise = this.initDatabase();
    }
    return this.dbPromise;
  }

  private async initDatabase(): Promise<TauriSqlDatabaseLike | null> {
    if (!isTauriRuntime()) {
      return null;
    }
    try {
      const sqlMod = await loadOptionalModule<TauriSqlModuleLike>('@tauri-apps/plugin-sql');
      const db = await sqlMod.default.load(this.dbUrl);

      await db.execute('PRAGMA journal_mode = WAL;');
      await db.execute('PRAGMA busy_timeout = 5000;');
      await db.execute(
        'CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);'
      );
      await db.execute(
        'CREATE TABLE IF NOT EXISTS records (namespace TEXT NOT NULL, record_key TEXT NOT NULL, value_json TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (namespace, record_key));'
      );

      await this.migrateLegacyStorageIfNeeded(db);

      const kvRows = await db.select<Array<{ key: string; value: string }>>('SELECT key, value FROM kv_store');
      for (const row of kvRows) {
        if (!row || !row.key || row.key === TauriStorageAdapter.MIGRATION_MARKER_KEY) continue;
        this.kvCache.set(row.key, row.value);
        this.fallback.setItem(row.key, row.value);
      }

      return db;
    } catch {
      return null;
    }
  }

  private async migrateLegacyStorageIfNeeded(db: TauriSqlDatabaseLike): Promise<void> {
    const markerRows = await db.select<Array<{ value: string }>>(
      'SELECT value FROM kv_store WHERE key = $1',
      [TauriStorageAdapter.MIGRATION_MARKER_KEY]
    );
    if (markerRows.length > 0) {
      return;
    }

    const now = Date.now();
    if (typeof localStorage !== 'undefined') {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k || (!k.startsWith('worker_ant_') && k !== 'worker_ant_swarm_pool_v1')) continue;
          const v = localStorage.getItem(k);
          if (v === null) continue;
          await db.execute(
            'INSERT INTO kv_store (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
            [k, v, now]
          );
        }
      } catch {
        // 忽略受限存储遍历异常
      }
    }

    const upsertRecord = async (namespace: string, recordKey: string, value: unknown): Promise<void> => {
      if (value === null || value === undefined) return;
      await db.execute(
        'INSERT INTO records (namespace, record_key, value_json, updated_at) VALUES ($1, $2, $3, $4) ON CONFLICT(namespace, record_key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
        [namespace, recordKey, JSON.stringify(value), now]
      );
    };

    try {
      const latestCheckpoint = await this.fallback.readRecord('checkpoints', 'latest');
      if (latestCheckpoint !== null) {
        await upsertRecord('checkpoints', 'latest', latestCheckpoint);
      }
    } catch {
      // 忽略单命名空间迁移异常
    }

    try {
      const skills = await this.fallback.listRecords<{ id?: string }>('skills');
      for (const item of skills) {
        if (item && typeof item.id === 'string' && item.id) {
          await upsertRecord('skills', item.id, item);
        }
      }
    } catch {
      // 忽略单命名空间迁移异常
    }

    try {
      const bricks = await this.fallback.listRecords<{ id?: string }>('bricks');
      for (const item of bricks) {
        if (item && typeof item.id === 'string' && item.id) {
          await upsertRecord('bricks', item.id, item);
        }
      }
    } catch {
      // 忽略单命名空间迁移异常
    }

    try {
      const memoryProfile = await this.fallback.readRecord('memory', 'profile');
      if (memoryProfile !== null) {
        await upsertRecord('memory', 'profile', memoryProfile);
      }
    } catch {
      // 忽略单命名空间迁移异常
    }

    await db.execute(
      'INSERT INTO kv_store (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      [TauriStorageAdapter.MIGRATION_MARKER_KEY, '1', now]
    );
  }

  async ready(): Promise<void> {
    await this.getDb();
  }

  getItem(key: string): string | null {
    if (this.kvCache.has(key)) {
      return this.kvCache.get(key) ?? null;
    }
    return this.fallback.getItem(key);
  }

  setItem(key: string, value: string): void {
    const strVal = String(value);
    this.kvCache.set(key, strVal);
    this.fallback.setItem(key, strVal);
    void this.getDb()
      .then(db => {
        if (!db) return;
        return db.execute(
          'INSERT INTO kv_store (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
          [key, strVal, Date.now()]
        );
      })
      .catch(() => {});
  }

  removeItem(key: string): void {
    this.kvCache.delete(key);
    this.fallback.removeItem(key);
    void this.getDb()
      .then(db => {
        if (!db) return;
        return db.execute('DELETE FROM kv_store WHERE key = $1', [key]);
      })
      .catch(() => {});
  }

  async readRecord<T = unknown>(namespace: string, key: string): Promise<T | null> {
    const db = await this.getDb();
    if (!db) {
      return await this.fallback.readRecord<T>(namespace, key);
    }
    try {
      const rows = await db.select<Array<{ value_json: string }>>(
        'SELECT value_json FROM records WHERE namespace = $1 AND record_key = $2',
        [namespace, key]
      );
      if (rows.length === 0) return null;
      return JSON.parse(rows[0].value_json) as T;
    } catch {
      return await this.fallback.readRecord<T>(namespace, key);
    }
  }

  async writeRecord<T = unknown>(namespace: string, key: string, value: T): Promise<void> {
    const db = await this.getDb();
    if (!db) {
      await this.fallback.writeRecord(namespace, key, value);
      return;
    }
    try {
      await db.execute(
        'INSERT INTO records (namespace, record_key, value_json, updated_at) VALUES ($1, $2, $3, $4) ON CONFLICT(namespace, record_key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
        [namespace, key, JSON.stringify(value), Date.now()]
      );
    } catch {
      await this.fallback.writeRecord(namespace, key, value);
    }
  }

  async deleteRecord(namespace: string, key: string): Promise<void> {
    const db = await this.getDb();
    if (!db) {
      await this.fallback.deleteRecord(namespace, key);
      return;
    }
    try {
      await db.execute('DELETE FROM records WHERE namespace = $1 AND record_key = $2', [namespace, key]);
    } catch {
      await this.fallback.deleteRecord(namespace, key);
    }
  }

  async listRecords<T = unknown>(namespace: string): Promise<T[]> {
    const db = await this.getDb();
    if (!db) {
      return await this.fallback.listRecords<T>(namespace);
    }
    try {
      const rows = await db.select<Array<{ value_json: string }>>(
        'SELECT value_json FROM records WHERE namespace = $1 ORDER BY updated_at DESC',
        [namespace]
      );
      const out: T[] = [];
      for (const row of rows) {
        try {
          out.push(JSON.parse(row.value_json) as T);
        } catch {
          // 跳过损坏的单条 JSON 记录
        }
      }
      return out;
    } catch {
      return await this.fallback.listRecords<T>(namespace);
    }
  }

  async clearNamespace(namespace: string): Promise<void> {
    const db = await this.getDb();
    if (!db) {
      await this.fallback.clearNamespace(namespace);
      return;
    }
    try {
      await db.execute('DELETE FROM records WHERE namespace = $1', [namespace]);
    } catch {
      await this.fallback.clearNamespace(namespace);
    }
  }
}

/** Tauri v2 原生 HTTP 通信适配器（免 CORS，支持本机 127.0.0.1 与流式读取） */
export class TauriTransportAdapter implements ITransportAdapter {
  private readonly browserFallback = new BrowserTransportAdapter();

  isNative(): boolean {
    return isTauriRuntime();
  }

  isOnline(): boolean {
    return this.browserFallback.isOnline();
  }

  waitForOnline(signal: AbortSignal | null = null, maxWaitMs = 180000): Promise<boolean> {
    return this.browserFallback.waitForOnline(signal, maxWaitMs);
  }

  async request(options: TransportRequestOptions): Promise<TransportResponse> {
    if (options.signal?.aborted) throw createAbortError();
    if (!isTauriRuntime()) {
      return await this.browserFallback.request(options);
    }

    let tauriFetch: TauriHttpModuleLike['fetch'];
    try {
      const httpMod = await loadOptionalModule<TauriHttpModuleLike>('@tauri-apps/plugin-http');
      tauriFetch = httpMod.fetch;
    } catch {
      return await this.browserFallback.request(options);
    }

    const connectTimeout = Math.max(1000, Number(options.connectTimeoutMs) || 30000);
    const timeoutMs = Math.max(1000, Number(options.readTimeoutMs) || 180000);
    const ctrl = new AbortController();
    let timedOut = false;
    const onOuterAbort = (): void => ctrl.abort();
    options.signal?.addEventListener('abort', onOuterAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);

    try {
      const serializedBody =
        options.body === null || options.body === undefined
          ? undefined
          : typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body);

      const res = await tauriFetch(options.url, {
        method: options.method ?? 'GET',
        headers: options.headers,
        body: serializedBody,
        signal: ctrl.signal,
        connectTimeout
      });
      const text = await res.text();
      return {
        ok: res.ok,
        status: res.status,
        text,
        headers: headersToRecord(res.headers)
      };
    } catch (err) {
      if (options.signal?.aborted) throw createAbortError();
      if (timedOut) throw createTimeoutError(timeoutMs, options.url);
      throw err;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onOuterAbort);
    }
  }

  async requestStream(options: TransportStreamOptions): Promise<TransportStreamResult> {
    if (options.signal?.aborted) throw createAbortError();
    if (!isTauriRuntime()) {
      return await this.browserFallback.requestStream(options);
    }

    let tauriFetch: TauriHttpModuleLike['fetch'];
    try {
      const httpMod = await loadOptionalModule<TauriHttpModuleLike>('@tauri-apps/plugin-http');
      tauriFetch = httpMod.fetch;
    } catch {
      return await this.browserFallback.requestStream(options);
    }

    const connectTimeout = Math.max(1000, Number(options.connectTimeoutMs) || 30000);
    const headTimeoutMs = Math.max(1000, Number(options.readTimeoutMs) || 180000);
    const idleTimeoutMs = Math.max(5000, Number(options.idleTimeoutMs) || 180000);
    const ctrl = new AbortController();
    let timedOut = false;
    const onOuterAbort = (): void => ctrl.abort();
    options.signal?.addEventListener('abort', onOuterAbort, { once: true });
    const headTimer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, headTimeoutMs);

    try {
      const serializedBody =
        options.body === null || options.body === undefined
          ? undefined
          : typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body);

      const res = await tauriFetch(options.url, {
        method: options.method ?? 'POST',
        headers: options.headers,
        body: serializedBody,
        signal: ctrl.signal,
        connectTimeout
      });
      clearTimeout(headTimer);

      const resHeaders = headersToRecord(res.headers);
      if (!res.ok || !res.body || typeof res.body.getReader !== 'function') {
        const text = await res.text();
        if (res.ok && text) {
          options.onChunk?.(text);
        }
        return {
          ok: res.ok,
          status: res.status,
          text,
          headers: resHeaders,
          streamed: false
        };
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let fullText = '';

      const readNext = (): Promise<ReadableStreamReadResult<Uint8Array>> =>
        new Promise((resolve, reject) => {
          if (options.signal?.aborted) {
            reject(createAbortError());
            return;
          }
          let settled = false;
          const cleanup = (): void => {
            clearTimeout(idleTimer);
            options.signal?.removeEventListener('abort', onStreamAbort);
          };
          const onStreamAbort = (): void => {
            if (settled) return;
            settled = true;
            cleanup();
            reader.cancel().catch(() => {});
            reject(createAbortError());
          };
          const idleTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            reader.cancel().catch(() => {});
            reject(createTimeoutError(idleTimeoutMs, options.url));
          }, idleTimeoutMs);

          options.signal?.addEventListener('abort', onStreamAbort, { once: true });
          reader.read().then(
            chunk => {
              if (settled) return;
              settled = true;
              cleanup();
              resolve(chunk);
            },
            err => {
              if (settled) return;
              settled = true;
              cleanup();
              reject(options.signal?.aborted ? createAbortError() : err);
            }
          );
        });

      try {
        while (true) {
          const { done, value } = await readNext();
          if (done) break;
          const piece = decoder.decode(value, { stream: true });
          if (piece) {
            fullText += piece;
            options.onChunk?.(piece);
          }
        }
        const tail = decoder.decode();
        if (tail) {
          fullText += tail;
          options.onChunk?.(tail);
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // 忽略释放锁异常
        }
      }

      return {
        ok: true,
        status: res.status,
        text: fullText,
        headers: resHeaders,
        streamed: true
      };
    } catch (err) {
      if (options.signal?.aborted) throw createAbortError();
      if (timedOut) throw createTimeoutError(headTimeoutMs, options.url);
      throw err;
    } finally {
      clearTimeout(headTimer);
      options.signal?.removeEventListener('abort', onOuterAbort);
    }
  }
}

/** Tauri v2 桌面端与安卓端文件适配器（桌面另存对话框 / 安卓 Download 目录 + 浏览器回退） */
export class TauriFileAdapter implements IFileAdapter {
  private readonly browserFallback = new BrowserFileAdapter();

  async exportBlob(blob: Blob, fileName: string): Promise<void> {
    const safeFileName = String(fileName || 'export.txt').replace(/[\\/:*?"<>|]+/g, '_');
    const platform = detectRuntimePlatform();

    if (platform === 'tauri-desktop') {
      try {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const [dialogMod, fsMod] = await Promise.all([
          loadOptionalModule<TauriDialogModuleLike>('@tauri-apps/plugin-dialog'),
          loadOptionalModule<TauriFsModuleLike>('@tauri-apps/plugin-fs')
        ]);
        const targetPath = await dialogMod.save({ defaultPath: safeFileName });
        if (!targetPath) return;
        await fsMod.writeFile(targetPath, bytes);
        return;
      } catch {
        // 插件不可用时回退浏览器下载
      }
    } else if (platform === 'tauri-android') {
      try {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const fsMod = await loadOptionalModule<TauriFsModuleLike>('@tauri-apps/plugin-fs');
        try {
          await fsMod.writeFile(safeFileName, bytes, { baseDir: fsMod.BaseDirectory.Download });
          return;
        } catch {
          await fsMod.writeFile(safeFileName, bytes, { baseDir: fsMod.BaseDirectory.Document });
          return;
        }
      } catch {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
          try {
            const shareFile = new File([blob], safeFileName, {
              type: blob.type || 'application/octet-stream'
            });
            await navigator.share({ title: safeFileName, files: [shareFile] });
            return;
          } catch (shareErr) {
            const msg = String(shareErr instanceof Error ? shareErr.message : shareErr ?? '');
            if (/cancel|dismiss|abort/i.test(msg)) return;
          }
        }
      }
    }

    await this.browserFallback.exportBlob(blob, safeFileName);
  }

  async exportText(content: string, fileName: string, mimeType = 'text/plain;charset=utf-8'): Promise<void> {
    const blob = new Blob([content], { type: mimeType });
    await this.exportBlob(blob, fileName);
  }

  createZipBlob(entries: ZipEntryInput[]): Promise<Blob> {
    return this.browserFallback.createZipBlob(entries);
  }

  readZipTextEntries(source: Blob | ArrayBuffer | Uint8Array): Promise<Array<{ path: string; content: string }>> {
    return this.browserFallback.readZipTextEntries(source);
  }

  acquireWakeLock(): Promise<void> {
    return this.browserFallback.acquireWakeLock();
  }

  releaseWakeLock(): Promise<void> {
    return this.browserFallback.releaseWakeLock();
  }
}

/* ----------------------------------------------------------------------------
 * 5. 运行时适配器工厂函数
 * ---------------------------------------------------------------------------- */

/** 创建默认浏览器 / Capacitor 运行时适配器组合 */
export function createBrowserAdapters(overrides: Partial<RuntimeAdapters> = {}): RuntimeAdapters {
  const transport = overrides.transport ?? new BrowserTransportAdapter();
  return {
    storage: overrides.storage ?? new BrowserStorageAdapter(),
    transport,
    files: overrides.files ?? new BrowserFileAdapter(),
    cloud: overrides.cloud ?? new CloudBridgeAdapter(transport),
    platform: overrides.platform ?? detectRuntimePlatform()
  };
}

/** 创建 Tauri v2 桌面端与安卓端原生运行时适配器组合 */
export function createTauriAdapters(overrides: Partial<RuntimeAdapters> = {}): RuntimeAdapters {
  const transport = overrides.transport ?? new TauriTransportAdapter();
  return {
    storage: overrides.storage ?? new TauriStorageAdapter(),
    transport,
    files: overrides.files ?? new TauriFileAdapter(),
    cloud: overrides.cloud ?? new CloudBridgeAdapter(transport),
    platform: overrides.platform ?? detectRuntimePlatform()
  };
}

/** 创建纯内存 / 无头同构运行时适配器组合（Node.js 20+ 与单测） */
export function createHeadlessAdapters(overrides: Partial<RuntimeAdapters> = {}): RuntimeAdapters {
  const transport = overrides.transport ?? new FetchTransportAdapter();
  return {
    storage: overrides.storage ?? new MemoryStorageAdapter(),
    transport,
    files: overrides.files ?? new NoopFileAdapter(),
    cloud: overrides.cloud ?? new CloudBridgeAdapter(transport),
    platform: overrides.platform ?? 'headless'
  };
}

/** 按当前运行环境自动选择最优适配器组合 */
export function createRuntimeAdapters(overrides: Partial<RuntimeAdapters> = {}): RuntimeAdapters {
  if (typeof window === 'undefined') {
    return createHeadlessAdapters(overrides);
  }
  if (isTauriRuntime()) {
    return createTauriAdapters(overrides);
  }
  return createBrowserAdapters(overrides);
}
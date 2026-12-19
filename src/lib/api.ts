import type {
  AiCoreStatus,
  BenchmarkCatalogTask,
  BenchmarkSuiteRunResult,
  ChatMode,
  GamePlan,
  GeneratedScriptResult,
  PendingRustudioCall,
  ProjectGenre,
  PublicAutonomousRun,
  PublicRustudioStatus,
  ReferenceModelComparison,
  RustudioTool,
  RustudioToolTraceItem,
  ScriptCategory,
  ScriptClassName,
  StoreItem,
  UiBuildResult,
  UiType,
  UpdateCheckResult,
  VisionReport,
} from '../types';

async function postJson<T>(
  url: string,
  body: unknown,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(extraHeaders || {}) },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg =
      typeof data.lastError === 'string' && data.lastError
        ? data.lastError
        : typeof data.error === 'string' && data.error
        ? data.error
        : `Erro HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export async function apiHealth(): Promise<{ ok: boolean; geminiConfigured: boolean }> {
  const res = await fetch('/api/health');
  return res.json();
}

export interface ApiChatResponse {
  status?: 'completed' | 'awaiting_approval';
  approvalId?: string;
  reply: string;
  pendingCalls?: PendingRustudioCall[];
  toolTrace?: RustudioToolTraceItem[];
}

export async function apiChat(
  payload: {
    mode: ChatMode;
    message: string;
    projectName?: string;
    projectGenre?: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    memories?: Array<{ title: string; category: string; content: string }>;
  },
  rustudioSessionToken?: string | null,
): Promise<ApiChatResponse> {
  const headers: Record<string, string> = {};
  if (rustudioSessionToken) headers['X-Rustudio-Session'] = rustudioSessionToken;
  return postJson('/api/ai/chat', payload, Object.keys(headers).length ? headers : undefined);
}

export async function apiApproveRustudioAi(
  rustudioSessionToken: string,
  payload: { approvalId: string; decision: 'approve' | 'deny' },
): Promise<ApiChatResponse> {
  return postJson('/api/ai/rustudio-approve', payload, {
    'X-Rustudio-Session': rustudioSessionToken,
  });
}

export async function apiGamePlan(payload: {
  prompt: string;
  genre?: ProjectGenre;
}): Promise<{ plan: GamePlan }> {
  return postJson('/api/ai/game-plan', payload);
}

export async function apiGenerateScript(payload: {
  prompt: string;
  category: ScriptCategory;
  className?: ScriptClassName;
  projectName?: string;
}): Promise<{ script: GeneratedScriptResult }> {
  return postJson('/api/ai/script', payload);
}

export async function apiBuildUi(payload: {
  uiType: UiType;
  theme: string;
  prompt: string;
}): Promise<{ ui: UiBuildResult }> {
  return postJson('/api/ai/ui-builder', payload);
}

export async function apiAnalyzeVision(payload: {
  imageBase64: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  goal: string;
  mode: 'inspect' | 'ui_audit' | 'test_compare';
}): Promise<{ report: VisionReport }> {
  return postJson('/api/ai/vision', payload);
}

export async function apiRunTool(payload: {
  tool:
    | 'description'
    | 'idea'
    | 'fixer'
    | 'gamepass'
    | 'update'
    | 'teacher'
    | 'store_audit'
    | 'test_diagnose';
  prompt: string;
  projectName?: string;
}): Promise<{ result: string }> {
  return postJson('/api/ai/tool', payload);
}

export interface ImageAttemptInfo {
  provider: string;
  providerLabel: string;
  model: string;
  ok: boolean;
  status?: number;
  reason?: string;
}

export interface ImageGenerateResponse {
  imageUrl: string;
  mimeType: string;
  aspectRatio: string;
  width: number;
  height: number;
  provider: string;
  providerLabel: string;
  model: string;
  freeTier: boolean;
  note?: string;
  attempts: ImageAttemptInfo[];
}

export interface ImageProviderAvailability {
  preference: 'free' | 'gemini';
  alwaysFreePolicy: true;
  providers: Array<{
    id: string;
    label: string;
    available: boolean;
    freeTier: boolean;
    detail: string;
  }>;
}

export class ImageGenerationApiError extends Error {
  code?: string;
  retryAfterSeconds?: number;
  attempts: ImageAttemptInfo[];

  constructor(
    message: string,
    opts?: { code?: string; retryAfterSeconds?: number; attempts?: ImageAttemptInfo[] },
  ) {
    super(message);
    this.name = 'ImageGenerationApiError';
    this.code = opts?.code;
    this.retryAfterSeconds = opts?.retryAfterSeconds;
    this.attempts = opts?.attempts || [];
  }
}

export async function apiGetImageStatus(): Promise<ImageProviderAvailability> {
  const res = await fetch('/api/ai/image/status');
  const data = (await res.json().catch(() => ({}))) as ImageProviderAvailability;
  if (!res.ok) {
    throw new Error('Não foi possível verificar os motores de imagem.');
  }
  return data;
}

export async function apiGenerateImage(payload: {
  prompt: string;
  kind: 'thumbnail' | 'icon';
  style: string;
}): Promise<ImageGenerateResponse> {
  const res = await fetch('/api/ai/image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ImageGenerateResponse> & {
    error?: string;
    code?: string;
    retryAfterSeconds?: number;
    attempts?: ImageAttemptInfo[];
  };
  if (!res.ok) {
    throw new ImageGenerationApiError(data.error || `Erro ao gerar imagem (HTTP ${res.status}).`, {
      code: data.code,
      retryAfterSeconds: data.retryAfterSeconds,
      attempts: data.attempts,
    });
  }
  return data as ImageGenerateResponse;
}

export async function apiSearchCreatorStore(
  query: string,
  category: string,
): Promise<{ items: StoreItem[]; error?: string }> {
  const url = `/api/creator-store/search?q=${encodeURIComponent(query)}&category=${encodeURIComponent(category)}`;
  const res = await fetch(url);
  const data = (await res.json().catch(() => ({}))) as { items?: StoreItem[]; error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Falha ao consultar Creator Store (HTTP ${res.status})`);
  }
  return { items: data.items || [] };
}

export async function apiCheckUpdates(repo?: string): Promise<UpdateCheckResult> {
  const query = repo ? `?repo=${encodeURIComponent(repo.trim())}` : '';
  const res = await fetch(`/api/updates/check${query}`);
  const data = (await res.json().catch(() => ({}))) as UpdateCheckResult & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Erro ao consultar atualizações (HTTP ${res.status})`);
  }
  return data;
}

// ---------- Direct JSON-Configured Rustudio MCP API ----------

export async function apiCreateRustudioSession(): Promise<{ sessionToken: string }> {
  return postJson('/api/rustudio/session', {});
}

export async function apiGetRustudioStatus(sessionToken: string): Promise<PublicRustudioStatus> {
  const res = await fetch('/api/rustudio/status', {
    headers: { 'X-Rustudio-Session': sessionToken },
  });
  const data = (await res.json().catch(() => ({}))) as PublicRustudioStatus & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Sessão Rustudio expirada (HTTP ${res.status}).`);
  }
  return data;
}

export async function apiConnectRustudio(
  sessionToken: string,
  configJson: string,
): Promise<PublicRustudioStatus> {
  const res = await fetch('/api/rustudio/connect', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Rustudio-Session': sessionToken,
    },
    body: JSON.stringify({ configJson }),
  });
  const data = (await res.json().catch(() => ({}))) as PublicRustudioStatus & { error?: string };
  if (!res.ok) {
    if (data && typeof data.status === 'string') {
      return data;
    }
    throw new Error(data.error || `Falha ao conectar ao Rustudio (HTTP ${res.status}).`);
  }
  return data;
}

export async function apiReconnectRustudio(sessionToken: string): Promise<PublicRustudioStatus> {
  const res = await fetch('/api/rustudio/reconnect', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Rustudio-Session': sessionToken,
    },
    body: JSON.stringify({}),
  });
  const data = (await res.json().catch(() => ({}))) as PublicRustudioStatus & { error?: string };
  if (!res.ok) {
    if (data && typeof data.status === 'string') {
      return data;
    }
    throw new Error(data.error || `Falha ao reconectar ao Rustudio (HTTP ${res.status}).`);
  }
  return data;
}

export async function apiDisconnectRustudio(sessionToken: string): Promise<PublicRustudioStatus> {
  return postJson('/api/rustudio/disconnect', {}, { 'X-Rustudio-Session': sessionToken });
}

export async function apiCallRustudioTool(
  sessionToken: string,
  payload: { toolName: string; arguments: Record<string, unknown>; approved?: boolean },
): Promise<{
  ok: boolean;
  requiresApproval?: boolean;
  tool?: RustudioTool;
  result?: unknown;
  error?: string;
  durationMs: number;
}> {
  return postJson('/api/rustudio/call', payload, { 'X-Rustudio-Session': sessionToken });
}

export async function apiCaptureRustudioScreen(sessionToken: string): Promise<{
  ok: boolean;
  supported: boolean;
  toolName?: string;
  imageDataUrl?: string;
  rawText?: string;
  error?: string;
  durationMs: number;
}> {
  return postJson('/api/rustudio/capture-screen', {}, { 'X-Rustudio-Session': sessionToken });
}

// ---------- Autonomous Game Builder Agent API ----------

export async function apiStartAutonomousRun(
  sessionToken: string,
  payload: {
    prompt: string;
    projectName?: string;
    projectGenre?: string;
    memories?: Array<{ title: string; category: string; content: string }>;
    initialScreenshot?: {
      imageBase64: string;
      mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
      note?: string;
    };
  },
): Promise<PublicAutonomousRun> {
  return postJson('/api/agent/start', payload, { 'X-Rustudio-Session': sessionToken });
}

export function subscribeAutonomousRunStream(
  sessionToken: string,
  runId: string,
  onUpdate: (snapshot: PublicAutonomousRun) => void,
  onError?: (err: Error) => void,
): () => void {
  const controller = new AbortController();

  void (async () => {
    try {
      const res = await fetch(`/api/agent/stream/${encodeURIComponent(runId)}`, {
        headers: {
          Accept: 'text/event-stream',
          'X-Rustudio-Session': sessionToken,
        },
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        throw new Error(`Falha ao abrir stream ao vivo (HTTP ${res.status}).`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const chunk of events) {
          for (const line of chunk.split(/\r?\n/)) {
            if (!line.startsWith('data:')) continue;
            const raw = line.slice(5).trim();
            if (!raw) continue;
            try {
              onUpdate(JSON.parse(raw) as PublicAutonomousRun);
            } catch {
              // ignore malformed keepalive chunk
            }
          }
        }
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      onError?.(err instanceof Error ? err : new Error('Conexão de progresso interrompida.'));
    }
  })();

  return () => controller.abort();
}

export async function apiPauseAutonomousRun(
  sessionToken: string,
  runId: string,
): Promise<PublicAutonomousRun> {
  return postJson(`/api/agent/${encodeURIComponent(runId)}/pause`, {}, {
    'X-Rustudio-Session': sessionToken,
  });
}

export async function apiResumeAutonomousRun(
  sessionToken: string,
  runId: string,
): Promise<PublicAutonomousRun> {
  return postJson(`/api/agent/${encodeURIComponent(runId)}/resume`, {}, {
    'X-Rustudio-Session': sessionToken,
  });
}

export async function apiCancelAutonomousRun(
  sessionToken: string,
  runId: string,
): Promise<PublicAutonomousRun> {
  return postJson(`/api/agent/${encodeURIComponent(runId)}/cancel`, {}, {
    'X-Rustudio-Session': sessionToken,
  });
}

export async function apiApproveAutonomousRun(
  sessionToken: string,
  runId: string,
  payload: { approvalId: string; decision: 'approve' | 'deny' },
): Promise<PublicAutonomousRun> {
  return postJson(`/api/agent/${encodeURIComponent(runId)}/approve`, payload, {
    'X-Rustudio-Session': sessionToken,
  });
}

export async function apiUploadAutonomousScreenshot(
  sessionToken: string,
  runId: string,
  payload: {
    imageBase64: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    note?: string;
  },
): Promise<PublicAutonomousRun> {
  return postJson(`/api/agent/${encodeURIComponent(runId)}/screenshot`, payload, {
    'X-Rustudio-Session': sessionToken,
  });
}

// ---------- Sovereign AI Core, Benchmarks & Dataset Export ----------

export async function apiGetAiCoreStatus(): Promise<AiCoreStatus> {
  const res = await fetch('/api/ai-core/status');
  const data = (await res.json().catch(() => ({}))) as AiCoreStatus & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Falha ao consultar Núcleo IA (HTTP ${res.status}).`);
  }
  return data;
}

export async function apiGetBenchmarkCatalog(): Promise<{
  tasks: BenchmarkCatalogTask[];
  referenceModels: ReferenceModelComparison[];
  categoryLabels: Record<string, string>;
}> {
  const res = await fetch('/api/benchmarks/catalog');
  const data = (await res.json().catch(() => ({}))) as {
    tasks?: BenchmarkCatalogTask[];
    referenceModels?: ReferenceModelComparison[];
    categoryLabels?: Record<string, string>;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Falha ao carregar catálogo de benchmarks (HTTP ${res.status}).`);
  }
  return {
    tasks: data.tasks || [],
    referenceModels: data.referenceModels || [],
    categoryLabels: data.categoryLabels || {},
  };
}

export async function apiRunBenchmarks(payload: {
  taskIds?: string[];
  versionTag?: string;
  memories?: Array<{ title: string; category: string; content: string }>;
}): Promise<BenchmarkSuiteRunResult> {
  return postJson('/api/benchmarks/run', payload);
}

export async function apiExportTrainingDataset(payload: {
  samples: Array<{
    instruction: string;
    response: string;
    category: string;
    source: string;
  }>;
}): Promise<{ jsonl: string; count: number; filename: string }> {
  return postJson('/api/ai-core/export-dataset', payload);
}


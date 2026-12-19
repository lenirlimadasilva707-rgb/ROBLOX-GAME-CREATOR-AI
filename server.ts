import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  buildRustudioGeminiTools,
  callRustudioTool,
  captureRustudioScreenshot,
  connectRustudioFromJson,
  createRustudioSession,
  disconnectAndClearRustudio,
  getRustudioSession,
  reconnectRustudio,
  toPublicRustudioStatus,
  type RustudioTool,
} from './server/rustudioMcp.ts';
import {
  attachManualScreenshotToRun,
  cancelAutonomousRun,
  getAutonomousRunForSession,
  pauseAutonomousRun,
  resolveAutonomousApproval,
  resumeAutonomousRun,
  startAutonomousRun,
  subscribeAutonomousRun,
} from './server/autonomousAgent.ts';
import {
  formatMemoriesBlock,
  getAiCoreStatus,
  sanitizeMemories,
} from './server/aiCore.ts';
import {
  BENCHMARK_CATEGORY_LABELS,
  BENCHMARK_TASKS,
  REFERENCE_MODEL_SLOTS,
  buildTrainingDatasetJsonl,
  runBenchmarkSuite,
} from './server/benchmarkEngine.ts';
import {
  generateRobloxImage,
  getImageProviderAvailability,
} from './server/imageEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));

// Security headers (iframe-friendly, no X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

function formatGeminiError(err: unknown): { status: number; message: string; code?: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      code: 'KEY_MISSING',
      message:
        'A chave da API Gemini (GEMINI_API_KEY) não está configurada no servidor. Verifique Settings > Secrets.',
    };
  }
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      message:
        'Cota da API Gemini atingida ou o modelo de imagem exige uma chave com faturamento ativo. Verifique Settings > Secrets.',
    };
  }
  if (lower.includes('403') || lower.includes('permission_denied') || lower.includes('api_key_invalid')) {
    return {
      status: 403,
      code: 'AUTH_ERROR',
      message:
        'Acesso negado pela API Gemini. Verifique se a chave selecionada em Settings > Secrets é válida e possui acesso ao modelo.',
    };
  }
  return {
    status: 500,
    code: 'AI_ERROR',
    message: raw.slice(0, 400) || 'Falha ao processar a solicitação na IA.',
  };
}

function parseJsonSafe<T>(text: string | undefined, fallback: T): T {
  if (!text) return fallback;
  const cleaned = text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

// ---------- API Routes ----------

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    ownAiConfigured: Boolean(process.env.OWN_AI_ENDPOINT && process.env.OWN_AI_MODEL),
    ownImageConfigured: Boolean(process.env.OWN_IMAGE_ENDPOINT),
  });
});

// ---------- Sovereign AI Core, Benchmarks & Dataset Export ----------

app.get('/api/ai-core/status', (_req, res) => {
  res.json(getAiCoreStatus());
});

app.get('/api/benchmarks/catalog', (_req, res) => {
  res.json({
    tasks: BENCHMARK_TASKS.map((t) => ({
      id: t.id,
      title: t.title,
      category: t.category,
      categoryLabel: t.categoryLabel,
      difficulty: t.difficulty,
      passThreshold: t.passThreshold,
      criteriaCount: t.criteria.length,
    })),
    referenceModels: REFERENCE_MODEL_SLOTS,
    categoryLabels: BENCHMARK_CATEGORY_LABELS,
  });
});

const memoryInputSchema = z.object({
  title: z.string().max(120).default(''),
  category: z.string().max(40).default('other'),
  content: z.string().max(600).default(''),
});

const benchmarkRunSchema = z.object({
  taskIds: z.array(z.string().min(1).max(80)).max(20).optional(),
  versionTag: z.string().min(1).max(60).optional(),
  memories: z.array(memoryInputSchema).max(20).optional(),
});

app.post('/api/benchmarks/run', async (req, res) => {
  const parsed = benchmarkRunSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Parâmetros inválidos para execução de benchmarks.' });
    return;
  }
  const coreStatus = getAiCoreStatus();
  if (!coreStatus.proprietaryServerConfigured && !coreStatus.bootstrapAvailable) {
    const info = formatGeminiError(new Error('missing'));
    res.status(info.status).json({ error: info.message, code: info.code });
    return;
  }
  try {
    const result = await runBenchmarkSuite({
      ai,
      taskIds: parsed.data.taskIds,
      versionTag: parsed.data.versionTag,
      memories: sanitizeMemories(parsed.data.memories),
    });
    res.json(result);
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message, code: info.code });
  }
});

const datasetExportSchema = z.object({
  samples: z
    .array(
      z.object({
        instruction: z.string().min(1).max(8000),
        response: z.string().min(1).max(16000),
        category: z.string().max(40).default('roblox'),
        source: z.string().max(60).default('authorized'),
      }),
    )
    .max(500),
});

app.post('/api/ai-core/export-dataset', (req, res) => {
  const parsed = datasetExportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Formato inválido para exportação de dataset JSONL.' });
    return;
  }
  const out = buildTrainingDatasetJsonl(parsed.data.samples);
  res.json({
    ...out,
    filename: `roblox-creator-ai-dataset-${new Date().toISOString().slice(0, 10)}.jsonl`,
  });
});

// ---------- Rustudio Direct JSON MCP Endpoints ----------

function readRustudioSessionToken(req: express.Request): string | null {
  const token = String(req.headers['x-rustudio-session'] || '').trim();
  return /^[a-zA-Z0-9_-]{24,128}$/.test(token) ? token : null;
}

app.post('/api/rustudio/session', (_req, res) => {
  const sessionToken = createRustudioSession();
  res.json({ sessionToken });
});

app.get('/api/rustudio/status', (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  const session = getRustudioSession(sessionToken);
  if (!session) {
    res.status(401).json({ error: 'Sessão Rustudio ausente ou expirada.' });
    return;
  }
  res.json(toPublicRustudioStatus(session));
});

const rustudioConnectSchema = z.object({
  configJson: z.string().min(2).max(32_000),
});

app.post('/api/rustudio/connect', async (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken || !getRustudioSession(sessionToken)) {
    res.status(401).json({ error: 'Sessão Rustudio inválida ou expirada.' });
    return;
  }
  const parsed = rustudioConnectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Cole uma configuração JSON MCP válida.' });
    return;
  }
  try {
    const status = await connectRustudioFromJson(sessionToken, parsed.data.configJson);
    if (status.status === 'error') {
      res.status(502).json(status);
      return;
    }
    res.json(status);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Configuração MCP inválida.',
    });
  }
});

app.post('/api/rustudio/reconnect', async (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken || !getRustudioSession(sessionToken)) {
    res.status(401).json({ error: 'Sessão Rustudio inválida ou expirada.' });
    return;
  }
  try {
    const status = await reconnectRustudio(sessionToken);
    if (status.status === 'error') {
      res.status(502).json(status);
      return;
    }
    res.json(status);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Não foi possível reconectar ao Rustudio.',
    });
  }
});

app.post('/api/rustudio/disconnect', async (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken || !getRustudioSession(sessionToken)) {
    res.status(401).json({ error: 'Sessão Rustudio inválida ou expirada.' });
    return;
  }
  const status = await disconnectAndClearRustudio(sessionToken);
  res.json(status);
});

const rustudioCallSchema = z.object({
  toolName: z.string().min(1).max(100),
  arguments: z.record(z.string(), z.unknown()).default({}),
  approved: z.boolean().default(false),
});

app.post('/api/rustudio/call', async (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken || !getRustudioSession(sessionToken)) {
    res.status(401).json({ error: 'Sessão Rustudio inválida ou expirada.' });
    return;
  }
  const parsed = rustudioCallSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Parâmetros de chamada de ferramenta inválidos.' });
    return;
  }
  const out = await callRustudioTool(
    sessionToken,
    parsed.data.toolName,
    parsed.data.arguments,
    parsed.data.approved,
  );
  res.json(out);
});

app.post('/api/rustudio/capture-screen', async (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken || !getRustudioSession(sessionToken)) {
    res.status(401).json({ error: 'Sessão Rustudio inválida ou expirada.' });
    return;
  }
  const out = await captureRustudioScreenshot(sessionToken);
  res.json({
    ok: out.ok,
    supported: out.supported,
    toolName: out.toolName,
    imageDataUrl: out.image
      ? `data:${out.image.mimeType};base64,${out.image.data}`
      : undefined,
    rawText: out.rawText,
    error: out.error,
    durationMs: out.durationMs,
  });
});

// ---------- Autonomous Game Creation Agent Endpoints ----------

const agentScreenshotSchema = z.object({
  imageBase64: z.string().min(24).max(8_000_000),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  note: z.string().max(240).optional(),
});

const agentStartSchema = z.object({
  prompt: z.string().min(5).max(8000),
  projectName: z.string().max(120).optional(),
  projectGenre: z.string().max(60).optional(),
  memories: z.array(memoryInputSchema).max(20).optional(),
  initialScreenshot: agentScreenshotSchema.optional(),
});

app.post('/api/agent/start', (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken || !getRustudioSession(sessionToken)) {
    res.status(401).json({ error: 'Sessão Rustudio inválida ou expirada.' });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    const info = formatGeminiError(new Error('missing'));
    res.status(info.status).json({ error: info.message, code: info.code });
    return;
  }
  const parsed = agentStartSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Descreva o jogo que o agente deve construir no Rustudio.' });
    return;
  }
  try {
    const snapshot = startAutonomousRun(
      {
        sessionToken,
        prompt: parsed.data.prompt,
        projectName: parsed.data.projectName,
        projectGenre: parsed.data.projectGenre,
        memories: sanitizeMemories(parsed.data.memories),
        initialScreenshot: parsed.data.initialScreenshot
          ? {
              mimeType: parsed.data.initialScreenshot.mimeType,
              data: parsed.data.initialScreenshot.imageBase64,
            }
          : null,
      },
      { ai },
    );
    res.json(snapshot);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Não foi possível iniciar o agente autônomo.',
    });
  }
});

app.get('/api/agent/stream/:runId', (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  const runId = String(req.params.runId || '');
  if (!sessionToken || !getAutonomousRunForSession(runId, sessionToken)) {
    res.status(404).json({ error: 'Execução autônoma não encontrada.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  const heartbeat = setInterval(() => {
    if (!closed) res.write(': ping\n\n');
  }, 15_000);

  const unsub = subscribeAutonomousRun(runId, sessionToken, (snapshot) => {
    if (closed) return;
    res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
    if (
      snapshot.status === 'completed' ||
      snapshot.status === 'cancelled' ||
      snapshot.status === 'error'
    ) {
      closed = true;
      clearInterval(heartbeat);
      unsub?.();
      res.end();
    }
  });

  req.on('close', () => {
    closed = true;
    clearInterval(heartbeat);
    unsub?.();
  });
});

app.get('/api/agent/:runId', (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken) {
    res.status(401).json({ error: 'Sessão Rustudio ausente.' });
    return;
  }
  const snapshot = getAutonomousRunForSession(String(req.params.runId || ''), sessionToken);
  if (!snapshot) {
    res.status(404).json({ error: 'Execução autônoma não encontrada.' });
    return;
  }
  res.json(snapshot);
});

app.post('/api/agent/:runId/pause', (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken) {
    res.status(401).json({ error: 'Sessão Rustudio ausente.' });
    return;
  }
  const snapshot = pauseAutonomousRun(String(req.params.runId || ''), sessionToken);
  if (!snapshot) {
    res.status(404).json({ error: 'Execução autônoma não encontrada.' });
    return;
  }
  res.json(snapshot);
});

app.post('/api/agent/:runId/resume', (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken) {
    res.status(401).json({ error: 'Sessão Rustudio ausente.' });
    return;
  }
  const snapshot = resumeAutonomousRun(String(req.params.runId || ''), sessionToken);
  if (!snapshot) {
    res.status(404).json({ error: 'Execução autônoma não encontrada.' });
    return;
  }
  res.json(snapshot);
});

app.post('/api/agent/:runId/cancel', (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken) {
    res.status(401).json({ error: 'Sessão Rustudio ausente.' });
    return;
  }
  const snapshot = cancelAutonomousRun(String(req.params.runId || ''), sessionToken);
  if (!snapshot) {
    res.status(404).json({ error: 'Execução autônoma não encontrada.' });
    return;
  }
  res.json(snapshot);
});

app.post('/api/agent/:runId/approve', (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken) {
    res.status(401).json({ error: 'Sessão Rustudio ausente.' });
    return;
  }
  const parsed = z
    .object({
      approvalId: z.string().min(8).max(100),
      decision: z.enum(['approve', 'deny']),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Decisão inválida.' });
    return;
  }
  const snapshot = resolveAutonomousApproval(
    String(req.params.runId || ''),
    sessionToken,
    parsed.data.approvalId,
    parsed.data.decision,
  );
  if (!snapshot) {
    res.status(404).json({ error: 'Aprovação expirada ou não encontrada.' });
    return;
  }
  res.json(snapshot);
});

app.post('/api/agent/:runId/screenshot', (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  if (!sessionToken) {
    res.status(401).json({ error: 'Sessão Rustudio ausente.' });
    return;
  }
  const parsed = agentScreenshotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Imagem inválida. Envie PNG, JPEG ou WebP.' });
    return;
  }
  const snapshot = attachManualScreenshotToRun(
    String(req.params.runId || ''),
    sessionToken,
    { mimeType: parsed.data.mimeType, data: parsed.data.imageBase64 },
    parsed.data.note,
  );
  if (!snapshot) {
    res.status(404).json({ error: 'Execução autônoma não encontrada.' });
    return;
  }
  res.json(snapshot);
});

function readPackageVersion(): string {
  try {
    const pkgPath = path.resolve(__dirname, 'package.json');
    const raw = fs.readFileSync(pkgPath, 'utf-8');
    const pkg = JSON.parse(raw) as { version?: string };
    return typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function normalizeVersion(v: string): string {
  return v.trim().replace(/^v/i, '');
}

function isVersionNewer(latest: string, current: string): boolean {
  const parse = (v: string) =>
    normalizeVersion(v)
      .split('-')[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const a = parse(latest);
  const b = parse(current);
  const maxLen = Math.max(a.length, b.length, 3);
  for (let i = 0; i < maxLen; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff > 0) return true;
    if (diff < 0) return false;
  }
  return false;
}

app.get('/api/updates/check', async (req, res) => {
  const currentVersion = readPackageVersion();
  const requestedRepo = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
  const envRepo = (process.env.GITHUB_REPO || '').trim();
  const repo = requestedRepo || envRepo;

  if (!repo || repo.includes('YOUR_GITHUB_USERNAME')) {
    res.json({
      configured: false,
      currentVersion,
      repo: '',
      updateAvailable: false,
      message:
        'Informe o repositório público no formato usuario/roblox-game-creator-ai ou defina GITHUB_REPO no servidor.',
    });
    return;
  }

  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo)) {
    res.status(400).json({ error: 'Formato de repositório inválido. Use usuario/repositorio.' });
    return;
  }

  const targetUrl = new URL(`https://api.github.com/repos/${repo}/releases/latest`);
  if (targetUrl.hostname !== 'api.github.com' || targetUrl.protocol !== 'https:') {
    res.status(400).json({ error: 'Destino não permitido.' });
    return;
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'RobloxGameCreatorAI-UpdateChecker/1.0',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  try {
    const upstream = await fetch(targetUrl.toString(), {
      headers,
      signal: AbortSignal.timeout(8000),
    });

    if (upstream.status === 404) {
      res.json({
        configured: true,
        repo,
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        releaseNotes: '',
        releaseUrl: `https://github.com/${repo}/releases`,
        publishedAt: '',
        apkDownloadUrl: '',
        message: 'Nenhuma Release publicada neste repositório ainda.',
      });
      return;
    }

    if (!upstream.ok) {
      res.status(upstream.status).json({
        error: `A API do GitHub respondeu com HTTP ${upstream.status}. Verifique se o repositório é público.`,
      });
      return;
    }

    const data = (await upstream.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };

    const latestVersion = normalizeVersion(data.tag_name || currentVersion);
    const safeReleaseUrl =
      typeof data.html_url === 'string' && data.html_url.startsWith('https://github.com/')
        ? data.html_url
        : `https://github.com/${repo}/releases`;

    const apkAsset = (data.assets || []).find(
      (a) =>
        typeof a.name === 'string' &&
        a.name.toLowerCase().endsWith('.apk') &&
        typeof a.browser_download_url === 'string' &&
        a.browser_download_url.startsWith('https://github.com/'),
    );

    res.json({
      configured: true,
      repo,
      currentVersion,
      latestVersion,
      updateAvailable: isVersionNewer(latestVersion, currentVersion),
      releaseTitle: (data.name || data.tag_name || '').slice(0, 120),
      releaseNotes: (data.body || '').slice(0, 6000),
      releaseUrl: safeReleaseUrl,
      publishedAt: data.published_at || '',
      apkDownloadUrl: apkAsset?.browser_download_url || '',
    });
  } catch (err) {
    res.status(502).json({
      error: `Falha ao consultar atualizações no GitHub (${err instanceof Error ? err.message : 'erro de rede'}).`,
    });
  }
});

// ---------- Gemini AI Chat with Direct Rustudio MCP Tool Calling ----------

interface PendingRustudioApproval {
  sessionToken: string;
  systemInstruction: string;
  priorSteps: unknown[];
  pendingCalls: Array<{
    callId: string;
    fnName: string;
    tool: RustudioTool;
    args: Record<string, unknown>;
  }>;
  autoCompletedResults: Array<{
    type: 'function_result';
    call_id: string;
    name: string;
    result: string;
  }>;
  executedTrace: Array<{
    toolName: string;
    status: string;
    summary: string;
    durationMs?: number;
  }>;
  createdAt: number;
}

const pendingRustudioApprovals = new Map<string, PendingRustudioApproval>();

setInterval(() => {
  const cutoff = Date.now() - 20 * 60 * 1000;
  for (const [id, item] of pendingRustudioApprovals.entries()) {
    if (item.createdAt < cutoff) pendingRustudioApprovals.delete(id);
  }
}, 5 * 60 * 1000).unref();

const chatSchema = z.object({
  mode: z.enum(['builder', 'chat', 'teacher', 'visual', 'tester']).default('chat'),
  message: z.string().min(1).max(12000),
  projectName: z.string().max(120).optional(),
  projectGenre: z.string().max(60).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(12000),
      }),
    )
    .max(20)
    .optional(),
  memories: z.array(memoryInputSchema).max(20).optional(),
});

async function runGeminiRustudioLoop(params: {
  sessionToken: string;
  systemInstruction: string;
  initialSteps: unknown[];
  executedTrace: PendingRustudioApproval['executedTrace'];
  declarations: ReturnType<typeof buildRustudioGeminiTools>['declarations'];
  toolByName: Map<string, RustudioTool>;
  res: express.Response;
}): Promise<void> {
  const { sessionToken, systemInstruction, declarations, toolByName, res } = params;
  const executedTrace = [...params.executedTrace];
  let conversationSteps: unknown[] = [...params.initialSteps];

  const interactionParams = {
    model: 'gemini-helium' as const,
    system_instruction: systemInstruction,
    store: false as const,
    ...(declarations.length > 0 ? { tools: declarations } : {}),
  };

  let lastInteraction = await ai.interactions.create({
    ...interactionParams,
    input: conversationSteps as unknown as string,
  });

  for (let round = 0; round < 4; round++) {
    const calls = (lastInteraction.steps ?? []).filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> =>
        step.type === 'function_call',
    );
    if (calls.length === 0) break;

    const autoResults: PendingRustudioApproval['autoCompletedResults'] = [];
    const needingApproval: PendingRustudioApproval['pendingCalls'] = [];

    for (const call of calls) {
      const tool = toolByName.get(call.name);
      const args =
        call.arguments && typeof call.arguments === 'object'
          ? (call.arguments as Record<string, unknown>)
          : {};

      if (!tool) {
        autoResults.push({
          type: 'function_result',
          call_id: call.id,
          name: call.name,
          result: JSON.stringify({ error: 'Ferramenta não encontrada ou Rustudio desconectado.' }),
        });
        continue;
      }

      if (tool.isImportant) {
        needingApproval.push({ callId: call.id, fnName: call.name, tool, args });
      } else {
        const exec = await callRustudioTool(sessionToken, tool.name, args, true);
        executedTrace.push({
          toolName: tool.name,
          status: exec.ok ? 'executed' : 'error',
          summary: exec.ok ? 'Executada automaticamente (leitura)' : exec.error || 'Erro',
          durationMs: exec.durationMs,
        });
        autoResults.push({
          type: 'function_result',
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(exec.ok ? exec.result : { error: exec.error }),
        });
      }
    }

    if (needingApproval.length > 0) {
      const approvalId = crypto.randomUUID();
      pendingRustudioApprovals.set(approvalId, {
        sessionToken,
        systemInstruction,
        priorSteps: [...conversationSteps, ...(lastInteraction.steps ?? [])],
        pendingCalls: needingApproval,
        autoCompletedResults: autoResults,
        executedTrace,
        createdAt: Date.now(),
      });

      res.json({
        status: 'awaiting_approval',
        approvalId,
        reply:
          lastInteraction.output_text ||
          'A IA solicitou executar operação(ões) importante(s) diretamente no Rustudio. Revise os argumentos e autorize ou recuse.',
        pendingCalls: needingApproval.map((c) => ({
          callId: c.callId,
          toolName: c.tool.name,
          description: c.tool.description,
          isImportant: c.tool.isImportant,
          args: c.args,
        })),
        toolTrace: executedTrace,
      });
      return;
    }

    conversationSteps = [...conversationSteps, ...(lastInteraction.steps ?? []), ...autoResults];
    lastInteraction = await ai.interactions.create({
      ...interactionParams,
      input: conversationSteps as unknown as string,
    });
  }

  res.json({
    status: 'completed',
    reply: lastInteraction.output_text ?? 'Operação concluída.',
    toolTrace: executedTrace,
  });
}

app.post('/api/ai/chat', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Dados inválidos para o chat.', details: parsed.error.flatten() });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    const info = formatGeminiError(new Error('missing'));
    res.status(info.status).json({ error: info.message, code: info.code });
    return;
  }

  const { mode, message, projectName, projectGenre, history = [] } = parsed.data;
  const modePrompt: Record<string, string> = {
    builder:
      'Atue como arquiteto-chefe de jogos Roblox (AI Game Builder). Transforme a ideia em um plano técnico executável: pastas no Explorer, mecânicas, economia, LuaU scripts (nome + caminho exato), UIs, recursos recomendados da Creator Store e plano de testes.',
    chat: 'Atue como engenheiro sênior especialista exclusivamente em desenvolvimento de jogos profissionais no Roblox e LuaU.',
    teacher:
      'Atue como Roblox Teacher: explique de forma clara, didática e progressiva com exemplos curtos em LuaU, boas práticas e exercícios práticos.',
    visual:
      'Atue como Visual AI Agent para Roblox: ajude a diagnosticar layout, proporção, iluminação, UI mobile/desktop e organização de mapa.',
    tester:
      'Atue como QA Engineer de Roblox: analise fluxos de teste, casos de borda, segurança de RemoteEvents, vazamentos de memória e DataStore.',
  };

  const contextLine = projectName
    ? `\nProjeto ativo: "${projectName}" (gênero: ${projectGenre || 'não especificado'}).`
    : '';

  const memoryBlock = formatMemoriesBlock(sanitizeMemories(parsed.data.memories));
  const baseSystem = `Você é a inteligência artificial do ROBLOX GAME CREATOR AI ("Sua ideia. Seu jogo. Nossa inteligência.").
Responda sempre em Português do Brasil de forma objetiva, técnica e honesta.
${modePrompt[mode]}${contextLine}${memoryBlock}
Regras obrigatórias:
- Sempre informe o nome exato do script e o local exato no Explorer (ex.: ServerScriptService/Systems/MiningService.server.lua).
- Nunca invente ferramentas, conexões concluídas ou resultados falsos de testes.
- Mantenha sempre identidade única como Roblox Game Creator AI.`;

  try {
    const steps: Array<
      | { type: 'user_input'; content: Array<{ type: 'text'; text: string }> }
      | { type: 'model_output'; content: Array<{ type: 'text'; text: string }> }
    > = history.map((h) =>
      h.role === 'user'
        ? { type: 'user_input', content: [{ type: 'text', text: h.content }] }
        : { type: 'model_output', content: [{ type: 'text', text: h.content }] },
    );
    steps.push({ type: 'user_input', content: [{ type: 'text', text: message }] });

    const sessionToken = readRustudioSessionToken(req);
    const { declarations, toolByName } = buildRustudioGeminiTools(sessionToken);

    if (!sessionToken || declarations.length === 0) {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: steps.length === 1 ? message : steps,
        system_instruction: `${baseSystem}\nNenhum servidor Rustudio está conectado nesta sessão. Quando o pedido exigir aplicar alterações diretamente no projeto aberto, avise claramente que basta colar a configuração JSON em "Conectar ao Rustudio".`,
        store: false,
      });

      res.json({
        status: 'completed',
        reply: interaction.output_text ?? 'Não houve resposta textual do modelo.',
        toolTrace: [],
      });
      return;
    }

    const toolList = Array.from(toolByName.values())
      .map((t) => `- ${t.name}${t.isImportant ? ' (exige confirmação)' : ' (leitura)'}`)
      .join('\n');

    const fullSystem = `${baseSystem}

VOCÊ ESTÁ CONECTADO DIRETAMENTE AO RUSTUDIO VIA MCP com ${declarations.length} ferramenta(s) descoberta(s):
${toolList}

Fluxo obrigatório ao agir no projeto:
1. Primeiro analise o projeto aberto usando ferramentas de leitura disponíveis, quando existirem.
2. Planeje claramente o que será criado ou modificado.
3. Em vez de apenas devolver código solto no chat, USE as ferramentas MCP reais para criar objetos/estruturas, escrever ou editar scripts LuaU e executar testes.
4. Leia os resultados reais retornados pelas ferramentas; se houver erro, tente diagnosticar e corrigir chamando a ferramenta novamente.
5. Ao final, confirme honestamente apenas o que foi realmente executado e concluído no Rustudio.`;

    await runGeminiRustudioLoop({
      sessionToken,
      systemInstruction: fullSystem,
      initialSteps: steps,
      executedTrace: [],
      declarations,
      toolByName,
      res,
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message, code: info.code });
  }
});

app.post('/api/ai/rustudio-approve', async (req, res) => {
  const sessionToken = readRustudioSessionToken(req);
  const parsed = z
    .object({
      approvalId: z.string().min(8).max(100),
      decision: z.enum(['approve', 'deny']),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Decisão inválida.' });
    return;
  }

  const pending = pendingRustudioApprovals.get(parsed.data.approvalId);
  if (!pending || !sessionToken || pending.sessionToken !== sessionToken) {
    res.status(404).json({ error: 'Solicitação de aprovação expirada ou não encontrada.' });
    return;
  }
  pendingRustudioApprovals.delete(parsed.data.approvalId);

  const trace = [...pending.executedTrace];
  const results = [...pending.autoCompletedResults];

  for (const call of pending.pendingCalls) {
    if (parsed.data.decision === 'deny') {
      trace.push({
        toolName: call.tool.name,
        status: 'denied',
        summary: 'Recusado pelo usuário.',
      });
      results.push({
        type: 'function_result',
        call_id: call.callId,
        name: call.fnName,
        result: JSON.stringify({ error: 'O usuário recusou a execução desta ferramenta.' }),
      });
    } else {
      const exec = await callRustudioTool(sessionToken, call.tool.name, call.args, true);
      trace.push({
        toolName: call.tool.name,
        status: exec.ok ? 'executed' : 'error',
        summary: exec.ok ? 'Autorizada e executada.' : exec.error || 'Erro na execução.',
        durationMs: exec.durationMs,
      });
      results.push({
        type: 'function_result',
        call_id: call.callId,
        name: call.fnName,
        result: JSON.stringify(exec.ok ? exec.result : { error: exec.error }),
      });
    }
  }

  try {
    const { declarations, toolByName } = buildRustudioGeminiTools(sessionToken);
    await runGeminiRustudioLoop({
      sessionToken,
      systemInstruction: pending.systemInstruction,
      initialSteps: [...pending.priorSteps, ...results],
      executedTrace: trace,
      declarations,
      toolByName,
      res,
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message, code: info.code });
  }
});

const gamePlanSchema = z.object({
  prompt: z.string().min(5).max(4000),
  genre: z.enum(['simulator', 'obby', 'tycoon', 'rpg', 'horror', 'shooter', 'other']).optional(),
});

app.post('/api/ai/game-plan', async (req, res) => {
  const parsed = gamePlanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Descreva a ideia do jogo com pelo menos 5 caracteres.' });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    const info = formatGeminiError(new Error('missing'));
    res.status(info.status).json({ error: info.message, code: info.code });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Crie o blueprint completo e executável para um jogo Roblox profissional baseado nesta descrição:\n"${parsed.data.prompt}"\nGênero sugerido: ${parsed.data.genre || 'detectar automaticamente'}.`,
      system_instruction:
        'Você é o AI Game Builder do Roblox Game Creator AI. Retorne um JSON válido em Português do Brasil com arquitetura real de Roblox Studio: pastas exatas, sistemas, lista de scripts LuaU (com caminho exato e classe Script/LocalScript/ModuleScript), interfaces UI, buscas recomendadas para a Creator Store e checklist de testes.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            genre: { type: 'string', enum: ['simulator', 'obby', 'tycoon', 'rpg', 'horror', 'shooter', 'other'] },
            overview: { type: 'string' },
            mapPlan: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  zone: { type: 'string' },
                  purpose: { type: 'string' },
                  keyObjects: { type: 'string' },
                },
                required: ['zone', 'purpose', 'keyObjects'],
              },
            },
            folders: { type: 'array', items: { type: 'string' } },
            systems: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  summary: { type: 'string' },
                },
                required: ['name', 'summary'],
              },
            },
            scripts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  className: { type: 'string', enum: ['Script', 'LocalScript', 'ModuleScript'] },
                  location: { type: 'string' },
                  category: {
                    type: 'string',
                    enum: ['economy', 'datastore', 'npc', 'pet', 'shop', 'event', 'gamepass', 'leaderstats', 'rarity', 'ui', 'other'],
                  },
                  description: { type: 'string' },
                },
                required: ['name', 'className', 'location', 'category', 'description'],
              },
            },
            uiScreens: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  uiType: { type: 'string', enum: ['shop', 'inventory', 'menu', 'hud', 'rebirth', 'upgrades', 'progress'] },
                  purpose: { type: 'string' },
                },
                required: ['name', 'uiType', 'purpose'],
              },
            },
            storeQueries: { type: 'array', items: { type: 'string' } },
            testChecklist: { type: 'array', items: { type: 'string' } },
          },
          required: ['title', 'genre', 'overview', 'mapPlan', 'folders', 'systems', 'scripts', 'uiScreens', 'storeQueries', 'testChecklist'],
        },
      },
    });

    const plan = parseJsonSafe<Record<string, unknown> | null>(interaction.output_text, null);
    if (!plan) {
      res.status(502).json({ error: 'A IA retornou um formato inesperado. Tente novamente.' });
      return;
    }
    res.json({ plan });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message, code: info.code });
  }
});

const scriptSchema = z.object({
  prompt: z.string().min(4).max(4000),
  category: z.enum(['economy', 'datastore', 'npc', 'pet', 'shop', 'event', 'gamepass', 'leaderstats', 'rarity', 'ui', 'other']).default('economy'),
  className: z.enum(['Script', 'LocalScript', 'ModuleScript']).optional(),
  projectName: z.string().max(120).optional(),
});

app.post('/api/ai/script', async (req, res) => {
  const parsed = scriptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Informe uma descrição válida para o script LuaU.' });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    const info = formatGeminiError(new Error('missing'));
    res.status(info.status).json({ error: info.message, code: info.code });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Gere um script LuaU completo e profissional para Roblox Studio.
Projeto: ${parsed.data.projectName || 'Geral'}
Categoria: ${parsed.data.category}
Classe preferida: ${parsed.data.className || 'escolher a mais adequada'}
Requisitos: ${parsed.data.prompt}`,
      system_instruction:
        'Você é especialista sênior em LuaU para Roblox Studio. Sempre gere código completo, seguro (validação server-side em RemoteEvents, pcall em DataStoreService, zero memory leaks, tipagem LuaU limpa quando útil), sem placeholders "// TODO". Sempre informe nome exato e caminho exato no Explorer.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            className: { type: 'string', enum: ['Script', 'LocalScript', 'ModuleScript'] },
            location: { type: 'string' },
            category: {
              type: 'string',
              enum: ['economy', 'datastore', 'npc', 'pet', 'shop', 'event', 'gamepass', 'leaderstats', 'rarity', 'ui', 'other'],
            },
            description: { type: 'string' },
            setupSteps: { type: 'array', items: { type: 'string' } },
            code: { type: 'string' },
          },
          required: ['name', 'className', 'location', 'category', 'description', 'setupSteps', 'code'],
        },
      },
    });

    const script = parseJsonSafe<Record<string, unknown> | null>(interaction.output_text, null);
    if (!script) {
      res.status(502).json({ error: 'Não foi possível interpretar o script gerado. Tente novamente.' });
      return;
    }
    res.json({ script });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message, code: info.code });
  }
});

const uiBuilderSchema = z.object({
  uiType: z.enum(['shop', 'inventory', 'menu', 'hud', 'rebirth', 'upgrades', 'progress']),
  theme: z.string().min(2).max(200).default('Branco e azul futurista'),
  prompt: z.string().min(4).max(3000),
});

app.post('/api/ai/ui-builder', async (req, res) => {
  const parsed = uiBuilderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Informe os detalhes da interface Roblox.' });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    const info = formatGeminiError(new Error('missing'));
    res.status(info.status).json({ error: info.message, code: info.code });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Crie uma interface Roblox Studio profissional do tipo "${parsed.data.uiType}".
Estilo visual: ${parsed.data.theme}
Especificações: ${parsed.data.prompt}`,
      system_instruction:
        'Você é o Professional UI Builder para Roblox Studio. Crie código LuaU executável (Command Bar ou Plugin/MCP run_code) que constrói manualmente instâncias reais no StarterGui usando Instance.new ("ScreenGui", "Frame", "TextLabel", "TextButton", "ScrollingFrame", "UICorner", "UIStroke", "UIGradient", "UIListLayout" ou "UIGridLayout", "UIAspectRatioConstraint") e TweenService para animações. Use Scale + AnchorPoint para responsividade em celulares e PCs.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            location: { type: 'string' },
            summary: { type: 'string' },
            responsiveNotes: { type: 'string' },
            elements: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  instanceName: { type: 'string' },
                  className: { type: 'string' },
                  parent: { type: 'string' },
                  role: { type: 'string' },
                },
                required: ['instanceName', 'className', 'parent', 'role'],
              },
            },
            previewItems: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  subtitle: { type: 'string' },
                  actionLabel: { type: 'string' },
                  accentHex: { type: 'string' },
                },
                required: ['title', 'subtitle', 'actionLabel', 'accentHex'],
              },
            },
            luauCode: { type: 'string' },
          },
          required: ['name', 'location', 'summary', 'responsiveNotes', 'elements', 'previewItems', 'luauCode'],
        },
      },
    });

    const ui = parseJsonSafe<Record<string, unknown> | null>(interaction.output_text, null);
    if (!ui) {
      res.status(502).json({ error: 'Falha ao interpretar a interface gerada.' });
      return;
    }
    res.json({ ui });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message, code: info.code });
  }
});

const visionSchema = z.object({
  imageBase64: z.string().min(20).max(8_000_000),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  goal: z.string().max(1500).default('Analisar visualmente a cena/interface do Roblox Studio e identificar erros ou melhorias.'),
  mode: z.enum(['inspect', 'ui_audit', 'test_compare']).default('inspect'),
});

app.post('/api/ai/vision', async (req, res) => {
  const parsed = visionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Envie uma captura de tela válida (PNG, JPG ou WebP).' });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    const info = formatGeminiError(new Error('missing'));
    res.status(info.status).json({ error: info.message, code: info.code });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: parsed.data.mimeType,
          data: parsed.data.imageBase64,
        },
        {
          type: 'text',
          text: `Modo: ${parsed.data.mode}\nObjetivo esperado: ${parsed.data.goal}\nAnalise cuidadosamente o que está visível nesta imagem do Roblox Studio. Se não for uma captura de Roblox Studio, informe isso honestamente no campo summary.`,
        },
      ],
      system_instruction:
        'Você é o Visual AI Agent do Roblox Game Creator AI. Descreva exclusivamente o que realmente aparece na imagem enviada, identifique alinhamento, contraste, proporção de UI mobile/desktop, objetos fora de posição, erros visuais e compare com o objetivo solicitado.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            goalComparison: { type: 'string' },
            elementsDetected: { type: 'array', items: { type: 'string' } },
            issues: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  severity: { type: 'string', enum: ['critical', 'warning', 'suggestion'] },
                  area: { type: 'string' },
                  description: { type: 'string' },
                  fix: { type: 'string' },
                },
                required: ['severity', 'area', 'description', 'fix'],
              },
            },
            recommendedAction: { type: 'string' },
          },
          required: ['summary', 'goalComparison', 'elementsDetected', 'issues', 'recommendedAction'],
        },
      },
    });

    const report = parseJsonSafe<Record<string, unknown> | null>(interaction.output_text, null);
    if (!report) {
      res.status(502).json({ error: 'Não foi possível estruturar a análise visual.' });
      return;
    }
    res.json({ report });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message, code: info.code });
  }
});

const toolSchema = z.object({
  tool: z.enum([
    'description',
    'idea',
    'fixer',
    'gamepass',
    'update',
    'teacher',
    'store_audit',
    'test_diagnose',
  ]),
  prompt: z.string().min(4).max(16000),
  projectName: z.string().max(120).optional(),
});

app.post('/api/ai/tool', async (req, res) => {
  const parsed = toolSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Preencha o campo de entrada antes de executar a ferramenta.' });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    const info = formatGeminiError(new Error('missing'));
    res.status(info.status).json({ error: info.message, code: info.code });
    return;
  }

  const instructions: Record<string, string> = {
    description:
      'Gere uma descrição profissional de página de jogo Roblox em Português do Brasil (com gancho, recursos principais, dicas de atualização e chamada para ação), otimizada para conversão sem exageros.',
    idea:
      'Gere 3 conceitos originais e viáveis de jogos Roblox profissionais com loop principal, monetização justa, diferencial visual e arquitetura técnica resumida.',
    fixer:
      'Atue como Script Fixer de LuaU. Analise o erro/código enviado, explique a causa raiz com precisão, informe o local exato no Explorer e entregue o script LuaU corrigido e seguro.',
    gamepass:
      'Atue como Gamepass Creator. Estruture Gamepasses balanceados (não pay-to-win abusivo) com nome, preço sugerido em Robux, benefícios e script LuaU usando MarketplaceService:UserOwnsGamePassAsync e PromptGamePassPurchaseFinished.',
    update:
      'Gere um anúncio profissional de atualização (Changelog + texto curto para comunidade/Discord + aviso in-game) claro e envolvente.',
    teacher:
      'Atue como Roblox Teacher. Ensine passo a passo com clareza, exemplos práticos em LuaU, erros comuns a evitar e um pequeno desafio final.',
    store_audit:
      'Atue como auditor de segurança de assets da Creator Store do Roblox. Avalie riscos como require(assetId) suspeito, getfenv/setfenv, loadstring, webhooks ocultos, scripts duplicados e informe se o asset parece seguro ou exige revisão manual antes de inserir no Studio.',
    test_diagnose:
      'Atue como analisador de testes automatizados e logs de console do Roblox Studio. Separe claramente: itens aprovados, erros detectados, causa provável, passos de correção e script LuaU corrigido. Nunca invente aprovações que não estejam suportadas pelo log fornecido.',
  };

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Projeto: ${parsed.data.projectName || 'Sem projeto vinculado'}\n\n${parsed.data.prompt}`,
      system_instruction: `${instructions[parsed.data.tool]}\nResponda em Português do Brasil.`,
      store: false,
    });
    res.json({ result: interaction.output_text ?? '' });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message, code: info.code });
  }
});

const imageSchema = z.object({
  prompt: z.string().min(5).max(1500),
  kind: z.enum(['thumbnail', 'icon']).default('thumbnail'),
  style: z.string().max(120).default('3D estilizado profissional para Roblox'),
});

app.get('/api/ai/image/status', (_req, res) => {
  res.json(getImageProviderAvailability());
});

app.post('/api/ai/image', async (req, res) => {
  const parsed = imageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Descreva a imagem que deseja gerar.' });
    return;
  }

  try {
    const result = await generateRobloxImage({
      prompt: parsed.data.prompt,
      kind: parsed.data.kind,
      style: parsed.data.style,
      ai,
    });

    if (!result.ok) {
      res.status(result.httpStatus).json({
        error: result.error,
        code: result.code,
        retryAfterSeconds: result.retryAfterSeconds,
        attempts: result.attempts,
      });
      return;
    }

    res.json({
      imageUrl: result.imageUrl,
      mimeType: result.mimeType,
      aspectRatio: result.aspectRatio,
      width: result.width,
      height: result.height,
      provider: result.provider,
      providerLabel: result.providerLabel,
      model: result.model,
      freeTier: result.freeTier,
      note: result.note,
      attempts: result.attempts,
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message, code: info.code });
  }
});

// ---------- Creator Store Real Proxy (Strictly Allowlisted Hostnames) ----------

app.get('/api/creator-store/search', async (req, res) => {
  const keyword = String(req.query.q || '').trim().slice(0, 80);
  const category = String(req.query.category || '10').trim(); // 10=Models, 3=Audio, 13=Decals, 40=Meshes
  const allowedCategories = new Set(['10', '3', '13', '40']);
  const safeCat = allowedCategories.has(category) ? category : '10';

  if (!keyword) {
    res.status(400).json({ error: 'Informe um termo de busca para pesquisar na Creator Store.' });
    return;
  }

  const targetUrl = new URL(`https://apis.roblox.com/toolbox-service/v1/marketplace/${safeCat}`);
  targetUrl.searchParams.set('keyword', keyword);
  targetUrl.searchParams.set('limit', '12');

  if (targetUrl.hostname !== 'apis.roblox.com' || targetUrl.protocol !== 'https:') {
    res.status(400).json({ error: 'Destino não permitido.' });
    return;
  }

  try {
    const upstream = await fetch(targetUrl.toString(), {
      headers: { Accept: 'application/json', 'User-Agent': 'RobloxGameCreatorAI/1.0' },
      signal: AbortSignal.timeout(8000),
    });

    if (!upstream.ok) {
      res.status(upstream.status).json({
        error: `A API pública da Roblox Creator Store respondeu com HTTP ${upstream.status}. Verifique o acesso de rede ou use o Companion conectado ao Roblox Studio para busca autenticada via MCP.`,
        items: [],
      });
      return;
    }

    const data = (await upstream.json()) as { data?: Array<{ id?: number }> };
    const assetIds = (data.data || [])
      .map((item) => Number(item.id))
      .filter((id) => Number.isFinite(id) && id > 0)
      .slice(0, 12);

    if (assetIds.length === 0) {
      res.json({ items: [] });
      return;
    }

    const detailsUrl = new URL('https://apis.roblox.com/toolbox-service/v1/items/details');
    detailsUrl.searchParams.set('assetIds', assetIds.join(','));
    const detailsRes = await fetch(detailsUrl.toString(), {
      headers: { Accept: 'application/json', 'User-Agent': 'RobloxGameCreatorAI/1.0' },
      signal: AbortSignal.timeout(8000),
    });

    let items: Array<Record<string, unknown>> = assetIds.map((id) => ({
      id,
      name: `Asset #${id}`,
      creatorName: 'Creator Store',
      description: 'Use a auditoria de segurança antes de inserir no Studio.',
      hasScripts: null,
      storeUrl: `https://create.roblox.com/store/asset/${id}`,
    }));

    if (detailsRes.ok) {
      const detailsData = (await detailsRes.json()) as {
        data?: Array<{
          asset?: { id?: number; name?: string; description?: string; hasScripts?: boolean; updatedUtc?: string };
          creator?: { name?: string; isVerifiedCreator?: boolean };
        }>;
      };
      if (Array.isArray(detailsData.data) && detailsData.data.length > 0) {
        items = detailsData.data.map((entry) => ({
          id: entry.asset?.id || 0,
          name: entry.asset?.name || 'Asset Roblox',
          description: (entry.asset?.description || '').slice(0, 320),
          hasScripts: typeof entry.asset?.hasScripts === 'boolean' ? entry.asset.hasScripts : null,
          updatedUtc: entry.asset?.updatedUtc || '',
          creatorName: entry.creator?.name || 'Desconhecido',
          isVerifiedCreator: Boolean(entry.creator?.isVerifiedCreator),
          storeUrl: entry.asset?.id ? `https://create.roblox.com/store/asset/${entry.asset.id}` : '',
        }));
      }
    }

    res.json({ items });
  } catch (err) {
    res.status(502).json({
      error: `Não foi possível acessar diretamente apis.roblox.com a partir deste servidor (${err instanceof Error ? err.message : 'erro de rede'}). Conecte o Companion MCP no PC ou informe o ID/script do modelo para auditoria.`,
      items: [],
    });
  }
});

// ---------- HTTP Server + Vite / Static ----------

async function start() {
  const server = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Roblox Game Creator AI server running on http://0.0.0.0:${PORT}`);
  });
}

void start();

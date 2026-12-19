/**
 * Autonomous Game Creation Agent Engine for Rustudio (via real MCP).
 *
 * Implements the Observe -> Plan -> Execute -> Verify loop with:
 *   - Real live SSE progress updates (no simulated progress or fake percentages).
 *   - Dynamic discovery of ALL MCP tools exposed by the connected Rustudio server.
 *   - Real visual observation via MCP screenshot tools or user-provided complementary screenshots.
 *   - Persistent per-run memory of completed tasks, created objects, added scripts, tests, and fixes.
 *   - Pause, Resume, Cancel controls.
 *   - Mandatory user confirmation before destructive or publish operations.
 */

import crypto from 'node:crypto';
import type { GoogleGenAI } from '@google/genai';
import {
  buildRustudioGeminiTools,
  callRustudioTool,
  captureRustudioScreenshot,
  extractImageFromMcpResult,
  getRustudioSession,
  redactSessionSecrets,
  type ConnectOptions,
  type ExtractedMcpImage,
  type RustudioTool,
} from './rustudioMcp.ts';
import { formatMemoriesBlock, type LongTermMemoryInput } from './aiCore.ts';

export type AutonomousTaskStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'skipped';

export type AutonomousRunStatus =
  | 'running'
  | 'paused'
  | 'awaiting_approval'
  | 'completed'
  | 'cancelled'
  | 'error';

export interface AutonomousTask {
  id: string;
  title: string;
  category: 'inspect' | 'structure' | 'map' | 'scripts' | 'ui' | 'test' | 'fix' | 'other';
  status: AutonomousTaskStatus;
  note: string;
  startedAt: string | null;
  completedAt: string | null;
  toolsUsed: string[];
}

export interface AgentOperationRecord {
  id: string;
  timestamp: string;
  taskId: string;
  toolName: string;
  argsPreview: string;
  status: 'ok' | 'error' | 'denied' | 'awaiting_approval';
  summary: string;
  durationMs: number;
}

export interface AgentScreenshotRecord {
  id: string;
  timestamp: string;
  source: 'mcp' | 'user_upload';
  toolName?: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  dataUrl: string;
  note: string;
}

export interface PendingAgentApproval {
  approvalId: string;
  taskId: string;
  toolName: string;
  description: string;
  reason: string;
  args: Record<string, unknown>;
}

export interface AutonomousFinalReport {
  headline: string;
  summary: string;
  createdItems: string[];
  scriptsAdded: string[];
  objectsCreated: string[];
  testsPerformed: string[];
  issuesFixed: string[];
  pendingOrSkipped: Array<{ title: string; reason: string }>;
  mcpLimitations: string[];
}

export interface PublicAutonomousRun {
  runId: string;
  title: string;
  prompt: string;
  status: AutonomousRunStatus;
  phase: 'observing' | 'planning' | 'executing' | 'verifying' | 'reporting' | 'done';
  startedAt: string;
  endedAt: string | null;
  elapsedMs: number;
  pausedAccumulatedMs: number;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  skippedTasks: number;
  remainingTasks: number;
  progressPercent: number;
  currentTaskId: string | null;
  tasks: AutonomousTask[];
  toolsUsed: string[];
  operations: AgentOperationRecord[];
  screenshots: AgentScreenshotRecord[];
  visualAnalysisNotes: string[];
  pendingApproval: PendingAgentApproval | null;
  finalReport: AutonomousFinalReport | null;
  lastError: string;
}

interface InternalApprovalWaiter {
  approval: PendingAgentApproval;
  resolve: (decision: 'approve' | 'deny') => void;
}

interface InternalAgentRun {
  runId: string;
  sessionToken: string;
  title: string;
  prompt: string;
  projectName?: string;
  projectGenre?: string;
  memories: LongTermMemoryInput[];
  status: AutonomousRunStatus;
  phase: PublicAutonomousRun['phase'];
  startedAtMs: number;
  startedAtIso: string;
  endedAtIso: string | null;
  pausedAtMs: number | null;
  pausedAccumulatedMs: number;
  cancelRequested: boolean;
  pauseWaiters: Array<() => void>;
  approvalWaiter: InternalApprovalWaiter | null;
  currentTaskId: string | null;
  tasks: AutonomousTask[];
  toolsUsedSet: Set<string>;
  operations: AgentOperationRecord[];
  screenshots: AgentScreenshotRecord[];
  latestImage: ExtractedMcpImage | null;
  visualAnalysisNotes: string[];
  projectSnapshotText: string;
  memory: {
    createdItems: Set<string>;
    scriptsAdded: Set<string>;
    objectsCreated: Set<string>;
    testsPerformed: Set<string>;
    issuesFixed: Set<string>;
    mcpLimitations: Set<string>;
  };
  finalReport: AutonomousFinalReport | null;
  lastError: string;
  listeners: Set<(snapshot: PublicAutonomousRun) => void>;
  updatedAt: number;
}

const runs = new Map<string, InternalAgentRun>();
const RUN_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_CYCLES = 18;
const MAX_TOOL_ROUNDS_PER_TASK = 4;

setInterval(() => {
  const cutoff = Date.now() - RUN_TTL_MS;
  for (const [id, r] of runs.entries()) {
    if (r.updatedAt < cutoff && r.listeners.size === 0) {
      runs.delete(id);
    }
  }
}, 10 * 60 * 1000).unref();

function safeArgsPreview(args: Record<string, unknown>, sessionToken: string): string {
  try {
    const raw = JSON.stringify(args);
    const redacted = redactSessionSecrets(sessionToken, raw);
    return redacted.length > 320 ? `${redacted.slice(0, 320)}...` : redacted;
  } catch {
    return '{}';
  }
}

export function computeProgressStats(tasks: AutonomousTask[]): {
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  skippedTasks: number;
  remainingTasks: number;
  progressPercent: number;
} {
  const totalTasks = tasks.length;
  let completedTasks = 0;
  let failedTasks = 0;
  let skippedTasks = 0;
  for (const t of tasks) {
    if (t.status === 'completed') completedTasks += 1;
    else if (t.status === 'failed') failedTasks += 1;
    else if (t.status === 'skipped') skippedTasks += 1;
  }
  const doneCount = completedTasks + failedTasks + skippedTasks;
  const remainingTasks = Math.max(0, totalTasks - doneCount);
  const progressPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
  return {
    totalTasks,
    completedTasks,
    failedTasks,
    skippedTasks,
    remainingTasks,
    progressPercent,
  };
}

export function toPublicRun(run: InternalAgentRun): PublicAutonomousRun {
  const stats = computeProgressStats(run.tasks);
  const endRef = run.endedAtIso
    ? Date.parse(run.endedAtIso)
    : run.pausedAtMs !== null
    ? run.pausedAtMs
    : Date.now();
  const elapsedMs = Math.max(0, endRef - run.startedAtMs - run.pausedAccumulatedMs);
  return {
    runId: run.runId,
    title: run.title,
    prompt: run.prompt,
    status: run.status,
    phase: run.phase,
    startedAt: run.startedAtIso,
    endedAt: run.endedAtIso,
    elapsedMs,
    pausedAccumulatedMs: run.pausedAccumulatedMs,
    ...stats,
    currentTaskId: run.currentTaskId,
    tasks: run.tasks.map((t) => ({ ...t, toolsUsed: [...t.toolsUsed] })),
    toolsUsed: Array.from(run.toolsUsedSet),
    operations: run.operations.slice(0, 120),
    screenshots: run.screenshots.slice(0, 8),
    visualAnalysisNotes: run.visualAnalysisNotes.slice(0, 20),
    pendingApproval: run.approvalWaiter ? run.approvalWaiter.approval : null,
    finalReport: run.finalReport,
    lastError: run.lastError ? redactSessionSecrets(run.sessionToken, run.lastError) : '',
  };
}

function emit(run: InternalAgentRun): void {
  run.updatedAt = Date.now();
  const snapshot = toPublicRun(run);
  for (const listener of run.listeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore disconnected listener
    }
  }
}

export function getAutonomousRunForSession(
  runId: string,
  sessionToken: string,
): PublicAutonomousRun | null {
  const run = runs.get(runId);
  if (!run || run.sessionToken !== sessionToken) return null;
  return toPublicRun(run);
}

export function subscribeAutonomousRun(
  runId: string,
  sessionToken: string,
  listener: (snapshot: PublicAutonomousRun) => void,
): (() => void) | null {
  const run = runs.get(runId);
  if (!run || run.sessionToken !== sessionToken) return null;
  run.listeners.add(listener);
  listener(toPublicRun(run));
  return () => {
    run.listeners.delete(listener);
  };
}

export function pauseAutonomousRun(runId: string, sessionToken: string): PublicAutonomousRun | null {
  const run = runs.get(runId);
  if (!run || run.sessionToken !== sessionToken) return null;
  if (run.status === 'running') {
    run.status = 'paused';
    run.pausedAtMs = Date.now();
    emit(run);
  }
  return toPublicRun(run);
}

export function resumeAutonomousRun(runId: string, sessionToken: string): PublicAutonomousRun | null {
  const run = runs.get(runId);
  if (!run || run.sessionToken !== sessionToken) return null;
  if (run.status === 'paused') {
    if (run.pausedAtMs !== null) {
      run.pausedAccumulatedMs += Date.now() - run.pausedAtMs;
      run.pausedAtMs = null;
    }
    run.status = 'running';
    const waiters = run.pauseWaiters.splice(0, run.pauseWaiters.length);
    for (const w of waiters) w();
    emit(run);
  }
  return toPublicRun(run);
}

export function cancelAutonomousRun(runId: string, sessionToken: string): PublicAutonomousRun | null {
  const run = runs.get(runId);
  if (!run || run.sessionToken !== sessionToken) return null;
  if (run.status === 'completed' || run.status === 'cancelled' || run.status === 'error') {
    return toPublicRun(run);
  }
  run.cancelRequested = true;
  if (run.pausedAtMs !== null) {
    run.pausedAccumulatedMs += Date.now() - run.pausedAtMs;
    run.pausedAtMs = null;
  }
  const waiters = run.pauseWaiters.splice(0, run.pauseWaiters.length);
  for (const w of waiters) w();
  if (run.approvalWaiter) {
    const waiter = run.approvalWaiter;
    run.approvalWaiter = null;
    waiter.resolve('deny');
  }
  for (const t of run.tasks) {
    if (t.status === 'in_progress') {
      t.status = 'skipped';
      t.note = 'Cancelado pelo usuário.';
      t.completedAt = new Date().toISOString();
    }
  }
  run.status = 'cancelled';
  run.phase = 'done';
  run.currentTaskId = null;
  run.endedAtIso = new Date().toISOString();
  run.finalReport = buildFinalReport(run, 'Criação cancelada pelo usuário.');
  emit(run);
  return toPublicRun(run);
}

export function resolveAutonomousApproval(
  runId: string,
  sessionToken: string,
  approvalId: string,
  decision: 'approve' | 'deny',
): PublicAutonomousRun | null {
  const run = runs.get(runId);
  if (!run || run.sessionToken !== sessionToken) return null;
  if (!run.approvalWaiter || run.approvalWaiter.approval.approvalId !== approvalId) {
    return null;
  }
  const waiter = run.approvalWaiter;
  run.approvalWaiter = null;
  run.status = 'running';
  waiter.resolve(decision);
  emit(run);
  return toPublicRun(run);
}

export function attachManualScreenshotToRun(
  runId: string,
  sessionToken: string,
  image: ExtractedMcpImage,
  note?: string,
): PublicAutonomousRun | null {
  const run = runs.get(runId);
  if (!run || run.sessionToken !== sessionToken) return null;
  pushScreenshot(run, image, 'user_upload', undefined, note || 'Captura complementar enviada pelo usuário.');
  emit(run);
  return toPublicRun(run);
}

function pushScreenshot(
  run: InternalAgentRun,
  image: ExtractedMcpImage,
  source: 'mcp' | 'user_upload',
  toolName: string | undefined,
  note: string,
): void {
  run.latestImage = image;
  run.screenshots.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    source,
    toolName,
    mimeType: image.mimeType,
    dataUrl: `data:${image.mimeType};base64,${image.data}`,
    note,
  });
  if (run.screenshots.length > 8) {
    run.screenshots.length = 8;
  }
}

async function waitIfPaused(run: InternalAgentRun): Promise<boolean> {
  if (run.cancelRequested) return false;
  if (run.status !== 'paused') return true;
  await new Promise<void>((resolve) => {
    run.pauseWaiters.push(resolve);
  });
  return !run.cancelRequested;
}

async function requestApproval(
  run: InternalAgentRun,
  taskId: string,
  tool: RustudioTool,
  args: Record<string, unknown>,
  reason: string,
): Promise<'approve' | 'deny'> {
  if (run.cancelRequested) return 'deny';
  const approvalId = crypto.randomUUID();
  const approval: PendingAgentApproval = {
    approvalId,
    taskId,
    toolName: tool.name,
    description: tool.description,
    reason,
    args,
  };
  run.operations.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    taskId,
    toolName: tool.name,
    argsPreview: safeArgsPreview(args, run.sessionToken),
    status: 'awaiting_approval',
    summary: reason,
    durationMs: 0,
  });

  return new Promise<'approve' | 'deny'>((resolve) => {
    run.approvalWaiter = { approval, resolve };
    run.status = 'awaiting_approval';
    emit(run);
  });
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

function deriveShortTitle(prompt: string): string {
  const trimmed = prompt.trim().replace(/\s+/g, ' ');
  const cleaned = trimmed
    .replace(/^(crie|construa|faça|desenvolva|gere|build|create)\s+(um|uma|o|a)?\s*/i, '')
    .split(/[.,;]/)[0]
    .trim();
  if (!cleaned) return 'Novo Jogo Roblox';
  const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return capitalized.length > 52 ? `${capitalized.slice(0, 49)}...` : capitalized;
}

function buildFinalReport(run: InternalAgentRun, headline: string): AutonomousFinalReport {
  const pendingOrSkipped = run.tasks
    .filter((t) => t.status === 'pending' || t.status === 'skipped' || t.status === 'failed')
    .map((t) => ({
      title: t.title,
      reason: t.note || (t.status === 'failed' ? 'Falha na execução MCP.' : 'Não executada.'),
    }));

  const stats = computeProgressStats(run.tasks);
  return {
    headline,
    summary: `${stats.completedTasks} de ${stats.totalTasks} tarefa(s) concluída(s) (${stats.progressPercent}%), ${run.operations.length} operação(ões) registrada(s) no Rustudio.`,
    createdItems: Array.from(run.memory.createdItems).slice(0, 40),
    scriptsAdded: Array.from(run.memory.scriptsAdded).slice(0, 40),
    objectsCreated: Array.from(run.memory.objectsCreated).slice(0, 40),
    testsPerformed: Array.from(run.memory.testsPerformed).slice(0, 30),
    issuesFixed: Array.from(run.memory.issuesFixed).slice(0, 30),
    pendingOrSkipped,
    mcpLimitations: Array.from(run.memory.mcpLimitations).slice(0, 20),
  };
}

export interface AgentRunDependencies {
  ai: GoogleGenAI;
  connectOptions?: ConnectOptions;
}

interface PlannedTaskDraft {
  title: string;
  category: AutonomousTask['category'];
}

export function startAutonomousRun(
  params: {
    sessionToken: string;
    prompt: string;
    projectName?: string;
    projectGenre?: string;
    memories?: LongTermMemoryInput[];
    initialScreenshot?: ExtractedMcpImage | null;
  },
  deps: AgentRunDependencies,
): PublicAutonomousRun {
  const session = getRustudioSession(params.sessionToken);
  if (!session || session.status !== 'connected') {
    throw new Error(
      'Conecte ao Rustudio via JSON MCP antes de iniciar o modo de criação autônoma.',
    );
  }

  const runId = crypto.randomUUID();
  const startedAtMs = Date.now();
  const run: InternalAgentRun = {
    runId,
    sessionToken: params.sessionToken,
    title: deriveShortTitle(params.prompt),
    prompt: params.prompt.trim(),
    projectName: params.projectName,
    projectGenre: params.projectGenre,
    memories: params.memories ? params.memories.slice(0, 16) : [],
    status: 'running',
    phase: 'observing',
    startedAtMs,
    startedAtIso: new Date(startedAtMs).toISOString(),
    endedAtIso: null,
    pausedAtMs: null,
    pausedAccumulatedMs: 0,
    cancelRequested: false,
    pauseWaiters: [],
    approvalWaiter: null,
    currentTaskId: null,
    tasks: [
      {
        id: 't_observe',
        title: 'Analisando o projeto atual e acessos do editor',
        category: 'inspect',
        status: 'in_progress',
        note: '',
        startedAt: new Date(startedAtMs).toISOString(),
        completedAt: null,
        toolsUsed: [],
      },
    ],
    toolsUsedSet: new Set(),
    operations: [],
    screenshots: [],
    latestImage: null,
    visualAnalysisNotes: [],
    projectSnapshotText: '',
    memory: {
      createdItems: new Set(),
      scriptsAdded: new Set(),
      objectsCreated: new Set(),
      testsPerformed: new Set(),
      issuesFixed: new Set(),
      mcpLimitations: new Set(),
    },
    finalReport: null,
    lastError: '',
    listeners: new Set(),
    updatedAt: startedAtMs,
  };

  if (params.initialScreenshot) {
    pushScreenshot(
      run,
      params.initialScreenshot,
      'user_upload',
      undefined,
      'Captura do editor fornecida no início da construção.',
    );
  }

  runs.set(runId, run);
  void executeAutonomousLifecycle(run, deps);
  return toPublicRun(run);
}

async function recordObservedTool(
  run: InternalAgentRun,
  task: AutonomousTask,
  toolName: string,
  args: Record<string, unknown>,
  deps: AgentRunDependencies,
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  const exec = await callRustudioTool(
    run.sessionToken,
    toolName,
    args,
    true,
    deps.connectOptions,
  );
  run.toolsUsedSet.add(toolName);
  if (!task.toolsUsed.includes(toolName)) task.toolsUsed.push(toolName);
  run.operations.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    taskId: task.id,
    toolName,
    argsPreview: safeArgsPreview(args, run.sessionToken),
    status: exec.ok ? 'ok' : 'error',
    summary: exec.ok
      ? `OK (${exec.durationMs} ms)`
      : redactSessionSecrets(run.sessionToken, exec.error || 'Erro'),
    durationMs: exec.durationMs,
  });
  return exec;
}

async function observeEditor(
  run: InternalAgentRun,
  observeTask: AutonomousTask,
  deps: AgentRunDependencies,
): Promise<void> {
  const session = getRustudioSession(run.sessionToken);
  if (!session) return;
  const pieces: string[] = [];

  if (session.access.projectInfoToolName) {
    const info = await recordObservedTool(run, observeTask, session.access.projectInfoToolName, {}, deps);
    if (info.ok) {
      pieces.push(`Info do projeto (${session.access.projectInfoToolName}): ${JSON.stringify(info.result).slice(0, 1500)}`);
    }
  }

  if (session.access.explorerToolName && session.access.explorerToolName !== session.access.projectInfoToolName) {
    const tree = await recordObservedTool(run, observeTask, session.access.explorerToolName, {}, deps);
    if (tree.ok) {
      pieces.push(`Explorer (${session.access.explorerToolName}): ${JSON.stringify(tree.result).slice(0, 2500)}`);
    }
  }

  if (session.access.consoleToolName) {
    const con = await recordObservedTool(run, observeTask, session.access.consoleToolName, {}, deps);
    if (con.ok) {
      pieces.push(`Console inicial (${session.access.consoleToolName}): ${JSON.stringify(con.result).slice(0, 1500)}`);
    }
  }

  if (session.access.canCaptureScreen) {
    const cap = await captureRustudioScreenshot(run.sessionToken, deps.connectOptions);
    run.toolsUsedSet.add(session.access.screenshotToolName);
    if (!observeTask.toolsUsed.includes(session.access.screenshotToolName)) {
      observeTask.toolsUsed.push(session.access.screenshotToolName);
    }
    if (cap.ok && cap.image) {
      pushScreenshot(run, cap.image, 'mcp', cap.toolName, 'Captura inicial do editor via MCP.');
      run.visualAnalysisNotes.unshift('Captura visual inicial obtida diretamente pelo MCP do Rustudio.');
      run.operations.unshift({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        taskId: observeTask.id,
        toolName: session.access.screenshotToolName,
        argsPreview: '{}',
        status: 'ok',
        summary: `Imagem do editor capturada (${cap.durationMs} ms)`,
        durationMs: cap.durationMs,
      });
    } else if (cap.ok && cap.rawText) {
      pieces.push(`Inspeção visual (${cap.toolName}): ${cap.rawText.slice(0, 1200)}`);
    }
  } else if (!run.latestImage) {
    run.memory.mcpLimitations.add(
      'O servidor MCP do Rustudio conectado não expõe ferramenta de captura de tela. Use o envio complementar de captura no painel "Tela do Editor" para inspeção visual.',
    );
  }

  run.projectSnapshotText = pieces.join('\n\n');
  observeTask.status = 'completed';
  observeTask.note = pieces.length > 0 || run.latestImage
    ? 'Projeto inspecionado com ferramentas reais.'
    : 'Nenhuma ferramenta de leitura de projeto foi anunciada pelo servidor MCP.';
  observeTask.completedAt = new Date().toISOString();
  emit(run);
}

async function planTasksWithGemini(
  run: InternalAgentRun,
  deps: AgentRunDependencies,
): Promise<void> {
  const session = getRustudioSession(run.sessionToken);
  if (!session) return;

  const toolSummary = session.tools
    .map((t) => `- ${t.name}: ${t.description.slice(0, 120)}`)
    .join('\n');

  const inputParts: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: 'image/png' | 'image/jpeg' | 'image/webp'; data: string }
  > = [];

  if (run.latestImage) {
    inputParts.push({
      type: 'image',
      mime_type: run.latestImage.mimeType,
      data: run.latestImage.data,
    });
  }

  inputParts.push({
    type: 'text',
    text: `Pedido do usuário para construir diretamente no Rustudio:\n"${run.prompt}"

Ferramentas MCP realmente disponíveis (${session.tools.length}):
${toolSummary || '(nenhuma ferramenta listada)'}

Snapshot real observado do projeto aberto:
${run.projectSnapshotText || '(nenhum snapshot retornado pelas ferramentas)'}

Crie um plano de construção concreto em etapas curtas e executáveis (entre 6 e 12 tarefas).
Inclua título curto do projeto e as tarefas na ordem real (ex.: estrutura, mapa, sistemas principais, scripts, interfaces, testes, correção de problemas).`,
  });

  const interaction = await deps.ai.interactions.create({
    model: 'gemini-helium',
    input: inputParts,
    system_instruction:
      `Você é um agente autônomo especialista em desenvolvimento de jogos Roblox dentro do Rustudio via MCP. Responda apenas JSON válido em Português do Brasil. Não inclua tarefas de tutorial para o usuário copiar e colar: todas as tarefas devem visar execução real no editor usando as ferramentas MCP listadas.${formatMemoriesBlock(run.memories)}`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          visualObservation: { type: 'string' },
          tasks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                category: {
                  type: 'string',
                  enum: ['structure', 'map', 'scripts', 'ui', 'test', 'fix', 'other'],
                },
              },
              required: ['title', 'category'],
            },
          },
        },
        required: ['title', 'visualObservation', 'tasks'],
      },
    },
  });

  const parsed = parseJsonSafe<{
    title?: string;
    visualObservation?: string;
    tasks?: PlannedTaskDraft[];
  }>(interaction.output_text, {});

  if (parsed.title?.trim()) {
    run.title = parsed.title.trim().slice(0, 60);
  }
  if (parsed.visualObservation?.trim()) {
    run.visualAnalysisNotes.unshift(parsed.visualObservation.trim().slice(0, 500));
  }

  const planned = Array.isArray(parsed.tasks) && parsed.tasks.length > 0
    ? parsed.tasks.slice(0, 12)
    : [
        { title: 'Preparando a estrutura do jogo', category: 'structure' as const },
        { title: 'Construindo o mapa e cenários', category: 'map' as const },
        { title: 'Implementando sistemas e scripts Luau', category: 'scripts' as const },
        { title: 'Configurando interface do jogador', category: 'ui' as const },
        { title: 'Testando o jogo e lendo console', category: 'test' as const },
        { title: 'Verificando e corrigindo problemas', category: 'fix' as const },
      ];

  for (let i = 0; i < planned.length; i++) {
    run.tasks.push({
      id: `t_${i + 1}`,
      title: String(planned[i].title || `Etapa ${i + 1}`).slice(0, 120),
      category: planned[i].category || 'other',
      status: 'pending',
      note: '',
      startedAt: null,
      completedAt: null,
      toolsUsed: [],
    });
  }
  emit(run);
}

function recordMemoryFromTool(
  run: InternalAgentRun,
  task: AutonomousTask,
  toolName: string,
  args: Record<string, unknown>,
): void {
  const hint = `${toolName} ${JSON.stringify(args).slice(0, 200)}`.toLowerCase();
  const label =
    typeof args.name === 'string' && args.name.trim()
      ? args.name.trim()
      : typeof args.path === 'string' && args.path.trim()
      ? args.path.trim()
      : toolName;

  if (task.category === 'scripts' || /(script|luau)/i.test(toolName)) {
    run.memory.scriptsAdded.add(`${label} (${toolName})`);
  }
  if (task.category === 'map' || task.category === 'structure' || /(create_|spawn|part|model|folder|map|base)/i.test(toolName)) {
    run.memory.objectsCreated.add(`${label} (${toolName})`);
  }
  if (task.category === 'test' || /(play|stop|test|console|output)/i.test(toolName)) {
    run.memory.testsPerformed.add(`${label} (${toolName})`);
  }
  if (task.category === 'fix' || /(fix|patch|repair)/i.test(hint)) {
    run.memory.issuesFixed.add(`${label} (${toolName})`);
  }
  run.memory.createdItems.add(`${task.title} — ${toolName}`);
}

async function executeSingleTask(
  run: InternalAgentRun,
  task: AutonomousTask,
  deps: AgentRunDependencies,
): Promise<void> {
  const session = getRustudioSession(run.sessionToken);
  if (!session || session.status !== 'connected') {
    task.status = 'failed';
    task.note = 'Rustudio foi desconectado durante a execução.';
    task.completedAt = new Date().toISOString();
    return;
  }

  const { declarations, toolByName } = buildRustudioGeminiTools(run.sessionToken, {
    allowAllDiscovered: true,
  });
  if (declarations.length === 0) {
    task.status = 'skipped';
    task.note = 'O servidor MCP não disponibilizou ferramentas executáveis.';
    task.completedAt = new Date().toISOString();
    return;
  }

  const completedList = run.tasks
    .filter((t) => t.status === 'completed')
    .map((t) => `- [✓] ${t.title}${t.note ? ` (${t.note})` : ''}`)
    .join('\n');

  const systemInstruction = `Você é o agente autônomo do ROBLOX GAME CREATOR AI executando diretamente no Rustudio via MCP.
Pedido geral do usuário: "${run.prompt}"
Projeto: "${run.title}"

TAREFA ATUAL: "${task.title}" (categoria: ${task.category})

Tarefas já concluídas nesta sessão:
${completedList || '(nenhuma ainda)'}

Snapshot do projeto:
${run.projectSnapshotText.slice(0, 2200) || '(sem snapshot)'}

REGRAS OBRIGATÓRIAS:
- Execute a tarefa DIRETAMENTE no Rustudio usando as ferramentas MCP disponíveis (não responda apenas com tutorial ou código para copiar).
- Se precisar criar objetos/pastas/scripts/UI, chame a ferramenta MCP correspondente com código Luau completo, seguro e funcional.
- Se a tarefa for de teste ou verificação, rode as ferramentas de teste/console/captura disponíveis e leia o resultado real; se encontrar erro, corrija na hora.
- Se nenhuma ferramenta MCP disponível permitir concluir esta tarefa, explique honestamente qual recurso faltou em vez de inventar sucesso.
- Ao concluir a tarefa, responda de forma curta em Português do Brasil o que foi realmente feito.${formatMemoriesBlock(run.memories)}`;

  const inputItems: Array<unknown> = [];
  if (run.latestImage) {
    inputItems.push({
      type: 'image',
      mime_type: run.latestImage.mimeType,
      data: run.latestImage.data,
    });
  }
  inputItems.push({
    type: 'text',
    text: `Execute agora a tarefa "${task.title}" no Rustudio usando as ferramentas MCP disponíveis.`,
  });

  let conversationSteps: unknown[] = [
    { type: 'user_input', content: inputItems },
  ];
  let hadToolSuccess = false;
  let hadToolError = false;
  let hadOnlyDenials = false;
  let deniedCount = 0;
  let totalCalls = 0;
  let lastText = '';

  for (let round = 0; round < MAX_TOOL_ROUNDS_PER_TASK; round++) {
    const canContinue = await waitIfPaused(run);
    if (!canContinue) {
      task.status = 'skipped';
      task.note = 'Cancelada pelo usuário.';
      task.completedAt = new Date().toISOString();
      return;
    }

    const interaction = await deps.ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: conversationSteps as unknown as string,
      tools: declarations,
      store: false,
    });

    if (interaction.output_text?.trim()) {
      lastText = interaction.output_text.trim();
    }

    const calls = (interaction.steps ?? []).filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> =>
        step.type === 'function_call',
    );
    if (calls.length === 0) break;

    const toolResults: Array<{
      type: 'function_result';
      call_id: string;
      name: string;
      result: string;
    }> = [];

    for (const call of calls) {
      const canRunNext = await waitIfPaused(run);
      if (!canRunNext) {
        task.status = 'skipped';
        task.note = 'Cancelada pelo usuário.';
        task.completedAt = new Date().toISOString();
        return;
      }

      totalCalls += 1;
      const tool: RustudioTool | undefined = toolByName.get(call.name);
      const args =
        call.arguments && typeof call.arguments === 'object'
          ? (call.arguments as Record<string, unknown>)
          : {};

      if (!tool) {
        hadToolError = true;
        toolResults.push({
          type: 'function_result',
          call_id: call.id,
          name: call.name,
          result: JSON.stringify({ error: 'Ferramenta não encontrada no servidor MCP.' }),
        });
        continue;
      }

      // Hard confirmation gate for destructive or publish actions
      if (tool.isDestructiveOrPublish) {
        const decision = await requestApproval(
          run,
          task.id,
          tool,
          args,
          `Ação destrutiva ou de publicação detectada (${tool.name}). Confirme para continuar.`,
        );
        if (decision === 'deny') {
          deniedCount += 1;
          run.operations.unshift({
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            taskId: task.id,
            toolName: tool.name,
            argsPreview: safeArgsPreview(args, run.sessionToken),
            status: 'denied',
            summary: 'Recusado pelo usuário.',
            durationMs: 0,
          });
          toolResults.push({
            type: 'function_result',
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({ error: 'Usuário recusou esta operação destrutiva/publicação.' }),
          });
          emit(run);
          continue;
        }
      }

      const exec = await callRustudioTool(
        run.sessionToken,
        tool.name,
        args,
        true,
        deps.connectOptions,
      );
      run.toolsUsedSet.add(tool.name);
      if (!task.toolsUsed.includes(tool.name)) task.toolsUsed.push(tool.name);

      if (exec.ok) {
        hadToolSuccess = true;
        recordMemoryFromTool(run, task, tool.name, args);
        const maybeImg = extractImageFromMcpResult(exec.result);
        if (maybeImg) {
          pushScreenshot(run, maybeImg, 'mcp', tool.name, `Atualização visual após "${task.title}".`);
        }
      } else {
        hadToolError = true;
      }

      run.operations.unshift({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        taskId: task.id,
        toolName: tool.name,
        argsPreview: safeArgsPreview(args, run.sessionToken),
        status: exec.ok ? 'ok' : 'error',
        summary: exec.ok
          ? `Concluída (${exec.durationMs} ms)`
          : redactSessionSecrets(run.sessionToken, exec.error || 'Erro'),
        durationMs: exec.durationMs,
      });
      emit(run);

      toolResults.push({
        type: 'function_result',
        call_id: call.id,
        name: call.name,
        result: JSON.stringify(
          exec.ok ? exec.result : { error: redactSessionSecrets(run.sessionToken, exec.error || 'Erro') },
        ),
      });
    }

    conversationSteps = [...conversationSteps, ...(interaction.steps ?? []), ...toolResults];
  }

  hadOnlyDenials = totalCalls > 0 && deniedCount === totalCalls;

  if (hadToolSuccess) {
    task.status = 'completed';
    task.note = lastText.slice(0, 260) || 'Executada via MCP com sucesso.';
  } else if (hadOnlyDenials) {
    task.status = 'skipped';
    task.note = 'Operação recusada pelo usuário.';
  } else if (hadToolError) {
    task.status = 'failed';
    task.note = lastText.slice(0, 260) || 'Erro retornado pelo servidor MCP.';
  } else {
    task.status = 'skipped';
    task.note =
      lastText.slice(0, 260) ||
      'Nenhuma ferramenta MCP correspondente foi acionada para esta etapa.';
    if (lastText) {
      run.memory.mcpLimitations.add(`${task.title}: ${lastText.slice(0, 180)}`);
    }
  }
  task.completedAt = new Date().toISOString();

  // After mutating tasks, verify visually via screenshot tool if available
  const currentSession = getRustudioSession(run.sessionToken);
  if (
    currentSession?.access.canCaptureScreen &&
    hadToolSuccess &&
    (task.category === 'map' || task.category === 'ui' || task.category === 'structure' || task.category === 'fix')
  ) {
    run.phase = 'verifying';
    emit(run);
    const cap = await captureRustudioScreenshot(run.sessionToken, deps.connectOptions);
    if (cap.ok && cap.image) {
      pushScreenshot(run, cap.image, 'mcp', cap.toolName, `Tela atualizada após "${task.title}".`);
      run.visualAnalysisNotes.unshift(`Captura visual atualizada após concluir "${task.title}".`);
    }
  }
}

async function executeAutonomousLifecycle(
  run: InternalAgentRun,
  deps: AgentRunDependencies,
): Promise<void> {
  try {
    // 1. Observe real project & editor screen
    run.phase = 'observing';
    run.currentTaskId = run.tasks[0].id;
    emit(run);
    await observeEditor(run, run.tasks[0], deps);

    if (!(await waitIfPaused(run))) return;

    // 2. Plan concrete tasks tailored to request + real available MCP tools
    run.phase = 'planning';
    emit(run);
    await planTasksWithGemini(run, deps);

    // 3. Execute & verify loop across every planned task
    let cycles = 0;
    while (cycles < MAX_CYCLES) {
      if (!(await waitIfPaused(run))) return;
      const nextTask = run.tasks.find((t) => t.status === 'pending');
      if (!nextTask) break;

      cycles += 1;
      run.phase = 'executing';
      run.currentTaskId = nextTask.id;
      nextTask.status = 'in_progress';
      nextTask.startedAt = new Date().toISOString();
      emit(run);

      try {
        await executeSingleTask(run, nextTask, deps);
      } catch (err) {
        nextTask.status = 'failed';
        nextTask.note = redactSessionSecrets(
          run.sessionToken,
          err instanceof Error ? err.message : 'Erro inesperado nesta etapa.',
        );
        nextTask.completedAt = new Date().toISOString();
      }
      emit(run);
    }

    if (run.cancelRequested) return;

    // 4. Final report
    run.phase = 'done';
    run.currentTaskId = null;
    run.status = 'completed';
    run.endedAtIso = new Date().toISOString();
    run.finalReport = buildFinalReport(run, 'Criação finalizada!');
    emit(run);
  } catch (err) {
    if (run.cancelRequested) return;
    run.status = 'error';
    run.phase = 'done';
    run.currentTaskId = null;
    run.endedAtIso = new Date().toISOString();
    run.lastError = redactSessionSecrets(
      run.sessionToken,
      err instanceof Error ? err.message : 'Falha na execução autônoma.',
    );
    run.finalReport = buildFinalReport(run, 'Execução interrompida por erro.');
    emit(run);
  }
}

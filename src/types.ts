export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export type AppView =
  | 'overview'
  | 'builder'
  | 'scripts'
  | 'ui-builder'
  | 'media'
  | 'rustudio'
  | 'visual-tests'
  | 'store'
  | 'tools'
  | 'ai-core'
  | 'projects';

export type ProjectGenre =
  | 'simulator'
  | 'obby'
  | 'tycoon'
  | 'rpg'
  | 'horror'
  | 'shooter'
  | 'other';

export type ProjectStatus = 'draft' | 'planning' | 'building' | 'testing' | 'ready';

export type ScriptClassName = 'Script' | 'LocalScript' | 'ModuleScript';

export type ScriptCategory =
  | 'economy'
  | 'datastore'
  | 'npc'
  | 'pet'
  | 'shop'
  | 'event'
  | 'gamepass'
  | 'leaderstats'
  | 'rarity'
  | 'ui'
  | 'other';

export type UiType =
  | 'shop'
  | 'inventory'
  | 'menu'
  | 'hud'
  | 'rebirth'
  | 'upgrades'
  | 'progress';

export type ChatMode = 'builder' | 'chat' | 'teacher' | 'visual' | 'tester';

export type AssetKind =
  | 'thumbnail'
  | 'icon'
  | 'gamepass'
  | 'description'
  | 'update'
  | 'idea'
  | 'visual_report'
  | 'test_report'
  | 'store_audit';

export interface GameProject {
  id: string;
  ownerId: string;
  name: string;
  genre: ProjectGenre;
  description: string;
  status: ProjectStatus;
  studioPlaceName?: string;
  planSummary?: string;
  thumbnailUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectScript {
  id: string;
  projectId: string;
  ownerId: string;
  name: string;
  className: ScriptClassName;
  location: string;
  category: ScriptCategory;
  description?: string;
  code: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectUiScreen {
  id: string;
  projectId: string;
  ownerId: string;
  name: string;
  uiType: UiType;
  luauCode: string;
  instanceSummary?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  projectId: string;
  ownerId: string;
  role: 'user' | 'assistant';
  mode: ChatMode;
  content: string;
  createdAt?: unknown;
}

export interface ProjectAsset {
  id: string;
  projectId: string;
  ownerId: string;
  kind: AssetKind;
  title: string;
  prompt?: string;
  content?: string;
  previewUrl?: string;
  createdAt?: unknown;
}

export interface HistoryEvent {
  id: string;
  projectId: string;
  ownerId: string;
  action: string;
  summary: string;
  createdAt?: unknown;
}

export interface GamePlan {
  title: string;
  genre: ProjectGenre;
  overview: string;
  mapPlan: Array<{ zone: string; purpose: string; keyObjects: string }>;
  folders: string[];
  systems: Array<{ name: string; summary: string }>;
  scripts: Array<{
    name: string;
    className: ScriptClassName;
    location: string;
    category: ScriptCategory;
    description: string;
  }>;
  uiScreens: Array<{ name: string; uiType: UiType; purpose: string }>;
  storeQueries: string[];
  testChecklist: string[];
}

export interface GeneratedScriptResult {
  name: string;
  className: ScriptClassName;
  location: string;
  category: ScriptCategory;
  description: string;
  setupSteps: string[];
  code: string;
}

export interface UiBuildResult {
  name: string;
  location: string;
  summary: string;
  responsiveNotes: string;
  elements: Array<{ instanceName: string; className: string; parent: string; role: string }>;
  previewItems: Array<{ title: string; subtitle: string; actionLabel: string; accentHex: string }>;
  luauCode: string;
}

export interface VisionReport {
  summary: string;
  goalComparison: string;
  elementsDetected: string[];
  issues: Array<{
    severity: 'critical' | 'warning' | 'suggestion';
    area: string;
    description: string;
    fix: string;
  }>;
  recommendedAction: string;
}

export type RustudioTransport = 'streamable-http' | 'sse' | 'unknown';

export interface RustudioTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  isImportant: boolean;
  isDestructiveOrPublish: boolean;
  readOnlyHint: boolean;
}

export interface RustudioAccessCapabilities {
  canInspectProject: boolean;
  canCaptureScreen: boolean;
  canExecuteLuau: boolean;
  canEditScripts: boolean;
  canModifyWorld: boolean;
  canRunTests: boolean;
  canReadConsole: boolean;
  canPublish: boolean;
  screenshotToolName: string;
  projectInfoToolName: string;
  consoleToolName: string;
  explorerToolName: string;
}

export interface RustudioLogEntry {
  timestamp: string;
  level: 'info' | 'ok' | 'warn' | 'error';
  message: string;
}

export interface PublicRustudioStatus {
  connected: boolean;
  connectionVerified: boolean;
  status: 'disconnected' | 'connecting' | 'connected' | 'error';
  serverName: string;
  host: string;
  urlPreview: string;
  declaredType: string;
  transport: RustudioTransport;
  headerNames: string[];
  hasAuth: boolean;
  protocolVersion: string;
  remoteServerName: string;
  remoteServerVersion: string;
  openProjectName: string;
  access: RustudioAccessCapabilities;
  capabilities: Record<string, unknown>;
  lastError: string;
  lastLatencyMs: number | null;
  tools: RustudioTool[];
  logs: RustudioLogEntry[];
}

export interface PendingRustudioCall {
  callId: string;
  toolName: string;
  description: string;
  isImportant: boolean;
  args: Record<string, unknown>;
}

export interface RustudioToolTraceItem {
  toolName: string;
  status: string;
  summary: string;
  durationMs?: number;
}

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

export interface StoreItem {
  id: number;
  name: string;
  description: string;
  hasScripts: boolean | null;
  updatedUtc?: string;
  creatorName: string;
  isVerifiedCreator?: boolean;
  storeUrl: string;
}

export const APP_VERSION = '1.0.0';

export interface UpdateCheckResult {
  configured: boolean;
  repo: string;
  currentVersion: string;
  latestVersion?: string;
  updateAvailable: boolean;
  releaseTitle?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  apkDownloadUrl?: string;
  message?: string;
}


export const SHOWCASE_IMAGES = {
  hero: '/src/assets/images/hero_studio_preview_1797644924867.jpg',
  mining: '/src/assets/images/thumb_mining_sim_1797644925579.jpg',
  obby: '/src/assets/images/thumb_obby_tower_1797644926237.jpg',
  tycoon: '/src/assets/images/thumb_tycoon_city_1797644926847.jpg',
} as const;

export const GENRE_LABELS: Record<ProjectGenre, string> = {
  simulator: 'Simulador',
  obby: 'Obby / Parkour',
  tycoon: 'Tycoon',
  rpg: 'RPG / Aventura',
  horror: 'Terror',
  shooter: 'Shooter',
  other: 'Outro',
};

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  draft: 'Rascunho',
  planning: 'Planejamento',
  building: 'Construção',
  testing: 'Testes',
  ready: 'Pronto',
};

export const SCRIPT_CATEGORY_LABELS: Record<ScriptCategory, string> = {
  economy: 'Economia / Dinheiro',
  datastore: 'DataStore',
  npc: 'NPCs / IA',
  pet: 'Pets',
  shop: 'Lojas',
  event: 'Eventos / Remote',
  gamepass: 'Gamepasses',
  leaderstats: 'Leaderstats',
  rarity: 'Raridade / RNG',
  ui: 'Interfaces',
  other: 'Outro',
};

// ---------- Sovereign AI Core, Long-Term Memory & Benchmarks ----------

export type AiEngineKind = 'proprietary-local' | 'cloud-bootstrap';

export type AiMemoryCategory =
  | 'architecture'
  | 'luau'
  | 'fixes'
  | 'preferences'
  | 'systems'
  | 'visual'
  | 'other';

export interface AiMemoryItem {
  id: string;
  ownerId: string;
  title: string;
  category: AiMemoryCategory;
  content: string;
  source?: string;
  enabled: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const AI_MEMORY_CATEGORY_LABELS: Record<AiMemoryCategory, string> = {
  architecture: 'Arquitetura',
  luau: 'Convenções Luau',
  fixes: 'Correções / Bugs',
  preferences: 'Preferências',
  systems: 'Sistemas de Jogo',
  visual: 'Visual & UI',
  other: 'Geral',
};

export type AiTrainingMethod =
  | 'bootstrap'
  | 'lora'
  | 'qlora'
  | 'full_finetune'
  | 'distillation'
  | 'pretraining';

export type AiVersionStatus =
  | 'draft'
  | 'evaluated'
  | 'candidate'
  | 'active'
  | 'rejected';

export interface AiModelVersionRecord {
  id: string;
  ownerId: string;
  versionTag: string;
  baseModel: string;
  trainingMethod: AiTrainingMethod;
  status: AiVersionStatus;
  benchmarkScore?: number;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AiCoreStatus {
  identity: string;
  version: string;
  activeEngine: AiEngineKind;
  activeEngineLabel: string;
  proprietaryServerConfigured: boolean;
  proprietaryModelName: string;
  bootstrapAvailable: boolean;
  freePolicy: {
    alwaysFree: true;
    subscriptionsAllowed: false;
    creditsOrTokensRequired: false;
    artificialMessageLimits: false;
    artificialProjectLimits: false;
    artificialScriptLimits: false;
    artificialMapLimits: false;
    paidFeatureLocks: false;
    note: string;
  };
  capabilities: Array<{
    key: string;
    label: string;
    status: 'active' | 'ready_architecture' | 'requires_external_gpu';
    detail: string;
  }>;
  externalRequirements: string[];
}

export interface BenchmarkCatalogTask {
  id: string;
  title: string;
  category: string;
  categoryLabel: string;
  difficulty: 'intermediário' | 'avançado' | 'especialista';
  passThreshold: number;
  criteriaCount: number;
}

export interface ReferenceModelComparison {
  name: string;
  status: 'unverified' | 'baseline';
  overallScore: number | null;
  note: string;
}

export interface BenchmarkTaskResult {
  taskId: string;
  title: string;
  category: string;
  categoryLabel: string;
  score: number;
  passed: boolean;
  latencyMs: number;
  criteria: Array<{ id: string; label: string; passed: boolean; weight: number }>;
  responsePreview: string;
  error?: string;
}

export interface BenchmarkSuiteRunResult {
  versionTag: string;
  engine: AiEngineKind;
  executedAt: string;
  totalTasks: number;
  passedTasks: number;
  overallScore: number;
  totalDurationMs: number;
  categoryScores: Record<string, number>;
  results: BenchmarkTaskResult[];
}

export interface SavedAiBenchmarkRun {
  id: string;
  ownerId: string;
  versionTag: string;
  engine: AiEngineKind;
  totalTasks: number;
  passedTasks: number;
  overallScore: number;
  totalDurationMs: number;
  summaryJson: string;
  createdAt?: unknown;
}

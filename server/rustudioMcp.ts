/**
 * Clean JSON-Configured Rustudio Cloud MCP Client
 *
 * Implements the official Model Context Protocol (MCP) over HTTP:
 *   - Streamable HTTP transport (`POST` JSON-RPC 2.0 + `Mcp-Session-Id`, JSON or SSE frames)
 *   - Legacy HTTP+SSE transport fallback (`GET` event stream + `event: endpoint` + `POST`)
 *
 * Security invariants:
 *   - Strict HTTPS enforcement + DNS/SSRF validation (blocks loopback/private/link-local hosts).
 *   - Header validation (blocks CRLF injection and hop-by-hop headers).
 *   - Credentials/tokens exist strictly in backend memory scoped to an opaque session token.
 *   - Tokens are NEVER returned to the frontend, NEVER logged, and NEVER echoed inside error strings.
 *   - Important/destructive tools always require explicit user confirmation before execution.
 *   - Disconnect sends HTTP DELETE (when sessionId exists) and wipes credentials from memory.
 */

import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

export type RustudioTransport = 'streamable-http' | 'sse' | 'unknown';

export interface ParsedMcpServerConfig {
  serverName: string;
  declaredType: string;
  url: string;
  headers: Record<string, string>;
  headerNames: string[];
  hasAuthHeader: boolean;
}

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

interface StoredRustudioSession {
  sessionToken: string;
  serverName: string;
  declaredType: string;
  url: string;
  headers: Record<string, string>;
  headerNames: string[];
  transport: RustudioTransport;
  mcpSessionId: string | null;
  ssePostEndpoint: string | null;
  protocolVersion: string;
  remoteServerName: string;
  remoteServerVersion: string;
  openProjectName: string;
  connectionVerified: boolean;
  access: RustudioAccessCapabilities;
  capabilities: Record<string, unknown>;
  status: 'disconnected' | 'connecting' | 'connected' | 'error';
  lastError: string;
  lastLatencyMs: number | null;
  tools: RustudioTool[];
  logs: RustudioLogEntry[];
  updatedAt: number;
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

export interface ConnectOptions {
  /** Strictly for automated local loopback integration tests — never read from HTTP input. */
  allowLoopbackForTest?: boolean;
}

const sessions = new Map<string, StoredRustudioSession>();
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 25_000;

const FORBIDDEN_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'transfer-encoding',
  'keep-alive',
  'upgrade',
  'proxy-authorization',
  'cookie',
  'set-cookie',
]);

const IMPORTANT_OP_REGEX =
  /(delete|destroy|remove|drop|clear|wipe|reset|publish|deploy|upload|overwrite|replace|run_luau|run_code|exec|eval|write|edit|update|patch|modify|set_|create_|insert_|build_|spawn|rename|move|save|stop|play|resize|scale)/i;

const DESTRUCTIVE_OR_PUBLISH_REGEX =
  /(delete|destroy|remove_all|drop|clear_workspace|wipe|reset_place|publish|deploy_place|upload_place|save_to_roblox|overwrite_all)/i;

const READONLY_PREFIX_REGEX =
  /^(read_|get_|list_|inspect_|search_|find_|query_|describe_|status|ping|console_output|fetch_|check_|capture_|screenshot|take_screenshot|viewport)/i;

export function emptyAccessCapabilities(): RustudioAccessCapabilities {
  return {
    canInspectProject: false,
    canCaptureScreen: false,
    canExecuteLuau: false,
    canEditScripts: false,
    canModifyWorld: false,
    canRunTests: false,
    canReadConsole: false,
    canPublish: false,
    screenshotToolName: '',
    projectInfoToolName: '',
    consoleToolName: '',
    explorerToolName: '',
  };
}

export function deriveAccessCapabilities(tools: RustudioTool[]): RustudioAccessCapabilities {
  const access = emptyAccessCapabilities();
  for (const t of tools) {
    const hay = `${t.name} ${t.description}`.toLowerCase();
    if (!access.screenshotToolName && /(screenshot|capture_screen|capture_viewport|capture_editor|take_screenshot|screen_capture|capture_frame|grab_screen|render_view|viewport_image)/i.test(hay)) {
      access.canCaptureScreen = true;
      access.screenshotToolName = t.name;
    } else if (/(capture_profile|screenshot|viewport|screen)/i.test(t.name) && /(image|png|jpg|webp|screenshot|viewport|capture)/i.test(hay)) {
      access.canCaptureScreen = true;
      if (!access.screenshotToolName) access.screenshotToolName = t.name;
    }
    if (!access.explorerToolName && /(explorer|hierarchy|tree|workspace|children|list_objects|list_instances|get_tree|inspect_project|scene_tree)/i.test(hay)) {
      access.canInspectProject = true;
      access.explorerToolName = t.name;
    }
    if (!access.projectInfoToolName && /(project_info|place_info|open_place|current_place|get_project|get_place|editor_status|studio_info|session_info)/i.test(hay)) {
      access.canInspectProject = true;
      access.projectInfoToolName = t.name;
    }
    if (/(run_luau|run_code|execute_luau|exec_luau|eval_luau|execute_script|run_script)/i.test(hay)) {
      access.canExecuteLuau = true;
    }
    if (/(script|luau|source|edit_script|write_script|create_script|patch_script|insert_script)/i.test(hay)) {
      access.canEditScripts = true;
    }
    if (/(create_|insert_|build_|spawn|part|model|folder|move_|resize|scale|set_prop|property|transform|delete_|remove_|ui|gui|frame)/i.test(hay)) {
      access.canModifyWorld = true;
    }
    if (/(play|stop|test|simulate|run_test|start_play|playtest)/i.test(hay)) {
      access.canRunTests = true;
    }
    if (!access.consoleToolName && /(console|output|get_logs|read_log|diagnostics|errors|warnings)/i.test(hay)) {
      access.canReadConsole = true;
      access.consoleToolName = t.name;
    }
    if (/(publish|deploy|upload_place|save_to_roblox)/i.test(hay)) {
      access.canPublish = true;
    }
  }
  return access;
}

export function classifyToolImportance(
  name: string,
  description: string,
  annotations?: unknown,
): { isImportant: boolean; isDestructiveOrPublish: boolean; readOnlyHint: boolean } {
  const ann =
    annotations && typeof annotations === 'object'
      ? (annotations as { readOnlyHint?: boolean; destructiveHint?: boolean })
      : {};
  const isDestrRegex = DESTRUCTIVE_OR_PUBLISH_REGEX.test(name);
  if (ann.destructiveHint === true || isDestrRegex) {
    // Note: some MCP servers mark run_luau as destructiveHint: true even though it's the core build tool.
    // We still keep isImportant=true for manual execution, and only flag delete/destroy/clear/publish as hard gate.
    const hardDestructive =
      isDestrRegex ||
      /\b(delete|destroy|wipe|clear all|drop|publish|deploy|overwrite all)\b/i.test(`${name} ${description}`);
    return { isImportant: true, isDestructiveOrPublish: hardDestructive, readOnlyHint: false };
  }
  if (ann.readOnlyHint === true) {
    return { isImportant: false, isDestructiveOrPublish: false, readOnlyHint: true };
  }
  if (READONLY_PREFIX_REGEX.test(name)) {
    const mutatingDesc = /(delete|destroy|publish|overwrite|execute code|modify)/i.test(description);
    return {
      isImportant: mutatingDesc,
      isDestructiveOrPublish: /(delete|destroy|publish)/i.test(description),
      readOnlyHint: !mutatingDesc,
    };
  }
  const isImp = IMPORTANT_OP_REGEX.test(name);
  return { isImportant: isImp, isDestructiveOrPublish: isDestrRegex, readOnlyHint: !isImp };
}

export function redactSessionSecrets(sessionToken: string | null, text: string): string {
  const session = getRustudioSession(sessionToken);
  if (!session) return redactSecrets(text, {});
  return redactSecrets(text, session.headers);
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrBlockedIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

export async function validateSafeUrl(
  rawUrl: string,
  options?: ConnectOptions,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('A URL informada na configuração JSON não é válida.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Não inclua usuário ou senha dentro da URL. Use o campo "headers".');
  }

  if (options?.allowLoopbackForTest) {
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Protocolo não suportado.');
    }
    return parsed;
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Por segurança, a URL do servidor MCP precisa usar HTTPS (https://).');
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new Error('Endereços locais (localhost) não são permitidos a partir do servidor remoto. Use a URL HTTPS pública do relay do Rustudio.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('Endereços IP privados ou reservados são bloqueados por segurança.');
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length) {
      throw new Error('Não foi possível resolver o domínio do servidor MCP.');
    }
    for (const rec of records) {
      if (isPrivateOrBlockedIp(rec.address)) {
        throw new Error('O domínio informado resolve para um IP privado/interno bloqueado por segurança.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('bloqueado')) {
      throw err;
    }
    throw new Error(`Não foi possível resolver o endereço "${host}". Verifique a URL do relay.`);
  }

  return parsed;
}

function validateAndSanitizeHeaders(rawHeaders: unknown): Record<string, string> {
  if (rawHeaders === undefined || rawHeaders === null) return {};
  if (typeof rawHeaders !== 'object' || Array.isArray(rawHeaders)) {
    throw new Error('O campo "headers" deve ser um objeto JSON chave/valor.');
  }
  const clean: Record<string, string> = {};
  const entries = Object.entries(rawHeaders as Record<string, unknown>);
  if (entries.length > 15) {
    throw new Error('Número máximo de cabeçalhos excedido (limite: 15).');
  }
  for (const [rawKey, rawVal] of entries) {
    const key = rawKey.trim();
    if (!/^[a-zA-Z0-9-]{1,64}$/.test(key)) {
      throw new Error(`Nome de cabeçalho inválido: "${key}".`);
    }
    if (FORBIDDEN_HEADERS.has(key.toLowerCase())) {
      throw new Error(`O cabeçalho "${key}" não é permitido por segurança.`);
    }
    if (typeof rawVal !== 'string') {
      throw new Error(`O valor do cabeçalho "${key}" deve ser uma string.`);
    }
    if (/[\r\n]/.test(rawVal) || rawVal.length > 4096) {
      throw new Error(`Valor inválido no cabeçalho "${key}".`);
    }
    clean[key] = rawVal.trim();
  }
  return clean;
}

function redactSecrets(text: string, secretHeaders: Record<string, string>): string {
  let out = text;
  for (const value of Object.values(secretHeaders)) {
    const trimmed = value.trim();
    if (trimmed.length >= 6) {
      out = out.split(trimmed).join('[REDIGIDO]');
    }
    const bare = trimmed.replace(/^Bearer\s+/i, '').trim();
    if (bare.length >= 6) {
      out = out.split(bare).join('[REDIGIDO]');
    }
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDIGIDO]');
  return out;
}

function appendLog(
  session: StoredRustudioSession,
  level: RustudioLogEntry['level'],
  message: string,
): void {
  const safeMsg = redactSecrets(message, session.headers).slice(0, 400);
  session.logs.unshift({
    timestamp: new Date().toISOString(),
    level,
    message: safeMsg,
  });
  if (session.logs.length > 60) {
    session.logs.length = 60;
  }
}

export function parseMcpJsonConfig(rawInput: string): ParsedMcpServerConfig {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Cole a configuração JSON MCP do Rustudio antes de conectar.');
  }
  if (trimmed.length > 32_000) {
    throw new Error('A configuração JSON excede o tamanho máximo permitido.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('JSON inválido. Verifique chaves, aspas e vírgulas da configuração colada.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('A configuração precisa ser um objeto JSON.');
  }

  const root = parsed as Record<string, unknown>;
  let serverName = 'rustudio';
  let serverObj: Record<string, unknown> | null = null;

  // Support standard `{ "mcpServers": { "<name>": { ... } } }` and `{ "servers": { "<name>": { ... } } }`
  const mapCandidate =
    root.mcpServers && typeof root.mcpServers === 'object' && !Array.isArray(root.mcpServers)
      ? (root.mcpServers as Record<string, unknown>)
      : root.servers && typeof root.servers === 'object' && !Array.isArray(root.servers)
      ? (root.servers as Record<string, unknown>)
      : null;

  if (mapCandidate) {
    const keys = Object.keys(mapCandidate);
    if (keys.length === 0) {
      throw new Error('O objeto "mcpServers" está vazio. Inclua a definição do servidor Rustudio.');
    }
    const preferred =
      keys.find((k) => k.toLowerCase().includes('rustudio')) || keys[0];
    const candidate = mapCandidate[preferred];
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      throw new Error(`A entrada "${preferred}" em "mcpServers" deve ser um objeto JSON.`);
    }
    serverName = preferred.slice(0, 80);
    serverObj = candidate as Record<string, unknown>;
  } else if (typeof root.url === 'string' || typeof root.command === 'string') {
    serverName = typeof root.name === 'string' && root.name.trim() ? root.name.trim().slice(0, 80) : 'rustudio';
    serverObj = root;
  } else {
    throw new Error(
      'Formato MCP não reconhecido. Cole um JSON contendo "mcpServers": { "rustudio": { "type": "http", "url": "...", "headers": { ... } } }.',
    );
  }

  if (typeof serverObj.command === 'string' && !serverObj.url) {
    throw new Error(
      'Esta configuração usa transporte local "stdio" (command). Para conectar pela web, forneça a configuração HTTP/HTTPS do Cloud MCP Relay do Rustudio com o campo "url".',
    );
  }

  if (typeof serverObj.url !== 'string' || !serverObj.url.trim()) {
    throw new Error('O campo obrigatório "url" não foi encontrado na configuração MCP.');
  }

  const rawType =
    typeof serverObj.type === 'string'
      ? serverObj.type
      : typeof serverObj.transport === 'string'
      ? serverObj.transport
      : 'auto';
  const declaredType = rawType.trim().toLowerCase();

  if (declaredType === 'stdio') {
    throw new Error(
      'O transporte "stdio" não pode ser executado remotamente no backend. Use a configuração HTTP ("type": "http" ou "sse") do Rustudio Cloud MCP Relay.',
    );
  }

  const headers = validateAndSanitizeHeaders(serverObj.headers);
  const headerNames = Object.keys(headers);
  const hasAuthHeader = headerNames.some(
    (k) => k.toLowerCase() === 'authorization' || k.toLowerCase().includes('key') || k.toLowerCase().includes('token'),
  );

  return {
    serverName,
    declaredType,
    url: serverObj.url.trim(),
    headers,
    headerNames,
    hasAuthHeader,
  };
}

function pruneSessions(): void {
  const cutoff = Date.now() - SESSION_TTL_MS;
  for (const [token, s] of sessions.entries()) {
    if (s.updatedAt < cutoff) {
      s.headers = {};
      sessions.delete(token);
    }
  }
}

export function createRustudioSession(): string {
  pruneSessions();
  const sessionToken = crypto.randomBytes(24).toString('base64url');
  sessions.set(sessionToken, {
    sessionToken,
    serverName: '',
    declaredType: '',
    url: '',
    headers: {},
    headerNames: [],
    transport: 'unknown',
    mcpSessionId: null,
    ssePostEndpoint: null,
    protocolVersion: '',
    remoteServerName: '',
    remoteServerVersion: '',
    openProjectName: '',
    connectionVerified: false,
    access: emptyAccessCapabilities(),
    capabilities: {},
    status: 'disconnected',
    lastError: '',
    lastLatencyMs: null,
    tools: [],
    logs: [],
    updatedAt: Date.now(),
  });
  return sessionToken;
}

export function getRustudioSession(sessionToken: string | null): StoredRustudioSession | null {
  if (!sessionToken || !/^[a-zA-Z0-9_-]{24,128}$/.test(sessionToken)) return null;
  const s = sessions.get(sessionToken);
  if (!s) return null;
  s.updatedAt = Date.now();
  return s;
}

export function toPublicRustudioStatus(session: StoredRustudioSession): PublicRustudioStatus {
  let host = '';
  let urlPreview = '';
  if (session.url) {
    try {
      const u = new URL(session.url);
      host = u.host;
      urlPreview = `${u.protocol}//${u.host}${u.pathname}`;
    } catch {
      urlPreview = '';
    }
  }
  return {
    connected: session.status === 'connected',
    connectionVerified: session.connectionVerified,
    status: session.status,
    serverName: session.serverName,
    host,
    urlPreview,
    declaredType: session.declaredType,
    transport: session.transport,
    headerNames: [...session.headerNames],
    hasAuth: session.headerNames.some(
      (k) => k.toLowerCase() === 'authorization' || k.toLowerCase().includes('key') || k.toLowerCase().includes('token'),
    ),
    protocolVersion: session.protocolVersion,
    remoteServerName: session.remoteServerName,
    remoteServerVersion: session.remoteServerVersion,
    openProjectName: session.openProjectName,
    access: session.access,
    capabilities: session.capabilities,
    lastError: session.lastError ? redactSecrets(session.lastError, session.headers) : '',
    lastLatencyMs: session.lastLatencyMs,
    tools: session.tools,
    logs: session.logs,
  };
}

function parseSseJsonRpc(bodyText: string, expectedId: number): Record<string, unknown> | null {
  const lines = bodyText.split(/\r?\n/);
  let fallback: Record<string, unknown> | null = null;
  for (const line of lines) {
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const obj = JSON.parse(payload) as Record<string, unknown>;
      if (obj.id === expectedId) return obj;
      fallback = obj;
    } catch {
      // ignore non-JSON SSE keepalives
    }
  }
  return fallback;
}

async function postStreamableRpc(
  session: StoredRustudioSession,
  payload: Record<string, unknown>,
  options?: ConnectOptions,
): Promise<{ status: number; sessionHeader: string | null; json: Record<string, unknown> | null; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const reqHeaders: Record<string, string> = {
      ...session.headers,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (session.mcpSessionId) {
      reqHeaders['Mcp-Session-Id'] = session.mcpSessionId;
    }
    const targetUrl = await validateSafeUrl(session.url, options);
    const res = await fetch(targetUrl.toString(), {
      method: 'POST',
      headers: reqHeaders,
      body: JSON.stringify(payload),
      signal: controller.signal,
      redirect: 'error',
    });
    const sessionHeader = res.headers.get('mcp-session-id');
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text();
    let json: Record<string, unknown> | null = null;

    if (rawText.trim()) {
      if (contentType.includes('text/event-stream')) {
        json = parseSseJsonRpc(rawText, Number(payload.id || 0));
      } else {
        try {
          json = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
          json = null;
        }
      }
    }
    return { status: res.status, sessionHeader, json, rawText };
  } finally {
    clearTimeout(timer);
  }
}

async function sendStreamableNotification(
  session: StoredRustudioSession,
  method: string,
  params: Record<string, unknown>,
  options?: ConnectOptions,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const reqHeaders: Record<string, string> = {
      ...session.headers,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (session.mcpSessionId) {
      reqHeaders['Mcp-Session-Id'] = session.mcpSessionId;
    }
    const targetUrl = await validateSafeUrl(session.url, options);
    await fetch(targetUrl.toString(), {
      method: 'POST',
      headers: reqHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', method, params }),
      signal: controller.signal,
      redirect: 'error',
    });
  } catch {
    // Some MCP servers reply 202/204 or ignore initialized notification gracefully
  } finally {
    clearTimeout(timer);
  }
}

function formatHttpFailure(status: number, rawText: string, secretHeaders: Record<string, string>): string {
  const snippet = redactSecrets(rawText.slice(0, 260).replace(/\s+/g, ' ').trim(), secretHeaders);
  if (status === 401 || status === 403) {
    return `Autenticação rejeitada (HTTP ${status}). Verifique se o token Bearer ou cabeçalho de autorização está válido e não expirou.`;
  }
  if (status === 402) {
    return `O relay remoto retornou HTTP 402 (serviço suspenso ou limite de plano atingido). ${snippet}`;
  }
  if (status === 404) {
    return `Endpoint MCP não encontrado (HTTP 404). Confirme a URL exata do relay na configuração JSON.`;
  }
  return `O servidor MCP respondeu HTTP ${status}${snippet ? `: ${snippet}` : '.'}`;
}

async function probeSseTransport(
  session: StoredRustudioSession,
  options?: ConnectOptions,
): Promise<{ ok: boolean; endpoint?: string; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const targetUrl = await validateSafeUrl(session.url, options);
    const res = await fetch(targetUrl.toString(), {
      method: 'GET',
      headers: {
        ...session.headers,
        Accept: 'text/event-stream',
      },
      signal: controller.signal,
      redirect: 'error',
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return { ok: false, error: formatHttpFailure(res.status, txt, session.headers) };
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('text/event-stream') || !res.body) {
      return { ok: false, error: 'O servidor não expôs um stream SSE (Content-Type: text/event-stream).' };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (let i = 0; i < 8; i++) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const match = buffer.match(/event:\s*endpoint\s*\r?\ndata:\s*(.+)/i);
      if (match) {
        const rawEp = match[1].trim();
        const resolved = new URL(rawEp, targetUrl);
        if (resolved.origin !== targetUrl.origin) {
          await reader.cancel().catch(() => {});
          return { ok: false, error: 'Endpoint SSE apontou para origem externa diferente (bloqueado por segurança).' };
        }
        await reader.cancel().catch(() => {});
        return { ok: true, endpoint: resolved.toString() };
      }
    }
    await reader.cancel().catch(() => {});
    return { ok: false, error: 'Stream SSE aberto, porém o servidor não enviou o evento "endpoint".' };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? redactSecrets(err.message, session.headers) : 'Erro ao testar transporte SSE.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function discoverToolsOverStreamable(
  session: StoredRustudioSession,
  options?: ConnectOptions,
): Promise<RustudioTool[]> {
  const discovered: RustudioTool[] = [];
  let cursor: string | undefined = undefined;
  let seq = 10;

  for (let page = 0; page < 5; page++) {
    const res = await postStreamableRpc(
      session,
      {
        jsonrpc: '2.0',
        id: seq++,
        method: 'tools/list',
        params: cursor ? { cursor } : {},
      },
      options,
    );
    if (res.status < 200 || res.status >= 300) {
      throw new Error(formatHttpFailure(res.status, res.rawText, session.headers));
    }
    if (res.json?.error) {
      const errObj = res.json.error as { message?: string };
      throw new Error(errObj.message || 'O servidor MCP retornou erro em tools/list.');
    }
    const result = res.json?.result as { tools?: unknown[]; nextCursor?: string } | undefined;
    if (Array.isArray(result?.tools)) {
      for (const raw of result.tools) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as {
          name?: unknown;
          description?: unknown;
          inputSchema?: unknown;
          annotations?: unknown;
        };
        const name = String(item.name || '').trim().slice(0, 100);
        if (!name) continue;
        const description = String(item.description || '').slice(0, 500);
        const inputSchema =
          item.inputSchema && typeof item.inputSchema === 'object' && !Array.isArray(item.inputSchema)
            ? (item.inputSchema as Record<string, unknown>)
            : { type: 'object', properties: {} };
        const cls = classifyToolImportance(name, description, item.annotations);
        discovered.push({
          name,
          description,
          inputSchema,
          isImportant: cls.isImportant,
          isDestructiveOrPublish: cls.isDestructiveOrPublish,
          readOnlyHint: cls.readOnlyHint,
        });
      }
    }
    if (typeof result?.nextCursor === 'string' && result.nextCursor.trim()) {
      cursor = result.nextCursor;
    } else {
      break;
    }
  }

  return discovered;
}

async function performHandshakeAndDiscover(
  session: StoredRustudioSession,
  options?: ConnectOptions,
): Promise<PublicRustudioStatus> {
  const started = Date.now();
  session.status = 'connecting';
  session.lastError = '';
  session.tools = [];
  session.mcpSessionId = null;
  session.ssePostEndpoint = null;

  try {
    // Try Streamable HTTP MCP initialization first (modern default for `type: "http"`)
    let initRes = await postStreamableRpc(
      session,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'RobloxGameCreatorAI', version: '1.0.0' },
        },
      },
      options,
    );

    // Some MCP servers still speak 2024-11-05
    if (initRes.status >= 400 && initRes.status < 500 && initRes.status !== 401 && initRes.status !== 403 && initRes.status !== 404) {
      initRes = await postStreamableRpc(
        session,
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'initialize',
          params: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'RobloxGameCreatorAI', version: '1.0.0' },
          },
        },
        options,
      );
    }

    if (initRes.status >= 200 && initRes.status < 300 && initRes.json && !initRes.json.error) {
      session.transport = 'streamable-http';
      if (initRes.sessionHeader) {
        session.mcpSessionId = initRes.sessionHeader;
      }
      const result = initRes.json.result as {
        protocolVersion?: string;
        capabilities?: Record<string, unknown>;
        serverInfo?: { name?: string; version?: string };
      } | undefined;
      session.protocolVersion = String(result?.protocolVersion || '2025-03-26');
      session.capabilities = result?.capabilities && typeof result.capabilities === 'object' ? result.capabilities : {};
      session.remoteServerName = String(result?.serverInfo?.name || session.serverName).slice(0, 100);
      session.remoteServerVersion = String(result?.serverInfo?.version || '').slice(0, 40);

      await sendStreamableNotification(session, 'notifications/initialized', {}, options);
      const tools = await discoverToolsOverStreamable(session, options);
      session.tools = tools;
      session.access = deriveAccessCapabilities(tools);
      session.openProjectName = '';
      session.status = 'connected';
      session.connectionVerified = true;

      // Probe real open project name ONLY if the MCP server exposes a read-only project/place info tool
      if (session.access.projectInfoToolName) {
        const probeTool = tools.find((t) => t.name === session.access.projectInfoToolName);
        if (probeTool && !probeTool.isDestructiveOrPublish && probeTool.readOnlyHint) {
          try {
            const infoRes = await postStreamableRpc(
              session,
              {
                jsonrpc: '2.0',
                id: 99,
                method: 'tools/call',
                params: { name: probeTool.name, arguments: {} },
              },
              options,
            );
            const rawResult = infoRes.json?.result;
            const extracted = extractProjectNameFromResult(rawResult);
            if (extracted) session.openProjectName = extracted;
          } catch {
            // Leave openProjectName empty honestly if probe fails
          }
        }
      }

      session.lastLatencyMs = Date.now() - started;
      appendLog(
        session,
        'ok',
        `Conectado com sucesso ao Rustudio ("${session.remoteServerName}") via Streamable HTTP (${session.protocolVersion}) — ${tools.length} ferramenta(s) descoberta(s) em ${session.lastLatencyMs} ms.`,
      );
      return toPublicRustudioStatus(session);
    }

    // If explicitly auth error or 402/404, report honestly right away
    if (initRes.status === 401 || initRes.status === 402 || initRes.status === 403 || initRes.status === 404) {
      throw new Error(formatHttpFailure(initRes.status, initRes.rawText, session.headers));
    }

    // Fallback probe for legacy HTTP+SSE transport
    if (session.declaredType === 'sse' || session.declaredType === 'auto' || session.declaredType === 'http') {
      const sse = await probeSseTransport(session, options);
      if (sse.ok && sse.endpoint) {
        session.transport = 'sse';
        session.ssePostEndpoint = sse.endpoint;
        throw new Error(
          'O servidor respondeu com transporte SSE legado (GET event: endpoint). Configure o relay em modo Streamable HTTP (POST JSON-RPC) ou verifique se há endpoint /mcp compatível.',
        );
      }
    }

    throw new Error(
      initRes.json?.error
        ? String((initRes.json.error as { message?: string }).message || 'Erro JSON-RPC no initialize.')
        : formatHttpFailure(initRes.status, initRes.rawText, session.headers),
    );
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Falha desconhecida ao conectar ao Rustudio.';
    const safeMsg = redactSecrets(rawMsg, session.headers);
    session.status = 'error';
    session.lastError = safeMsg;
    session.lastLatencyMs = Date.now() - started;
    appendLog(session, 'error', `Erro de conexão: ${safeMsg}`);
    return toPublicRustudioStatus(session);
  }
}

export async function connectRustudioFromJson(
  sessionToken: string,
  rawJson: string,
  options?: ConnectOptions,
): Promise<PublicRustudioStatus> {
  let session = getRustudioSession(sessionToken);
  if (!session) {
    throw new Error('Sessão inválida ou expirada.');
  }

  const parsed = parseMcpJsonConfig(rawJson);
  await validateSafeUrl(parsed.url, options);

  // Replace stored config & credentials in backend memory ONLY
  session.serverName = parsed.serverName;
  session.declaredType = parsed.declaredType;
  session.url = parsed.url;
  session.headers = parsed.headers;
  session.headerNames = parsed.headerNames;
  session.updatedAt = Date.now();

  appendLog(
    session,
    'info',
    `Configuração reconhecida: servidor "${parsed.serverName}", transporte "${parsed.declaredType}", ${parsed.headerNames.length} cabeçalho(s) de autenticação validado(s).`,
  );

  return performHandshakeAndDiscover(session, options);
}

export async function reconnectRustudio(
  sessionToken: string,
  options?: ConnectOptions,
): Promise<PublicRustudioStatus> {
  const session = getRustudioSession(sessionToken);
  if (!session || !session.url) {
    throw new Error('Nenhuma configuração ativa armazenada nesta sessão. Cole o JSON MCP novamente.');
  }
  appendLog(session, 'info', `Reconectando ao servidor "${session.serverName}"...`);
  return performHandshakeAndDiscover(session, options);
}

export async function disconnectAndClearRustudio(
  sessionToken: string,
  options?: ConnectOptions,
): Promise<PublicRustudioStatus> {
  const session = getRustudioSession(sessionToken);
  if (!session) {
    throw new Error('Sessão inválida ou expirada.');
  }

  // Attempt graceful MCP session close via HTTP DELETE
  if (session.status === 'connected' && session.mcpSessionId && session.url) {
    try {
      const targetUrl = await validateSafeUrl(session.url, options);
      await fetch(targetUrl.toString(), {
        method: 'DELETE',
        headers: {
          ...session.headers,
          'Mcp-Session-Id': session.mcpSessionId,
        },
        redirect: 'error',
      });
    } catch {
      // Ignore upstream DELETE failure during teardown
    }
  }

  // Wipe credentials & state completely from backend memory
  session.headers = {};
  session.headerNames = [];
  session.url = '';
  session.serverName = '';
  session.declaredType = '';
  session.transport = 'unknown';
  session.mcpSessionId = null;
  session.ssePostEndpoint = null;
  session.protocolVersion = '';
  session.remoteServerName = '';
  session.remoteServerVersion = '';
  session.openProjectName = '';
  session.connectionVerified = false;
  session.access = emptyAccessCapabilities();
  session.capabilities = {};
  session.tools = [];
  session.status = 'disconnected';
  session.lastError = '';
  session.lastLatencyMs = null;
  appendLog(session, 'info', 'Sessão encerrada e credenciais excluídas da memória do servidor.');

  return toPublicRustudioStatus(session);
}

export async function callRustudioTool(
  sessionToken: string,
  toolName: string,
  args: Record<string, unknown>,
  approved: boolean,
  options?: ConnectOptions,
): Promise<{
  ok: boolean;
  requiresApproval?: boolean;
  tool?: RustudioTool;
  result?: unknown;
  error?: string;
  durationMs: number;
}> {
  const started = Date.now();
  const session = getRustudioSession(sessionToken);
  if (!session || session.status !== 'connected') {
    return {
      ok: false,
      error: 'Rustudio não está conectado nesta sessão.',
      durationMs: 0,
    };
  }

  const tool = session.tools.find((t) => t.name === toolName);
  if (!tool) {
    return {
      ok: false,
      error: `Ferramenta "${toolName}" não foi encontrada entre as ferramentas descobertas do Rustudio.`,
      durationMs: 0,
    };
  }

  if (tool.isImportant && !approved) {
    appendLog(session, 'warn', `Ferramenta "${tool.name}" pausada aguardando autorização do usuário.`);
    return {
      ok: false,
      requiresApproval: true,
      tool,
      durationMs: Date.now() - started,
    };
  }

  try {
    const res = await postStreamableRpc(
      session,
      {
        jsonrpc: '2.0',
        id: Math.floor(Math.random() * 1_000_000) + 100,
        method: 'tools/call',
        params: {
          name: tool.name,
          arguments: args,
        },
      },
      options,
    );

    const durationMs = Date.now() - started;

    if (res.status < 200 || res.status >= 300) {
      const msg = formatHttpFailure(res.status, res.rawText, session.headers);
      appendLog(session, 'error', `Erro em "${tool.name}" (${durationMs} ms): ${msg}`);
      return { ok: false, tool, error: msg, durationMs };
    }

    if (res.json?.error) {
      const errObj = res.json.error as { message?: string };
      const msg = redactSecrets(errObj.message || 'Erro JSON-RPC na execução da ferramenta.', session.headers);
      appendLog(session, 'error', `Erro em "${tool.name}" (${durationMs} ms): ${msg}`);
      return { ok: false, tool, error: msg, durationMs };
    }

    const resultObj = res.json?.result as { isError?: boolean; content?: unknown } | undefined;
    if (resultObj?.isError) {
      const msg = redactSecrets(
        typeof resultObj.content === 'string'
          ? resultObj.content
          : JSON.stringify(resultObj.content || resultObj),
        session.headers,
      );
      appendLog(session, 'error', `Ferramenta "${tool.name}" reportou erro (${durationMs} ms).`);
      return { ok: false, tool, error: msg, result: resultObj, durationMs };
    }

    appendLog(session, 'ok', `Ferramenta "${tool.name}" executada com sucesso (${durationMs} ms).`);
    return { ok: true, tool, result: resultObj ?? res.json, durationMs };
  } catch (err) {
    const durationMs = Date.now() - started;
    const msg = redactSecrets(
      err instanceof Error ? err.message : 'Erro de rede ao executar ferramenta.',
      session.headers,
    );
    appendLog(session, 'error', `Falha em "${tool.name}" (${durationMs} ms): ${msg}`);
    return { ok: false, tool, error: msg, durationMs };
  }
}

export function extractProjectNameFromResult(result: unknown): string {
  if (!result || typeof result !== 'object') return '';
  const textCandidates: string[] = [];
  const obj = result as { name?: unknown; placeName?: unknown; projectName?: unknown; content?: unknown };
  for (const key of ['projectName', 'placeName', 'name'] as const) {
    if (typeof obj[key] === 'string' && obj[key].trim()) {
      return obj[key].trim().slice(0, 120);
    }
  }
  if (Array.isArray(obj.content)) {
    for (const part of obj.content) {
      if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
        textCandidates.push(String((part as { text: string }).text));
      }
    }
  }
  for (const txt of textCandidates) {
    try {
      const parsed = JSON.parse(txt) as Record<string, unknown>;
      for (const k of ['projectName', 'placeName', 'project', 'place', 'name']) {
        if (typeof parsed?.[k] === 'string' && String(parsed[k]).trim()) {
          return String(parsed[k]).trim().slice(0, 120);
        }
      }
    } catch {
      const m = txt.match(/(?:project|place|projeto)\s*[:=]\s*["']?([^\n"',]{2,80})/i);
      if (m?.[1]) return m[1].trim();
    }
  }
  return '';
}

export interface ExtractedMcpImage {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  data: string;
}

export function extractImageFromMcpResult(result: unknown): ExtractedMcpImage | null {
  if (!result) return null;
  const normalizeMime = (raw: string): ExtractedMcpImage['mimeType'] => {
    const lower = raw.toLowerCase();
    if (lower.includes('jpeg') || lower.includes('jpg')) return 'image/jpeg';
    if (lower.includes('webp')) return 'image/webp';
    return 'image/png';
  };
  const fromDataUrl = (str: string): ExtractedMcpImage | null => {
    const m = str.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!m) return null;
    const data = m[2].replace(/\s+/g, '');
    if (data.length < 24) return null;
    return { mimeType: normalizeMime(m[1]), data };
  };

  if (typeof result === 'string') {
    return fromDataUrl(result.trim());
  }

  if (typeof result === 'object') {
    const obj = result as {
      content?: unknown[];
      data?: unknown;
      image?: unknown;
      screenshot?: unknown;
      mimeType?: unknown;
      mime_type?: unknown;
    };
    if (typeof obj.data === 'string' && (obj.mimeType || obj.mime_type)) {
      const cleaned = obj.data.replace(/\s+/g, '');
      if (cleaned.length >= 24 && /^[A-Za-z0-9+/=]+$/.test(cleaned)) {
        return { mimeType: normalizeMime(String(obj.mimeType || obj.mime_type)), data: cleaned };
      }
    }
    for (const k of ['image', 'screenshot'] as const) {
      if (typeof obj[k] === 'string') {
        const fromUrl = fromDataUrl(obj[k].trim());
        if (fromUrl) return fromUrl;
      }
    }
    if (Array.isArray(obj.content)) {
      for (const item of obj.content) {
        if (!item || typeof item !== 'object') continue;
        const part = item as { type?: unknown; data?: unknown; mimeType?: unknown; mime_type?: unknown; text?: unknown };
        if (part.type === 'image' && typeof part.data === 'string') {
          const cleaned = part.data.replace(/\s+/g, '');
          if (cleaned.length >= 24) {
            return { mimeType: normalizeMime(String(part.mimeType || part.mime_type || 'image/png')), data: cleaned };
          }
        }
        if (part.type === 'text' && typeof part.text === 'string') {
          const direct = fromDataUrl(part.text.trim());
          if (direct) return direct;
          try {
            const parsed = JSON.parse(part.text) as unknown;
            const nested = extractImageFromMcpResult(parsed);
            if (nested) return nested;
          } catch {
            // not JSON
          }
        }
      }
    }
  }
  return null;
}

export async function captureRustudioScreenshot(
  sessionToken: string,
  options?: ConnectOptions,
): Promise<{
  ok: boolean;
  supported: boolean;
  toolName?: string;
  image?: ExtractedMcpImage;
  rawText?: string;
  error?: string;
  durationMs: number;
}> {
  const session = getRustudioSession(sessionToken);
  if (!session || session.status !== 'connected') {
    return {
      ok: false,
      supported: false,
      error: 'Rustudio não está conectado nesta sessão.',
      durationMs: 0,
    };
  }
  const toolName = session.access.screenshotToolName;
  if (!toolName) {
    return {
      ok: false,
      supported: false,
      error:
        'O servidor MCP conectado não disponibilizou uma ferramenta de captura de tela. Use o envio complementar de captura do editor.',
      durationMs: 0,
    };
  }

  const out = await callRustudioTool(sessionToken, toolName, {}, true, options);
  if (!out.ok) {
    return {
      ok: false,
      supported: true,
      toolName,
      error: out.error || 'Falha ao capturar tela do editor.',
      durationMs: out.durationMs,
    };
  }

  const image = extractImageFromMcpResult(out.result);
  if (image) {
    return { ok: true, supported: true, toolName, image, durationMs: out.durationMs };
  }
  return {
    ok: true,
    supported: true,
    toolName,
    rawText: typeof out.result === 'string' ? out.result.slice(0, 4000) : JSON.stringify(out.result).slice(0, 4000),
    durationMs: out.durationMs,
  };
}

export function buildRustudioGeminiTools(
  sessionToken: string | null,
  options?: { allowAllDiscovered?: boolean },
): {
  declarations: Array<{
    type: 'function';
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }>;
  toolByName: Map<string, RustudioTool>;
} {
  const session = getRustudioSession(sessionToken);
  const declarations: Array<{
    type: 'function';
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }> = [];
  const toolByName = new Map<string, RustudioTool>();

  if (!session || session.status !== 'connected') {
    return { declarations, toolByName };
  }

  const limit = options?.allowAllDiscovered ? 128 : 128;
  for (const tool of session.tools.slice(0, limit)) {
    const baseName = tool.name.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 56) || 'tool';
    let safeName = baseName;
    let suffix = 2;
    while (toolByName.has(safeName)) {
      safeName = `${baseName.slice(0, 52)}_${suffix++}`;
    }
    toolByName.set(safeName, tool);
    declarations.push({
      type: 'function',
      name: safeName,
      description: `[Rustudio MCP] ${tool.description || tool.name}`,
      parameters: tool.inputSchema || { type: 'object', properties: {} },
    });
  }

  return { declarations, toolByName };
}

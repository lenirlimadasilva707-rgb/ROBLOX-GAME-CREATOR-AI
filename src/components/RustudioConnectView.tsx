import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  Loader2,
  Play,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Unplug,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiCallRustudioTool, apiCaptureRustudioScreen } from '../lib/api';
import type { PublicRustudioStatus, RustudioTool } from '../types';

interface RustudioConnectViewProps {
  sessionToken: string | null;
  status: PublicRustudioStatus | null;
  onConnect: (configJson: string) => Promise<PublicRustudioStatus>;
  onReconnect: () => Promise<PublicRustudioStatus>;
  onDisconnect: () => Promise<PublicRustudioStatus>;
  onRefreshStatus: () => Promise<void>;
}

interface ConfigPreview {
  valid: boolean;
  error?: string;
  serverName?: string;
  declaredType?: string;
  hostPreview?: string;
  isHttps?: boolean;
  headerNames?: string[];
  hasAuth?: boolean;
  isStdio?: boolean;
}

function inspectConfigLocally(raw: string): ConfigPreview | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      valid: false,
      error: 'JSON inválido. Verifique chaves, aspas e vírgulas.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, error: 'A configuração deve ser um objeto JSON.' };
  }

  const root = parsed as Record<string, unknown>;
  let serverName = 'rustudio';
  let obj: Record<string, unknown> | null = null;

  const map =
    root.mcpServers && typeof root.mcpServers === 'object' && !Array.isArray(root.mcpServers)
      ? (root.mcpServers as Record<string, unknown>)
      : root.servers && typeof root.servers === 'object' && !Array.isArray(root.servers)
      ? (root.servers as Record<string, unknown>)
      : null;

  if (map) {
    const keys = Object.keys(map);
    if (!keys.length) {
      return { valid: false, error: 'O bloco "mcpServers" está vazio.' };
    }
    const chosen = keys.find((k) => k.toLowerCase().includes('rustudio')) || keys[0];
    const candidate = map[chosen];
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return { valid: false, error: `A entrada "${chosen}" deve ser um objeto JSON.` };
    }
    serverName = chosen;
    obj = candidate as Record<string, unknown>;
  } else if (typeof root.url === 'string' || typeof root.command === 'string') {
    serverName = typeof root.name === 'string' && root.name.trim() ? root.name.trim() : 'rustudio';
    obj = root;
  } else {
    return {
      valid: false,
      error: 'Estrutura não reconhecida. Inclua "mcpServers": { "rustudio": { "type": "http", "url": "...", "headers": { ... } } }.',
    };
  }

  if (typeof obj.command === 'string' && !obj.url) {
    return {
      valid: false,
      isStdio: true,
      serverName,
      declaredType: 'stdio',
      error: 'Configuração local "stdio" não é compatível pela web. Use a configuração HTTP/HTTPS do Rustudio Cloud MCP Relay.',
    };
  }

  if (typeof obj.url !== 'string' || !obj.url.trim()) {
    return { valid: false, serverName, error: 'Campo obrigatório "url" ausente.' };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(obj.url.trim());
  } catch {
    return { valid: false, serverName, error: 'A URL informada é inválida.' };
  }

  const declaredType =
    typeof obj.type === 'string'
      ? obj.type.trim().toLowerCase()
      : typeof obj.transport === 'string'
      ? obj.transport.trim().toLowerCase()
      : 'auto';

  if (declaredType === 'stdio') {
    return {
      valid: false,
      isStdio: true,
      serverName,
      declaredType,
      error: 'Transporte "stdio" não é suportado remotamente. Use "type": "http" com HTTPS.',
    };
  }

  const headersObj =
    obj.headers && typeof obj.headers === 'object' && !Array.isArray(obj.headers)
      ? (obj.headers as Record<string, unknown>)
      : {};
  const headerNames = Object.keys(headersObj);
  const hasAuth = headerNames.some(
    (k) =>
      k.toLowerCase() === 'authorization' ||
      k.toLowerCase().includes('key') ||
      k.toLowerCase().includes('token'),
  );

  return {
    valid: parsedUrl.protocol === 'https:',
    error:
      parsedUrl.protocol === 'https:'
        ? undefined
        : 'A URL precisa começar com https:// por segurança.',
    serverName,
    declaredType,
    hostPreview: `${parsedUrl.protocol}//${parsedUrl.host}${parsedUrl.pathname}`,
    isHttps: parsedUrl.protocol === 'https:',
    headerNames,
    hasAuth,
  };
}

function getSchemaProps(schema: Record<string, unknown>): Array<{ name: string; type: string; required: boolean }> {
  const props =
    schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
      ? (schema.properties as Record<string, { type?: string }>)
      : {};
  const requiredSet = new Set(Array.isArray(schema.required) ? schema.required.map(String) : []);
  return Object.entries(props).map(([name, def]) => ({
    name,
    type: typeof def?.type === 'string' ? def.type : 'any',
    required: requiredSet.has(name),
  }));
}

function buildDefaultArgsJson(tool: RustudioTool): string {
  const props = getSchemaProps(tool.inputSchema);
  if (!props.length) return '{}';
  const obj: Record<string, unknown> = {};
  for (const p of props) {
    if (!p.required) continue;
    if (p.type === 'number' || p.type === 'integer') obj[p.name] = 0;
    else if (p.type === 'boolean') obj[p.name] = false;
    else if (p.type === 'array') obj[p.name] = [];
    else if (p.type === 'object') obj[p.name] = {};
    else obj[p.name] = '';
  }
  return JSON.stringify(obj, null, 2);
}

const GENERIC_PLACEHOLDER = `{
  "mcpServers": {
    "rustudio": {
      "type": "http",
      "url": "https://SEU_SERVIDOR_MCP",
      "headers": {
        "Authorization": "Bearer SEU_TOKEN"
      }
    }
  }
}`;

export function RustudioConnectView({
  sessionToken,
  status,
  onConnect,
  onReconnect,
  onDisconnect,
  onRefreshStatus,
}: RustudioConnectViewProps) {
  const [configJson, setConfigJson] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [localError, setLocalError] = useState('');

  // Inline tool test runner
  const [selectedTool, setSelectedTool] = useState<string | null>(null);
  const [argsInput, setArgsInput] = useState('{}');
  const [runningTool, setRunningTool] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    tool: RustudioTool;
    args: Record<string, unknown>;
  } | null>(null);
  const [toolResult, setToolResult] = useState<{
    toolName: string;
    ok: boolean;
    durationMs: number;
    body: string;
  } | null>(null);

  // On-demand MCP editor screen capture state
  const [capturingScreen, setCapturingScreen] = useState(false);
  const [screenPreview, setScreenPreview] = useState<{
    imageDataUrl?: string;
    rawText?: string;
    error?: string;
    toolName?: string;
    durationMs?: number;
  } | null>(null);

  const handleCaptureScreen = async () => {
    if (!sessionToken) return;
    setCapturingScreen(true);
    setScreenPreview(null);
    try {
      const out = await apiCaptureRustudioScreen(sessionToken);
      setScreenPreview({
        imageDataUrl: out.imageDataUrl,
        rawText: out.rawText,
        error: out.error,
        toolName: out.toolName,
        durationMs: out.durationMs,
      });
      await onRefreshStatus();
    } catch (err) {
      setScreenPreview({
        error: err instanceof Error ? err.message : 'Falha ao capturar tela do editor.',
      });
    } finally {
      setCapturingScreen(false);
    }
  };

  const preview = useMemo(() => inspectConfigLocally(configJson), [configJson]);

  const currentState = connecting
    ? 'connecting'
    : status?.status || 'disconnected';

  const statusMeta =
    currentState === 'connected'
      ? { label: 'Conectado', dot: 'bg-emerald-500', text: 'text-emerald-700' }
      : currentState === 'connecting'
      ? { label: 'Conectando...', dot: 'bg-[#0B57D0] animate-pulse', text: 'text-[#0B57D0]' }
      : currentState === 'error'
      ? { label: 'Erro', dot: 'bg-red-500', text: 'text-red-700' }
      : { label: 'Desconectado', dot: 'bg-slate-400', text: 'text-slate-600' };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    if (!sessionToken) {
      setLocalError('Sessão ainda inicializando. Aguarde um instante e tente novamente.');
      return;
    }
    if (!configJson.trim()) {
      setLocalError('Cole a configuração JSON MCP do Rustudio antes de conectar.');
      return;
    }
    setConnecting(true);
    setSelectedTool(null);
    setToolResult(null);
    setPendingConfirm(null);
    try {
      const payload = configJson;
      const next = await onConnect(payload);
      // Clear textarea right after submitting so secrets do not linger in the DOM
      setConfigJson('');
      if (next.status === 'error' && next.lastError) {
        setLocalError(next.lastError);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Falha ao conectar ao Rustudio.');
    } finally {
      setConnecting(false);
    }
  };

  const handleReconnect = async () => {
    setLocalError('');
    setConnecting(true);
    try {
      const next = await onReconnect();
      if (next.status === 'error' && next.lastError) {
        setLocalError(next.lastError);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Não foi possível reconectar.');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setLocalError('');
    setDisconnecting(true);
    setSelectedTool(null);
    setToolResult(null);
    setPendingConfirm(null);
    try {
      await onDisconnect();
      setConfigJson('');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Erro ao desconectar.');
    } finally {
      setDisconnecting(false);
    }
  };

  const openToolTester = (tool: RustudioTool) => {
    if (selectedTool === tool.name) {
      setSelectedTool(null);
      return;
    }
    setSelectedTool(tool.name);
    setArgsInput(buildDefaultArgsJson(tool));
    setPendingConfirm(null);
    setToolResult(null);
  };

  const executeTool = async (tool: RustudioTool, args: Record<string, unknown>, approved: boolean) => {
    if (!sessionToken) return;
    setRunningTool(true);
    setPendingConfirm(null);
    try {
      const out = await apiCallRustudioTool(sessionToken, {
        toolName: tool.name,
        arguments: args,
        approved,
      });
      await onRefreshStatus();
      if (out.requiresApproval) {
        setPendingConfirm({ tool, args });
        return;
      }
      setToolResult({
        toolName: tool.name,
        ok: out.ok,
        durationMs: out.durationMs,
        body: out.ok
          ? JSON.stringify(out.result, null, 2)
          : out.error || 'Erro desconhecido na ferramenta.',
      });
    } catch (err) {
      setToolResult({
        toolName: tool.name,
        ok: false,
        durationMs: 0,
        body: err instanceof Error ? err.message : 'Erro de rede ao executar ferramenta.',
      });
    } finally {
      setRunningTool(false);
    }
  };

  const handleRunToolSubmit = async (tool: RustudioTool) => {
    let parsedArgs: Record<string, unknown> = {};
    try {
      const raw = JSON.parse(argsInput.trim() || '{}') as unknown;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        setToolResult({
          toolName: tool.name,
          ok: false,
          durationMs: 0,
          body: 'Os argumentos devem ser um objeto JSON.',
        });
        return;
      }
      parsedArgs = raw as Record<string, unknown>;
    } catch {
      setToolResult({
        toolName: tool.name,
        ok: false,
        durationMs: 0,
        body: 'JSON de argumentos inválido.',
      });
      return;
    }

    if (tool.isImportant) {
      setPendingConfirm({ tool, args: parsedArgs });
      return;
    }
    await executeTool(tool, parsedArgs, true);
  };

  const canReconnect = Boolean(status?.host && currentState !== 'connected');

  return (
    <div className="space-y-6 animate-rise">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-slate-900">Conectar ao Rustudio & MCP</h1>
          <p className="text-sm text-slate-600">
            Cole a configuração JSON MCP completa do Rustudio, Roblox Studio oficial ou outro
            servidor HTTPS compatível. Nome, transporte, URL e cabeçalhos são reconhecidos
            automaticamente.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 rounded-lg">
          <span className={`w-2 h-2 rounded-full ${statusMeta.dot}`} />
          <span className={`text-xs font-semibold ${statusMeta.text}`}>{statusMeta.label}</span>
          {status?.connected && status.lastLatencyMs !== null && (
            <>
              <span className="text-slate-300">·</span>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {status.lastLatencyMs} ms
              </span>
            </>
          )}
        </div>
      </div>

      {/* Main JSON Paste Card */}
      <form
        onSubmit={handleConnect}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="rustudio-json-input"
              className="text-sm font-semibold text-slate-900 flex items-center gap-2"
            >
              <PlugZap className="w-4 h-4 text-[#0B57D0]" />
              Configuração JSON MCP
            </label>
            <span className="text-[11px] text-slate-500">
              Suporta Streamable HTTP (`type: "http"`) com `mcpServers`
            </span>
          </div>

          <textarea
            id="rustudio-json-input"
            rows={10}
            value={configJson}
            onChange={(e) => {
              setConfigJson(e.target.value);
              setLocalError('');
            }}
            spellCheck={false}
            autoComplete="off"
            placeholder={GENERIC_PLACEHOLDER}
            className="w-full px-4 py-3.5 text-xs sm:text-[13px] leading-relaxed font-mono bg-[#0F172A] text-slate-100 placeholder:text-slate-500 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/40 focus:border-[#0B57D0]"
          />
        </div>

        {/* Live structural recognition preview (non-secret fields only) */}
        {preview && (
          <div
            className={`rounded-lg border p-4 text-xs space-y-2 ${
              preview.valid
                ? 'bg-[#EFF6FF] border-blue-200 text-slate-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <div className="font-semibold flex items-center gap-2">
              {preview.valid ? (
                <CheckCircle2 className="w-4 h-4 text-[#0B57D0] shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              )}
              <span>
                {preview.valid
                  ? 'Configuração MCP reconhecida automaticamente'
                  : 'Atenção na configuração colada'}
              </span>
            </div>

            {preview.error && <p className="text-xs leading-relaxed">{preview.error}</p>}

            {preview.serverName && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                <div>
                  <div className="text-[11px] text-slate-500">Servidor</div>
                  <div className="font-mono font-semibold text-slate-900 truncate">
                    {preview.serverName}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Transporte</div>
                  <div className="font-mono font-semibold text-slate-900">
                    {preview.declaredType || 'auto'}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-[11px] text-slate-500">Endereço (sem credenciais)</div>
                  <div className="font-mono text-slate-900 truncate">
                    {preview.hostPreview || '—'}
                  </div>
                </div>
                {preview.headerNames && preview.headerNames.length > 0 && (
                  <div className="sm:col-span-2 lg:col-span-4">
                    <div className="text-[11px] text-slate-500">
                      Cabeçalhos detectados (valores ocultos e enviados apenas ao backend)
                    </div>
                    <div className="font-mono text-slate-900">
                      {preview.headerNames.join(', ')}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {(localError || (status?.status === 'error' && status.lastError)) && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <div className="leading-relaxed">{localError || status?.lastError}</div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={connecting || !configJson.trim() || !sessionToken}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            {connecting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <PlugZap className="w-4 h-4" />
            )}
            {connecting ? 'Conectando...' : 'Conectar ao Rustudio'}
          </button>

          {canReconnect && (
            <button
              type="button"
              onClick={() => void handleReconnect()}
              disabled={connecting}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-900 border border-slate-300 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-4 h-4" />
              Reconectar
            </button>
          )}

          {(status?.connected || status?.host) && (
            <button
              type="button"
              onClick={() => void handleDisconnect()}
              disabled={disconnecting}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-red-50 text-red-700 border border-red-200 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {disconnecting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Unplug className="w-4 h-4" />
              )}
              Desconectar
            </button>
          )}
        </div>
      </form>

      {/* Verified success summary & real access capabilities */}
      {status?.connected && (
        <section className="space-y-4">
          {status.connectionVerified && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-emerald-900">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div>
                  <div className="text-sm font-bold">Conectado com sucesso ao Rustudio!</div>
                  <div className="text-xs text-emerald-800">
                    Sessão MCP inicializada, ferramentas verificadas e permissões reais detectadas.
                  </div>
                </div>
              </div>
              <span className="text-xs font-mono tabular-nums text-emerald-800">
                {status.lastLatencyMs ?? 0} ms
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] text-slate-500">Nome do editor</div>
              <div className="text-sm font-semibold text-slate-900 truncate">
                {status.remoteServerName || status.serverName || 'Rustudio'}
              </div>
              {status.remoteServerVersion && (
                <div className="text-[11px] font-mono text-slate-500">
                  v{status.remoteServerVersion} · {status.protocolVersion}
                </div>
              )}
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] text-slate-500">Projeto aberto</div>
              <div className="text-sm font-semibold text-slate-900 truncate">
                {status.openProjectName || 'Não informado pelo MCP'}
              </div>
              <div className="text-[11px] text-slate-500">{status.transport}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] text-slate-500">Ferramentas encontradas</div>
              <div className="text-2xl font-bold text-[#0B57D0] font-mono tabular-nums leading-tight">
                {status.tools.length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] text-slate-500">Destino seguro</div>
              <div className="text-xs font-mono text-slate-900 truncate" title={status.urlPreview}>
                {status.host}
              </div>
              <div className="text-[11px] text-slate-500">
                {status.headerNames.length} cabeçalho(s) ativo(s)
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Eye className="w-4 h-4 text-[#0B57D0]" />
                Recursos de acesso disponíveis
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {[
                  { label: 'Inspecionar projeto / Explorer', ok: status.access.canInspectProject },
                  { label: 'Captura de tela do editor', ok: status.access.canCaptureScreen },
                  { label: 'Executar scripts Luau', ok: status.access.canExecuteLuau },
                  { label: 'Criar e editar scripts', ok: status.access.canEditScripts },
                  { label: 'Objetos, pastas e mapa', ok: status.access.canModifyWorld },
                  { label: 'Iniciar testes / playtest', ok: status.access.canRunTests },
                  { label: 'Ler console / erros', ok: status.access.canReadConsole },
                  { label: 'Publicar (exige confirmação)', ok: status.access.canPublish },
                ].map((cap) => (
                  <div
                    key={cap.label}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border ${
                      cap.ok
                        ? 'bg-[#EFF6FF]/60 border-blue-200 text-slate-900'
                        : 'bg-slate-50 border-slate-200 text-slate-500'
                    }`}
                  >
                    <span className="truncate">{cap.label}</span>
                    <span
                      className={`font-semibold whitespace-nowrap shrink-0 ${
                        cap.ok ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {cap.ok ? 'Disponível' : 'Não exposto'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Camera className="w-4 h-4 text-[#0B57D0]" />
                    Tela do Editor
                  </div>
                  <button
                    type="button"
                    disabled={!status.access.canCaptureScreen || capturingScreen}
                    onClick={() => void handleCaptureScreen()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {capturingScreen ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    Capturar tela via MCP
                  </button>
                </div>

                {!status.access.canCaptureScreen && (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Este servidor MCP não anunciou uma ferramenta de captura de tela. No modo
                    autônomo do chat, você pode enviar capturas complementares do editor para que a
                    IA analise visualmente.
                  </p>
                )}

                {screenPreview?.imageDataUrl && (
                  <div className="rounded-lg overflow-hidden border border-slate-200 bg-slate-950">
                    <img
                      src={screenPreview.imageDataUrl}
                      alt="Captura real do editor Rustudio via MCP"
                      className="w-full h-44 object-contain"
                    />
                  </div>
                )}

                {screenPreview?.rawText && !screenPreview.imageDataUrl && (
                  <pre className="p-2.5 bg-[#0F172A] text-slate-100 rounded-lg text-[11px] font-mono overflow-x-auto max-h-40 thin-scroll">
                    {screenPreview.rawText}
                  </pre>
                )}

                {screenPreview?.error && (
                  <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                    {screenPreview.error}
                  </div>
                )}
              </div>

              {screenPreview?.toolName && (
                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {screenPreview.toolName} · {screenPreview.durationMs ?? 0} ms
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Discovered MCP Tools */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-[#0B57D0]" />
            <h2 className="text-base font-semibold text-slate-900">
              Ferramentas MCP encontradas
            </h2>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {status?.tools.length || 0} disponível(is)
          </span>
        </div>

        {!status?.connected || status.tools.length === 0 ? (
          <div className="p-8 text-center space-y-1.5">
            <p className="text-sm font-medium text-slate-900">
              {status?.connected
                ? 'O servidor conectou, mas não retornou ferramentas em tools/list.'
                : 'Nenhuma ferramenta descoberta ainda.'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Cole a configuração JSON MCP do seu Rustudio acima e clique em &quot;Conectar ao
              Rustudio&quot; para consultar as ferramentas reais disponibilizadas pelo servidor.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {status.tools.map((tool) => {
              const props = getSchemaProps(tool.inputSchema);
              const expanded = selectedTool === tool.name;
              return (
                <div key={tool.name} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 max-w-3xl">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="font-mono text-sm font-semibold text-slate-900">
                          {tool.name}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span
                          className={`text-[11px] font-medium ${
                            tool.isImportant ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {tool.isImportant ? 'Exige confirmação' : 'Leitura automática'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {tool.description || 'Sem descrição informada pelo servidor.'}
                      </p>
                      {props.length > 0 && (
                        <div className="text-[11px] text-slate-500 font-mono">
                          Parâmetros:{' '}
                          {props
                            .map((p) => `${p.name}${p.required ? '*' : ''}: ${p.type}`)
                            .join(', ')}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => openToolTester(tool)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B57D0] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {expanded ? 'Fechar teste' : 'Testar ferramenta'}
                    </button>
                  </div>

                  {expanded && (
                    <div className="pt-2 space-y-3 border-t border-slate-100">
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-slate-600 block">
                          Argumentos JSON para <code>{tool.name}</code>
                        </label>
                        <textarea
                          rows={4}
                          value={argsInput}
                          onChange={(e) => setArgsInput(e.target.value)}
                          spellCheck={false}
                          className="w-full px-3.5 py-2.5 text-xs font-mono bg-[#0F172A] text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/40"
                        />
                      </div>

                      {pendingConfirm && pendingConfirm.tool.name === tool.name && (
                        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 space-y-2.5">
                          <div className="flex items-start gap-2 text-xs text-amber-900">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                            <span>
                              Esta ferramenta pode modificar ou executar código no projeto aberto.
                              Confirma a execução de <strong>{tool.name}</strong>?
                            </span>
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setPendingConfirm(null)}
                              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={runningTool}
                              onClick={() =>
                                void executeTool(tool, pendingConfirm.args, true)
                              }
                              className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0B57D0] hover:bg-[#0842A0] rounded-md cursor-pointer disabled:opacity-50"
                            >
                              Confirmar e executar
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={runningTool}
                          onClick={() => void handleRunToolSubmit(tool)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 rounded-lg cursor-pointer"
                        >
                          {runningTool ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                          Executar teste
                        </button>
                      </div>

                      {toolResult && toolResult.toolName === tool.name && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span
                              className={`font-semibold ${
                                toolResult.ok ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {toolResult.ok ? 'Resultado real recebido' : 'Erro na execução'}
                            </span>
                            <span className="font-mono tabular-nums text-slate-500">
                              {toolResult.durationMs} ms
                            </span>
                          </div>
                          <pre className="p-3 bg-[#0F172A] text-slate-100 rounded-lg text-[11.5px] font-mono overflow-x-auto max-h-60 thin-scroll">
                            {toolResult.body}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Logs + Security note */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#0B57D0]" />
            <h2 className="text-sm font-semibold text-slate-900">Logs da sessão (sem tokens)</h2>
          </div>
          {!status?.logs.length ? (
            <div className="p-5 text-xs text-slate-500">Nenhum evento registrado ainda.</div>
          ) : (
            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 thin-scroll">
              {status.logs.map((entry, idx) => (
                <div key={`${entry.timestamp}-${idx}`} className="px-5 py-2.5 flex gap-3 text-xs">
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                    {new Date(entry.timestamp).toLocaleTimeString('pt-BR')}
                  </span>
                  <span
                    className={
                      entry.level === 'error'
                        ? 'text-red-700'
                        : entry.level === 'warn'
                        ? 'text-amber-700'
                        : entry.level === 'ok'
                        ? 'text-emerald-700'
                        : 'text-slate-700'
                    }
                  >
                    {entry.message}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShieldCheck className="w-4 h-4 text-[#0B57D0]" />
            Proteção de credenciais
          </div>
          <ul className="space-y-2 text-xs text-slate-600 leading-relaxed">
            <li>Tokens e cabeçalhos ficam apenas na memória do servidor durante a sessão ativa.</li>
            <li>Nenhuma credencial é salva em localStorage, Firestore ou devolvida ao navegador.</li>
            <li>Apenas URLs HTTPS públicas são aceitas (bloqueio automático de hosts internos/SSRF).</li>
            <li>Operações de escrita, criação ou execução exigem confirmação antes de rodar.</li>
            <li>Ao clicar em Desconectar, a sessão remota é encerrada e as credenciais são apagadas.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}

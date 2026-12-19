import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  FolderTree,
  Loader2,
  Save,
  Send,
  Sparkles,
  CheckSquare,
  Search,
  AlertTriangle,
  Network,
} from 'lucide-react';
import {
  apiApproveAutonomousRun,
  apiApproveRustudioAi,
  apiCancelAutonomousRun,
  apiCaptureRustudioScreen,
  apiChat,
  apiGamePlan,
  apiPauseAutonomousRun,
  apiResumeAutonomousRun,
  apiStartAutonomousRun,
  apiUploadAutonomousScreenshot,
  subscribeAutonomousRunStream,
} from '../lib/api';
import {
  GENRE_LABELS,
  type ChatMessage,
  type ChatMode,
  type GamePlan,
  type GameProject,
  type PendingRustudioCall,
  type ProjectGenre,
  type PublicAutonomousRun,
  type RustudioToolTraceItem,
  type ScriptCategory,
  type ScriptClassName,
} from '../types';
import { AutonomousBuildPanel } from './AutonomousBuildPanel';

interface GameBuilderViewProps {
  activeProject: GameProject | null;
  isAuthenticated: boolean;
  initialPrompt?: string;
  initialGenre?: ProjectGenre;
  messages: ChatMessage[];
  onSaveMessage: (role: 'user' | 'assistant', mode: ChatMode, content: string) => Promise<void>;
  onSavePlanToProject: (plan: GamePlan) => Promise<void>;
  onGenerateScriptFromPlan: (item: {
    prompt: string;
    category: ScriptCategory;
    className: ScriptClassName;
  }) => void;
  onSearchStoreQuery: (query: string) => void;
  onSignIn: () => void;
  rustudioSessionToken?: string | null;
  rustudioToolsCount?: number;
  rustudioCanCaptureScreen?: boolean;
  onRustudioActivity?: () => Promise<void>;
  onOpenRustudio?: () => void;
  longTermMemories?: Array<{ title: string; category: string; content: string }>;
}

export function GameBuilderView({
  activeProject,
  isAuthenticated,
  initialPrompt = '',
  initialGenre = 'simulator',
  messages,
  onSaveMessage,
  onSavePlanToProject,
  onGenerateScriptFromPlan,
  onSearchStoreQuery,
  onSignIn,
  rustudioSessionToken,
  rustudioToolsCount = 0,
  rustudioCanCaptureScreen = false,
  onRustudioActivity,
  onOpenRustudio,
  longTermMemories = [],
}: GameBuilderViewProps) {
  const [mode, setMode] = useState<'planner' | 'chat'>('planner');
  const [prompt, setPrompt] = useState(
    initialPrompt ||
      'Crie um simulador de mineração com picaretas, minérios, lojas, dinheiro, rebirth e mapa profissional.',
  );
  const [genre, setGenre] = useState<ProjectGenre>(initialGenre);
  const [planning, setPlanning] = useState(false);
  const [plan, setPlan] = useState<GamePlan | null>(null);
  const [planError, setPlanError] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);
  const [planSavedMsg, setPlanSavedMsg] = useState('');

  // Chat state
  const [chatInput, setChatInput] = useState('');
  const [chatMode, setChatMode] = useState<ChatMode>('builder');
  const [chatSending, setChatSending] = useState(false);
  const [localChat, setLocalChat] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [chatError, setChatError] = useState('');
  const [lastToolTrace, setLastToolTrace] = useState<RustudioToolTraceItem[]>([]);
  const [pendingApproval, setPendingApproval] = useState<{
    approvalId: string;
    prompt: string;
    calls: PendingRustudioCall[];
  } | null>(null);
  const [resolvingApproval, setResolvingApproval] = useState(false);

  // Autonomous build mode state
  const [autonomousMode, setAutonomousMode] = useState(true);
  const [autonomousRun, setAutonomousRun] = useState<PublicAutonomousRun | null>(null);
  const streamCleanupRef = useRef<(() => void) | null>(null);
  const savedReportRunIdRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      streamCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (
      autonomousRun?.finalReport &&
      autonomousRun.status === 'completed' &&
      savedReportRunIdRef.current !== autonomousRun.runId
    ) {
      savedReportRunIdRef.current = autonomousRun.runId;
      const summaryText = `${autonomousRun.finalReport.headline}\n${autonomousRun.finalReport.summary}`;
      if (isAuthenticated && activeProject) {
        void onSaveMessage('assistant', chatMode, summaryText);
      } else {
        setLocalChat((prev) => [...prev, { role: 'assistant', content: summaryText }]);
      }
      if (onRustudioActivity) void onRustudioActivity();
    }
  }, [autonomousRun, isAuthenticated, activeProject, chatMode, onSaveMessage, onRustudioActivity]);

  useEffect(() => {
    if (initialPrompt) {
      setPrompt(initialPrompt);
      setMode('planner');
    }
    if (initialGenre) setGenre(initialGenre);
  }, [initialPrompt, initialGenre]);

  const displayedChat = isAuthenticated && activeProject ? messages : localChat;

  const handlePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (prompt.trim().length < 5) {
      setPlanError('Descreva a ideia do jogo com pelo menos 5 caracteres.');
      return;
    }
    setPlanError('');
    setPlanSavedMsg('');
    setPlanning(true);
    try {
      const res = await apiGamePlan({ prompt: prompt.trim(), genre });
      setPlan(res.plan);
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Erro ao gerar blueprint.');
    } finally {
      setPlanning(false);
    }
  };

  const handleSavePlan = async () => {
    if (!plan) return;
    setSavingPlan(true);
    setPlanError('');
    try {
      await onSavePlanToProject(plan);
      setPlanSavedMsg('Plano salvo no projeto com sucesso.');
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Erro ao salvar plano.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleChatSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || chatSending) return;
    setChatInput('');
    setChatError('');
    setChatSending(true);

    const history = displayedChat.slice(-12).map((m) => ({ role: m.role, content: m.content }));
    if (isAuthenticated && activeProject) {
      void onSaveMessage('user', chatMode, text);
    } else {
      setLocalChat((prev) => [...prev, { role: 'user', content: text }]);
    }

    // Autonomous multi-cycle mode directly inside connected Rustudio
    if (autonomousMode && rustudioSessionToken && rustudioToolsCount > 0) {
      try {
        streamCleanupRef.current?.();
        const started = await apiStartAutonomousRun(rustudioSessionToken, {
          prompt: text,
          projectName: activeProject?.name,
          projectGenre: activeProject?.genre,
          memories: longTermMemories.slice(0, 16),
        });
        setAutonomousRun(started);
        setChatSending(false);
        streamCleanupRef.current = subscribeAutonomousRunStream(
          rustudioSessionToken,
          started.runId,
          (snapshot) => {
            setAutonomousRun(snapshot);
          },
          (err) => {
            setChatError(err.message);
          },
        );
      } catch (err) {
        setChatError(
          err instanceof Error ? err.message : 'Falha ao iniciar criação autônoma no Rustudio.',
        );
        setChatSending(false);
      }
      return;
    }

    if (autonomousMode && rustudioToolsCount === 0) {
      setChatError(
        'Para o modo autônomo construir diretamente no editor, conecte primeiro em "Conectar ao Rustudio". Respondendo no modo consultivo...',
      );
    }

    try {
      const res = await apiChat(
        {
          mode: chatMode,
          message: text,
          projectName: activeProject?.name,
          projectGenre: activeProject?.genre,
          history,
          memories: longTermMemories.slice(0, 16),
        },
        rustudioSessionToken,
      );

      if (res.toolTrace && res.toolTrace.length > 0) {
        setLastToolTrace(res.toolTrace);
      } else {
        setLastToolTrace([]);
      }

      if (res.status === 'awaiting_approval' && res.approvalId && res.pendingCalls?.length) {
        setPendingApproval({
          approvalId: res.approvalId,
          prompt: res.reply,
          calls: res.pendingCalls,
        });
      } else {
        setPendingApproval(null);
        if (isAuthenticated && activeProject) {
          await onSaveMessage('assistant', chatMode, res.reply);
        } else {
          setLocalChat((prev) => [...prev, { role: 'assistant', content: res.reply }]);
        }
      }

      if (onRustudioActivity && (res.toolTrace?.length || res.status === 'awaiting_approval')) {
        void onRustudioActivity();
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Erro ao conversar com a IA.');
    } finally {
      setChatSending(false);
    }
  };

  const handleApprovalDecision = async (decision: 'approve' | 'deny') => {
    if (!pendingApproval || !rustudioSessionToken || resolvingApproval) return;
    setResolvingApproval(true);
    setChatError('');
    try {
      const res = await apiApproveRustudioAi(rustudioSessionToken, {
        approvalId: pendingApproval.approvalId,
        decision,
      });
      if (res.toolTrace) {
        setLastToolTrace(res.toolTrace);
      }
      if (res.status === 'awaiting_approval' && res.approvalId && res.pendingCalls?.length) {
        setPendingApproval({
          approvalId: res.approvalId,
          prompt: res.reply,
          calls: res.pendingCalls,
        });
      } else {
        setPendingApproval(null);
        if (isAuthenticated && activeProject) {
          await onSaveMessage('assistant', chatMode, res.reply);
        } else {
          setLocalChat((prev) => [...prev, { role: 'assistant', content: res.reply }]);
        }
      }
      if (onRustudioActivity) {
        void onRustudioActivity();
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Erro ao processar aprovação Rustudio.');
    } finally {
      setResolvingApproval(false);
    }
  };

  const handleUploadRunScreenshot = async (file: File) => {
    if (!rustudioSessionToken || !autonomousRun) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setChatError('Envie uma captura válida em PNG, JPEG ou WebP.');
      return;
    }
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = typeof reader.result === 'string' ? reader.result : '';
        const comma = res.indexOf(',');
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
      reader.readAsDataURL(file);
    });
    const updated = await apiUploadAutonomousScreenshot(rustudioSessionToken, autonomousRun.runId, {
      imageBase64: base64,
      mimeType: file.type as 'image/png' | 'image/jpeg' | 'image/webp',
      note: `Captura enviada: ${file.name}`,
    });
    setAutonomousRun(updated);
  };

  const handleCaptureRunScreenshot = async () => {
    if (!rustudioSessionToken || !autonomousRun) return;
    const cap = await apiCaptureRustudioScreen(rustudioSessionToken);
    if (!cap.ok || !cap.imageDataUrl) {
      setChatError(cap.error || 'Não foi possível capturar a tela do editor via MCP.');
      return;
    }
    const m = cap.imageDataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
    if (!m) return;
    const updated = await apiUploadAutonomousScreenshot(rustudioSessionToken, autonomousRun.runId, {
      imageBase64: m[2],
      mimeType: m[1] as 'image/png' | 'image/jpeg' | 'image/webp',
      note: `Captura manual via MCP (${cap.toolName || 'editor'})`,
    });
    setAutonomousRun(updated);
  };

  return (
    <div className="space-y-6 animate-rise">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">AI Game Builder</h1>
          <p className="text-sm text-slate-600">
            Planeje toda a arquitetura de um jogo Roblox profissional e converse com a IA especializada em LuaU.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('planner')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'planner' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Planejador de Jogo
          </button>
          <button
            type="button"
            onClick={() => setMode('chat')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'chat' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Chat Inteligente
          </button>
        </div>
      </div>

      {mode === 'planner' ? (
        <div className="space-y-6">
          <form onSubmit={handlePlan} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="md:col-span-3 space-y-1.5">
                <label htmlFor="builder-prompt" className="text-xs font-medium text-slate-700 block">
                  Descreva o jogo que você quer construir
                </label>
                <textarea
                  id="builder-prompt"
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
                  placeholder="Ex.: Crie um simulador de mineração com picaretas, minérios, lojas, dinheiro, rebirth e mapa profissional."
                />
              </div>
              <div className="space-y-3 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <label htmlFor="builder-genre" className="text-xs font-medium text-slate-700 block">
                    Gênero
                  </label>
                  <select
                    id="builder-genre"
                    value={genre}
                    onChange={(e) => setGenre(e.target.value as ProjectGenre)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(GENRE_LABELS) as ProjectGenre[]).map((g) => (
                      <option key={g} value={g}>
                        {GENRE_LABELS[g]}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={planning}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
                >
                  {planning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {planning ? 'Planejando...' : 'Gerar Blueprint'}
                </button>
              </div>
            </div>
            {planError && <div className="text-xs text-red-700">{planError}</div>}
          </form>

          {plan && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-8">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
                <div className="space-y-1 max-w-3xl">
                  <div className="text-xs text-[#0B57D0] font-medium">
                    Blueprint Executável · {GENRE_LABELS[plan.genre]}
                  </div>
                  <h2 className="text-2xl font-bold text-slate-900">{plan.title}</h2>
                  <p className="text-sm text-slate-600 leading-relaxed">{plan.overview}</p>
                </div>
                <div className="flex flex-col items-end gap-2">
                  {isAuthenticated ? (
                    <button
                      type="button"
                      onClick={() => void handleSavePlan()}
                      disabled={savingPlan}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingPlan
                        ? 'Salvando...'
                        : activeProject
                        ? 'Salvar no projeto ativo'
                        : 'Criar projeto com este plano'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="inline-flex items-center gap-2 px-4 py-2 border border-[#0B57D0] text-[#0B57D0] hover:bg-[#EFF6FF] text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Entrar para salvar
                    </button>
                  )}
                  {planSavedMsg && <span className="text-xs text-emerald-700">{planSavedMsg}</span>}
                </div>
              </div>

              {/* Map Plan & Folders */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">Planejamento do Mapa</h3>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {plan.mapPlan.map((zone, idx) => (
                      <div key={idx} className="p-4 space-y-1">
                        <div className="text-sm font-semibold text-slate-900">{zone.zone}</div>
                        <div className="text-xs text-slate-600">{zone.purpose}</div>
                        <div className="text-xs text-slate-500">Objetos: {zone.keyObjects}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="lg:col-span-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <FolderTree className="w-4 h-4 text-[#0B57D0]" />
                    Estrutura no Explorer
                  </h3>
                  <div className="bg-[#0F172A] text-slate-100 rounded-lg p-4 font-mono text-xs space-y-1.5">
                    {plan.folders.map((folder, idx) => (
                      <div key={idx} className="truncate">
                        {folder}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Scripts List with 1-click Generator */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Scripts LuaU Planejados ({plan.scripts.length})
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Nome</th>
                        <th className="py-2.5 px-4 font-medium">Classe</th>
                        <th className="py-2.5 px-4 font-medium">Local exato</th>
                        <th className="py-2.5 px-4 font-medium">Função</th>
                        <th className="py-2.5 px-4 font-medium text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {plan.scripts.map((scr, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{scr.name}</td>
                          <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{scr.className}</td>
                          <td className="py-3 px-4 font-mono text-slate-600">{scr.location}</td>
                          <td className="py-3 px-4 text-slate-600 max-w-xs">{scr.description}</td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                onGenerateScriptFromPlan({
                                  prompt: `Crie o script ${scr.name} (${scr.className}) em ${scr.location} para o jogo "${plan.title}". Requisitos: ${scr.description}`,
                                  category: scr.category,
                                  className: scr.className,
                                })
                              }
                              className="inline-flex items-center gap-1 text-[#0B57D0] font-medium hover:underline cursor-pointer"
                            >
                              Gerar código
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* UI Screens + Creator Store + Tests */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-slate-900">Interfaces UI</h3>
                  <ul className="space-y-2 text-xs text-slate-600 border border-slate-200 rounded-lg p-4">
                    {plan.uiScreens.map((u, idx) => (
                      <li key={idx}>
                        <strong className="text-slate-900">{u.name}</strong> ({u.uiType}) — {u.purpose}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-slate-900">Pesquisas na Creator Store</h3>
                  <div className="space-y-2 border border-slate-200 rounded-lg p-4">
                    {plan.storeQueries.map((q, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onSearchStoreQuery(q)}
                        className="w-full flex items-center justify-between gap-2 text-left text-xs text-[#0B57D0] hover:underline cursor-pointer"
                      >
                        <span className="truncate">{q}</span>
                        <Search className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <CheckSquare className="w-4 h-4 text-[#0B57D0]" />
                    Checklist de Testes
                  </h3>
                  <ul className="space-y-2 text-xs text-slate-600 border border-slate-200 rounded-lg p-4">
                    {plan.testChecklist.map((item, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {idx + 1}. {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Smart AI Chat */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-[520px]">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span>
                {activeProject
                  ? `Projeto: ${activeProject.name}`
                  : 'Sessão livre (entre com Google para salvar)'}
              </span>
              <span className="text-slate-300">·</span>
              <button
                type="button"
                onClick={onOpenRustudio}
                className="inline-flex items-center gap-1.5 text-[#0B57D0] hover:underline font-medium cursor-pointer"
              >
                <Network className="w-3.5 h-3.5" />
                <span className="tabular-nums">
                  {rustudioToolsCount > 0
                    ? `Rustudio: ${rustudioToolsCount} ferramenta(s) ativa(s)`
                    : 'Conectar ao Rustudio'}
                </span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAutonomousMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  autonomousMode
                    ? 'bg-[#0B57D0] text-white border-[#0B57D0]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                {autonomousMode ? 'Modo Autônomo: Ativo' : 'Modo Autônomo: Desligado'}
              </button>
              <select
                value={chatMode}
                onChange={(e) => setChatMode(e.target.value as ChatMode)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-900"
              >
                <option value="builder">Modo Arquiteto (Game Builder)</option>
                <option value="chat">Especialista LuaU</option>
                <option value="teacher">Roblox Teacher</option>
                <option value="visual">Orientação Visual</option>
                <option value="tester">QA & Testes</option>
              </select>
            </div>
          </div>

          <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[680px] thin-scroll">
            {autonomousRun && rustudioSessionToken && (
              <AutonomousBuildPanel
                run={autonomousRun}
                canCaptureScreen={rustudioCanCaptureScreen}
                onPause={async () => {
                  const next = await apiPauseAutonomousRun(rustudioSessionToken, autonomousRun.runId);
                  setAutonomousRun(next);
                }}
                onResume={async () => {
                  const next = await apiResumeAutonomousRun(rustudioSessionToken, autonomousRun.runId);
                  setAutonomousRun(next);
                }}
                onCancel={async () => {
                  const next = await apiCancelAutonomousRun(rustudioSessionToken, autonomousRun.runId);
                  setAutonomousRun(next);
                }}
                onApprove={async (approvalId, decision) => {
                  const next = await apiApproveAutonomousRun(rustudioSessionToken, autonomousRun.runId, {
                    approvalId,
                    decision,
                  });
                  setAutonomousRun(next);
                }}
                onUploadScreenshot={handleUploadRunScreenshot}
                onCaptureScreen={handleCaptureRunScreenshot}
              />
            )}

            {displayedChat.length === 0 && !autonomousRun ? (
              <div className="py-12 text-center space-y-2">
                <p className="text-sm font-medium text-slate-900">
                  Pronto para construir seu próximo jogo diretamente no Rustudio
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Com o Modo Autônomo ativo e o Rustudio conectado, descreva o jogo desejado (ex.:
                  &quot;Crie um jogo de roubar Brainrots, com bases, passarela, raridades, dinheiro,
                  loja e sistema de roubo&quot;) e acompanhe cada tarefa em tempo real.
                </p>
              </div>
            ) : (
              displayedChat.map((msg, idx) => (
                <div
                  key={'id' in msg && typeof msg.id === 'string' ? msg.id : idx}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[#0B57D0] text-white'
                        : 'bg-[#F6F8FC] text-slate-900 border border-slate-200'
                    }`}
                  >
                    {msg.content}
                  </div>
                </div>
              ))
            )}
            {lastToolTrace.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-700">
                  Ferramentas MCP utilizadas nesta resposta
                </div>
                <div className="space-y-1">
                  {lastToolTrace.map((item, idx) => (
                    <div
                      key={`${item.toolName}-${idx}`}
                      className="text-xs text-slate-600 flex flex-wrap items-center gap-x-1.5"
                    >
                      <span className="font-medium text-slate-900">Rustudio</span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono text-[11px]">{item.toolName}</span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={
                          item.status === 'executed'
                            ? 'text-emerald-700 font-medium'
                            : item.status === 'denied'
                            ? 'text-slate-500 font-medium'
                            : 'text-red-700 font-medium'
                        }
                      >
                        {item.summary}
                      </span>
                      {typeof item.durationMs === 'number' && (
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          ({item.durationMs} ms)
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {pendingApproval && (
              <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-semibold text-amber-900">
                      Confirmação necessária para executar ação no Rustudio
                    </div>
                    <p className="text-xs text-amber-800">{pendingApproval.prompt}</p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {pendingApproval.calls.map((call) => (
                    <div
                      key={call.callId}
                      className="bg-white border border-amber-200 rounded-lg p-3 space-y-1.5"
                    >
                      <div className="text-xs flex flex-wrap items-center gap-x-2">
                        <span className="font-semibold text-slate-900">Rustudio</span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono font-semibold text-[#0B57D0]">
                          {call.toolName}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="text-amber-700 font-medium">
                          {call.isImportant ? 'Operação importante' : 'Execução'}
                        </span>
                      </div>
                      {call.description && (
                        <p className="text-[11px] text-slate-600">{call.description}</p>
                      )}
                      <pre className="p-2.5 bg-[#0F172A] text-slate-100 rounded-md text-[11px] font-mono overflow-x-auto max-h-40 thin-scroll">
                        {JSON.stringify(call.args, null, 2)}
                      </pre>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={resolvingApproval}
                    onClick={() => void handleApprovalDecision('deny')}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    Recusar
                  </button>
                  <button
                    type="button"
                    disabled={resolvingApproval}
                    onClick={() => void handleApprovalDecision('approve')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0B57D0] hover:bg-[#0842A0] rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {resolvingApproval && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Autorizar execução
                  </button>
                </div>
              </div>
            )}

            {chatSending && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0B57D0]" />
                Pensando na solução LuaU...
              </div>
            )}
            {chatError && <div className="text-xs text-red-700">{chatError}</div>}
          </div>

          <form onSubmit={handleChatSend} className="p-4 border-t border-slate-200 flex items-center gap-3">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Descreva o sistema, dúvida ou correção desejada..."
              className="flex-1 px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
            />
            <button
              type="submit"
              disabled={chatSending || !chatInput.trim()}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              Enviar
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

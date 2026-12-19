import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  BrainCircuit,
  Code2,
  Eye,
  FolderKanban,
  Home,
  Image as ImageIcon,
  Layout,
  LogOut,
  Menu,
  PlugZap,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { auth, googleProvider, testConnection } from './lib/firebase';
import {
  createAiMemory,
  createAiVersion,
  createProject,
  deleteAiBenchmarkRun,
  deleteAiMemory,
  deleteAiVersion,
  deleteProject,
  deleteProjectAsset,
  deleteProjectScript,
  fetchAiBenchmarks,
  fetchAiMemories,
  fetchAiVersions,
  fetchProjectAssets,
  fetchProjectHistory,
  fetchProjectMessages,
  fetchProjectScripts,
  fetchProjectUiScreens,
  fetchUserProjects,
  saveAiBenchmarkRun,
  saveProjectAsset,
  saveProjectMessage,
  saveProjectScript,
  saveProjectUiScreen,
  syncUserProfile,
  updateAiMemory,
  updateAiVersion,
  updateProject,
} from './lib/db';
import {
  apiCallRustudioTool,
  apiConnectRustudio,
  apiCreateRustudioSession,
  apiDisconnectRustudio,
  apiGetRustudioStatus,
  apiReconnectRustudio,
} from './lib/api';
import {
  AI_MEMORY_CATEGORY_LABELS,
  APP_VERSION,
  type AiMemoryItem,
  type AiModelVersionRecord,
  type AppView,
  type AssetKind,
  type ChatMessage,
  type GamePlan,
  type GameProject,
  type GeneratedScriptResult,
  type HistoryEvent,
  type ProjectAsset,
  type ProjectGenre,
  type ProjectScript,
  type ProjectStatus,
  type ProjectUiScreen,
  type PublicRustudioStatus,
  type SavedAiBenchmarkRun,
  type ScriptCategory,
  type ScriptClassName,
  type UiBuildResult,
  type UiType,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OverviewView } from './components/OverviewView';
import { ProjectsView } from './components/ProjectsView';
import { GameBuilderView } from './components/GameBuilderView';
import { ScriptStudioView } from './components/ScriptStudioView';
import { UiBuilderView } from './components/UiBuilderView';
import { MediaStudioView } from './components/MediaStudioView';
import { RustudioConnectView } from './components/RustudioConnectView';
import { VisualAndTestsView } from './components/VisualAndTestsView';
import { CreatorStoreView } from './components/CreatorStoreView';
import { ToolsView } from './components/ToolsView';
import { AiEvolutionView } from './components/AiEvolutionView';
import { UpdatesModal } from './components/UpdatesModal';

const NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Início', icon: Home },
  { id: 'builder', label: 'AI Game Builder', icon: Sparkles },
  { id: 'scripts', label: 'Script Generator', icon: Code2 },
  { id: 'ui-builder', label: 'UI Builder', icon: Layout },
  { id: 'media', label: 'Thumbnails e Ícones', icon: ImageIcon },
  { id: 'rustudio', label: 'Conectar ao Rustudio', icon: PlugZap },
  { id: 'visual-tests', label: 'Visual AI & Testes', icon: Eye },
  { id: 'store', label: 'Creator Store', icon: ShoppingBag },
  { id: 'tools', label: 'Ferramentas', icon: Wrench },
  { id: 'ai-core', label: 'Núcleo IA & Evolução', icon: BrainCircuit },
  { id: 'projects', label: 'Projetos', icon: FolderKanban },
];

function StudioApp() {
  const [view, setView] = useState<AppView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);

  // Auth & Firestore state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [projects, setProjects] = useState<GameProject[]>([]);
  const [activeProject, setActiveProject] = useState<GameProject | null>(null);
  const [projectsLoading, setProjectsLoading] = useState(false);

  const [scripts, setScripts] = useState<ProjectScript[]>([]);
  const [uiScreens, setUiScreens] = useState<ProjectUiScreen[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [assets, setAssets] = useState<ProjectAsset[]>([]);
  const [history, setHistory] = useState<HistoryEvent[]>([]);

  // Sovereign AI Core persistent state (per-user subcollections)
  const [aiMemories, setAiMemories] = useState<AiMemoryItem[]>([]);
  const [aiBenchmarks, setAiBenchmarks] = useState<SavedAiBenchmarkRun[]>([]);
  const [aiVersions, setAiVersions] = useState<AiModelVersionRecord[]>([]);

  // Cross-view handoff state
  const [builderSeed, setBuilderSeed] = useState<{ prompt: string; genre: ProjectGenre }>({
    prompt: '',
    genre: 'simulator',
  });
  const [scriptPreset, setScriptPreset] = useState<{
    prompt: string;
    category: ScriptCategory;
    className: ScriptClassName;
  } | null>(null);
  const [storeQuerySeed, setStoreQuerySeed] = useState('');

  // Rustudio direct JSON MCP state (opaque session token strictly in memory — never localStorage)
  const [rustudioSessionToken, setRustudioSessionToken] = useState<string | null>(null);
  const [rustudioStatus, setRustudioStatus] = useState<PublicRustudioStatus | null>(null);

  // Feedback banner
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const showNotice = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  // Boot Firestore connection check + Auth listener
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) {
        void syncUserProfile(u).catch(() => {
          // handled by handleFirestoreError logging
        });
      } else {
        setProjects([]);
        setActiveProject(null);
        setScripts([]);
        setUiScreens([]);
        setMessages([]);
        setAssets([]);
        setHistory([]);
        setAiMemories([]);
        setAiBenchmarks([]);
        setAiVersions([]);
      }
    });
    return unsub;
  }, []);

  // Create opaque Rustudio session token in memory only
  useEffect(() => {
    let cancelled = false;
    void apiCreateRustudioSession()
      .then((res) => {
        if (!cancelled) setRustudioSessionToken(res.sessionToken);
      })
      .catch(() => {
        // retry when needed
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshRustudioStatus = useCallback(async () => {
    if (!rustudioSessionToken) return;
    try {
      const next = await apiGetRustudioStatus(rustudioSessionToken);
      setRustudioStatus(next);
    } catch {
      try {
        const minted = await apiCreateRustudioSession();
        setRustudioSessionToken(minted.sessionToken);
        setRustudioStatus(null);
      } catch {
        // ignore
      }
    }
  }, [rustudioSessionToken]);

  useEffect(() => {
    if (rustudioSessionToken) {
      void refreshRustudioStatus();
    }
  }, [rustudioSessionToken, refreshRustudioStatus]);

  // Load user projects on login
  const loadProjects = useCallback(
    async (uid: string) => {
      setProjectsLoading(true);
      try {
        const list = await fetchUserProjects(uid);
        setProjects(list);
        setActiveProject((prev) => {
          if (prev && list.some((p) => p.id === prev.id)) {
            return list.find((p) => p.id === prev.id) || null;
          }
          return list[0] || null;
        });
      } catch (err) {
        showNotice(
          err instanceof Error ? 'Não foi possível carregar seus projetos do Firestore.' : 'Erro ao carregar projetos.',
          'error',
        );
      } finally {
        setProjectsLoading(false);
      }
    },
    [showNotice],
  );

  const loadAiCoreData = useCallback(async (uid: string) => {
    try {
      const [mems, bmks, vers] = await Promise.all([
        fetchAiMemories(uid),
        fetchAiBenchmarks(uid),
        fetchAiVersions(uid),
      ]);
      setAiMemories(mems);
      setAiBenchmarks(bmks);
      setAiVersions(vers);
    } catch {
      // Errors logged via handleFirestoreError
    }
  }, []);

  useEffect(() => {
    if (authReady && user) {
      void loadProjects(user.uid);
      void loadAiCoreData(user.uid);
    }
  }, [authReady, user, loadProjects, loadAiCoreData]);

  // Load active project subcollections
  const loadProjectDetails = useCallback(async (uid: string, projectId: string) => {
    try {
      const [s, u, m, a, h] = await Promise.all([
        fetchProjectScripts(uid, projectId),
        fetchProjectUiScreens(uid, projectId),
        fetchProjectMessages(uid, projectId),
        fetchProjectAssets(uid, projectId),
        fetchProjectHistory(uid, projectId),
      ]);
      setScripts(s);
      setUiScreens(u);
      setMessages(m);
      setAssets(a);
      setHistory(h);
    } catch {
      // Errors logged via handleFirestoreError
    }
  }, []);

  useEffect(() => {
    if (user && activeProject) {
      void loadProjectDetails(user.uid, activeProject.id);
    } else {
      setScripts([]);
      setUiScreens([]);
      setMessages([]);
      setAssets([]);
      setHistory([]);
    }
  }, [user, activeProject?.id, loadProjectDetails]);

  // Auth handlers
  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showNotice('Conectado com sucesso. Seus projetos serão sincronizados na nuvem.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível concluir o login.';
      if (!msg.includes('popup-closed')) {
        showNotice(msg, 'error');
      }
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    showNotice('Você saiu da sua conta.');
  };

  const ensureActiveProject = async (
    fallbackName = 'Novo Jogo Roblox',
    fallbackGenre: ProjectGenre = 'simulator',
  ): Promise<GameProject> => {
    if (!user) throw new Error('Faça login com Google para salvar no Firestore.');
    if (activeProject) return activeProject;
    const created = await createProject(user.uid, {
      name: fallbackName,
      genre: fallbackGenre,
      description: 'Projeto criado automaticamente ao salvar conteúdo.',
      status: 'planning',
    });
    setProjects((prev) => [created, ...prev]);
    setActiveProject(created);
    return created;
  };

  // Rustudio direct helpers for other views (never invent tools — only use discovered ones!)
  const rustudioConnected = Boolean(rustudioStatus?.connected);
  const rustudioToolsCount = rustudioConnected ? rustudioStatus?.tools.length || 0 : 0;

  const findRustudioTool = (pattern: RegExp) =>
    rustudioStatus?.connected
      ? rustudioStatus.tools.find((t) => pattern.test(t.name))
      : undefined;

  const handleSendScriptToRustudio = async (code: string, name: string) => {
    if (!rustudioSessionToken || !rustudioConnected) {
      showNotice('Conecte ao Rustudio primeiro para enviar scripts diretamente.', 'error');
      setView('rustudio');
      return;
    }
    const execTool = findRustudioTool(/(run_luau|run_code|execute|insert_script|write_script)/i);
    if (!execTool) {
      showNotice(
        `O servidor Rustudio conectado não expôs ferramenta para executar/inserir Luau automaticamente. Verifique as ferramentas em "Conectar ao Rustudio".`,
        'error',
      );
      setView('rustudio');
      return;
    }
    const props =
      execTool.inputSchema?.properties && typeof execTool.inputSchema.properties === 'object'
        ? Object.keys(execTool.inputSchema.properties as Record<string, unknown>)
        : [];
    const argKey = props.find((k) => /^(code|source|command|script|luau)$/i.test(k)) || 'code';
    const out = await apiCallRustudioTool(rustudioSessionToken, {
      toolName: execTool.name,
      arguments: { [argKey]: code },
      approved: false,
    });
    await refreshRustudioStatus();
    if (out.requiresApproval) {
      showNotice(
        `Por segurança, abra "Conectar ao Rustudio" ou use o chat do AI Game Builder para confirmar a execução de "${execTool.name}".`,
      );
      setView('rustudio');
      return;
    }
    if (!out.ok) {
      throw new Error(out.error || `Erro ao executar "${execTool.name}" no Rustudio.`);
    }
    showNotice(`Script "${name}" executado via "${execTool.name}" no Rustudio.`);
  };

  const handleFetchRustudioConsole = async (): Promise<string> => {
    if (!rustudioSessionToken || !rustudioConnected) {
      throw new Error('Conecte ao Rustudio antes de consultar o console.');
    }
    const consoleTool = findRustudioTool(/(console|output|log)/i);
    if (!consoleTool) {
      throw new Error(
        'O servidor Rustudio conectado não anunciou nenhuma ferramenta de leitura de console.',
      );
    }
    const out = await apiCallRustudioTool(rustudioSessionToken, {
      toolName: consoleTool.name,
      arguments: {},
      approved: true,
    });
    await refreshRustudioStatus();
    if (!out.ok) {
      throw new Error(out.error || 'Falha ao ler saída do console no Rustudio.');
    }
    return typeof out.result === 'string' ? out.result : JSON.stringify(out.result, null, 2);
  };

  const navigate = (target: AppView) => {
    setView(target);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeMemoriesForAi = aiMemories
    .filter((m) => m.enabled)
    .slice(0, 16)
    .map((m) => ({
      title: m.title,
      category: AI_MEMORY_CATEGORY_LABELS[m.category],
      content: m.content,
    }));

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === view)?.label || 'Início';

  return (
    <div className="min-h-screen bg-[#F6F8FC] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 bg-white border-r border-slate-200 shrink-0 sticky top-0 h-screen">
        <div className="px-6 py-5 border-b border-slate-200 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[#0B57D0] text-white flex items-center justify-center shrink-0">
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none">
              <path d="M9.5 4L20 6.8L17.2 19.5L4 16.7L9.5 4Z" fill="currentColor" />
              <path d="M10.7 9.8L14.2 10.7L13.3 14.2L9.8 13.3L10.7 9.8Z" fill="#0B57D0" />
            </svg>
          </div>
          <span className="font-display font-bold text-[15px] tracking-tight text-slate-900 leading-tight whitespace-nowrap">
            Roblox Creator AI
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto thin-scroll">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#EFF6FF] text-[#0B57D0]'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          {activeProject && (
            <button
              type="button"
              onClick={() => navigate('projects')}
              className="w-full text-left px-3 py-2 rounded-lg bg-[#F6F8FC] hover:bg-slate-100 border border-slate-200 cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Projeto ativo</div>
              <div className="text-xs font-semibold text-slate-900 truncate">{activeProject.name}</div>
            </button>
          )}
          <button
            type="button"
            onClick={() => setUpdatesOpen(true)}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#0B57D0] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            Verificar atualizações
          </button>
          <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
            <span>Rustudio: {rustudioConnected ? 'Conectado' : 'Desconectado'}</span>
            <span className="font-mono tabular-nums">v{APP_VERSION}</span>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-display font-bold text-base text-slate-900">
                Roblox Creator AI
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
                aria-label="Fechar menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg ${
                      active ? 'bg-[#EFF6FF] text-[#0B57D0]' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setUpdatesOpen(true);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium text-[#0B57D0] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Verificar atualizações (v{APP_VERSION})
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 rounded-md"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium text-slate-900 truncate whitespace-nowrap">
              {currentNavLabel}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <div className="flex items-center gap-3">
                <span className="hidden sm:inline text-xs text-slate-600 truncate max-w-[180px]">
                  {user.displayName || user.email}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sair
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="px-4 py-1.5 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Entrar com Google
              </button>
            )}
          </div>
        </header>

        {notice && (
          <div
            className={`px-4 sm:px-8 py-2.5 text-xs font-medium border-b ${
              notice.kind === 'error'
                ? 'bg-red-50 text-red-800 border-red-200'
                : 'bg-[#EFF6FF] text-[#0842A0] border-blue-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        <main className="flex-1 px-4 sm:px-8 py-6 sm:py-8 max-w-[1320px] w-full mx-auto">
          {view === 'overview' && (
            <OverviewView
              activeProject={activeProject}
              projectsCount={projects.length}
              isAuthenticated={Boolean(user)}
              onNavigate={navigate}
              onSignIn={() => void handleSignIn()}
              onStartTemplate={(prompt, genre) => {
                setBuilderSeed({ prompt, genre });
                navigate('builder');
              }}
            />
          )}

          {view === 'builder' && (
            <GameBuilderView
              activeProject={activeProject}
              isAuthenticated={Boolean(user)}
              initialPrompt={builderSeed.prompt}
              initialGenre={builderSeed.genre}
              messages={messages}
              onSignIn={() => void handleSignIn()}
              onSaveMessage={async (role, mode, content) => {
                if (!user || !activeProject) return;
                const saved = await saveProjectMessage(user.uid, activeProject.id, {
                  role,
                  mode,
                  content,
                });
                setMessages((prev) => [...prev, saved]);
              }}
              onSavePlanToProject={async (plan: GamePlan) => {
                if (!user) throw new Error('Entre com Google para salvar.');
                const summary = `${plan.overview}\n\nSistemas: ${plan.systems.map((s) => s.name).join(', ')}\nScripts planejados: ${plan.scripts.map((s) => `${s.name} (${s.location})`).join(', ')}`;
                const proj = await ensureActiveProject(plan.title, plan.genre);
                await updateProject(user.uid, proj.id, {
                  planSummary: summary,
                  status: 'planning',
                });
                await saveProjectAsset(user.uid, proj.id, {
                  kind: 'idea',
                  title: `Blueprint — ${plan.title}`,
                  content: JSON.stringify(plan, null, 2).slice(0, 29000),
                });
                await loadProjects(user.uid);
                await loadProjectDetails(user.uid, proj.id);
              }}
              onGenerateScriptFromPlan={(item) => {
                setScriptPreset(item);
                navigate('scripts');
              }}
              onSearchStoreQuery={(q) => {
                setStoreQuerySeed(q);
                navigate('store');
              }}
              rustudioSessionToken={rustudioSessionToken}
              rustudioToolsCount={rustudioToolsCount}
              rustudioCanCaptureScreen={Boolean(rustudioStatus?.access?.canCaptureScreen)}
              onRustudioActivity={refreshRustudioStatus}
              onOpenRustudio={() => navigate('rustudio')}
              longTermMemories={activeMemoriesForAi}
            />
          )}

          {view === 'scripts' && (
            <ScriptStudioView
              activeProject={activeProject}
              isAuthenticated={Boolean(user)}
              preset={scriptPreset}
              onClearPreset={() => setScriptPreset(null)}
              mcpConnected={rustudioConnected}
              onSendScriptMcp={handleSendScriptToRustudio}
              onSignIn={() => void handleSignIn()}
              onSaveScript={async (scr: GeneratedScriptResult) => {
                if (!user) throw new Error('Entre com Google para salvar scripts.');
                const proj = await ensureActiveProject();
                const saved = await saveProjectScript(user.uid, proj.id, {
                  name: scr.name,
                  className: scr.className,
                  location: scr.location,
                  category: scr.category,
                  description: scr.description,
                  code: scr.code,
                });
                setScripts((prev) => [saved, ...prev]);
              }}
            />
          )}

          {view === 'ui-builder' && (
            <UiBuilderView
              activeProject={activeProject}
              isAuthenticated={Boolean(user)}
              mcpConnected={rustudioConnected}
              onSendMcp={handleSendScriptToRustudio}
              onSignIn={() => void handleSignIn()}
              onSaveUi={async (ui: UiBuildResult, uiType: UiType) => {
                if (!user) throw new Error('Entre com Google para salvar interfaces.');
                const proj = await ensureActiveProject();
                const saved = await saveProjectUiScreen(user.uid, proj.id, {
                  name: ui.name,
                  uiType,
                  luauCode: ui.luauCode,
                  instanceSummary: ui.elements.map((e) => `${e.instanceName} (${e.className})`).join('\n'),
                });
                setUiScreens((prev) => [saved, ...prev]);
              }}
            />
          )}

          {view === 'media' && (
            <MediaStudioView
              activeProject={activeProject}
              isAuthenticated={Boolean(user)}
              onSaveAssetMeta={async ({ kind, title, prompt }) => {
                if (!user || !activeProject) return;
                const saved = await saveProjectAsset(user.uid, activeProject.id, {
                  kind,
                  title,
                  prompt,
                });
                setAssets((prev) => [saved, ...prev]);
              }}
            />
          )}

          {view === 'rustudio' && (
            <RustudioConnectView
              sessionToken={rustudioSessionToken}
              status={rustudioStatus}
              onConnect={async (configJson) => {
                if (!rustudioSessionToken) {
                  throw new Error('Sessão Rustudio ainda inicializando.');
                }
                const next = await apiConnectRustudio(rustudioSessionToken, configJson);
                setRustudioStatus(next);
                if (next.connected) {
                  showNotice(
                    `Conectado ao Rustudio com ${next.tools.length} ferramenta(s) descoberta(s).`,
                  );
                }
                return next;
              }}
              onReconnect={async () => {
                if (!rustudioSessionToken) {
                  throw new Error('Sessão Rustudio ainda inicializando.');
                }
                const next = await apiReconnectRustudio(rustudioSessionToken);
                setRustudioStatus(next);
                if (next.connected) {
                  showNotice('Reconectado ao Rustudio com sucesso.');
                }
                return next;
              }}
              onDisconnect={async () => {
                if (!rustudioSessionToken) {
                  throw new Error('Sessão Rustudio ainda inicializando.');
                }
                const next = await apiDisconnectRustudio(rustudioSessionToken);
                setRustudioStatus(next);
                showNotice('Rustudio desconectado e credenciais removidas da memória.');
                return next;
              }}
              onRefreshStatus={refreshRustudioStatus}
            />
          )}

          {view === 'visual-tests' && (
            <VisualAndTestsView
              activeProject={activeProject}
              isAuthenticated={Boolean(user)}
              mcpConnected={rustudioConnected}
              onFetchMcpConsole={handleFetchRustudioConsole}
              onSaveReport={async (kind, title, content) => {
                if (!user || !activeProject) return;
                const saved = await saveProjectAsset(user.uid, activeProject.id, {
                  kind,
                  title,
                  content,
                });
                setAssets((prev) => [saved, ...prev]);
              }}
            />
          )}

          {view === 'store' && (
            <CreatorStoreView
              activeProject={activeProject}
              isAuthenticated={Boolean(user)}
              initialQuery={storeQuerySeed}
              onSaveAudit={async (title, content) => {
                if (!user || !activeProject) return;
                const saved = await saveProjectAsset(user.uid, activeProject.id, {
                  kind: 'store_audit',
                  title,
                  content,
                });
                setAssets((prev) => [saved, ...prev]);
              }}
            />
          )}

          {view === 'tools' && (
            <ToolsView
              activeProject={activeProject}
              isAuthenticated={Boolean(user)}
              onSaveOutput={async (kind: AssetKind, title: string, content: string) => {
                if (!user || !activeProject) return;
                const saved = await saveProjectAsset(user.uid, activeProject.id, {
                  kind,
                  title,
                  content,
                });
                setAssets((prev) => [saved, ...prev]);
              }}
            />
          )}

          {view === 'ai-core' && (
            <AiEvolutionView
              isAuthenticated={Boolean(user)}
              onSignIn={() => void handleSignIn()}
              memories={aiMemories}
              savedBenchmarks={aiBenchmarks}
              versions={aiVersions}
              scripts={scripts}
              onCreateMemory={async (input) => {
                if (!user) throw new Error('Entre com Google para salvar memórias.');
                const created = await createAiMemory(user.uid, input);
                setAiMemories((prev) => [created, ...prev]);
                showNotice(`Memória "${created.title}" salva e ativada no contexto.`);
              }}
              onToggleMemory={async (memoryId, enabled) => {
                if (!user) return;
                await updateAiMemory(user.uid, memoryId, { enabled });
                setAiMemories((prev) =>
                  prev.map((m) => (m.id === memoryId ? { ...m, enabled } : m)),
                );
                showNotice(enabled ? 'Memória ativada no contexto.' : 'Memória pausada.');
              }}
              onDeleteMemory={async (memoryId) => {
                if (!user) return;
                await deleteAiMemory(user.uid, memoryId);
                setAiMemories((prev) => prev.filter((m) => m.id !== memoryId));
                showNotice('Memória removida.');
              }}
              onSaveBenchmark={async (run) => {
                if (!user) return;
                const saved = await saveAiBenchmarkRun(user.uid, run);
                setAiBenchmarks((prev) => [saved, ...prev]);
                showNotice(`Benchmark "${saved.versionTag}" (${saved.overallScore}%) salvo.`);
              }}
              onDeleteBenchmark={async (runId) => {
                if (!user) return;
                await deleteAiBenchmarkRun(user.uid, runId);
                setAiBenchmarks((prev) => prev.filter((r) => r.id !== runId));
                showNotice('Execução de benchmark removida.');
              }}
              onCreateVersion={async (input) => {
                if (!user) throw new Error('Entre com Google para registrar versões.');
                const created = await createAiVersion(user.uid, input);
                setAiVersions((prev) => [created, ...prev]);
                showNotice(`Versão "${created.versionTag}" registrada.`);
              }}
              onUpdateVersionStatus={async (versionId, status) => {
                if (!user) return;
                await updateAiVersion(user.uid, versionId, { status });
                setAiVersions((prev) =>
                  prev.map((v) => (v.id === versionId ? { ...v, status } : v)),
                );
                showNotice('Status da versão atualizado.');
              }}
              onDeleteVersion={async (versionId) => {
                if (!user) return;
                await deleteAiVersion(user.uid, versionId);
                setAiVersions((prev) => prev.filter((v) => v.id !== versionId));
                showNotice('Versão removida do registro.');
              }}
            />
          )}

          {view === 'projects' && (
            <ProjectsView
              isAuthenticated={Boolean(user)}
              onSignIn={() => void handleSignIn()}
              projects={projects}
              activeProject={activeProject}
              loading={projectsLoading}
              scripts={scripts}
              uiScreens={uiScreens}
              assets={assets}
              history={history}
              mcpConnected={rustudioConnected}
              onSendScriptMcp={handleSendScriptToRustudio}
              onSelectProject={(proj) => setActiveProject(proj)}
              onCreateProject={async (input) => {
                if (!user) return;
                const created = await createProject(user.uid, input);
                setProjects((prev) => [created, ...prev]);
                setActiveProject(created);
                showNotice(`Projeto "${created.name}" criado.`);
              }}
              onUpdateStatus={async (projectId: string, status: ProjectStatus) => {
                if (!user) return;
                await updateProject(user.uid, projectId, { status });
                setProjects((prev) => prev.map((p) => (p.id === projectId ? { ...p, status } : p)));
                setActiveProject((prev) => (prev && prev.id === projectId ? { ...prev, status } : prev));
                await loadProjectDetails(user.uid, projectId);
              }}
              onDeleteProject={async (projectId: string) => {
                await deleteProject(projectId);
                setProjects((prev) => {
                  const next = prev.filter((p) => p.id !== projectId);
                  setActiveProject((curr) => (curr?.id === projectId ? next[0] || null : curr));
                  return next;
                });
              }}
              onDeleteScript={async (scriptId: string) => {
                if (!activeProject) return;
                await deleteProjectScript(activeProject.id, scriptId);
                setScripts((prev) => prev.filter((s) => s.id !== scriptId));
              }}
              onDeleteAsset={async (assetId: string) => {
                if (!activeProject) return;
                await deleteProjectAsset(activeProject.id, assetId);
                setAssets((prev) => prev.filter((a) => a.id !== assetId));
              }}
            />
          )}
        </main>
      </div>
      <UpdatesModal open={updatesOpen} onClose={() => setUpdatesOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StudioApp />
    </ErrorBoundary>
  );
}

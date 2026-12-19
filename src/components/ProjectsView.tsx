import React, { useState } from 'react';
import { FolderPlus, Trash2, CheckCircle2, FileCode2, Clock, Layout, Image as ImageIcon } from 'lucide-react';
import {
  GENRE_LABELS,
  STATUS_LABELS,
  type GameProject,
  type HistoryEvent,
  type ProjectAsset,
  type ProjectGenre,
  type ProjectScript,
  type ProjectStatus,
  type ProjectUiScreen,
} from '../types';
import { CodeBlock } from './CodeBlock';

interface ProjectsViewProps {
  isAuthenticated: boolean;
  onSignIn: () => void;
  projects: GameProject[];
  activeProject: GameProject | null;
  loading: boolean;
  scripts: ProjectScript[];
  uiScreens: ProjectUiScreen[];
  assets: ProjectAsset[];
  history: HistoryEvent[];
  onSelectProject: (project: GameProject) => void;
  onCreateProject: (input: { name: string; genre: ProjectGenre; description: string }) => Promise<void>;
  onUpdateStatus: (projectId: string, status: ProjectStatus) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onDeleteScript: (scriptId: string) => Promise<void>;
  onDeleteAsset: (assetId: string) => Promise<void>;
  mcpConnected: boolean;
  onSendScriptMcp: (code: string, name: string) => Promise<void>;
}

export function ProjectsView({
  isAuthenticated,
  onSignIn,
  projects,
  activeProject,
  loading,
  scripts,
  uiScreens,
  assets,
  history,
  onSelectProject,
  onCreateProject,
  onUpdateStatus,
  onDeleteProject,
  onDeleteScript,
  onDeleteAsset,
  mcpConnected,
  onSendScriptMcp,
}: ProjectsViewProps) {
  const [name, setName] = useState('');
  const [genre, setGenre] = useState<ProjectGenre>('simulator');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<'scripts' | 'ui' | 'assets' | 'history'>('scripts');
  const [selectedScriptId, setSelectedScriptId] = useState<string | null>(null);
  const [error, setError] = useState('');

  if (!isAuthenticated) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center max-w-2xl mx-auto mt-6 animate-rise">
        <h2 className="text-2xl font-semibold text-slate-900 mb-2">
          Sistema de Projetos na Nuvem
        </h2>
        <p className="text-sm text-slate-600 mb-6 leading-relaxed">
          Entre com sua conta Google para criar projetos Roblox, salvar scripts LuaU, guardar
          interfaces, registrar relatórios e consultar todo o histórico em qualquer dispositivo.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="px-6 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
        >
          Entrar com Google
        </button>
      </div>
    );
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Informe o nome do projeto.');
      return;
    }
    setError('');
    setCreating(true);
    try {
      await onCreateProject({ name: name.trim(), genre, description: description.trim() });
      setName('');
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar o projeto.');
    } finally {
      setCreating(false);
    }
  };

  const currentScript = scripts.find((s) => s.id === selectedScriptId) || scripts[0] || null;

  return (
    <div className="space-y-8 animate-rise">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Projetos</h1>
        <p className="text-sm text-slate-600">
          Organize seus jogos Roblox, scripts salvos, interfaces, assets e histórico sincronizados no Firestore.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Create + List */}
        <div className="lg:col-span-4 space-y-6">
          <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FolderPlus className="w-4 h-4 text-[#0B57D0]" />
              Novo projeto
            </div>
            <div className="space-y-1.5">
              <label htmlFor="proj-name" className="text-xs font-medium text-slate-700 block">
                Nome do jogo
              </label>
              <input
                id="proj-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                placeholder="Ex.: Mining Empire"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="proj-genre" className="text-xs font-medium text-slate-700 block">
                Gênero
              </label>
              <select
                id="proj-genre"
                value={genre}
                onChange={(e) => setGenre(e.target.value as ProjectGenre)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
              >
                {(Object.keys(GENRE_LABELS) as ProjectGenre[]).map((g) => (
                  <option key={g} value={g}>
                    {GENRE_LABELS[g]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="proj-desc" className="text-xs font-medium text-slate-700 block">
                Resumo
              </label>
              <textarea
                id="proj-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={2000}
                placeholder="Principais mecânicas, público-alvo e estilo..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0] resize-none"
              />
            </div>
            {error && <div className="text-xs text-red-700">{error}</div>}
            <button
              type="submit"
              disabled={creating}
              className="w-full py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
            >
              {creating ? 'Criando...' : 'Criar projeto'}
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 text-xs font-semibold text-slate-700">
              Seus projetos ({projects.length})
            </div>
            {loading ? (
              <div className="p-5 space-y-3">
                <div className="h-12 bg-slate-100 rounded-lg animate-pulse" />
                <div className="h-12 bg-slate-100 rounded-lg animate-pulse" />
              </div>
            ) : projects.length === 0 ? (
              <div className="p-5 text-xs text-slate-500">
                Nenhum projeto criado ainda. Use o formulário acima para começar.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {projects.map((proj) => {
                  const isActive = activeProject?.id === proj.id;
                  return (
                    <div
                      key={proj.id}
                      className={`p-4 flex items-start justify-between gap-3 transition-colors ${
                        isActive ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectProject(proj)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="text-sm font-semibold text-slate-900 truncate flex items-center gap-1.5">
                          {isActive && <CheckCircle2 className="w-3.5 h-3.5 text-[#0B57D0] shrink-0" />}
                          <span className="truncate">{proj.name}</span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {GENRE_LABELS[proj.genre]} · {STATUS_LABELS[proj.status]}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Excluir o projeto "${proj.name}"?`)) {
                            void onDeleteProject(proj.id);
                          }
                        }}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                        title="Excluir projeto"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Active Project Inspector */}
        <div className="lg:col-span-8 space-y-5">
          {!activeProject ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-sm text-slate-600">
                Selecione ou crie um projeto à esquerda para visualizar scripts, interfaces, assets e histórico.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs text-slate-500">
                    Projeto ativo · {GENRE_LABELS[activeProject.genre]}
                  </div>
                  <h2 className="text-xl font-bold text-slate-900">{activeProject.name}</h2>
                  {activeProject.description && (
                    <p className="text-sm text-slate-600 max-w-2xl">{activeProject.description}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="status-select" className="text-xs text-slate-500">
                    Status
                  </label>
                  <select
                    id="status-select"
                    value={activeProject.status}
                    onChange={(e) => void onUpdateStatus(activeProject.id, e.target.value as ProjectStatus)}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-900"
                  >
                    {(Object.keys(STATUS_LABELS) as ProjectStatus[]).map((st) => (
                      <option key={st} value={st}>
                        {STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {activeProject.planSummary && (
                <div className="bg-[#F6F8FC] border border-slate-200 rounded-lg p-4 space-y-1">
                  <div className="text-xs font-semibold text-slate-700">Plano de Arquitetura Salvo</div>
                  <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">
                    {activeProject.planSummary}
                  </p>
                </div>
              )}

              {/* Tabs */}
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
                {[
                  { id: 'scripts', label: `Scripts (${scripts.length})`, icon: FileCode2 },
                  { id: 'ui', label: `Interfaces (${uiScreens.length})`, icon: Layout },
                  { id: 'assets', label: `Assets (${assets.length})`, icon: ImageIcon },
                  { id: 'history', label: `Histórico (${history.length})`, icon: Clock },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTab(t.id as typeof tab)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        tab === t.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {tab === 'scripts' && (
                scripts.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Nenhum script salvo neste projeto ainda. Gere scripts no módulo Script Generator e clique em salvar.
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      {scripts.map((scr) => (
                        <button
                          key={scr.id}
                          type="button"
                          onClick={() => setSelectedScriptId(scr.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                            currentScript?.id === scr.id
                              ? 'bg-[#0B57D0] text-white border-[#0B57D0]'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {scr.name} · {scr.className}
                        </button>
                      ))}
                    </div>
                    {currentScript && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-4">
                          <div className="text-xs text-slate-600">
                            {currentScript.description || 'Script salvo no projeto'}
                          </div>
                          <button
                            type="button"
                            onClick={() => void onDeleteScript(currentScript.id)}
                            className="text-xs text-red-600 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Remover script
                          </button>
                        </div>
                        <CodeBlock
                          code={currentScript.code}
                          filename={currentScript.name}
                          location={currentScript.location}
                          mcpConnected={mcpConnected}
                          onSendMcp={() => void onSendScriptMcp(currentScript.code, currentScript.name)}
                        />
                      </div>
                    )}
                  </div>
                )
              )}

              {tab === 'ui' && (
                uiScreens.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Nenhuma interface salva ainda. Use o Professional UI Builder para salvar ScreenGuis.
                  </p>
                ) : (
                  <div className="space-y-5">
                    {uiScreens.map((ui) => (
                      <div key={ui.id} className="space-y-2">
                        <div className="text-sm font-semibold text-slate-900">
                          {ui.name} · <span className="text-xs font-normal text-slate-500">{ui.uiType}</span>
                        </div>
                        <CodeBlock
                          code={ui.luauCode}
                          filename={`${ui.name}.luau`}
                          location="StarterGui"
                          mcpConnected={mcpConnected}
                          onSendMcp={() => void onSendScriptMcp(ui.luauCode, ui.name)}
                        />
                      </div>
                    ))}
                  </div>
                )
              )}

              {tab === 'assets' && (
                assets.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Nenhum asset, relatório ou texto salvo ainda neste projeto.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {assets.map((ast) => (
                      <div key={ast.id} className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-slate-900">{ast.title}</div>
                            <div className="text-xs text-slate-500">{ast.kind}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void onDeleteAsset(ast.id)}
                            className="text-xs text-red-600 hover:underline cursor-pointer"
                          >
                            Excluir
                          </button>
                        </div>
                        {ast.content && (
                          <pre className="text-xs text-slate-700 whitespace-pre-wrap bg-[#F6F8FC] p-3 rounded-md max-h-48 overflow-y-auto thin-scroll">
                            {ast.content}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                )
              )}

              {tab === 'history' && (
                history.length === 0 ? (
                  <p className="text-sm text-slate-500">Nenhum evento registrado no histórico ainda.</p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {history.map((evt) => (
                      <div key={evt.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-semibold text-slate-900">{evt.action}</span>
                          <span className="mx-2 text-slate-300">·</span>
                          <span className="text-slate-600">{evt.summary}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import React, { useState } from 'react';
import { Layout, Loader2, Monitor, Save, Smartphone } from 'lucide-react';
import { apiBuildUi } from '../lib/api';
import type { GameProject, UiBuildResult, UiType } from '../types';
import { CodeBlock } from './CodeBlock';

interface UiBuilderViewProps {
  activeProject: GameProject | null;
  isAuthenticated: boolean;
  onSaveUi: (ui: UiBuildResult, uiType: UiType) => Promise<void>;
  mcpConnected: boolean;
  onSendMcp: (code: string, name: string) => Promise<void>;
  onSignIn: () => void;
}

const UI_TYPES: Array<{ id: UiType; label: string }> = [
  { id: 'shop', label: 'Loja' },
  { id: 'inventory', label: 'Inventário' },
  { id: 'menu', label: 'Menu Principal' },
  { id: 'hud', label: 'HUD / Dinheiro' },
  { id: 'rebirth', label: 'Rebirth' },
  { id: 'upgrades', label: 'Upgrades' },
  { id: 'progress', label: 'Barra de Progresso' },
];

export function UiBuilderView({
  activeProject,
  isAuthenticated,
  onSaveUi,
  mcpConnected,
  onSendMcp,
  onSignIn,
}: UiBuilderViewProps) {
  const [uiType, setUiType] = useState<UiType>('shop');
  const [theme, setTheme] = useState('Branco limpo e azul cobalto futurista com cantos arredondados');
  const [prompt, setPrompt] = useState(
    'Crie uma loja profissional de picaretas com botão fechar, saldo no topo, grade responsiva de 4 itens, preços e animação de hover com TweenService.',
  );
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<UiBuildResult | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  const handleBuild = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSavedMsg('');
    setLoading(true);
    try {
      const res = await apiBuildUi({ uiType, theme: theme.trim(), prompt: prompt.trim() });
      setResult(res.ui);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao construir interface.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!result) return;
    setSaving(true);
    setError('');
    try {
      await onSaveUi(result, uiType);
      setSavedMsg('Interface salva no projeto ativo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar interface.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-rise">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Professional UI Builder</h1>
        <p className="text-sm text-slate-600">
          Construa interfaces Roblox usando instâncias reais (<span className="font-mono text-xs">ScreenGui, Frame, UICorner, UIStroke, TweenService</span>) responsivas para celular e PC.
        </p>
      </div>

      <form onSubmit={handleBuild} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {UI_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setUiType(t.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                uiType === t.id
                  ? 'bg-[#0B57D0] text-white border-[#0B57D0]'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="ui-theme" className="text-xs font-medium text-slate-700 block">
              Estilo visual / paleta
            </label>
            <input
              id="ui-theme"
              type="text"
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 block">
              Projeto ativo
            </label>
            <div className="px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-600 truncate">
              {activeProject ? activeProject.name : 'Nenhum projeto selecionado'}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="ui-prompt" className="text-xs font-medium text-slate-700 block">
            Componentes e comportamento desejados
          </label>
          <textarea
            id="ui-prompt"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
          />
        </div>

        {error && <div className="text-xs text-red-700">{error}</div>}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layout className="w-4 h-4" />}
            {loading ? 'Construindo UI...' : 'Gerar Interface Roblox'}
          </button>
        </div>
      </form>

      {result && (
        <div className="space-y-6">
          {/* Interactive Visual Preview */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-bold text-slate-900">{result.name}</h2>
                <div className="text-xs font-mono text-slate-500">{result.location}</div>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      previewDevice === 'desktop' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    PC
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      previewDevice === 'mobile' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    Celular
                  </button>
                </div>
                {isAuthenticated ? (
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-xs font-medium rounded-lg cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? 'Salvando...' : 'Salvar UI'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="px-3.5 py-2 border border-[#0B57D0] text-[#0B57D0] text-xs font-medium rounded-lg cursor-pointer"
                  >
                    Entrar para salvar
                  </button>
                )}
              </div>
            </div>
            {savedMsg && <div className="text-xs text-emerald-700">{savedMsg}</div>}

            <p className="text-sm text-slate-600">{result.summary}</p>

            {/* Simulated Roblox ScreenGui Preview */}
            <div className="flex justify-center bg-slate-100 border border-slate-200 rounded-xl p-6 overflow-hidden">
              <div
                className={`bg-white border border-slate-200 rounded-2xl shadow-lg overflow-hidden transition-all ${
                  previewDevice === 'mobile' ? 'w-[300px]' : 'w-full max-w-[680px]'
                }`}
              >
                <div className="px-5 py-3.5 bg-[#0B57D0] text-white flex items-center justify-between">
                  <span className="text-sm font-bold">{result.name}</span>
                  <span className="text-xs opacity-90">Prévia responsiva</span>
                </div>
                <div
                  className={`p-4 grid gap-3 ${
                    previewDevice === 'mobile' ? 'grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  {result.previewItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl bg-[#F6F8FC] border border-slate-200 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">{item.title}</div>
                        <div className="text-xs text-slate-500 truncate">{item.subtitle}</div>
                      </div>
                      <span
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white shrink-0"
                        style={{ backgroundColor: item.accentHex || '#0B57D0' }}
                      >
                        {item.actionLabel}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-600">
              <strong className="text-slate-900">Responsividade:</strong> {result.responsiveNotes}
            </div>

            {/* Instance Tree */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">Hierarquia de Instâncias Roblox</h3>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-3 font-medium">Nome</th>
                      <th className="py-2 px-3 font-medium">Classe</th>
                      <th className="py-2 px-3 font-medium">Parent</th>
                      <th className="py-2 px-3 font-medium">Função</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {result.elements.map((el, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 font-mono font-medium text-slate-900">{el.instanceName}</td>
                        <td className="py-2 px-3 font-mono text-[#0B57D0]">{el.className}</td>
                        <td className="py-2 px-3 font-mono text-slate-500">{el.parent}</td>
                        <td className="py-2 px-3 text-slate-600">{el.role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <CodeBlock
              code={result.luauCode}
              filename={`${result.name}.luau`}
              location={result.location}
              mcpConnected={mcpConnected}
              onSendMcp={() => void onSendMcp(result.luauCode, result.name)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

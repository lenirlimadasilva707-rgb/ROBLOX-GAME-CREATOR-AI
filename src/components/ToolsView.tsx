import React, { useState } from 'react';
import { Check, Copy, Loader2, Save, Wrench } from 'lucide-react';
import { apiRunTool } from '../lib/api';
import type { AssetKind, GameProject } from '../types';

type ToolId = 'description' | 'idea' | 'fixer' | 'gamepass' | 'update' | 'teacher';

interface ToolsViewProps {
  activeProject: GameProject | null;
  isAuthenticated: boolean;
  onSaveOutput: (kind: AssetKind, title: string, content: string) => Promise<void>;
}

const TOOL_DEFS: Array<{
  id: ToolId;
  label: string;
  assetKind: AssetKind;
  placeholder: string;
  helper: string;
}> = [
  {
    id: 'description',
    label: 'Game Description Generator',
    assetKind: 'description',
    placeholder: 'Ex.: Simulador de mineração cristal com picaretas, pets, rebirth e eventos semanais.',
    helper: 'Gera descrição profissional pronta para a página oficial do jogo no Roblox.',
  },
  {
    id: 'idea',
    label: 'Game Idea Generator',
    assetKind: 'idea',
    placeholder: 'Ex.: Gosto de jogos rápidos para celular com progressão de coleção e ranking.',
    helper: 'Sugere 3 conceitos originais com loop principal e arquitetura técnica.',
  },
  {
    id: 'fixer',
    label: 'Script Fixer',
    assetKind: 'test_report',
    placeholder: 'Cole aqui o script LuaU com bug e/ou a mensagem de erro do Output...',
    helper: 'Encontra a causa raiz, informa o local exato e entrega o LuaU corrigido.',
  },
  {
    id: 'gamepass',
    label: 'Gamepass Creator',
    assetKind: 'gamepass',
    placeholder: 'Ex.: Jogo de Tycoon futurista com foco em automação e cosméticos.',
    helper: 'Planeja gamepasses balanceados e gera script LuaU com MarketplaceService.',
  },
  {
    id: 'update',
    label: 'Update Announcement',
    assetKind: 'update',
    placeholder: 'Ex.: Nova mina de safira, 5 novos pets lendários e correção no DataStore.',
    helper: 'Cria changelog profissional para Roblox, comunidade e aviso in-game.',
  },
  {
    id: 'teacher',
    label: 'Roblox Teacher',
    assetKind: 'idea',
    placeholder: 'Ex.: Como funcionam RemoteEvents com validação server-side no Roblox?',
    helper: 'Aulas claras e práticas de desenvolvimento Roblox e LuaU.',
  },
];

export function ToolsView({ activeProject, isAuthenticated, onSaveOutput }: ToolsViewProps) {
  const [selected, setSelected] = useState<ToolId>('description');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  const activeTool = TOOL_DEFS.find((t) => t.id === selected) || TOOL_DEFS[0];

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (input.trim().length < 4) {
      setError('Digite uma descrição ou código válido antes de gerar.');
      return;
    }
    setError('');
    setSavedMsg('');
    setLoading(true);
    try {
      const res = await apiRunTool({
        tool: selected,
        prompt: input.trim(),
        projectName: activeProject?.name,
      });
      setResult(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao executar ferramenta.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(result);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6 animate-rise">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Outras Ferramentas</h1>
        <p className="text-sm text-slate-600">
          Conjunto completo para publicação, correção de scripts, monetização, anúncios e aprendizado de Roblox Studio.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {TOOL_DEFS.map((tool) => (
          <button
            key={tool.id}
            type="button"
            onClick={() => {
              setSelected(tool.id);
              setError('');
              setSavedMsg('');
            }}
            className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
              selected === tool.id
                ? 'bg-[#EFF6FF] border-[#0B57D0] text-slate-900'
                : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700'
            }`}
          >
            <div className="text-sm font-semibold text-slate-900">{tool.label}</div>
            <div className="text-xs text-slate-600 mt-1">{tool.helper}</div>
          </button>
        ))}
      </div>

      <form onSubmit={handleRun} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="text-base font-semibold text-slate-900">{activeTool.label}</div>
        <textarea
          rows={6}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={activeTool.placeholder}
          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
        />
        {error && <div className="text-xs text-red-700">{error}</div>}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-sm font-medium rounded-lg cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />}
            {loading ? 'Processando...' : 'Gerar agora'}
          </button>
        </div>
      </form>

      {result && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">Resultado</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#0B57D0]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copiado' : 'Copiar'}
              </button>
              {isAuthenticated && activeProject && (
                <button
                  type="button"
                  onClick={async () => {
                    await onSaveOutput(activeTool.assetKind, activeTool.label, result);
                    setSavedMsg('Salvo no projeto ativo.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0B57D0] hover:bg-[#0842A0] rounded-md cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Salvar no Projeto
                </button>
              )}
            </div>
          </div>
          {savedMsg && <div className="text-xs text-emerald-700">{savedMsg}</div>}
          <pre className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed bg-[#F6F8FC] border border-slate-200 p-4 rounded-lg">
            {result}
          </pre>
        </div>
      )}
    </div>
  );
}

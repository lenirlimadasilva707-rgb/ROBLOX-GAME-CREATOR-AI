import React, { useEffect, useState } from 'react';
import { Code2, Loader2, Save } from 'lucide-react';
import { apiGenerateScript } from '../lib/api';
import {
  SCRIPT_CATEGORY_LABELS,
  type GameProject,
  type GeneratedScriptResult,
  type ScriptCategory,
  type ScriptClassName,
} from '../types';
import { CodeBlock } from './CodeBlock';

interface ScriptStudioViewProps {
  activeProject: GameProject | null;
  isAuthenticated: boolean;
  preset?: { prompt: string; category: ScriptCategory; className: ScriptClassName } | null;
  onClearPreset: () => void;
  onSaveScript: (script: GeneratedScriptResult) => Promise<void>;
  mcpConnected: boolean;
  onSendScriptMcp: (code: string, name: string) => Promise<void>;
  onSignIn: () => void;
}

const SCRIPT_PRESETS: Array<{ label: string; category: ScriptCategory; className: ScriptClassName; prompt: string }> = [
  {
    label: 'DataStore + Leaderstats',
    category: 'datastore',
    className: 'Script',
    prompt: 'Sistema completo de leaderstats (Dinheiro, Gemas, Rebirth) com DataStoreService seguro, pcall, AutoSave a cada 120s e BindToClose.',
  },
  {
    label: 'Sistema de Pets com Raridade',
    category: 'pet',
    className: 'ModuleScript',
    prompt: 'Módulo de pets com raridades (Comum, Raro, Épico, Lendário), chances ponderadas de RNG, multiplicador de moedas e proteção anti-exploit.',
  },
  {
    label: 'Loja de Picaretas / Upgrades',
    category: 'shop',
    className: 'Script',
    prompt: 'Servidor de loja com validação de preço no servidor, compra via RemoteFunction, equipamento automático da ferramenta e feedback de erro.',
  },
  {
    label: 'Gamepasses Balanceados',
    category: 'gamepass',
    className: 'Script',
    prompt: 'Gerenciador de Gamepasses usando MarketplaceService (2x Dinheiro, Auto Collect, VIP) com cache seguro por jogador e verificação em entrada.',
  },
];

export function ScriptStudioView({
  activeProject,
  isAuthenticated,
  preset,
  onClearPreset,
  onSaveScript,
  mcpConnected,
  onSendScriptMcp,
  onSignIn,
}: ScriptStudioViewProps) {
  const [category, setCategory] = useState<ScriptCategory>('economy');
  const [className, setClassName] = useState<ScriptClassName | ''>('');
  const [prompt, setPrompt] = useState(
    'Crie um sistema completo de dinheiro e rebirth com validação server-side, multiplicador exponencial e leaderstats.',
  );
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<GeneratedScriptResult | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState('');
  const [sendingMcp, setSendingMcp] = useState(false);

  useEffect(() => {
    if (preset) {
      setPrompt(preset.prompt);
      setCategory(preset.category);
      setClassName(preset.className);
      onClearPreset();
    }
  }, [preset, onClearPreset]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (prompt.trim().length < 4) {
      setError('Descreva o script que deseja gerar.');
      return;
    }
    setError('');
    setSavedNote('');
    setGenerating(true);
    try {
      const res = await apiGenerateScript({
        prompt: prompt.trim(),
        category,
        className: className || undefined,
        projectName: activeProject?.name,
      });
      setResult(res.script);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar script LuaU.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = async () => {
    if (!result) return;
    setSaving(true);
    setError('');
    try {
      await onSaveScript(result);
      setSavedNote('Script salvo no projeto ativo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar script.');
    } finally {
      setSaving(false);
    }
  };

  const handleMcp = async () => {
    if (!result) return;
    setSendingMcp(true);
    try {
      await onSendScriptMcp(result.code, result.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao enviar via MCP.');
    } finally {
      setSendingMcp(false);
    }
  };

  return (
    <div className="space-y-6 animate-rise">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Script Generator (LuaU)</h1>
        <p className="text-sm text-slate-600">
          Gere sistemas completos em LuaU com o nome exato do arquivo e o caminho correto no Explorer do Roblox Studio.
        </p>
      </div>

      {/* Quick Presets */}
      <div className="flex flex-wrap gap-2">
        {SCRIPT_PRESETS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => {
              setCategory(item.category);
              setClassName(item.className);
              setPrompt(item.prompt);
            }}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-[#0B57D0] hover:text-[#0B57D0] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {item.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleGenerate} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="scr-cat" className="text-xs font-medium text-slate-700 block">
              Sistema / Categoria
            </label>
            <select
              id="scr-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as ScriptCategory)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {(Object.keys(SCRIPT_CATEGORY_LABELS) as ScriptCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {SCRIPT_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="scr-class" className="text-xs font-medium text-slate-700 block">
              Classe do Script
            </label>
            <select
              id="scr-class"
              value={className}
              onChange={(e) => setClassName(e.target.value as ScriptClassName | '')}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Automática (recomendado)</option>
              <option value="Script">Script (Server)</option>
              <option value="LocalScript">LocalScript (Client)</option>
              <option value="ModuleScript">ModuleScript (Compartilhado)</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="scr-prompt" className="text-xs font-medium text-slate-700 block">
            O que o script precisa fazer?
          </label>
          <textarea
            id="scr-prompt"
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Descreva regras, eventos remotos, moedas, raridades, limites e comportamento..."
            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
          />
        </div>

        {error && <div className="text-xs text-red-700">{error}</div>}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-500">
            {activeProject ? `Projeto ativo: ${activeProject.name}` : 'Sem projeto selecionado'}
          </span>
          <button
            type="submit"
            disabled={generating}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
          >
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Code2 className="w-4 h-4" />}
            {generating ? 'Gerando LuaU...' : 'Gerar Script LuaU'}
          </button>
        </div>
      </form>

      {result && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <div className="space-y-1">
              <div className="text-xs text-[#0B57D0] font-medium">
                {result.className} · {SCRIPT_CATEGORY_LABELS[result.category]}
              </div>
              <h2 className="text-xl font-bold text-slate-900">{result.name}</h2>
              <div className="text-xs font-mono text-slate-700">
                Local exato no Explorer: <strong>{result.location}</strong>
              </div>
              <p className="text-sm text-slate-600 max-w-2xl pt-1">{result.description}</p>
            </div>
            <div className="flex flex-col items-end gap-2">
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Salvando...' : 'Salvar no Projeto'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-4 py-2 border border-[#0B57D0] text-[#0B57D0] text-xs font-medium rounded-lg hover:bg-[#EFF6FF] cursor-pointer"
                >
                  Entrar para salvar
                </button>
              )}
              {savedNote && <span className="text-xs text-emerald-700">{savedNote}</span>}
            </div>
          </div>

          <CodeBlock
            code={result.code}
            filename={result.name}
            location={result.location}
            mcpConnected={mcpConnected}
            sendingMcp={sendingMcp}
            onSendMcp={() => void handleMcp()}
          />

          {result.setupSteps.length > 0 && (
            <div className="space-y-2 pt-2">
              <h3 className="text-sm font-semibold text-slate-900">Como instalar no Roblox Studio</h3>
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-600">
                {result.setupSteps.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

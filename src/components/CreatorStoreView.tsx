import React, { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Search, ShieldCheck, Save } from 'lucide-react';
import { apiRunTool, apiSearchCreatorStore } from '../lib/api';
import type { GameProject, StoreItem } from '../types';

interface CreatorStoreViewProps {
  activeProject: GameProject | null;
  isAuthenticated: boolean;
  initialQuery?: string;
  onSaveAudit: (title: string, content: string) => Promise<void>;
}

export function CreatorStoreView({
  activeProject,
  isAuthenticated,
  initialQuery = '',
  onSaveAudit,
}: CreatorStoreViewProps) {
  const [query, setQuery] = useState(initialQuery || 'mining crystal cave');
  const [category, setCategory] = useState('10');
  const [searching, setSearching] = useState(false);
  const [items, setItems] = useState<StoreItem[]>([]);
  const [searchError, setSearchError] = useState('');

  // Security Audit
  const [auditInput, setAuditInput] = useState('');
  const [auditing, setAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState('');
  const [auditError, setAuditError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearchError('');
    setSearching(true);
    try {
      const res = await apiSearchCreatorStore(query.trim(), category);
      setItems(res.items);
      if (res.items.length === 0) {
        setSearchError('Nenhum modelo encontrado para esta busca.');
      }
    } catch (err) {
      setItems([]);
      setSearchError(err instanceof Error ? err.message : 'Erro ao consultar a Creator Store.');
    } finally {
      setSearching(false);
    }
  };

  const handleAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (auditInput.trim().length < 5) {
      setAuditError('Cole a descrição, ID ou código LuaU do modelo para auditar.');
      return;
    }
    setAuditError('');
    setSavedMsg('');
    setAuditing(true);
    try {
      const res = await apiRunTool({
        tool: 'store_audit',
        prompt: auditInput.trim(),
        projectName: activeProject?.name,
      });
      setAuditResult(res.result);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Falha ao executar auditoria.');
    } finally {
      setAuditing(false);
    }
  };

  return (
    <div className="space-y-6 animate-rise">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Creator Store Access</h1>
        <p className="text-sm text-slate-600">
          Pesquise modelos reais na Creator Store do Roblox e execute auditoria de segurança contra scripts maliciosos antes de inserir no Studio.
        </p>
      </div>

      <form onSubmit={handleSearch} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[220px] space-y-1.5">
          <label htmlFor="store-q" className="text-xs font-medium text-slate-700 block">
            Termo de busca
          </label>
          <input
            id="store-q"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ex.: mining cart, sci-fi shop, sports car, tree pack..."
            className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="store-cat" className="text-xs font-medium text-slate-700 block">
            Categoria
          </label>
          <select
            id="store-cat"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="10">Modelos 3D</option>
            <option value="40">Meshes</option>
            <option value="13">Decals</option>
            <option value="3">Áudios</option>
          </select>
        </div>
        <button
          type="submit"
          disabled={searching}
          className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white rounded-lg cursor-pointer"
        >
          {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          Pesquisar
        </button>
      </form>

      {searchError && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 leading-relaxed">
          {searchError}
        </div>
      )}

      {items.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => (
            <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="text-xs text-slate-500">
                  {item.creatorName}
                  {item.isVerifiedCreator ? ' · Criador verificado' : ''}
                  {item.hasScripts === true ? ' · Contém scripts' : item.hasScripts === false ? ' · Sem scripts' : ''}
                </div>
                <h3 className="text-sm font-semibold text-slate-900">{item.name}</h3>
                <p className="text-xs text-slate-600 line-clamp-3">{item.description || 'Sem descrição.'}</p>
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() =>
                    setAuditInput(
                      `Asset ID: ${item.id}\nNome: ${item.name}\nCriador: ${item.creatorName}\nContém scripts: ${String(item.hasScripts)}\nDescrição: ${item.description}`,
                    )
                  }
                  className="flex-1 px-3 py-1.5 text-xs font-medium text-[#0B57D0] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-md cursor-pointer"
                >
                  Auditar segurança
                </button>
                {item.storeUrl && (
                  <a
                    href={item.storeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 text-slate-500 hover:text-slate-900"
                    title="Abrir na Creator Store"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Script & Model Security Auditor */}
      <form onSubmit={handleAudit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <ShieldCheck className="w-4 h-4 text-[#0B57D0]" />
          Auditoria de Segurança antes de Inserir
        </div>
        <p className="text-xs text-slate-600">
          Verifique scripts ou metadados de qualquer modelo desconhecido em busca de <code className="font-mono">require(id)</code>, <code className="font-mono">loadstring</code>, <code className="font-mono">getfenv</code> ou backdoors antes de usá-lo no Roblox Studio.
        </p>
        <textarea
          rows={5}
          value={auditInput}
          onChange={(e) => setAuditInput(e.target.value)}
          placeholder="Cole aqui o código LuaU interno do modelo ou os detalhes do asset selecionado acima..."
          className="w-full px-3.5 py-2.5 text-xs font-mono border border-slate-300 rounded-lg"
        />
        {auditError && <div className="text-xs text-red-700">{auditError}</div>}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={auditing}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-sm font-medium rounded-lg cursor-pointer"
          >
            {auditing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            Executar Auditoria
          </button>
        </div>
        {auditResult && (
          <div className="space-y-3 pt-2">
            {isAuthenticated && activeProject && (
              <div className="flex items-center justify-between">
                <span className="text-xs text-emerald-700">{savedMsg}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await onSaveAudit('Auditoria Creator Store', auditResult);
                    setSavedMsg('Auditoria salva no projeto.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0B57D0] text-white rounded-lg cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Salvar auditoria
                </button>
              </div>
            )}
            <pre className="text-xs text-slate-800 whitespace-pre-wrap bg-[#F6F8FC] border border-slate-200 p-4 rounded-lg leading-relaxed">
              {auditResult}
            </pre>
          </div>
        )}
      </form>
    </div>
  );
}

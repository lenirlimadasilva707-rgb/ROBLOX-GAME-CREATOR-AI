import React, { useState } from 'react';
import { ExternalLink, Loader2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { apiCheckUpdates } from '../lib/api';
import { APP_VERSION, type UpdateCheckResult } from '../types';

interface UpdatesModalProps {
  open: boolean;
  onClose: () => void;
}

const STORAGE_KEY = 'roblox-creator-ai-github-repo';

export function UpdatesModal({ open, onClose }: UpdatesModalProps) {
  const [repo, setRepo] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setChecking(true);
    try {
      const trimmed = repo.trim();
      if (trimmed) {
        try {
          localStorage.setItem(STORAGE_KEY, trimmed);
        } catch {
          // ignore storage errors
        }
      }
      const data = await apiCheckUpdates(trimmed || undefined);
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Não foi possível verificar atualizações.');
    } finally {
      setChecking(false);
    }
  };

  const safeExternalUrl = (url?: string): string | null => {
    if (!url) return null;
    return url.startsWith('https://github.com/') ? url : null;
  };

  const releaseUrl = safeExternalUrl(result?.releaseUrl);
  const apkUrl = safeExternalUrl(result?.apkDownloadUrl);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="updates-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl overflow-hidden animate-rise">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="updates-title" className="text-base font-bold text-slate-900">
              Verificar atualizações
            </h2>
            <p className="text-xs text-slate-500">
              Versão atual: <span className="font-mono tabular-nums">v{APP_VERSION}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleCheck} className="p-6 space-y-5">
          <div className="space-y-1.5">
            <label htmlFor="gh-repo" className="text-xs font-medium text-slate-700 block">
              Repositório GitHub (opcional se já configurado no servidor)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="gh-repo"
                type="text"
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                placeholder="usuario/roblox-game-creator-ai"
                className="flex-1 px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
              />
              <button
                type="submit"
                disabled={checking}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                {checking ? 'Consultando...' : 'Verificar'}
              </button>
            </div>
          </div>

          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {result && (
            <div className="bg-[#F6F8FC] border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-slate-500">Versão instalada</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                    v{result.currentVersion}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Versão mais recente</div>
                  <div className="font-mono font-semibold text-[#0B57D0] mt-0.5 tabular-nums">
                    {result.latestVersion ? `v${result.latestVersion}` : '—'}
                  </div>
                </div>
              </div>

              {result.message && (
                <p className="text-xs text-slate-600 leading-relaxed">{result.message}</p>
              )}

              {result.configured && result.latestVersion && !result.message && (
                <div className="text-xs font-medium text-slate-900">
                  {result.updateAvailable
                    ? `Nova versão disponível: v${result.latestVersion}`
                    : 'Você já está na versão mais recente.'}
                </div>
              )}

              {result.releaseNotes && (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-slate-700">Novidades</div>
                  <pre className="text-xs text-slate-600 whitespace-pre-wrap max-h-40 overflow-y-auto thin-scroll bg-white border border-slate-200 rounded-lg p-3">
                    {result.releaseNotes}
                  </pre>
                </div>
              )}

              {(releaseUrl || apkUrl) && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {releaseUrl && (
                    <a
                      href={releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0B57D0] hover:bg-[#0842A0] text-white rounded-lg transition-colors"
                    >
                      Abrir página oficial no GitHub
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {apkUrl && result.updateAvailable && (
                    <a
                      href={apkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#0B57D0] text-[#0B57D0] hover:bg-[#EFF6FF] rounded-lg transition-colors"
                    >
                      Baixar APK da Release
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex items-start gap-2.5 text-[11px] text-slate-500 pt-1">
            <ShieldCheck className="w-4 h-4 text-[#0B57D0] shrink-0 mt-0.5" />
            <span>
              Este aplicativo não realiza instalações silenciosas. Ao atualizar no Android, o
              download é aberto no navegador oficial e segue as permissões normais do sistema.
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Image as ImageIcon,
  Loader2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  ImageGenerationApiError,
  apiGenerateImage,
  apiGetImageStatus,
  type ImageAttemptInfo,
  type ImageGenerateResponse,
  type ImageProviderAvailability,
} from '../lib/api';
import {
  deleteLocalMedia,
  listLocalMedia,
  saveLocalMedia,
  type LocalMediaRecord,
} from '../lib/localImages';
import { SHOWCASE_IMAGES, type GameProject } from '../types';

interface MediaStudioViewProps {
  activeProject: GameProject | null;
  onSaveAssetMeta: (input: { kind: 'thumbnail' | 'icon'; title: string; prompt: string }) => Promise<void>;
  isAuthenticated: boolean;
}

const STYLE_PRESETS = [
  '3D estilizado profissional para Roblox',
  'Branco e azul futurista limpo',
  'Aventura vibrante iluminada pelo sol',
  'Renderização cinematográfica de estúdio',
];

export function MediaStudioView({
  activeProject,
  onSaveAssetMeta,
  isAuthenticated,
}: MediaStudioViewProps) {
  const [kind, setKind] = useState<'thumbnail' | 'icon'>('thumbnail');
  const [style, setStyle] = useState(STYLE_PRESETS[0]);
  const [prompt, setPrompt] = useState(
    'Minerador com picareta azul brilhante diante de uma caverna de cristais e ouro em uma ilha flutuante ensolarada.',
  );
  const [generating, setGenerating] = useState(false);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [generatedMeta, setGeneratedMeta] = useState<Omit<ImageGenerateResponse, 'imageUrl'> | null>(null);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [retrySeconds, setRetrySeconds] = useState<number | undefined>(undefined);
  const [errorAttempts, setErrorAttempts] = useState<ImageAttemptInfo[]>([]);
  const [providerStatus, setProviderStatus] = useState<ImageProviderAvailability | null>(null);
  const [gallery, setGallery] = useState<LocalMediaRecord[]>([]);

  const loadGallery = async () => {
    try {
      const items = await listLocalMedia(activeProject?.id);
      setGallery(items);
    } catch {
      // IndexedDB unavailable
    }
  };

  useEffect(() => {
    void loadGallery();
  }, [activeProject?.id]);

  useEffect(() => {
    let cancelled = false;
    apiGetImageStatus()
      .then((st) => {
        if (!cancelled) setProviderStatus(st);
      })
      .catch(() => {
        // Non-blocking status check
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!retrySeconds || retrySeconds <= 0) return;
    const timer = window.setInterval(() => {
      setRetrySeconds((prev) => (prev && prev > 1 ? prev - 1 : undefined));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retrySeconds]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (prompt.trim().length < 5) {
      setError('Descreva a cena desejada com pelo menos 5 caracteres.');
      setErrorCode(undefined);
      setErrorAttempts([]);
      return;
    }
    setError('');
    setErrorCode(undefined);
    setRetrySeconds(undefined);
    setErrorAttempts([]);
    setGenerating(true);
    try {
      const res = await apiGenerateImage({ prompt: prompt.trim(), kind, style });
      setGeneratedUrl(res.imageUrl);
      const { imageUrl: _url, ...meta } = res;
      setGeneratedMeta(meta);
      const id = `img_${Date.now()}`;
      const record: LocalMediaRecord = {
        id,
        projectId: activeProject?.id || 'global',
        kind,
        title: `${kind === 'thumbnail' ? 'Thumbnail' : 'Ícone'} — ${prompt.slice(0, 48)}`,
        prompt: prompt.trim(),
        dataUrl: res.imageUrl,
        createdAt: new Date().toISOString(),
      };
      await saveLocalMedia(record);
      await loadGallery();
      if (isAuthenticated && activeProject) {
        await onSaveAssetMeta({
          kind,
          title: record.title,
          prompt: record.prompt,
        });
      }
    } catch (err) {
      if (err instanceof ImageGenerationApiError) {
        setError(err.message);
        setErrorCode(err.code);
        setRetrySeconds(err.retryAfterSeconds);
        setErrorAttempts(err.attempts);
      } else {
        setError(err instanceof Error ? err.message : 'Erro ao gerar imagem.');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = (dataUrl: string, name: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${name.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
    a.click();
  };

  const handleDelete = async (id: string) => {
    await deleteLocalMedia(id);
    await loadGallery();
  };

  const activeFreeCount =
    providerStatus?.providers.filter((p) => p.available && p.freeTier).length ?? 2;

  return (
    <div className="space-y-6 animate-rise">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Thumbnail & Icon Generator</h1>
        <p className="text-sm text-slate-600">
          Gere thumbnails 16:9 e ícones 1:1 reais com fallback automático gratuito (sem assinatura ou
          créditos). As imagens ficam salvas localmente neste dispositivo (IndexedDB) e os metadados
          sincronizam com seu projeto.
        </p>
      </div>

      {/* Honest Free Pipeline Summary */}
      <div className="bg-[#EFF6FF] border border-blue-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#0842A0]">
        <div className="flex items-center gap-2 font-medium">
          <ShieldCheck className="w-4 h-4 text-[#0B57D0] shrink-0" />
          <span>
            {activeFreeCount} motor(es) gratuito(s) real(is) configurado(s) com alternativa
            automática — zero cobrança ao usuário e nenhuma imagem simulada.
          </span>
        </div>
        {providerStatus && (
          <details className="text-[11px] text-slate-700 w-full sm:w-auto">
            <summary className="cursor-pointer font-medium text-[#0B57D0] hover:underline">
              Ver motores disponíveis
            </summary>
            <div className="mt-2 bg-white border border-blue-100 rounded-lg p-3 space-y-2 max-w-md">
              {providerStatus.providers.map((p) => (
                <div key={p.id} className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{p.label}</div>
                    <div className="text-[11px] text-slate-500">{p.detail}</div>
                  </div>
                  <span
                    className={`shrink-0 text-[10px] font-medium px-2 py-0.5 rounded border ${
                      p.available && p.freeTier
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : p.available
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-slate-50 text-slate-500 border-slate-200'
                    }`}
                  >
                    {p.available && p.freeTier
                      ? 'Gratuito'
                      : p.available
                      ? 'Requer faturamento'
                      : 'Opcional'}
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>

      <form onSubmit={handleGenerate} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setKind('thumbnail')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                kind === 'thumbnail' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Thumbnail (16:9)
            </button>
            <button
              type="button"
              onClick={() => setKind('icon')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                kind === 'icon' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Ícone do Jogo (1:1)
            </button>
          </div>
          <select
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
          >
            {STYLE_PRESETS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="img-prompt" className="text-xs font-medium text-slate-700 block">
            Descrição visual da cena
          </label>
          <textarea
            id="img-prompt"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
          />
        </div>

        {error && (
          <div
            className={`p-3.5 rounded-lg border text-xs leading-relaxed space-y-2 ${
              errorCode === 'RATE_LIMITED' || errorCode === 'QUOTA_EXCEEDED'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            <div className="flex items-start gap-2">
              {errorCode === 'RATE_LIMITED' || errorCode === 'QUOTA_EXCEEDED' ? (
                <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              )}
              <div className="space-y-1">
                <p>{error}</p>
                {retrySeconds !== undefined && retrySeconds > 0 && (
                  <p className="font-medium">
                    Você poderá tentar novamente em aproximadamente{' '}
                    <span className="font-mono tabular-nums">{retrySeconds}s</span>.
                  </p>
                )}
              </div>
            </div>
            {errorAttempts.length > 0 && (
              <details className="pl-6 text-[11px] opacity-90">
                <summary className="cursor-pointer font-medium hover:underline">
                  Ver diagnóstico técnico das tentativas ({errorAttempts.length})
                </summary>
                <ul className="mt-1.5 space-y-1">
                  {errorAttempts.map((a, idx) => (
                    <li key={`${a.provider}-${a.model}-${idx}`}>
                      <span className="font-semibold">{a.providerLabel}</span> ({a.model}):{' '}
                      {a.reason || (a.status ? `HTTP ${a.status}` : 'Indisponível')}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-500">
            {generating
              ? 'Gerando arte real (pode levar 10–45 s na fila gratuita)...'
              : 'Prioridade automática: servidor próprio → motor gratuito público → rede comunitária.'}
          </span>
          <button
            type="submit"
            disabled={generating || Boolean(retrySeconds && retrySeconds > 0)}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
          >
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
            {generating
              ? 'Gerando arte...'
              : retrySeconds && retrySeconds > 0
              ? `Aguarde ${retrySeconds}s`
              : kind === 'thumbnail'
              ? 'Gerar Thumbnail'
              : 'Gerar Ícone'}
          </button>
        </div>
      </form>

      {generatedUrl && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Resultado gerado
              </h2>
              {generatedMeta && (
                <div className="text-[11px] text-slate-500">
                  {generatedMeta.providerLabel} ·{' '}
                  <span className="font-mono tabular-nums">
                    {generatedMeta.width}×{generatedMeta.height}
                  </span>{' '}
                  ({generatedMeta.aspectRatio})
                  {generatedMeta.freeTier ? ' · Gratuito' : ''}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => handleDownload(generatedUrl, `roblox_${kind}`)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar PNG
            </button>
          </div>
          <div className={kind === 'icon' ? 'max-w-xs mx-auto aspect-square' : 'aspect-video'}>
            <img
              src={generatedUrl}
              alt="Arte gerada para Roblox"
              className="w-full h-full object-cover rounded-xl border border-slate-200"
            />
          </div>
        </div>
      )}

      {/* Saved Local Gallery */}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">Galeria salva neste dispositivo</h2>
        {gallery.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              { img: SHOWCASE_IMAGES.mining, label: 'Referência · Mineração' },
              { img: SHOWCASE_IMAGES.obby, label: 'Referência · Obby Tower' },
              { img: SHOWCASE_IMAGES.tycoon, label: 'Referência · Tech Tycoon' },
            ].map((ref) => (
              <div key={ref.label} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="aspect-video bg-slate-100">
                  <img
                    src={ref.img}
                    alt={ref.label}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="px-4 py-2.5 text-xs text-slate-600">{ref.label}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {gallery.map((item) => (
              <div key={item.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                <div className={item.kind === 'icon' ? 'aspect-square bg-slate-100' : 'aspect-video bg-slate-100'}>
                  <img src={item.dataUrl} alt={item.title} className="w-full h-full object-cover" />
                </div>
                <div className="p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 truncate">{item.title}</div>
                    <div className="text-[11px] text-slate-500">{item.kind}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDownload(item.dataUrl, item.id)}
                      className="p-1.5 text-slate-600 hover:text-[#0B57D0] cursor-pointer"
                      title="Baixar"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      title="Remover"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BrainCircuit,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  FlaskConical,
  GitBranch,
  Loader2,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  apiExportTrainingDataset,
  apiGetAiCoreStatus,
  apiGetBenchmarkCatalog,
  apiRunBenchmarks,
} from '../lib/api';
import {
  AI_MEMORY_CATEGORY_LABELS,
  type AiCoreStatus,
  type AiMemoryCategory,
  type AiMemoryItem,
  type AiModelVersionRecord,
  type AiTrainingMethod,
  type AiVersionStatus,
  type BenchmarkCatalogTask,
  type BenchmarkSuiteRunResult,
  type ProjectScript,
  type ReferenceModelComparison,
  type SavedAiBenchmarkRun,
} from '../types';

interface AiEvolutionViewProps {
  isAuthenticated: boolean;
  onSignIn: () => void;
  memories: AiMemoryItem[];
  savedBenchmarks: SavedAiBenchmarkRun[];
  versions: AiModelVersionRecord[];
  scripts: ProjectScript[];
  onCreateMemory: (input: {
    title: string;
    category: AiMemoryCategory;
    content: string;
  }) => Promise<void>;
  onToggleMemory: (memoryId: string, enabled: boolean) => Promise<void>;
  onDeleteMemory: (memoryId: string) => Promise<void>;
  onSaveBenchmark: (run: BenchmarkSuiteRunResult) => Promise<void>;
  onDeleteBenchmark: (runId: string) => Promise<void>;
  onCreateVersion: (input: {
    versionTag: string;
    baseModel: string;
    trainingMethod: AiTrainingMethod;
    status: AiVersionStatus;
    benchmarkScore?: number;
    notes?: string;
  }) => Promise<void>;
  onUpdateVersionStatus: (versionId: string, status: AiVersionStatus) => Promise<void>;
  onDeleteVersion: (versionId: string) => Promise<void>;
}

const TRAINING_METHOD_LABELS: Record<AiTrainingMethod, string> = {
  bootstrap: 'Bootstrapping',
  lora: 'LoRA',
  qlora: 'QLoRA (4-bit)',
  full_finetune: 'Fine-tuning completo',
  distillation: 'Destilação',
  pretraining: 'Pré-treinamento próprio',
};

const VERSION_STATUS_LABELS: Record<AiVersionStatus, string> = {
  draft: 'Rascunho',
  evaluated: 'Avaliada',
  candidate: 'Candidata',
  active: 'Ativa',
  rejected: 'Rejeitada',
};

export function AiEvolutionView({
  isAuthenticated,
  onSignIn,
  memories,
  savedBenchmarks,
  versions,
  scripts,
  onCreateMemory,
  onToggleMemory,
  onDeleteMemory,
  onSaveBenchmark,
  onDeleteBenchmark,
  onCreateVersion,
  onUpdateVersionStatus,
  onDeleteVersion,
}: AiEvolutionViewProps) {
  const [tab, setTab] = useState<'architecture' | 'memory' | 'benchmarks'>('architecture');
  const [coreStatus, setCoreStatus] = useState<AiCoreStatus | null>(null);
  const [catalog, setCatalog] = useState<BenchmarkCatalogTask[]>([]);
  const [referenceModels, setReferenceModels] = useState<ReferenceModelComparison[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [error, setError] = useState('');

  // Long-term memory form
  const [memTitle, setMemTitle] = useState('');
  const [memCategory, setMemCategory] = useState<AiMemoryCategory>('architecture');
  const [memContent, setMemContent] = useState('');
  const [memSearch, setMemSearch] = useState('');
  const [memSaving, setMemSaving] = useState(false);

  // Benchmark execution state
  const [versionTagInput, setVersionTagInput] = useState('rgcai-core-v1.0.0');
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [runningBench, setRunningBench] = useState(false);
  const [latestBenchResult, setLatestBenchResult] = useState<BenchmarkSuiteRunResult | null>(null);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);

  // Version registry form
  const [verTag, setVerTag] = useState('');
  const [verBase, setVerBase] = useState('open-weights-coder');
  const [verMethod, setVerMethod] = useState<AiTrainingMethod>('lora');
  const [verNotes, setVerNotes] = useState('');
  const [verSaving, setVerSaving] = useState(false);

  // Dataset export state
  const [exporting, setExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoadingMeta(true);
    Promise.all([apiGetAiCoreStatus(), apiGetBenchmarkCatalog()])
      .then(([status, cat]) => {
        if (cancelled) return;
        setCoreStatus(status);
        setCatalog(cat.tasks);
        setReferenceModels(cat.referenceModels);
        setSelectedTaskIds(cat.tasks.map((t) => t.id));
        setVersionTagInput(status.version);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Falha ao carregar Núcleo IA.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMeta(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const enabledMemories = useMemo(() => memories.filter((m) => m.enabled), [memories]);

  const filteredMemories = useMemo(() => {
    const q = memSearch.trim().toLowerCase();
    if (!q) return memories;
    return memories.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        AI_MEMORY_CATEGORY_LABELS[m.category].toLowerCase().includes(q),
    );
  }, [memories, memSearch]);

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memTitle.trim() || !memContent.trim() || memSaving) return;
    setError('');
    setMemSaving(true);
    try {
      await onCreateMemory({
        title: memTitle.trim(),
        category: memCategory,
        content: memContent.trim(),
      });
      setMemTitle('');
      setMemContent('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar memória.');
    } finally {
      setMemSaving(false);
    }
  };

  const handleRunBenchmarks = async () => {
    if (runningBench || selectedTaskIds.length === 0) return;
    setError('');
    setRunningBench(true);
    try {
      const res = await apiRunBenchmarks({
        taskIds: selectedTaskIds,
        versionTag: versionTagInput.trim() || 'rgcai-core-v1.0.0',
        memories: enabledMemories.slice(0, 16).map((m) => ({
          title: m.title,
          category: AI_MEMORY_CATEGORY_LABELS[m.category],
          content: m.content,
        })),
      });
      setLatestBenchResult(res);
      if (isAuthenticated) {
        await onSaveBenchmark(res).catch(() => {
          // Display live result even if persistence fails
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao executar suíte de benchmarks.');
    } finally {
      setRunningBench(false);
    }
  };

  const handleExportDataset = async () => {
    setError('');
    setExportFeedback('');
    setExporting(true);
    try {
      const samples = [
        ...memories.map((m) => ({
          instruction: `Aplique a diretriz "${m.title}" (${AI_MEMORY_CATEGORY_LABELS[m.category]}) em desenvolvimento Roblox/Luau.`,
          response: m.content,
          category: m.category,
          source: 'long_term_memory',
        })),
        ...scripts.map((s) => ({
          instruction: `Crie o ${s.className} "${s.name}" em ${s.location}. ${s.description || ''}`.trim(),
          response: `\`\`\`lua\n${s.code}\n\`\`\``,
          category: s.category,
          source: 'project_script',
        })),
        ...(latestBenchResult?.results
          .filter((r) => r.passed && r.responsePreview)
          .map((r) => ({
            instruction: `Benchmark aprovado: ${r.title} (${r.categoryLabel}).`,
            response: r.responsePreview,
            category: r.category,
            source: 'benchmark_pass',
          })) || []),
      ];

      if (samples.length === 0) {
        setExportFeedback(
          'Adicione memórias, salve scripts ou execute um benchmark aprovado antes de exportar o dataset JSONL.',
        );
        return;
      }

      const out = await apiExportTrainingDataset({ samples });
      const blob = new Blob([out.jsonl], { type: 'application/x-ndjson;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = out.filename;
      a.click();
      URL.revokeObjectURL(url);
      setExportFeedback(`${out.count} amostra(s) exportada(s) em ${out.filename}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao exportar dataset JSONL.');
    } finally {
      setExporting(false);
    }
  };

  const handleAddVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verTag.trim() || !verBase.trim() || verSaving) return;
    setError('');
    setVerSaving(true);
    try {
      await onCreateVersion({
        versionTag: verTag.trim(),
        baseModel: verBase.trim(),
        trainingMethod: verMethod,
        status: latestBenchResult ? 'evaluated' : 'draft',
        benchmarkScore: latestBenchResult ? latestBenchResult.overallScore : undefined,
        notes: verNotes.trim(),
      });
      setVerTag('');
      setVerNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar versão.');
    } finally {
      setVerSaving(false);
    }
  };

  const toggleTask = (id: string) => {
    setSelectedTaskIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const bestSavedScore = savedBenchmarks.reduce(
    (best, r) => (r.overallScore > best ? r.overallScore : best),
    latestBenchResult?.overallScore ?? -1,
  );

  return (
    <div className="space-y-6 animate-rise">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[#0B57D0]">
            Roblox Game Creator AI · Plataforma Aberta & Gratuita
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Núcleo IA & Evolução</h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Arquitetura independente para evoluir até um modelo próprio especializado em Roblox e
            Luau — com memória de longo prazo, benchmarks reproduzíveis e gratuidade permanente.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              { id: 'architecture', label: 'Arquitetura' },
              { id: 'memory', label: `Memória (${enabledMemories.length})` },
              { id: 'benchmarks', label: 'Benchmarks' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      {loadingMeta ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#0B57D0]" />
          Carregando estado real do Núcleo IA...
        </div>
      ) : tab === 'architecture' ? (
        <div className="space-y-6">
          {/* Core Status Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <BrainCircuit className="w-3.5 h-3.5 text-[#0B57D0]" />
                Identidade única
              </div>
              <div className="text-sm font-bold text-slate-900 truncate">
                {coreStatus?.identity || 'Roblox Game Creator AI'}
              </div>
              <div className="text-[11px] font-mono text-slate-500">{coreStatus?.version}</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-[#0B57D0]" />
                Motor ativo
              </div>
              <div className="text-sm font-bold text-slate-900">
                {coreStatus?.proprietaryServerConfigured ? 'Motor próprio' : 'Modo híbrido'}
              </div>
              <div className="text-[11px] text-slate-500 leading-snug">
                {coreStatus?.proprietaryServerConfigured
                  ? coreStatus.proprietaryModelName
                  : 'Pronto para acoplar servidor GPU/LoRA'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-[#0B57D0]" />
                Memórias ativas
              </div>
              <div className="text-2xl font-bold text-[#0B57D0] font-mono tabular-nums leading-tight">
                {enabledMemories.length}
              </div>
              <div className="text-[11px] text-slate-500">Injetadas no chat e agente</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#0B57D0]" />
                Melhor benchmark
              </div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums leading-tight">
                {bestSavedScore >= 0 ? `${bestSavedScore}%` : '—'}
              </div>
              <div className="text-[11px] text-slate-500">
                {savedBenchmarks.length} execução(ões) salva(s)
              </div>
            </div>
          </div>

          {/* Permanent Always-Free Constitution */}
          <section className="bg-[#EFF6FF] border border-blue-200 rounded-xl p-6 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0842A0]">
              <ShieldCheck className="w-4 h-4 text-[#0B57D0]" />
              Gratuidade Permanente e Sem Limites Artificiais
            </div>
            <p className="text-xs text-slate-700 leading-relaxed max-w-4xl">
              {coreStatus?.freePolicy.note}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 text-xs">
              {[
                'Zero assinaturas / planos pagos',
                'Zero créditos ou compra de tokens',
                'Sem limite artificial de jogos',
                'Sem bloqueio de ferramentas',
              ].map((item) => (
                <div
                  key={item}
                  className="bg-white border border-blue-100 rounded-lg px-3 py-2 text-slate-800 font-medium flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">{item}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Real Capabilities Matrix */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                Estado real da arquitetura própria
              </h2>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportDataset()}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#0B57D0] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {exporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                Exportar dataset JSONL (LoRA)
              </button>
            </div>
            {exportFeedback && (
              <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-700">
                {exportFeedback}
              </div>
            )}
            <div className="divide-y divide-slate-200">
              {coreStatus?.capabilities.map((cap) => {
                const badge =
                  cap.status === 'active'
                    ? { label: 'Ativo agora', cls: 'text-emerald-700 bg-emerald-50 border-emerald-200' }
                    : cap.status === 'ready_architecture'
                    ? { label: 'Pronto para conectar', cls: 'text-[#0B57D0] bg-[#EFF6FF] border-blue-200' }
                    : { label: 'Exige GPU externa', cls: 'text-amber-800 bg-amber-50 border-amber-200' };
                return (
                  <div
                    key={cap.key}
                    className="px-6 py-4 flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1 max-w-3xl">
                      <div className="text-sm font-semibold text-slate-900">{cap.label}</div>
                      <p className="text-xs text-slate-600 leading-relaxed">{cap.detail}</p>
                    </div>
                    <span
                      className={`text-[11px] font-medium px-2.5 py-1 rounded-md border whitespace-nowrap shrink-0 ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Honest External Infrastructure Requirements */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              O que ainda exige infraestrutura externa (transparência total)
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Este aplicativo não simula treinamento neural nem inventa pesos próprios. Os templates
              reais de pipeline estão salvos na pasta <code className="font-mono">ai-engine/</code>{' '}
              do repositório:
            </p>
            <ul className="space-y-2 text-xs text-slate-700">
              {coreStatus?.externalRequirements.map((req, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="font-mono text-[11px] text-[#0B57D0] font-semibold mt-0.5">
                    {idx + 1}.
                  </span>
                  <span className="leading-relaxed">{req}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : tab === 'memory' ? (
        <div className="space-y-6">
          {!isAuthenticated && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-slate-900">
                  Entre com Google para salvar sua Memória de Longo Prazo
                </div>
                <p className="text-xs text-slate-600">
                  As memórias salvas ficam privadas na sua conta e são injetadas automaticamente no
                  Chat Unificado e no Agente Autônomo.
                </p>
              </div>
              <button
                type="button"
                onClick={onSignIn}
                className="px-4 py-2 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
              >
                Entrar com Google
              </button>
            </div>
          )}

          <form
            onSubmit={handleAddMemory}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#0B57D0]" />
              Registrar memória permanente
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2 space-y-1.5">
                <label className="text-xs font-medium text-slate-700 block">Título</label>
                <input
                  type="text"
                  value={memTitle}
                  onChange={(e) => setMemTitle(e.target.value)}
                  maxLength={120}
                  placeholder="Ex.: Padrão de DataStore com UpdateAsync e retry"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 block">Categoria</label>
                <select
                  value={memCategory}
                  onChange={(e) => setMemCategory(e.target.value as AiMemoryCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {(Object.keys(AI_MEMORY_CATEGORY_LABELS) as AiMemoryCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {AI_MEMORY_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 block">
                Conhecimento / decisão / correção
              </label>
              <textarea
                rows={3}
                value={memContent}
                onChange={(e) => setMemContent(e.target.value)}
                maxLength={2000}
                placeholder="Ex.: Sempre validar RemoteEvents no servidor, usar Scale + UIAspectRatioConstraint em interfaces mobile e organizar serviços em ServerScriptService/Systems."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!isAuthenticated || memSaving || !memTitle.trim() || !memContent.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                {memSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Salvar memória
              </button>
            </div>
          </form>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Memórias armazenadas ({filteredMemories.length})
              </h2>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memSearch}
                  onChange={(e) => setMemSearch(e.target.value)}
                  placeholder="Filtrar memórias..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {filteredMemories.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Nenhuma memória registrada ainda. Adicione convenções Luau, arquitetura favorita ou
                correções recorrentes.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {filteredMemories.map((m) => (
                  <div key={m.id} className="p-5 flex items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{m.title}</span>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {AI_MEMORY_CATEGORY_LABELS[m.category]}
                        </span>
                        <span
                          className={`text-[11px] font-medium ${
                            m.enabled ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {m.enabled ? 'Ativa no contexto' : 'Pausada'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap">
                        {m.content}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onToggleMemory(m.id, !m.enabled)}
                        className="px-2.5 py-1.5 text-xs font-medium text-[#0B57D0] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-md cursor-pointer"
                      >
                        {m.enabled ? 'Pausar' : 'Ativar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteMemory(m.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                        aria-label="Excluir memória"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Honest Comparison vs Reference Models */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Comparativo honesto com modelos de referência
              </h2>
              <p className="text-xs text-slate-600">
                Nenhuma superioridade é declarada sem testes idênticos, reproduzíveis e
                comprovados.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-5 font-medium">Modelo / Versão</th>
                    <th className="py-2.5 px-5 font-medium">Pontuação real</th>
                    <th className="py-2.5 px-5 font-medium">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="py-3 px-5 font-semibold text-slate-900">
                      Roblox Game Creator AI ({coreStatus?.version || 'rgcai-core-v1.0.0'})
                    </td>
                    <td className="py-3 px-5 font-mono tabular-nums font-bold text-[#0B57D0]">
                      {bestSavedScore >= 0 ? `${bestSavedScore}%` : 'Aguardando execução'}
                    </td>
                    <td className="py-3 px-5 text-slate-600">
                      {bestSavedScore >= 0
                        ? 'Medido localmente pelas rubricas determinísticas.'
                        : 'Execute a suíte abaixo para gerar o primeiro resultado real.'}
                    </td>
                  </tr>
                  {referenceModels.map((ref) => (
                    <tr key={ref.name}>
                      <td className="py-3 px-5 font-medium text-slate-900">{ref.name}</td>
                      <td className="py-3 px-5 font-mono tabular-nums text-slate-500">
                        {ref.overallScore !== null ? `${ref.overallScore}%` : 'Não verificado'}
                      </td>
                      <td className="py-3 px-5 text-slate-600">{ref.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Benchmark Runner */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-[#0B57D0]" />
                  Suíte reproduzível de benchmarks ({selectedTaskIds.length}/{catalog.length})
                </h2>
                <p className="text-xs text-slate-600">
                  Cada teste é avaliado por critérios objetivos programáticos (fórmulas exatas,
                  segurança anti-exploit, Luau e arquitetura).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="text"
                  value={versionTagInput}
                  onChange={(e) => setVersionTagInput(e.target.value)}
                  maxLength={60}
                  className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg w-44"
                  placeholder="Versão testada"
                />
                <button
                  type="button"
                  disabled={runningBench || selectedTaskIds.length === 0}
                  onClick={() => void handleRunBenchmarks()}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
                >
                  {runningBench ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  {runningBench ? 'Executando testes reais...' : 'Executar benchmarks'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {catalog.map((task) => {
                const checked = selectedTaskIds.includes(task.id);
                return (
                  <label
                    key={task.id}
                    className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer text-xs ${
                      checked ? 'bg-[#EFF6FF]/60 border-blue-200' : 'bg-white border-slate-200'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTask(task.id)}
                      className="mt-0.5 accent-[#0B57D0]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-900">{task.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {task.categoryLabel} · {task.difficulty} · mínimo {task.passThreshold}%
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>

            {latestBenchResult && (
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#F6F8FC] border border-slate-200">
                    <div className="text-slate-500">Nota geral</div>
                    <div className="text-xl font-bold text-[#0B57D0] font-mono tabular-nums">
                      {latestBenchResult.overallScore}%
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#F6F8FC] border border-slate-200">
                    <div className="text-slate-500">Aprovadas</div>
                    <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">
                      {latestBenchResult.passedTasks}/{latestBenchResult.totalTasks}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#F6F8FC] border border-slate-200">
                    <div className="text-slate-500">Motor usado</div>
                    <div className="text-sm font-semibold text-slate-900 mt-1">
                      {latestBenchResult.engine === 'proprietary-local'
                        ? 'Próprio'
                        : 'Modo híbrido'}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#F6F8FC] border border-slate-200">
                    <div className="text-slate-500">Duração total</div>
                    <div className="text-sm font-mono font-semibold text-slate-900 tabular-nums mt-1">
                      {(latestBenchResult.totalDurationMs / 1000).toFixed(1)} s
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {latestBenchResult.results.map((r) => {
                    const expanded = expandedTaskId === r.taskId;
                    return (
                      <div key={r.taskId} className="p-4 space-y-2">
                        <button
                          type="button"
                          onClick={() => setExpandedTaskId(expanded ? null : r.taskId)}
                          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {r.passed ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : (
                              <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                            )}
                            <span className="text-xs font-semibold text-slate-900 truncate">
                              {r.title}
                            </span>
                          </div>
                          <span className="text-xs font-mono tabular-nums font-bold text-slate-700 shrink-0">
                            {r.score}% · {r.latencyMs} ms
                          </span>
                        </button>
                        {expanded && (
                          <div className="pt-2 space-y-2 text-xs">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {r.criteria.map((c) => (
                                <div
                                  key={c.id}
                                  className={`px-2.5 py-1.5 rounded border text-[11px] ${
                                    c.passed
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                      : 'bg-red-50 border-red-200 text-red-800'
                                  }`}
                                >
                                  {c.passed ? '✓' : '✗'} {c.label} ({c.weight} pts)
                                </div>
                              ))}
                            </div>
                            {r.error && <div className="text-red-700">{r.error}</div>}
                            {r.responsePreview && (
                              <pre className="p-3 bg-[#0F172A] text-slate-100 rounded-lg text-[11px] font-mono overflow-x-auto max-h-48 thin-scroll whitespace-pre-wrap">
                                {r.responsePreview}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Saved Runs & Version Registry */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
                Histórico de benchmarks salvos ({savedBenchmarks.length})
              </div>
              {savedBenchmarks.length === 0 ? (
                <div className="p-6 text-xs text-slate-500">
                  {isAuthenticated
                    ? 'Nenhuma execução salva ainda.'
                    : 'Entre com Google para manter histórico entre sessões.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {savedBenchmarks.map((run) => (
                    <div
                      key={run.id}
                      className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-900 truncate">
                          {run.versionTag}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {run.passedTasks}/{run.totalTasks} aprovadas ·{' '}
                          {(run.totalDurationMs / 1000).toFixed(1)} s
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-[#0B57D0] tabular-nums">
                          {run.overallScore}%
                        </span>
                        <button
                          type="button"
                          onClick={() => void onDeleteBenchmark(run.id)}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label="Excluir benchmark"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-[#0B57D0]" />
                Registro de versões e evolução
              </div>
              <form onSubmit={handleAddVersion} className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={verTag}
                    onChange={(e) => setVerTag(e.target.value)}
                    placeholder="Tag (ex.: rgcai-lora-v1)"
                    maxLength={60}
                    className="px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={verBase}
                    onChange={(e) => setVerBase(e.target.value)}
                    placeholder="Modelo-base aberto"
                    maxLength={120}
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={verMethod}
                    onChange={(e) => setVerMethod(e.target.value as AiTrainingMethod)}
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(TRAINING_METHOD_LABELS) as AiTrainingMethod[]).map((m) => (
                      <option key={m} value={m}>
                        {TRAINING_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={!isAuthenticated || verSaving || !verTag.trim()}
                    className="px-3 py-1.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-xs font-medium rounded-lg cursor-pointer"
                  >
                    Registrar versão
                  </button>
                </div>
                <input
                  type="text"
                  value={verNotes}
                  onChange={(e) => setVerNotes(e.target.value)}
                  placeholder="Observações / dataset / resultado..."
                  maxLength={400}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </form>

              <div className="divide-y divide-slate-200 border-t border-slate-200 pt-2">
                {versions.length === 0 ? (
                  <div className="py-3 text-xs text-slate-500">
                    Nenhuma versão candidata registrada ainda.
                  </div>
                ) : (
                  versions.map((v) => (
                    <div key={v.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-900">
                          {v.versionTag}
                          {typeof v.benchmarkScore === 'number' && (
                            <span className="ml-2 text-[#0B57D0] tabular-nums">
                              {v.benchmarkScore}%
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {v.baseModel} · {TRAINING_METHOD_LABELS[v.trainingMethod]}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <select
                          value={v.status}
                          onChange={(e) =>
                            void onUpdateVersionStatus(v.id, e.target.value as AiVersionStatus)
                          }
                          className="px-2 py-1 text-[11px] border border-slate-300 rounded bg-white"
                        >
                          {(Object.keys(VERSION_STATUS_LABELS) as AiVersionStatus[]).map((st) => (
                            <option key={st} value={st}>
                              {VERSION_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void onDeleteVersion(v.id)}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label="Excluir versão"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

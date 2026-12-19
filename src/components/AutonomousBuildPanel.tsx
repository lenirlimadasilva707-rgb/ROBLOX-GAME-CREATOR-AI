import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  History,
  Loader2,
  MinusCircle,
  Pause,
  Play,
  Square,
  Upload,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { PublicAutonomousRun } from '../types';

interface AutonomousBuildPanelProps {
  run: PublicAutonomousRun;
  canCaptureScreen: boolean;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onCancel: () => Promise<void>;
  onApprove: (approvalId: string, decision: 'approve' | 'deny') => Promise<void>;
  onUploadScreenshot: (file: File) => Promise<void>;
  onCaptureScreen: () => Promise<void>;
}

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

const PHASE_LABELS: Record<PublicAutonomousRun['phase'], string> = {
  observing: 'Observando projeto e editor',
  planning: 'Planejando tarefas',
  executing: 'Executando diretamente no Rustudio',
  verifying: 'Verificando tela e resultados',
  reporting: 'Gerando relatório final',
  done: 'Finalizado',
};

export function AutonomousBuildPanel({
  run,
  canCaptureScreen,
  onPause,
  onResume,
  onCancel,
  onApprove,
  onUploadScreenshot,
  onCaptureScreen,
}: AutonomousBuildPanelProps) {
  const [tab, setTab] = useState<'tasks' | 'screen' | 'tools' | 'history'>('tasks');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const fileRef = useRef<HTMLInputElement | null>(null);

  const isActive =
    run.status === 'running' || run.status === 'awaiting_approval';

  useEffect(() => {
    if (!isActive) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isActive]);

  const liveElapsedMs = isActive
    ? Math.max(0, nowMs - Date.parse(run.startedAt) - run.pausedAccumulatedMs)
    : run.elapsedMs;

  const elapsedMinutes = (liveElapsedMs / 60000).toFixed(1);
  const startClock = new Date(run.startedAt).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const handleAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await handleAction('upload', () => onUploadScreenshot(file));
  };

  const statusLabel =
    run.status === 'completed'
      ? 'Criação finalizada!'
      : run.status === 'paused'
      ? 'Pausada'
      : run.status === 'awaiting_approval'
      ? 'Aguardando confirmação'
      : run.status === 'cancelled'
      ? 'Cancelada'
      : run.status === 'error'
      ? 'Interrompida por erro'
      : PHASE_LABELS[run.phase];

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
      {/* Header */}
      <div className="px-5 py-4 bg-[#0F172A] text-white space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="text-[11px] font-medium text-blue-300 uppercase tracking-wider">
              Construindo seu jogo
            </div>
            <h3 className="text-base font-bold truncate">
              {run.status === 'completed' ? 'Criação finalizada!' : `CONSTRUINDO: ${run.title}`}
            </h3>
            <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-2">
              <span>{statusLabel}</span>
              <span className="text-slate-500">·</span>
              <span className="font-mono tabular-nums text-blue-200">
                Tempo de criação: {formatClock(liveElapsedMs)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {run.status === 'running' && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleAction('pause', onPause)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-white rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Pause className="w-3.5 h-3.5" />
                Pausar criação
              </button>
            )}
            {run.status === 'paused' && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleAction('resume', onResume)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0B57D0] hover:bg-[#0842A0] text-white rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                Continuar criação
              </button>
            )}
            {(run.status === 'running' ||
              run.status === 'paused' ||
              run.status === 'awaiting_approval') && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleAction('cancel', onCancel)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-red-600/90 hover:bg-red-600 text-white rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5" />
                Cancelar criação
              </button>
            )}
          </div>
        </div>

        {/* Real progress bar */}
        <div className="space-y-1.5">
          <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${
                run.status === 'completed'
                  ? 'bg-emerald-400'
                  : run.status === 'error'
                  ? 'bg-red-400'
                  : 'bg-[#3B82F6]'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, run.progressPercent))}%` }}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] text-slate-300 tabular-nums">
            <div className="flex items-center gap-1">
              <Clock className="w-3 h-3 text-blue-300" />
              <span>Início: {startClock}</span>
            </div>
            <div>Decorrido: {elapsedMinutes} min</div>
            <div>Concluídas: {run.completedTasks}/{run.totalTasks}</div>
            <div>Restantes: {run.remainingTasks}</div>
            <div className="sm:text-right font-semibold text-white">
              Progresso real: {run.progressPercent}%
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation gate for destructive / publish actions */}
      {run.pendingApproval && (
        <div className="p-4 bg-amber-50 border-b border-amber-300 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-amber-900">
                Confirmação necessária antes de operação crítica
              </div>
              <div className="text-xs text-amber-800">{run.pendingApproval.reason}</div>
            </div>
          </div>
          <div className="bg-white border border-amber-200 rounded-lg p-3 space-y-1.5">
            <div className="font-mono text-xs font-semibold text-[#0B57D0]">
              {run.pendingApproval.toolName}
            </div>
            {run.pendingApproval.description && (
              <div className="text-[11px] text-slate-600">{run.pendingApproval.description}</div>
            )}
            <pre className="p-2.5 bg-[#0F172A] text-slate-100 rounded-md text-[11px] font-mono overflow-x-auto max-h-36 thin-scroll">
              {JSON.stringify(run.pendingApproval.args, null, 2)}
            </pre>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void handleAction('deny', () =>
                  onApprove(run.pendingApproval!.approvalId, 'deny'),
                )
              }
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
            >
              Recusar
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void handleAction('approve', () =>
                  onApprove(run.pendingApproval!.approvalId, 'approve'),
                )
              }
              className="px-4 py-1.5 text-xs font-medium text-white bg-[#0B57D0] hover:bg-[#0842A0] rounded-lg cursor-pointer"
            >
              Autorizar e continuar
            </button>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center gap-1">
        {(
          [
            { id: 'tasks', label: `Ver tarefas (${run.tasks.length})` },
            { id: 'screen', label: `Tela do editor (${run.screenshots.length})` },
            { id: 'tools', label: `Ferramentas utilizadas (${run.toolsUsed.length})` },
            { id: 'history', label: `Histórico de operações (${run.operations.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === item.id
                ? 'bg-white text-[#0B57D0] border border-slate-200 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="p-5 max-h-[420px] overflow-y-auto thin-scroll">
        {tab === 'tasks' && (
          <div className="space-y-2.5">
            {run.tasks.map((task) => {
              const icon =
                task.status === 'completed' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : task.status === 'in_progress' ? (
                  <Loader2 className="w-4 h-4 text-[#0B57D0] animate-spin shrink-0 mt-0.5" />
                ) : task.status === 'failed' ? (
                  <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                ) : task.status === 'skipped' ? (
                  <MinusCircle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                ) : (
                  <span className="w-4 h-4 rounded-sm border border-slate-300 shrink-0 mt-0.5 inline-block" />
                );

              const badge =
                task.status === 'completed'
                  ? 'Concluída'
                  : task.status === 'in_progress'
                  ? 'Em andamento'
                  : task.status === 'failed'
                  ? 'Falhou'
                  : task.status === 'skipped'
                  ? 'Ignorada'
                  : 'Aguardando';

              return (
                <div
                  key={task.id}
                  className={`flex items-start gap-3 p-3 rounded-lg border ${
                    task.status === 'in_progress'
                      ? 'bg-[#EFF6FF] border-blue-200'
                      : task.status === 'failed'
                      ? 'bg-red-50/60 border-red-200'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  {icon}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{task.title}</span>
                      <span className="text-[11px] font-medium text-slate-500">{badge}</span>
                    </div>
                    {task.note && (
                      <p className="text-[11.5px] text-slate-600 leading-relaxed">{task.note}</p>
                    )}
                    {task.toolsUsed.length > 0 && (
                      <div className="text-[10.5px] font-mono text-slate-500">
                        {task.toolsUsed.join(', ')}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'screen' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600">
                {canCaptureScreen
                  ? 'O agente captura telas do editor automaticamente durante a construção.'
                  : 'O MCP atual não fornece captura de tela. Envie uma captura complementar do editor para análise visual real.'}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {canCaptureScreen && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleAction('capture', onCaptureScreen)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0B57D0] hover:bg-[#0842A0] rounded-lg cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Atualizar captura MCP
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B57D0] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Enviar captura do editor
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleFileChange(e)}
                />
              </div>
            </div>

            {run.screenshots.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {run.screenshots.map((shot) => (
                  <div key={shot.id} className="border border-slate-200 rounded-lg overflow-hidden">
                    <img
                      src={shot.dataUrl}
                      alt={shot.note}
                      className="w-full h-44 object-contain bg-slate-950"
                    />
                    <div className="px-3 py-2 text-[11px] text-slate-600 flex items-center justify-between gap-2">
                      <span className="truncate">{shot.note}</span>
                      <span className="font-mono text-[10px] text-slate-400 shrink-0">
                        {shot.source === 'mcp' ? 'MCP' : 'Upload'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-lg">
                Nenhuma captura do editor registrada nesta sessão ainda.
              </div>
            )}

            {run.visualAnalysisNotes.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-200">
                <div className="text-xs font-semibold text-slate-900">Observações visuais</div>
                <ul className="space-y-1 text-xs text-slate-600">
                  {run.visualAnalysisNotes.map((n, i) => (
                    <li key={i}>• {n}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {tab === 'tools' && (
          <div>
            {run.toolsUsed.length === 0 ? (
              <div className="text-xs text-slate-500">Nenhuma ferramenta executada ainda.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {run.toolsUsed.map((name) => {
                  const count = run.operations.filter((op) => op.toolName === name).length;
                  return (
                    <div
                      key={name}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 border border-slate-200 rounded-lg"
                    >
                      <span className="inline-flex items-center gap-2 font-mono text-xs text-slate-900 truncate">
                        <Wrench className="w-3.5 h-3.5 text-[#0B57D0] shrink-0" />
                        {name}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                        {count}x
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div>
            {run.operations.length === 0 ? (
              <div className="text-xs text-slate-500">Nenhuma operação registrada ainda.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {run.operations.map((op) => (
                  <div key={op.id} className="py-2.5 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-mono font-semibold text-slate-900">
                        <History className="w-3.5 h-3.5 text-slate-400" />
                        {op.toolName}
                      </span>
                      <span
                        className={`text-[11px] font-medium tabular-nums ${
                          op.status === 'ok'
                            ? 'text-emerald-700'
                            : op.status === 'awaiting_approval'
                            ? 'text-amber-700'
                            : op.status === 'denied'
                            ? 'text-slate-500'
                            : 'text-red-700'
                        }`}
                      >
                        {op.summary}
                      </span>
                    </div>
                    <div className="font-mono text-[10.5px] text-slate-500 truncate">
                      {op.argsPreview}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Final Report Summary */}
      {run.finalReport && (
        <div className="px-5 py-4 border-t border-slate-200 bg-[#F6F8FC] space-y-3">
          <div>
            <div className="text-sm font-bold text-slate-900">{run.finalReport.headline}</div>
            <p className="text-xs text-slate-600">{run.finalReport.summary}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {[
              { title: 'Scripts adicionados', items: run.finalReport.scriptsAdded },
              { title: 'Objetos criados', items: run.finalReport.objectsCreated },
              { title: 'Testes realizados', items: run.finalReport.testsPerformed },
              { title: 'Problemas corrigidos', items: run.finalReport.issuesFixed },
              { title: 'O que foi criado', items: run.finalReport.createdItems },
            ].map(
              (block) =>
                block.items.length > 0 && (
                  <div
                    key={block.title}
                    className="bg-white border border-slate-200 rounded-lg p-3 space-y-1"
                  >
                    <div className="font-semibold text-slate-900">{block.title}</div>
                    <ul className="space-y-0.5 text-[11px] text-slate-600">
                      {block.items.slice(0, 6).map((line, i) => (
                        <li key={i} className="truncate">
                          • {line}
                        </li>
                      ))}
                    </ul>
                  </div>
                ),
            )}

            {run.finalReport.pendingOrSkipped.length > 0 && (
              <div className="bg-white border border-amber-200 rounded-lg p-3 space-y-1">
                <div className="font-semibold text-amber-900">Pendentes / Ignoradas</div>
                <ul className="space-y-0.5 text-[11px] text-amber-800">
                  {run.finalReport.pendingOrSkipped.map((item, i) => (
                    <li key={i}>
                      • <strong>{item.title}:</strong> {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {run.finalReport.mcpLimitations.length > 0 && (
            <div className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-lg p-3 space-y-1">
              <div className="font-semibold text-slate-800">Limitações do MCP conectado</div>
              {run.finalReport.mcpLimitations.map((lim, i) => (
                <div key={i}>• {lim}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

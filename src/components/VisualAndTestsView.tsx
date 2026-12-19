import React, { useState } from 'react';
import { Eye, Loader2, Save, TestTube2, Upload } from 'lucide-react';
import { apiAnalyzeVision, apiRunTool } from '../lib/api';
import type { GameProject, VisionReport } from '../types';

interface VisualAndTestsViewProps {
  activeProject: GameProject | null;
  isAuthenticated: boolean;
  onSaveReport: (kind: 'visual_report' | 'test_report', title: string, content: string) => Promise<void>;
  mcpConnected: boolean;
  onFetchMcpConsole: () => Promise<string>;
}

export function VisualAndTestsView({
  activeProject,
  isAuthenticated,
  onSaveReport,
  mcpConnected,
  onFetchMcpConsole,
}: VisualAndTestsViewProps) {
  const [tab, setTab] = useState<'vision' | 'tests'>('vision');

  // Vision state
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState('');
  const [mimeType, setMimeType] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png');
  const [goal, setGoal] = useState(
    'Verificar organização do mapa, alinhamento das interfaces mobile/PC, contraste e possíveis erros visuais.',
  );
  const [visionMode, setVisionMode] = useState<'inspect' | 'ui_audit' | 'test_compare'>('inspect');
  const [analyzing, setAnalyzing] = useState(false);
  const [report, setReport] = useState<VisionReport | null>(null);
  const [visionError, setVisionError] = useState('');

  // Tests state
  const [consoleLog, setConsoleLog] = useState('');
  const [testRunning, setTestRunning] = useState(false);
  const [testResult, setTestResult] = useState('');
  const [testError, setTestError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setVisionError('Use uma imagem PNG, JPG ou WebP.');
      return;
    }
    setVisionError('');
    setMimeType(file.type as 'image/png' | 'image/jpeg' | 'image/webp');
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setImagePreview(dataUrl);
      const base64 = dataUrl.split(',')[1] || '';
      setImageBase64(base64);
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyzeVision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imageBase64) {
      setVisionError('Envie primeiro uma captura de tela do Roblox Studio.');
      return;
    }
    setVisionError('');
    setSavedMsg('');
    setAnalyzing(true);
    try {
      const res = await apiAnalyzeVision({
        imageBase64,
        mimeType,
        goal: goal.trim(),
        mode: visionMode,
      });
      setReport(res.report);
    } catch (err) {
      setVisionError(err instanceof Error ? err.message : 'Erro ao analisar imagem.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handlePullConsole = async () => {
    setTestError('');
    try {
      const text = await onFetchMcpConsole();
      setConsoleLog(text);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Não foi possível ler o console via MCP.');
    }
  };

  const handleDiagnoseTests = async (e: React.FormEvent) => {
    e.preventDefault();
    if (consoleLog.trim().length < 5) {
      setTestError('Cole os logs reais do console do Roblox Studio ou capture via MCP.');
      return;
    }
    setTestError('');
    setSavedMsg('');
    setTestRunning(true);
    try {
      const res = await apiRunTool({
        tool: 'test_diagnose',
        prompt: consoleLog.trim(),
        projectName: activeProject?.name,
      });
      setTestResult(res.result);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Falha na análise de testes.');
    } finally {
      setTestRunning(false);
    }
  };

  const severityLabel = {
    critical: { label: 'Crítico', cls: 'text-red-700' },
    warning: { label: 'Atenção', cls: 'text-amber-700' },
    suggestion: { label: 'Sugestão', cls: 'text-[#0B57D0]' },
  };

  return (
    <div className="space-y-6 animate-rise">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Visual AI Agent & Testes</h1>
          <p className="text-sm text-slate-600">
            Inspecione capturas reais do Roblox Studio com visão computacional e diagnostique erros do console.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('vision')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'vision' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Visão Computacional
          </button>
          <button
            type="button"
            onClick={() => setTab('tests')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'tests' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Testes & Console
          </button>
        </div>
      </div>

      {tab === 'vision' ? (
        <div className="space-y-6">
          <form onSubmit={handleAnalyzeVision} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5">
                <label
                  htmlFor="vision-file"
                  className="flex flex-col items-center justify-center min-h-[200px] border border-dashed border-slate-300 hover:border-[#0B57D0] rounded-xl bg-[#F6F8FC] cursor-pointer overflow-hidden transition-colors p-4 text-center"
                >
                  {imagePreview ? (
                    <img
                      src={imagePreview}
                      alt="Captura enviada para inspeção"
                      className="max-h-56 w-auto rounded-lg object-contain"
                    />
                  ) : (
                    <div className="space-y-2">
                      <Upload className="w-6 h-6 text-[#0B57D0] mx-auto" />
                      <div className="text-sm font-medium text-slate-900">
                        Enviar captura do Roblox Studio
                      </div>
                      <div className="text-xs text-slate-500">PNG, JPG ou WebP</div>
                    </div>
                  )}
                  <input
                    id="vision-file"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>
              </div>
              <div className="lg:col-span-7 space-y-4 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label htmlFor="vision-mode" className="text-xs font-medium text-slate-700 block">
                      Foco da inspeção
                    </label>
                    <select
                      id="vision-mode"
                      value={visionMode}
                      onChange={(e) => setVisionMode(e.target.value as typeof visionMode)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="inspect">Inspeção geral do mapa e objetos</option>
                      <option value="ui_audit">Auditoria de interface mobile e PC</option>
                      <option value="test_compare">Comparar resultado com objetivo</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="vision-goal" className="text-xs font-medium text-slate-700 block">
                      Objetivo esperado
                    </label>
                    <textarea
                      id="vision-goal"
                      rows={4}
                      value={goal}
                      onChange={(e) => setGoal(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                {visionError && <div className="text-xs text-red-700">{visionError}</div>}
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={analyzing}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-sm font-medium rounded-lg cursor-pointer"
                  >
                    {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                    {analyzing ? 'Analisando imagem...' : 'Analisar Captura'}
                  </button>
                </div>
              </div>
            </div>
          </form>

          {report && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Relatório Visual AI</h2>
                  <p className="text-sm text-slate-600 mt-1">{report.summary}</p>
                </div>
                {isAuthenticated && activeProject && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onSaveReport(
                        'visual_report',
                        `Análise Visual (${visionMode})`,
                        `${report.summary}\n\nComparação: ${report.goalComparison}\n\nAção recomendada: ${report.recommendedAction}`,
                      );
                      setSavedMsg('Relatório salvo no projeto.');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0B57D0] text-white rounded-lg cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Salvar relatório
                  </button>
                )}
              </div>
              {savedMsg && <div className="text-xs text-emerald-700">{savedMsg}</div>}

              <div className="text-xs text-slate-700 bg-[#F6F8FC] border border-slate-200 p-4 rounded-lg">
                <strong>Comparação com o objetivo:</strong> {report.goalComparison}
              </div>

              {report.elementsDetected.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 mb-2">Elementos identificados</h3>
                  <p className="text-xs text-slate-600">{report.elementsDetected.join(' · ')}</p>
                </div>
              )}

              {report.issues.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-slate-900">Observações e correções</h3>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {report.issues.map((issue, idx) => (
                      <div key={idx} className="p-4 space-y-1">
                        <div className="text-xs font-semibold">
                          <span className={severityLabel[issue.severity].cls}>
                            {severityLabel[issue.severity].label}
                          </span>
                          <span className="mx-2 text-slate-300">·</span>
                          <span className="text-slate-900">{issue.area}</span>
                        </div>
                        <div className="text-xs text-slate-600">{issue.description}</div>
                        <div className="text-xs text-slate-800">
                          <strong>Correção:</strong> {issue.fix}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="text-xs text-slate-700">
                <strong>Próximo passo recomendado:</strong> {report.recommendedAction}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <form onSubmit={handleDiagnoseTests} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label htmlFor="console-input" className="text-xs font-medium text-slate-700">
                Log do Output / Console do Roblox Studio
              </label>
              <button
                type="button"
                onClick={() => void handlePullConsole()}
                disabled={!mcpConnected}
                className="text-xs font-medium text-[#0B57D0] hover:underline disabled:text-slate-400 cursor-pointer disabled:cursor-not-allowed"
              >
                {mcpConnected ? 'Ler console direto do Rustudio' : 'Conecte ao Rustudio para leitura automática'}
              </button>
            </div>
            <textarea
              id="console-input"
              rows={8}
              value={consoleLog}
              onChange={(e) => setConsoleLog(e.target.value)}
              placeholder="Cole aqui os erros, warnings ou resultados de teste do Output do Roblox Studio..."
              className="w-full px-3.5 py-2.5 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B57D0]/30 focus:border-[#0B57D0]"
            />
            {testError && <div className="text-xs text-red-700">{testError}</div>}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={testRunning}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-300 text-white text-sm font-medium rounded-lg cursor-pointer"
              >
                {testRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <TestTube2 className="w-4 h-4" />}
                {testRunning ? 'Diagnosticando...' : 'Analisar e Propor Correções'}
              </button>
            </div>
          </form>

          {testResult && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-bold text-slate-900">Diagnóstico de Testes</h2>
                {isAuthenticated && activeProject && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onSaveReport('test_report', 'Diagnóstico de Testes', testResult);
                      setSavedMsg('Relatório salvo no projeto.');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-[#0B57D0] text-white rounded-lg cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Salvar relatório
                  </button>
                )}
              </div>
              {savedMsg && <div className="text-xs text-emerald-700">{savedMsg}</div>}
              <pre className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed bg-[#F6F8FC] border border-slate-200 p-4 rounded-lg">
                {testResult}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

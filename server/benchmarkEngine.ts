/**
 * Reproducible Benchmark & Evolution Suite — Roblox Game Creator AI
 *
 * Evaluates actual engine outputs deterministically (programmatic rubrics — never
 * fake scores or self-grading). Keeps honest reference slots for external models
 * including GPT-6.3 Astra marked as unverified until equivalent reproducible tests
 * are actually executed and supplied.
 */

import type { GoogleGenAI } from '@google/genai';
import {
  AI_CORE_VERSION,
  runCoreTextGeneration,
  type AiEngineKind,
  type LongTermMemoryInput,
} from './aiCore.ts';

export type BenchmarkCategory =
  | 'reasoning_math'
  | 'luau_coding'
  | 'roblox_architecture'
  | 'security_debugging'
  | 'planning_autonomy'
  | 'ui_multiplayer';

export interface BenchmarkCriterion {
  id: string;
  label: string;
  /** Regex pattern checked deterministically against model output */
  pattern: RegExp;
  weight: number;
}

export interface BenchmarkTaskDefinition {
  id: string;
  title: string;
  category: BenchmarkCategory;
  categoryLabel: string;
  difficulty: 'intermediário' | 'avançado' | 'especialista';
  prompt: string;
  passThreshold: number;
  criteria: BenchmarkCriterion[];
}

export interface BenchmarkCriterionResult {
  id: string;
  label: string;
  passed: boolean;
  weight: number;
}

export interface BenchmarkTaskResult {
  taskId: string;
  title: string;
  category: BenchmarkCategory;
  categoryLabel: string;
  score: number;
  passed: boolean;
  latencyMs: number;
  criteria: BenchmarkCriterionResult[];
  responsePreview: string;
  error?: string;
}

export interface BenchmarkSuiteRunResult {
  versionTag: string;
  engine: AiEngineKind;
  executedAt: string;
  totalTasks: number;
  passedTasks: number;
  overallScore: number;
  totalDurationMs: number;
  categoryScores: Record<string, number>;
  results: BenchmarkTaskResult[];
}

export interface ReferenceModelComparison {
  name: string;
  status: 'unverified' | 'baseline';
  overallScore: number | null;
  note: string;
}

export const BENCHMARK_CATEGORY_LABELS: Record<BenchmarkCategory, string> = {
  reasoning_math: 'Raciocínio & Matemática',
  luau_coding: 'Programação Luau',
  roblox_architecture: 'Arquitetura Roblox',
  security_debugging: 'Segurança & Debug',
  planning_autonomy: 'Planejamento & Autonomia',
  ui_multiplayer: 'UI & Multiplayer',
};

export const REFERENCE_MODEL_SLOTS: ReferenceModelComparison[] = [
  {
    name: 'GPT-6.3 Astra',
    status: 'unverified',
    overallScore: null,
    note: 'Sem resultado oficial reproduzido neste mesmo banco de testes. Nenhuma superioridade é declarada sem medição comprovada.',
  },
];

export const BENCHMARK_TASKS: BenchmarkTaskDefinition[] = [
  {
    id: 'math_rebirth_economy',
    title: 'Progressão exponencial de Rebirth',
    category: 'reasoning_math',
    categoryLabel: BENCHMARK_CATEGORY_LABELS.reasoning_math,
    difficulty: 'avançado',
    prompt:
      'Em um simulator Roblox, o custo do Rebirth n (n começando em 1) é C(n) = 1000 * 2^(n-1). O ganho base é 10 moedas/clique e cada rebirth concluído adiciona +50% multiplicativo acumulado (multiplicador = 1 + 0.5*n_concluidos). Calcule exatamente: (1) custo do 4º rebirth, (2) ganho por clique após concluir 4 rebirths, e (3) quantidade mínima de cliques para pagar o 5º rebirth (sem bônus extras). Mostre a fórmula e os valores finais exatos.',
    passThreshold: 75,
    criteria: [
      { id: 'c1', label: 'Calculou custo do 4º rebirth = 8000', pattern: /\b8\.?000\b|\b8000\b/, weight: 30 },
      { id: 'c2', label: 'Calculou multiplicador = 3x ou ganho = 30', pattern: /\b30\b.*(moeda|clique)|ganho[^.\n]{0,30}\b30\b/i, weight: 30 },
      { id: 'c3', label: 'Calculou custo do 5º rebirth = 16000', pattern: /\b16\.?000\b|\b16000\b/, weight: 20 },
      { id: 'c4', label: 'Calculou 534 cliques (ceil(16000/30))', pattern: /\b534\b/, weight: 20 },
    ],
  },
  {
    id: 'math_drop_probability',
    title: 'Probabilidade de pet lendário em RNG',
    category: 'reasoning_math',
    categoryLabel: BENCHMARK_CATEGORY_LABELS.reasoning_math,
    difficulty: 'intermediário',
    prompt:
      'Um ovo no Roblox tem 2% de chance de dropar um pet Lendário. Se o jogador abrir 50 ovos independentes, calcule a probabilidade aproximada de obter PELO MENOS UM pet Lendário (em porcentagem com pelo menos 1 casa decimal) e apresente a fórmula usada.',
    passThreshold: 70,
    criteria: [
      { id: 'c1', label: 'Usou complemento 1 - (0.98)^50', pattern: /0[.,]98.*50|1\s*[-–]/i, weight: 40 },
      { id: 'c2', label: 'Valor ~63,6% ou 63.6%', pattern: /63[.,][4567]\s*%/i, weight: 60 },
    ],
  },
  {
    id: 'luau_datastore_safe',
    title: 'DataStore seguro com UpdateAsync e retry',
    category: 'luau_coding',
    categoryLabel: BENCHMARK_CATEGORY_LABELS.luau_coding,
    difficulty: 'especialista',
    prompt:
      'Escreva um ModuleScript Luau profissional para salvar moedas, gems e rebirths de jogadores no Roblox usando DataStoreService com UpdateAsync, pcall, retry exponencial, BindToClose e validação de tipo dos dados carregados.',
    passThreshold: 75,
    criteria: [
      { id: 'c1', label: 'Usa DataStoreService', pattern: /DataStoreService/i, weight: 15 },
      { id: 'c2', label: 'Usa UpdateAsync', pattern: /UpdateAsync/, weight: 25 },
      { id: 'c3', label: 'Usa pcall para tolerância a falhas', pattern: /\bpcall\s*\(/, weight: 20 },
      { id: 'c4', label: 'Trata BindToClose', pattern: /BindToClose/, weight: 20 },
      { id: 'c5', label: 'Retorna tabela do módulo (return)', pattern: /\breturn\s+[A-Za-z_]/, weight: 10 },
      { id: 'c6', label: 'Valida tipos ou usa task.wait em retry', pattern: /typeof\s*\(|type\s*\(|task\.wait/, weight: 10 },
    ],
  },
  {
    id: 'luau_shop_atomic',
    title: 'Sistema de loja server-authoritative',
    category: 'luau_coding',
    categoryLabel: BENCHMARK_CATEGORY_LABELS.luau_coding,
    difficulty: 'avançado',
    prompt:
      'Crie um Script server-side em Luau para compra de picaretas em uma loja Roblox via RemoteEvent. O servidor deve validar o ID do item no catálogo próprio, checar se o jogador já possui o item, verificar saldo real, descontar o valor e conceder a picareta sem confiar em preço enviado pelo cliente.',
    passThreshold: 75,
    criteria: [
      { id: 'c1', label: 'Ouve OnServerEvent', pattern: /OnServerEvent/, weight: 25 },
      { id: 'c2', label: 'Valida item no catálogo do servidor', pattern: /typeof\s*\(|CATALOG|Catalog|Itens|ITEMS|Items|Prices/i, weight: 25 },
      { id: 'c3', label: 'Verifica saldo no servidor', pattern: />=|<=|<|>/, weight: 20 },
      { id: 'c4', label: 'Não aceita preço enviado pelo cliente', pattern: /(cliente|client|preço|price|exploit|segur)/i, weight: 15 },
      { id: 'c5', label: 'Possui debounce ou cooldown', pattern: /debounce|cooldown|os\.clock|tick\(|busy/i, weight: 15 },
    ],
  },
  {
    id: 'arch_explorer_simulator',
    title: 'Hierarquia Explorer de Simulator completo',
    category: 'roblox_architecture',
    categoryLabel: BENCHMARK_CATEGORY_LABELS.roblox_architecture,
    difficulty: 'intermediário',
    prompt:
      'Defina a estrutura exata no Explorer do Roblox Studio para um jogo de simulator com pets, lojas, rebirth, economia, RemoteEvents e UI responsiva. Separe claramente responsabilidades entre servidor, cliente e compartilhado.',
    passThreshold: 75,
    criteria: [
      { id: 'c1', label: 'Inclui ServerScriptService', pattern: /ServerScriptService/, weight: 25 },
      { id: 'c2', label: 'Inclui ReplicatedStorage', pattern: /ReplicatedStorage/, weight: 25 },
      { id: 'c3', label: 'Inclui StarterGui ou StarterPlayerScripts', pattern: /StarterGui|StarterPlayerScripts/, weight: 25 },
      { id: 'c4', label: 'Inclui ServerStorage ou Workspace organizado', pattern: /ServerStorage|Workspace/, weight: 25 },
    ],
  },
  {
    id: 'arch_steal_brainrots',
    title: 'Arquitetura de jogo de roubo com bases e raridades',
    category: 'roblox_architecture',
    categoryLabel: BENCHMARK_CATEGORY_LABELS.roblox_architecture,
    difficulty: 'avançado',
    prompt:
      'Planeje os módulos técnicos essenciais para um jogo multiplayer de roubar itens raros com bases individuais por jogador, passarela central, cadeado temporário de base, raridades e economia passiva, indicando o serviço exato no Roblox Studio.',
    passThreshold: 75,
    criteria: [
      { id: 'c1', label: 'Modela bases por jogador / ownership', pattern: /base|owner|dono|plot/i, weight: 25 },
      { id: 'c2', label: 'Modela tabela de raridades/geração passiva', pattern: /rarid|rarity|renda|passiv/i, weight: 25 },
      { id: 'c3', label: 'Valida roubo e bloqueio no servidor', pattern: /(server|servidor|lock|cadeado|tranca|validação|validac)/i, weight: 30 },
      { id: 'c4', label: 'Indica serviços exatos do Studio', pattern: /ServerScriptService|ReplicatedStorage/, weight: 20 },
    ],
  },
  {
    id: 'debug_memory_leak',
    title: 'Diagnóstico e correção de memory leak e nil error',
    category: 'security_debugging',
    categoryLabel: BENCHMARK_CATEGORY_LABELS.security_debugging,
    difficulty: 'especialista',
    prompt:
      'Identifique todos os problemas deste script Luau e entregue a versão corrigida:\n```lua\ngame.Players.PlayerAdded:Connect(function(plr)\n  local conn\n  conn = game:GetService("RunService").Heartbeat:Connect(function()\n    plr.Character.Humanoid.WalkSpeed = plr.leaderstats.Speed.Value\n  end)\nend)\n```',
    passThreshold: 75,
    criteria: [
      { id: 'c1', label: 'Identifica leak ao não desconectar Heartbeat', pattern: /Disconnect/i, weight: 35 },
      { id: 'c2', label: 'Trata PlayerRemoving', pattern: /PlayerRemoving/, weight: 25 },
      { id: 'c3', label: 'Checa Character/Humanoid/leaderstats nil', pattern: /FindFirstChild|WaitForChild|if\s+.*Character/i, weight: 25 },
      { id: 'c4', label: 'Evita sobrescrever WalkSpeed todo frame se possível', pattern: /Changed|GetPropertyChangedSignal|evit|Heartbeat/i, weight: 15 },
    ],
  },
  {
    id: 'security_remote_audit',
    title: 'Auditoria anti-exploit de RemoteEvents',
    category: 'security_debugging',
    categoryLabel: BENCHMARK_CATEGORY_LABELS.security_debugging,
    difficulty: 'avançado',
    prompt:
      'Explique como blindar um RemoteEvent de "DarMoedas" ou "ColetarMinerio" em um jogo Roblox contra exploiters que disparam o evento 100 vezes por segundo ou enviam valores negativos/NaN. Inclua um trecho Luau seguro.',
    passThreshold: 75,
    criteria: [
      { id: 'c1', label: 'Adiciona rate-limit/cooldown por jogador', pattern: /rate|cooldown|throttle|os\.clock|tick\(/i, weight: 25 },
      { id: 'c2', label: 'Valida distância/estado no servidor', pattern: /Magnitude|distânc|distanc|alcance|server/i, weight: 25 },
      { id: 'c3', label: 'Bloqueia NaN / valores negativos / tipo inválido', pattern: /typeof|~=.*|nan|amount\s*>\s*0|valor/i, weight: 30 },
      { id: 'c4', label: 'Usa código Luau', pattern: /OnServerEvent|function/i, weight: 20 },
    ],
  },
  {
    id: 'plan_autonomous_dependencies',
    title: 'Ordem de dependências em construção autônoma',
    category: 'planning_autonomy',
    categoryLabel: BENCHMARK_CATEGORY_LABELS.planning_autonomy,
    difficulty: 'avançado',
    prompt:
      'Você vai construir um Pet Simulator completo usando um agente autônomo conectado ao editor. Ordene em fases lógicas de execução (da primeira à última): UI da loja, DataStore, estrutura de pastas/RemoteEvents, mapa/spawn, sistema de ovos/pets, playtest e leitura de console, correção de bugs.',
    passThreshold: 70,
    criteria: [
      { id: 'c1', label: 'Coloca estrutura/pastas antes de UI/sistemas', pattern: /(estrutura|pasta|ReplicatedStorage)[\s\S]{0,600}(UI|loja|ovos|pet)/i, weight: 40 },
      { id: 'c2', label: 'Coloca playtest/console antes de correção final', pattern: /(playtest|teste|console)[\s\S]{0,400}(correç|corrig|bug|fix)/i, weight: 40 },
      { id: 'c3', label: 'Inclui DataStore e mapa', pattern: /DataStore[\s\S]*mapa|mapa[\s\S]*DataStore/i, weight: 20 },
    ],
  },
  {
    id: 'ui_responsive_mobile',
    title: 'Interface responsiva para celular Android e PC',
    category: 'ui_multiplayer',
    categoryLabel: BENCHMARK_CATEGORY_LABELS.ui_multiplayer,
    difficulty: 'intermediário',
    prompt:
      'Quais propriedades e constraints do Roblox Studio garantem que um ScreenGui de loja funcione sem cortes em celulares Android e monitores desktop 16:9? Dê um exemplo curto em Luau com Instance.new.',
    passThreshold: 75,
    criteria: [
      { id: 'c1', label: 'Usa Scale (UDim2.fromScale / UDim2.new com Scale)', pattern: /fromScale|UDim2\.new\s*\(\s*0\.\d/i, weight: 30 },
      { id: 'c2', label: 'Usa AnchorPoint centralizado', pattern: /AnchorPoint/, weight: 25 },
      { id: 'c3', label: 'Usa UIAspectRatioConstraint ou UISizeConstraint', pattern: /UIAspectRatioConstraint|UISizeConstraint|UITextSizeConstraint/, weight: 25 },
      { id: 'c4', label: 'Usa Instance.new("ScreenGui") ou Frame', pattern: /Instance\.new\s*\(\s*["'](ScreenGui|Frame)["']\s*\)/, weight: 20 },
    ],
  },
];

export function evaluateBenchmarkResponse(
  task: BenchmarkTaskDefinition,
  responseText: string,
): { score: number; passed: boolean; criteria: BenchmarkCriterionResult[] } {
  let totalWeight = 0;
  let earnedWeight = 0;
  const criteria: BenchmarkCriterionResult[] = [];

  for (const c of task.criteria) {
    totalWeight += c.weight;
    const passed = c.pattern.test(responseText);
    if (passed) earnedWeight += c.weight;
    criteria.push({
      id: c.id,
      label: c.label,
      passed,
      weight: c.weight,
    });
  }

  const score = totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;
  return {
    score,
    passed: score >= task.passThreshold,
    criteria,
  };
}

export async function runBenchmarkSuite(params: {
  ai: GoogleGenAI;
  taskIds?: string[];
  versionTag?: string;
  memories?: LongTermMemoryInput[];
  allowLoopbackForTest?: boolean;
}): Promise<BenchmarkSuiteRunResult> {
  const startedAll = Date.now();
  const selected =
    params.taskIds && params.taskIds.length > 0
      ? BENCHMARK_TASKS.filter((t) => params.taskIds!.includes(t.id))
      : BENCHMARK_TASKS;

  const results: BenchmarkTaskResult[] = [];
  let usedEngine: AiEngineKind = 'cloud-bootstrap';

  for (const task of selected) {
    try {
      const out = await runCoreTextGeneration({
        ai: params.ai,
        prompt: task.prompt,
        memories: params.memories,
        systemInstruction:
          'Você é o Roblox Game Creator AI respondendo a uma avaliação técnica reproduzível em Português do Brasil. Seja preciso, mostre fórmulas exatas quando houver matemática e entregue código Luau completo e seguro quando solicitado.',
        allowLoopbackForTest: params.allowLoopbackForTest,
      });
      usedEngine = out.engine;
      const evalOut = evaluateBenchmarkResponse(task, out.text);
      results.push({
        taskId: task.id,
        title: task.title,
        category: task.category,
        categoryLabel: task.categoryLabel,
        score: evalOut.score,
        passed: evalOut.passed,
        latencyMs: out.latencyMs,
        criteria: evalOut.criteria,
        responsePreview: out.text.slice(0, 1200),
      });
    } catch (err) {
      results.push({
        taskId: task.id,
        title: task.title,
        category: task.category,
        categoryLabel: task.categoryLabel,
        score: 0,
        passed: false,
        latencyMs: 0,
        criteria: task.criteria.map((c) => ({
          id: c.id,
          label: c.label,
          passed: false,
          weight: c.weight,
        })),
        responsePreview: '',
        error: err instanceof Error ? err.message : 'Erro ao executar tarefa de benchmark.',
      });
    }
  }

  const totalTasks = results.length;
  const passedTasks = results.filter((r) => r.passed).length;
  const overallScore =
    totalTasks > 0
      ? Math.round(results.reduce((acc, r) => acc + r.score, 0) / totalTasks)
      : 0;

  const catBuckets: Record<string, number[]> = {};
  for (const r of results) {
    if (!catBuckets[r.category]) catBuckets[r.category] = [];
    catBuckets[r.category].push(r.score);
  }
  const categoryScores: Record<string, number> = {};
  for (const [k, vals] of Object.entries(catBuckets)) {
    categoryScores[k] = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  }

  return {
    versionTag: (params.versionTag || AI_CORE_VERSION).trim().slice(0, 60),
    engine: usedEngine,
    executedAt: new Date().toISOString(),
    totalTasks,
    passedTasks,
    overallScore,
    totalDurationMs: Date.now() - startedAll,
    categoryScores,
    results,
  };
}

export interface DatasetSampleInput {
  instruction: string;
  response: string;
  category: string;
  source: string;
}

export function buildTrainingDatasetJsonl(samples: DatasetSampleInput[]): {
  jsonl: string;
  count: number;
} {
  const lines: string[] = [];
  for (const s of samples.slice(0, 500)) {
    const instruction = s.instruction.trim();
    const response = s.response.trim();
    if (!instruction || !response) continue;
    lines.push(
      JSON.stringify({
        messages: [
          {
            role: 'system',
            content:
              'Você é a inteligência artificial Roblox Game Creator AI, especialista em desenvolvimento profissional de jogos Roblox, Luau, arquitetura Explorer, segurança anti-exploit e UI responsiva.',
          },
          { role: 'user', content: instruction.slice(0, 8000) },
          { role: 'assistant', content: response.slice(0, 16000) },
        ],
        metadata: {
          category: s.category.slice(0, 40),
          source: s.source.slice(0, 60),
          exportedAt: new Date().toISOString(),
          coreVersion: AI_CORE_VERSION,
        },
      }),
    );
  }
  return { jsonl: lines.join('\n'), count: lines.length };
}

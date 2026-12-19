/**
 * Sovereign AI Core Orchestrator — Roblox Game Creator AI
 *
 * Provides a single unified intelligence layer with:
 *   1. Pluggable inference engine adapter:
 *      - `proprietary-local`: connects to a self-hosted open-weights / LoRA server
 *        (OpenAI-compatible `/v1/chat/completions`) when OWN_AI_ENDPOINT + OWN_AI_MODEL
 *        are configured on the backend (strict HTTPS/SSRF validated).
 *      - `cloud-bootstrap`: internal bootstrap backbone (`@google/genai` Interactions API)
 *        used while proprietary model weights/GPUs are not yet attached.
 *   2. Permanent Always-Free Platform Policy (zero subscriptions, credits, or artificial caps).
 *   3. Consistent identity & Long-Term Memory context injection across Chat & Autonomous Agent.
 *   4. Honest capability and infrastructure transparency (never fakes local weights or training).
 */

import type { GoogleGenAI } from '@google/genai';
import { validateSafeUrl } from './rustudioMcp.ts';

export const AI_CORE_VERSION = 'rgcai-core-v1.0.0';
export const AI_IDENTITY_NAME = 'Roblox Game Creator AI';

export type AiEngineKind = 'proprietary-local' | 'cloud-bootstrap';

export interface LongTermMemoryInput {
  title: string;
  category: string;
  content: string;
}

export interface FreePlatformPolicy {
  alwaysFree: true;
  subscriptionsAllowed: false;
  creditsOrTokensRequired: false;
  artificialMessageLimits: false;
  artificialProjectLimits: false;
  artificialScriptLimits: false;
  artificialMapLimits: false;
  paidFeatureLocks: false;
  note: string;
}

export const FREE_PLATFORM_POLICY: FreePlatformPolicy = {
  alwaysFree: true,
  subscriptionsAllowed: false,
  creditsOrTokensRequired: false,
  artificialMessageLimits: false,
  artificialProjectLimits: false,
  artificialScriptLimits: false,
  artificialMapLimits: false,
  paidFeatureLocks: false,
  note: 'O Roblox Game Creator AI é permanentemente gratuito e sem barreiras comerciais artificiais. Apenas limites técnicos reais de rede, memória ou processamento do servidor são informados com transparência.',
};

export interface AiCoreStatus {
  identity: string;
  version: string;
  activeEngine: AiEngineKind;
  activeEngineLabel: string;
  proprietaryServerConfigured: boolean;
  proprietaryModelName: string;
  bootstrapAvailable: boolean;
  freePolicy: FreePlatformPolicy;
  capabilities: Array<{
    key: string;
    label: string;
    status: 'active' | 'ready_architecture' | 'requires_external_gpu';
    detail: string;
  }>;
  externalRequirements: string[];
}

export interface CoreTextRequest {
  systemInstruction: string;
  prompt: string;
  memories?: LongTermMemoryInput[];
  ai: GoogleGenAI;
  /** Strictly for local unit/integration tests using an isolated loopback server */
  allowLoopbackForTest?: boolean;
}

export interface CoreTextResponse {
  text: string;
  engine: AiEngineKind;
  modelVersion: string;
  latencyMs: number;
}

function readProprietaryConfig(): {
  endpoint: string;
  model: string;
  apiKey: string;
} | null {
  const endpoint = (process.env.OWN_AI_ENDPOINT || '').trim();
  const model = (process.env.OWN_AI_MODEL || '').trim();
  if (!endpoint || !model) return null;
  return {
    endpoint,
    model,
    apiKey: (process.env.OWN_AI_API_KEY || '').trim(),
  };
}

export function getAiCoreStatus(): AiCoreStatus {
  const own = readProprietaryConfig();
  const bootstrapAvailable = Boolean(process.env.GEMINI_API_KEY);
  const activeEngine: AiEngineKind = own ? 'proprietary-local' : 'cloud-bootstrap';

  return {
    identity: AI_IDENTITY_NAME,
    version: AI_CORE_VERSION,
    activeEngine,
    activeEngineLabel: own
      ? `Motor próprio conectado (${own.model})`
      : 'Modo híbrido de bootstrapping (aguardando servidor de pesos próprios)',
    proprietaryServerConfigured: Boolean(own),
    proprietaryModelName: own?.model || '',
    bootstrapAvailable,
    freePolicy: FREE_PLATFORM_POLICY,
    capabilities: [
      {
        key: 'unified_identity',
        label: 'Identidade unificada sem seletor externo',
        status: 'active',
        detail: 'Uma única inteligência especializada em Roblox e Luau em todo o aplicativo.',
      },
      {
        key: 'long_term_memory',
        label: 'Memória de longo prazo persistente',
        status: 'active',
        detail: 'Decisões, convenções Luau, erros corrigidos e preferências salvos por usuário no Firestore e injetados no contexto.',
      },
      {
        key: 'autonomous_agent',
        label: 'Agente autônomo multi-ciclo (MCP)',
        status: 'active',
        detail: 'Observa projeto e tela, planeja, executa ferramentas reais descobertas, verifica erros e reporta honestamente.',
      },
      {
        key: 'reproducible_benchmarks',
        label: 'Suíte reproduzível de benchmarks',
        status: 'active',
        detail: '10 testes objetivos com rubricas determinísticas para acompanhar a evolução real de cada versão.',
      },
      {
        key: 'open_weights_adapter',
        label: 'Adaptador para modelo próprio / open-weights (vLLM / Ollama / TGI)',
        status: own ? 'active' : 'ready_architecture',
        detail: own
          ? `Endpoint próprio configurado para o modelo "${own.model}".`
          : 'Arquitetura pronta: configure OWN_AI_ENDPOINT e OWN_AI_MODEL no servidor para assumir a inferência principal.',
      },
      {
        key: 'lora_training_pipeline',
        label: 'Exportação de dataset e blueprint LoRA / Fine-tuning',
        status: 'requires_external_gpu',
        detail: 'Exporta dados autorizados em JSONL e fornece configuração LoRA pronta; o treinamento real dos pesos exige GPUs dedicadas externas.',
      },
      {
        key: 'vision_analysis',
        label: 'Visão computacional para editor e interfaces',
        status: 'active',
        detail: 'Analisa capturas reais do MCP (quando expostas) ou imagens complementares enviadas pelo usuário.',
      },
    ],
    externalRequirements: [
      'Servidor GPU dedicado (ex.: A100/H100 ou cluster próprio) com vLLM, TGI ou Ollama para hospedar os pesos próprios sem depender de APIs externas.',
      'Dataset licenciado e revisado em formato JSONL (exemplos Luau, arquiteturas Roblox, traces de ferramentas e correções validadas).',
      'Pipeline externo de treinamento/fine-tuning (PyTorch + PEFT/LoRA + Unsloth/DeepSpeed) usando o arquivo ai-engine/lora_config.example.json.',
      'Execução independente e idêntica do mesmo conjunto de testes em modelos de referência (incluindo GPT-6.3 Astra) antes de registrar qualquer comparação oficial.',
    ],
  };
}

export function sanitizeMemories(raw: unknown): LongTermMemoryInput[] {
  if (!Array.isArray(raw)) return [];
  const out: LongTermMemoryInput[] = [];
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 120) : '';
    const category = typeof obj.category === 'string' ? obj.category.trim().slice(0, 40) : 'geral';
    const content = typeof obj.content === 'string' ? obj.content.trim().slice(0, 600) : '';
    if (!title && !content) continue;
    out.push({ title: title || 'Memória', category, content });
  }
  return out;
}

export function formatMemoriesBlock(memories?: LongTermMemoryInput[]): string {
  if (!memories || memories.length === 0) return '';
  const lines = memories
    .slice(0, 16)
    .map((m, i) => `${i + 1}. [${m.category}] ${m.title}: ${m.content}`);
  return `\n\nMEMÓRIA DE LONGO PRAZO AUTORIZADA DO PROJETO/CRIADOR:\n${lines.join('\n')}\nConsidere essas decisões e aprendizados ao planejar, programar e corrigir.`;
}

export async function runCoreTextGeneration(
  req: CoreTextRequest,
): Promise<CoreTextResponse> {
  const started = Date.now();
  const fullSystem = `${req.systemInstruction}${formatMemoriesBlock(req.memories)}`;
  const own = readProprietaryConfig();

  if (own) {
    const targetUrl = await validateSafeUrl(own.endpoint, {
      allowLoopbackForTest: req.allowLoopbackForTest,
    });
    const chatUrl = targetUrl.pathname.endsWith('/chat/completions')
      ? targetUrl.toString()
      : `${targetUrl.toString().replace(/\/+$/, '')}/v1/chat/completions`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (own.apiKey) {
      headers.Authorization = `Bearer ${own.apiKey}`;
    }

    const res = await fetch(chatUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: own.model,
        messages: [
          { role: 'system', content: fullSystem },
          { role: 'user', content: req.prompt },
        ],
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(45_000),
      redirect: 'error',
    });

    if (!res.ok) {
      const snippet = (await res.text().catch(() => '')).slice(0, 200);
      throw new Error(
        `Motor próprio (${own.model}) respondeu HTTP ${res.status}${snippet ? `: ${snippet}` : '.'}`,
      );
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim() || '';
    if (!text) {
      throw new Error(`Motor próprio (${own.model}) retornou resposta vazia.`);
    }

    return {
      text,
      engine: 'proprietary-local',
      modelVersion: own.model,
      latencyMs: Date.now() - started,
    };
  }

  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'Nenhum motor de inferência configurado (defina OWN_AI_ENDPOINT + OWN_AI_MODEL para servidor próprio ou configure a chave interna do ambiente).',
    );
  }

  const interaction = await req.ai.interactions.create({
    model: 'gemini-helium',
    input: req.prompt,
    system_instruction: fullSystem,
    store: false,
  });

  return {
    text: interaction.output_text ?? '',
    engine: 'cloud-bootstrap',
    modelVersion: AI_CORE_VERSION,
    latencyMs: Date.now() - started,
  };
}

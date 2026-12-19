/**
 * Multi-Tier Real Image Generation Engine — Roblox Game Creator AI
 *
 * Prioritizes genuinely free, real image generation with zero subscriptions,
 * zero credits, and zero simulated images. API keys (when optionally provided
 * by the server owner) remain strictly server-side.
 *
 * Default order (free-first, override with IMAGE_PROVIDER_PREFERENCE=gemini):
 *   1. Self-hosted OpenAI-compatible server (OWN_IMAGE_ENDPOINT, optional)
 *   2. Pollinations.ai free endpoint (keyless or optional POLLINATIONS_API_KEY)
 *   3. AI Horde crowdsourced free network (anonymous key "0000000000" or AI_HORDE_API_KEY)
 *   4. Gemini raster image models (only if GEMINI_API_KEY is set; note: Gemini
 *      raster image models require a billing-enabled key on the server)
 */

import type { GoogleGenAI } from '@google/genai';
import { validateSafeUrl } from './rustudioMcp.ts';

export type ImageKind = 'thumbnail' | 'icon';

export type ImageProviderId =
  | 'own-image-server'
  | 'pollinations-free'
  | 'ai-horde-free'
  | 'gemini-image';

export interface ImageAttemptRecord {
  provider: ImageProviderId;
  providerLabel: string;
  model: string;
  ok: boolean;
  status?: number;
  reason?: string;
}

export interface ImageGenerationRequest {
  prompt: string;
  kind: ImageKind;
  style: string;
  ai: GoogleGenAI;
  /** Strictly for isolated unit tests using a local loopback server */
  allowLoopbackForTest?: boolean;
  /** Strictly for unit tests to keep test suites fast */
  testMaxHordeWaitMs?: number;
  /** Strictly for unit tests to skip live external providers */
  testDisableExternalFreeProviders?: boolean;
}

export interface ImageGenerationSuccess {
  ok: true;
  imageUrl: string;
  mimeType: string;
  aspectRatio: '1:1' | '16:9';
  width: number;
  height: number;
  provider: ImageProviderId;
  providerLabel: string;
  model: string;
  freeTier: boolean;
  note?: string;
  attempts: ImageAttemptRecord[];
}

export interface ImageGenerationFailure {
  ok: false;
  httpStatus: number;
  code: 'QUOTA_EXCEEDED' | 'RATE_LIMITED' | 'PROVIDER_UNAVAILABLE' | 'KEY_MISSING';
  error: string;
  retryAfterSeconds?: number;
  attempts: ImageAttemptRecord[];
}

export type ImageGenerationResult = ImageGenerationSuccess | ImageGenerationFailure;

export interface ImageProviderAvailability {
  preference: 'free' | 'gemini';
  alwaysFreePolicy: true;
  providers: Array<{
    id: ImageProviderId;
    label: string;
    available: boolean;
    freeTier: boolean;
    detail: string;
  }>;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = /^image\/(png|jpeg|jpg|webp)(?:;|$)/i;

function normalizeMime(raw: string | null): string {
  const clean = (raw || '').split(';')[0].trim().toLowerCase();
  if (clean === 'image/jpg') return 'image/jpeg';
  if (clean === 'image/png' || clean === 'image/jpeg' || clean === 'image/webp') return clean;
  return 'image/png';
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  const num = Number(trimmed);
  if (Number.isFinite(num) && num > 0 && num <= 3600) {
    return Math.ceil(num);
  }
  return undefined;
}

function redactSecret(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z_\-]{20,}/g, '[REDACTED]')
    .replace(/sk_[0-9A-Za-z_\-]{12,}/g, '[REDACTED]')
    .slice(0, 220);
}

function buildFullPrompt(prompt: string, kind: ImageKind, style: string): string {
  return kind === 'icon'
    ? `Professional Roblox game icon, ${style}. ${prompt}. Bold centered focal silhouette, crisp studio lighting, vibrant clean colors, square composition, no unreadable text, no watermarks.`
    : `Professional Roblox game thumbnail, ${style}. ${prompt}. Wide dynamic game-engine scene, strong depth and daylight lighting, polished stylized block-world materials, no unreadable text, no watermarks.`;
}

function readOwnImageConfig(): {
  endpoint: string;
  model: string;
  apiKey: string;
} | null {
  const endpoint = (process.env.OWN_IMAGE_ENDPOINT || '').trim();
  if (!endpoint) return null;
  return {
    endpoint,
    model: (process.env.OWN_IMAGE_MODEL || 'flux-schnell').trim() || 'flux-schnell',
    apiKey: (process.env.OWN_IMAGE_API_KEY || '').trim(),
  };
}

export function getImageProviderAvailability(): ImageProviderAvailability {
  const own = readOwnImageConfig();
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasPollinationsKey = Boolean((process.env.POLLINATIONS_API_KEY || '').trim());
  const preference =
    (process.env.IMAGE_PROVIDER_PREFERENCE || '').trim().toLowerCase() === 'gemini'
      ? 'gemini'
      : 'free';

  return {
    preference,
    alwaysFreePolicy: true,
    providers: [
      {
        id: 'own-image-server',
        label: 'Servidor próprio de imagem',
        available: Boolean(own),
        freeTier: true,
        detail: own
          ? `Conectado ao servidor próprio (${own.model}).`
          : 'Opcional: defina OWN_IMAGE_ENDPOINT no servidor para usar GPU/ComfyUI próprio.',
      },
      {
        id: 'pollinations-free',
        label: 'Motor gratuito público (Pollinations)',
        available: true,
        freeTier: !hasPollinationsKey,
        detail: hasPollinationsKey
          ? 'Ativo com chave configurada no servidor.'
          : 'Gratuito sem chave (sujeito a limite temporário de taxa por IP).',
      },
      {
        id: 'ai-horde-free',
        label: 'Rede gratuita comunitária (AI Horde)',
        available: true,
        freeTier: true,
        detail: 'Fila aberta alimentada por GPUs voluntárias; gratuito e sem assinatura (resolução até 576px).',
      },
      {
        id: 'gemini-image',
        label: 'Motor em nuvem complementar',
        available: hasGemini,
        freeTier: false,
        detail: hasGemini
          ? 'Chave presente no servidor, porém os modelos de imagem exigem cota com faturamento ativo.'
          : 'Chave não configurada no servidor.',
      },
    ],
  };
}

async function fetchImageAsDataUrl(
  rawUrl: string,
  options?: { allowLoopbackForTest?: boolean; timeoutMs?: number },
): Promise<{ dataUrl: string; mimeType: string }> {
  const safeUrl = await validateSafeUrl(rawUrl, {
    allowLoopbackForTest: options?.allowLoopbackForTest,
  });

  const res = await fetch(safeUrl.toString(), {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(options?.timeoutMs ?? 20_000),
    headers: { Accept: 'image/png,image/jpeg,image/webp,image/*' },
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao baixar imagem gerada.`);
  }

  const ct = res.headers.get('content-type') || '';
  if (!ALLOWED_IMAGE_MIME.test(ct)) {
    throw new Error(`Conteúdo retornado não é imagem válida (${ct || 'desconhecido'}).`);
  }

  const arr = await res.arrayBuffer();
  if (arr.byteLength < 1024) {
    throw new Error('Imagem retornada vazia ou corrompida.');
  }
  if (arr.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('Imagem excede o limite seguro de 10 MB.');
  }

  const mimeType = normalizeMime(ct);
  const b64 = Buffer.from(arr).toString('base64');
  return { dataUrl: `data:${mimeType};base64,${b64}`, mimeType };
}

async function tryOwnImageServer(
  req: ImageGenerationRequest,
  fullPrompt: string,
  attempts: ImageAttemptRecord[],
): Promise<ImageGenerationSuccess | null> {
  const own = readOwnImageConfig();
  if (!own) return null;

  const width = req.kind === 'icon' ? 768 : 1024;
  const height = req.kind === 'icon' ? 768 : 576;
  const aspectRatio: '1:1' | '16:9' = req.kind === 'icon' ? '1:1' : '16:9';

  try {
    const base = await validateSafeUrl(own.endpoint, {
      allowLoopbackForTest: req.allowLoopbackForTest,
    });
    const endpoint = base.pathname.endsWith('/images/generations')
      ? base.toString()
      : `${base.toString().replace(/\/+$/, '')}/v1/images/generations`;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (own.apiKey) headers.Authorization = `Bearer ${own.apiKey}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: own.model,
        prompt: fullPrompt,
        n: 1,
        size: `${width}x${height}`,
        response_format: 'b64_json',
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(35_000),
    });

    if (!res.ok) {
      const bodySnippet = redactSecret(await res.text().catch(() => ''));
      attempts.push({
        provider: 'own-image-server',
        providerLabel: 'Servidor próprio de imagem',
        model: own.model,
        ok: false,
        status: res.status,
        reason: bodySnippet || `Servidor próprio respondeu HTTP ${res.status}.`,
      });
      return null;
    }

    const data = (await res.json()) as {
      data?: Array<{ b64_json?: string; url?: string }>;
    };
    const first = data.data?.[0];

    if (first?.b64_json) {
      attempts.push({
        provider: 'own-image-server',
        providerLabel: 'Servidor próprio de imagem',
        model: own.model,
        ok: true,
        status: 200,
      });
      return {
        ok: true,
        imageUrl: `data:image/png;base64,${first.b64_json}`,
        mimeType: 'image/png',
        aspectRatio,
        width,
        height,
        provider: 'own-image-server',
        providerLabel: 'Servidor próprio de imagem',
        model: own.model,
        freeTier: true,
        attempts,
      };
    }

    if (first?.url) {
      const fetched = await fetchImageAsDataUrl(first.url, {
        allowLoopbackForTest: req.allowLoopbackForTest,
      });
      attempts.push({
        provider: 'own-image-server',
        providerLabel: 'Servidor próprio de imagem',
        model: own.model,
        ok: true,
        status: 200,
      });
      return {
        ok: true,
        imageUrl: fetched.dataUrl,
        mimeType: fetched.mimeType,
        aspectRatio,
        width,
        height,
        provider: 'own-image-server',
        providerLabel: 'Servidor próprio de imagem',
        model: own.model,
        freeTier: true,
        attempts,
      };
    }

    attempts.push({
      provider: 'own-image-server',
      providerLabel: 'Servidor próprio de imagem',
      model: own.model,
      ok: false,
      status: 502,
      reason: 'Resposta sem dados de imagem.',
    });
    return null;
  } catch (err) {
    attempts.push({
      provider: 'own-image-server',
      providerLabel: 'Servidor próprio de imagem',
      model: own.model,
      ok: false,
      reason: redactSecret(err instanceof Error ? err.message : String(err)),
    });
    return null;
  }
}

async function tryPollinations(
  req: ImageGenerationRequest,
  fullPrompt: string,
  attempts: ImageAttemptRecord[],
): Promise<{ result: ImageGenerationSuccess | null; retryAfterSeconds?: number; rateLimited?: boolean }> {
  const width = req.kind === 'icon' ? 768 : 768;
  const height = req.kind === 'icon' ? 768 : 432;
  const aspectRatio: '1:1' | '16:9' = req.kind === 'icon' ? '1:1' : '16:9';
  const apiKey = (process.env.POLLINATIONS_API_KEY || '').trim();
  const seed = Math.floor(Math.random() * 1_000_000_000);
  const encoded = encodeURIComponent(fullPrompt.slice(0, 900));

  const models = apiKey ? ['flux', 'turbo'] : ['flux'];
  let bestRetryAfter: number | undefined;
  let rateLimited = false;

  for (const model of models) {
    const url = apiKey
      ? `https://gen.pollinations.ai/image/${encoded}?width=${width}&height=${height}&model=${model}&nologo=true&seed=${seed}`
      : `https://image.pollinations.ai/prompt/${encoded}?width=${width}&height=${height}&model=${model}&nologo=true&seed=${seed}`;

    const headers: Record<string, string> = {
      Accept: 'image/png,image/jpeg,image/webp,image/*',
      'User-Agent': 'roblox-game-creator-ai/1.0',
    };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers,
        redirect: 'follow',
        signal: AbortSignal.timeout(28_000),
      });

      const retryAfter = parseRetryAfter(res.headers.get('retry-after'));
      if (retryAfter && (!bestRetryAfter || retryAfter < bestRetryAfter)) {
        bestRetryAfter = retryAfter;
      }

      if (!res.ok) {
        const snippet = redactSecret(await res.text().catch(() => ''));
        const isLimit = res.status === 429 || res.status === 503 || /limit|quota|rate/i.test(snippet);
        if (isLimit) rateLimited = true;
        attempts.push({
          provider: 'pollinations-free',
          providerLabel: 'Motor gratuito público (Pollinations)',
          model,
          ok: false,
          status: res.status,
          reason:
            res.status === 429 || res.status === 503
              ? `Limite temporário da fila gratuita atingido${retryAfter ? ` (tente novamente em ~${retryAfter}s)` : ''}.`
              : snippet || `HTTP ${res.status}`,
        });
        if (isLimit) break;
        continue;
      }

      const ct = res.headers.get('content-type') || '';
      if (!ALLOWED_IMAGE_MIME.test(ct)) {
        attempts.push({
          provider: 'pollinations-free',
          providerLabel: 'Motor gratuito público (Pollinations)',
          model,
          ok: false,
          status: res.status,
          reason: `Resposta inesperada (${ct || 'sem content-type de imagem'}).`,
        });
        continue;
      }

      const buf = await res.arrayBuffer();
      if (buf.byteLength < 1024 || buf.byteLength > MAX_IMAGE_BYTES) {
        attempts.push({
          provider: 'pollinations-free',
          providerLabel: 'Motor gratuito público (Pollinations)',
          model,
          ok: false,
          status: 502,
          reason: 'Imagem recebida está vazia ou fora do tamanho esperado.',
        });
        continue;
      }

      const mimeType = normalizeMime(ct);
      attempts.push({
        provider: 'pollinations-free',
        providerLabel: 'Motor gratuito público (Pollinations)',
        model,
        ok: true,
        status: 200,
      });

      return {
        result: {
          ok: true,
          imageUrl: `data:${mimeType};base64,${Buffer.from(buf).toString('base64')}`,
          mimeType,
          aspectRatio,
          width,
          height,
          provider: 'pollinations-free',
          providerLabel: 'Motor gratuito público (Pollinations)',
          model,
          freeTier: !apiKey,
          note: 'Gerada gratuitamente via motor público sem cobrança.',
          attempts,
        },
      };
    } catch (err) {
      attempts.push({
        provider: 'pollinations-free',
        providerLabel: 'Motor gratuito público (Pollinations)',
        model,
        ok: false,
        reason: redactSecret(err instanceof Error ? err.message : String(err)),
      });
    }
  }

  return { result: null, retryAfterSeconds: bestRetryAfter, rateLimited };
}

async function tryAiHorde(
  req: ImageGenerationRequest,
  fullPrompt: string,
  attempts: ImageAttemptRecord[],
): Promise<{ result: ImageGenerationSuccess | null; retryAfterSeconds?: number; rateLimited?: boolean }> {
  // Official anonymous AI Horde key when no server key is set; capped at 576x576 multiples of 64.
  const apiKey = (process.env.AI_HORDE_API_KEY || '0000000000').trim() || '0000000000';
  const isAnonymous = apiKey === '0000000000';
  const width = req.kind === 'icon' ? 512 : 576;
  const height = req.kind === 'icon' ? 512 : 320;
  const aspectRatio: '1:1' | '16:9' = req.kind === 'icon' ? '1:1' : '16:9';
  const maxWaitMs = req.testMaxHordeWaitMs ?? 45_000;
  const headers = {
    'Content-Type': 'application/json',
    apikey: apiKey,
    'Client-Agent': 'roblox-game-creator-ai:1.0:open-source',
  };

  let jobId = '';
  try {
    const submitRes = await fetch('https://aihorde.net/api/v2/generate/async', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        prompt: `${fullPrompt.slice(0, 700)} ### blurry, low quality, distorted text, watermark, nsfw`,
        params: {
          width,
          height,
          steps: 20,
          n: 1,
          cfg_scale: 7,
          sampler_name: 'k_euler_a',
        },
        nsfw: false,
        censor_nsfw: true,
        r2: true,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!submitRes.ok) {
      const snippet = redactSecret(await submitRes.text().catch(() => ''));
      const retryAfter = parseRetryAfter(submitRes.headers.get('retry-after'));
      const isLimit = submitRes.status === 429 || /quota|kudos|limit|throttl/i.test(snippet);
      attempts.push({
        provider: 'ai-horde-free',
        providerLabel: 'Rede gratuita comunitária (AI Horde)',
        model: 'community-sd-pool',
        ok: false,
        status: submitRes.status,
        reason: isLimit
          ? 'Fila gratuita comunitária temporariamente limitada.'
          : snippet || `HTTP ${submitRes.status}`,
      });
      return { result: null, retryAfterSeconds: retryAfter, rateLimited: isLimit };
    }

    const submitData = (await submitRes.json()) as { id?: string };
    jobId = submitData.id || '';
    if (!jobId) {
      attempts.push({
        provider: 'ai-horde-free',
        providerLabel: 'Rede gratuita comunitária (AI Horde)',
        model: 'community-sd-pool',
        ok: false,
        reason: 'A rede comunitária não retornou identificador de fila.',
      });
      return { result: null };
    }

    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2500));
      const checkRes = await fetch(`https://aihorde.net/api/v2/generate/check/${encodeURIComponent(jobId)}`, {
        headers: { 'Client-Agent': headers['Client-Agent'] },
        signal: AbortSignal.timeout(10_000),
      });
      if (!checkRes.ok) continue;

      const status = (await checkRes.json()) as {
        done?: boolean;
        faulted?: boolean;
        wait_time?: number;
        queue_position?: number;
        is_possible?: boolean;
      };

      if (status.is_possible === false || status.faulted) {
        attempts.push({
          provider: 'ai-horde-free',
          providerLabel: 'Rede gratuita comunitária (AI Horde)',
          model: 'community-sd-pool',
          ok: false,
          reason: 'Nenhum trabalhador comunitário disponível para esta solicitação no momento.',
        });
        return { result: null };
      }

      if (status.done) {
        break;
      }

      if (typeof status.wait_time === 'number' && status.wait_time > 120 && Date.now() + 10_000 > deadline) {
        await fetch(`https://aihorde.net/api/v2/generate/status/${encodeURIComponent(jobId)}`, {
          method: 'DELETE',
          headers: { apikey: apiKey, 'Client-Agent': headers['Client-Agent'] },
        }).catch(() => {});
        attempts.push({
          provider: 'ai-horde-free',
          providerLabel: 'Rede gratuita comunitária (AI Horde)',
          model: 'community-sd-pool',
          ok: false,
          status: 429,
          reason: `Fila gratuita comunitária congestionada (tempo estimado ~${Math.round(status.wait_time)}s).`,
        });
        return { result: null, retryAfterSeconds: Math.min(60, Math.round(status.wait_time)), rateLimited: true };
      }
    }

    const finalRes = await fetch(`https://aihorde.net/api/v2/generate/status/${encodeURIComponent(jobId)}`, {
      headers: { 'Client-Agent': headers['Client-Agent'] },
      signal: AbortSignal.timeout(12_000),
    });

    if (!finalRes.ok) {
      attempts.push({
        provider: 'ai-horde-free',
        providerLabel: 'Rede gratuita comunitária (AI Horde)',
        model: 'community-sd-pool',
        ok: false,
        status: finalRes.status,
        reason: 'Falha ao consultar resultado da fila comunitária.',
      });
      return { result: null };
    }

    const finalData = (await finalRes.json()) as {
      done?: boolean;
      generations?: Array<{ img?: string; model?: string; censored?: boolean }>;
    };

    if (!finalData.done || !finalData.generations?.length || !finalData.generations[0].img) {
      // Cancel timed-out anonymous job politely
      await fetch(`https://aihorde.net/api/v2/generate/status/${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        headers: { apikey: apiKey, 'Client-Agent': headers['Client-Agent'] },
      }).catch(() => {});
      attempts.push({
        provider: 'ai-horde-free',
        providerLabel: 'Rede gratuita comunitária (AI Horde)',
        model: 'community-sd-pool',
        ok: false,
        status: 504,
        reason: 'A fila gratuita comunitária não concluiu dentro do tempo limite desta tentativa.',
      });
      return { result: null };
    }

    const gen = finalData.generations[0];
    const usedModel = gen.model || 'community-sd-pool';
    const rawImg = gen.img!;

    let dataUrl = '';
    let mimeType = 'image/webp';
    if (/^https:\/\//i.test(rawImg)) {
      const fetched = await fetchImageAsDataUrl(rawImg, { timeoutMs: 20_000 });
      dataUrl = fetched.dataUrl;
      mimeType = fetched.mimeType;
    } else {
      // AI Horde returns base64 webp directly when r2=false
      dataUrl = `data:image/webp;base64,${rawImg}`;
    }

    attempts.push({
      provider: 'ai-horde-free',
      providerLabel: 'Rede gratuita comunitária (AI Horde)',
      model: usedModel,
      ok: true,
      status: 200,
    });

    return {
      result: {
        ok: true,
        imageUrl: dataUrl,
        mimeType,
        aspectRatio,
        width,
        height,
        provider: 'ai-horde-free',
        providerLabel: 'Rede gratuita comunitária (AI Horde)',
        model: usedModel,
        freeTier: isAnonymous,
        note: 'Gerada gratuitamente via rede aberta comunitária (GPUs voluntárias).',
        attempts,
      },
    };
  } catch (err) {
    if (jobId) {
      await fetch(`https://aihorde.net/api/v2/generate/status/${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        headers: { apikey: apiKey, 'Client-Agent': headers['Client-Agent'] },
      }).catch(() => {});
    }
    attempts.push({
      provider: 'ai-horde-free',
      providerLabel: 'Rede gratuita comunitária (AI Horde)',
      model: 'community-sd-pool',
      ok: false,
      reason: redactSecret(err instanceof Error ? err.message : String(err)),
    });
    return { result: null };
  }
}

async function tryGeminiImages(
  req: ImageGenerationRequest,
  fullPrompt: string,
  attempts: ImageAttemptRecord[],
): Promise<{ result: ImageGenerationSuccess | null; quotaExhausted?: boolean }> {
  if (!process.env.GEMINI_API_KEY) {
    attempts.push({
      provider: 'gemini-image',
      providerLabel: 'Motor em nuvem complementar',
      model: 'gemini-3.1-flash-lite-image',
      ok: false,
      status: 503,
      reason: 'Chave não configurada no servidor.',
    });
    return { result: null };
  }

  const aspectRatio: '1:1' | '16:9' = req.kind === 'icon' ? '1:1' : '16:9';
  const width = req.kind === 'icon' ? 1024 : 1344;
  const height = req.kind === 'icon' ? 1024 : 768;
  const models = ['gemini-3.1-flash-lite-image', 'gemini-nano-banana-3'] as const;

  for (const model of models) {
    try {
      const interaction = await req.ai.interactions.create({
        model,
        input: fullPrompt,
        response_format: {
          type: 'image',
          aspect_ratio: aspectRatio,
        },
        store: false,
      });

      const img = interaction.output_image;
      if (!img?.data) {
        attempts.push({
          provider: 'gemini-image',
          providerLabel: 'Motor em nuvem complementar',
          model,
          ok: false,
          status: 502,
          reason: 'O modelo não retornou bytes de imagem.',
        });
        continue;
      }

      const mimeType = normalizeMime(img.mime_type || 'image/png');
      attempts.push({
        provider: 'gemini-image',
        providerLabel: 'Motor em nuvem complementar',
        model,
        ok: true,
        status: 200,
      });

      return {
        result: {
          ok: true,
          imageUrl: `data:${mimeType};base64,${img.data}`,
          mimeType,
          aspectRatio,
          width,
          height,
          provider: 'gemini-image',
          providerLabel: 'Motor em nuvem complementar',
          model,
          freeTier: false,
          attempts,
        },
      };
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      const lower = raw.toLowerCase();
      const isQuotaOrBilling =
        lower.includes('429') ||
        lower.includes('resource_exhausted') ||
        lower.includes('quota') ||
        lower.includes('billing') ||
        lower.includes('paid');
      const isAuth =
        lower.includes('403') ||
        lower.includes('permission_denied') ||
        lower.includes('api_key_invalid');

      attempts.push({
        provider: 'gemini-image',
        providerLabel: 'Motor em nuvem complementar',
        model,
        ok: false,
        status: isQuotaOrBilling ? 429 : isAuth ? 403 : 500,
        reason: isQuotaOrBilling
          ? 'Os modelos de imagem Gemini exigem faturamento ativo ou atingiram a cota.'
          : isAuth
          ? 'Acesso negado pela API para este modelo.'
          : redactSecret(raw),
      });

      // Immediately stop trying paid Gemini image models once billing/quota/auth blocks the key.
      if (isQuotaOrBilling || isAuth) {
        return { result: null, quotaExhausted: true };
      }
    }
  }

  return { result: null };
}

export async function generateRobloxImage(
  req: ImageGenerationRequest,
): Promise<ImageGenerationResult> {
  const fullPrompt = buildFullPrompt(req.prompt, req.kind, req.style);
  const attempts: ImageAttemptRecord[] = [];
  const preference =
    (process.env.IMAGE_PROVIDER_PREFERENCE || '').trim().toLowerCase() === 'gemini'
      ? 'gemini'
      : 'free';

  let retryAfterSeconds: number | undefined;
  let freeRateLimited = false;
  let geminiQuotaExhausted = false;

  // Always prefer an explicitly configured own self-hosted image server first.
  const ownResult = await tryOwnImageServer(req, fullPrompt, attempts);
  if (ownResult) return ownResult;

  const runGemini = async (): Promise<ImageGenerationSuccess | null> => {
    const out = await tryGeminiImages(req, fullPrompt, attempts);
    if (out.quotaExhausted) geminiQuotaExhausted = true;
    return out.result;
  };

  const runFreeChain = async (): Promise<ImageGenerationSuccess | null> => {
    if (req.testDisableExternalFreeProviders) return null;

    const poll = await tryPollinations(req, fullPrompt, attempts);
    if (poll.result) return poll.result;
    if (poll.rateLimited) freeRateLimited = true;
    if (poll.retryAfterSeconds) {
      retryAfterSeconds = poll.retryAfterSeconds;
    }

    const horde = await tryAiHorde(req, fullPrompt, attempts);
    if (horde.result) return horde.result;
    if (horde.rateLimited) freeRateLimited = true;
    if (horde.retryAfterSeconds && (!retryAfterSeconds || horde.retryAfterSeconds < retryAfterSeconds)) {
      retryAfterSeconds = horde.retryAfterSeconds;
    }

    return null;
  };

  if (preference === 'gemini') {
    const g = await runGemini();
    if (g) return g;
    const f = await runFreeChain();
    if (f) return f;
  } else {
    const f = await runFreeChain();
    if (f) return f;
    // Only invoke Gemini raster image fallback when a key exists.
    if (process.env.GEMINI_API_KEY) {
      const g = await runGemini();
      if (g) return g;
    }
  }

  if (freeRateLimited || geminiQuotaExhausted) {
    const waitHint = retryAfterSeconds
      ? ` Aguarde cerca de ${retryAfterSeconds} segundos e tente novamente.`
      : ' Aguarde alguns instantes e tente novamente.';
    const extraGeminiHint = geminiQuotaExhausted
      ? ' O motor em nuvem complementar (modelos de imagem Gemini) exige chave com faturamento ativo no servidor, por isso não foi usado como fallback gratuito.'
      : '';
    return {
      ok: false,
      httpStatus: 429,
      code: geminiQuotaExhausted && !freeRateLimited ? 'QUOTA_EXCEEDED' : 'RATE_LIMITED',
      error: `Os motores gratuitos de imagem atingiram o limite temporário de taxa neste momento.${waitHint}${extraGeminiHint} Nenhuma imagem foi simulada e nenhuma cobrança é exigida dos usuários.`,
      retryAfterSeconds,
      attempts,
    };
  }

  return {
    ok: false,
    httpStatus: 503,
    code: 'PROVIDER_UNAVAILABLE',
    error:
      'Nenhum provedor real de imagem conseguiu responder agora. Tente novamente em alguns segundos ou configure OWN_IMAGE_ENDPOINT no servidor para usar um gerador próprio sem filas. Nenhuma imagem foi simulada.',
    attempts,
  };
}

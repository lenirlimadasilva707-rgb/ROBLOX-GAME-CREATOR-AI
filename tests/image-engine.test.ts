import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { GoogleGenAI } from '@google/genai';
import {
  generateRobloxImage,
  getImageProviderAvailability,
} from '../server/imageEngine.ts';

test('getImageProviderAvailability reports always-free policy and real free providers', () => {
  const prevOwn = process.env.OWN_IMAGE_ENDPOINT;
  delete process.env.OWN_IMAGE_ENDPOINT;
  try {
    const status = getImageProviderAvailability();
    assert.equal(status.alwaysFreePolicy, true);
    const poll = status.providers.find((p) => p.id === 'pollinations-free');
    const horde = status.providers.find((p) => p.id === 'ai-horde-free');
    const gemini = status.providers.find((p) => p.id === 'gemini-image');
    assert.ok(poll && poll.available && poll.freeTier);
    assert.ok(horde && horde.available && horde.freeTier);
    assert.ok(gemini && gemini.freeTier === false);
  } finally {
    if (prevOwn !== undefined) process.env.OWN_IMAGE_ENDPOINT = prevOwn;
  }
});

test('generateRobloxImage uses self-hosted OWN_IMAGE_ENDPOINT first for icon and thumbnail', async () => {
  let lastBody: { model?: string; size?: string } = {};
  const fakePngBase64 = Buffer.alloc(1500, 0x89).toString('base64');

  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/images/generations') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        lastBody = JSON.parse(body) as { model?: string; size?: string };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ b64_json: fakePngBase64 }] }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');

  const prevEndpoint = process.env.OWN_IMAGE_ENDPOINT;
  const prevModel = process.env.OWN_IMAGE_MODEL;
  process.env.OWN_IMAGE_ENDPOINT = `http://127.0.0.1:${address.port}`;
  process.env.OWN_IMAGE_MODEL = 'flux-local-test';

  try {
    const outIcon = await generateRobloxImage({
      prompt: 'Picareta azul neon brilhante para simulador de mineração',
      kind: 'icon',
      style: '3D estilizado',
      ai: {} as GoogleGenAI,
      allowLoopbackForTest: true,
      testDisableExternalFreeProviders: true,
    });
    assert.equal(outIcon.ok, true);
    if (outIcon.ok) {
      assert.equal(outIcon.provider, 'own-image-server');
      assert.equal(outIcon.freeTier, true);
      assert.equal(outIcon.aspectRatio, '1:1');
      assert.equal(outIcon.width, 768);
      assert.equal(outIcon.height, 768);
      assert.equal(lastBody.size, '768x768');
      assert.equal(lastBody.model, 'flux-local-test');
      assert.ok(outIcon.imageUrl.startsWith('data:image/png;base64,'));
    }

    const outThumb = await generateRobloxImage({
      prompt: 'Caverna de cristais azuis com minerador',
      kind: 'thumbnail',
      style: '3D estilizado',
      ai: {} as GoogleGenAI,
      allowLoopbackForTest: true,
      testDisableExternalFreeProviders: true,
    });
    assert.equal(outThumb.ok, true);
    if (outThumb.ok) {
      assert.equal(outThumb.aspectRatio, '16:9');
      assert.equal(outThumb.width, 1024);
      assert.equal(outThumb.height, 576);
    }
  } finally {
    if (prevEndpoint !== undefined) process.env.OWN_IMAGE_ENDPOINT = prevEndpoint;
    else delete process.env.OWN_IMAGE_ENDPOINT;
    if (prevModel !== undefined) process.env.OWN_IMAGE_MODEL = prevModel;
    else delete process.env.OWN_IMAGE_MODEL;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('generateRobloxImage stops immediately on Gemini billing/quota 429 and never fakes an image', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevOwn = process.env.OWN_IMAGE_ENDPOINT;
  delete process.env.OWN_IMAGE_ENDPOINT;
  process.env.GEMINI_API_KEY = 'fake-test-key-never-logged';

  let calls = 0;
  const mockAi = {
    interactions: {
      create: async () => {
        calls += 1;
        throw new Error('429 RESOURCE_EXHAUSTED: billing required for image generation');
      },
    },
  } as unknown as GoogleGenAI;

  try {
    const out = await generateRobloxImage({
      prompt: 'Ícone de espada lendária',
      kind: 'icon',
      style: '3D estilizado',
      ai: mockAi,
      testDisableExternalFreeProviders: true,
    });
    assert.equal(out.ok, false);
    if (!out.ok) {
      assert.equal(out.httpStatus, 429);
      assert.equal(out.code, 'QUOTA_EXCEEDED');
      assert.equal(calls, 1, 'Must stop immediately instead of retrying another paid Gemini image model');
      assert.match(out.error, /Nenhuma imagem foi simulada/);
      assert.ok(!out.error.includes('fake-test-key-never-logged'));
      assert.ok(!JSON.stringify(out.attempts).includes('fake-test-key-never-logged'));
    }
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    else delete process.env.GEMINI_API_KEY;
    if (prevOwn !== undefined) process.env.OWN_IMAGE_ENDPOINT = prevOwn;
  }
});

test('generateRobloxImage falls back from gemini-3.1-flash-lite-image 404 to gemini-nano-banana-3', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevOwn = process.env.OWN_IMAGE_ENDPOINT;
  delete process.env.OWN_IMAGE_ENDPOINT;
  process.env.GEMINI_API_KEY = 'test-key';

  const seenModels: string[] = [];
  const fakeData = Buffer.alloc(1200, 0x01).toString('base64');
  const mockAi = {
    interactions: {
      create: async (args: { model: string }) => {
        seenModels.push(args.model);
        if (args.model === 'gemini-3.1-flash-lite-image') {
          throw new Error('404 NOT_FOUND: model unavailable');
        }
        return {
          output_image: { data: fakeData, mime_type: 'image/png' },
        };
      },
    },
  } as unknown as GoogleGenAI;

  try {
    const out = await generateRobloxImage({
      prompt: 'Ícone de moeda dourada',
      kind: 'icon',
      style: '3D',
      ai: mockAi,
      testDisableExternalFreeProviders: true,
    });
    assert.equal(out.ok, true);
    if (out.ok) {
      assert.equal(out.model, 'gemini-nano-banana-3');
      assert.deepEqual(seenModels, ['gemini-3.1-flash-lite-image', 'gemini-nano-banana-3']);
    }
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    else delete process.env.GEMINI_API_KEY;
    if (prevOwn !== undefined) process.env.OWN_IMAGE_ENDPOINT = prevOwn;
  }
});

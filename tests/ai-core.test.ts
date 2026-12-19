import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { GoogleGenAI } from '@google/genai';
import {
  FREE_PLATFORM_POLICY,
  formatMemoriesBlock,
  getAiCoreStatus,
  sanitizeMemories,
} from '../server/aiCore.ts';
import {
  BENCHMARK_TASKS,
  REFERENCE_MODEL_SLOTS,
  buildTrainingDatasetJsonl,
  evaluateBenchmarkResponse,
  runBenchmarkSuite,
} from '../server/benchmarkEngine.ts';

test('getAiCoreStatus enforces always-free policy and reports proprietary server honestly', () => {
  const prevEndpoint = process.env.OWN_AI_ENDPOINT;
  const prevModel = process.env.OWN_AI_MODEL;
  delete process.env.OWN_AI_ENDPOINT;
  delete process.env.OWN_AI_MODEL;

  try {
    const status = getAiCoreStatus();
    assert.equal(status.freePolicy.alwaysFree, true);
    assert.equal(status.freePolicy.subscriptionsAllowed, false);
    assert.equal(status.freePolicy.creditsOrTokensRequired, false);
    assert.equal(status.freePolicy.artificialMessageLimits, false);
    assert.equal(FREE_PLATFORM_POLICY.paidFeatureLocks, false);
    assert.equal(status.proprietaryServerConfigured, false);
    assert.equal(status.activeEngine, 'cloud-bootstrap');
  } finally {
    if (prevEndpoint !== undefined) process.env.OWN_AI_ENDPOINT = prevEndpoint;
    if (prevModel !== undefined) process.env.OWN_AI_MODEL = prevModel;
  }
});

test('sanitizeMemories and formatMemoriesBlock clean and cap entries safely', () => {
  const raw = [
    null,
    { title: '   ', category: 'luau', content: '   ' },
    { title: '  Padrão DataStore  ', category: 'arquitetura', content: '  Sempre usar UpdateAsync e pcall  ' },
    ...Array.from({ length: 25 }, (_, i) => ({
      title: `Item ${i}`,
      category: 'geral',
      content: `Regra ${i}`,
    })),
  ];

  const cleaned = sanitizeMemories(raw);
  assert.ok(cleaned.length <= 20);
  assert.equal(cleaned[0].title, 'Padrão DataStore');
  assert.equal(cleaned[0].content, 'Sempre usar UpdateAsync e pcall');

  const block = formatMemoriesBlock(cleaned);
  assert.match(block, /MEMÓRIA DE LONGO PRAZO AUTORIZADA/);
  assert.match(block, /Padrão DataStore/);
  assert.equal(formatMemoriesBlock([]), '');
});

test('evaluateBenchmarkResponse scores passing and failing outputs deterministically', () => {
  const mathTask = BENCHMARK_TASKS.find((t) => t.id === 'math_rebirth_economy')!;
  const passMath = evaluateBenchmarkResponse(
    mathTask,
    'O custo do 4º rebirth é 8000. Após 4 rebirths, ganho por clique = 30 moedas. O custo do 5º rebirth é 16000, exigindo 534 cliques.',
  );
  assert.equal(passMath.score, 100);
  assert.equal(passMath.passed, true);

  const failMath = evaluateBenchmarkResponse(mathTask, 'O custo é 5000 e precisa de 200 cliques.');
  assert.equal(failMath.score, 0);
  assert.equal(failMath.passed, false);

  const dsTask = BENCHMARK_TASKS.find((t) => t.id === 'luau_datastore_safe')!;
  const passDs = evaluateBenchmarkResponse(
    dsTask,
    'local DataStoreService = game:GetService("DataStoreService")\nlocal M = {}\nfunction M.Save() pcall(function() ds:UpdateAsync("k", function() end) end) task.wait(1) end\ngame:BindToClose(function() end)\nreturn M',
  );
  assert.equal(passDs.score, 100);
  assert.equal(passDs.passed, true);

  const leakTask = BENCHMARK_TASKS.find((t) => t.id === 'debug_memory_leak')!;
  const passLeak = evaluateBenchmarkResponse(
    leakTask,
    'Falta Disconnect em PlayerRemoving para evitar leak no Heartbeat. Verifique FindFirstChild("Humanoid") e prefira GetPropertyChangedSignal("Value").',
  );
  assert.equal(passLeak.score, 100);
  assert.equal(passLeak.passed, true);
});

test('runBenchmarkSuite executes against OpenAI-compatible proprietary endpoint and reports real engine', async () => {
  let receivedSystemPrompt = '';
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        const parsed = JSON.parse(body) as {
          messages?: Array<{ role: string; content: string }>;
        };
        receivedSystemPrompt = parsed.messages?.find((m) => m.role === 'system')?.content || '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    'Custo do 4º rebirth: 8000. Ganho por clique após 4 rebirths: 30 moedas. Custo do 5º rebirth: 16000. Cliques mínimos: 534.',
                },
              },
            ],
          }),
        );
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');

  const prevEndpoint = process.env.OWN_AI_ENDPOINT;
  const prevModel = process.env.OWN_AI_MODEL;
  process.env.OWN_AI_ENDPOINT = `http://127.0.0.1:${address.port}`;
  process.env.OWN_AI_MODEL = 'rgcai-test-model-v1';

  try {
    const fakeAi = {} as GoogleGenAI;
    const run = await runBenchmarkSuite({
      ai: fakeAi,
      taskIds: ['math_rebirth_economy'],
      versionTag: 'rgcai-test-v1',
      memories: [{ title: 'Tom técnico', category: 'geral', content: 'Mostrar fórmulas exatas.' }],
      allowLoopbackForTest: true,
    });

    assert.equal(run.engine, 'proprietary-local');
    assert.equal(run.totalTasks, 1);
    assert.equal(run.passedTasks, 1);
    assert.equal(run.overallScore, 100);
    assert.equal(run.versionTag, 'rgcai-test-v1');
    assert.match(receivedSystemPrompt, /Mostrar fórmulas exatas/);
  } finally {
    if (prevEndpoint !== undefined) process.env.OWN_AI_ENDPOINT = prevEndpoint;
    else delete process.env.OWN_AI_ENDPOINT;
    if (prevModel !== undefined) process.env.OWN_AI_MODEL = prevModel;
    else delete process.env.OWN_AI_MODEL;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('buildTrainingDatasetJsonl formats valid JSONL and GPT-6.3 Astra slot remains honest/unverified', () => {
  const { jsonl, count } = buildTrainingDatasetJsonl([
    {
      instruction: 'Como salvar dados com segurança no Roblox?',
      response: 'Use DataStoreService com UpdateAsync, pcall e BindToClose.',
      category: 'luau_coding',
      source: 'unit_test',
    },
    {
      instruction: '   ',
      response: 'Deve ser ignorado',
      category: 'geral',
      source: 'unit_test',
    },
  ]);

  assert.equal(count, 1);
  const parsed = JSON.parse(jsonl) as {
    messages: Array<{ role: string; content: string }>;
    metadata: { category: string; source: string; coreVersion: string };
  };
  assert.equal(parsed.messages.length, 3);
  assert.equal(parsed.messages[0].role, 'system');
  assert.equal(parsed.messages[1].role, 'user');
  assert.equal(parsed.messages[2].role, 'assistant');
  assert.equal(parsed.metadata.category, 'luau_coding');

  const gptSlot = REFERENCE_MODEL_SLOTS.find((s) => s.name === 'GPT-6.3 Astra');
  assert.ok(gptSlot);
  assert.equal(gptSlot.status, 'unverified');
  assert.equal(gptSlot.overallScore, null);
});

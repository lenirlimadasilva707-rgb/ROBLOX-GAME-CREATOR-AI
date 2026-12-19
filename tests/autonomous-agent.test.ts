import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { GoogleGenAI } from '@google/genai';
import {
  captureRustudioScreenshot,
  connectRustudioFromJson,
  createRustudioSession,
} from '../server/rustudioMcp.ts';
import {
  cancelAutonomousRun,
  computeProgressStats,
  pauseAutonomousRun,
  resolveAutonomousApproval,
  resumeAutonomousRun,
  startAutonomousRun,
  subscribeAutonomousRun,
  type PublicAutonomousRun,
} from '../server/autonomousAgent.ts';

// 1x1 transparent PNG in base64
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

function startFullRustudioMockServer(secretToken: string) {
  const executedCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const server = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${secretToken}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `Unauthorized ${secretToken}` }));
      return;
    }
    if (req.method === 'DELETE') {
      res.writeHead(204);
      res.end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      id?: number;
      method: string;
      params?: Record<string, unknown>;
    };

    if (body.method === 'initialize') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Mcp-Session-Id': 'auto-sess-001',
      });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            protocolVersion: '2025-03-26',
            capabilities: { tools: {} },
            serverInfo: { name: 'Rustudio-Live', version: '1.2.0' },
          },
        }),
      );
      return;
    }

    if (body.method === 'notifications/initialized') {
      res.writeHead(202);
      res.end();
      return;
    }

    if (body.method === 'tools/list') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            tools: [
              {
                name: 'get_project_info',
                description: 'Retorna o nome do projeto aberto no Rustudio.',
                inputSchema: { type: 'object', properties: {} },
                annotations: { readOnlyHint: true },
              },
              {
                name: 'capture_viewport_screenshot',
                description: 'Captura screenshot PNG da tela do editor.',
                inputSchema: { type: 'object', properties: {} },
                annotations: { readOnlyHint: true },
              },
              {
                name: 'create_object',
                description: 'Cria um objeto ou pasta no Workspace.',
                inputSchema: {
                  type: 'object',
                  properties: { name: { type: 'string' }, className: { type: 'string' } },
                },
              },
              {
                name: 'run_luau',
                description: 'Executa código Luau diretamente no projeto.',
                inputSchema: { type: 'object', properties: { code: { type: 'string' } } },
                annotations: { destructiveHint: true },
              },
              {
                name: 'get_console_output',
                description: 'Lê erros e warnings do console.',
                inputSchema: { type: 'object', properties: {} },
                annotations: { readOnlyHint: true },
              },
              {
                name: 'publish_place',
                description: 'Publica o jogo na nuvem.',
                inputSchema: { type: 'object', properties: {} },
                annotations: { destructiveHint: true },
              },
            ],
          },
        }),
      );
      return;
    }

    if (body.method === 'tools/call') {
      const name = String(body.params?.name || '');
      const args = (body.params?.arguments || {}) as Record<string, unknown>;
      executedCalls.push({ name, args });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (name === 'get_project_info') {
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              content: [{ type: 'text', text: JSON.stringify({ projectName: 'Roube os Brainrots' }) }],
            },
          }),
        );
        return;
      }
      if (name === 'capture_viewport_screenshot') {
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              content: [{ type: 'image', mimeType: 'image/png', data: TINY_PNG_BASE64 }],
            },
          }),
        );
        return;
      }
      if (name === 'get_console_output') {
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: { content: [{ type: 'text', text: '0 errors, 0 warnings' }] },
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: { content: [{ type: 'text', text: `OK ${name}` }] },
        }),
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  return new Promise<{
    url: string;
    executedCalls: typeof executedCalls;
    close: () => Promise<void>;
  }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('bad addr');
      resolve({
        url: `http://127.0.0.1:${addr.port}/mcp`,
        executedCalls,
        close: () =>
          new Promise<void>((resC, rejC) => server.close((e) => (e ? rejC(e) : resC()))),
      });
    });
  });
}

function createScriptedGeminiMock(): GoogleGenAI {
  let stepCounter = 0;
  return {
    interactions: {
      create: async (req: { system_instruction?: string; input?: unknown }) => {
        const sys = String(req.system_instruction || '');
        if (sys.includes('Responda apenas JSON válido')) {
          return {
            output_text: JSON.stringify({
              title: 'Roube os Brainrots',
              visualObservation: 'Viewport inicial vazio capturado com sucesso.',
              tasks: [
                { title: 'Criando a passarela e bases', category: 'map' },
                { title: 'Implementando sistema de dinheiro e roubo', category: 'scripts' },
                { title: 'Publicando versão inicial', category: 'other' },
              ],
            }),
            steps: [],
          };
        }

        // Check if this is a follow-up after a function_result
        const hasToolResult =
          Array.isArray(req.input) &&
          req.input.some(
            (item) =>
              item &&
              typeof item === 'object' &&
              (item as { type?: string }).type === 'function_result',
          );
        if (hasToolResult) {
          return {
            output_text: 'Etapa concluída e verificada no Rustudio.',
            steps: [],
          };
        }

        stepCounter += 1;
        if (stepCounter === 1) {
          return {
            output_text: 'Criando passarela principal.',
            steps: [
              {
                type: 'function_call',
                id: 'call_map_1',
                name: 'create_object',
                arguments: { name: 'PassarelaCentral', className: 'Model' },
              },
            ],
          };
        }
        if (stepCounter === 2) {
          return {
            output_text: 'Executando script de economia.',
            steps: [
              {
                type: 'function_call',
                id: 'call_luau_2',
                name: 'run_luau',
                arguments: { code: 'print("Economy ready")' },
              },
            ],
          };
        }
        return {
          output_text: 'Solicitando publicação.',
          steps: [
            {
              type: 'function_call',
              id: 'call_pub_3',
              name: 'publish_place',
              arguments: {},
            },
          ],
        };
      },
    },
  } as unknown as GoogleGenAI;
}

test('computeProgressStats calculates exact honest percentages', () => {
  const stats = computeProgressStats([
    { id: '1', title: 'A', category: 'inspect', status: 'completed', note: '', startedAt: null, completedAt: null, toolsUsed: [] },
    { id: '2', title: 'B', category: 'map', status: 'completed', note: '', startedAt: null, completedAt: null, toolsUsed: [] },
    { id: '3', title: 'C', category: 'scripts', status: 'skipped', note: 'Recusado', startedAt: null, completedAt: null, toolsUsed: [] },
    { id: '4', title: 'D', category: 'test', status: 'pending', note: '', startedAt: null, completedAt: null, toolsUsed: [] },
  ]);
  assert.equal(stats.totalTasks, 4);
  assert.equal(stats.completedTasks, 2);
  assert.equal(stats.skippedTasks, 1);
  assert.equal(stats.remainingTasks, 1);
  assert.equal(stats.progressPercent, 50);
});

test('autonomous agent discovers capabilities, captures screenshot, executes tasks, gates publish, redacts token, and reports honestly', async () => {
  const secretToken = 'sk_live_autonomous_test_token_424242';
  const mock = await startFullRustudioMockServer(secretToken);

  try {
    const sessionToken = createRustudioSession();
    const status = await connectRustudioFromJson(
      sessionToken,
      JSON.stringify({
        mcpServers: {
          rustudio: {
            type: 'http',
            url: mock.url,
            headers: { Authorization: `Bearer ${secretToken}` },
          },
        },
      }),
      { allowLoopbackForTest: true },
    );

    assert.equal(status.connectionVerified, true);
    assert.equal(status.openProjectName, 'Roube os Brainrots');
    assert.equal(status.access.canInspectProject, true);
    assert.equal(status.access.canCaptureScreen, true);
    assert.equal(status.access.canExecuteLuau, true);
    assert.equal(status.access.canModifyWorld, true);
    assert.equal(status.access.canReadConsole, true);
    assert.equal(status.access.canPublish, true);

    // Direct screenshot capture test
    const directShot = await captureRustudioScreenshot(sessionToken, { allowLoopbackForTest: true });
    assert.equal(directShot.ok, true);
    assert.equal(directShot.image?.mimeType, 'image/png');
    assert.equal(directShot.image?.data, TINY_PNG_BASE64);

    // Start real autonomous build run
    const started = startAutonomousRun(
      {
        sessionToken,
        prompt: 'Crie um jogo de roubar Brainrots, com bases, passarela, raridades, dinheiro e loja.',
      },
      { ai: createScriptedGeminiMock(), connectOptions: { allowLoopbackForTest: true } },
    );

    const updates: PublicAutonomousRun[] = [];
    let deniedPublish = false;

    const finalSnapshot = await new Promise<PublicAutonomousRun>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Autonomous run timed out')), 8000);
      const unsub = subscribeAutonomousRun(started.runId, sessionToken, (snap) => {
        updates.push(snap);
        if (snap.status === 'awaiting_approval' && snap.pendingApproval && !deniedPublish) {
          deniedPublish = true;
          assert.equal(snap.pendingApproval.toolName, 'publish_place');
          resolveAutonomousApproval(started.runId, sessionToken, snap.pendingApproval.approvalId, 'deny');
        }
        if (snap.status === 'completed' || snap.status === 'error' || snap.status === 'cancelled') {
          clearTimeout(timeout);
          unsub?.();
          resolve(snap);
        }
      });
    });

    assert.equal(finalSnapshot.status, 'completed');
    assert.equal(finalSnapshot.title, 'Roube os Brainrots');
    assert.equal(finalSnapshot.finalReport?.headline, 'Criação finalizada!');
    assert.equal(finalSnapshot.completedTasks, 3); // observe + map + scripts
    assert.equal(finalSnapshot.skippedTasks, 1); // publish denied by user
    assert.equal(finalSnapshot.progressPercent, 75);
    assert.ok(finalSnapshot.screenshots.length >= 1);
    assert.ok(finalSnapshot.toolsUsed.includes('create_object'));
    assert.ok(finalSnapshot.toolsUsed.includes('run_luau'));
    assert.equal(mock.executedCalls.some((c) => c.name === 'publish_place'), false);

    // Secret must NEVER appear in any streamed snapshot
    assert.equal(JSON.stringify(updates).includes(secretToken), false);
    assert.ok(updates.length >= 4);

    // Quick pause/resume/cancel API sanity check on a second run
    const secondRun = startAutonomousRun(
      { sessionToken, prompt: 'Crie um obby simples.' },
      { ai: createScriptedGeminiMock(), connectOptions: { allowLoopbackForTest: true } },
    );
    pauseAutonomousRun(secondRun.runId, sessionToken);
    resumeAutonomousRun(secondRun.runId, sessionToken);
    const cancelled = cancelAutonomousRun(secondRun.runId, sessionToken);
    assert.equal(cancelled?.status, 'cancelled');
  } finally {
    await mock.close();
  }
});

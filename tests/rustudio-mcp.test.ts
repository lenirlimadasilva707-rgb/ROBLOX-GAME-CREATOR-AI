import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  buildRustudioGeminiTools,
  callRustudioTool,
  connectRustudioFromJson,
  createRustudioSession,
  disconnectAndClearRustudio,
  getRustudioSession,
  parseMcpJsonConfig,
  reconnectRustudio,
  toPublicRustudioStatus,
  validateSafeUrl,
} from '../server/rustudioMcp.ts';

function startMockMcpHttpServer(expectedToken: string) {
  const events: string[] = [];
  let deleteCount = 0;
  let activeSessionId = 'mcp-sess-test-001';

  const server = http.createServer(async (req, res) => {
    const auth = req.headers.authorization || '';

    // Simulate HTTP 402 suspended relay endpoint
    if (req.url === '/suspended') {
      res.writeHead(402, { 'Content-Type': 'text/plain' });
      res.end('DEPLOYMENT_DISABLED');
      return;
    }

    if (auth !== `Bearer ${expectedToken}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      // Intentionally echo header value to verify secret redaction
      res.end(JSON.stringify({ error: `Invalid token ${expectedToken}` }));
      return;
    }

    if (req.method === 'DELETE') {
      const sid = req.headers['mcp-session-id'];
      events.push(`DELETE:${String(sid || '')}`);
      deleteCount += 1;
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method !== 'POST') {
      res.writeHead(405);
      res.end();
      return;
    }

    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      id?: number;
      method: string;
      params?: Record<string, unknown>;
    };

    events.push(`${body.method}:${String(req.headers['mcp-session-id'] || '')}`);

    if (body.method === 'initialize') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Mcp-Session-Id': activeSessionId,
      });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            protocolVersion: '2025-03-26',
            capabilities: { tools: {} },
            serverInfo: { name: 'rustudio-test-relay', version: '0.9.1' },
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
      const cursor = typeof body.params?.cursor === 'string' ? body.params.cursor : '';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (!cursor) {
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              tools: [
                {
                  name: 'list_workspace',
                  description: 'Lista objetos do Workspace aberto (leitura segura).',
                  inputSchema: {
                    type: 'object',
                    properties: { path: { type: 'string' } },
                  },
                  annotations: { readOnlyHint: true },
                },
              ],
              nextCursor: 'page-2',
            },
          }),
        );
      } else {
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              tools: [
                {
                  name: 'run_luau',
                  description: 'Executa um script Luau no projeto aberto.',
                  inputSchema: {
                    type: 'object',
                    properties: { code: { type: 'string' } },
                    required: ['code'],
                  },
                  annotations: { destructiveHint: true },
                },
              ],
            },
          }),
        );
      }
      return;
    }

    if (body.method === 'tools/call') {
      const name = String(body.params?.name || '');
      const args = (body.params?.arguments || {}) as Record<string, unknown>;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (name === 'list_workspace') {
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(['SpawnLocation', 'MiningIsland']) }],
            },
          }),
        );
        return;
      }
      if (name === 'run_luau') {
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              content: [{ type: 'text', text: `Executed: ${String(args.code || '')}` }],
            },
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          error: { code: -32601, message: 'Tool not found' },
        }),
      );
      return;
    }

    res.writeHead(400);
    res.end();
  });

  return new Promise<{
    url: string;
    events: string[];
    getDeleteCount: () => number;
    setNextSessionId: (id: string) => void;
    close: () => Promise<void>;
  }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Unexpected address');
      resolve({
        url: `http://127.0.0.1:${addr.port}/mcp`,
        events,
        getDeleteCount: () => deleteCount,
        setNextSessionId: (id: string) => {
          activeSessionId = id;
        },
        close: () =>
          new Promise<void>((resClose, rejClose) =>
            server.close((err) => (err ? rejClose(err) : resClose())),
          ),
      });
    });
  });
}

test('parseMcpJsonConfig parses mcpServers format and rejects stdio configs', () => {
  const valid = JSON.stringify({
    mcpServers: {
      rustudio: {
        type: 'http',
        url: 'https://relay.example.com/mcp',
        headers: { Authorization: 'Bearer abc123456789' },
      },
    },
  });
  const parsed = parseMcpJsonConfig(valid);
  assert.equal(parsed.serverName, 'rustudio');
  assert.equal(parsed.declaredType, 'http');
  assert.equal(parsed.url, 'https://relay.example.com/mcp');
  assert.equal(parsed.hasAuthHeader, true);
  assert.deepEqual(parsed.headerNames, ['Authorization']);

  const alternate = JSON.stringify({
    mcpServers: {
      'meu-rustudio-cloud': {
        url: 'https://cloud.example.com/mcp',
      },
    },
  });
  const parsedAlt = parseMcpJsonConfig(alternate);
  assert.equal(parsedAlt.serverName, 'meu-rustudio-cloud');
  assert.equal(parsedAlt.declaredType, 'auto');

  assert.throws(
    () =>
      parseMcpJsonConfig(
        JSON.stringify({
          mcpServers: { rustudio: { command: 'rustudio', args: ['mcp'] } },
        }),
      ),
    /stdio/i,
  );
  assert.throws(() => parseMcpJsonConfig('{invalid json'), /JSON inválido/i);
});

test('validateSafeUrl enforces HTTPS and blocks SSRF/local/credential URLs', async () => {
  await assert.rejects(() => validateSafeUrl('http://example.com/mcp'), /HTTPS/i);
  await assert.rejects(() => validateSafeUrl('https://localhost:3000/mcp'), /localhost/i);
  await assert.rejects(() => validateSafeUrl('https://127.0.0.1/mcp'), /bloqueados/i);
  await assert.rejects(() => validateSafeUrl('https://192.168.1.10/mcp'), /bloqueados/i);
  await assert.rejects(() => validateSafeUrl('https://10.0.0.5/mcp'), /bloqueados/i);
  await assert.rejects(() => validateSafeUrl('https://169.254.169.254/latest'), /bloqueados/i);
  await assert.rejects(
    () => validateSafeUrl('https://user:pass@example.com/mcp'),
    /usuário ou senha/i,
  );
});

test('full Streamable HTTP MCP lifecycle: connect, paginate tools, call, approve, redact, disconnect, reconnect', async () => {
  const secretToken = 'sk_super_secret_rustudio_token_987654';
  const mock = await startMockMcpHttpServer(secretToken);

  try {
    const sessionToken = createRustudioSession();
    const configJson = JSON.stringify({
      mcpServers: {
        rustudio: {
          type: 'http',
          url: mock.url,
          headers: {
            Authorization: `Bearer ${secretToken}`,
          },
        },
      },
    });

    // 1. Connect over real HTTP with allowLoopbackForTest strictly in test harness
    const status = await connectRustudioFromJson(sessionToken, configJson, {
      allowLoopbackForTest: true,
    });
    assert.equal(status.connected, true);
    assert.equal(status.transport, 'streamable-http');
    assert.equal(status.protocolVersion, '2025-03-26');
    assert.equal(status.remoteServerName, 'rustudio-test-relay');
    assert.equal(status.tools.length, 2);
    assert.deepEqual(
      status.tools.map((t) => t.name),
      ['list_workspace', 'run_luau'],
    );
    assert.equal(status.tools[0].isImportant, false);
    assert.equal(status.tools[1].isImportant, true);

    // Ensure session header flowed correctly
    assert.ok(mock.events.includes('notifications/initialized:mcp-sess-test-001'));
    assert.ok(mock.events.includes('tools/list:mcp-sess-test-001'));

    // Ensure secret token is NEVER present in public status or logs
    const serializedStatus = JSON.stringify(status);
    assert.equal(serializedStatus.includes(secretToken), false);

    // Verify Gemini tool declarations reflect discovered tools
    const geminiTools = buildRustudioGeminiTools(sessionToken);
    assert.equal(geminiTools.declarations.length, 2);

    // 2. Execute real non-destructive read tool
    const readOut = await callRustudioTool(sessionToken, 'list_workspace', {}, false, {
      allowLoopbackForTest: true,
    });
    assert.equal(readOut.ok, true);
    assert.ok(JSON.stringify(readOut.result).includes('MiningIsland'));

    // 3. Verify important tool requires explicit approval first
    const unapproved = await callRustudioTool(
      sessionToken,
      'run_luau',
      { code: 'print("hi")' },
      false,
      { allowLoopbackForTest: true },
    );
    assert.equal(unapproved.ok, false);
    assert.equal(unapproved.requiresApproval, true);

    const approved = await callRustudioTool(
      sessionToken,
      'run_luau',
      { code: 'print("hi")' },
      true,
      { allowLoopbackForTest: true },
    );
    assert.equal(approved.ok, true);
    const approvedContent = (approved.result as { content?: Array<{ text?: string }> })?.content;
    assert.equal(approvedContent?.[0]?.text, 'Executed: print("hi")');

    // 4. Disconnect sends DELETE and wipes credentials from backend memory
    const afterDisconnect = await disconnectAndClearRustudio(sessionToken, {
      allowLoopbackForTest: true,
    });
    assert.equal(afterDisconnect.connected, false);
    assert.equal(afterDisconnect.status, 'disconnected');
    assert.equal(afterDisconnect.tools.length, 0);
    assert.equal(mock.getDeleteCount(), 1);
    assert.ok(mock.events.includes('DELETE:mcp-sess-test-001'));

    await assert.rejects(
      () => reconnectRustudio(sessionToken, { allowLoopbackForTest: true }),
      /Cole o JSON MCP novamente/i,
    );

    // 5. Reconnect cleanly with a new JSON paste
    mock.setNextSessionId('mcp-sess-test-002');
    const reconnected = await connectRustudioFromJson(sessionToken, configJson, {
      allowLoopbackForTest: true,
    });
    assert.equal(reconnected.connected, true);
    assert.equal(reconnected.tools.length, 2);
    assert.ok(mock.events.includes('tools/list:mcp-sess-test-002'));

    // 6. Verify error handling (401 redacts token & 402 reports suspended relay honestly)
    const badToken = 'wrong_secret_token_zzzzzz';
    const badStatus = await connectRustudioFromJson(
      sessionToken,
      JSON.stringify({
        mcpServers: {
          rustudio: {
            type: 'http',
            url: mock.url,
            headers: { Authorization: `Bearer ${badToken}` },
          },
        },
      }),
      { allowLoopbackForTest: true },
    );
    assert.equal(badStatus.status, 'error');
    assert.match(badStatus.lastError, /401/);
    assert.equal(JSON.stringify(badStatus).includes(badToken), false);
    assert.equal(JSON.stringify(badStatus).includes(secretToken), false);

    const suspendedUrl = mock.url.replace(/\/mcp$/, '/suspended');
    const suspendedStatus = await connectRustudioFromJson(
      sessionToken,
      JSON.stringify({
        mcpServers: {
          rustudio: {
            type: 'http',
            url: suspendedUrl,
          },
        },
      }),
      { allowLoopbackForTest: true },
    );
    assert.equal(suspendedStatus.status, 'error');
    assert.match(suspendedStatus.lastError, /402/);

    // Verify stored public projection never leaks headers
    const stored = getRustudioSession(sessionToken);
    assert.ok(stored);
    const pub = toPublicRustudioStatus(stored);
    assert.equal('headers' in pub, false);
  } finally {
    await mock.close();
  }
});

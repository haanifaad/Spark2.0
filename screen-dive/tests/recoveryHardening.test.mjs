import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const distRoot = process.env.SCREENDIVE_DIST_ELECTRON
  ? path.resolve(process.env.SCREENDIVE_DIST_ELECTRON)
  : path.resolve(import.meta.dirname, '..', 'dist-electron');

const {
  PARENT_BRIDGE_PROTOCOL_VERSION,
  ParentBridge,
  validateBridgeRequest,
} = require(path.join(distRoot, 'electron', 'parentBridge.js'));
const { resolveValidatedCoords } = require(path.join(distRoot, 'electron', 'coords.js'));
const { EngineClient, redactEngineLog } = require(path.join(distRoot, 'electron', 'engineClient.js'));
const { AiService } = require(path.join(distRoot, 'electron', 'aiService.js'));

const PRIMARY_MON = {
  index: 0,
  deviceName: '\\\\.\\DISPLAY1',
  primary: true,
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workingArea: { x: 0, y: 0, width: 1920, height: 1040 },
  logicalBounds: { x: 0, y: 0, width: 1920, height: 1080 },
  dpiX: 96,
  dpiY: 96,
  dpiScale: 1,
};

const LEFT_NEG_MON = {
  index: 1,
  deviceName: '\\\\.\\DISPLAY2',
  primary: false,
  bounds: { x: -1920, y: 0, width: 1920, height: 1080 },
  workingArea: { x: -1920, y: 0, width: 1920, height: 1040 },
  logicalBounds: { x: -1920, y: 0, width: 1920, height: 1080 },
  dpiX: 120,
  dpiY: 120,
  dpiScale: 1.25,
};

test('ParentBridge enforces protocolVersion, instanceId, validation, and structured error codes', async () => {
  assert.equal(PARENT_BRIDGE_PROTOCOL_VERSION, 1);

  const sent = [];
  const bridge = new ParentBridge({
    enabled: true,
    instanceId: 'inst-abc',
    sendFn: (payload) => sent.push(payload),
  });

  // Handler not ready returns STARTUP_ERROR
  await bridge.handleIncomingMessage({ id: 1, cmd: 'ping', protocolVersion: 1, instanceId: 'inst-abc' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].ok, false);
  assert.equal(sent[0].errorCode, 'STARTUP_ERROR');
  assert.equal(sent[0].protocolVersion, 1);
  assert.equal(sent[0].instanceId, 'inst-abc');

  bridge.setHandler(async (cmd, params) => {
    if (cmd === 'echo') return { got: params.v };
    const err = new Error('bad monitor');
    err.code = 'MONITOR_ERROR';
    throw err;
  });

  // Valid request
  await bridge.handleIncomingMessage({
    id: 2,
    cmd: 'echo',
    params: { v: 'ok' },
    protocolVersion: 1,
    instanceId: 'inst-abc',
  });
  assert.equal(sent[1].ok, true);
  assert.deepEqual(sent[1].data, { got: 'ok' });
  assert.equal(sent[1].id, 2);

  // Unsupported protocol version
  await bridge.handleIncomingMessage({
    id: 3,
    cmd: 'echo',
    protocolVersion: 99,
    instanceId: 'inst-abc',
  });
  assert.equal(sent[2].ok, false);
  assert.equal(sent[2].errorCode, 'PROTOCOL_ERROR');
  assert.equal(sent[2].id, 3);

  // Stale/mismatched instanceId
  await bridge.handleIncomingMessage({
    id: 4,
    cmd: 'echo',
    protocolVersion: 1,
    instanceId: 'inst-old',
  });
  assert.equal(sent[3].ok, false);
  assert.equal(sent[3].errorCode, 'PROTOCOL_ERROR');
  assert.equal(sent[3].id, 4);

  // Missing protocolVersion or missing instanceId must be rejected (no silent bypass)
  await bridge.handleIncomingMessage({
    id: 40,
    cmd: 'echo',
    instanceId: 'inst-abc',
  });
  assert.equal(sent[sent.length - 1].ok, false);
  assert.equal(sent[sent.length - 1].errorCode, 'PROTOCOL_ERROR');

  await bridge.handleIncomingMessage({
    id: 41,
    cmd: 'echo',
    protocolVersion: 1,
  });
  assert.equal(sent[sent.length - 1].ok, false);
  assert.equal(sent[sent.length - 1].errorCode, 'PROTOCOL_ERROR');

  // Structured error propagation
  await bridge.handleIncomingMessage({ id: 5, cmd: 'fail', protocolVersion: 1, instanceId: 'inst-abc' });
  assert.equal(sent[sent.length - 1].ok, false);
  assert.equal(sent[sent.length - 1].errorCode, 'MONITOR_ERROR');

  // Malformed payloads
  assert.equal(validateBridgeRequest(null, 'inst-abc').ok, false);
  assert.equal(validateBridgeRequest({ id: 'bad', cmd: 'x' }, 'inst-abc').ok, false);
  assert.equal(validateBridgeRequest({ id: 1, cmd: '' }, 'inst-abc').ok, false);
  assert.equal(validateBridgeRequest({ id: 1, cmd: 'x', params: 'not-obj' }, 'inst-abc').ok, false);

  // Event envelope stamps version and instanceId
  bridge.emit('state', { ready: true });
  assert.equal(sent[sent.length - 1].protocolVersion, 1);
  assert.equal(sent[sent.length - 1].instanceId, 'inst-abc');
  assert.equal(sent[sent.length - 1].event, 'state');
});

test('resolveValidatedCoords rejects NaN, Infinity, -Infinity, out-of-bounds, and handles negative monitor origins & DPI', () => {
  // Valid normalized
  assert.deepEqual(resolveValidatedCoords({ xNorm: 0, yNorm: 0 }, PRIMARY_MON), { x: 0, y: 0 });
  assert.deepEqual(resolveValidatedCoords({ xNorm: 1000, yNorm: 1000 }, PRIMARY_MON), { x: 1919, y: 1079 });

  // Valid physical
  assert.deepEqual(resolveValidatedCoords({ x: 500, y: 300 }, PRIMARY_MON), { x: 500, y: 300 });

  // Default center when neither pair provided
  assert.deepEqual(resolveValidatedCoords({}, PRIMARY_MON), { x: 960, y: 540 });

  // Negative desktop origin monitor (left monitor)
  assert.deepEqual(resolveValidatedCoords({ xNorm: 0, yNorm: 0 }, LEFT_NEG_MON), { x: -1920, y: 0 });
  assert.deepEqual(resolveValidatedCoords({ xNorm: 500, yNorm: 500 }, LEFT_NEG_MON), { x: -960, y: 540 });
  assert.deepEqual(resolveValidatedCoords({ x: -100, y: 200 }, LEFT_NEG_MON), { x: -100, y: 200 });

  // NaN / Infinity / -Infinity must be rejected
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 'abc', null]) {
    assert.throws(() => resolveValidatedCoords({ xNorm: bad, yNorm: 500 }, PRIMARY_MON));
    assert.throws(() => resolveValidatedCoords({ xNorm: 500, yNorm: bad }, PRIMARY_MON));
    assert.throws(() => resolveValidatedCoords({ x: bad, y: 100 }, PRIMARY_MON));
    assert.throws(() => resolveValidatedCoords({ x: 100, y: bad }, PRIMARY_MON));
  }

  // Out-of-range normalized & out-of-bounds physical
  assert.throws(() => resolveValidatedCoords({ xNorm: -1, yNorm: 500 }, PRIMARY_MON));
  assert.throws(() => resolveValidatedCoords({ xNorm: 1001, yNorm: 500 }, PRIMARY_MON));
  assert.throws(() => resolveValidatedCoords({ x: -1, y: 0 }, PRIMARY_MON));
  assert.throws(() => resolveValidatedCoords({ x: 1920, y: 0 }, PRIMARY_MON));
  assert.throws(() => resolveValidatedCoords({ x: 100, y: 1080 }, PRIMARY_MON));

  // Half-specified pair
  assert.throws(() => resolveValidatedCoords({ x: 100 }, PRIMARY_MON));
  assert.throws(() => resolveValidatedCoords({ yNorm: 500 }, PRIMARY_MON));

  // Missing or invalid monitor
  assert.throws(() => resolveValidatedCoords({ x: 100, y: 100 }, null));
  assert.throws(() =>
    resolveValidatedCoords({ x: 100, y: 100 }, { ...PRIMARY_MON, dpiScale: Number.NaN }),
  );
  assert.throws(() =>
    resolveValidatedCoords({ x: 100, y: 100 }, { ...PRIMARY_MON, bounds: { x: 0, y: 0, width: 0, height: 1080 } }),
  );
});

test('EngineClient redacts secrets and handles missing binary & repeated stop cleanly', async () => {
  const redacted = redactEngineLog('key=AIzaSyDummySecretValue1234567890123 Bearer tok_abc123 sk-1234567890abcdef1234');
  assert.equal(redacted.includes('AIzaSy'), false);
  assert.equal(redacted.includes('tok_abc123'), false);
  assert.equal(redacted.includes('sk-1234567890abcdef1234'), false);

  const client = new EngineClient(process.cwd(), {
    exePath: path.join(process.cwd(), 'does-not-exist-native.exe'),
  });
  await assert.rejects(
    () => client.start(),
    (err) => err && err.code === 'NATIVE_ENGINE_ERROR',
  );
  assert.equal(client.getStatus().running, false);
  // Idempotent stop when never started
  await client.stop();
  await client.stop();
});

test('AiService.testProvider validates endpoint, credentials, models, and vision capability honestly', async () => {
  const ai = new AiService();

  // Invalid URL
  const badUrl = await ai.testProvider({
    provider: 'ollama',
    model: 'qwen3:4b',
    baseUrl: 'ftp://invalid',
    apiKey: '',
    supportsVision: true,
    temperature: 0.2,
  });
  assert.equal(badUrl.ok, false);
  assert.equal(badUrl.errorCode, 'PROVIDER_ERROR');

  // Missing API key
  const noKey = await ai.testProvider({
    provider: 'gemini',
    model: 'gemini-3.1-flash-lite',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKey: '',
    supportsVision: true,
    temperature: 0.2,
  });
  assert.equal(noKey.ok, false);
  assert.equal(noKey.errorCode, 'PROVIDER_ERROR');

  // Local mock server covering Ollama vision vs text-only, OpenAI-compat modalities, 401, 429
  let mode = 'ollama-vision';
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (mode === '401') {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: { message: 'Unauthorized' } }));
      return;
    }
    if (mode === '429') {
      res.statusCode = 429;
      res.end(JSON.stringify({ error: { message: 'Rate limited' } }));
      return;
    }
    if (req.url === '/api/tags') {
      res.end(JSON.stringify({ models: [{ name: 'llava:latest' }, { name: 'qwen3:4b' }] }));
      return;
    }
    if (req.url === '/api/show') {
      const caps = mode === 'ollama-vision' ? ['completion', 'vision'] : ['completion'];
      res.end(JSON.stringify({ capabilities: caps }));
      return;
    }
    if (req.url === '/v1/models') {
      res.end(
        JSON.stringify({
          data: [
            { id: 'vision-model', architecture: { input_modalities: ['text', 'image'] } },
            { id: 'text-model', architecture: { input_modalities: ['text'] } },
          ],
        }),
      );
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    mode = 'ollama-vision';
    const okOl = await ai.testProvider({
      provider: 'ollama',
      model: 'llava:latest',
      baseUrl: base,
      apiKey: '',
      supportsVision: true,
      temperature: 0.2,
    });
    assert.equal(okOl.ok, true);
    assert.equal(okOl.supportsVision, true);
    assert.equal(okOl.visionStatus, 'verified');
    assert.equal(typeof okOl.latencyMs, 'number');

    mode = 'ollama-text';
    const textOl = await ai.testProvider({
      provider: 'ollama',
      model: 'qwen3:4b',
      baseUrl: base,
      apiKey: '',
      supportsVision: true,
      temperature: 0.2,
    });
    assert.equal(textOl.ok, false);
    assert.equal(textOl.errorCode, 'VISION_UNAVAILABLE');
    assert.equal(textOl.visionStatus, 'text_only');

    mode = 'ollama-missing';
    const missingOl = await ai.testProvider({
      provider: 'ollama',
      model: 'nonexistent:99b',
      baseUrl: base,
      apiKey: '',
      supportsVision: true,
      temperature: 0.2,
    });
    assert.equal(missingOl.ok, false);
    assert.equal(missingOl.errorCode, 'PROVIDER_ERROR');

    mode = 'openai-ok';
    const okOa = await ai.testProvider({
      provider: 'openrouter',
      model: 'vision-model',
      baseUrl: `${base}/v1`,
      apiKey: 'test-key',
      supportsVision: true,
      temperature: 0.2,
    });
    assert.equal(okOa.ok, true);
    assert.equal(okOa.visionStatus, 'verified');

    const textOa = await ai.testProvider({
      provider: 'openrouter',
      model: 'text-model',
      baseUrl: `${base}/v1`,
      apiKey: 'test-key',
      supportsVision: true,
      temperature: 0.2,
    });
    assert.equal(textOa.ok, false);
    assert.equal(textOa.errorCode, 'VISION_UNAVAILABLE');

    mode = '401';
    const authErr = await ai.testProvider({
      provider: 'openai',
      model: 'gpt-4o-mini',
      baseUrl: `${base}/v1`,
      apiKey: 'bad',
      supportsVision: true,
      temperature: 0.2,
    });
    assert.equal(authErr.ok, false);
    assert.equal(authErr.errorCode, 'PROVIDER_ERROR');
    assert.match(authErr.error || '', /401/);

    mode = '429';
    const rateErr = await ai.testProvider({
      provider: 'openai',
      model: 'gpt-4o-mini',
      baseUrl: `${base}/v1`,
      apiKey: 'bad',
      supportsVision: true,
      temperature: 0.2,
    });
    assert.equal(rateErr.ok, false);
    assert.equal(rateErr.errorCode, 'PROVIDER_ERROR');
    assert.match(rateErr.error || '', /429/);

    // Verify echoed secrets in provider error bodies are redacted
    const secretServer = http.createServer((_req, res) => {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: { message: 'Rejected key AIzaSySecretKeyLeakTest1234567890123456 on ?key=mysecretvalue' },
        }),
      );
    });
    await new Promise((resolve) => secretServer.listen(0, '127.0.0.1', resolve));
    try {
      const sAddr = secretServer.address();
      const leakTest = await ai.testProvider({
        provider: 'openai',
        model: 'gpt-4o-mini',
        baseUrl: `http://127.0.0.1:${sAddr.port}/v1`,
        apiKey: 'test-key',
        supportsVision: true,
        temperature: 0.2,
      });
      assert.equal(leakTest.ok, false);
      assert.equal((leakTest.error || '').includes('AIzaSySecretKeyLeakTest'), false);
      assert.equal((leakTest.error || '').includes('mysecretvalue'), false);
    } finally {
      await new Promise((resolve) => secretServer.close(resolve));
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

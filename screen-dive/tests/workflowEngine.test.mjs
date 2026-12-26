import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const distRoot = process.env.SCREENDIVE_DIST_ELECTRON
  ? path.resolve(process.env.SCREENDIVE_DIST_ELECTRON)
  : path.resolve(import.meta.dirname, '..', 'dist-electron');

const { WorkflowEngine } = require(path.join(distRoot, 'electron', 'workflowEngine.js'));
const { DEFAULT_PERMISSIONS, SecurityManager } = require(
  path.join(distRoot, 'electron', 'securityManager.js'),
);

function makeHost(overrides = {}) {
  const calls = [];
  const logs = [];
  const annotations = [];
  const security = overrides.security ?? new SecurityManager(DEFAULT_PERMISSIONS);

  const engine = {
    async call(method, params) {
      calls.push({ method, params });
      if (overrides.onCall) return overrides.onCall(method, params);
      if (method === 'get_active_window') {
        return {
          hwnd: '1',
          title: 'Workspace',
          processName: 'code.exe',
          pid: process.pid + 900,
          bounds: { x: 0, y: 0, width: 1280, height: 720 },
          isPasswordFocused: false,
        };
      }
      if (method === 'ocr_screen') return { fullText: 'Ready to export', lines: [] };
      return {};
    },
  };

  return {
    calls,
    logs,
    annotations,
    host: {
      engine,
      security,
      getMonitorIndex: () => 0,
      getMode: () => overrides.mode ?? 'automate',
      captureAndSave: async (label) => {
        calls.push({ method: 'captureAndSave', params: { label } });
      },
      pushAnnotations: (items) => annotations.push(...items),
      recordEvent: () => {},
      emitLog: (entry) => logs.push(entry),
    },
  };
}

function makeWorkflow(steps, variables = {}) {
  return {
    id: 'wf-1',
    name: 'Test Workflow',
    description: '',
    steps,
    variables,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

test('runs steps with variable interpolation including hotkey arrays', async () => {
  const wfEngine = new WorkflowEngine();
  const ctx = makeHost();
  const wf = makeWorkflow(
    [
      { id: 's1', type: 'set_variable', label: 'Set text', params: { key: 'msg', value: 'Hello Spark' }, onError: 'stop', retries: 0 },
      { id: 's2', type: 'type', label: 'Type message', params: { text: '{{msg}}' }, onError: 'stop', retries: 0 },
      { id: 's3', type: 'hotkey', label: 'Save', params: { keys: ['{{mod}}', 's'] }, onError: 'stop', retries: 0 },
    ],
    { mod: 'ctrl' },
  );

  const res = await wfEngine.run(wf, ctx.host);
  assert.equal(res.status, 'success');
  assert.deepEqual(
    ctx.calls.find((c) => c.method === 'key_type')?.params,
    { text: 'Hello Spark' },
  );
  assert.deepEqual(
    ctx.calls.find((c) => c.method === 'key_hotkey')?.params,
    { keys: ['ctrl', 's'] },
  );
});

test('dry run executes zero engine calls', async () => {
  const wfEngine = new WorkflowEngine();
  const ctx = makeHost();
  const wf = makeWorkflow([
    { id: 's1', type: 'click', label: 'Click', params: { x: 10, y: 20 }, onError: 'stop', retries: 0 },
  ]);

  const res = await wfEngine.run(wf, ctx.host, true);
  assert.equal(res.status, 'dry_run');
  assert.equal(ctx.calls.length, 0);
  assert.equal(res.logs[0].status, 'dry_run');
});

test('false condition skips only the immediately following step and disabled steps are skipped', async () => {
  const wfEngine = new WorkflowEngine();
  const ctx = makeHost();
  const wf = makeWorkflow([
    { id: 's0', type: 'notify', label: 'Disabled', params: { message: 'nope' }, disabled: true, onError: 'stop', retries: 0 },
    { id: 's1', type: 'if_text_visible', label: 'Check missing text', params: { text: 'NONEXISTENT' }, onError: 'stop', retries: 0 },
    { id: 's2', type: 'type', label: 'Should skip', params: { text: 'skip me' }, onError: 'stop', retries: 0 },
    { id: 's3', type: 'type', label: 'Should run', params: { text: 'run me' }, onError: 'stop', retries: 0 },
  ]);

  const res = await wfEngine.run(wf, ctx.host);
  assert.equal(res.status, 'success');
  const typed = ctx.calls.filter((c) => c.method === 'key_type').map((c) => c.params.text);
  assert.deepEqual(typed, ['run me']);
});

test('blocks control steps in observe mode and on emergency stop', async () => {
  const wfEngine = new WorkflowEngine();
  const obsCtx = makeHost({ mode: 'observe' });
  const wf = makeWorkflow([
    { id: 's1', type: 'launch_app', label: 'Open app', params: { path: 'notepad.exe' }, onError: 'stop', retries: 0 },
  ]);

  const obsRes = await wfEngine.run(wf, obsCtx.host);
  assert.equal(obsRes.status, 'failed');
  assert.match(obsRes.logs.at(-1).detail, /Observe mode/i);

  const security = new SecurityManager(DEFAULT_PERMISSIONS);
  security.triggerEmergencyStop('unit_test');
  const stopCtx = makeHost({ security });
  const stopRes = await wfEngine.run(wf, stopCtx.host);
  assert.equal(stopRes.status, 'aborted');
});

test('handles onError skip and rejects concurrent runs', async () => {
  const wfEngine = new WorkflowEngine();
  const ctx = makeHost({
    onCall: async (method) => {
      if (method === 'get_active_window') {
        return { hwnd: '1', title: 'App', processName: 'code.exe', pid: process.pid + 1, bounds: { x: 0, y: 0, width: 100, height: 100 } };
      }
      if (method === 'launch_app') throw new Error('boom');
      return {};
    },
  });

  const wf = makeWorkflow([
    { id: 's1', type: 'launch_app', label: 'Fail softly', params: { path: 'missing' }, onError: 'skip', retries: 0 },
    { id: 's2', type: 'set_variable', label: 'Continue', params: { key: 'ok', value: 'yes' }, onError: 'stop', retries: 0 },
  ]);
  const res = await wfEngine.run(wf, ctx.host);
  assert.equal(res.status, 'success');

  // Re-entrancy guard check: start a slow workflow and attempt a second concurrent run.
  const slowWf = makeWorkflow([
    { id: 'w1', type: 'wait', label: 'Wait', params: { ms: 200 }, onError: 'stop', retries: 0 },
  ]);
  const first = wfEngine.run(slowWf, ctx.host);
  await assert.rejects(() => wfEngine.run(slowWf, ctx.host), /already running/i);
  assert.equal((await first).status, 'success');
});

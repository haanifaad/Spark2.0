import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const distRoot = process.env.SCREENDIVE_DIST_ELECTRON
  ? path.resolve(process.env.SCREENDIVE_DIST_ELECTRON)
  : path.resolve(import.meta.dirname, '..', 'dist-electron');

const { InstantCommandEngine } = require(path.join(distRoot, 'electron', 'instantCommands.js'));
const { DEFAULT_PERMISSIONS, SecurityManager } = require(
  path.join(distRoot, 'electron', 'securityManager.js'),
);

function makeHost(overrides = {}) {
  const calls = [];
  const annotations = [];
  const events = [];
  let numbers = [];
  let shutter = false;
  let stoppedWith = null;
  let mode = overrides.mode ?? 'control';

  const security = overrides.security ?? new SecurityManager(DEFAULT_PERMISSIONS);
  const engine = {
    async call(method, params) {
      calls.push({ method, params });
      if (method === 'get_cursor') return { x: 100, y: 200 };
      if (method === 'uia_actionable') return { controls: overrides.uiaControls ?? [] };
      if (method === 'uia_invoke') return { invoked: overrides.invokeResult ?? true };
      return {};
    },
  };

  const host = {
    engine,
    security,
    getMode: () => mode,
    setMode: (next) => {
      mode = next;
    },
    getMonitorIndex: () => 0,
    getActiveWindow: async () =>
      overrides.activeWindow ?? {
        hwnd: '1',
        title: 'Editor',
        processName: 'code.exe',
        pid: process.pid + 500,
        bounds: { x: 0, y: 0, width: 1200, height: 800 },
        isPasswordFocused: false,
      },
    pushAnnotations: (items, replace) => {
      if (replace) annotations.length = 0;
      annotations.push(...items);
    },
    clearAnnotations: () => {
      annotations.length = 0;
    },
    setNumbers: (items) => {
      numbers = [...items];
    },
    getNumbers: () => numbers,
    clearNumbers: () => {
      numbers = [];
    },
    captureScreenshot: async () => {},
    setPrivacyShutter: (on) => {
      shutter = on;
    },
    isPrivacyShutter: () => shutter,
    triggerStop: (src) => {
      stoppedWith = src;
    },
    recordEvent: (action, detail) => {
      events.push({ action, detail });
    },
    getScreenBounds: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
  };

  return {
    host,
    calls,
    annotations,
    events,
    getShutter: () => shutter,
    getStoppedWith: () => stoppedWith,
    getNumbers: () => numbers,
  };
}

test('ignores empty, multiline, and multi-clause compound instructions', async () => {
  const ic = new InstantCommandEngine();
  const { host } = makeHost();

  assert.equal((await ic.tryHandle('', host)).matched, false);
  assert.equal((await ic.tryHandle('line one\nline two', host)).matched, false);
  assert.equal((await ic.tryHandle('open Chrome and search for weather', host)).matched, false);
  assert.equal((await ic.tryHandle('click Save then close window', host)).matched, false);
});

test('handles stop, clear, and privacy shutter commands', async () => {
  const ic = new InstantCommandEngine();
  const ctx = makeHost();

  const stopRes = await ic.tryHandle('Please emergency stop!', ctx.host);
  assert.equal(stopRes.matched, true);
  assert.equal(stopRes.handled, true);
  assert.equal(ctx.getStoppedWith(), 'instant_command');

  const shutterOn = await ic.tryHandle('privacy shutter on', ctx.host);
  assert.equal(shutterOn.handled, true);
  assert.equal(ctx.getShutter(), true);

  const shutterToggle = await ic.tryHandle('toggle privacy shutter', ctx.host);
  assert.equal(shutterToggle.handled, true);
  assert.equal(ctx.getShutter(), false);

  await ic.tryHandle('label Hello', ctx.host);
  assert.equal(ctx.annotations.length, 1);
  const clearRes = await ic.tryHandle('clear overlay', ctx.host);
  assert.equal(clearRes.handled, true);
  assert.equal(ctx.annotations.length, 0);
});

test('overlay drawing primitives work in observe mode without input calls', async () => {
  const ic = new InstantCommandEngine();
  const ctx = makeHost({ mode: 'observe' });

  const boxRes = await ic.tryHandle('box 10 20 300 120 Target', ctx.host);
  assert.equal(boxRes.handled, true);
  assert.equal(ctx.annotations.at(-1).kind, 'box');
  assert.equal(ctx.annotations.at(-1).label, 'Target');

  const arrowRes = await ic.tryHandle('arrow 0 0 to 100 100 Next', ctx.host);
  assert.equal(arrowRes.handled, true);
  assert.equal(ctx.annotations.at(-1).kind, 'arrow');

  assert.equal(
    ctx.calls.some((c) => c.method === 'mouse_click' || c.method === 'key_type'),
    false,
  );
});

test('show numbers and click number obey security policy and support background UIA invoke', async () => {
  const ic = new InstantCommandEngine();
  const controls = [
    {
      number: 1,
      name: 'Submit',
      controlType: 'Button',
      targetId: 't-1',
      bounds: { x: 40, y: 50, width: 100, height: 32 },
      canBackgroundInvoke: true,
    },
  ];

  // Observe mode allows showing numbers but blocks clicking them.
  const obsCtx = makeHost({ mode: 'observe', uiaControls: controls });
  const shown = await ic.tryHandle('show numbers', obsCtx.host);
  assert.equal(shown.handled, true);
  assert.equal(obsCtx.getNumbers().length, 1);

  const blockedClick = await ic.tryHandle('click 1', obsCtx.host);
  assert.equal(blockedClick.matched, true);
  assert.equal(blockedClick.handled, false);
  assert.match(blockedClick.error, /Observe mode/i);

  // Control mode invokes #1 via background UIA without moving the cursor.
  const ctrlCtx = makeHost({ mode: 'control', uiaControls: controls, invokeResult: true });
  await ic.tryHandle('show numbers', ctrlCtx.host);
  const okClick = await ic.tryHandle('click one', ctrlCtx.host);
  assert.equal(okClick.handled, true);
  assert.equal(ctrlCtx.calls.some((c) => c.method === 'uia_invoke'), true);
  assert.equal(ctrlCtx.calls.some((c) => c.method === 'mouse_click'), false);

  // Missing number reports failure cleanly.
  await ic.tryHandle('show numbers', ctrlCtx.host);
  const missing = await ic.tryHandle('click 9', ctrlCtx.host);
  assert.equal(missing.matched, true);
  assert.equal(missing.handled, false);
  assert.match(missing.error, /#9/);
});

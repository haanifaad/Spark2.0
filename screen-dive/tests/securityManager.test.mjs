import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const distRoot = process.env.SCREENDIVE_DIST_ELECTRON
  ? path.resolve(process.env.SCREENDIVE_DIST_ELECTRON)
  : path.resolve(import.meta.dirname, '..', 'dist-electron');

const { DEFAULT_PERMISSIONS, SecurityManager } = require(
  path.join(distRoot, 'electron', 'securityManager.js'),
);

function makeWindow(overrides = {}) {
  return {
    hwnd: '100',
    title: 'Untitled - Notepad',
    processName: 'notepad.exe',
    pid: process.pid + 1000,
    bounds: { x: 0, y: 0, width: 800, height: 600 },
    isPasswordFocused: false,
    ...overrides,
  };
}

test('sparkBridgeEnabled is always forced false on init and update', () => {
  const sm = new SecurityManager({ ...DEFAULT_PERMISSIONS, sparkBridgeEnabled: true });
  assert.equal(sm.getPermissions().sparkBridgeEnabled, false);
  const updated = sm.updatePermissions({ sparkBridgeEnabled: true });
  assert.equal(updated.sparkBridgeEnabled, false);
});

test('emergency stop blocks input control and reset restores it', () => {
  const sm = new SecurityManager(DEFAULT_PERMISSIONS);
  const win = makeWindow();
  assert.equal(sm.canControlInput('control', win, 'click').allowed, true);

  sm.triggerEmergencyStop('unit_test');
  assert.equal(sm.isEmergencyStopped(), true);
  const blocked = sm.canControlInput('control', win, 'click');
  assert.equal(blocked.allowed, false);
  assert.match(blocked.reason, /Emergency Stop/i);

  sm.resetEmergencyStop();
  assert.equal(sm.isEmergencyStopped(), false);
  assert.equal(sm.canControlInput('control', win, 'click').allowed, true);
});

test('observe mode is strictly read-only', () => {
  const sm = new SecurityManager(DEFAULT_PERMISSIONS);
  const result = sm.canControlInput('observe', makeWindow(), 'mouse_click');
  assert.equal(result.allowed, false);
  assert.match(result.reason, /Observe mode/i);
});

test('sensitive windows, blocked apps, and password fields are protected', () => {
  const sm = new SecurityManager(DEFAULT_PERMISSIONS);

  assert.equal(sm.isWindowSensitive(makeWindow({ processName: 'KeePass.exe' })).sensitive, true);
  assert.equal(sm.isWindowSensitive(makeWindow({ title: 'My Bank Checkout' })).sensitive, true);
  assert.equal(sm.isWindowSensitive(makeWindow({ isPasswordFocused: true })).sensitive, true);
  assert.equal(sm.isWindowSensitive(makeWindow()).sensitive, false);

  // Own PID is exempt even if title matches a keyword; spoofed title on another PID is blocked.
  assert.equal(
    sm.isWindowSensitive(makeWindow({ pid: process.pid, title: 'Screen Dive Password Settings' })).sensitive,
    false,
  );
  assert.equal(
    sm.isWindowSensitive(makeWindow({ pid: process.pid + 42, title: 'Screen Dive Password Settings' })).sensitive,
    true,
  );
});

test('allowedApps and allowedMonitors enforce allowlists', () => {
  const sm = new SecurityManager({
    ...DEFAULT_PERMISSIONS,
    allowedApps: ['code.exe'],
    allowedMonitors: [0],
  });

  assert.equal(sm.isMonitorAllowed(0).allowed, true);
  assert.equal(sm.isMonitorAllowed(1).allowed, false);
  assert.equal(sm.canCapture(1, makeWindow({ processName: 'code.exe' })).allowed, false);
  assert.equal(sm.canControlInput('control', makeWindow({ processName: 'notepad.exe' }), 'type').allowed, false);
  assert.equal(sm.canControlInput('control', makeWindow({ processName: 'code.exe' }), 'type').allowed, true);
});

test('isActionRisky honors confirmMode never, all, and matters', () => {
  const never = new SecurityManager({ ...DEFAULT_PERMISSIONS, confirmMode: 'never' });
  assert.equal(never.isActionRisky('click', 'Delete account', {}).risky, false);

  const all = new SecurityManager({ ...DEFAULT_PERMISSIONS, confirmMode: 'all' });
  assert.equal(all.isActionRisky('click', 'Open menu', {}).risky, true);

  const matters = new SecurityManager({ ...DEFAULT_PERMISSIONS, confirmMode: 'matters' });
  assert.equal(matters.isActionRisky('click', 'Open Settings', {}).risky, false);
  assert.equal(matters.isActionRisky('click', 'Delete folder', {}).risky, true);
  assert.equal(matters.isActionRisky('click', 'Confirm order', {}).risky, true);
});

test('canCallCloudAi allows ollama and loopback custom endpoints in localProcessingOnly mode', () => {
  const sm = new SecurityManager({ ...DEFAULT_PERMISSIONS, localProcessingOnly: true });

  assert.equal(sm.canCallCloudAi('ollama', 'http://localhost:11434').allowed, true);
  assert.equal(sm.canCallCloudAi('custom', 'http://127.0.0.1:1234/v1').allowed, true);
  assert.equal(sm.canCallCloudAi('custom', 'http://localhost:8080/v1').allowed, true);
  assert.equal(sm.canCallCloudAi('custom', 'http://[::1]:8080/v1').allowed, true);
  assert.equal(sm.canCallCloudAi('custom', 'https://api.example.com/v1').allowed, false);
  assert.equal(sm.canCallCloudAi('openai', 'https://api.openai.com/v1').allowed, false);
  assert.equal(sm.canCallCloudAi('gemini', 'https://generativelanguage.googleapis.com/v1beta').allowed, false);
});

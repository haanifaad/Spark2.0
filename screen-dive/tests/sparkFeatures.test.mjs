import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { scrubSensitiveText, redactOcrResult, maskBitmapRegions } = require('../dist-electron/electron/privacyRedactor.js');
const { validatePluginSteps, runDeclarativePluginAction } = require('../dist-electron/electron/pluginRunner.js');

test('Privacy redactor scrubs keys/PII and masks OCR & BGRA pixel boxes', () => {
  const dirty = 'Use sk-proj-abcdefghijklmnopqrstuvwxyz123456 or 123-45-6789 to connect';
  const cleaned = scrubSensitiveText(dirty);
  assert.equal(cleaned.hitCount, 2);
  assert.ok(!cleaned.text.includes('sk-proj-'));
  assert.ok(!cleaned.text.includes('123-45-6789'));

  const res = redactOcrResult(
    {
      available: true,
      fullText: dirty,
      lines: [
        {
          text: 'token ghp_1234567890abcdefghij12345',
          bounds: { x: 10, y: 10, width: 40, height: 12 },
          words: [],
        },
      ],
    },
    [{ id: 'z1', label: 'Vault', x: 0, y: 0, width: 8, height: 8 }],
  );
  assert.equal(res.ocr.redacted, true);
  assert.equal(res.matchedRegions.length, 2);

  const bgra = new Uint8Array(64 * 32 * 4).fill(255);
  const masked = maskBitmapRegions(bgra, 64, 32, res.matchedRegions, { x: 0, y: 0 });
  assert.equal(masked, 2);
  assert.equal(bgra[0], 0x22);
  assert.equal(bgra[3], 0xff);
});

test('Declarative plugin runner validates allowed steps and blocks unsafe steps', async () => {
  assert.throws(() => validatePluginSteps([{ type: 'eval_shell', params: {} }]), /Disallowed/);

  const notes = [];
  const outcome = await runDeclarativePluginAction(
    {
      id: 'demo',
      name: 'Demo Plugin',
      version: '1.0.0',
      description: 'Test',
      author: 'Test',
      category: 'test',
      permissions: [],
      actions: [{ id: 'hello', label: 'Hello', description: 'Notify' }],
      actionDefs: [{ id: 'hello', label: 'Hello', description: 'Notify', steps: [{ type: 'notify', params: { message: 'Hi!' } }] }],
      enabled: true,
      folder: '/tmp',
    },
    'hello',
    {
      runInstant: async () => ({ matched: false }),
      executeAction: async () => ({ ok: true }),
      notify: (msg) => notes.push(msg),
      openExternal: async () => {},
    },
  );
  assert.equal(outcome.ok, true);
  assert.deepEqual(notes, ['Hi!']);
});

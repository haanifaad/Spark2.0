import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const distRoot = process.env.SCREENDIVE_DIST_ELECTRON
  ? path.resolve(process.env.SCREENDIVE_DIST_ELECTRON)
  : path.resolve(import.meta.dirname, '..', 'dist-electron');

const { normalizeActionHttpUrl, safeOpenExternal, validateExternalHttpUrl } = require(
  path.join(distRoot, 'electron', 'safeUrl.js'),
);
const { DEFAULT_GEMINI_FALLBACK_CASCADE, getGeminiFallbackCascade } = require(
  path.join(distRoot, 'electron', 'modelConfig.js'),
);
const { ENCRYPTED_SECRET_PREFIX, isEncryptedSecret } = require(
  path.join(distRoot, 'electron', 'secretCodec.js'),
);
const { SessionStore, createDefaultSettings } = require(
  path.join(distRoot, 'electron', 'sessionStore.js'),
);

function makeFakeCodec(available = true) {
  return {
    isAvailable: () => available,
    encrypt: (plain) => Buffer.from(`ENC:${plain}`, 'utf8').toString('base64'),
    decrypt: (cipher) => {
      const decoded = Buffer.from(cipher, 'base64').toString('utf8');
      if (!decoded.startsWith('ENC:')) throw new Error('bad ciphertext');
      return decoded.slice(4);
    },
  };
}

test('validateExternalHttpUrl and safeOpenExternal allow only http/https without control chars', async () => {
  assert.equal(validateExternalHttpUrl('https://example.com/path?a=1'), 'https://example.com/path?a=1');
  assert.equal(validateExternalHttpUrl('http://localhost:3000/test'), 'http://localhost:3000/test');

  for (const unsafe of [
    '',
    'file:///C:/Windows/System32/calc.exe',
    'javascript:alert(1)',
    'data:text/html,hi',
    'ms-settings:privacy',
    'https://example.com\r\nfoo',
    'example.com',
  ]) {
    assert.throws(() => validateExternalHttpUrl(unsafe));
  }

  let opened = null;
  await safeOpenExternal('https://example.org', async (url) => {
    opened = url;
  });
  assert.equal(opened, 'https://example.org/');

  opened = null;
  await assert.rejects(() =>
    safeOpenExternal('file:///etc/passwd', async (url) => {
      opened = url;
    }),
  );
  assert.equal(opened, null);
});

test('normalizeActionHttpUrl allows bare hostnames but blocks explicit non-http schemes', () => {
  assert.equal(normalizeActionHttpUrl('youtube.com'), 'https://youtube.com/');
  assert.equal(normalizeActionHttpUrl('https://youtube.com/watch?v=1'), 'https://youtube.com/watch?v=1');
  assert.throws(() => normalizeActionHttpUrl('file:///C:/Windows/notepad.exe'));
  assert.throws(() => normalizeActionHttpUrl('javascript:alert(1)'));
  assert.throws(() => normalizeActionHttpUrl('ms-msdt:/id'));
  assert.throws(() => normalizeActionHttpUrl('https://example.com\nenter'));
});

test('SessionStore encrypts API keys on disk and auto-migrates legacy plaintext keys', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-secrets-'));
  try {
    const codec = makeFakeCodec(true);
    const store = new SessionStore(tmpDir, codec);

    const settings = createDefaultSettings();
    settings.ai.provider = 'gemini';
    settings.ai.apiKey = 'sk-live-secret-123';
    settings.providers.gemini.apiKey = 'sk-live-secret-123';
    settings.providers.openai.apiKey = 'sk-openai-456';
    store.saveSettings(settings);

    const rawOnDisk = JSON.parse(fs.readFileSync(store.settingsPath, 'utf8'));
    assert.equal(isEncryptedSecret(rawOnDisk.ai.apiKey), true);
    assert.equal(rawOnDisk.ai.apiKey.startsWith(ENCRYPTED_SECRET_PREFIX), true);
    assert.equal(rawOnDisk.ai.apiKey.includes('sk-live-secret-123'), false);
    assert.equal(isEncryptedSecret(rawOnDisk.providers.openai.apiKey), true);
    assert.equal(rawOnDisk.providers.openai.apiKey.includes('sk-openai-456'), false);

    const loaded = store.loadSettings();
    assert.equal(loaded.ai.apiKey, 'sk-live-secret-123');
    assert.equal(loaded.providers.gemini.apiKey, 'sk-live-secret-123');
    assert.equal(loaded.providers.openai.apiKey, 'sk-openai-456');

    // Legacy plaintext migration test
    rawOnDisk.providers.anthropic.apiKey = 'sk-ant-legacy';
    fs.writeFileSync(store.settingsPath, JSON.stringify(rawOnDisk, null, 2), 'utf8');
    const migrated = store.loadSettings();
    assert.equal(migrated.providers.anthropic.apiKey, 'sk-ant-legacy');

    const afterMigration = JSON.parse(fs.readFileSync(store.settingsPath, 'utf8'));
    assert.equal(isEncryptedSecret(afterMigration.providers.anthropic.apiKey), true);
    assert.equal(afterMigration.providers.anthropic.apiKey.includes('sk-ant-legacy'), false);

    // Unreadable ciphertext must not crash or erase stored encrypted bytes
    afterMigration.providers.deepseek.apiKey = `${ENCRYPTED_SECRET_PREFIX}not-valid-base64-payload`;
    fs.writeFileSync(store.settingsPath, JSON.stringify(afterMigration, null, 2), 'utf8');
    const unreadable = store.loadSettings();
    assert.equal(unreadable.providers.deepseek.apiKey, '');
    const preserved = JSON.parse(fs.readFileSync(store.settingsPath, 'utf8'));
    assert.equal(preserved.providers.deepseek.apiKey, `${ENCRYPTED_SECRET_PREFIX}not-valid-base64-payload`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('getGeminiFallbackCascade honors env overrides and deduplicates', () => {
  assert.deepEqual(getGeminiFallbackCascade(undefined), [...DEFAULT_GEMINI_FALLBACK_CASCADE]);
  assert.deepEqual(
    getGeminiFallbackCascade(' models/gemini-custom-a , gemini-custom-b, gemini-custom-a '),
    ['gemini-custom-a', 'gemini-custom-b'],
  );
  assert.deepEqual(getGeminiFallbackCascade('   '), [...DEFAULT_GEMINI_FALLBACK_CASCADE]);
});

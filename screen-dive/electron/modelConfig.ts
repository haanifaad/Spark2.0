import type { AiProviderId } from '../src/types/screendive';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const DEFAULT_PROVIDER_MODELS: Record<AiProviderId, string> = {
  ollama: 'qwen3:4b',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-7-sonnet-latest',
  gemini: DEFAULT_GEMINI_MODEL,
  openrouter: 'openai/gpt-4o-mini',
  deepseek: 'deepseek-chat',
  custom: 'local-model',
};

export const DEFAULT_BASE_URLS: Record<AiProviderId, string> = {
  ollama: 'http://localhost:11434',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  openrouter: 'https://openrouter.ai/api/v1',
  deepseek: 'https://api.deepseek.com/v1',
  custom: 'http://localhost:1234/v1',
};

export const DEPRECATED_GEMINI_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
]);

export const DEFAULT_GEMINI_FALLBACK_CASCADE: readonly string[] = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.1-flash-lite-preview',
  'gemini-flash-lite-latest',
  'gemini-3.6-flash',
  'gemini-4-hydrogen',
  'gemini-3.5-flash',
];

/**
 * Returns the Gemini fallback model cascade, honoring an optional comma-separated
 * SCREENDIVE_GEMINI_FALLBACK_MODELS environment override.
 */
export function getGeminiFallbackCascade(
  envValue: string | undefined = process.env.SCREENDIVE_GEMINI_FALLBACK_MODELS,
): string[] {
  const source = envValue && envValue.trim().length > 0
    ? envValue.split(',')
    : DEFAULT_GEMINI_FALLBACK_CASCADE;
  const seen = new Set<string>();
  const cascade: string[] = [];
  for (const item of source) {
    const clean = item.trim().replace(/^models\//, '');
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      cascade.push(clean);
    }
  }
  return cascade.length > 0 ? cascade : [...DEFAULT_GEMINI_FALLBACK_CASCADE];
}

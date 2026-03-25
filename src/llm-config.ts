export type LLMProvider = 'disabled' | 'ollama';

export interface LLMConfig {
  enabled: boolean;
  provider: LLMProvider;
  model: string;
  endpoint: string;
  timeoutMs: number;
}

export interface PublicLLMConfig {
  enabled: boolean;
  provider: LLMProvider;
  model: string;
  endpoint: string;
  timeoutMs: number;
}

export function loadLLMConfig(): LLMConfig {
  const enabled = parseBooleanEnv(process.env.LLM_ENABLED, false);
  const provider = normalizeProvider(process.env.LLM_PROVIDER);

  return {
    enabled: enabled && provider !== 'disabled',
    provider,
    model: process.env.LLM_MODEL || 'gemma3:4b-cloud',
    endpoint: normalizeEndpoint(process.env.LLM_ENDPOINT || 'http://127.0.0.1:11434'),
    timeoutMs: parseIntegerEnv(process.env.LLM_TIMEOUT_MS || process.env.LLM_TIMEOUT, 30_000),
  };
}

export function getPublicLLMConfig(config: LLMConfig): PublicLLMConfig {
  return {
    enabled: config.enabled,
    provider: config.provider,
    model: config.model,
    endpoint: config.endpoint,
    timeoutMs: config.timeoutMs,
  };
}

function normalizeProvider(value: string | undefined): LLMProvider {
  if (!value) {
    return 'ollama';
  }

  const normalizedValue = value.trim().toLowerCase();
  if (normalizedValue === 'disabled' || normalizedValue === 'none' || normalizedValue === 'off') {
    return 'disabled';
  }

  return 'ollama';
}

function normalizeEndpoint(value: string): string {
  return value.trim().replace(/\/$/, '');
}

function parseBooleanEnv(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined) {
    return defaultValue;
  }

  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function parseIntegerEnv(value: string | undefined, defaultValue: number): number {
  if (!value) {
    return defaultValue;
  }

  const parsedValue = Number.parseInt(value, 10);
  return Number.isFinite(parsedValue) && parsedValue > 0 ? parsedValue : defaultValue;
}
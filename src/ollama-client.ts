import { LLMConfig } from './llm-config';

export interface OllamaGenerateOptions {
  prompt: string;
  system?: string;
  format?: 'json';
}

export interface OllamaGenerateResult {
  response: string | null;
  error: string | null;
}

interface OllamaGenerateResponse {
  response?: string;
  error?: string;
}

export async function generateWithOllama(
  config: LLMConfig,
  options: OllamaGenerateOptions
): Promise<OllamaGenerateResult> {
  if (!config.enabled || config.provider !== 'ollama') {
    return {
      response: null,
      error: 'LLM is disabled',
    };
  }

  const abortController = new AbortController();
  const timeoutId = setTimeout(() => abortController.abort(), config.timeoutMs);

  try {
    const response = await fetch(`${config.endpoint}/api/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.model,
        prompt: options.prompt,
        system: options.system,
        stream: false,
        format: options.format,
      }),
      signal: abortController.signal,
    });

    if (!response.ok()) {
      const responseText = await response.text().catch(() => '');
      return {
        response: null,
        error: `Ollama request failed with HTTP ${response.status}${responseText ? `: ${responseText}` : ''}`,
      };
    }

    const payload = (await response.json()) as OllamaGenerateResponse;
    if (payload.error) {
      return {
        response: null,
        error: payload.error,
      };
    }

    return {
      response: payload.response ?? null,
      error: payload.response ? null : 'Ollama returned an empty response',
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      response: null,
      error: errorMessage,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
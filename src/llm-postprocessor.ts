import { LLMConfig } from './llm-config';
import { generateWithOllama } from './ollama-client';

export interface LLMSitePageSummary {
  pageUrl: string;
  title: string;
  providers: string[];
  computedFontFamilies: string[];
  declaredFontFamilies: string[];
  fontFaceFamilies: string[];
  fontAssetUrls: string[];
  requestedFontUrls: string[];
  errors: string[];
}

export interface LLMSiteAuditInput {
  website: string;
  name: string;
  sitemapSource: string;
  pageSitemapUrl: string;
  pageCount: number;
  auditedPageCount: number;
  providers: string[];
  fontFamilies: string[];
  fontAssetUrls: string[];
  pages: LLMSitePageSummary[];
}

export interface LLMAnalysis {
  summary: string;
  normalizedFamilies: string[];
  providerAssessment: string[];
  risks: string[];
  recommendations: string[];
}

export interface LLMRunResult {
  enabled: boolean;
  provider: string;
  model: string;
  endpoint: string;
  timeoutMs: number;
  status: 'disabled' | 'success' | 'error';
  error: string | null;
  analysis: LLMAnalysis | null;
  rawResponse: string | null;
}

export async function enrichSiteAuditWithLLM(
  config: LLMConfig,
  siteAudit: LLMSiteAuditInput
): Promise<LLMRunResult> {
  if (!config.enabled || config.provider === 'disabled') {
    return {
      enabled: false,
      provider: config.provider,
      model: config.model,
      endpoint: config.endpoint,
      timeoutMs: config.timeoutMs,
      status: 'disabled',
      error: null,
      analysis: null,
      rawResponse: null,
    };
  }

  const prompt = buildPrompt(siteAudit);
  const ollamaResult = await generateWithOllama(config, {
    system: buildSystemPrompt(),
    prompt,
    format: 'json',
  });

  if (!ollamaResult.response) {
    return {
      enabled: true,
      provider: config.provider,
      model: config.model,
      endpoint: config.endpoint,
      timeoutMs: config.timeoutMs,
      status: 'error',
      error: ollamaResult.error || 'Ollama returned no response',
      analysis: null,
      rawResponse: null,
    };
  }

  const parsedAnalysis = parseAnalysisResponse(ollamaResult.response);
  if (!parsedAnalysis.analysis) {
    return {
      enabled: true,
      provider: config.provider,
      model: config.model,
      endpoint: config.endpoint,
      timeoutMs: config.timeoutMs,
      status: 'error',
      error: parsedAnalysis.error,
      analysis: null,
      rawResponse: ollamaResult.response,
    };
  }

  return {
    enabled: true,
    provider: config.provider,
    model: config.model,
    endpoint: config.endpoint,
    timeoutMs: config.timeoutMs,
    status: 'success',
    error: null,
    analysis: parsedAnalysis.analysis,
    rawResponse: ollamaResult.response,
  };
}

function buildSystemPrompt(): string {
  return [
    'You analyze website font audit results.',
    'Return strict JSON only.',
    'Do not repeat the input.',
    'Focus on normalization, provider interpretation, risks, and practical recommendations.',
    'The JSON schema must be:',
    '{',
    '  "summary": string,',
    '  "normalizedFamilies": string[],',
    '  "providerAssessment": string[],',
    '  "risks": string[],',
    '  "recommendations": string[]',
    '}',
  ].join('\n');
}

function buildPrompt(siteAudit: LLMSiteAuditInput): string {
  const compactPayload = {
    website: siteAudit.website,
    name: siteAudit.name,
    pageCount: siteAudit.pageCount,
    auditedPageCount: siteAudit.auditedPageCount,
    providers: siteAudit.providers,
    fontFamilies: siteAudit.fontFamilies,
    fontAssetUrls: siteAudit.fontAssetUrls,
    pages: siteAudit.pages.map((page) => ({
      pageUrl: page.pageUrl,
      title: page.title,
      providers: page.providers,
      computedFontFamilies: page.computedFontFamilies,
      declaredFontFamilies: page.declaredFontFamilies,
      fontFaceFamilies: page.fontFaceFamilies,
      fontAssetUrls: page.fontAssetUrls,
      requestedFontUrls: page.requestedFontUrls,
      errors: page.errors,
    })),
  };

  return [
    'Analyze this font audit result for one website.',
    'Normalize noisy family names where reasonable, but do not invent fonts not present in the audit.',
    'Call out provider usage, self-hosted versus third-party patterns, consistency issues, and likely performance or governance risks.',
    'Return strict JSON that matches the requested schema.',
    '',
    JSON.stringify(compactPayload, null, 2),
  ].join('\n');
}

function parseAnalysisResponse(responseText: string): { analysis: LLMAnalysis | null; error: string | null } {
  const jsonPayload = extractJsonObject(responseText);
  if (!jsonPayload) {
    return {
      analysis: null,
      error: 'LLM response did not contain valid JSON',
    };
  }

  try {
    const parsedValue = JSON.parse(jsonPayload) as Partial<LLMAnalysis>;
    return {
      analysis: {
        summary: normalizeString(parsedValue.summary),
        normalizedFamilies: normalizeStringArray(parsedValue.normalizedFamilies),
        providerAssessment: normalizeStringArray(parsedValue.providerAssessment),
        risks: normalizeStringArray(parsedValue.risks),
        recommendations: normalizeStringArray(parsedValue.recommendations),
      },
      error: null,
    };
  } catch (error) {
    return {
      analysis: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function extractJsonObject(value: string): string {
  const trimmedValue = value.trim();
  if (trimmedValue.startsWith('{') && trimmedValue.endsWith('}')) {
    return trimmedValue;
  }

  const firstBrace = trimmedValue.indexOf('{');
  const lastBrace = trimmedValue.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return '';
  }

  return trimmedValue.slice(firstBrace, lastBrace + 1);
}

function normalizeString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return Array.from(
    new Set(
      value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    )
  );
}
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { test } from '@playwright/test';
import * as csv from 'csv-parse/sync';
import { getPublicLLMConfig, loadLLMConfig, type LLMConfig } from '../src/llm-config';
import { enrichSiteAuditWithLLM, type LLMRunResult } from '../src/llm-postprocessor';

interface CsvRecord {
  url?: string;
  URL?: string;
  website?: string;
  domain?: string;
  name?: string;
  Name?: string;
}

interface Website {
  url: string;
  name?: string;
}

interface FontHeadReference {
  tag: string;
  rel: string | null;
  href: string | null;
  src: string | null;
}

interface FontFaceRecord {
  family: string;
  sources: string[];
  weight: string;
  style: string;
  display: string;
}

interface FontFamilyWithWeights {
  family: string;
  weights: string[];
  variants: string[];  // Format: "400 normal", "400 italic", "700 normal"
}

interface PageAuditResult {
  pageUrl: string;
  title: string;
  providers: string[];
  computedFontFamilies: string[];
  computedFontFamiliesWithWeights: FontFamilyWithWeights[];
  declaredFontFamilies: string[];
  fontFaceFamilies: string[];
  systemFonts: string[];
  headFontReferences: FontHeadReference[];
  stylesheetUrls: string[];
  cssImportUrls: string[];
  fontAssetUrls: string[];
  requestedFontUrls: string[];
  fontFaceRules: FontFaceRecord[];
  errors: string[];
}

interface BrowserPageAuditData {
  title: string;
  headFontReferences: FontHeadReference[];
  stylesheetUrls: string[];
  computedFontFamilies: string[];
  computedFontFamiliesWithWeights: FontFamilyWithWeights[];
  declaredFontFamilies: string[];
  fontFaceRules: FontFaceRecord[];
  cssImportUrls: string[];
  errors: string[];
}

interface CssAnalysisResult {
  importUrls: string[];
  declaredFontFamilies: string[];
  computedFontFamilies: string[];
  fontAssetUrls: string[];
  fontFaceRules: FontFaceRecord[];
  errors: string[];
}

interface SiteAuditResult {
  website: string;
  name: string;
  sitemapSource: string;
  pageSitemapUrl: string;
  pageCount: number;
  auditedPageCount: number;
  providers: string[];
  fontFamilies: string[];
  fontFamiliesWithWeights: FontFamilyWithWeights[];
  systemFonts: string[];
  fontAssetUrls: string[];
  outputFile: string;
  llm: LLMRunResult;
}

const FONT_PROVIDER_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: 'Google Fonts', pattern: /fonts\.(googleapis|gstatic)\.com/i },
  { name: 'Adobe Fonts / Typekit', pattern: /(^|\.)typekit\.net$|use\.typekit\.net/i },
  { name: 'Bunny Fonts', pattern: /fonts\.bunny\.net/i },
  { name: 'Font Awesome', pattern: /fontawesome|use\.fontawesome\.com/i },
  { name: 'Cloudflare Fonts', pattern: /cdnjs\.cloudflare\.com/i },
];

const FONT_FILE_PATTERN = /\.(woff2?|ttf|otf|eot)(?:[?#].*)?$/i;
const FONT_CSS_URL_PATTERN = /url\(([^)]+)\)/gi;
const CSS_IMPORT_PATTERN = /@import\s+(?:url\()?['"]?([^'"\)\s;]+)['"]?\)?/gi;
const FONT_FACE_BLOCK_PATTERN = /@font-face\s*{[\s\S]*?}/gi;
const IGNORED_FONT_FAMILY_VALUES = new Set([
  // CSS generic keywords and system values
  'inherit',
  'initial',
  'unset',
  'normal',
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong',
  // Browser system keywords
  '-apple-system',
  '-apple-system-body',
  '-apple-system-headline',
  'blinkmacSystemfont',
  'blinkmac system font',
  // Other generic
  'default',
  'auto',
  'arial',
]);

test.describe('Batch Font Audit', () => {
  let websites: Website[] = [];
  let llmConfig: LLMConfig;
  const csvFile = process.env.CSV_FILE || 'websites.csv';
  const batchSize = parseInt(process.env.BATCH_SIZE || '2', 10);
  const maxPages = parseInt(process.env.MAX_PAGES || '0', 10);
  const batchOutputFile = process.env.BATCH_OUTPUT_FILE || path.join('output', 'font-audit-summary.json');

  test.beforeAll(() => {
    llmConfig = loadLLMConfig();

    if (!fs.existsSync(csvFile)) {
      throw new Error(`CSV file not found: ${csvFile}`);
    }

    const fileContent = fs.readFileSync(csvFile, 'utf-8');
    const records = csv.parse(fileContent, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    }) as CsvRecord[];

    websites = records.reduce<Website[]>((accumulator, record) => {
      const url = record.url || record.URL || record.website || record.domain;
      const name = record.name || record.Name || record.url || record.URL || record.website || record.domain;

      if (url) {
        accumulator.push({ url, name });
      }

      return accumulator;
    }, []);

    console.log(`\n📊 Loaded ${websites.length} websites from ${csvFile}`);
    console.log(`📦 Processing in batches of ${batchSize}`);
    if (maxPages > 0) {
      console.log(`📄 Limiting to ${maxPages} pages per website`);
    }
    console.log(`🤖 LLM enrichment: ${llmConfig.enabled ? `enabled (${llmConfig.provider}:${llmConfig.model})` : 'disabled'}`);
    console.log('');
  });

  test('Audit fonts for websites from CSV', async ({ page, context }) => {
    test.setTimeout(10 * 60 * 1000);

    const totalBatches = Math.ceil(websites.length / batchSize);
    const successes: SiteAuditResult[] = [];
    const failures: Array<{ website: string; name: string; error: string }> = [];

    for (let batchIndex = 0; batchIndex < totalBatches; batchIndex += 1) {
      const start = batchIndex * batchSize;
      const batch = websites.slice(start, start + batchSize);

      console.log(`\n${'='.repeat(60)}`);
      console.log(`📦 Batch ${batchIndex + 1}/${totalBatches} - Processing ${batch.length} websites`);
      console.log(`${'='.repeat(60)}\n`);

      for (const website of batch) {
        try {
          const result = await auditWebsiteFonts(page, context, website, maxPages, llmConfig);
          successes.push(result);
          console.log(`✅ ${result.name}: ${result.auditedPageCount}/${result.pageCount} pages audited, report saved to ${result.outputFile}`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          failures.push({
            website: website.url,
            name: website.name || website.url,
            error: message,
          });
          console.log(`❌ ${website.name || website.url}: ${message}`);
        }
      }

      if (batchIndex < totalBatches - 1) {
        console.log('\n⏳ Waiting before next batch...\n');
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }

    const batchSummary = {
      csvFile,
      totalWebsites: websites.length,
      batchSize,
      maxPages,
      llm: getPublicLLMConfig(llmConfig),
      successfulWebsites: successes.length,
      failedWebsites: failures.length,
      results: successes,
      failures,
    };

    await writeJson(batchOutputFile, batchSummary);

    // Generate consolidated CSV export
    const csvOutputFile = path.join('output', 'font-audit-consolidated.csv');
    await generateConsolidatedCSV(successes, csvOutputFile);

    console.log(`\n📝 Batch summary saved to ${batchOutputFile}`);
    console.log(`📊 Consolidated CSV exported to ${csvOutputFile}`);
    console.log('🌐 Open the report viewer app to browse the JSON audit output');
  });
});

async function auditWebsiteFonts(
  page: any,
  context: any,
  website: Website,
  maxPages: number,
  llmConfig: LLMConfig
): Promise<SiteAuditResult> {
  const baseUrl = stripTrailingSlash(website.url);
  const name = website.name || website.url;
  const outputFile = buildSiteOutputFilePath(baseUrl);
  const sitemapCandidates = [`${baseUrl}/sitemap.xml`, `${baseUrl}/sitemap_index.xml`];
  const sitemapResult = await fetchFirstAvailableSitemap(context, sitemapCandidates);

  if (!sitemapResult) {
    throw new Error(`Could not fetch sitemap from any of: ${sitemapCandidates.join(', ')}`);
  }

  let pageSitemapUrl = '';
  let pageSitemapContent = sitemapResult.content;

  if (isIndexSitemap(sitemapResult.content)) {
    const sitemapIndexUrls = extractSitemapIndexUrls(sitemapResult.content);
    pageSitemapUrl = findPageSitemapUrl(sitemapIndexUrls);
    if (!pageSitemapUrl) {
      throw new Error('page-sitemap.xml was not found in the sitemap index');
    }

    const fetchedPageSitemap = await fetchText(context, pageSitemapUrl);
    if (!fetchedPageSitemap) {
      throw new Error(`Could not fetch page sitemap: ${pageSitemapUrl}`);
    }

    pageSitemapContent = fetchedPageSitemap;
  } else if (isPageSitemapUrl(sitemapResult.url)) {
    pageSitemapUrl = sitemapResult.url;
  } else {
    // Accept flat sitemap.xml (e.g., Next.js sites)
    pageSitemapUrl = sitemapResult.url;
  }

  const pageUrls = extractUrlsFromSitemap(pageSitemapContent);
  const urlsToAudit = maxPages > 0 ? pageUrls.slice(0, maxPages) : pageUrls;
  const pageResults: PageAuditResult[] = [];

  for (const pageUrl of urlsToAudit) {
    console.log(`   🔎 Auditing ${pageUrl}`);
    pageResults.push(await auditPageFonts(page, context, pageUrl));
  }

  const siteProviders = uniqueSorted(pageResults.flatMap((result) => result.providers));
  const siteFamilies = normalizeFontFamilyEntries(pageResults.flatMap((result) => result.computedFontFamilies.concat(result.declaredFontFamilies, result.fontFaceFamilies)));
  const siteSystemFonts = uniqueSorted(pageResults.flatMap((result) => result.systemFonts));
  const siteFontAssets = uniqueSorted(pageResults.flatMap((result) => result.fontAssetUrls.concat(result.requestedFontUrls)));
  
  // Aggregate font families with weights from all pages
  const siteFontFamiliesWithWeights = aggregateFontWeights(pageResults);

  const llm = await enrichSiteAuditWithLLM(llmConfig, {
    website: baseUrl,
    name,
    sitemapSource: sitemapResult.url,
    pageSitemapUrl,
    pageCount: pageUrls.length,
    auditedPageCount: pageResults.length,
    providers: siteProviders,
    fontFamilies: siteFamilies,
    fontAssetUrls: siteFontAssets,
    pages: pageResults,
  });

  await writeJson(outputFile, {
    website: baseUrl,
    name,
    sitemapSource: sitemapResult.url,
    pageSitemapUrl,
    pageCount: pageUrls.length,
    auditedPageCount: pageResults.length,
    providers: siteProviders,
    fontFamilies: siteFamilies,
    fontFamiliesWithWeights: siteFontFamiliesWithWeights,
    systemFonts: siteSystemFonts,
    fontAssetUrls: siteFontAssets,
    llm,
    pages: pageResults,
  });

  return {
    website: baseUrl,
    name,
    sitemapSource: sitemapResult.url,
    pageSitemapUrl,
    pageCount: pageUrls.length,
    auditedPageCount: pageResults.length,
    providers: siteProviders,
    fontFamilies: siteFamilies,
    fontFamiliesWithWeights: siteFontFamiliesWithWeights,
    systemFonts: siteSystemFonts,
    fontAssetUrls: siteFontAssets,
    outputFile,
    llm,
  };
}

async function auditPageFonts(page: any, context: any, pageUrl: string): Promise<PageAuditResult> {
  const requestedFontUrls = new Set<string>();
  const networkErrors: string[] = [];

  const responseHandler = (response: any): void => {
    const url = response.url();
    const contentType = response.headers()['content-type'] || '';
    if (FONT_FILE_PATTERN.test(url) || /font\//i.test(contentType) || /application\/font/i.test(contentType)) {
      requestedFontUrls.add(url);
    }
  };

  const requestFailedHandler = (request: any): void => {
    const url = request.url();
    if (FONT_FILE_PATTERN.test(url)) {
      networkErrors.push(`Font request failed: ${url}`);
    }
  };

  page.on('response', responseHandler);
  page.on('requestfailed', requestFailedHandler);

  try {
    await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});

    const pageData: BrowserPageAuditData = await page.evaluate(() => {
      const ignoredFontValues = new Set([
        'inherit',
        'initial',
        'unset',
        'normal',
        'serif',
        'sans-serif',
        'monospace',
        'system-ui',
        'ui-sans-serif',
        'ui-serif',
        'ui-monospace',
        'emoji',
        'math',
        'fangsong',
      ]);
      // Keep font-family declarations intact (don't split by comma yet)
      const keepIntact = (values: Array<string | null | undefined>): string[] =>
        Array.from(new Set(values.filter((value): value is string => Boolean(value)).map((value) => value.trim()).filter(Boolean)));
      const unique = (values: Array<string | null | undefined>): string[] =>
        Array.from(new Set(values.filter((value): value is string => Boolean(value)).map((value) => value.trim()).filter(Boolean))).sort();

      const headFontReferences = Array.from(document.querySelectorAll('head link, head script')).map((element) => ({
        tag: element.tagName.toLowerCase(),
        rel: element.getAttribute('rel'),
        href: element.getAttribute('href'),
        src: element.getAttribute('src'),
      })).filter((entry) => {
        const target = `${entry.href || ''} ${entry.src || ''} ${entry.rel || ''}`.toLowerCase();
        return /font|typekit|googleapis|gstatic|adobe/i.test(target);
      });

      const stylesheetUrls = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
        .map((link) => (link as HTMLLinkElement).href)
        .filter(Boolean);

      const computedFontFamilies = keepIntact(
        Array.from(document.querySelectorAll('*')).map((element) => getComputedStyle(element).fontFamily)
      );
      
      // Collect font families with their weights and styles
      const fontFamilyWeightMap = new Map<string, Set<string>>();
      const fontFamilyVariantMap = new Map<string, Set<string>>();
      for (const element of Array.from(document.querySelectorAll('*'))) {
        const style = getComputedStyle(element);
        const fontFamily = style.fontFamily;
        const fontWeight = style.fontWeight;
        const fontStyle = style.fontStyle;
        
        if (fontFamily && fontWeight) {
          if (!fontFamilyWeightMap.has(fontFamily)) {
            fontFamilyWeightMap.set(fontFamily, new Set());
          }
          if (!fontFamilyVariantMap.has(fontFamily)) {
            fontFamilyVariantMap.set(fontFamily, new Set());
          }
          fontFamilyWeightMap.get(fontFamily)!.add(fontWeight);
          
          // Create variant string like "400 normal" or "700 italic"
          const variant = `${fontWeight} ${fontStyle || 'normal'}`;
          fontFamilyVariantMap.get(fontFamily)!.add(variant);
        }
      }
      
      const computedFontFamiliesWithWeights = Array.from(fontFamilyWeightMap.entries()).map(([family, weights]) => ({
        family,
        weights: Array.from(weights).sort((a, b) => parseInt(a) - parseInt(b)),
        variants: Array.from(fontFamilyVariantMap.get(family) || []).sort((a, b) => {
          const [weightA, styleA] = a.split(' ');
          const [weightB, styleB] = b.split(' ');
          const weightDiff = parseInt(weightA) - parseInt(weightB);
          if (weightDiff !== 0) return weightDiff;
          if (styleA === styleB) return 0;
          if (styleA === 'normal') return -1;
          if (styleB === 'normal') return 1;
          return styleA.localeCompare(styleB);
        })
      }));

      const declaredFontFamilies: string[] = [];
      const fontFaceRules: Array<{ family: string; sources: string[]; weight: string; style: string; display: string }> = [];
      const cssImportUrls: string[] = [];
      const errors: string[] = [];

      for (const styleSheet of Array.from(document.styleSheets)) {
        try {
          const rules = Array.from(styleSheet.cssRules || []);
          for (const rule of rules) {
            const cssText = rule.cssText || '';
            if ((rule as CSSImportRule).href) {
              cssImportUrls.push((rule as CSSImportRule).href);
            }

            if (rule.type === CSSRule.FONT_FACE_RULE) {
              const style = (rule as CSSFontFaceRule).style;
              const family = style.getPropertyValue('font-family').replace(/['"]/g, '').trim();
              const sourceText = style.getPropertyValue('src');
              const sources = Array.from(sourceText.matchAll(/url\(([^)]+)\)/g))
                .map((match) => match[1].replace(/['"]/g, '').trim())
                .map((source) => {
                  try {
                    return new URL(source, document.baseURI).href;
                  } catch {
                    return source;
                  }
                });
              if (family) {
                fontFaceRules.push({
                  family,
                  sources,
                  weight: style.getPropertyValue('font-weight').trim(),
                  style: style.getPropertyValue('font-style').trim(),
                  display: style.getPropertyValue('font-display').trim(),
                });
              }
            }

            const fontFamilyMatches = Array.from(cssText.matchAll(/font-family\s*:\s*([^;}{]+)/gi)).map((match) => match[1]);
            for (const match of fontFamilyMatches) {
              declaredFontFamilies.push(match.trim());
            }
          }
        } catch (error) {
          errors.push(`Could not inspect stylesheet ${styleSheet.href || '[inline]'}: ${String(error)}`);
        }
      }

      return {
        title: document.title,
        headFontReferences,
        stylesheetUrls: unique(stylesheetUrls),
        computedFontFamilies,
        computedFontFamiliesWithWeights,
        declaredFontFamilies: unique(declaredFontFamilies),
        fontFaceRules,
        cssImportUrls: unique(cssImportUrls),
        errors,
      };
    });

    const cssAnalysis = await analyzeCssResources(context, pageUrl, pageData.stylesheetUrls.concat(pageData.cssImportUrls));
    const providers = uniqueSorted(
      detectProvidersFromValues([
        ...pageData.stylesheetUrls,
        ...pageData.cssImportUrls,
        ...pageData.headFontReferences.map((entry) => entry.href || entry.src || ''),
        ...cssAnalysis.importUrls,
        ...cssAnalysis.fontAssetUrls,
        ...requestedFontUrls,
      ])
    );
    
    const allComputedFamilies = pageData.computedFontFamilies.concat(cssAnalysis.computedFontFamilies);
    const allDeclaredFamilies = pageData.declaredFontFamilies.concat(cssAnalysis.declaredFontFamilies);
    const allFontFaceFamilies = pageData.fontFaceRules.map((rule) => rule.family).concat(cssAnalysis.fontFaceRules.map((rule) => rule.family));
    
    const { customFonts: computedCustom, systemFonts: computedSystem } = separateSystemFonts(allComputedFamilies);
    const { customFonts: declaredCustom, systemFonts: declaredSystem } = separateSystemFonts(allDeclaredFamilies);
    const { customFonts: fontFaceCustom, systemFonts: fontFaceSystem } = separateSystemFonts(allFontFaceFamilies);
    
    const allSystemFonts = uniqueSorted([...computedSystem, ...declaredSystem, ...fontFaceSystem]);
    const fontAssetUrls = uniqueSorted(cssAnalysis.fontAssetUrls);

    return {
      pageUrl,
      title: pageData.title,
      providers,
      computedFontFamilies: computedCustom,
      computedFontFamiliesWithWeights: pageData.computedFontFamiliesWithWeights,
      declaredFontFamilies: declaredCustom,
      fontFaceFamilies: fontFaceCustom,
      systemFonts: allSystemFonts,
      headFontReferences: pageData.headFontReferences,
      stylesheetUrls: uniqueSorted(pageData.stylesheetUrls),
      cssImportUrls: uniqueSorted(pageData.cssImportUrls.concat(cssAnalysis.importUrls)),
      fontAssetUrls,
      requestedFontUrls: uniqueSorted(Array.from(requestedFontUrls)),
      fontFaceRules: uniqueFontFaceRules(pageData.fontFaceRules.concat(cssAnalysis.fontFaceRules)),
      errors: uniqueSorted(pageData.errors.concat(cssAnalysis.errors, networkErrors)),
    };
  } catch (error) {
    return {
      pageUrl,
      title: '',
      providers: [],
      computedFontFamilies: [],
      computedFontFamiliesWithWeights: [],
      declaredFontFamilies: [],
      fontFaceFamilies: [],
      systemFonts: [],
      headFontReferences: [],
      stylesheetUrls: [],
      cssImportUrls: [],
      fontAssetUrls: [],
      requestedFontUrls: uniqueSorted(Array.from(requestedFontUrls)),
      fontFaceRules: [],
      errors: [error instanceof Error ? error.message : String(error)],
    };
  } finally {
    page.off('response', responseHandler);
    page.off('requestfailed', requestFailedHandler);
  }
}

async function analyzeCssResources(context: any, pageUrl: string, cssUrls: string[]): Promise<CssAnalysisResult> {
  const visited = new Set<string>();
  const importUrls = new Set<string>();
  const declaredFontFamilies = new Set<string>();
  const computedFontFamilies = new Set<string>();
  const fontAssetUrls = new Set<string>();
  const fontFaceRules: FontFaceRecord[] = [];
  const errors: string[] = [];

  async function visitCssResource(cssUrl: string): Promise<void> {
    const absoluteUrl = toAbsoluteUrl(cssUrl, pageUrl);
    if (!absoluteUrl || visited.has(absoluteUrl)) {
      return;
    }

    visited.add(absoluteUrl);
    const cssText = await fetchText(context, absoluteUrl);
    if (!cssText) {
      errors.push(`Could not fetch stylesheet: ${absoluteUrl}`);
      return;
    }

    for (const importUrl of extractCssImportUrls(cssText, absoluteUrl)) {
      importUrls.add(importUrl);
      await visitCssResource(importUrl);
    }

    for (const family of extractDeclaredFontFamilies(cssText)) {
      declaredFontFamilies.add(family);
    }

    for (const fontFace of extractFontFaceRules(cssText, absoluteUrl)) {
      fontFaceRules.push(fontFace);
      for (const source of fontFace.sources) {
        if (FONT_FILE_PATTERN.test(source)) {
          fontAssetUrls.add(source);
        }
      }
    }

    for (const fontAssetUrl of extractFontAssetUrls(cssText, absoluteUrl)) {
      fontAssetUrls.add(fontAssetUrl);
    }
  }

  for (const cssUrl of cssUrls) {
    await visitCssResource(cssUrl);
  }

  return {
    importUrls: uniqueSorted(Array.from(importUrls)),
    declaredFontFamilies: uniqueSorted(Array.from(declaredFontFamilies)),
    computedFontFamilies: uniqueSorted(Array.from(computedFontFamilies)),
    fontAssetUrls: uniqueSorted(Array.from(fontAssetUrls)),
    fontFaceRules: uniqueFontFaceRules(fontFaceRules),
    errors: uniqueSorted(errors),
  };
}

function stripTrailingSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

async function fetchFirstAvailableSitemap(context: any, sitemapUrls: string[]): Promise<{ url: string; content: string } | null> {
  for (const sitemapUrl of sitemapUrls) {
    const content = await fetchText(context, sitemapUrl);
    if (content) {
      return { url: sitemapUrl, content };
    }
  }

  return null;
}

async function fetchText(context: any, url: string): Promise<string | null> {
  try {
    const response = await context.request.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      timeout: 30000,
    });

    if (!response.ok()) {
      return null;
    }

    return await response.text();
  } catch {
    return null;
  }
}

function isIndexSitemap(content: string): boolean {
  return content.includes('<sitemapindex') || content.includes('<sitemap>');
}

function isPageSitemapUrl(url: string): boolean {
  return url.toLowerCase().endsWith('/page-sitemap.xml') || url.toLowerCase().endsWith('page-sitemap.xml');
}

function findPageSitemapUrl(urls: string[]): string {
  return urls.find((url) => isPageSitemapUrl(url)) || '';
}

function extractSitemapIndexUrls(content: string): string[] {
  const urls: string[] = [];
  const sitemapRegex = /<sitemap>[\s\S]*?<loc>(.*?)<\/loc>[\s\S]*?<\/sitemap>/g;
  let match: RegExpExecArray | null;

  while ((match = sitemapRegex.exec(content)) !== null) {
    const url = match[1].trim();
    if (url) {
      urls.push(url);
    }
  }

  return urls;
}

function extractUrlsFromSitemap(content: string): string[] {
  const urls: string[] = [];
  const urlRegex = /<url>[\s\S]*?<loc>(.*?)<\/loc>[\s\S]*?<\/url>/g;
  let match: RegExpExecArray | null;

  while ((match = urlRegex.exec(content)) !== null) {
    const url = match[1].trim();
    if (url) {
      urls.push(url);
    }
  }

  return urls;
}

function extractCssImportUrls(cssText: string, baseUrl: string): string[] {
  const urls: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = CSS_IMPORT_PATTERN.exec(cssText)) !== null) {
    const absoluteUrl = toAbsoluteUrl(cleanCssValue(match[1]), baseUrl);
    if (absoluteUrl) {
      urls.push(absoluteUrl);
    }
  }

  return uniqueSorted(urls);
}

function extractDeclaredFontFamilies(cssText: string): string[] {
  const matches = Array.from(cssText.matchAll(/font-family\s*:\s*([^;}{]+)/gi));
  const families: string[] = [];
  for (const match of matches) {
    const value = match[1].trim();
    if (value) {
      families.push(value);
    }
  }
  return uniqueSorted(families);
}

function extractFontFaceRules(cssText: string, baseUrl: string): FontFaceRecord[] {
  const rules: FontFaceRecord[] = [];
  const blocks = cssText.match(FONT_FACE_BLOCK_PATTERN) || [];

  for (const block of blocks) {
    const family = cleanCssValue(extractCssProperty(block, 'font-family'));
    const src = extractCssProperty(block, 'src');
    const sources = extractUrlValues(src, baseUrl);
    rules.push({
      family,
      sources,
      weight: cleanCssValue(extractCssProperty(block, 'font-weight')),
      style: cleanCssValue(extractCssProperty(block, 'font-style')),
      display: cleanCssValue(extractCssProperty(block, 'font-display')),
    });
  }

  return uniqueFontFaceRules(rules.filter((rule) => rule.family || rule.sources.length > 0));
}

function extractFontAssetUrls(cssText: string, baseUrl: string): string[] {
  return uniqueSorted(extractUrlValues(cssText, baseUrl).filter((url) => FONT_FILE_PATTERN.test(url)));
}

function extractCssProperty(block: string, propertyName: string): string {
  const match = block.match(new RegExp(`${propertyName}\\s*:\\s*([^;}]+)`, 'i'));
  return match ? match[1].trim() : '';
}

function extractUrlValues(value: string, baseUrl: string): string[] {
  const urls: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = FONT_CSS_URL_PATTERN.exec(value)) !== null) {
    const absoluteUrl = toAbsoluteUrl(cleanCssValue(match[1]), baseUrl);
    if (absoluteUrl) {
      urls.push(absoluteUrl);
    }
  }

  return uniqueSorted(urls);
}

function toAbsoluteUrl(rawUrl: string, baseUrl: string): string {
  if (!rawUrl) {
    return '';
  }

  try {
    return new URL(rawUrl, baseUrl).href;
  } catch {
    return '';
  }
}

function cleanCssValue(value: string): string {
  return value.replace(/['"]/g, '').replace(/!important/gi, '').trim();
}

function normalizeFontFamilyEntries(values: string[]): string[] {
  return uniqueSorted(
    values.flatMap((value) =>
      value
        .split(',')
        .map((part) => cleanCssValue(part))
        .filter((part) => part && !IGNORED_FONT_FAMILY_VALUES.has(part.toLowerCase()))
    )
  );
}

function separateSystemFonts(values: string[]): { customFonts: string[]; systemFonts: string[] } {
  const customFonts: string[] = [];
  const systemFonts: string[] = [];
  
  for (const value of values) {
    if (!value) continue;
    
    // Split by comma to get font stack
    const fontStack = value.split(',').map((part) => cleanCssValue(part)).filter(Boolean);
    
    if (fontStack.length === 0) continue;
    
    // First font in the stack is the primary/custom font
    const primaryFont = fontStack[0];
    if (!IGNORED_FONT_FAMILY_VALUES.has(primaryFont.toLowerCase())) {
      customFonts.push(primaryFont);
    } else {
      systemFonts.push(primaryFont);
    }
    
    // All subsequent fonts are fallbacks
    for (let i = 1; i < fontStack.length; i++) {
      const fallbackFont = fontStack[i];
      if (fallbackFont) {
        systemFonts.push(fallbackFont);
      }
    }
  }
  
  return {
    customFonts: uniqueSorted(customFonts),
    systemFonts: uniqueSorted(systemFonts)
  };
}

function aggregateFontWeights(pageResults: PageAuditResult[]): FontFamilyWithWeights[] {
  const weightMap = new Map<string, Set<string>>();
  const variantMap = new Map<string, Set<string>>();
  
  // Aggregate weights and variants from all pages
  for (const page of pageResults) {
    for (const fontData of page.computedFontFamiliesWithWeights) {
      // Split the font family declaration to get individual fonts
      const fontStack = fontData.family.split(',').map((f) => cleanCssValue(f)).filter(Boolean);
      
      // Only track the first font (primary/custom font) with weights
      if (fontStack.length > 0) {
        const primaryFont = fontStack[0];
        if (!IGNORED_FONT_FAMILY_VALUES.has(primaryFont.toLowerCase())) {
          if (!weightMap.has(primaryFont)) {
            weightMap.set(primaryFont, new Set());
          }
          if (!variantMap.has(primaryFont)) {
            variantMap.set(primaryFont, new Set());
          }
          fontData.weights.forEach((weight) => weightMap.get(primaryFont)!.add(weight));
          fontData.variants.forEach((variant) => variantMap.get(primaryFont)!.add(variant));
        }
      }
    }
  }
  
  // Also include weights and styles from @font-face rules
  for (const page of pageResults) {
    for (const fontFace of page.fontFaceRules) {
      const family = cleanCssValue(fontFace.family);
      if (family && fontFace.weight) {
        if (!weightMap.has(family)) {
          weightMap.set(family, new Set());
        }
        if (!variantMap.has(family)) {
          variantMap.set(family, new Set());
        }
        weightMap.get(family)!.add(fontFace.weight);
        
        // Create variant from weight and style
        const style = fontFace.style || 'normal';
        const variant = `${fontFace.weight} ${style}`;
        variantMap.get(family)!.add(variant);
      }
    }
  }
  
  return Array.from(weightMap.entries())
    .map(([family, weights]) => ({
      family,
      weights: Array.from(weights).sort((a, b) => {
        const numA = parseInt(a) || 0;
        const numB = parseInt(b) || 0;
        return numA - numB;
      }),
      variants: Array.from(variantMap.get(family) || []).sort((a, b) => {
        const [weightA, styleA] = a.split(' ');
        const [weightB, styleB] = b.split(' ');
        const weightDiff = parseInt(weightA) - parseInt(weightB);
        if (weightDiff !== 0) return weightDiff;
        // Sort by style: normal before italic/oblique
        if (styleA === styleB) return 0;
        if (styleA === 'normal') return -1;
        if (styleB === 'normal') return 1;
        return styleA.localeCompare(styleB);
      })
    }))
    .sort((a, b) => a.family.localeCompare(b.family));
}

function detectProvidersFromValues(values: string[]): string[] {
  const providers = new Set<string>();

  for (const value of values) {
    if (!value) {
      continue;
    }

    for (const provider of FONT_PROVIDER_PATTERNS) {
      if (provider.pattern.test(value)) {
        providers.add(provider.name);
      }
    }

    if (FONT_FILE_PATTERN.test(value) && !Array.from(FONT_PROVIDER_PATTERNS).some((provider) => provider.pattern.test(value))) {
      providers.add('Self-hosted / custom font files');
    }
  }

  return Array.from(providers);
}

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean))).sort((left, right) => left.localeCompare(right));
}

function uniqueFontFaceRules(rules: FontFaceRecord[]): FontFaceRecord[] {
  const seen = new Set<string>();
  const uniqueRules: FontFaceRecord[] = [];

  for (const rule of rules) {
    const normalizedRule = {
      family: rule.family,
      sources: uniqueSorted(rule.sources),
      weight: rule.weight,
      style: rule.style,
      display: rule.display,
    };
    const key = JSON.stringify(normalizedRule);
    if (!seen.has(key)) {
      seen.add(key);
      uniqueRules.push(normalizedRule);
    }
  }

  return uniqueRules.sort((left, right) => left.family.localeCompare(right.family));
}

function buildSiteOutputFilePath(baseUrl: string): string {
  const hostname = new URL(baseUrl).hostname.replace(/[^a-z0-9.-]/gi, '_');
  return path.join('output', `${hostname}-font-audit.json`);
}

async function writeJson(outputFile: string, payload: unknown): Promise<void> {
  await fsPromises.mkdir(path.dirname(outputFile), { recursive: true });
  await fsPromises.writeFile(outputFile, JSON.stringify(payload, null, 2));
}

async function generateConsolidatedCSV(results: SiteAuditResult[], outputFile: string): Promise<void> {
  const rows: string[] = [];
  
  // CSV Header
  rows.push('Project Name,Project URL,Custom Font Families');
  
  // CSV Data Rows
  for (const result of results) {
    const projectName = escapeCsvValue(result.name);
    const projectUrl = escapeCsvValue(result.website);
    
    // Format fonts with weight and style variants: "Arial (400 normal, 400 italic, 700 normal)"
    const fontsWithWeights = result.fontFamiliesWithWeights
      .map(f => {
        if (f.variants && f.variants.length > 0) {
          return `${f.family} (${f.variants.join(', ')})`;
        }
        return f.family;
      })
      .join('; ');
    
    const customFonts = escapeCsvValue(fontsWithWeights);
    
    rows.push(`${projectName},${projectUrl},${customFonts}`);
  }
  
  const csvContent = rows.join('\n');
  await fsPromises.mkdir(path.dirname(outputFile), { recursive: true });
  await fsPromises.writeFile(outputFile, csvContent, 'utf-8');
}

function escapeCsvValue(value: string): string {
  if (!value) return '""';
  // Escape double quotes by doubling them and wrap in quotes if contains comma, quote, or newline
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function extractTypekitUrl(result: SiteAuditResult): string {
  // Check if Typekit/Adobe Fonts is in providers
  if (!result.providers.some(p => p.includes('Typekit') || p.includes('Adobe Fonts'))) {
    return '';
  }
  
  // Look for Typekit URL in font assets
  const typekitAsset = result.fontAssetUrls.find(url => url.includes('typekit.net') || url.includes('use.typekit.net'));
  if (typekitAsset) {
    // Extract kit ID from URL like: https://use.typekit.net/abc1234.css
    const match = typekitAsset.match(/use\.typekit\.net\/([^.\/]+)/);
    if (match) {
      return escapeCsvValue(`https://use.typekit.net/${match[1]}.css`);
    }
    return escapeCsvValue(typekitAsset);
  }
  
  return escapeCsvValue('Adobe Fonts detected (URL not found)');
}

function extractGoogleFontUrl(result: SiteAuditResult): string {
  // Check if Google Fonts is in providers
  if (!result.providers.some(p => p.includes('Google Fonts'))) {
    return '';
  }
  
  // Look for Google Fonts URL in font assets
  const googleFontAsset = result.fontAssetUrls.find(url => 
    url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com')
  );
  
  if (googleFontAsset && googleFontAsset.includes('fonts.googleapis.com')) {
    return escapeCsvValue(googleFontAsset);
  }
  
  // Try to construct Google Fonts URL from font families if asset URL not found
  if (result.fontFamilies.length > 0) {
    const families = result.fontFamilies
      .filter(f => !IGNORED_FONT_FAMILY_VALUES.has(f.toLowerCase()))
      .map(f => f.replace(/\s+/g, '+'))
      .slice(0, 5); // Limit to first 5 fonts
    
    if (families.length > 0) {
      return escapeCsvValue(`https://fonts.googleapis.com/css?family=${families.join('|')}`);
    }
  }
  
  return escapeCsvValue('Google Fonts detected (URL not found)');
}
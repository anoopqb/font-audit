import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { test } from '@playwright/test';
import * as csv from 'csv-parse/sync';

/**
 * Batch processor for checking multiple websites' page sitemaps.
 * Reads from a CSV file, finds page-sitemap.xml, and writes JSON output per site.
 */

interface Website {
  url: string;
  name?: string;
}

interface WebsiteResult {
  website: string;
  name: string;
  sitemapSource: string;
  pageSitemapUrl: string;
  urlCount: number;
  outputFile: string;
}

test.describe('Batch Sitemap Checker', () => {
  let websites: Website[] = [];
  const csvFile = process.env.CSV_FILE || 'websites.csv';
  const batchSize = parseInt(process.env.BATCH_SIZE || '3');
  const batchOutputFile = process.env.BATCH_OUTPUT_FILE || path.join('output', 'batch-summary.json');

  test.beforeAll(() => {
    if (!fs.existsSync(csvFile)) {
      console.error(`❌ CSV file not found: ${csvFile}`);
      process.exit(1);
    }

    const fileContent = fs.readFileSync(csvFile, 'utf-8');
    const records = csv.parse(fileContent, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });

    websites = records.map((record: any) => ({
      url: record.url || record.URL || record.website,
      name: record.name || record.Name || record.url,
    })).filter((website: Website) => Boolean(website.url));

    console.log(`\n📊 Loaded ${websites.length} websites from ${csvFile}`);
    console.log(`📦 Processing in batches of ${batchSize}\n`);
  });

  test('Check sitemaps in batches', async ({ context }) => {
    const totalBatches = Math.ceil(websites.length / batchSize);
    const successes: WebsiteResult[] = [];
    const failures: Array<{ website: string; name: string; error: string }> = [];

    for (let batchNum = 0; batchNum < totalBatches; batchNum++) {
      const start = batchNum * batchSize;
      const end = Math.min(start + batchSize, websites.length);
      const batch = websites.slice(start, end);

      console.log(`\n${'='.repeat(60)}`);
      console.log(`📦 Batch ${batchNum + 1}/${totalBatches} - Processing ${batch.length} websites`);
      console.log(`${'='.repeat(60)}\n`);

      // Process batch in parallel
      const batchPromises = batch.map((site) =>
        processSitemap(context, site)
      );

      const results = await Promise.allSettled(batchPromises);

      results.forEach((result, index) => {
        const site = batch[index];
        if (result.status === 'fulfilled') {
          successes.push(result.value);
          console.log(`✅ ${site.name}: ${result.value.urlCount} URLs saved to ${result.value.outputFile}`);
        } else {
          const errorMessage = result.reason instanceof Error ? result.reason.message : String(result.reason);
          failures.push({
            website: site.url,
            name: site.name || site.url,
            error: errorMessage,
          });
          console.log(`❌ ${site.name}: Failed - ${errorMessage}`);
        }
      });

      if (batchNum < totalBatches - 1) {
        console.log('\n⏳ Waiting before next batch...\n');
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }

    await writeBatchSummary(batchOutputFile, {
      csvFile,
      totalWebsites: websites.length,
      batchSize,
      successfulWebsites: successes.length,
      failedWebsites: failures.length,
      results: successes,
      failures,
    });

    console.log(`\n📝 Batch summary saved to ${batchOutputFile}`);
  });
});

/**
 * Process a single website's page sitemap
 */
async function processSitemap(
  context: any,
  website: Website
): Promise<WebsiteResult> {
  const baseUrl = stripTrailingSlash(website.url);
  const name = website.name || website.url;
  const outputFile = buildOutputFilePath(baseUrl);

  try {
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

      const fetchedPageSitemap = await fetchSitemap(context, pageSitemapUrl);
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

    const urls = extractUrlsFromSitemap(pageSitemapContent);

    await writeUrlsToJson(outputFile, {
      website: baseUrl,
      sitemapSource: sitemapResult.url,
      pageSitemapUrl,
      urlCount: urls.length,
      urls,
    });

    return {
      website: baseUrl,
      name,
      sitemapSource: sitemapResult.url,
      pageSitemapUrl,
      urlCount: urls.length,
      outputFile,
    };
  } catch (error) {
    throw new Error((error as Error).message);
  }
}

function stripTrailingSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

async function fetchFirstAvailableSitemap(
  context: any,
  sitemapUrls: string[]
): Promise<{ url: string; content: string } | null> {
  for (const sitemapUrl of sitemapUrls) {
    const sitemapContent = await fetchSitemap(context, sitemapUrl);
    if (sitemapContent) {
      return { url: sitemapUrl, content: sitemapContent };
    }
  }

  return null;
}

/**
 * Fetch sitemap content
 */
async function fetchSitemap(context: any, url: string): Promise<string | null> {
  try {
    const response = await context.request.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });

    if (response.status() === 200) {
      return await response.text();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Check if sitemap is an index file
 */
function isIndexSitemap(content: string): boolean {
  return content.includes('<sitemapindex') || (content.includes('<sitemap>') && content.includes('<loc>'));
}

function isPageSitemapUrl(url: string): boolean {
  return url.toLowerCase().endsWith('/page-sitemap.xml') || url.toLowerCase().endsWith('page-sitemap.xml');
}

function findPageSitemapUrl(urls: string[]): string {
  return urls.find((url) => isPageSitemapUrl(url)) || '';
}

/**
 * Extract sitemap URLs from index file
 */
function extractSitemapIndexUrls(content: string): string[] {
  const urls: string[] = [];
  const sitemapRegex = /<sitemap>[\s\S]*?<loc>(.*?)<\/loc>[\s\S]*?<\/sitemap>/g;
  let match;

  while ((match = sitemapRegex.exec(content)) !== null) {
    const url = match[1].trim();
    if (url) {
      urls.push(url);
    }
  }

  return urls;
}

/**
 * Extract URLs from sitemap
 */
function extractUrlsFromSitemap(content: string): string[] {
  const urls: string[] = [];
  const urlRegex = /<url>[\s\S]*?<loc>(.*?)<\/loc>[\s\S]*?<\/url>/g;
  let match;

  while ((match = urlRegex.exec(content)) !== null) {
    const url = match[1].trim();
    if (url) {
      urls.push(url);
    }
  }

  return urls;
}

function buildOutputFilePath(baseUrl: string): string {
  const hostname = new URL(baseUrl).hostname.replace(/[^a-z0-9.-]/gi, '_');
  return path.join('output', `${hostname}-page-sitemap.json`);
}

async function writeUrlsToJson(
  outputFile: string,
  payload: {
    website: string;
    sitemapSource: string;
    pageSitemapUrl: string;
    urlCount: number;
    urls: string[];
  }
): Promise<void> {
  await fsPromises.mkdir(path.dirname(outputFile), { recursive: true });
  await fsPromises.writeFile(outputFile, JSON.stringify(payload, null, 2));
}

async function writeBatchSummary(
  outputFile: string,
  payload: {
    csvFile: string;
    totalWebsites: number;
    batchSize: number;
    successfulWebsites: number;
    failedWebsites: number;
    results: WebsiteResult[];
    failures: Array<{ website: string; name: string; error: string }>;
  }
): Promise<void> {
  await fsPromises.mkdir(path.dirname(outputFile), { recursive: true });
  await fsPromises.writeFile(outputFile, JSON.stringify(payload, null, 2));
}

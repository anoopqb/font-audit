import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from '@playwright/test';

/**
 * Script to find page-sitemap.xml from a sitemap index and save its URLs to JSON.
 */
test('Check page sitemap and save URLs to JSON', async ({ context }) => {
  const baseUrl = process.env.WEBSITE_URL || 'https://example.com';
  const outputFile = process.env.OUTPUT_FILE || buildOutputFilePath(baseUrl);

  console.log(`\n🔍 Checking sitemap for: ${baseUrl}\n`);

  const sitemapCandidates = [`${stripTrailingSlash(baseUrl)}/sitemap.xml`, `${stripTrailingSlash(baseUrl)}/sitemap_index.xml`];
  const sitemapResult = await fetchFirstAvailableSitemap(context, sitemapCandidates);

  if (!sitemapResult) {
    throw new Error(`Could not fetch sitemap from any of: ${sitemapCandidates.join(', ')}`);
  }

  console.log(`📄 Using sitemap source: ${sitemapResult.url}`);

  let pageSitemapUrl = '';
  let pageSitemapContent = sitemapResult.content;

  if (isIndexSitemap(sitemapResult.content)) {
    console.log('📑 Detected sitemap index file');

    const sitemapIndexUrls = extractSitemapIndexUrls(sitemapResult.content);
    pageSitemapUrl = findPageSitemapUrl(sitemapIndexUrls);

    if (!pageSitemapUrl) {
      throw new Error('page-sitemap.xml was not found in the sitemap index');
    }

    console.log(`📄 Fetching page sitemap: ${pageSitemapUrl}`);
    const fetchedPageSitemap = await fetchSitemap(context, pageSitemapUrl);

    if (!fetchedPageSitemap) {
      throw new Error(`Could not fetch page sitemap: ${pageSitemapUrl}`);
    }

    pageSitemapContent = fetchedPageSitemap;
  } else if (isPageSitemapUrl(sitemapResult.url)) {
    pageSitemapUrl = sitemapResult.url;
  } else {
    // Accept flat sitemap.xml (e.g., Next.js sites)
    console.log('📄 Detected flat sitemap (not an index)');
    pageSitemapUrl = sitemapResult.url;
  }

  const urls = extractUrlsFromSitemap(pageSitemapContent);

  await writeUrlsToJson(outputFile, {
    website: stripTrailingSlash(baseUrl),
    sitemapSource: sitemapResult.url,
    pageSitemapUrl,
    urlCount: urls.length,
    urls,
  });

  console.log(`✅ Saved ${urls.length} URLs to ${outputFile}\n`);
  urls.forEach((url, index) => {
    console.log(`${index + 1}. ${url}`);
  });
});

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
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    if (response.status() === 200) {
      return await response.text();
    } else {
      console.log(`   ⚠️  HTTP ${response.status()}`);
      return null;
    }
  } catch (error) {
    console.log(`   ⚠️  Error fetching sitemap: ${(error as Error).message}`);
    return null;
  }
}

/**
 * Check if sitemap is an index file
 */
function isIndexSitemap(content: string): boolean {
  return content.includes('<sitemapindex') || content.includes('<sitemap>');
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
  
  // Match <sitemap><loc>...</loc></sitemap>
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
  
  // Match <url><loc>...</loc></url>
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
  await fs.mkdir(path.dirname(outputFile), { recursive: true });
  await fs.writeFile(outputFile, JSON.stringify(payload, null, 2));
}

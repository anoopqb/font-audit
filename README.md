# Font Check

Font Check is a Playwright-based toolkit for discovering page sitemaps, exporting URLs, auditing font usage across live websites, and browsing the resulting JSON reports in a local viewer app.

## What this repo does

- Resolves `page-sitemap.xml` from `sitemap.xml` or `sitemap_index.xml`
- Exports page URLs to JSON for one site or many sites from CSV
- Audits live pages for font providers, families, assets, and `@font-face` usage
- Optionally enriches deterministic audit output with an Ollama-hosted LLM
- Serves a small report app for browsing the generated JSON files

## Requirements

- Node.js
- pnpm
- Playwright browser binaries

Setup:

```bash
pnpm install
pnpm exec playwright install
```

## Scripts

Defined in [package.json](/var/www/html/font-check/package.json):

- `pnpm run check-sitemap` - export a single site's page sitemap to JSON
- `pnpm run batch-check` - export page sitemaps for many sites from CSV
- `pnpm run font-audit` - audit font usage for sites from CSV
- `pnpm run report-app` - serve the local JSON report viewer

## Input CSV

Batch commands read websites from a CSV such as [websites.csv](/var/www/html/font-check/websites.csv).

Accepted source columns:

- `url`
- `URL`
- `website`
- `domain`

Accepted label columns:

- `name`
- `Name`

Example:

```csv
url,name
https://www.ozmanoma.com,Oz Manoma
https://www.citymarketato.com,City Market at O
```

## Typical workflow

1. Prepare a CSV of sites.
2. Run `pnpm run batch-check` if you need fresh page sitemap exports.
3. Run `pnpm run font-audit` to produce site-level and batch-level audit JSON.
4. Run `pnpm run report-app` and open the viewer in a browser.

All generated artifacts are written to `output/`, which is intentionally ignored by git.

## Single-site sitemap export

Export URLs from one site's page sitemap:

```bash
WEBSITE_URL=https://www.ozmanoma.com pnpm run check-sitemap
```

Override the output file:

```bash
WEBSITE_URL=https://www.ozmanoma.com OUTPUT_FILE=output/ozma-pages.json pnpm run check-sitemap
```

Behavior:

1. Tries `sitemap.xml`
2. Falls back to `sitemap_index.xml`
3. Resolves `page-sitemap.xml`
4. Extracts page URLs
5. Writes `output/<hostname>-page-sitemap.json`

## Batch sitemap export

Export page sitemaps for many sites from CSV:

```bash
pnpm run batch-check
```

Common options:

```bash
CSV_FILE=websites.csv BATCH_SIZE=3 pnpm run batch-check
CSV_FILE=custom-sites.csv BATCH_OUTPUT_FILE=output/sitemap-batch.json pnpm run batch-check
```

Outputs:

- `output/<hostname>-page-sitemap.json`
- `output/batch-summary.json`

## Font audit

Audit pages listed in each resolved page sitemap:

```bash
pnpm run font-audit
```

Common options:

```bash
CSV_FILE=websites.csv BATCH_SIZE=2 pnpm run font-audit
CSV_FILE=websites.csv BATCH_SIZE=1 MAX_PAGES=1 pnpm run font-audit
CSV_FILE=websites.csv BATCH_OUTPUT_FILE=output/font-audit-summary.json pnpm run font-audit
```

The audit inspects:

- font-related links and scripts in the page head
- stylesheet URLs
- CSS `@import` rules
- CSS `@font-face` rules
- declared `font-family` values
- computed font families in the rendered page
- discovered font asset URLs such as `.woff`, `.woff2`, `.ttf`, `.otf`, `.eot`
- network-requested font files

Provider detection includes:

- Google Fonts
- Adobe Fonts / Typekit
- Bunny Fonts
- Font Awesome
- Cloudflare-hosted font assets
- self-hosted font files inferred from asset requests and CSS

Outputs:

- `output/<hostname>-font-audit.json`
- `output/font-audit-summary.json`

Each per-site JSON includes website metadata, sitemap details, page counts, providers, font families, font assets, page-level findings, and optional LLM enrichment.

## Report app

Serve the local viewer:

```bash
pnpm run report-app
```

Default URL:

```bash
http://127.0.0.1:4173
```

Optional port override:

```bash
REPORT_PORT=4300 pnpm run report-app
```

The report app reads:

- `output/font-audit-summary.json`
- `output/<hostname>-font-audit.json`

If those files do not exist yet, run a font audit first.

## Optional Ollama enrichment

LLM enrichment is additive. It does not replace the deterministic extraction logic.

Supported environment variables:

- `LLM_ENABLED`
- `LLM_PROVIDER`
- `LLM_MODEL`
- `LLM_ENDPOINT`
- `LLM_TIMEOUT_MS`
- `LLM_TIMEOUT`

Defaults are defined in [src/llm-config.ts](/var/www/html/font-check/src/llm-config.ts).

Run with enrichment enabled:

```bash
LLM_ENABLED=true \
LLM_PROVIDER=ollama \
LLM_MODEL=gemma3:4b-cloud \
LLM_ENDPOINT=http://127.0.0.1:11434 \
MAX_PAGES=1 \
pnpm run font-audit
```

## Repository layout

- [tests](/var/www/html/font-check/tests) - Playwright-based sitemap and font-audit runners
- [src](/var/www/html/font-check/src) - LLM configuration and post-processing helpers
- [report-app](/var/www/html/font-check/report-app) - local JSON viewer UI and server
- [output](/var/www/html/font-check/output) - generated audit artifacts at runtime

## Notes

- The tooling audits live website responses; it does not inspect remote server filesystems directly.
- `output/`, Playwright reports, and test result folders are generated runtime artifacts and should not be committed.
- Cross-origin stylesheets can block direct CSS rule inspection in the browser. The audit records those cases under page errors and still inspects accessible assets and imports where possible.

## Main Files

- [tests/check-sitemap.spec.ts](/var/www/html/font-check/tests/check-sitemap.spec.ts)
- [tests/batch-check-sitemap.spec.ts](/var/www/html/font-check/tests/batch-check-sitemap.spec.ts)
- [tests/batch-font-audit.spec.ts](/var/www/html/font-check/tests/batch-font-audit.spec.ts)
- [src/llm-config.ts](/var/www/html/font-check/src/llm-config.ts)
- [src/ollama-client.ts](/var/www/html/font-check/src/ollama-client.ts)
- [src/llm-postprocessor.ts](/var/www/html/font-check/src/llm-postprocessor.ts)
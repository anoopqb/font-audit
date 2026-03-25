# Font Check

Playwright-based utilities for:

- finding `page-sitemap.xml` from `sitemap.xml` or `sitemap_index.xml`
- exporting page sitemap URLs to JSON
- auditing font usage across pages listed in a website's page sitemap
- optionally enriching the font audit with an Ollama-hosted LLM
- browsing the JSON output in a report viewer app

## Requirements

- Node.js
- pnpm
- Playwright browsers installed

Install dependencies:

```bash
pnpm install
pnpm exec playwright install
```

## Project Scripts

Defined in [package.json](/var/www/html/font-check/package.json):

- `pnpm run check-sitemap`
- `pnpm run batch-check`
- `pnpm run font-audit`
- `pnpm run report-app`

## CSV Input

For batch commands, use a CSV file such as [websites.csv](/var/www/html/font-check/websites.csv).

Supported columns:

- `url`
- `URL`
- `website`
- `domain`
- `name` optional label

Example:

```csv
url,name
https://www.ozmanoma.com,Oz Manoma
https://www.citymarketato.com,City Market at O
```

## Single Website Sitemap Export

Exports URLs from the target website's `page-sitemap.xml` into JSON.

Command:

```bash
WEBSITE_URL=https://www.ozmanoma.com pnpm run check-sitemap
```

Optional output path:

```bash
WEBSITE_URL=https://www.ozmanoma.com OUTPUT_FILE=output/ozma-pages.json pnpm run check-sitemap
```

What it does:

1. Tries `sitemap.xml`
2. Falls back to `sitemap_index.xml`
3. Finds `page-sitemap.xml`
4. Extracts page URLs
5. Writes JSON to `output/<hostname>-page-sitemap.json`

## Batch Sitemap Export

Processes multiple websites from CSV and exports one page-sitemap JSON file per website plus a batch summary.

Command:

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

## Font Audit

Audits each page listed in `page-sitemap.xml` for font usage.

Command:

```bash
pnpm run font-audit
```

Common options:

```bash
CSV_FILE=websites.csv BATCH_SIZE=2 pnpm run font-audit
CSV_FILE=websites.csv BATCH_SIZE=1 MAX_PAGES=1 pnpm run font-audit
CSV_FILE=websites.csv BATCH_OUTPUT_FILE=output/font-audit-summary.json pnpm run font-audit
```

### What the font audit checks

For each audited page, it inspects:

- font-related links and scripts in the page head
- stylesheet URLs
- CSS `@import` rules
- CSS `@font-face` rules
- declared `font-family` values
- computed font families in the rendered page
- font asset URLs such as `.woff`, `.woff2`, `.ttf`, `.otf`, `.eot`
- network-requested font files

### What it detects

Provider detection currently includes:

- Google Fonts
- Adobe Fonts / Typekit
- Bunny Fonts
- Font Awesome
- Cloudflare-hosted font assets
- self-hosted custom font files

### Font audit outputs

Per website:

- `output/<hostname>-font-audit.json`

Batch summary:

- `output/font-audit-summary.json`

Each per-site JSON contains:

- website metadata
- sitemap source
- page sitemap URL
- audited page count
- detected providers
- detected font families
- font asset URLs
- optional `llm` enrichment block
- page-level findings

The batch run does not need to generate HTML anymore. The JSON outputs are consumed by the report viewer app.

## Report Viewer App

The project includes a small web app that reads the JSON audit output directly.

Start it with:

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

What the app provides:

- a searchable table of audited websites
- provider, family, and page-count summary in the list view
- click-through detail pages for each website
- page-level audit evidence including assets, imports, errors, and `@font-face` rules
- LLM result display when enrichment is enabled

The app fetches:

- `output/font-audit-summary.json`
- each per-site `output/<hostname>-font-audit.json`

## Optional Ollama LLM Enrichment

The font audit can optionally send the deterministic site audit summary to an Ollama model for interpretation.

When enabled, the LLM does not replace the extraction logic. It only augments the output with:

- summary
- normalized font family suggestions
- provider assessment
- risks
- recommendations

### LLM configuration

Supported environment variables:

- `LLM_ENABLED`
- `LLM_PROVIDER`
- `LLM_MODEL`
- `LLM_ENDPOINT`
- `LLM_TIMEOUT_MS`
- `LLM_TIMEOUT`

Defaults from [src/llm-config.ts](/var/www/html/font-check/src/llm-config.ts):

- provider: `ollama`
- model: `gemma3:4b-cloud`
- endpoint: `http://127.0.0.1:11434`
- timeout: `30000` ms

### Run with LLM disabled

```bash
MAX_PAGES=1 pnpm run font-audit
```

### Run with Ollama enabled

```bash
LLM_ENABLED=true \
LLM_PROVIDER=ollama \
LLM_MODEL=gemma3:4b-cloud \
LLM_ENDPOINT=http://127.0.0.1:11434 \
MAX_PAGES=1 \
pnpm run font-audit
```

### Switch models

```bash
LLM_ENABLED=true \
LLM_PROVIDER=ollama \
LLM_MODEL=llama3.2 \
LLM_ENDPOINT=http://127.0.0.1:11434 \
pnpm run font-audit
```

## Notes

- The tool does not inspect a remote server's actual filesystem directly.
- It infers font usage from page head references, CSS, `@font-face`, asset URLs, and font network requests.
- Cross-origin stylesheets can block direct CSS rule inspection in the browser. The audit records those cases under page errors and still inspects accessible assets and imports where possible.

## Main Files

- [tests/check-sitemap.spec.ts](/var/www/html/font-check/tests/check-sitemap.spec.ts)
- [tests/batch-check-sitemap.spec.ts](/var/www/html/font-check/tests/batch-check-sitemap.spec.ts)
- [tests/batch-font-audit.spec.ts](/var/www/html/font-check/tests/batch-font-audit.spec.ts)
- [src/llm-config.ts](/var/www/html/font-check/src/llm-config.ts)
- [src/ollama-client.ts](/var/www/html/font-check/src/ollama-client.ts)
- [src/llm-postprocessor.ts](/var/www/html/font-check/src/llm-postprocessor.ts)
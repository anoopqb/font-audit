# Sitemap Checker Script

This script automatically checks a website's sitemap.xml file and lists all URLs. It handles both regular sitemaps and sitemap index files.

## Features

- ✅ Fetches and parses `sitemap.xml`
- ✅ Detects if it's a sitemap index file
- ✅ If it's an index, fetches all referenced sitemaps (including `page-sitemap.xml`)
- ✅ Extracts and lists all URLs
- ✅ Shows detailed progress in the console

## Installation

The project uses Playwright and pnpm. Dependencies are already listed in `package.json`.

## Usage

### Option 1: Using the shell script (Linux/Mac)

```bash
chmod +x check-sitemap.sh
./check-sitemap.sh https://example.com
```

### Option 2: Using pnpm directly

```bash
WEBSITE_URL=https://example.com pnpm exec playwright test tests/check-sitemap.spec.ts --headed=false
```

### Option 3: Using npm scripts

```bash
pnpm run check-sitemap https://example.com
```

## Examples

### Check a website's sitemap
```bash
./check-sitemap.sh https://www.example.com
```

### Check with output saved to file
```bash
./check-sitemap.sh https://www.example.com > sitemap-urls.txt
```

## How It Works

1. **Fetches sitemap.xml** from the specified domain
2. **Checks file type**:
   - If it's a sitemap index (contains `<sitemapindex>`), it extracts all sitemap URLs
   - Otherwise, treats it as a regular sitemap
3. **Fetches referenced sitemaps** (if index file)
   - Automatically fetches `page-sitemap.xml`, `post-sitemap.xml`, etc.
4. **Extracts all URLs** from the sitemap(s)
5. **Displays results** in the console with numbering and formatting

## Output Example

```
🔍 Checking sitemap for: https://example.com

📑 Detected sitemap index file
Found 3 sitemaps in index

📄 Fetching: https://example.com/page-sitemap.xml
   Found 15 URLs
📄 Fetching: https://example.com/post-sitemap.xml
   Found 42 URLs
📄 Fetching: https://example.com/category-sitemap.xml
   Found 8 URLs

✅ Total URLs found: 65

=== All URLs ===

1. https://example.com/
2. https://example.com/about/
3. https://example.com/blog/
... (continues for all URLs)
```

## Requirements

- Node.js (version 16 or higher)
- pnpm (comes with the project setup)
- Playwright test framework (installed via pnpm)

## Notes

- The script respects robots.txt and standard web crawling practices
- It uses a proper User-Agent header
- HTTP 404 errors are handled gracefully and reported
- Large sitemaps with thousands of URLs are fully supported

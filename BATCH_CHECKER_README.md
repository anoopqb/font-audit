# Batch Sitemap Checker

Process multiple websites' sitemaps in parallel batches. Perfect for checking 10s, 100s, or even 1000s of websites efficiently.

## Features

- 📊 Read websites from CSV file
- 🔄 Process in configurable batches (default: 3)
- ⚡ Parallel processing within each batch
- 🚦 Respectful delays between batches to avoid rate limiting
- 📈 Summary results for each batch
- ❌ Graceful error handling

## CSV Format

Create a `websites.csv` file with at least a `url` column and optional `name` column:

```csv
url,name
https://www.ozmanoma.com,Oz Manoma
https://www.example.com,Example Site
https://www.mysite.com,My Site
```

## Usage

### Basic usage with default settings
```bash
pnpm run batch-check
```

Uses:
- CSV file: `websites.csv`
- Batch size: `3`

### Custom CSV file
```bash
CSV_FILE=my-sites.csv pnpm run batch-check
```

### Custom batch size
```bash
BATCH_SIZE=5 pnpm run batch-check
```

### Both custom settings
```bash
CSV_FILE=urls.csv BATCH_SIZE=10 pnpm run batch-check
```

## Example Output

```
📊 Loaded 5 websites from websites.csv
📦 Processing in batches of 3

============================================================
📦 Batch 1/2 - Processing 3 websites
============================================================

✅ Oz Manoma: 31 URLs found
❌ Example.com: Failed - Error: sitemap.xml not found
✅ My Site: 45 URLs found

⏳ Waiting before next batch...

============================================================
📦 Batch 2/2 - Processing 2 websites
============================================================

✅ Another Site: 12 URLs found
✅ Last Site: 28 URLs found
```

## Environment Variables

- `CSV_FILE` - Path to CSV file (default: `websites.csv`)
- `BATCH_SIZE` - Number of sites per batch (default: `3`)

## Performance Tips

- **Batch size 3-5**: Good for most cases, balances speed vs. server courtesy
- **Batch size 1-2**: Conservative, safest for strict rate limiting
- **Batch size 10+**: Faster but be respectful - may trigger rate limits

The script adds a 2-second delay between batches by default.

## CSV Column Options

Your CSV can use any of these header names (case-insensitive):
- **URL**: `url`, `URL`, `website`
- **Name**: `name`, `Name` (optional)

Example with generic headers:
```csv
website,name
https://www.site1.com,Site 1
https://www.site2.com,Site 2
```

## Troubleshooting

**"CSV file not found"**
- Make sure the file exists in the project root
- Use `CSV_FILE=path/to/file.csv` if in a different location

**Batch processes very slowly**
- Reduce `BATCH_SIZE`
- Increase the wait time in the code if needed

**Rate limit errors**
- Reduce `BATCH_SIZE` to 1-2
- Increase the delay between batches (modify code if needed)

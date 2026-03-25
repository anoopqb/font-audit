interface PublicLLMConfig {
  enabled: boolean;
  provider: string;
  model: string;
  endpoint: string;
  timeoutMs: number;
}

interface LLMAnalysis {
  summary: string;
  normalizedFamilies: string[];
  providerAssessment: string[];
  risks: string[];
  recommendations: string[];
}

interface LLMRunResult {
  enabled: boolean;
  provider: string;
  model: string;
  endpoint: string;
  timeoutMs: number;
  status: 'disabled' | 'success' | 'error';
  error: string | null;
  analysis: LLMAnalysis | null;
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

interface PageAuditResult {
  pageUrl: string;
  title: string;
  providers: string[];
  computedFontFamilies: string[];
  declaredFontFamilies: string[];
  fontFaceFamilies: string[];
  headFontReferences: FontHeadReference[];
  stylesheetUrls: string[];
  cssImportUrls: string[];
  fontAssetUrls: string[];
  requestedFontUrls: string[];
  fontFaceRules: FontFaceRecord[];
  errors: string[];
}

interface SiteAuditReport {
  website: string;
  name: string;
  sitemapSource: string;
  pageSitemapUrl: string;
  pageCount: number;
  auditedPageCount: number;
  providers: string[];
  fontFamilies: string[];
  fontAssetUrls: string[];
  llm: LLMRunResult;
  pages: PageAuditResult[];
}

interface BatchSummary {
  csvFile: string;
  totalWebsites: number;
  batchSize: number;
  maxPages: number;
  llm: PublicLLMConfig;
  successfulWebsites: number;
  failedWebsites: number;
  results: Array<{
    website: string;
    name: string;
    sitemapSource: string;
    pageSitemapUrl: string;
    pageCount: number;
    auditedPageCount: number;
    providers: string[];
    fontFamilies: string[];
    fontAssetUrls: string[];
    outputFile: string;
    llm: LLMRunResult;
  }>;
  failures: Array<{
    website: string;
    name: string;
    error: string;
  }>;
}

export function renderFontAuditHtmlReport(summary: BatchSummary, siteReports: SiteAuditReport[]): string {
  const generatedAt = new Date().toISOString();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Font Audit Report</title>
  <style>
    :root {
      --bg: #f5efe6;
      --panel: rgba(255, 252, 247, 0.94);
      --ink: #1f1d1a;
      --muted: #6c645b;
      --line: rgba(31, 29, 26, 0.1);
      --accent: #c96d44;
      --accent-soft: rgba(201, 109, 68, 0.14);
      --success: #2f6b4f;
      --warning: #935d12;
      --error: #9f2d2d;
      --shadow: 0 22px 60px rgba(62, 38, 20, 0.12);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "IBM Plex Sans", "Segoe UI", sans-serif;
      color: var(--ink);
      background:
        radial-gradient(circle at top left, rgba(201, 109, 68, 0.18), transparent 30%),
        radial-gradient(circle at top right, rgba(47, 107, 79, 0.15), transparent 24%),
        linear-gradient(180deg, #f8f1e8 0%, var(--bg) 100%);
    }
    a { color: var(--accent); }
    .shell { width: min(1240px, calc(100vw - 32px)); margin: 0 auto; padding: 32px 0 64px; }
    .hero, .card {
      border: 1px solid var(--line);
      border-radius: 24px;
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    .hero { display: grid; gap: 24px; padding: 32px; }
    .card { padding: 22px; }
    .eyebrow { text-transform: uppercase; letter-spacing: 0.12em; font-size: 12px; color: var(--muted); }
    h1, h2, h3, h4 { margin: 0; line-height: 1.1; }
    h1 { font-size: clamp(36px, 6vw, 64px); font-family: Georgia, serif; font-weight: 600; }
    h2 { font-size: 28px; }
    h3 { font-size: 20px; }
    h4 { font-size: 16px; }
    p { margin: 0; line-height: 1.6; }
    .stats-grid, .site-grid, .page-grid { display: grid; gap: 16px; }
    .stats-grid { grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); }
    .site-grid { margin-top: 28px; }
    .page-grid { margin-top: 18px; }
    .site-card, .section { display: grid; gap: 14px; }
    .stat {
      padding: 16px;
      border-radius: 18px;
      background: linear-gradient(180deg, rgba(255,255,255,0.8), rgba(255,255,255,0.45));
      border: 1px solid var(--line);
    }
    .stat-value { font-size: 28px; font-weight: 700; margin-top: 6px; }
    .muted { color: var(--muted); }
    .pill-row { display: flex; flex-wrap: wrap; gap: 8px; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      border-radius: 999px;
      background: rgba(255,255,255,0.7);
      border: 1px solid var(--line);
      font-size: 13px;
    }
    .pill--accent { background: var(--accent-soft); border-color: rgba(201, 109, 68, 0.25); }
    .status-success { color: var(--success); }
    .status-error { color: var(--error); }
    .status-disabled { color: var(--warning); }
    .kv {
      display: grid;
      grid-template-columns: 180px 1fr;
      gap: 12px;
      padding: 10px 0;
      border-top: 1px solid var(--line);
    }
    .kv:first-child { border-top: 0; }
    .list { margin: 0; padding-left: 18px; display: grid; gap: 6px; }
    .page-card { border-top: 1px dashed var(--line); padding-top: 18px; display: grid; gap: 14px; }
    .page-card:first-child { border-top: 0; padding-top: 0; }
    code {
      font-family: "IBM Plex Mono", "SFMono-Regular", monospace;
      background: rgba(31,29,26,0.06);
      border-radius: 6px;
      padding: 2px 6px;
    }
    @media (max-width: 720px) {
      .kv { grid-template-columns: 1fr; }
      .shell { width: min(100vw - 20px, 1240px); padding-top: 18px; }
      .hero, .card { padding: 18px; }
    }
  </style>
</head>
<body>
  <main class="shell">
    <section class="hero">
      <div class="eyebrow">Font Audit Report</div>
      <div>
        <h1>Website font usage audit</h1>
        <p class="muted">Generated from the JSON outputs written by the Playwright font audit pipeline.</p>
      </div>
      <div class="stats-grid">
        ${renderStat('Websites in CSV', String(summary.totalWebsites))}
        ${renderStat('Successful audits', String(summary.successfulWebsites))}
        ${renderStat('Failed audits', String(summary.failedWebsites))}
        ${renderStat('Batch size', String(summary.batchSize))}
        ${renderStat('Max pages', summary.maxPages > 0 ? String(summary.maxPages) : 'All')}
      </div>
      <div class="section">
        <h3>Run metadata</h3>
        <div class="kv"><div class="muted">CSV file</div><div><code>${escapeHtml(summary.csvFile)}</code></div></div>
        <div class="kv"><div class="muted">Generated at</div><div><code>${escapeHtml(generatedAt)}</code></div></div>
        <div class="kv"><div class="muted">LLM</div><div>${renderLlmConfig(summary.llm)}</div></div>
      </div>
      ${summary.failures.length > 0 ? `<div class="section"><h3>Failures</h3>${renderFailureList(summary.failures)}</div>` : ''}
    </section>
    <section class="site-grid">
      ${siteReports.map((siteReport) => renderSiteCard(siteReport)).join('')}
    </section>
  </main>
</body>
</html>`;
}

function renderSiteCard(site: SiteAuditReport): string {
  return `<article class="card site-card">
    <div class="section">
      <div class="eyebrow">${escapeHtml(site.name)}</div>
      <h2><a href="${escapeHtml(site.website)}" target="_blank" rel="noreferrer">${escapeHtml(site.website)}</a></h2>
      <p class="muted">Audited ${site.auditedPageCount} of ${site.pageCount} pages from <a href="${escapeHtml(site.pageSitemapUrl)}" target="_blank" rel="noreferrer">page-sitemap.xml</a>.</p>
    </div>
    <div class="section">
      <div class="pill-row">${renderPills(site.providers, 'pill pill--accent')}</div>
    </div>
    <div class="section">
      <h3>Font families</h3>
      <div class="pill-row">${renderPills(site.fontFamilies, 'pill')}</div>
    </div>
    <div class="section">
      <h3>Font assets</h3>
      ${renderLinkList(site.fontAssetUrls)}
    </div>
    <div class="section">
      <h3>LLM enrichment</h3>
      ${renderLlmResult(site.llm)}
    </div>
    <div class="section">
      <h3>Pages</h3>
      <div class="page-grid">
        ${site.pages.map((page) => renderPageCard(page)).join('')}
      </div>
    </div>
  </article>`;
}

function renderPageCard(page: PageAuditResult): string {
  return `<section class="page-card">
    <div class="section">
      <h4><a href="${escapeHtml(page.pageUrl)}" target="_blank" rel="noreferrer">${escapeHtml(page.title || page.pageUrl)}</a></h4>
      ${page.title ? `<p class="muted">${escapeHtml(page.pageUrl)}</p>` : ''}
    </div>
    <div class="section">
      <div class="kv"><div class="muted">Providers</div><div class="pill-row">${renderPills(page.providers, 'pill pill--accent')}</div></div>
      <div class="kv"><div class="muted">Computed families</div><div class="pill-row">${renderPills(page.computedFontFamilies, 'pill')}</div></div>
      <div class="kv"><div class="muted">Declared families</div><div class="pill-row">${renderPills(page.declaredFontFamilies, 'pill')}</div></div>
      <div class="kv"><div class="muted">@font-face families</div><div class="pill-row">${renderPills(page.fontFaceFamilies, 'pill')}</div></div>
      <div class="kv"><div class="muted">Head references</div><div>${renderHeadReferences(page.headFontReferences)}</div></div>
      <div class="kv"><div class="muted">Stylesheets</div><div>${renderLinkList(page.stylesheetUrls)}</div></div>
      <div class="kv"><div class="muted">CSS imports</div><div>${renderLinkList(page.cssImportUrls)}</div></div>
      <div class="kv"><div class="muted">Font assets</div><div>${renderLinkList(page.fontAssetUrls)}</div></div>
      <div class="kv"><div class="muted">Requested font URLs</div><div>${renderLinkList(page.requestedFontUrls)}</div></div>
      <div class="kv"><div class="muted">@font-face rules</div><div>${renderFontFaceRules(page.fontFaceRules)}</div></div>
      <div class="kv"><div class="muted">Errors</div><div>${renderStringList(page.errors)}</div></div>
    </div>
  </section>`;
}

function renderStat(label: string, value: string): string {
  return `<div class="stat"><div class="muted">${escapeHtml(label)}</div><div class="stat-value">${escapeHtml(value)}</div></div>`;
}

function renderPills(values: string[], className: string): string {
  if (!values.length) {
    return '<span class="muted">None</span>';
  }
  return values.map((value) => `<span class="${className}">${escapeHtml(value)}</span>`).join('');
}

function renderFailureList(failures: Array<{ website: string; name: string; error: string }>): string {
  return `<ul class="list">${failures.map((failure) => `<li><strong>${escapeHtml(failure.name)}</strong> <span class="muted">${escapeHtml(failure.website)}</span><br/>${escapeHtml(failure.error)}</li>`).join('')}</ul>`;
}

function renderLinkList(values: string[]): string {
  if (!values.length) {
    return '<span class="muted">None</span>';
  }
  return `<ul class="list">${values.map((value) => `<li><a href="${escapeHtml(value)}" target="_blank" rel="noreferrer">${escapeHtml(value)}</a></li>`).join('')}</ul>`;
}

function renderStringList(values: string[]): string {
  if (!values.length) {
    return '<span class="muted">None</span>';
  }
  return `<ul class="list">${values.map((value) => `<li>${escapeHtml(value)}</li>`).join('')}</ul>`;
}

function renderHeadReferences(values: FontHeadReference[]): string {
  if (!values.length) {
    return '<span class="muted">None</span>';
  }
  return `<ul class="list">${values.map((value) => {
    const target = value.href || value.src || '';
    const label = [value.tag, value.rel].filter(Boolean).join(' / ');
    return `<li><strong>${escapeHtml(label || value.tag)}</strong>${target ? `: <a href="${escapeHtml(target)}" target="_blank" rel="noreferrer">${escapeHtml(target)}</a>` : ''}</li>`;
  }).join('')}</ul>`;
}

function renderFontFaceRules(values: FontFaceRecord[]): string {
  if (!values.length) {
    return '<span class="muted">None</span>';
  }
  return `<ul class="list">${values.map((value) => `<li><strong>${escapeHtml(value.family || 'Unnamed font')}</strong>${value.weight ? `, weight ${escapeHtml(value.weight)}` : ''}${value.style ? `, style ${escapeHtml(value.style)}` : ''}${value.display ? `, display ${escapeHtml(value.display)}` : ''}${value.sources.length ? `<br/>${value.sources.map((source) => `<a href="${escapeHtml(source)}" target="_blank" rel="noreferrer">${escapeHtml(source)}</a>`).join('<br/>')}` : ''}</li>`).join('')}</ul>`;
}

function renderLlmConfig(config: PublicLLMConfig): string {
  const values = [
    `enabled: ${String(config.enabled)}`,
    `provider: ${config.provider}`,
    `model: ${config.model}`,
    `endpoint: ${config.endpoint}`,
    `timeout: ${config.timeoutMs} ms`,
  ];
  return values.map((value) => `<span class="pill">${escapeHtml(value)}</span>`).join(' ');
}

function renderLlmResult(result: LLMRunResult): string {
  const statusClass = result.status === 'success' ? 'status-success' : result.status === 'error' ? 'status-error' : 'status-disabled';
  const parts = [
    `<p><strong>Status:</strong> <span class="${statusClass}">${escapeHtml(result.status)}</span></p>`,
    `<p class="muted">${escapeHtml(`${result.provider}:${result.model} @ ${result.endpoint}`)}</p>`,
  ];
  if (result.error) {
    parts.push(`<p class="status-error">${escapeHtml(result.error)}</p>`);
  }
  if (result.analysis) {
    parts.push(`<div class="kv"><div class="muted">Summary</div><div>${escapeHtml(result.analysis.summary)}</div></div>`);
    parts.push(`<div class="kv"><div class="muted">Normalized families</div><div class="pill-row">${renderPills(result.analysis.normalizedFamilies, 'pill')}</div></div>`);
    parts.push(`<div class="kv"><div class="muted">Provider assessment</div><div>${renderStringList(result.analysis.providerAssessment)}</div></div>`);
    parts.push(`<div class="kv"><div class="muted">Risks</div><div>${renderStringList(result.analysis.risks)}</div></div>`);
    parts.push(`<div class="kv"><div class="muted">Recommendations</div><div>${renderStringList(result.analysis.recommendations)}</div></div>`);
  }
  return parts.join('');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
const summaryCards = document.getElementById('summaryCards');
const tableBody = document.getElementById('siteTableBody');
const searchInput = document.getElementById('searchInput');
const refreshButton = document.getElementById('refreshButton');
const downloadCsvButton = document.getElementById('downloadCsvButton');
const listView = document.getElementById('listView');
const detailView = document.getElementById('detailView');
const detailTitle = document.getElementById('detailTitle');
const detailSubtitle = document.getElementById('detailSubtitle');
const detailMeta = document.getElementById('detailMeta');
const detailContent = document.getElementById('detailContent');
const backButton = document.getElementById('backButton');
const emptyStateTemplate = document.getElementById('emptyStateTemplate');

const state = {
  summary: null,
  filteredSites: [],
  siteReports: new Map(),
  activeSiteKey: null,
};

const SUMMARY_URL = '/output/font-audit-summary.json';

refreshButton.addEventListener('click', () => loadSummary(true));
searchInput.addEventListener('input', () => renderTable());
backButton.addEventListener('click', () => {
  history.pushState({}, '', '#/');
  renderRoute();
});
window.addEventListener('hashchange', renderRoute);

loadSummary(false).catch(showFatalError);

async function loadSummary(forceRefresh) {
  const url = forceRefresh ? `${SUMMARY_URL}?t=${Date.now()}` : SUMMARY_URL;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to load summary JSON: HTTP ${response.status}`);
  }

  state.summary = await response.json();
  state.filteredSites = state.summary.results.slice();
  renderSummaryCards();
  renderRoute();
  
  // Check if CSV exists and show/hide download button
  await checkCsvAvailability();
}

function renderSummaryCards() {
  const summary = state.summary;
  if (!summary) {
    summaryCards.innerHTML = '';
    return;
  }

  const cards = [
    { label: 'Websites', value: summary.totalWebsites, meta: `${summary.successfulWebsites} successful` },
    { label: 'Failures', value: summary.failedWebsites, meta: summary.failures.length ? 'Review flagged sites' : 'No failures in this run' },
    { label: 'Batch Size', value: summary.batchSize, meta: summary.maxPages > 0 ? `Max ${summary.maxPages} pages/site` : 'Full page-sitemap coverage' },
    { label: 'LLM', value: summary.llm && summary.llm.enabled ? summary.llm.model : 'Disabled', meta: summary.llm ? `${summary.llm.provider} @ ${summary.llm.endpoint}` : 'N/A' },
  ];

  summaryCards.innerHTML = cards.map((card) => `
    <article class="summary-card">
      <div class="summary-label">${escapeHtml(card.label)}</div>
      <div class="summary-value">${escapeHtml(String(card.value))}</div>
      <div class="summary-meta">${escapeHtml(card.meta)}</div>
    </article>
  `).join('');
}

function renderRoute() {
  const siteKey = getSiteKeyFromHash();
  if (!siteKey) {
    state.activeSiteKey = null;
    listView.classList.remove('hidden');
    detailView.classList.add('hidden');
    renderTable();
    return;
  }

  state.activeSiteKey = siteKey;
  listView.classList.add('hidden');
  detailView.classList.remove('hidden');
  renderDetail(siteKey).catch((error) => {
    detailTitle.textContent = 'Unable to load website detail';
    detailSubtitle.textContent = error instanceof Error ? error.message : String(error);
    detailMeta.innerHTML = '';
    detailContent.innerHTML = '';
  });
}

function renderTable() {
  const summary = state.summary;
  if (!summary) {
    return;
  }

  const query = searchInput.value.trim().toLowerCase();
  const sites = summary.results.filter((site) => {
    if (!query) {
      return true;
    }

    const haystack = [
      site.name,
      site.website,
      site.providers.join(' '),
      site.fontFamilies.join(' '),
      (site.llm && site.llm.status) || '',
    ].join(' ').toLowerCase();

    return haystack.includes(query);
  });

  state.filteredSites = sites;

  if (!sites.length) {
    tableBody.innerHTML = '';
    tableBody.append(emptyStateTemplate.content.cloneNode(true));
    return;
  }

  tableBody.innerHTML = sites.map((site) => {
    const siteKey = encodeURIComponent(site.outputFile);
    return `
      <tr data-site-key="${siteKey}">
        <td>
          <div class="site-title">${escapeHtml(site.name)}</div>
          <div class="site-url">${escapeHtml(site.website)}</div>
        </td>
        <td><div class="pill-row">${renderPills(site.providers, 'pill pill--accent')}</div></td>
        <td>
          <div class="pill-row">${renderPills(site.fontFamilies.slice(0, 5), 'pill')}</div>
          <div class="tiny">${escapeHtml(`${site.fontFamilies.length} custom`)}</div>
        </td>
        <td>
          <div>${escapeHtml(`${site.auditedPageCount}/${site.pageCount}`)}</div>
          <div class="tiny">pages audited</div>
        </td>
        <td><div class="pill-row">${renderLlmStatus(site.llm)}</div></td>
      </tr>
    `;
  }).join('');

  tableBody.querySelectorAll('tr[data-site-key]').forEach((row) => {
    row.addEventListener('click', () => {
      const siteKey = row.getAttribute('data-site-key');
      history.pushState({}, '', `#/site/${siteKey}`);
      renderRoute();
    });
  });
}

async function renderDetail(siteKey) {
  const summary = state.summary;
  if (!summary) {
    return;
  }

  const siteSummary = summary.results.find((site) => encodeURIComponent(site.outputFile) === siteKey);
  if (!siteSummary) {
    throw new Error('Website detail was not found in the latest summary output.');
  }

  let siteReport = state.siteReports.get(siteSummary.outputFile);
  if (!siteReport) {
    const response = await fetch(`/${siteSummary.outputFile}`);
    if (!response.ok) {
      throw new Error(`Failed to load site report: HTTP ${response.status}`);
    }
    siteReport = await response.json();
    state.siteReports.set(siteSummary.outputFile, siteReport);
  }

  detailTitle.textContent = siteReport.name;
  detailSubtitle.textContent = `${siteReport.website} • ${siteReport.auditedPageCount}/${siteReport.pageCount} pages audited`;
  detailMeta.innerHTML = `
    ${renderDetailMetaCard('Providers', String(siteReport.providers.length), siteReport.providers.join(', ') || 'None')}
    ${renderDetailMetaCard('Custom Fonts', String(siteReport.fontFamilies.length), 'Normalized across audited pages')}
    ${renderDetailMetaCard('System Fonts', String((siteReport.systemFonts || []).length), 'Fallback fonts detected')}
    ${renderDetailMetaCard('Font Assets', String(siteReport.fontAssetUrls.length), 'Files discovered in CSS or network')}
    ${renderDetailMetaCard('LLM', siteReport.llm && siteReport.llm.status || 'unknown', siteReport.llm ? `${siteReport.llm.provider}:${siteReport.llm.model}` : 'N/A')}
  `;

  detailContent.innerHTML = [
    renderSection('Providers', `<div class="pill-row">${renderPills(siteReport.providers, 'pill pill--accent')}</div>`),
    renderSection('Custom Font Families', renderFontFamiliesWithWeights(siteReport.fontFamiliesWithWeights || [], siteReport.fontFamilies)),
    renderSection('System/Fallback Fonts', `<div class="pill-row">${renderPills(siteReport.systemFonts || [], 'pill pill--warning')}</div>`),
    renderSection('Font Assets', renderLinkList(siteReport.fontAssetUrls)),
    renderSection('LLM Enrichment', renderLlmBlock(siteReport.llm)),
    renderSection('Pages', renderPages(siteReport.pages)),
  ].join('');
}

function renderDetailMetaCard(label, value, meta) {
  return `
    <article class="detail-card">
      <div class="summary-label">${escapeHtml(label)}</div>
      <div class="summary-value">${escapeHtml(value)}</div>
      <div class="summary-meta">${escapeHtml(meta)}</div>
    </article>
  `;
}

function renderSection(title, body) {
  return `
    <section class="detail-section">
      <h3>${escapeHtml(title)}</h3>
      ${body}
    </section>
  `;
}

function renderPages(pages) {
  if (!pages.length) {
    return '<div class="empty-state">No page-level audit data available.</div>';
  }

  return `<div class="page-list">${pages.map((page) => `
    <article class="page-card">
      <h4><a href="${escapeHtml(page.pageUrl)}" target="_blank" rel="noreferrer">${escapeHtml(page.title || page.pageUrl)}</a></h4>
      <p class="tiny">${escapeHtml(page.pageUrl)}</p>
      <div class="kv-grid">
        ${renderKvItem('Providers', `<div class="pill-row">${renderPills(page.providers, 'pill pill--accent')}</div>`)}
        ${page.computedFontFamiliesWithWeights && page.computedFontFamiliesWithWeights.length > 0 
          ? renderKvItem('Fonts with Weights', renderFontFamiliesWithWeights(page.computedFontFamiliesWithWeights, []))
          : ''}
        ${renderKvItem('Computed Families', `<div class="pill-row">${renderPills(page.computedFontFamilies, 'pill')}</div>`)}
        ${renderKvItem('Declared Families', `<div class="pill-row">${renderPills(page.declaredFontFamilies, 'pill')}</div>`)}
        ${renderKvItem('@font-face Families', `<div class="pill-row">${renderPills(page.fontFaceFamilies, 'pill')}</div>`)}
        ${renderKvItem('System/Fallback Fonts', `<div class="pill-row">${renderPills(page.systemFonts || [], 'pill pill--warning')}</div>`)}
        ${renderKvItem('Head References', renderHeadReferences(page.headFontReferences))}
        ${renderKvItem('Stylesheets', renderLinkList(page.stylesheetUrls))}
        ${renderKvItem('CSS Imports', renderLinkList(page.cssImportUrls))}
        ${renderKvItem('Font Assets', renderLinkList(page.fontAssetUrls))}
        ${renderKvItem('Requested Font URLs', renderLinkList(page.requestedFontUrls))}
        ${renderKvItem('@font-face Rules', renderFontFaceRules(page.fontFaceRules))}
        ${renderKvItem('Errors', renderStringList(page.errors))}
      </div>
    </article>
  `).join('')}</div>`;
}

function renderKvItem(label, value) {
  return `
    <div class="kv-item">
      <div class="kv-label">${escapeHtml(label)}</div>
      <div>${value}</div>
    </div>
  `;
}

function renderLlmBlock(llm) {
  const status = renderLlmStatus(llm);
  const sections = [
    `<div class="kv-grid">${renderKvItem('Status', `<div class="pill-row">${status}</div>`)}</div>`,
  ];

  if (llm.error) {
    sections.push(renderKvItem('Error', `<div class="tiny">${escapeHtml(llm.error)}</div>`));
  }

  if (llm.analysis) {
    sections.push(renderKvItem('Summary', `<p>${escapeHtml(llm.analysis.summary)}</p>`));
    sections.push(renderKvItem('Normalized Families', `<div class="pill-row">${renderPills(llm.analysis.normalizedFamilies, 'pill')}</div>`));
    sections.push(renderKvItem('Provider Assessment', renderStringList(llm.analysis.providerAssessment)));
    sections.push(renderKvItem('Risks', renderStringList(llm.analysis.risks)));
    sections.push(renderKvItem('Recommendations', renderStringList(llm.analysis.recommendations)));
  }

  return sections.join('');
}

function renderPills(values, className) {
  if (!values || !values.length) {
    return '<span class="tiny">None</span>';
  }
  return values.map((value) => `<span class="${className}">${escapeHtml(value)}</span>`).join('');
}

function renderFontFamiliesWithWeights(familiesWithWeights, fallbackFamilies) {
  // If we have weights data, use it
  if (familiesWithWeights && familiesWithWeights.length > 0) {
    return `<div class="pill-row">${familiesWithWeights.map((fontData) => {
      const variantsText = fontData.variants && fontData.variants.length > 0 
        ? ` <span class="font-weight-badge">${fontData.variants.join(', ')}</span>` 
        : '';
      return `<span class="pill">${escapeHtml(fontData.family)}${variantsText}</span>`;
    }).join('')}</div>`;
  }
  
  // Fallback to simple list if no weight data
  return `<div class="pill-row">${renderPills(fallbackFamilies || [], 'pill')}</div>`;
}

function renderLlmStatus(llm) {
  const className = llm.status === 'success' ? 'pill pill--success' : llm.status === 'error' ? 'pill pill--error' : 'pill pill--warning';
  return `<span class="${className}">${escapeHtml(llm.status)}</span>`;
}

function renderLinkList(values) {
  if (!values || !values.length) {
    return '<span class="tiny">None</span>';
  }
  return `<ul class="list">${values.map((value) => `<li class="codeish"><a href="${escapeHtml(value)}" target="_blank" rel="noreferrer">${escapeHtml(value)}</a></li>`).join('')}</ul>`;
}

function renderStringList(values) {
  if (!values || !values.length) {
    return '<span class="tiny">None</span>';
  }
  return `<ul class="list">${values.map((value) => `<li>${escapeHtml(value)}</li>`).join('')}</ul>`;
}

function renderHeadReferences(values) {
  if (!values || !values.length) {
    return '<span class="tiny">None</span>';
  }
  return `<ul class="list">${values.map((value) => {
    const label = [value.tag, value.rel].filter(Boolean).join(' / ');
    const target = value.href || value.src || '';
    return `<li>${label ? `<strong>${escapeHtml(label)}</strong> ` : ''}${target ? `<a class="codeish" href="${escapeHtml(target)}" target="_blank" rel="noreferrer">${escapeHtml(target)}</a>` : ''}</li>`;
  }).join('')}</ul>`;
}

function renderFontFaceRules(values) {
  if (!values || !values.length) {
    return '<span class="tiny">None</span>';
  }

  return `<ul class="list">${values.map((value) => `
    <li>
      <strong>${escapeHtml(value.family || 'Unnamed font')}</strong>
      ${value.weight ? `, weight ${escapeHtml(value.weight)}` : ''}
      ${value.style ? `, style ${escapeHtml(value.style)}` : ''}
      ${value.display ? `, display ${escapeHtml(value.display)}` : ''}
      ${value.sources?.length ? `<div class="list">${value.sources.map((source) => `<div><a class="codeish" href="${escapeHtml(source)}" target="_blank" rel="noreferrer">${escapeHtml(source)}</a></div>`).join('')}</div>` : ''}
    </li>
  `).join('')}</ul>`;
}

function getSiteKeyFromHash() {
  const hash = window.location.hash || '#/';
  const match = hash.match(/^#\/site\/(.+)$/);
  return match ? match[1] : null;
}

function showFatalError(error) {
  const message = error instanceof Error ? error.message : String(error);
  summaryCards.innerHTML = `<article class="summary-card"><div class="summary-label">Error</div><div class="summary-meta">${escapeHtml(message)}</div></article>`;
  tableBody.innerHTML = `<tr><td colspan="5"><div class="empty-state"><h3>Unable to load audit data</h3><p>${escapeHtml(message)}</p></div></td></tr>`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function checkCsvAvailability() {
  try {
    const response = await fetch('/output/font-audit-consolidated.csv', { method: 'HEAD' });
    if (response.ok) {
      downloadCsvButton.style.display = 'inline-block';
    } else {
      downloadCsvButton.style.display = 'none';
    }
  } catch {
    downloadCsvButton.style.display = 'none';
  }
}
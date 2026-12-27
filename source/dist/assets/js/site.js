// Site-wide behaviour: theme, mobile menu, toasts, search palette (Pagefind full text + quick title index).
import { isZh, t, dataUrl, applyLanguagePreference } from './i18n.js';
export { isZh, t, dataUrl };
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export function toast(msg) {
  const tEl = document.createElement('div'); tEl.className = 'toast'; tEl.textContent = msg; document.body.append(tEl);
  setTimeout(() => tEl.remove(), 1800);
}
export async function copy(text, msg = t('Copied', '已复制')) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast(t('Copy failed', '复制失败')); }
}
const cache = {};
export async function getJSON(url) { return cache[url] ??= fetch(url).then(r => r.json()); }
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

applyLanguagePreference();

// theme
$('[data-theme-toggle]')?.addEventListener('click', () => {
  const d = document.documentElement, t = d.dataset.theme === 'dark' ? 'light' : 'dark';
  d.dataset.theme = t; try { localStorage.setItem('theme', t); } catch {}
});
// back / forward through the browser history (the Navigation API, where available, tells whether each way is open)
{
  const back = $('[data-hist="back"]'), fwd = $('[data-hist="forward"]'), nav = window.navigation;
  const sync = () => {
    if (back) back.disabled = nav && 'canGoBack' in nav ? !nav.canGoBack : history.length < 2;
    if (fwd && nav && 'canGoForward' in nav) fwd.disabled = !nav.canGoForward;
  };
  back?.addEventListener('click', () => history.back());
  fwd?.addEventListener('click', () => history.forward());
  sync();
  nav?.addEventListener?.('currententrychange', sync);
  addEventListener('pageshow', sync);
}
// star count of the awesome list (shown once it is worth showing; cached for the session)
{
  const els = $$('[data-stars]');
  const fmt = n => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n);
  const paint = n => { if (n >= 10) els.forEach(e => { e.textContent = '★ ' + fmt(n); }); };
  if (els.length) {
    let cached = null;
    try { cached = sessionStorage.getItem('si-stars'); } catch {}
    if (cached !== null) paint(+cached);
    else fetch('https://api.github.com/repos/spatial-agi/awesome-spatial-intelligence')
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (!d) return; try { sessionStorage.setItem('si-stars', d.stargazers_count); } catch {} paint(d.stargazers_count); })
      .catch(() => {});
  }
}
// mobile menu / toc
$('[data-menu]')?.addEventListener('click', () => {
  if (document.body.classList.contains('is-reader')) document.body.classList.toggle('toc-open');
  else document.body.classList.toggle('menu-open');
});

// ---------------- search palette ----------------
const overlay = $('[data-search]'), input = $('[data-search-input]'), box = $('[data-search-results]');
let pagefind, quick, zhIndex, active = -1, timer;
async function loadEngines() {
  if (!quick) quick = getJSON(dataUrl('search-quick.json')).catch(() => []);
  if (isZh()) {
    if (!zhIndex) zhIndex = getJSON('/data/zh/search-index.json').catch(() => []);
  } else if (pagefind === undefined) {
    try { pagefind = await import('/pagefind/pagefind.js'); await pagefind.options?.({ excerptLength: 22 }); }
    catch { pagefind = null; }
  }
}
function openSearch() { overlay.hidden = false; input.value = ''; render([], ''); input.focus(); loadEngines(); }
function closeSearch() { overlay.hidden = true; }
$$('[data-open-search]').forEach(b => b.addEventListener('click', openSearch));
overlay?.addEventListener('click', e => { if (e.target === overlay) closeSearch(); });
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); overlay.hidden ? openSearch() : closeSearch(); }
  else if (e.key === '/' && overlay.hidden && !/input|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); openSearch(); }
  else if (!overlay.hidden) {
    const items = $$('.sr-item', box);
    if (e.key === 'Escape') closeSearch();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); active = Math.max(0, Math.min(items.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
      items.forEach((it, i) => it.classList.toggle('is-active', i === active)); items[active]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && items[Math.max(active, 0)]) { items[Math.max(active, 0)].click(); }
  }
});
function render(groups, q) {
  active = -1;
  if (!q) { box.innerHTML = `<div class="sr-empty">${esc(t('Search the full text of the handbook, figure captions, the literature and the glossary.', '搜索全书正文、图注、文献与术语表。'))}</div>`; return; }
  const html = groups.filter(g => g.items.length).map(g => `<div class="sr-group">${g.name}</div>` + g.items.map(it =>
    `<a class="sr-item" href="${it.url}"><div class="sr-title">${it.n ? `<span class="n">${esc(it.n)}</span>` : ''}${esc(it.t)}</div>${it.ex ? `<div class="sr-ex">${it.ex}</div>` : ''}</a>`).join('')).join('');
  box.innerHTML = html || `<div class="sr-empty">${esc(t('No results for', '没有找到与'))} “${esc(q)}”${isZh() ? ' 相关的结果。' : '.'}</div>`;
}
function escHtml(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function zhSnippet(text, term) {
  const p = text.indexOf(term);
  if (p < 0) return escHtml(text.slice(0, 140));
  const start = Math.max(0, p - 40), end = Math.min(text.length, p + term.length + 100);
  return (start > 0 ? '…' : '') + escHtml(text.slice(start, end)) + (end < text.length ? '…' : '');
}
async function zhFullText(q, terms) {
  const docs = await zhIndex;
  const ql = q.toLowerCase();
  const hits = [];
  for (const doc of docs) {
    const hay = doc.s || '';
    if (!terms.every(term => hay.includes(term))) continue;
    let score = 0;
    if ((doc.t || '').toLowerCase().includes(ql)) score += 20;
    if (hay.startsWith(ql)) score += 4;
    for (const term of terms) { const c = hay.split(term).length - 1; score += Math.min(c, 6); }
    hits.push([score, doc]);
  }
  hits.sort((a, b) => b[0] - a[0] || String(a[1].t).localeCompare(String(b[1].t), 'zh'));
  return hits.slice(0, 8).map(([, doc]) => ({ url: doc.url, t: doc.t, ex: zhSnippet(doc.s || '', terms[0]) }));
}
input?.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const q = input.value.trim(); await loadEngines();
    if (!q) return render([], '');
    const ql = q.toLowerCase(), terms = ql.split(/\s+/);
    const qi = (await quick).filter(x => terms.every(term => (x.s || '').includes(term))).slice(0, 40);
    const groups = [
      { name: t('Sections', '章节'), items: qi.filter(x => x.k === 'sec').slice(0, 6) },
      { name: t('Figures & tables', '图表'), items: qi.filter(x => x.k === 'fig').slice(0, 4) },
      { name: t('Glossary', '术语表'), items: qi.filter(x => x.k === 'term').slice(0, 3) },
      { name: t('Literature', '文献'), items: qi.filter(x => x.k === 'ref').slice(0, 4) },
    ];
    if (isZh()) {
      const items = await zhFullText(q, terms);
      groups.splice(1, 0, { name: t('Full text', '全文'), items });
    } else if (pagefind) {
      const r = await pagefind.search(q);
      const docs = await Promise.all(r.results.slice(0, 8).map(x => x.data()));
      groups.splice(1, 0, { name: 'Full text', items: docs.map(d => ({ url: d.url, t: d.meta.title, ex: d.excerpt })) });
    }
    if (input.value.trim() === q) render(groups, q);
  }, 120);
});

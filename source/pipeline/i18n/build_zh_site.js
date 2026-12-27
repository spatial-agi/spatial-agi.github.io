const fs = require('fs');
const path = require('path');
const P = require('./pipeline_lib');
const L = P.L;
const { root, work } = P;

const DRY = process.argv.includes('--dry');
const zhDir = path.join(root, 'zh');
const dataZhDir = path.join(root, 'data', 'zh');

// ---------- load translations ----------
const manifest = JSON.parse(fs.readFileSync(path.join(work, 'jobs_manifest.json'), 'utf8'));
const zhMap = new Map();
const missingJobs = [];
for (const m of manifest) {
  const outPath = path.join(work, 'out', m.file);
  if (!fs.existsSync(outPath)) { missingJobs.push(m.job); continue; }
  let arr;
  try { arr = JSON.parse(fs.readFileSync(outPath, 'utf8')); } catch (e) { missingJobs.push(m.job); continue; }
  const inp = JSON.parse(fs.readFileSync(path.join(work, 'jobs', m.file), 'utf8'));
  if (!Array.isArray(arr) || arr.length !== inp.length) { missingJobs.push(m.job); continue; }
  for (let i = 0; i < inp.length; i++) {
    if (typeof arr[i] === 'string') zhMap.set(inp[i], arr[i]);
  }
}
console.log('loaded jobs:', manifest.length - missingJobs.length, '/', manifest.length, 'zhMap entries:', zhMap.size);
if (missingJobs.length) { console.log('MISSING JOBS:', missingJobs.join(',')); }
if (missingJobs.length && !DRY && !process.argv.includes('--partial')) {
  console.error('Translation jobs incomplete; aborting. Use --dry for coverage check.');
  process.exit(1);
}

function escText(s) {
  return s.replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]+|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function reconstructSafe(zh, tokens, isAttr) {
  let out = '';
  let last = 0;
  const re = /\{\{(\d+)\}\}/g; let m;
  while ((m = re.exec(zh))) {
    let seg = zh.slice(last, m.index);
    seg = isAttr ? escText(seg).replace(/"/g, '&quot;') : escText(seg);
    out += seg;
    const tok = tokens[+m[1]];
    out += tok !== undefined ? tok : m[0];
    last = re.lastIndex;
  }
  let seg = zh.slice(last);
  out += isAttr ? escText(seg).replace(/"/g, '&quot;') : escText(seg);
  return out;
}
const missingKeys = new Map();
function lookup(raw, where) {
  const { text } = P.tokenizeBlock(raw);
  const zh = zhMap.get(text);
  if (zh === undefined) {
    if (!missingKeys.has(text)) missingKeys.set(text, new Set());
    missingKeys.get(text).add(where);
    return null;
  }
  return zh;
}
function makeTFor(where) {
  return (raw) => {
    if (typeof raw !== 'string' || !/[A-Za-z]{2,}/.test(raw)) return raw;
    const { text, tokens } = P.tokenizeBlock(raw);
    const zh = zhMap.get(text);
    if (zh === undefined) {
      if (!missingKeys.has(text)) missingKeys.set(text, new Set());
      missingKeys.get(text).add(where);
      return raw;
    }
    return P.reconstruct(zh, tokens);
  };
}

// ---------- page transformation helpers ----------
function transformInlineJson(obj, isHome, t) {
  if (isHome) {
    const o = JSON.parse(JSON.stringify(obj));
    P.transformWidgets(o, t);
    return o;
  }
  const rec = (o) => {
    if (typeof o === 'string') {
      if (/^https?:\/\//.test(o) || o.startsWith('/') || o.startsWith('#')) return o;
      if (!/[A-Za-z]{2,}/.test(o)) return o;
      return t(o);
    }
    if (Array.isArray(o)) return o.map(rec);
    if (o && typeof o === 'object') {
      const r = {};
      for (const [k, v] of Object.entries(o)) {
        if (k === 'u' && typeof v === 'string') r[k] = P.zhUrl(v);
        else r[k] = rec(v);
      }
      return r;
    }
    return o;
  };
  return rec(obj);
}

const CONTRIB_SCRIPT_REPL = [
  ["st.textContent = 'Sending…';", "st.textContent = '发送中…';"],
  ["st.textContent = 'Sent. Thank you, we will reply by email.';", "st.textContent = '已发送。感谢您的来信，我们会通过邮件回复。';"],
  ["st.innerHTML = 'The message could not be sent from here. <a href=\"' + m + '\">Open it in your email app</a> instead.';", "st.innerHTML = '无法从此处发送消息。请<a href=\"' + m + '\">在您的邮件应用中打开</a>。';"],
];

function transformPage(abs, rel) {
  const html = fs.readFileSync(abs, 'utf8');
  const { root: tree } = L.parse(html);
  const body = L.findAll(tree, n => n.tag === 'body')[0];
  if (!body) return null;
  const isRefs = rel === 'read/references/index.html';
  const blocks = P.collectBlocks(body, { skip: n => isRefs && L.hasClass(n, 'reflist') });
  const svgs = P.collectSvgBlocks(body, { skip: n => isRefs && L.hasClass(n, 'reflist') });
  const allBlocks = [...blocks, ...svgs];
  const edits = [];
  const blockRanges = [];
  for (const b of allBlocks) {
    const n = b.node;
    const innerStart = n.start + n.raw.length;
    const innerEnd = n.end - ((n.closeRaw || '').length);
    blockRanges.push([innerStart, innerEnd]);
    const zh = zhMap.get(b.text);
    if (zh === undefined) {
      if (!missingKeys.has(b.text)) missingKeys.set(b.text, new Set());
      missingKeys.get(b.text).add(rel + ':block');
      continue;
    }
    edits.push({ start: innerStart, end: innerEnd, text: reconstructSafe(zh, b.tokens, false), kind: 'block' });
  }
  const inBlockRange = (s, e) => blockRanges.some(([a, b]) => s >= a && e <= b);
  // attributes
  for (const a of P.collectAttrs(body)) {
    const n = a.node;
    if (inBlockRange(n.start, n.end)) continue;
    const { text, tokens } = P.tokenizeBlock(a.value);
    const zh = zhMap.get(text);
    if (zh === undefined) {
      if (!missingKeys.has(text)) missingKeys.set(text, new Set());
      missingKeys.get(text).add(rel + ':attr');
      continue;
    }
    const newVal = reconstructSafe(zh, tokens, true);
    const an = a.attr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(\\s' + an + '\\s*=\\s*")([^"]*)(")');
    const m = n.raw.match(re);
    if (!m) continue;
    const valStart = n.start + m.index + m[1].length;
    const valEnd = valStart + m[2].length;
    edits.push({ start: valStart, end: valEnd, text: newVal, kind: 'attr' });
  }
  // head title + meta
  const head = L.findAll(tree, n => n.tag === 'head')[0];
  if (head) {
    for (const n of L.findAll(head, x => x.tag === 'title')) {
      const raw = L.textContent(n);
      const zh = lookup(raw, rel + ':title');
      if (zh !== null) {
        const { tokens } = P.tokenizeBlock(raw);
        const s = n.start + n.raw.length, e = n.end - ((n.closeRaw || '').length);
        edits.push({ start: s, end: e, text: reconstructSafe(zh, tokens, false), kind: 'title' });
      }
    }
    for (const n of L.findAll(head, x => x.tag === 'meta' && /^(description|og:title|og:description)$/.test(L.attr(x, 'name') || L.attr(x, 'property') || ''))) {
      const v = L.attr(n, 'content');
      if (!v || !/[A-Za-z]{2,}/.test(v)) continue;
      const zh = lookup(v, rel + ':meta');
      if (zh === null) continue;
      const { tokens } = P.tokenizeBlock(v);
      const newVal = reconstructSafe(zh, tokens, true);
      const m = n.raw.match(/(\bcontent\s*=\s*")([^"]*)(")/);
      if (!m) continue;
      const valStart = n.start + m.index + m[1].length;
      edits.push({ start: valStart, end: valStart + m[2].length, text: newVal, kind: 'meta' });
    }
  }
  // inline JSON scripts
  const scriptRe = /<script([^>]*)>([\s\S]*?)<\/script>/g; let sm;
  const t = makeTFor(rel + ':json');
  while ((sm = scriptRe.exec(html))) {
    const attrs = sm[1], bodyTxt = sm[2];
    if (!/type\s*=\s*["']application\/json["']/.test(attrs)) continue;
    let j; try { j = JSON.parse(bodyTxt); } catch (e) { continue; }
    const isHome = /id\s*=\s*["']home-data["']/.test(attrs);
    const out = transformInlineJson(j, isHome, t);
    const contentStart = sm.index + sm[0].indexOf('>') + 1;
    edits.push({ start: contentStart, end: contentStart + bodyTxt.length, text: JSON.stringify(out), kind: 'json' });
  }
  // apply edits descending with overlap check
  edits.sort((a, b) => b.start - a.start);
  let prevStart = Infinity;
  let out = html;
  for (const ed of edits) {
    if (ed.end > prevStart) {
      console.warn('overlap skip', rel, ed.kind, ed.start, ed.end, 'prevStart', prevStart);
      continue;
    }
    out = out.slice(0, ed.start) + ed.text + out.slice(ed.end);
    prevStart = ed.start;
  }
  // language attr
  out = out.replace('<html lang="en"', '<html lang="zh-CN"');
  // internal link rewrite for href / data-url
  out = out.replace(/\b(href|data-url)="(\/(?:read|explore|team|contribute|authors|cite)(?:\/[^"]*)?|\/#[^"]*)"/g, (m, a, u) => `${a}="/zh${u}"`);
  out = out.replace(/\b(href|data-url)="\/"/g, '$1="/zh/"');
  // contribute page inline script strings + form redirect
  if (rel === 'contribute/index.html') {
    for (const [en, zh] of CONTRIB_SCRIPT_REPL) {
      if (out.includes(en)) out = out.split(en).join(zh);
    }
    out = out.replace('https://spatial-agi.github.io/contribute/#contact', 'https://spatial-agi.github.io/zh/contribute/#contact');
  }
  // remove any language switcher inherited from the English page, then insert the Chinese-page switcher
  out = out.replace(/<a class="langbtn"[^>]*>[^<]*<\/a>\s*/g, '');
  // insert static language switcher before the search button
  const enHref = rel === 'index.html' ? '/' : '/' + rel.replace(/index\.html$/, '');
  const langAnchor = `<a class="langbtn" href="${enHref}" data-lang="en" hreflang="en" title="Switch to English">English</a>\n      `;
  if (out.includes('<button class="searchbtn"')) out = out.replace('<button class="searchbtn"', langAnchor + '<button class="searchbtn"');
  else out = out.replace('</header>', `  ${langAnchor}</header>`);
  out = out.replace(/site\.css\?v=approved9/g, 'site.css?v=zh1').replace(/reader\.js\?v=approved4142/g, 'reader.js?v=zh1');
  if (rel === '404.html') {
    // The English 404 page redirects /zh/* misses to /zh/404.html; remove that redirect from the Chinese 404 itself.
    out = out.replace(/<script>try\{if\(location\.pathname\.indexOf\('\/zh\/'\)===0[\s\S]*?<\/script>\s*/g, '');
  }
  return out;
}

// ---------- build pages into /zh ----------
const pages = P.listPages();
const zhTitles = new Map(); // for search index
let built = 0;
const skipRel = new Set(['authors/index.html', 'cite/index.html']);
for (const abs of pages) {
  const rel = path.relative(root, abs).split(path.sep).join('/');
  if (skipRel.has(rel)) continue;
  const zhHtml = transformPage(abs, rel);
  if (!zhHtml) continue;
  const outPath = path.join(zhDir, rel);
  if (!DRY) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, zhHtml, 'utf8');
  }
  built++;
}
if (!DRY) {
  // zh redirect stubs for authors / cite
  for (const [rel, target] of [['authors/index.html', '/zh/team/'], ['cite/index.html', '/zh/#cite']]) {
    const p = path.join(zhDir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>已移动</title><link rel="canonical" href="${target}"><meta http-equiv="refresh" content="0; url=${target}"><script>location.replace("${target}" + location.hash)</script><a href="${target}">${target}</a>`, 'utf8');
  }
}
console.log('zh pages built:', built, 'missing keys:', missingKeys.size, 'missing jobs:', missingJobs.length);

// ---------- build localized data files ----------
if (!DRY && missingKeys.size === 0) {
  fs.mkdirSync(dataZhDir, { recursive: true });
  const tZh = makeTFor('data');
  const dataFiles = ['toc.json', 'xref.json', 'gallery.json', 'datasets.json', 'dtables.json', 'milestones.json', 'terms.json', 'tools.json', 'widgets.json'];
  let zhToc = null;
  for (const f of dataFiles) {
    const j = JSON.parse(fs.readFileSync(path.join(root, 'data', f), 'utf8'));
    const o = P.transformData(f, j, tZh);
    if (f === 'toc.json') zhToc = o;
    fs.writeFileSync(path.join(dataZhDir, f), JSON.stringify(o), 'utf8');
  }
  // fix tools.json mention titles from zh toc
  if (zhToc) {
    const titleBySlug = new Map();
    const add = (slug, title) => { if (slug && title) titleBySlug.set(slug, title); };
    for (const [k, v] of Object.entries(zhToc.titles || {})) add(k, v);
    const toolsPath = path.join(dataZhDir, 'tools.json');
    const tools = JSON.parse(fs.readFileSync(toolsPath, 'utf8'));
    for (const tool of tools) for (const m of tool.mentions || []) {
      if (m.slug && titleBySlug.has(m.slug)) m.title = titleBySlug.get(m.slug);
    }
    fs.writeFileSync(toolsPath, JSON.stringify(tools), 'utf8');
  }
  console.log('wrote localized data files');
}

// ---------- search quick + search index (needs zh pages + zh data) ----------
if (!DRY && missingKeys.size === 0 && !missingJobs.length) {
  const toc = JSON.parse(fs.readFileSync(path.join(dataZhDir, 'toc.json'), 'utf8'));
  const gallery = JSON.parse(fs.readFileSync(path.join(dataZhDir, 'gallery.json'), 'utf8'));
  const xref = JSON.parse(fs.readFileSync(path.join(dataZhDir, 'xref.json'), 'utf8'));
  const terms = JSON.parse(fs.readFileSync(path.join(dataZhDir, 'terms.json'), 'utf8'));
  const refs = JSON.parse(fs.readFileSync(path.join(root, 'data', 'refs.json'), 'utf8'));
  const norm = s => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const quick = [];
  const addSec = (n, t, url, extra = '') => quick.push({ k: 'sec', n: n || '', t: t || '', url: url, s: norm(`${n || ''} ${t || ''} ${extra}`) });
  const frontUrls = { preface: '/zh/read/preface/', notation: '/zh/read/notation/', glossary: '/zh/read/glossary/' };
  for (const f of toc.front || []) addSec('', toc.titles[f], frontUrls[f] || '/zh/read/' + f + '/');
  addSec('', toc.titles['contributions'] || '作者贡献', '/zh/read/contributions/');
  addSec('', toc.titles['references'] || '参考文献', '/zh/read/references/');
  for (const p of toc.parts || []) {
    addSec('', p.title, `/zh/read/${p.slug}/`, p.roman);
    for (const c of p.chapters || []) {
      addSec(c.num, c.title, `/zh/read/${c.slug}/`);
      for (const s of c.sections || []) {
        addSec(s.num, s.title, `/zh/read/${s.slug}/`);
        for (const ss of s.subs || []) addSec(ss.num, ss.title, `/zh/read/${s.slug}/#${ss.id}`);
      }
    }
  }
  const figUrls = new Set();
  for (const [id, x] of Object.entries(xref)) {
    if (x.url) figUrls.add(P.zhUrl(x.url));
  }
  for (const g of gallery) {
    const u = P.zhUrl(g.url);
    if (figUrls.has(u)) continue; // already covered by the xref entry (same caption, avoids duplicates)
    quick.push({ k: 'fig', n: g.label || '', t: g.caption || '', url: u, s: norm(`${g.label || ''} ${g.caption || ''}`) });
  }
  for (const [id, x] of Object.entries(xref)) {
    if (x.kind !== 'table' && x.kind !== 'figure') continue;
    if (!x.caption && !x.label) continue;
    quick.push({ k: 'fig', n: x.label || '', t: x.caption || '', url: P.zhUrl(x.url), s: norm(`${x.label || ''} ${x.caption || ''}`) });
  }
  for (const term of terms.glossary || []) {
    quick.push({ k: 'term', n: '', t: term.term || '', url: P.zhUrl(term.url || ''), s: norm(`${term.term || ''} ${term.desc || ''}`) });
  }
  for (const r of Object.values(refs)) {
    quick.push({ k: 'ref', n: '', t: r.t || '', url: '/zh/read/references/#ref-' + r.n, s: norm(`${r.t || ''} ${(r.a || []).join(' ')} ${r.v || ''} ${r.y || ''}`) });
  }
  fs.writeFileSync(path.join(dataZhDir, 'search-quick.json'), JSON.stringify(quick), 'utf8');

  // full-text zh search index from built zh pages
  const idx = [];
  const zhPages = P.listPages().filter(f => !skipRel.has(path.relative(root, f).split(path.sep).join('/')));
  for (const abs of zhPages) {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    const zAbs = path.join(zhDir, rel);
    if (!fs.existsSync(zAbs)) continue;
    const h = fs.readFileSync(zAbs, 'utf8');
    const { root: tree } = L.parse(h);
    const titleEl = L.findAll(tree, n => n.tag === 'title')[0];
    const h1 = L.findAll(tree, n => n.tag === 'h1')[0];
    let title = h1 ? P.L.decodeEntities(L.textContent(h1)).replace(/\s+/g, ' ').trim() : '';
    if (!title && titleEl) title = L.textContent(titleEl).replace(/\s*·\s*空间智能手册\s*$/, '').trim();
    const art = L.findAll(tree, n => n.tag === 'article')[0];
    const main = L.findAll(tree, n => n.tag === 'div' && L.attr(n, 'id') === 'main')[0];
    const scope = art || main || L.findAll(tree, n => n.tag === 'body')[0];
    let txt = '';
    const skipTags = new Set(['script', 'style', 'svg', 'math', 'nav', 'aside', 'header', 'footer', 'noscript']);
    const walk = (n) => {
      if (n.type === 'text') { txt += n.raw + ' '; return; }
      if (n.type === 'el') { if (skipTags.has(n.tag)) return; for (const c of n.children || []) walk(c); }
    };
    if (scope) walk(scope);
    let s = norm(P.L.decodeEntities(txt).replace(/\s+/g, ' ').trim()).slice(0, 20000);
    if (!s) continue;
    const url = rel === 'index.html' ? '/zh/' : '/zh/' + rel.replace(/index\.html$/, '');
    idx.push({ url, t: title || toc.titles.x || '空间智能手册', s });
  }
  fs.writeFileSync(path.join(dataZhDir, 'search-index.json'), JSON.stringify(idx), 'utf8');
  console.log('wrote zh search-quick:', quick.length, 'search-index docs:', idx.length);
}

// ---------- add language switcher to English pages ----------
if (!DRY) {
  let added = 0;
  for (const abs of pages) {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    if (skipRel.has(rel)) continue;
    let h = fs.readFileSync(abs, 'utf8');
    h = h.replace(/site\.css\?v=approved9/g, 'site.css?v=zh1').replace(/reader\.js\?v=approved4142/g, 'reader.js?v=zh1');
    if (!h.includes('class="langbtn"')) {
      let zhHref;
      if (rel === 'index.html') zhHref = '/zh/';
      else if (rel === '404.html') zhHref = '/zh/404.html';
      else zhHref = '/zh/' + rel.replace(/index\.html$/, '');
      const anchor = `<a class="langbtn" href="${zhHref}" data-lang="zh" hreflang="zh-CN" title="切换到中文">中文</a>\n      `;
      if (h.includes('<button class="searchbtn"')) h = h.replace('<button class="searchbtn"', anchor + '<button class="searchbtn"');
      else h = h.replace('</header>', `  ${anchor}</header>`);
      added++;
    }
    if (rel === '404.html' && !h.includes("location.replace('/zh/404.html'")) {
      h = h.replace('<head>', `<head>\n<script>try{if(location.pathname.indexOf('/zh/')===0||localStorage.getItem('si-lang')==='zh')location.replace('/zh/404.html'+location.search)}catch(e){}</script>`);
    }
    fs.writeFileSync(abs, h, 'utf8');
  }
  console.log('EN pages updated with switcher:', added);
}

// ---------- report missing ----------
if (missingKeys.size) {
  console.log('\nMISSING KEYS:', missingKeys.size);
  let i = 0;
  for (const [k, v] of missingKeys) {
    console.log('  [' + k.slice(0, 100) + '] @ ' + [...v].slice(0, 2).join(', '));
    if (++i >= 30) break;
  }
}

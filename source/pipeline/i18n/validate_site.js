const fs = require('fs');
const path = require('path');
const P = require('./pipeline_lib');
const L = P.L;
const root = P.root;
const zhDir = path.join(root, 'zh');

let errors = [], warnings = [];
const err = (m) => { errors.push(m); };
const warn = (m) => { warnings.push(m); };

function urlToFile(url, isZh) {
  let u = url.split('#')[0].split('?')[0];
  if (!u) return null;
  try { u = decodeURIComponent(u); } catch (e) {}
  if (u.startsWith('/zh/')) {
    const rel = u.slice(4) || '';
    const p = path.join(zhDir, rel);
    return u.endsWith('/') ? path.join(p, 'index.html') : (fs.existsSync(p) && fs.statSync(p).isDirectory() ? path.join(p, 'index.html') : p);
  }
  if (u.startsWith('/')) {
    const rel = u.slice(1);
    const p = path.join(root, rel);
    return u.endsWith('/') ? path.join(p, 'index.html') : (fs.existsSync(p) && fs.statSync(p).isDirectory() ? path.join(p, 'index.html') : p);
  }
  return null;
}

const pages = P.listPages();
const skipRel = new Set(['authors/index.html', 'cite/index.html']);
let checked = 0, totalCjk = 0;
const anchorOf = (tree) => {
  const out = [];
  L.walk(tree, n => { if (n.type === 'el') { const id = L.attr(n, 'id'); if (id) out.push(id); } });
  return out;
};
const srcOf = (tree, tag) => {
  const out = [];
  L.walk(tree, n => { if (n.type === 'el' && n.tag === tag) { const s = L.attr(n, 'src'); if (s) out.push(s); } });
  return out;
};
const seqEq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

for (const abs of pages) {
  const rel = path.relative(root, abs).split(path.sep).join('/');
  if (skipRel.has(rel)) {
    const stub = path.join(zhDir, rel);
    if (!fs.existsSync(stub)) err('missing zh redirect stub: ' + rel);
    continue;
  }
  const zAbs = path.join(zhDir, rel);
  if (!fs.existsSync(zAbs)) { err('missing zh page: ' + rel); continue; }
  checked++;
  const enHtml = fs.readFileSync(abs, 'utf8');
  const zhHtml = fs.readFileSync(zAbs, 'utf8');
  if (!/<html[^>]*lang="zh-CN"/.test(zhHtml)) err('zh html lang not set: ' + rel);
  if (/\{\{\d+\}\}/.test(zhHtml)) err('leftover placeholder in zh page: ' + rel);
  if (/\{\{\d+\}\}/.test(enHtml)) err('leftover placeholder in EN page: ' + rel);
  // parse
  const { root: enTree } = L.parse(enHtml);
  const { root: zhTree } = L.parse(zhHtml);
  // structure: ids / imgs / math / scripts / styles / links counts
  const enAnchors = anchorOf(enTree), zhAnchors = anchorOf(zhTree);
  const sortedEn = enAnchors.slice().sort(), sortedZh = zhAnchors.slice().sort();
  if (!seqEq(sortedEn, sortedZh)) {
    const miss = sortedEn.filter(x => !sortedZh.includes(x)).slice(0, 5);
    const extra = sortedZh.filter(x => !sortedEn.includes(x)).slice(0, 5);
    err(`id set differs in ${rel}: missing=${miss.join(',')} extra=${extra.join(',')} (${enAnchors.length} vs ${zhAnchors.length})`);
  }
  const enImgs = srcOf(enTree, 'img'), zhImgs = srcOf(zhTree, 'img');
  if (!seqEq(enImgs, zhImgs)) err('img src sequence differs: ' + rel);
  const countTag = (tree, tag) => { let c = 0; L.walk(tree, n => { if (n.type === 'el' && n.tag === tag) c++; }); return c; };
  for (const tag of ['math', 'svg', 'script', 'link']) {
    if (rel === '404.html' && tag === 'script') continue; // EN 404 carries the /zh/ redirect helper
    if (countTag(enTree, tag) !== countTag(zhTree, tag)) err(`count <${tag}> differs in ${rel}: ${countTag(enTree, tag)} vs ${countTag(zhTree, tag)}`);
  }
  // lang switcher
  const zhBtnCount = (zhHtml.match(/<a class="langbtn"/g) || []).length;
  const enBtnCount = (enHtml.match(/<a class="langbtn"/g) || []).length;
  if (zhBtnCount !== 1) err(`expected exactly 1 langbtn in zh page ${rel}, got ${zhBtnCount}`);
  if (enBtnCount !== 1) err(`expected exactly 1 langbtn in EN page ${rel}, got ${enBtnCount}`);
  const langbtn = /<a class="langbtn"[^>]*href="([^"]+)"[^>]*data-lang="([^"]+)"/.exec(zhHtml);
  if (!langbtn) err('missing langbtn in zh page: ' + rel);
  else {
    const target = urlToFile(langbtn[1], false);
    if (!target || !fs.existsSync(target)) err(`zh langbtn href broken in ${rel}: ${langbtn[1]}`);
  }
  const enbtn = /<a class="langbtn"[^>]*href="([^"]+)"[^>]*data-lang="([^"]+)"/.exec(enHtml);
  if (!enbtn) err('missing langbtn in EN page: ' + rel);
  else {
    const target = urlToFile(enbtn[1], true);
    if (!target || !fs.existsSync(target)) err(`EN langbtn href broken in ${rel}: ${enbtn[1]}`);
  }
  // zh page internal links must be prefixed; all local links resolve
  const checkLinks = (tree, isZhPage) => {
    L.walk(tree, n => {
      if (n.type !== 'el') return;
      if (isZhPage && L.hasClass(n, 'langbtn')) return;
      for (const an of ['href', 'src', 'data-url']) {
        const v = L.attr(n, an);
        if (!v) continue;
        if (v.startsWith('http:') || v.startsWith('https:') || v.startsWith('mailto:') || v.startsWith('#') || v.startsWith('data:')) continue;
        if (isZhPage && /^\/(read|explore|team|contribute|authors|cite)(\/|$)/.test(v)) err(`unprefixed internal link in zh page ${rel}: ${an}=${v}`);
        if (v.startsWith('/')) {
          const f = urlToFile(v, isZhPage);
          if (!f || !fs.existsSync(f)) err(`broken local link in ${isZhPage ? 'zh' : 'en'} page ${rel}: ${an}=${v} -> ${f}`);
        }
      }
    });
  };
  checkLinks(zhTree, true);
  checkLinks(enTree, false);
  // CJK presence for visible content pages (skip pure-redirect-like / tiny)
  const cjk = (zhHtml.match(/[\u4e00-\u9fff]/g) || []).length;
  totalCjk += cjk;
  if (rel === 'read/references/index.html') { if (cjk < 20) warn('low CJK on references page: ' + cjk); }
  else if (rel === 'authors/index.html' || rel === 'cite/index.html') { /* skip */ }
  else if (cjk < 10) err('too little Chinese in zh page: ' + rel + ' cjk=' + cjk);
  // title translated
  const titleM = zhHtml.match(/<title>([^<]*)<\/title>/);
  if (titleM && !/[\u4e00-\u9fff]/.test(titleM[1])) err('title not translated: ' + rel + ' => ' + titleM[1]);
  // inline JSON validity
  const jsonRe = /<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/g; let jm;
  while ((jm = jsonRe.exec(zhHtml))) {
    try { JSON.parse(jm[1]); } catch (e) { err('invalid inline JSON in zh page ' + rel + ': ' + e.message); }
  }
}
console.log('zh pages checked:', checked);

// data/zh validation
const dataZhDir = path.join(root, 'data', 'zh');
for (const f of ['toc.json', 'xref.json', 'gallery.json', 'datasets.json', 'dtables.json', 'milestones.json', 'terms.json', 'tools.json', 'widgets.json', 'search-quick.json', 'search-index.json']) {
  const p = path.join(dataZhDir, f);
  if (!fs.existsSync(p)) { err('missing data/zh/' + f); continue; }
  try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); if (Array.isArray(j) && f !== 'toc.json' ? j.length === 0 : false) err('empty data/zh/' + f); } catch (e) { err('invalid JSON data/zh/' + f + ': ' + e.message); }
}
const idx = JSON.parse(fs.readFileSync(path.join(dataZhDir, 'search-index.json'), 'utf8'));
console.log('search index docs:', idx.length, 'search index bytes:', fs.statSync(path.join(dataZhDir, 'search-index.json')).size);
for (const d of idx) {
  const f = urlToFile(d.url, true);
  if (!f || !fs.existsSync(f)) err('search index broken url: ' + d.url);
  if (!/[\u4e00-\u9fff]/.test(d.t + d.s)) warn('search doc without CJK: ' + d.url);
}

// JS syntax checked separately; report
const jsFiles = fs.readdirSync(path.join(root, 'assets', 'js')).filter(f => f.endsWith('.js'));
console.log('js files:', jsFiles.join(', '));
console.log('\n===== SITE VALIDATION =====');
console.log('pages checked:', checked, 'total CJK chars:', totalCjk);
console.log('errors:', errors.length);
errors.slice(0, 60).forEach(e => console.log('  ERROR:', e));
console.log('warnings:', warnings.length);
warnings.slice(0, 40).forEach(w => console.log('  WARN:', w));
process.exit(errors.length ? 1 : 0);

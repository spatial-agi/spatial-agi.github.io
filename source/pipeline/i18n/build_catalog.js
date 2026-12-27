const fs = require('fs');
const path = require('path');
const P = require('./pipeline_lib');
const L = P.L;
const { root, work } = P;

const jobsDir = path.join(work, 'jobs');
fs.mkdirSync(jobsDir, { recursive: true });

const catalog = [];
const keyToId = new Map();
const stats = { blocks: 0, svg: 0, attrs: 0, data: 0, inline: 0 };
function addKey(text, src) {
  if (typeof text !== 'string') return;
  if (!/[A-Za-z]{2,}/.test(L.decodeEntities(text.replace(/\{\{\d+\}\}/g, ' ')))) return;
  if (!keyToId.has(text)) {
    keyToId.set(text, catalog.length);
    catalog.push(text);
  }
}
function addRaw(raw, src) {
  if (typeof raw !== 'string' || !/[A-Za-z]{2,}/.test(L.decodeEntities(raw))) return;
  const { text } = P.tokenizeBlock(raw);
  addKey(text, src);
}

const pages = P.listPages();
for (const abs of pages) {
  const rel = path.relative(root, abs).replace(/\\/g, '/');
  const html = fs.readFileSync(abs, 'utf8');
  const { root: tree } = L.parse(html);
  const body = L.findAll(tree, n => n.tag === 'body')[0];
  if (!body) {
    // redirect pages: collect title/meta strings
    const titles = L.findAll(tree, n => n.tag === 'title');
    for (const t of titles) { const raw = L.textContent(t).trim(); if (raw) addRaw(raw, rel + ':title'); }
    continue;
  }
  const isRefs = rel === 'read/references/index.html';
  const blocks = P.collectBlocks(body, { skip: n => isRefs && L.hasClass(n, 'reflist') });
  for (const b of blocks) { stats.blocks++; addKey(b.text, rel + ':block'); }
  const svgs = P.collectSvgBlocks(body, { skip: n => isRefs && L.hasClass(n, 'reflist') });
  for (const b of svgs) { stats.svg++; addKey(b.text, rel + ':svg'); }
  const attrs = P.collectAttrs(body);
  for (const a of attrs) { stats.attrs++; addRaw(a.value, rel + ':attr'); }
  // inline JSON strings
  const inline = P.collectInlineJsonStrings(html);
  for (const s of inline) { stats.inline++; addRaw(s, rel + ':inline'); }
  // head: title, meta description, og:title, og:description
  const head = L.findAll(tree, n => n.tag === 'head')[0];
  if (head) {
    for (const n of L.findAll(head, x => x.tag === 'title' || (x.tag === 'meta' && /^(description|og:title|og:description)$/.test(L.attr(x, 'name') || L.attr(x, 'property') || '')))) {
      if (n.tag === 'title') { const tx = L.textContent(n).trim(); if (/[A-Za-z]{2,}/.test(tx)) addRaw(tx, rel + ':title'); }
      else { const c = L.attr(n, 'content'); if (c && /[A-Za-z]{2,}/.test(c)) addRaw(c, rel + ':meta'); }
    }
  }
}

// data JSON files
const dataFiles = ['toc.json', 'xref.json', 'gallery.json', 'datasets.json', 'dtables.json', 'milestones.json', 'terms.json', 'tools.json', 'widgets.json'];
for (const f of dataFiles) {
  const j = JSON.parse(fs.readFileSync(path.join(root, 'data', f), 'utf8'));
  const strs = P.collectDataStrings(f, j);
  for (const s of strs) { stats.data++; addRaw(s, 'data/' + f); }
}

console.log('stats', stats, 'catalog size', catalog.length);
let totalWords = 0;
const wordCounts = catalog.map(s => (s.replace(/\{\{\d+\}\}/g, ' ').match(/[A-Za-z][A-Za-z'’-]+/g) || []).length);
totalWords = wordCounts.reduce((a, b) => a + b, 0);
console.log('total catalog words', totalWords);

// save catalog
fs.writeFileSync(path.join(work, 'catalog.json'), JSON.stringify(catalog, null, 2));

// chunk into jobs (by word count, max entries)
const MAX_WORDS = 2800, MAX_ENTRIES = 220, MAX_CHARS = 24000;
const jobs = [];
let cur = [], curWords = 0, curChars = 0;
for (let i = 0; i < catalog.length; i++) {
  const w = wordCounts[i], c = catalog[i].length;
  if (cur.length && (curWords + w > MAX_WORDS || cur.length >= MAX_ENTRIES || curChars + c > MAX_CHARS)) {
    jobs.push({ start: i - cur.length, end: i, count: cur.length, words: curWords, chars: curChars });
    cur = []; curWords = 0; curChars = 0;
  }
  cur.push(catalog[i]); curWords += w; curChars += c;
}
if (cur.length) jobs.push({ start: catalog.length - cur.length, end: catalog.length, count: cur.length, words: curWords, chars: curChars });

fs.mkdirSync(jobsDir, { recursive: true });
const manifest = [];
jobs.forEach((job, idx) => {
  const n = String(idx + 1).padStart(3, '0');
  const file = 'job_' + n + '.json';
  fs.writeFileSync(path.join(jobsDir, file), JSON.stringify(catalog.slice(job.start, job.end), null, 2));
  manifest.push({ job: idx + 1, file, start: job.start, end: job.end, count: job.count, words: job.words });
});
fs.writeFileSync(path.join(work, 'jobs_manifest.json'), JSON.stringify(manifest, null, 2));
console.log('jobs', manifest.length);
console.log('word range per job: min', Math.min(...manifest.map(m => m.words)), 'max', Math.max(...manifest.map(m => m.words)));
console.log('entries range:', Math.min(...manifest.map(m => m.count)), Math.max(...manifest.map(m => m.count)));

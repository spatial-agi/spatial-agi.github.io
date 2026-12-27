const fs = require('fs');
const path = require('path');
const L = require('./lib');

const root = 'D:/CodeSpace/spatial-agi.github.io';
const work = 'C:/Users/Administrator/AppData/Local/Temp/site-i18n';

const LEAF_TAGS = new Set(['p', 'li', 'td', 'th', 'figcaption', 'caption', 'summary', 'dt', 'dd', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const SKIP_TAGS = new Set(['script', 'style', 'math', 'code', 'pre', 'noscript', 'template', 'textarea']);
const PROTECT_CLASSES = ['secnum', 'cap-tag', 'anchor', 'cite', 'xref', 'ltx_note_mark', 'ltx_ref', 'ltx_tag_equation'];

function isProtectedEl(n) {
  if (n.type !== 'el') return false;
  if (SKIP_TAGS.has(n.tag)) return true;
  if (n.tag === 'svg') return true;
  if (n.tag === 'a' && (L.hasClass(n, 'cite') || L.hasClass(n, 'xref') || L.hasClass(n, 'anchor'))) return true;
  if (n.tag === 'cite') return true;
  if (n.tag === 'sup' && (L.hasClass(n, 'fn') || L.hasClass(n, 'ltx_note_mark'))) return true;
  if (n.tag === 'span') for (const c of PROTECT_CLASSES) if (L.hasClass(n, c)) return true;
  if (['img', 'br', 'hr', 'input', 'kbd'].includes(n.tag)) return true;
  return false;
}

function innerHtmlOf(node) {
  let s = '';
  for (const c of node.children || []) {
    if (c.type === 'el') s += c.raw + innerHtmlOf(c) + (c.closeRaw || '');
    else s += c.raw;
  }
  return s;
}

function tokMark(i) { return '{{' + i + '}}'; }
function isTok(s) { return /^\{\{\d+\}\}$/.test(s); }

function tokenizeBlock(innerHtml) {
  const toks = L.tokenize(innerHtml);
  const tokens = [];
  const addTok = (raw) => { const i = tokens.length; tokens.push(raw); return tokMark(i); };
  let out = '';
  let i = 0;
  while (i < toks.length) {
    const t = toks[i];
    if (t.type === 'text') { out += t.raw; i++; continue; }
    if (t.type === 'comment' || t.type === 'decl' || t.type === 'rawtext') { out += addTok(t.raw); i++; continue; }
    if (t.type === 'open') {
      let closeIdx = -1;
      if (!t.selfClose) {
        let depth = 0;
        for (let j = i + 1; j < toks.length; j++) {
          const u = toks[j];
          if (u.type === 'open' && u.name === t.name && !u.selfClose) depth++;
          else if (u.type === 'close' && u.name === t.name) { if (depth === 0) { closeIdx = j; break; } depth--; }
        }
      }
      const tagName = t.name, raw = t.raw;
      const protectedEl = SKIP_TAGS.has(tagName) || tagName === 'svg'
        || ['img', 'br', 'hr', 'input', 'kbd'].includes(tagName)
        || (tagName === 'a' && /class="[^"]*\b(cite|xref|anchor)\b/.test(raw))
        || tagName === 'cite'
        || (tagName === 'sup' && /class="[^"]*\b(fn|ltx_note_mark)\b/.test(raw))
        || (tagName === 'span' && /class="[^"]*\b(secnum|cap-tag|anchor|cite|xref|ltx_note_mark|ltx_tag_equation)\b/.test(raw));
      if (protectedEl) {
        let rawAll = raw;
        if (closeIdx >= 0) rawAll = innerHtml.slice(t.start, toks[closeIdx].end);
        if (tagName === 'span' && /class="[^"]*\bcap-tag\b/.test(raw)) {
          rawAll = rawAll.replace(/>Figure\s+/g, '>图 ').replace(/>Table\s+/g, '>表 ');
        }
        out += addTok(rawAll);
        i = closeIdx >= 0 ? closeIdx + 1 : i + 1;
        continue;
      }
      out += addTok(raw); i++; continue;
    }
    if (t.type === 'close') { out += addTok(t.raw); i++; continue; }
    i++;
  }
  // entities -> tokens
  out = out.replace(/&(?:[a-zA-Z][a-zA-Z0-9]+|#\d+|#x[0-9a-fA-F]+);/g, m => addTok(m));
  return { text: out.replace(/\s+/g, ' ').trim(), tokens };
}

function reconstruct(translated, tokens) {
  if (typeof translated !== 'string') return translated;
  return translated.replace(/\{\{(\d+)\}\}/g, (m, n) => (tokens[+n] !== undefined ? tokens[+n] : m));
}

function directText(node) {
  let s = '';
  for (const c of node.children || []) if (c.type === 'text') s += c.raw;
  return s;
}
function hasDescLeaf(node) {
  let found = false;
  const walk = (n) => {
    for (const c of n.children || []) {
      if (c.type !== 'el') continue;
      if (LEAF_TAGS.has(c.tag)) { found = true; return; }
      if (SKIP_TAGS.has(c.tag) || c.tag === 'svg') continue;
      walk(c); if (found) return;
    }
  };
  walk(node);
  return found;
}
function hasLetters(s) { return /[A-Za-z]{2,}/.test(L.decodeEntities(s)); }

function collectBlocks(body, opts = {}) {
  const blocks = [];
  const visit = (node) => {
    if (node.type !== 'el') return;
    if (SKIP_TAGS.has(node.tag)) return;
    if (node.tag === 'svg') return;
    if (opts.skip && opts.skip(node)) return;
    if (isProtectedEl(node)) return;
    const isLeaf = LEAF_TAGS.has(node.tag);
    if (isLeaf && hasDescLeaf(node)) {
      for (const c of node.children || []) if (c.type === 'el') visit(c);
      return;
    }
    if (isLeaf) {
      const inner = innerHtmlOf(node);
      const { text, tokens } = tokenizeBlock(inner);
      const vis = text.replace(/\{\{\d+\}\}/g, ' ');
      if (hasLetters(vis)) blocks.push({ node, tag: node.tag, innerHtml: inner, text, tokens });
      return;
    }
    const dt = directText(node);
    if (hasLetters(dt)) {
      const inner = innerHtmlOf(node);
      const { text, tokens } = tokenizeBlock(inner);
      const vis = text.replace(/\{\{\d+\}\}/g, ' ');
      if (hasLetters(vis)) blocks.push({ node, tag: node.tag, innerHtml: inner, text, tokens });
      return;
    }
    for (const c of node.children || []) if (c.type === 'el') visit(c);
  };
  visit(body);
  return blocks;
}

// collect <text> and <title> elements inside svg
function collectSvgBlocks(body, opts = {}) {
  const out = [];
  const visit = (node) => {
    if (node.type !== 'el') return;
    if (opts.skip && opts.skip(node)) return;
    if (node.tag === 'svg') { visitSvg(node); return; }
    for (const c of node.children || []) if (c.type === 'el') visit(c);
  };
  const visitSvg = (node) => {
    if (node.type !== 'el') return;
    if (node.tag === 'text' || node.tag === 'title') {
      const inner = innerHtmlOf(node);
      const { text, tokens } = tokenizeBlock(inner);
      const vis = text.replace(/\{\{\d+\}\}/g, ' ');
      if (hasLetters(vis)) out.push({ node, tag: node.tag, innerHtml: inner, text, tokens });
      return;
    }
    for (const c of node.children || []) if (c.type === 'el') visitSvg(c);
  };
  visit(body);
  return out;
}

const ATTR_NAMES = ['alt', 'title', 'aria-label', 'placeholder', 'data-title', 'data-body'];
function collectAttrs(docTree, opts = {}) {
  const out = [];
  const visit = (node) => {
    if (node.type !== 'el') return;
    if (opts.skip && opts.skip(node)) return;
    if (node.tag === 'script' || node.tag === 'style') return;
    for (const an of ATTR_NAMES) {
      const v = L.attr(node, an);
      if (v && /[A-Za-z]{2,}/.test(L.decodeEntities(v))) out.push({ node, attr: an, value: v });
    }
    for (const c of node.children || []) if (c.type === 'el') visit(c);
  };
  visit(docTree);
  return out;
}

function listPages() {
  const files = [];
  function walk(d) {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (p.endsWith('.html')) files.push(p);
    }
  }
  walk(path.join(root, 'read'));
  for (const d of ['explore', 'team', 'authors', 'cite', 'contribute']) {
    for (const f of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
      const p = path.join(root, d, f.name);
      if (f.isFile() && f.name.endsWith('.html')) files.push(p);
      else if (f.isDirectory() && fs.existsSync(path.join(p, 'index.html'))) files.push(path.join(p, 'index.html'));
    }
  }
  for (const f of ['index.html', '404.html']) files.push(path.join(root, f));
  return [...new Set(files)].sort();
}

// ---- data JSON field selection ----
// Return flat list of strings that must be translated for a data file
function collectDataStrings(file, j) {
  const out = [];
  const add = s => { if (typeof s === 'string' && /[A-Za-z]{2,}/.test(s)) out.push(s); };
  if (file === 'toc.json') {
    for (const k of Object.keys(j.titles || {})) add(j.titles[k]);
    for (const p of j.parts || []) {
      add(p.title); add(p.short);
      for (const c of p.chapters || []) {
        add(c.title);
        for (const s of c.sections || []) {
          add(s.title);
          for (const ss of s.subs || []) add(ss.title);
        }
      }
    }
  } else if (file === 'xref.json') {
    for (const v of Object.values(j)) add(v.caption);
  } else if (file === 'gallery.json') {
    for (const v of j) add(v.caption);
  } else if (file === 'datasets.json') {
    for (const r of j) {
      add(r.group);
      for (const [k, v] of r.attrs || []) { add(k); add(v); }
    }
  } else if (file === 'dtables.json') {
    for (const t of j) { add(t.caption); for (const h of t.header || []) add(h); }
  } else if (file === 'milestones.json') {
    for (const m of j) { add(m.label); add(m.field); }
  } else if (file === 'terms.json') {
    for (const sec of ['glossary', 'notation']) for (const t of j[sec] || []) {
      add(t.term); add(t.term_html); add(t.desc); add(t.desc_html);
    }
  } else if (file === 'tools.json') {
    for (const t of j) { add(t.cat); add(t.desc); }
  } else if (file === 'widgets.json') {
    collectWidgetsStrings(j, add);
  }
  return out;
}

function collectWidgetsStrings(j, add) {
  for (const e of j.eras || []) {
    add(e.name); add(e.years);
    for (const row of e.rows || []) { add(row[0]); add(row[1]); }
  }
  for (const p of j.pins || []) {
    add(p.title);
    for (const s of p.sections || []) add(s.title);
  }
  for (const e of j.eraPins || []) { add(e.name); add(e.space); }
  for (const o of j.operators || []) {
    if (typeof o === 'string') add(o);
    else if (o && typeof o === 'object') { for (const k of ['name', 'label', 'title', 'desc', 'caption']) add(o[k]); }
  }
}

// collect strings from inline JSON scripts (nf-info, home-data)
function collectInlineJsonStrings(html) {
  const out = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/g; let m;
  while ((m = re.exec(html))) {
    const attrs = m[1], body = m[2];
    if (!/type\s*=\s*["']application\/json["']/.test(attrs)) continue;
    let j; try { j = JSON.parse(body); } catch (e) { continue; }
    const isHome = /id\s*=\s*["']home-data["']/.test(attrs);
    const rec = (o) => {
      if (typeof o === 'string') { if (/[A-Za-z]{2,}/.test(o) && !/^https?:\/\//.test(o) && !/^\/read\//.test(o)) out.push(o); return; }
      if (Array.isArray(o)) { o.forEach(rec); return; }
      if (o && typeof o === 'object') {
        if (isHome) {
          // home-data mirrors the widgets.json schema
          collectWidgetsStrings(o, s => { if (typeof s === 'string' && /[A-Za-z]{2,}/.test(s)) out.push(s); });
          // also pick up any other nested human-readable fields (e.g. tiles/news)
          for (const [k, v] of Object.entries(o)) {
            if (['map', 'pins', 'eraPins', 'operators', 'eras', 'partColors'].includes(k)) continue;
            if (typeof v === 'string') { if (/[A-Za-z]{2,}/.test(v) && !/^https?:\/\//.test(v)) out.push(v); }
            else if (v && typeof v === 'object') rec(v);
          }
        } else {
          for (const v of Object.values(o)) rec(v);
        }
      }
    };
    rec(j);
  }
  return out;
}

// translate helper using zhMap
function makeT(zhMap) {
  const t = (raw) => {
    if (typeof raw !== 'string' || !/[A-Za-z]{2,}/.test(raw)) return raw;
    const { text, tokens } = tokenizeBlock(raw);
    const zh = zhMap[text];
    return zh !== undefined ? reconstruct(zh, tokens) : raw;
  };
  return t;
}

function zhUrl(u) {
  if (typeof u !== 'string') return u;
  if (u.startsWith('/read/') || u.startsWith('/explore/') || u.startsWith('/team/') || u.startsWith('/contribute/') || u.startsWith('/authors/') || u.startsWith('/cite/')) return '/zh' + u;
  if (u === '/') return '/zh/';
  if (u.startsWith('/#')) return '/zh' + u;
  return u;
}

// Transform data JSON using t
function transformData(file, j, t) {
  const cl = (v) => JSON.parse(JSON.stringify(v));
  const o = cl(j);
  if (file === 'toc.json') {
    for (const k of Object.keys(o.titles || {})) o.titles[k] = t(o.titles[k]);
    for (const p of o.parts || []) {
      p.title = t(p.title);
      if (p.short) p.short = t(p.short);
      for (const c of p.chapters || []) {
        c.title = t(c.title);
        for (const s of c.sections || []) {
          s.title = t(s.title);
          for (const ss of s.subs || []) ss.title = t(ss.title);
        }
      }
    }
  } else if (file === 'xref.json') {
    for (const v of Object.values(o)) {
      if (v.caption) v.caption = t(v.caption);
      if (v.label) v.label = v.label.replace(/^Figure\s+/, '图 ').replace(/^Table\s+/, '表 ');
      if (v.url) v.url = zhUrl(v.url);
    }
  } else if (file === 'gallery.json') {
    for (const v of o) {
      if (v.caption) v.caption = t(v.caption);
      if (v.label) v.label = v.label.replace(/^Figure\s+/, '图 ').replace(/^Table\s+/, '表 ');
      if (v.url) v.url = zhUrl(v.url);
    }
  } else if (file === 'datasets.json') {
    for (const r of o) {
      if (r.group) r.group = t(r.group);
      r.attrs = (r.attrs || []).map(([k, v]) => [t(k), t(v)]);
      if (r.table) r.table = r.table.replace(/^Table\s+/, '表 ');
      if (r.url) r.url = zhUrl(r.url);
    }
  } else if (file === 'dtables.json') {
    for (const tab of o) {
      if (tab.caption) tab.caption = t(tab.caption);
      tab.header = (tab.header || []).map(t);
      if (tab.label) tab.label = tab.label.replace(/^Table\s+/, '表 ');
      if (tab.url) tab.url = zhUrl(tab.url);
    }
  } else if (file === 'milestones.json') {
    for (const m of o) { m.label = t(m.label); m.field = t(m.field); }
  } else if (file === 'terms.json') {
    const refZh = s => {
      if (typeof s !== 'string') return s;
      let m = s.match(/^Chap\.\s*(\d+)$/); if (m) return '第 ' + m[1] + ' 章';
      m = s.match(/^Sec\.\s*([\d.]+)$/); if (m) return m[1] + ' 节';
      return s;
    };
    for (const sec of ['glossary', 'notation']) for (const item of o[sec] || []) {
      if (sec === 'glossary') { item.term = t(item.term); item.term_html = t(item.term_html); }
      item.desc = t(item.desc); item.desc_html = t(item.desc_html);
      if (item.ref) item.ref = refZh(item.ref);
      if (item.url) item.url = zhUrl(item.url);
    }
  } else if (file === 'tools.json') {
    for (const tool of o) {
      tool.cat = t(tool.cat); tool.desc = t(tool.desc);
    }
  } else if (file === 'widgets.json') {
    transformWidgets(o, t);
  }
  return o;
}

function transformWidgets(o, t) {
  for (const e of o.eras || []) {
    e.name = t(e.name); e.years = t(e.years);
    e.rows = (e.rows || []).map(([k, v]) => [t(k), t(v)]);
    if (e.url) e.url = zhUrl(e.url);
  }
  for (const p of o.pins || []) {
    p.title = t(p.title);
    for (const s of p.sections || []) s.title = t(s.title);
  }
  for (const e of o.eraPins || []) {
    e.name = t(e.name); e.space = t(e.space);
    if (e.url) e.url = zhUrl(e.url);
  }
  if (Array.isArray(o.operators)) {
    for (const op of o.operators) {
      if (typeof op === 'string') continue;
      for (const k of ['name', 'label', 'title', 'desc', 'caption']) if (typeof op[k] === 'string') op[k] = t(op[k]);
    }
  }
}

module.exports = { root, work, L, tokenizeBlock, reconstruct, collectBlocks, collectSvgBlocks, collectAttrs, listPages, collectDataStrings, collectWidgetsStrings, collectInlineJsonStrings, makeT, transformData, transformWidgets, zhUrl, isProtectedEl, innerHtmlOf, hasLetters };

// Shared HTML tokenizer / tree helpers for the site localization pipeline.
const fs = require('fs');
const path = require('path');

const VOID = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
const RAW = new Set(['script','style']);
const SVG_VOID = new Set(['path','rect','circle','polygon','line','use','ellipse','image','stop','polyline','animate','animateTransform','feGaussianBlur','feOffset','feMergeNode','feColorMatrix','feComponentTransfer','feFuncA']);
const SELF_CLOSING_TAGS = new Set([...VOID, ...SVG_VOID]);

function tokenize(html) {
  const toks = [];
  let i = 0, n = html.length;
  while (i < n) {
    if (html[i] === '<') {
      if (html.startsWith('<!--', i)) {
        let j = html.indexOf('-->', i + 4); if (j < 0) j = n - 3;
        toks.push({ type: 'comment', start: i, end: j + 3, raw: html.slice(i, j + 3) }); i = j + 3; continue;
      }
      if (html[i + 1] === '!' || html[i + 1] === '?') {
        let j = html.indexOf('>', i); if (j < 0) j = n - 1;
        toks.push({ type: 'decl', start: i, end: j + 1, raw: html.slice(i, j + 1) }); i = j + 1; continue;
      }
      let j = i + 1, q = null;
      while (j < n) {
        const c = html[j];
        if (q) { if (c === q) q = null; }
        else if (c === '"' || c === "'") q = c;
        else if (c === '>') break;
        j++;
      }
      const raw = html.slice(i, j + 1);
      const close = /^<\//.test(raw);
      const nameM = raw.match(/^<\/?\s*([a-zA-Z][\w:-]*)/);
      const name = nameM ? nameM[1].toLowerCase() : '';
      const selfClose = /\/\s*>$/.test(raw) || (!close && SELF_CLOSING_TAGS.has(name));
      toks.push({ type: close ? 'close' : 'open', name, raw, start: i, end: j + 1, selfClose });
      i = j + 1;
      if (!close && RAW.has(name) && !selfClose) {
        const re = new RegExp('</' + name + '\\s*>', 'i');
        const m = re.exec(html.slice(i));
        const textEnd = m ? i + m.index : n;
        if (textEnd > i) toks.push({ type: 'rawtext', name, raw: html.slice(i, textEnd), start: i, end: textEnd });
        i = textEnd;
      }
    } else {
      let j = html.indexOf('<', i); if (j < 0) j = n;
      if (j === i) j = n; // stray <
      toks.push({ type: 'text', raw: html.slice(i, j), start: i, end: j });
      i = j;
    }
  }
  return toks;
}

function parse(html) {
  const toks = tokenize(html);
  const root = { type: 'root', tag: '#root', attrs: '', raw: '', start: 0, end: html.length, children: [] };
  const stack = [root];
  for (const t of toks) {
    const parent = stack[stack.length - 1];
    if (t.type === 'open') {
      const node = { type: 'el', tag: t.name, raw: t.raw, start: t.start, end: t.end, children: [], parent };
      parent.children.push(node);
      if (!t.selfClose) stack.push(node);
    } else if (t.type === 'close') {
      let k = stack.length - 1;
      while (k > 0 && stack[k].tag !== t.name) k--;
      if (k > 0) {
        stack[k].end = t.end;
        stack[k].closeRaw = t.raw;
        stack.length = k;
      }
    } else if (t.type === 'rawtext') {
      parent.children.push({ type: 'rawtext', tag: t.name, raw: t.raw, start: t.start, end: t.end, parent });
    } else if (t.type === 'text') {
      parent.children.push({ type: 'text', raw: t.raw, start: t.start, end: t.end, parent });
    } else if (t.type === 'comment') {
      parent.children.push({ type: 'comment', raw: t.raw, start: t.start, end: t.end, parent });
    } else if (t.type === 'decl') {
      parent.children.push({ type: 'decl', raw: t.raw, start: t.start, end: t.end, parent });
    }
  }
  return { root, html };
}

function walk(node, fn, skip) {
  if (!node) return;
  if (node.type === 'el' && skip && skip(node)) return;
  fn(node);
  if (node.children) for (const c of node.children) walk(c, fn, skip);
}

function findAll(root, pred, skip) {
  const out = [];
  walk(root, n => { if (n.type === 'el' && pred(n)) out.push(n); }, skip);
  return out;
}

function attr(node, name) {
  const re = new RegExp('\\s' + name + '\\s*=\\s*"([^"]*)"|\\s' + name + "\\s*=\\s*'([^']*)'");
  const m = (node.raw || node.attrs || '').match(re);
  return m ? (m[1] !== undefined ? m[1] : m[2]) : null;
}
function hasClass(node, cls) {
  const c = attr(node, 'class') || '';
  return c.split(/\s+/).includes(cls);
}
function textContent(node, skipPred) {
  if (node.type === 'text' || node.type === 'rawtext') return node.raw;
  if (!node.children) return '';
  let s = '';
  for (const c of node.children) {
    if (c.type === 'el' && skipPred && skipPred(c)) continue;
    s += textContent(c, skipPred);
  }
  return s;
}
function decodeEntities(s) {
  return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)));
}
function htmlToText(html) {
  return decodeEntities(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<svg[\s\S]*?<\/svg>/gi, ' ').replace(/<math[\s\S]*?<\/math>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

module.exports = { tokenize, parse, walk, findAll, attr, hasClass, textContent, decodeEntities, htmlToText, VOID, RAW, SELF_CLOSING_TAGS };

// Bilingual helpers (English / Simplified Chinese) shared by the site scripts.
export const isZh = () => (document.documentElement.lang || '').toLowerCase().startsWith('zh');
export const t = (en, zh) => (isZh() ? zh : en);

// Localized data files live under /data/zh/; citations (refs/bib) are language-neutral.
export function dataUrl(name) {
  if (!isZh()) return '/data/' + name;
  if (name === 'refs.json' || name === 'bib.json') return '/data/' + name;
  return '/data/zh/' + name;
}

// Prefix internal routes with /zh/ on the Chinese site.
export function localUrl(u) {
  if (!isZh() || typeof u !== 'string') return u;
  if (u.startsWith('/zh/')) return u;
  if (u === '/') return '/zh/';
  if (u.startsWith('/#')) return '/zh' + u;
  if (u.startsWith('#') || u.startsWith('http:') || u.startsWith('https:') || u.startsWith('mailto:') || u.startsWith('//')) return u;
  if (/^\/(read|explore|team|contribute|authors|cite)(\/|\?|$)/.test(u)) return '/zh' + u;
  return u;
}

// Persist the chosen language and honor it when landing on the English site.

// Ensure a language toggle exists in the top bar even on pages generated before this script.
export function ensureLangSwitcher() {
  if (typeof document === 'undefined') return;
  const tools = document.querySelector('.topbar-tools');
  if (!tools || tools.querySelector('.langbtn')) return;
  const zh = isZh();
  const p = location.pathname;
  let href;
  if (zh) href = p.replace(/^\/zh(?=\/|$)/, '') || '/';
  else href = p === '/' ? '/zh/' : '/zh' + p;
  href += location.search + location.hash;
  const a = document.createElement('a');
  a.className = 'langbtn';
  a.href = href;
  a.dataset.lang = zh ? 'en' : 'zh';
  a.hreflang = zh ? 'en' : 'zh-CN';
  a.title = zh ? 'Switch to English' : '切换到中文';
  a.textContent = zh ? 'English' : '中文';
  const btn = tools.querySelector('[data-menu]') || tools.querySelector('.searchbtn');
  if (btn) tools.insertBefore(a, btn); else tools.append(a);
}

export function applyLanguagePreference() {
  ensureLangSwitcher();
  try {
    const params = new URLSearchParams(location.search);
    if (params.get('lang') === 'en') localStorage.setItem('si-lang', 'en');
    else if (params.get('lang') === 'zh') localStorage.setItem('si-lang', 'zh');
    const pref = localStorage.getItem('si-lang');
    if (pref === 'zh' && !location.pathname.startsWith('/zh/')) {
      const p = location.pathname;
      if (p === '/' || /^\/(read|explore|team|contribute|authors|cite)(\/|$)/.test(p)) {
        location.replace('/zh' + (p === '/' ? '/' : p) + (location.search || '') + (location.hash || ''));
        return;
      }
    }
  } catch (e) { /* ignore storage errors */ }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-lang]');
    if (!a) return;
    try { localStorage.setItem('si-lang', a.dataset.lang === 'zh' ? 'zh' : 'en'); } catch (err) { /* ignore */ }
  });
}

// Escape helper for search snippets.
export function escHtml(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

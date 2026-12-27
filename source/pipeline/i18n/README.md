# Chinese localization pipeline (zh-CN)

The Chinese site lives under the repository-root `zh/` directory and mirrors every
public route of the English site. Localized data copies live in `data/zh/`.
Bilingual behaviour is implemented by `assets/js/i18n.js` plus small patches in
`site.js`, `reader.js`, `explore.js`, `home.js` and `widgets.js`.

## Files

- `zh_map.json` — the complete EN → ZH translation memory used to regenerate the
  Chinese pages and data. Keys are tokenized HTML/text blocks (placeholders
  `{{0}}`, `{{1}}`, … stand for HTML tags, math, citations and entities).
- `lib.js`, `pipeline_lib.js` — tokenizer/parser, block extraction and data
  transformation helpers.
- `build_catalog.js` — extracts all translatable material (113 HTML pages, inline
  JSON figure data, SVG labels, attributes, and the explore data files) into a
  deduplicated catalog, then splits it into translation jobs.
- `build_zh_site.js` — applies the translation memory and generates   `zh/`, `data/zh/` (toc, xref, gallery, datasets, dtables, milestones, terms,
  tools, widgets, search-quick, search-index), adds the language switcher to the
  English pages and updates internal links.
- `validate_jobs.js`, `validate_site.js` — placeholder/structure validation.

To regenerate from a checkout: run `build_zh_site.js` with the translation
outputs in the path described at the top of the script (or adapt `work` to point
at a directory containing `jobs/`, `out/` and `jobs_manifest.json`).

## Conventions

- Bibliographic data (paper/reference titles, authors, BibTeX) stays in its
  original language; all navigation, prose, captions, tables, glossary entries,
  dataset attributes, tool descriptions, figure labels and UI strings are translated.
- Model/method/dataset/benchmark names, acronyms, math, code and URLs remain in English.
- Search on the Chinese site uses `data/zh/search-quick.json` and
  `data/zh/search-index.json`; the English site keeps the Pagefind index.

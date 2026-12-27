# Spatial Intelligence Handbook — website

Live site: https://spatial-agi.github.io

This branch holds the generated static site (served as is by GitHub Pages) and, under `source/`, everything needed to rebuild it from the LaTeX source of the handbook.

## What is generated from the book

| Output | Source |
|---|---|
| Reader pages (`/read/…`), one per numbered section, plus preface, part and chapter openings, notation, glossary, back matter | LaTeX → LaTeXML → post-processing (`source/pipeline/build_site.py`) |
| Section, figure, table, equation and citation numbers | `main.aux` of the print build (checked by `source/pipeline/verify_numbers.py` and `parity.py`) |
| Literature explorer, references | `main.bib` + `\bibcite` numbers |
| Datasets & benchmarks | the comparison tables of the book |
| Milestones | the TikZ source of Figure 1.3 |
| Figures | the book's figure files, rasterised to WebP |
| Tools & platforms | curated list `source/pipeline/tools_curated.yaml`; every repository is verified on each build |

## Rebuild

Requirements: TeX Live, LaTeXML ≥ 0.8.8, Ghostscript, Poppler (`pdftoppm`), Node (for Pagefind), Python 3.12 with `jinja2 lxml bibtexparser==1.4.3 pillow pyyaml`.

```bash
# the book (Overleaf clone) must sit next to the website folder as ../Spt-Intell-share-paper, compiled (main.pdf, main.aux)
cd source/pipeline
./make.sh            # full rebuild, ~5 minutes
./make.sh --skip-latex   # templates, styles and data only
```

Output goes to `dist/`, which is what this branch contains at its root.

The current content build uses the adjacent `68a98c88a08bb7df63ab76fb` TeX
snapshot. See `source/src/README.md` for the maintained content-only rebuild and
publication workflow and the December 2026 approved figure bundle.

## Chinese version (简体中文)

The site is fully bilingual (English at `/`, Simplified Chinese at `/zh/`).
Every public page — home, reader chapters, figures/tables/equations captions,
glossary and notation, exploration pages, team, contribute and 404 — has a
translated counterpart under `zh/`, and every data file has a localized copy
under `data/zh/` (toc, xref, gallery, datasets, dtables, milestones, terms,
tools, widgets, search-quick, search-index). Bibliographic entries keep their
original titles and authors. The header language toggle switches between the
two trees and remembers the choice in `localStorage`.

Shared scripts (`assets/js/i18n.js` plus small updates to `site.js`,
`reader.js`, `explore.js`, `home.js`, `widgets.js`) provide localized UI strings,
localized data URLs, rewritten internal links and a Chinese client-side search
index. The localization pipeline and translation memory live in
`source/pipeline/i18n/` (see `source/pipeline/i18n/README.md`).
`source/pipeline/package_pages.py` includes `zh/` in the Pages artifact.

## GitHub Pages deployment

`.github/workflows/pages.yml` publishes the checked-in public pages using GitHub
Actions. It fetches the published PDF from Git LFS and runs
`source/pipeline/package_pages.py` before uploading the Pages artifact. Select
**GitHub Actions** as the Pages build source in the repository settings.

The package excludes `source/`, reports, and `assets/figures/elements/` (extraction
work files; native figures use `assets/img/figs/`). This avoids shipping local build
symlinks and duplicate reconstruction assets. Packaging refuses Team email links,
missing LFS PDF content, or a site larger than 1 GB.

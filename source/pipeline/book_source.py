"""Shared paths for content builds; the book source is always read-only."""
import os
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE_ROOT = HERE.parents[1]
_candidates = list(SITE_ROOT.parent.glob('Spatial_Intelligence_Book_2025_v*'))
_candidates = [p for p in _candidates if p.is_dir()]
_default = max(_candidates, key=lambda p: int(re.search(r'_v(\d+)$', p.name).group(1))) if _candidates else SITE_ROOT.parent / 'Spt-Intell-share-paper'
_snapshot = SITE_ROOT.parent / '68a98c88a08bb7df63ab76fb'
if _snapshot.is_dir():
    _default = _snapshot
BOOK = Path(os.environ.get('BOOK_SOURCE', str(_default))).expanduser().resolve()
_print_pdf = HERE / 'build' / 'book-print.pdf'
_default_pdf = _print_pdf if _print_pdf.is_file() else SITE_ROOT.parent / 'spatial-intelligence-handbook.pdf'
PDF = Path(os.environ.get('BOOK_PDF', str(_default_pdf))).expanduser().resolve()
METADATA = HERE / 'build' / 'print_metadata'
DIST = Path(os.environ.get('SITE_OUTPUT', str(SITE_ROOT / 'source' / 'dist'))).expanduser().resolve()

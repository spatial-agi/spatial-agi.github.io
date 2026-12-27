"""Package the public website for Pages, excluding local reconstruction/build files."""
import argparse
import re
import shutil
from pathlib import Path

PUBLIC_DIRS = ("assets", "authors", "cite", "contribute", "data", "explore", "pagefind", "read", "team", "zh")
PUBLIC_FILES = (".nojekyll", "favicon.ico", "site.webmanifest", "CNAME", "robots.txt", "sitemap.xml")
# These are extraction work files. Native reader figures use assets/img/figs instead.
EXTRACTED_ASSETS = Path("assets/figures/elements")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")


def package(site, output):
    site, output = site.resolve(), output.resolve()
    if output == site or site in output.parents:
        raise ValueError("The Pages package must be outside the source checkout")
    if output.exists():
        raise FileExistsError(output)
    team = (site / "team/index.html").read_text()
    if EMAIL.search(team) or any(marker in team for marker in ("mailto:", "au-mail", "data-u=", "data-d=")):
        raise ValueError("Team page still contains email contacts")
    pdf = site / "assets/spatial-intelligence-handbook.pdf"
    with pdf.open("rb") as stream:
        if stream.read(5) != b"%PDF-":
            raise ValueError("Fetch the handbook PDF from Git LFS before publishing")

    files = [p for name in PUBLIC_DIRS for p in (site / name).rglob("*") if p.is_file()]
    files += list(site.glob("*.html"))
    files += [site / name for name in PUBLIC_FILES if (site / name).is_file()]
    selected = []
    for path in sorted(set(files)):
        rel = path.relative_to(site)
        if EXTRACTED_ASSETS in rel.parents or path.name == ".DS_Store":
            continue
        if path.is_symlink():
            raise ValueError(f"Public files must not be symbolic links: {rel}")
        if path.suffix in {".html", ".css", ".js", ".json"}:
            if "figures/elements/" in path.read_text(encoding="utf-8"):
                raise ValueError(f"Public file references an excluded extraction asset: {rel}")
        selected.append((path, rel))
    total = sum(path.stat().st_size for path, _ in selected)
    if total >= 1_000_000_000:
        raise ValueError(f"Pages package exceeds 1 GB: {total} bytes")
    for path, rel in selected:
        target = output / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, target)
    print(f"Packaged {len(selected)} public files ({total:,} bytes); Team email check passed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    package(args.site, args.output)

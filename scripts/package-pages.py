"""Stage the tracked files that belong in the GitHub Pages artifact."""

import shutil
import subprocess
import sys
from pathlib import Path


PUBLIC_ROOT_FILES = (
    ".nojekyll",
    "404.html",
    "about.html",
    "apple-touch-icon.png",
    "cv.html",
    "cv.md",
    "favicon.svg",
    "fly101.html",
    "fly101.md",
    "index.html",
    "index.md",
    "llms.txt",
    "photo.html",
    "photo.md",
    "projects.html",
    "robots.txt",
    "sitemap.xml",
    "thank-you.html",
    "vision.html",
)


def stage_site(repository, output):
    tracked = subprocess.check_output(
        ["git", "ls-files", "-z", "--", "assets"], cwd=repository
    )
    assets = sorted(Path(name) for name in tracked.decode("utf-8").split("\0") if name)
    optimized_photos = {
        path.name for path in assets if path.parent == Path("assets/images/optimized")
    }
    # The site uses optimized copies. Keep source photographs in Git only.
    assets = [
        path
        for path in assets
        if not (path.parent == Path("assets/images") and path.name in optimized_photos)
    ]

    public_paths = [Path(name) for name in PUBLIC_ROOT_FILES] + assets
    if (repository / "LICENSE").is_file():
        public_paths.append(Path("LICENSE"))

    output.mkdir()
    for path in public_paths:
        source = repository / path
        if source.is_symlink() or not source.is_file():
            raise ValueError(f"Expected a regular site file at {path}")
        destination = output / path
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, destination)

    # Some clients append .md to the full HTML URL to find its Markdown copy.
    pages_with_markdown = ("cv.html", "fly101.html", "photo.html")
    for page in pages_with_markdown:
        markdown = Path(page).with_suffix(".md")
        shutil.copyfile(output / markdown, output / f"{page}.md")

    print(f"Staged {len(public_paths) + len(pages_with_markdown)} public files.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python scripts/package-pages.py OUTPUT_DIRECTORY")
    stage_site(Path(__file__).resolve().parents[1], Path(sys.argv[1]).resolve())

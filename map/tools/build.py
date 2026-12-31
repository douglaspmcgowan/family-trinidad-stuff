"""Assemble the single self-contained index.html from src/, data/ and vendor/."""
import base64
import pathlib

root = pathlib.Path(__file__).resolve().parent.parent


def read(path):
    return (root / path).read_text(encoding="utf-8")


FONTS = (
    ("Fraunces", 400, "italic", "fraunces-latin-400-italic"),
    ("Fraunces", 700, "normal", "fraunces-latin-700-normal"),
    ("Fraunces", 900, "normal", "fraunces-latin-900-normal"),
    ("Figtree", 400, "normal", "figtree-latin-400-normal"),
    ("Figtree", 600, "normal", "figtree-latin-600-normal"),
    ("Figtree", 700, "normal", "figtree-latin-700-normal"),
)
faces = []
for family, weight, style, stem in FONTS:
    b64 = base64.b64encode((root / f"vendor/{stem}.woff2").read_bytes()).decode()
    faces.append(
        f"@font-face{{font-family:'{family}';font-weight:{weight};font-style:{style};"
        f"font-display:swap;src:url(data:font/woff2;base64,{b64}) format('woff2')}}"
    )

parts = {
    "/*FONTS*/": "\n".join(faces),
    "/*STYLE*/": read("src/style.css"),
    "/*DATA*/": read("data/map.json").replace("</", "<\\/"),
    "/*THREE*/": read("vendor/three.min.js"),
    "/*APP*/": "\n".join(read(f"src/{n}.js") for n in ("content", "towns", "world", "scene", "explore", "app")),
}
parts["/*SAT*/"] = "{" + ",".join(
    f'"{p.stem}":"data:image/jpeg;base64,{base64.b64encode(p.read_bytes()).decode()}"'
    for p in sorted((root / "data/sat").glob("*.jpg"))) + "}"
parts["/*LAND*/"] = "{" + ",".join(
    f'"{p.stem}":"data:image/png;base64,{base64.b64encode(p.read_bytes()).decode()}"'
    for p in sorted((root / "data/land").glob("*.png"))) + "}"
page = read("src/page.html")
for marker in parts:
    assert page.count(marker) == 1, marker
for marker, text in parts.items():
    page = page.replace(marker, text, 1)
(root / "index.html").write_text(page, encoding="utf-8")
print(f"index.html {len(page.encode()) // 1024} KB")

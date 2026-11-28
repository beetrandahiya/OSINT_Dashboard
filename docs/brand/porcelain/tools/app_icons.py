"""App icons for World Watch from the Footprint mark (owner's pick, 28 Nov 2026), written into server/worldwatch/static/brand/.
Run once with the system Python (needs Pillow only here, not in the app):  python3 docs/brand/porcelain/tools/app_icons.py
- mark.svg            the mark alone (globe, footprint, pupil) in CSS custom colours, for the top bars (inline copy in suite.js)
- icon-light.svg / icon-dark.svg   flat 64-unit tiles for the browser tab (16-32 px geometry: r 29, pupil 5.2)
- icon-180.png        apple-touch-icon / Safari "Add to Dock", from the ray-cast porcelain render (light)
- icon-192.png, icon-512.png       for the web app manifest
- favicon.ico         16, 32 and 48 px from the flat light tile, for browsers that ignore SVG icons
"""
import re, pathlib
from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parents[4]
SRC = ROOT / "docs/brand/porcelain/icons"
OUT = ROOT / "server/worldwatch/static/brand"
OUT.mkdir(exist_ok=True)

svg = (SRC / "s-light.svg").read_text()
pts = [(float(a), float(b)) for a, b in re.findall(r"([\d.]+),([\d.]+)", re.search(r'<path d="([^"]+)"', svg).group(1))]
pts = pts[::3]
d = "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in pts) + "Z"
PUPIL = (39.12, 17.86, 5.2)

def tile(theme):
    light = theme == "light"
    g = ('<linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ede9fe"/><stop offset=".45" stop-color="#ffffff"/><stop offset="1" stop-color="#e0f2fe"/></linearGradient>'
         if light else '<linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1c1630"/><stop offset=".5" stop-color="#09090b"/><stop offset="1" stop-color="#0d1c28"/></linearGradient>')
    globe, cap = ("#010101", "#ffffff") if light else ("#f4f4f5", "#010101")
    edge, ea = ("#1e1b4b", .14) if light else ("#ffffff", .16)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>{g}</defs><rect width="64" height="64" rx="14" fill="url(#t)"/>'
            f'<rect x=".75" y=".75" width="62.5" height="62.5" rx="13.25" fill="none" stroke="{edge}" stroke-opacity="{ea}" stroke-width="1.5"/>'
            f'<circle cx="32" cy="32" r="29" fill="{globe}"/><path d="{d}" fill="{cap}"/><circle cx="{PUPIL[0]}" cy="{PUPIL[1]}" r="{PUPIL[2]}" fill="{globe}"/></svg>')

(OUT / "icon-light.svg").write_text(tile("light"))
(OUT / "icon-dark.svg").write_text(tile("dark"))
(OUT / "mark.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="2 2 60 60"><circle cx="32" cy="32" r="29" fill="var(--mk-globe,#010101)"/>'
                              f'<path d="{d}" fill="var(--mk-cap,#fff)"/><circle cx="{PUPIL[0]}" cy="{PUPIL[1]}" r="{PUPIL[2]}" fill="var(--mk-globe,#010101)"/></svg>')
(OUT / "mark.path.txt").write_text(d)

render = Image.open(SRC / "r-light-1024.png").convert("RGBA")
for n in (180, 192, 512):
    render.resize((n, n), Image.LANCZOS).save(OUT / f"icon-{n}.png", optimize=True)

def flat(n):                      # the flat light tile drawn at 8x and shrunk
    s = n * 8; k = s / 64
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0)); dr = ImageDraw.Draw(im)
    dr.rounded_rectangle([0, 0, s - 1, s - 1], radius=14 * k, fill=(250, 249, 255, 255), outline=(30, 27, 75, 40), width=max(1, int(1.5 * k)))
    dr.ellipse([(32 - 29) * k, (32 - 29) * k, (32 + 29) * k, (32 + 29) * k], fill=(1, 1, 1, 255))
    dr.polygon([(x * k, y * k) for x, y in pts], fill=(255, 255, 255, 255))
    px, py, pr = PUPIL
    dr.ellipse([(px - pr) * k, (py - pr) * k, (px + pr) * k, (py + pr) * k], fill=(1, 1, 1, 255))
    return im.resize((n, n), Image.LANCZOS)

flat(48).save(OUT / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
flat(32).save(OUT / "favicon-32.png", optimize=True)
print("written:", sorted(p.name for p in OUT.iterdir()))

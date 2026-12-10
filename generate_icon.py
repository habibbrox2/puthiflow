#!/usr/bin/env python3
"""Generate PuthiFlow production PNG/ICO assets from the canonical SVG mark.

Requires Pillow and Google Chrome or Microsoft Edge. No external package install.
"""
from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent
BRAND = ROOT / "assets" / "brand"
SVG = BRAND / "puthiflow-mark.svg"
OUT = BRAND / "icon-pngs"
ICO = BRAND / "puthiflow.ico"
SIZES = (16, 24, 32, 48, 64, 128, 256, 512)

def find_browser() -> str:
    candidates = [
        shutil.which("chrome"),
        shutil.which("msedge"),
        str(Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe")),
        str(Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")),
        str(Path.home() / "AppData/Local/Google/Chrome/Application/chrome.exe"),
        str(Path.home() / "AppData/Local/Microsoft/Edge/Application/msedge.exe"),
    ]
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return candidate
    raise RuntimeError("Chrome or Edge is required to rasterize the SVG master.")

def render_master(browser: str, destination: Path) -> None:
    svg_markup = SVG.read_text(encoding="utf-8-sig")
    html = (
        '<!doctype html><html><head><meta charset="utf-8">'
        '<style>html,body{margin:0;width:512px;height:512px;overflow:hidden;'
        'background:transparent}svg{display:block;width:512px;height:512px}</style>'
        '</head><body>' + svg_markup + '</body></html>'
    )
    with tempfile.TemporaryDirectory(prefix="puthiflow-icon-") as tmp:
        html_path = Path(tmp) / "icon.html"
        html_path.write_text(html, encoding="utf-8")
        command = [
            browser, "--headless=new", "--disable-gpu", "--hide-scrollbars",
            "--no-first-run", "--no-default-browser-check",
            "--force-device-scale-factor=1", "--window-size=512,512",
            "--default-background-color=00000000",
            f"--screenshot={destination.resolve()}",
            html_path.resolve().as_uri(),
        ]
        result = subprocess.run(command, capture_output=True, text=True, timeout=45)
        if result.returncode != 0 or not destination.is_file():
            raise RuntimeError(
                "Browser SVG rasterization failed.\n"
                f"stdout: {result.stdout}\nstderr: {result.stderr}"
            )

def main() -> None:
    if not SVG.is_file():
        raise FileNotFoundError(SVG)
    OUT.mkdir(parents=True, exist_ok=True)
    browser = find_browser()
    with tempfile.TemporaryDirectory(prefix="puthiflow-master-") as tmp:
        master_path = Path(tmp) / "puthiflow-master.png"
        render_master(browser, master_path)
        master = Image.open(master_path).convert("RGBA")
        if master.size != (512, 512):
            raise RuntimeError(f"Unexpected SVG raster size: {master.size}")
        if len(master.getcolors(maxcolors=1_000_000) or []) < 20:
            raise RuntimeError("Rendered logo appears blank or lacks expected artwork.")
        alpha = master.getchannel("A")
        if alpha.getextrema()[1] == 0:
            raise RuntimeError("Rendered logo is fully transparent.")

        generated = {}
        for size in SIZES:
            image = master.resize((size, size), Image.Resampling.LANCZOS)
            path = OUT / f"puthiflow-icon-{size}.png"
            image.save(path, format="PNG", optimize=True)
            generated[size] = image

        generated[256].save(
            ICO, format="ICO",
            sizes=[(16, 16), (24, 24), (32, 32), (48, 48),
                   (64, 64), (128, 128), (256, 256)],
        )

    # Verify every exported image contains actual artwork and expected dimensions.
    for size in SIZES:
        path = OUT / f"puthiflow-icon-{size}.png"
        with Image.open(path) as image:
            rgba = image.convert("RGBA")
            colors = rgba.getcolors(maxcolors=1_000_000)
            if rgba.size != (size, size) or not colors or len(colors) < 8:
                raise RuntimeError(f"PNG validation failed: {path}")
    with Image.open(ICO) as icon:
        ico_sizes = icon.ico.sizes()
        required = {(16,16), (24,24), (32,32), (48,48), (64,64), (128,128), (256,256)}
        if not required.issubset(ico_sizes):
            raise RuntimeError(f"ICO missing sizes: {required - ico_sizes}")
        for size in required:
            frame = icon.ico.getimage(size).convert("RGBA")
            if len(frame.getcolors(maxcolors=1_000_000) or []) < 8:
                raise RuntimeError(f"ICO frame is blank: {size}")

    print(f"Rendered source: {SVG}")
    print(f"Browser: {browser}")
    print("PNG exports:")
    for size in SIZES:
        path = OUT / f"puthiflow-icon-{size}.png"
        print(f"  {size}x{size}: {path.stat().st_size} bytes")
    print(f"ICO: {ICO} ({ICO.stat().st_size} bytes)")
    print(f"ICO frames: {sorted(ico_sizes)}")
    print("RESULT: PASS")

if __name__ == "__main__":
    main()

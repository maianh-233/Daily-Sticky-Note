"""
Tạo icon PNG (16/32/48/128) cho extension từ assets/cat/meowtask-cat-head.svg.
Render SVG bằng trình duyệt headless (Edge hoặc Chrome) với nền trong suốt, rồi thu nhỏ bằng Pillow.

Chạy:  python tools/make-icons.py
Cần:   Pillow (pip install pillow) và Microsoft Edge hoặc Google Chrome.
"""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "cat" / "meowtask-cat-head.svg"
OUT = ROOT / "assets" / "icons"
SIZES = [16, 32, 48, 128]
RENDER = 512

CANDIDATES = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    shutil.which("google-chrome") or "",
    shutil.which("chromium") or "",
]


def browser():
    for c in CANDIDATES:
        if c and os.path.exists(c):
            return c
    raise SystemExit("Không tìm thấy Edge/Chrome để render SVG.")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        html = Path(tmp) / "icon.html"
        svg = SRC.read_text(encoding="utf-8").replace("<svg ", f'<svg width="{RENDER}" height="{RENDER}" ', 1)
        html.write_text(
            "<!doctype html><meta charset=utf-8><style>html,body{margin:0;background:transparent}</style>" + svg,
            encoding="utf-8",
        )
        shot = Path(tmp) / "shot.png"
        subprocess.run(
            [browser(), "--headless=new", "--disable-gpu", "--hide-scrollbars",
             "--default-background-color=00000000", f"--window-size={RENDER},{RENDER}",
             f"--screenshot={shot}", html.as_uri()],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60,
        )
        img = Image.open(shot).convert("RGBA").crop((0, 0, RENDER, RENDER))
        bbox = img.getbbox()
        if bbox:
            # căn giữa phần có hình vào khung vuông, chừa lề 4%
            w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
            side = int(max(w, h) * 1.08)
            canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
            canvas.paste(img.crop(bbox), ((side - w) // 2, (side - h) // 2))
            img = canvas
        for s in SIZES:
            img.resize((s, s), Image.LANCZOS).save(OUT / f"icon-{s}.png")
            print("->", OUT / f"icon-{s}.png")


if __name__ == "__main__":
    main()

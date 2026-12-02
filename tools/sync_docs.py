#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""同步静态产物到 docs/（保留既有 docs/net/ 地理数据并更新 index.html / src/ / timeline.json）。"""

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"

def main():
    subprocess.run([sys.executable, "-X", "utf8", str(ROOT / "tools/generate_timeline.py")], check=True)
    subprocess.run([sys.executable, "-X", "utf8", str(ROOT / "tools/generate_construction.py")], check=True)
    for rel in (
        "index.html",
        "construction.html",
        "trackmap.html",
        "404.html",
        "src/pmtiles_basemap.js",
        "src/viewer_core.js",
        "src/viewer.js",
        "src/construction_core.js",
        "src/jcy_chart.js",
        "src/construction.js",
        "src/trackmap.js",
        "assets/favicon.ico",
        "assets/apple-touch-icon.png",
        "assets/guidao-icon-64.png",
        "assets/guidao-favicon.ico",
        "assets/guidao-touch-icon.png",
        "assets/og-cover.png",
        "assets/vendor/pmtiles.js",
        "assets/fonts/subset-fzzch.woff2",
        "basemap/shanghai.pmtiles",
    ):
        src = ROOT / rel
        dst = DOCS / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if not (dst.is_file() and dst.stat().st_size == src.stat().st_size and dst.stat().st_mtime >= src.stat().st_mtime):
            shutil.copy2(src, dst)
        print(f"synced {rel} -> docs/{rel} ({dst.stat().st_size:,} B)")
    # 同步本地矢量字体 PBF 切片（英数/标点，汉字走浏览器 localIdeographFontFamily）
    glyph_src = ROOT / "assets/fonts/glyphs"
    if glyph_src.is_dir():
        for gf in sorted(glyph_src.rglob("*.pbf")):
            rel_g = gf.relative_to(ROOT)
            gdst = DOCS / rel_g
            gdst.parent.mkdir(parents=True, exist_ok=True)
            if not (gdst.is_file() and gdst.stat().st_size == gf.stat().st_size):
                shutil.copy2(gf, gdst)
    # 确保所有静态资源存在
    for required in (
        "net/lines.geojson",
        "net/stops.geojson",
        "net/index.json",
        "net/timeline.json",
        "net/construction_progress.json",
        "net/jcy_weibo_archive.json",
        "net/existing_lines_light.geojson",
        "net/real_tracks.geojson",
        "net/real_platforms.geojson",
        "net/real_labels.json",
        "net/real_construction_geom.json",
        "assets/vendor/maplibre-gl.js",
        "assets/vendor/pmtiles.js",
        "src/pmtiles_basemap.js",
        "basemap/shanghai.pmtiles",
        "basemap/provinces-wgs84.json",
        "basemap/provinces-light.json",
        "basemap/districts-wgs84.json",
    ):
        p = DOCS / required
        if not p.is_file():
            raise SystemExit(f"Missing required deploy asset: {p}")
    print("docs/ deployment bundle verified OK")

if __name__ == "__main__":
    main()

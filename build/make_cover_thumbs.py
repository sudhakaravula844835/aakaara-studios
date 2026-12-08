#!/usr/bin/env python3
"""Make small copies of the homepage carousel covers.

The Portfolio and Films cards show their cover at ~400px wide on a phone
(~600px on desktop), but the originals are 1600-1920px and 500-800 KB each.
This writes a 1000px-wide WebP and JPEG of every card cover in index.html to
/thumbs/<original path>.webp and .jpg. Script.js tries the WebP first, then
the JPEG, then the original (see coverThumbs()), so nothing breaks; run
this again after adding a gallery or film card:

    python3 build/make_cover_thumbs.py

Only missing or out-of-date copies are (re)made.
"""
import html.parser
import sys
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
WIDTH = 1000
QUALITY = 72
WEBP_QUALITY = 72  # about a third smaller than the JPEG at the same look


class Covers(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = set()

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        classes = (a.get('class') or '').split()
        src = None
        if 'gallery-item' in classes:
            folder = a.get('data-folder')
            src = a.get('data-cover') or (folder and f"{folder}/1.{a.get('data-ext') or 'jpg'}")
        elif 'vw-card' in classes:
            src = a.get('data-poster')
        if src and not src.startswith(('http:', 'https:', 'data:')):
            self.paths.add(src.split('?')[0].lstrip('/'))


def thumb_path(rel, ext='.jpg'):
    return ROOT / 'thumbs' / (str(Path(rel).with_suffix('')) + ext)


def main():
    parser = Covers()
    parser.feed((ROOT / 'index.html').read_text(encoding='utf-8'))
    made = skipped = missing = 0
    before = after = after_webp = 0
    for rel in sorted(parser.paths):
        src = ROOT / rel
        if not src.exists():
            print(f'  missing source: {rel}')
            missing += 1
            continue
        out = thumb_path(rel)
        out_webp = thumb_path(rel, '.webp')
        if all(o.exists() and o.stat().st_mtime >= src.stat().st_mtime for o in (out, out_webp)):
            skipped += 1
            continue
        out.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(src) as im:
            im = ImageOps.exif_transpose(im).convert('RGB')
            if im.width > WIDTH:
                im = im.resize((WIDTH, round(im.height * WIDTH / im.width)), Image.LANCZOS)
            im.save(out, 'JPEG', quality=QUALITY, optimize=True, progressive=True)
            im.save(out_webp, 'WEBP', quality=WEBP_QUALITY, method=6)
        before += src.stat().st_size
        after += out.stat().st_size
        after_webp += out_webp.stat().st_size
        made += 1
    print(f'{made} made, {skipped} up to date, {missing} missing sources')
    if made:
        print(f'{before / 1e6:.1f} MB of originals -> {after / 1e6:.1f} MB of JPEG copies, '
              f'{after_webp / 1e6:.1f} MB of WebP copies')
    return 1 if missing else 0


if __name__ == '__main__':
    sys.exit(main())

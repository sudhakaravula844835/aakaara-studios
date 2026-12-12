#!/usr/bin/env python3
"""Make small copies of the homepage carousel covers and the service-page photos.

The Portfolio and Films cards show their cover at ~400px wide on a phone
(~600px on desktop), but the originals are 1600-1920px and 500-800 KB each.
This writes a 1000px-wide WebP and JPEG of every card cover in index.html to
/thumbs/<original path>.webp and .jpg. Script.js tries the WebP first, then
the JPEG, then the original (see coverThumbs()), so nothing breaks; run
this again after adding a gallery or film card:

    python3 build/make_cover_thumbs.py

Only missing or out-of-date copies are (re)made.

It also writes a 1000px WebP of every photo on the service pages (PAGES).
Their photos are only ever shown as grid tiles (at most ~550px wide), so each
<img> loads the copy and keeps its original in data-full, which the page's
script swaps in if the copy fails to load:

    <img src="/thumbs/images/a/b/1.webp" data-full="/images/a/b/1.jpg" ...>

After adding a photo to one of those pages, write it that way and run this.

CSS background pictures on those pages that point at a copy,
url('/thumbs/images/a/b/1.webp'), get one made from /images/a/b/1.jpg too.
(CSS has no fallback if a copy is missing; both page specs check each one.)
A picture that fills the screen points at /thumbs/full/images/a/b/1.webp
instead: a WebP at the original's own size.
"""
import html.parser
import re
import sys
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
PAGES = ('couple-portraits.html', 'weddings.html')
WIDTH = 1000
QUALITY = 72
WEBP_QUALITY = 72  # about a third smaller than the JPEG at the same look
FULL_QUALITY = 75  # full-screen photos: about the originals' own JPEG quality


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


class PagePhotos(html.parser.HTMLParser):
    """The original of every <img> on a service page: data-full, or an /images/ src."""

    def __init__(self):
        super().__init__()
        self.paths = set()
        self.full = set()  # full-size WebP copies, under /thumbs/full/

    def handle_starttag(self, tag, attrs):
        if tag != 'img':
            return
        a = dict(attrs)
        src = a.get('data-full') or a.get('src') or ''
        if src.startswith('/images/'):
            self.paths.add(src.split('?')[0].lstrip('/'))

    def feed_css(self, text):
        """Originals of the CSS background pictures that point at a /thumbs/ copy."""
        for m in re.finditer(r"url\(['\"]?/thumbs/(images/[^'\")]+)\.webp", text):
            self.paths.add(m.group(1) + '.jpg')
        for m in re.finditer(r"url\(['\"]?/thumbs/full/(images/[^'\")]+)\.webp", text):
            self.full.add(m.group(1) + '.jpg')


def thumb_path(rel, ext='.jpg'):
    return ROOT / 'thumbs' / (str(Path(rel).with_suffix('')) + ext)


def main():
    parser = Covers()
    parser.feed((ROOT / 'index.html').read_text(encoding='utf-8'))
    photos = PagePhotos()
    for page in PAGES:
        text = (ROOT / page).read_text(encoding='utf-8')
        photos.feed(text)
        photos.feed_css(text)
    made = skipped = missing = 0
    before = after = after_webp = 0
    for rel in sorted(parser.paths | photos.paths):
        src = ROOT / rel
        if not src.exists():
            print(f'  missing source: {rel}')
            missing += 1
            continue
        out = thumb_path(rel)
        out_webp = thumb_path(rel, '.webp')
        # Home covers need a JPEG too (Script.js falls back to it); page photos
        # fall back to the original, so a WebP is enough for them.
        wanted = (out, out_webp) if rel in parser.paths else (out_webp,)
        if all(o.exists() and o.stat().st_mtime >= src.stat().st_mtime for o in wanted):
            skipped += 1
            continue
        out.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(src) as im:
            im = ImageOps.exif_transpose(im).convert('RGB')
            if im.width > WIDTH:
                im = im.resize((WIDTH, round(im.height * WIDTH / im.width)), Image.LANCZOS)
            if out in wanted:
                im.save(out, 'JPEG', quality=QUALITY, optimize=True, progressive=True)
            im.save(out_webp, 'WEBP', quality=WEBP_QUALITY, method=6)
        before += src.stat().st_size
        after += out.stat().st_size if out in wanted else 0
        after_webp += out_webp.stat().st_size
        made += 1
    for rel in sorted(photos.full):
        src = ROOT / rel
        if not src.exists():
            print(f'  missing source: {rel}')
            missing += 1
            continue
        out = ROOT / 'thumbs' / 'full' / Path(rel).with_suffix('.webp')
        if out.exists() and out.stat().st_mtime >= src.stat().st_mtime:
            skipped += 1
            continue
        out.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(src) as im:
            ImageOps.exif_transpose(im).convert('RGB').save(out, 'WEBP', quality=FULL_QUALITY, method=6)
        print(f'  full size: {rel} {src.stat().st_size / 1e3:.0f} KB -> {out.stat().st_size / 1e3:.0f} KB')
        made += 1
    print(f'{made} made, {skipped} up to date, {missing} missing sources')
    if before:
        print(f'{before / 1e6:.1f} MB of originals -> {after / 1e6:.1f} MB of JPEG copies, '
              f'{after_webp / 1e6:.1f} MB of WebP copies')
    return 1 if missing else 0


if __name__ == '__main__':
    sys.exit(main())

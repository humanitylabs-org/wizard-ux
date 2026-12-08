"""Small display copies of the hat masks for web/core/sigils.css.

The designer sources in web/brand/ (wizard-mark-*.png, 1394x1876 or 2174x1876) stay as they are: PWA icons,
wallpapers, the private and two-hat masks are all rendered from them. Used as CSS masks on every chat row, tile
and bar icon, they cost ~10 MB decoded each, and WebKit (the Mac window, the iPhone app) drops and re-decodes them
on repaints, so every hat blanks for a frame when a chat is clicked. These copies are 384 px tall: sharp up to a
~128 px hat at 3x, far above the largest sigil box (the app card's 112 px hero).

  uv run -q --with pillow python3 -I tools/brand/ui_masks.py
"""
import os
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = ['wizard-mark-white.png', 'wizard-mark-private.png', 'wizard-mark-agents-front.png', 'wizard-mark-agents-back.png']
HEIGHT = 384

out_dir = os.path.join(ROOT, 'web', 'brand', 'ui')
os.makedirs(out_dir, exist_ok=True)
for name in SRC:
    im = Image.open(os.path.join(ROOT, 'web', 'brand', name)).convert('RGBA')
    w = round(im.width * HEIGHT / im.height)
    small = im.resize((w, HEIGHT), Image.LANCZOS)
    path = os.path.join(out_dir, name)
    small.save(path, optimize=True)
    print(f'{name}: {im.width}x{im.height} -> {w}x{HEIGHT}, {os.path.getsize(path)} bytes')

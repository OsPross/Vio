"""Generates the NSIS installer artwork from build/vio-1024.png. Run: python build/installer/make-art.py"""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
FONTS = os.path.join(os.environ.get('WINDIR', r'C:\Windows'), 'Fonts')
ORB = Image.open(os.path.join(ROOT, 'build', 'vio-1024.png')).convert('RGBA')

BG_TOP = (14, 12, 24)
BG_BOTTOM = (6, 7, 10)
FG = (242, 243, 245)
FG2 = (154, 161, 173)


def font(name, size):
    return ImageFont.truetype(os.path.join(FONTS, name), size)


def gradient(w, h, top, bottom):
    img = Image.new('RGB', (w, h))
    px = img.load()
    for y in range(h):
        t = y / max(1, h - 1)
        c = tuple(round(a + (b - a) * t) for a, b in zip(top, bottom))
        for x in range(w):
            px[x, y] = c
    return img


def glow(img, cx, cy, r, color, strength):
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).ellipse((cx - r, cy - r, cx + r, cy + r), fill=color + (strength,))
    layer = layer.filter(ImageFilter.GaussianBlur(r * 0.6))
    return Image.alpha_composite(img.convert('RGBA'), layer)


def orb(size):
    return ORB.resize((size, size), Image.LANCZOS)


def sidebar(scale):
    w, h = 164 * scale, 314 * scale
    img = gradient(w, h, BG_TOP, BG_BOTTOM)
    img = glow(img, w // 2, int(h * 0.36), int(70 * scale), (124, 77, 255), 120)
    o = orb(int(96 * scale))
    img.alpha_composite(o, ((w - o.width) // 2, int(h * 0.36) - o.height // 2))
    d = ImageDraw.Draw(img)
    title = font('seguisb.ttf', 30 * scale)
    d.text((w // 2, int(h * 0.62)), 'Vio', font=title, fill=FG, anchor='mm')
    sub = font('segoeui.ttf', 11 * scale)
    d.text((w // 2, int(h * 0.62) + 26 * scale), 'przeglądarka, która', font=sub, fill=FG2, anchor='mm')
    d.text((w // 2, int(h * 0.62) + 41 * scale), 'nie zagląda Ci w okno', font=sub, fill=FG2, anchor='mm')
    return img.convert('RGB')


def header(scale):
    w, h = 150 * scale, 57 * scale
    img = Image.new('RGBA', (w, h), (255, 255, 255, 255))
    o = orb(int(40 * scale))
    img.alpha_composite(o, (w - o.width - 8 * scale, (h - o.height) // 2))
    d = ImageDraw.Draw(img)
    d.text((w - o.width - 16 * scale, h // 2), 'Vio', font=font('seguisb.ttf', 20 * scale), fill=(20, 20, 30), anchor='rm')
    return img.convert('RGB')


for name, fn in (('sidebar', sidebar), ('header', header)):
    fn(1).save(os.path.join(HERE, f'{name}.bmp'))
    fn(3).save(os.path.join(HERE, f'{name}-preview.png'))
print('ok')

"""Generates Mitterflow's original icons (app icon + menu-bar template images). Run: .tools/venv/bin/python scripts/make-icons.py"""
from PIL import Image, ImageDraw
import os, subprocess, shutil

OUT = 'resources/assets'
# Five rounded bars rising to the centre: a stylised voice waveform.
BARS = [0.34, 0.62, 0.90, 0.62, 0.34]

def app_icon(size=1024):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    grad = Image.new('RGBA', (size, size))
    top, bottom = (255, 122, 69), (214, 51, 108)  # warm coral → magenta
    for y in range(size):
        t = y / (size - 1)
        grad.paste(tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)) + (255,), (0, y, size, y + 1))
    mask = Image.new('L', (size, size), 0)
    m = int(size * 0.08)
    ImageDraw.Draw(mask).rounded_rectangle((m, m, size - m, size - m), radius=int(size * 0.2), fill=255)
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    inner = size - 2 * m
    bw = inner * 0.095
    gap = inner * 0.06
    total = len(BARS) * bw + (len(BARS) - 1) * gap
    x0 = (size - total) / 2
    for i, h in enumerate(BARS):
        bh = inner * 0.62 * h
        x = x0 + i * (bw + gap)
        y = size / 2 - bh / 2
        d.rounded_rectangle((x, y, x + bw, y + bh), radius=bw / 2, fill=(255, 255, 255, 245))
    return img

def tray(size, active):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    bars = [0.45, 0.8, 1.0, 0.8, 0.45] if not active else [0.8, 0.5, 1.0, 0.5, 0.8]
    bw = size * 0.12
    gap = size * 0.07
    total = len(bars) * bw + (len(bars) - 1) * gap
    x0 = (size - total) / 2
    for i, h in enumerate(bars):
        bh = size * 0.78 * h
        x = x0 + i * (bw + gap)
        y = size / 2 - bh / 2
        d.rounded_rectangle((x, y, x + bw, y + bh), radius=bw / 2, fill=(0, 0, 0, 255))
    if active:
        r = size * 0.16
        d.ellipse((size - 2 * r, 0, size, 2 * r), fill=(0, 0, 0, 255))
    return img

os.makedirs(OUT, exist_ok=True)
icon = app_icon()
icon.save(f'{OUT}/icon.png')
for name, active in (('trayTemplate', False), ('trayActiveTemplate', True)):
    tray(18, active).save(f'{OUT}/{name}.png')
    tray(36, active).save(f'{OUT}/{name}@2x.png')
iconset = 'build/icon/Mitterflow.iconset'
shutil.rmtree(iconset, ignore_errors=True)
os.makedirs(iconset)
for s in (16, 32, 128, 256, 512):
    icon.resize((s, s), Image.LANCZOS).save(f'{iconset}/icon_{s}x{s}.png')
    icon.resize((s * 2, s * 2), Image.LANCZOS).save(f'{iconset}/icon_{s}x{s}@2x.png')
if shutil.which('iconutil'):
    subprocess.run(['iconutil', '-c', 'icns', iconset, '-o', f'{OUT}/icon.icns'], check=True)
icon.resize((256, 256), Image.LANCZOS).save(f'{OUT}/icon.ico', sizes=[(16, 16), (32, 32), (48, 48), (256, 256)])
print('icons written to', OUT)

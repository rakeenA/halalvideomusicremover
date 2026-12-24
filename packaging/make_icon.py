"""Draw packaging/icon.ico to match ui/icon.svg. Needs Pillow."""

from pathlib import Path

from PIL import Image, ImageDraw

SCALE = 16  # drawn large, then shrunk smoothly
BARS = [(12, 29, 6, 14), (21.5, 22, 6, 28), (31, 31, 6, 19), (40.5, 25, 6, 21), (50, 31, 5, 10)]
MUSIC = [((31, 12, 6, 13), 255), ((50, 17, 5, 9), 140)]

image = Image.new("RGBA", (64 * SCALE, 64 * SCALE))
draw = ImageDraw.Draw(image)


def bar(box, fill):
    x, y, w, h = (value * SCALE for value in box)
    draw.rounded_rectangle((x, y, x + w, y + h), w / 2, fill=fill)


draw.rounded_rectangle((0, 0, 64 * SCALE - 1, 64 * SCALE - 1), 15 * SCALE, fill="#164a5b")
for box in BARS:
    bar(box, "white")
for box, strength in MUSIC:
    warm, base = (0xF0, 0xB2, 0x7C), (0x16, 0x4A, 0x5B)
    bar(box, tuple(round(b + (w - b) * strength / 255) for w, b in zip(warm, base, strict=True)))
image.resize((256, 256), Image.LANCZOS).save(
    Path(__file__).with_name("icon.ico"), sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)]
)

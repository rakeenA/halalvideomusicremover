"""Draws the icon at every size: four words of a subtitle, black on yellow. Needs Pillow.   python tools/icon.py
The small ones are placed on whole pixels by hand, so that four words stay four words."""
from PIL import Image, ImageDraw

YELLOW, BLACK, S = (255, 225, 26, 255), (11, 11, 11, 255), 8  # drawn eight times as large, then made smaller

def icon(size, radius, words, pad=0):
    image = Image.new("RGBA", ((size + 2 * pad) * S,) * 2, (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle([pad * S, pad * S, (pad + size) * S - 1, (pad + size) * S - 1], radius * S, fill=YELLOW)
    for x, y, w, h in words:
        draw.rectangle([(pad + x) * S, (pad + y) * S, (pad + x + w) * S - 1, (pad + y + h) * S - 1], fill=BLACK)
    image.resize((size + 2 * pad,) * 2, Image.LANCZOS).save(f"extension/icons/{size + 2 * pad}.png")

icon(16, 3, [(2, 7, 5, 3), (8, 7, 6, 3), (4, 11, 3, 3), (8, 11, 4, 3)])
icon(32, 6, [(4, 15, 11, 5), (17, 15, 11, 5), (8, 22, 6, 5), (16, 22, 8, 5)])
icon(48, 9, [(6, 24, 16, 8), (24, 24, 18, 8), (12, 35, 9, 8), (23, 35, 13, 8)])
icon(96, 20, [(12, 50, 30, 14), (47, 50, 37, 14), (24, 69, 18, 14), (47, 69, 25, 14)], pad=16)

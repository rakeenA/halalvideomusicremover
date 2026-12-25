"""Draws the icon: a voice, drawn as three strokes, on green.   python tools/icon.py"""
import struct, zlib, pathlib
def inside(x, y, left, top, right, bottom, r):
    if not (left <= x <= right and top <= y <= bottom): return False
    cx, cy = min(max(x, left + r), right - r), min(max(y, top + r), bottom - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
BARS = [(.22, .40, .32, .60), (.45, .22, .55, .78), (.68, .33, .78, .67)]
def pixel(x, y):
    if not inside(x, y, .03, .03, .97, .97, .24): return (0, 0, 0, 0)
    if any(inside(x, y, *b, .05) for b in BARS): return (244, 250, 246, 255)
    t = y; return (int(34 - 10 * t), int(138 - 34 * t), int(90 - 24 * t), 255)
for size in (16, 32, 48, 128):
    n, rows = 5, b""
    for j in range(size):
        rows += b"\0"
        for i in range(size):
            s = [pixel((i + (a + .5) / n) / size, (j + (b + .5) / n) / size) for a in range(n) for b in range(n)]
            alpha = sum(p[3] for p in s); rows += bytes((*(sum(p[c] * p[3] for p in s) // max(alpha, 1) for c in range(3)), alpha // len(s)))
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    pathlib.Path(f"extension/icons/{size}.png").write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))

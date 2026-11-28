"""Draw windows/app.ico (run once; the .ico is committed). Needs Pillow: uv run --with pillow."""
from pathlib import Path
from PIL import Image, ImageDraw

out = Path(__file__).with_name("app.ico")
S = 256
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle((8, 8, S - 8, S - 8), radius=54, fill=(26, 115, 232, 255))
# a router: one input node fanning out to three model nodes
cx, cy = 78, 128
for y in (66, 128, 190):
    d.line((cx, cy, 178, y), fill=(255, 255, 255, 235), width=14)
d.ellipse((cx - 30, cy - 30, cx + 30, cy + 30), fill=(255, 255, 255, 255))
for y in (66, 128, 190):
    d.ellipse((178 - 22, y - 22, 178 + 22, y + 22), fill=(255, 214, 102, 255))
img.save(out, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print(out)

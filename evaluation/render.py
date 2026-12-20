"""One-time fixture creation on Windows (Pillow 13.0.0, fonttools 4.69.1)."""
import json
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).parent
for page in json.loads((root / "clean.json").read_text(encoding="utf8")):
    image = Image.new("RGB", (640, 80 + 112 * len(page["lines"])), "white")
    draw = ImageDraw.Draw(image)
    for i, (line, name) in enumerate(zip(page["lines"], page["fonts"], strict=True)):
        path = Path("C:/Windows/Fonts") / name
        with TTFont(path, fontNumber=0) as font:
            cmap = font.getBestCmap()
            assert all(cmap.get(ord(c)) not in (None, ".notdef") for c in line), name
        face = ImageFont.truetype(path, 56)
        draw.text((64, 96 + 112 * i), line, fill="black", font=face, anchor="lm")
    image.save(root / page["file"])
    if page["file"] == "english.png":
        exif = Image.Exif()
        exif[274] = 6
        image.transpose(Image.Transpose.ROTATE_90).save(root / "rotated.jpg", quality=96, exif=exif)

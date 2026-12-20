"""Generate synthetic illustrations and independent annotations before running OCR."""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

root = Path(__file__).parent
pages = []
sheet = Image.new("RGB", (1360, 10 * 340), "#ddd")


def record(file, language, category, lines, image, boxes):
    assert len(lines) == len(boxes)
    annotations = []
    annotated = image.copy()
    for text, (x, y, r, b) in zip(lines, boxes):
        assert 0 <= x < r < image.width and 0 <= y < b < image.height
        ImageDraw.Draw(annotated).rectangle((x, y, r, b), outline="#ee5a25", width=2)
        annotations.append({"text": text, "quad": [x, y, r, y, r, b, x, b]})
    annotated.thumbnail((645, 330))
    sheet.paste(annotated, (len(pages) % 2 * 680, len(pages) // 2 * 340))
    pages.append(dict(file=file, language=language, category=category, lines=annotations))


for page, language in zip(json.loads((root / "clean.json").read_text(encoding="utf8")),
                          ["en", "zh-Hans", "zh-Hant", "ja", "id", "mixed"], strict=True):
    image = Image.open(root / page["file"])
    regions = []
    for i, text in enumerate(page["lines"]):
        top = i * 112 + 40
        x, y, r, b = ImageOps.invert(image.crop((0, top, 640, top + 112))).getbbox()
        regions.append((x-5, top+y-5, r+5, top+b+5))
    record(page["file"], language, "printed", page["lines"], image, regions)
    if language == "en":
        rotated = ImageOps.exif_transpose(Image.open(root / "rotated.jpg"))
        record("rotated.jpg", language, "rotated scan", page["lines"], rotated, regions)


def sample(category, language, entries, font="arial.ttf", size=36, bg="white"):
    image = Image.new("RGB", (660, 320), bg)
    draw = ImageDraw.Draw(image)
    face = ImageFont.truetype("C:/Windows/Fonts/" + font, size)
    if category == "table":
        for x in [30, 330, 630]:
            draw.line((x, 40, x, 280), fill="#555", width=2)
        for y in [40, 160, 280]:
            draw.line((30, y, 630, y), fill="#555", width=2)
    elif category == "vertical manga":
        draw.ellipse((135, 5, 510, 315), fill="white", outline="black", width=4)
    elif category == "comic":
        draw.ellipse((54, 25, 600, 295), fill="white", outline="black", width=5)
    elif category == "website":
        draw.rectangle((0, 0, 660, 38), "#27354b")
        draw.rounded_rectangle((39, 197, 350, 276), radius=12, fill="#a3dada")
    elif category == "social post":
        draw.rounded_rectangle((22, 20, 636, 298), radius=20, fill="white")
        draw.ellipse((40, 52, 108, 120), fill="#ed8f63")
    boxes = []
    for x, y, text in entries:
        chars = list(text) if category == "vertical manga" else [text]
        bounds = []
        for i, unit in enumerate(chars):
            pos = x, y + i * (size + 4)
            draw.text(pos, unit, font=face, fill="#101820", anchor="lm")
            bounds.append(draw.textbbox(pos, unit, font=face, anchor="lm"))
        boxes.append((x-5, bounds[0][1]-5, max(b[2] for b in bounds)+5, bounds[-1][3]+5))
    name = category.replace(" ", "-") + ".png"
    image.save(root / name)
    record(name, language, category, [v[2] for v in entries], image, boxes)


sample("website", "id", [(44, 105, "Cari produk"), (66, 236, "Lihat semua")], bg="#e9eef7")
sample("social post", "en", [(130, 86, "River Club"), (52, 197, "Join us at noon!")], bg="#e1f2fe")
sample("book", "ja", [(55, 85, "第二章"), (55, 175, "雨の日に本を読みます。")], "YuGothM.ttc", 42, "#f8efd9")
sample("invoice", "en", [(55, 60, "Invoice #108"), (55, 150, "June 28"), (55, 235, "Total: $42.00")])
sample("receipt", "id", [(44, 66, "Toko Pagi"), (44, 145, "Kopi  2"), (44, 228, "Total Rp 18.000")], "consola.ttf")
sample("form", "zh-Hans", [(77, 85, "姓名"), (320, 85, "李明"), (77, 200, "城市"), (320, 200, "北京")], "msyh.ttc")
sample("table", "zh-Hant", [(84, 100, "品名"), (412, 100, "數量"), (84, 214, "鉛筆"), (412, 214, "12")], "msjh.ttc")
sample("vertical manga", "ja", [(360, 63, "大丈夫"), (238, 86, "行こう")], "YuGothM.ttc", 52, "#b8b8b8")
sample("comic", "en", [(167, 150, "Wait for me!")], "comic.ttf", 50, "#c3e6e8")

# Hand-designed pen paths, not a handwriting font or a real writer sample.
image = Image.new("RGB", (660, 320), "#faf8f1")
for stroke in [
    [(84,98),(77,164),(74,219)], [(80,141),(134,146)], [(144,90),(133,170),(131,217)],
    [(179,155),(185,200),(200,211),(221,199),(230,150),(227,220)],
    [(278,160),(272,214),(285,174),(309,151),(325,157)],
    [(356,150),(353,216),(363,175),(394,150),(407,159)],
    [(435,154),(462,213),(510,149),(456,246),(430,256)],
    [(566,78),(557,176)], [(555,211),(556,217)],
]:
    ImageDraw.Draw(image).line(stroke, fill="#1a3050", width=7, joint="curve")
image.save(root / "pen.png")
record("pen.png", "en", "pen strokes", ["Hurry!"], image, [(66,70,576,264)])
blank = Image.new("RGB", (640, 192), "white")
blank.save(root / "blank.webp")
record("blank.webp", "none", "blank", [], blank, [])
record("handwriting.png", "en", "handwriting", [
    "The quick brown fox", "jumps over the lazy", "dog.", "0123456789",
    "The quick brown fox", "jumps over the lazy dog.", "0123456789",
], Image.open(root / "handwriting.png").convert("RGB"), [
    (58,46,598,112), (78,110,577,189), (250,176,365,243), (134,256,473,305),
    (42,354,580,419), (52,416,657,485), (180,491,498,546),
])
photo = Image.open(root / "sign.jpg").crop((120, 120, 780, 650))
photo.save(root / "photo.png")
record("photo.png", "en", "photo", ["STOP", "4-WAY"], photo, [(159,194,383,309), (219,396,310,438)])
(root / "broken.png").write_bytes(b"intentionally invalid png")
pages.append(dict(file="broken.png", language="none", category="broken", lines=[]))
(root / "references.json").write_text(json.dumps(pages, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
sheet.save(root.parent / ".models" / "regions.png")

"""Create synthetic page paths, not in-memory uploads. Windows, Pillow 13."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parents[1] / ".models" / "workload"
root.mkdir(exist_ok=True, parents=True)
font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 72)
for i in range(1000):
    page = Image.new("RGB", (1920, 1080), "#fdfcf8")
    draw = ImageDraw.Draw(page)
    draw.text((100 + i % 8 * 80, 120), f"Page {i:04}", fill="#133244", font=font)
    draw.text((100, 400), "Hello world", fill="black", font=font)
    draw.text((100, 740), "Selamat pagi", fill="black", font=font)
    page.save(root / f"page-{i:04}.jpg", quality=92)

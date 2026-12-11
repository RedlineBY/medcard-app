# -*- coding: utf-8 -*-
"""Рисует чистый бланк из текстовой фикстуры — чтобы отделить качество съёмки
от качества OCR.

    python tools/render-blank.py fixtures/blank-a.txt ..\out\ocr\clean-oak.png

Строки фикстуры разделены табуляцией (показатель, значение, единица, референс);
каждая ячейка ставится в свою колонку. Никакого фото: ровно, контрастно, 200 dpi.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\arial.ttf",
    r"C:\Windows\Fonts\segoeui.ttf",
    r"C:\Windows\Fonts\DejaVuSans.ttf",
]
COLUMNS = [60, 520, 700, 860]     # x для «показатель», «значение», «ед.», «референс»
ROW_HEIGHT = 46
MARGIN_TOP = 80
DPI = 200
WIDTH = 1240                      # ~15.7 см при 200 dpi


def load_font(size: int) -> ImageFont.FreeTypeFont:
    for candidate in FONT_CANDIDATES:
        path = Path(candidate)
        if path.exists():
            return ImageFont.truetype(str(path), size)
    return ImageFont.load_default()


def render(src: Path, dst: Path) -> None:
    rows = [line.rstrip("\n").split("\t") for line in src.read_text(encoding="utf-8").splitlines() if line.strip()]
    height = MARGIN_TOP * 2 + ROW_HEIGHT * len(rows)

    img = Image.new("L", (WIDTH, height), 255)
    draw = ImageDraw.Draw(img)
    font = load_font(30)

    for index, cells in enumerate(rows):
        y = MARGIN_TOP + index * ROW_HEIGHT
        if index == 0:
            draw.line([(40, y + ROW_HEIGHT - 10), (WIDTH - 40, y + ROW_HEIGHT - 10)], fill=120, width=2)
        for col, cell in enumerate(cells[: len(COLUMNS)]):
            draw.text((COLUMNS[col], y), cell, fill=20, font=font)

    dst.parent.mkdir(parents=True, exist_ok=True)
    img.save(dst, "PNG", dpi=(DPI, DPI))
    print(f"{src.name} -> {dst.name}: {img.width}x{img.height}, строк {len(rows)}")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(2)
    render(Path(sys.argv[1]), Path(sys.argv[2]))

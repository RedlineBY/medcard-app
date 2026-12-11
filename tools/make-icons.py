# -*- coding: utf-8 -*-
"""Иконки PWA: 192 и 512 px, обычная и maskable.

Chrome не считает приложение устанавливаемым без растровых иконок нужных
размеров — SVG в манифесте он принимает, но кнопку «Установить» не показывает.
Рисуем тем же знаком, что icon.svg: тёмный квадрат, белая кардиограмма.
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw

BASE = Path(__file__).resolve().parent.parent  # иконки кладём в корень приложения
BRAND = (31, 58, 95, 255)      # #1f3a5f
WHITE = (255, 255, 255, 255)


def draw_icon(size: int, maskable: bool = False) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    radius = 0 if maskable else int(size * 0.22)
    draw.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=BRAND)

    # безопасная зона maskable — 80 % от площади, иначе значок обрежется
    scale = 0.62 if maskable else 0.78
    w = size * scale
    left = (size - w) / 2
    top = (size - w) / 2

    def pt(x: float, y: float) -> tuple[float, float]:
        return left + x * w, top + y * w

    stroke = max(3, int(size * 0.055))
    points = [
        pt(0.06, 0.50), pt(0.30, 0.50), pt(0.42, 0.22),
        pt(0.58, 0.78), pt(0.70, 0.50), pt(0.94, 0.50),
    ]
    draw.line(points, fill=WHITE, width=stroke, joint="curve")

    r = stroke / 2
    for x, y in (points[0], points[-1]):
        draw.ellipse([x - r, y - r, x + r, y + r], fill=WHITE)

    return img


def main() -> None:
    targets = [
        ("icon-192.png", 192, False),
        ("icon-512.png", 512, False),
        ("icon-192-maskable.png", 192, True),
        ("icon-512-maskable.png", 512, True),
    ]
    for name, size, maskable in targets:
        path = BASE / name
        draw_icon(size, maskable).save(path, "PNG")
        print(f"{name}: {size}x{size}, {path.stat().st_size} байт")


if __name__ == "__main__":
    main()

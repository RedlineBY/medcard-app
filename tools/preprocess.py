# -*- coding: utf-8 -*-
"""Препроцессинг фото бланка перед OCR (ТЗ §7.1).

Что делает: серое, автоконтраст, апскейл до ~300 dpi по короткой стороне,
повышение резкости. Ничего не выдумывает — только готовит картинку.

    python tools/preprocess.py ..\incoming\blank-10-oak-2026-07-06.png ..\out\ocr\oak-prep.png
"""
import sys
from pathlib import Path

from PIL import Image, ImageFilter, ImageOps

TARGET_SHORT_SIDE = 2000  # примерно 300 dpi для A4, снятого на телефон


def deskew(img: Image.Image, limit: float = 6.0, step: float = 1.0) -> Image.Image:
    """Выровнять наклон: перебираем углы и берём тот, где строки текста «звенят».

    Метрика простая и работает: у ровного текста строки идут полосами, поэтому
    разброс суммы тёмных пикселей по строкам максимален.
    """
    import numpy as np

    small = img.copy()
    small.thumbnail((800, 800))
    arr = np.array(small, dtype=np.uint8)

    def score(angle: float) -> float:
        rotated = small.rotate(angle, resample=Image.BILINEAR, fillcolor=255, expand=False)
        a = np.array(rotated, dtype=np.uint8)
        dark = (a < a.mean()).astype(np.int32)
        return float(dark.sum(axis=1).var())

    best_angle, best_score = 0.0, score(0.0)
    angle = -limit
    while angle <= limit:
        value = score(angle)
        if value > best_score:
            best_angle, best_score = angle, value
        angle += step

    if abs(best_angle) < 0.01:
        return img
    return img.rotate(best_angle, resample=Image.BICUBIC, fillcolor=255, expand=True)


def preprocess(src: Path, dst: Path, do_deskew: bool = False) -> None:
    img = Image.open(src)
    img = ImageOps.exif_transpose(img)          # фото с телефона часто «лежит»
    img = img.convert("L")                       # серое: цвет бланку не нужен
    img = ImageOps.autocontrast(img, cutoff=1)   # вытянуть контраст без клиппинга

    if do_deskew:
        img = deskew(img)

    short, long_ = sorted(img.size)
    if short < TARGET_SHORT_SIDE:
        k = TARGET_SHORT_SIDE / short
        img = img.resize((round(img.width * k), round(img.height * k)), Image.LANCZOS)

    img = img.filter(ImageFilter.UnsharpMask(radius=2, percent=150, threshold=3))
    dst.parent.mkdir(parents=True, exist_ok=True)
    img.save(dst, "PNG")
    print(f"{src.name} -> {dst.name}: {img.width}x{img.height}")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) < 2:
        print(__doc__)
        sys.exit(2)
    preprocess(Path(args[0]), Path(args[1]), do_deskew='--deskew' in sys.argv)


# -*- coding: utf-8 -*-
"""Генератор синтетических «фотографий» бланка с известным эталоном.

Зачем: у нас только 10 реальных снимков, и они не дают ответа «какое качество
фото достаточно». Генератор берёт текстовую фикстуру бланка, рисует её и портит
так, как портит телефон: наклон, смаз, шум, пересвет, JPEG — с известным уровнем
деградации. Дальше прогоняем распознавание и смотрим, где оно ломается.

    python tools/gen-synthetic.py fixtures/real-oak-2026-07-06.txt out/synth --count 8

Рядом с картинками кладётся ground-truth.json: fixture и параметры деградации.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONTS = [r"C:\Windows\Fonts\arial.ttf", r"C:\Windows\Fonts\segoeui.ttf"]
COLUMNS = [40, 520, 700, 860]
ROW_HEIGHT = 44
MARGIN = 60
WIDTH = 1240


def font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONTS:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def render(rows, size: int = 28) -> Image.Image:
    height = MARGIN * 2 + ROW_HEIGHT * len(rows)
    img = Image.new("L", (WIDTH, height), 255)
    draw = ImageDraw.Draw(img)
    f = font(size)
    for index, cells in enumerate(rows):
        y = MARGIN + index * ROW_HEIGHT
        for col, cell in enumerate(cells[: len(COLUMNS)]):
            draw.text((COLUMNS[col], y), cell, fill=25, font=f)
        draw.line([(30, y + ROW_HEIGHT - 8), (WIDTH - 30, y + ROW_HEIGHT - 8)], fill=190, width=1)
    return img


def degrade(img: Image.Image, level: float, rng: np.random.Generator) -> Image.Image:
    """level 0 — идеальный скан, 1 — плохое фото с телефона."""
    out = img.convert("L")

    # масштаб: телефон в 2-3 раза мельче скана
    scale = 1.0 - 0.55 * level
    out = out.resize((int(out.width * scale), int(out.height * scale)), Image.LANCZOS)

    # поворот
    if level > 0.1:
        out = out.rotate(float(rng.uniform(-4, 4) * level), resample=Image.BICUBIC, fillcolor=235, expand=True)

    # смаз
    if level > 0.2:
        out = out.filter(ImageFilter.GaussianBlur(radius=0.6 * level * 4))

    # свет и контраст
    arr = np.asarray(out, dtype=np.float32)
    arr = arr * (1 - 0.25 * level) + 255 * 0.12 * level
    arr += rng.normal(0, 6 * level, arr.shape)
    out = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))

    # пересвет/тень по краю
    if level > 0.3:
        shadow = Image.new("L", out.size, 255)
        d = ImageDraw.Draw(shadow)
        d.ellipse([-out.width * 0.3, -out.height * 0.2, out.width * 0.7, out.height * 1.2], fill=int(255 * (1 - 0.35 * level)))
        out = Image.composite(out, Image.new("L", out.size, 120), shadow)

    return out


def main() -> None:
    if len(sys.argv) < 3:
        print(__doc__)
        raise SystemExit(2)

    fixture = Path(sys.argv[1])
    out_dir = Path(sys.argv[2])
    count = int(sys.argv[3]) if len(sys.argv) > 3 else 8

    out_dir.mkdir(parents=True, exist_ok=True)
    rows = [line.rstrip("\n").split("\t") for line in fixture.read_text(encoding="utf-8").splitlines() if line.strip()]
    base = render(rows)

    rng = np.random.default_rng(42)
    truth = []

    for index in range(count):
        level = index / max(1, count - 1)
        img = degrade(base, level, rng)
        name = f"{fixture.stem}-level{index:02d}.png"
        img.save(out_dir / name, "PNG")
        truth.append({
            "file": name,
            "level": round(level, 2),
            "width": img.width,
            "height": img.height,
            "fixture": fixture.name,
        })
        print(f"{name}: уровень {level:.2f}, {img.width}x{img.height}")

    (out_dir / "ground-truth.json").write_text(json.dumps(truth, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()

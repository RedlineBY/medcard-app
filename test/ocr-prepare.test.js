import assert from 'node:assert/strict';
import test from 'node:test';

import { OCR_TARGET_SHORT_SIDE, prepareForOcr, upscaleFactor } from '../src/ocr/prepare.js';

test('мелкий чёткий скриншот увеличиваем', () => {
  // типичный скриншот бланка: 800×400 — короткая сторона далеко от целевой
  assert.equal(upscaleFactor(800, 400), 3);
  assert.ok(upscaleFactor(800, 400) > 1);
});

test('среднее фото увеличиваем умеренно', () => {
  const factor = upscaleFactor(1600, 1000);
  assert.ok(factor >= 1 && factor <= 3);
  assert.equal(factor, Math.ceil(OCR_TARGET_SHORT_SIDE / 1000));
});

test('достаточно крупное фото не трогаем', () => {
  assert.equal(upscaleFactor(3000, 2000), 1);
});

test('увеличение не больше трёх раз: иначе время растёт бессмысленно', () => {
  assert.equal(upscaleFactor(100, 100), 3);
  assert.equal(upscaleFactor(1, 1), 3);
});

test('без размеров — не увеличиваем', () => {
  assert.equal(upscaleFactor(0, 0), 1);
  assert.equal(upscaleFactor(undefined, undefined), 1);
});

test('в Node без DOM картинка возвращается как есть', async () => {
  const dataUrl = 'data:image/png;base64,AAA';
  assert.equal(await prepareForOcr(dataUrl), dataUrl);
});

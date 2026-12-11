import assert from 'node:assert/strict';
import test from 'node:test';

import { assessPhoto, laplacianVariance, paperShareOf } from '../src/photo-quality.js';

test('резкое крупное фото принимается', () => {
  const verdict = assessPhoto({ width: 1600, height: 1200, sharpness: 300 });
  assert.equal(verdict.level, 'good');
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.hints, []);
});

test('мелкое фото отклоняется с подсказкой снять ближе', () => {
  const verdict = assessPhoto({ width: 600, height: 400, sharpness: 300 });
  assert.equal(verdict.level, 'small');
  assert.equal(verdict.ok, false);
  assert.match(verdict.hints[0], /ближе/);
});

test('смазанное фото отклоняется, но с объяснением', () => {
  const verdict = assessPhoto({ width: 1600, height: 1200, sharpness: 20 });
  assert.equal(verdict.level, 'blurry');
  assert.equal(verdict.ok, false);
  assert.ok(verdict.hints.some((h) => /смазанное/.test(h)));
});

test('пограничная резкость предупреждает, но не блокирует', () => {
  const verdict = assessPhoto({ width: 1600, height: 1200, sharpness: 90 });
  assert.equal(verdict.level, 'soft');
  assert.equal(verdict.ok, true);
  assert.equal(verdict.hints.length, 1);
});

test('бланк занимает малую часть кадра — подсказка подойти ближе', () => {
  const verdict = assessPhoto({ width: 2400, height: 1600, sharpness: 400, paperShare: 0.2 });
  assert.equal(verdict.level, 'far');
  assert.equal(verdict.ok, false);
  assert.match(verdict.hints[0], /ближе/);
});

test('крупный бланк в кадре проходит проверку доли кадра', () => {
  const verdict = assessPhoto({ width: 2400, height: 1600, sharpness: 400, paperShare: 0.7 });
  assert.equal(verdict.level, 'good');
});

test('доля бумаги: белое поле почти единица, тёмный кадр почти ноль', () => {
  const white = new Uint8Array(100 * 100).fill(250);
  const dark = new Uint8Array(100 * 100).fill(20);
  const mixed = new Uint8Array(100 * 100).fill(20);
  for (let i = 0; i < 6000; i += 1) mixed[i] = 240;

  assert.ok(paperShareOf(white) > 0.9);
  assert.ok(paperShareOf(dark) < 0.05);
  assert.ok(paperShareOf(mixed) > 0.4 && paperShareOf(mixed) < 0.8);
});

test('дисперсия лапласиана: ровное поле почти ноль, границы дают много', () => {
  const flat = new Uint8Array(100 * 100).fill(128);
  const sharp = new Uint8Array(100 * 100);
  for (let y = 0; y < 100; y += 1) {
    for (let x = 0; x < 100; x += 1) sharp[y * 100 + x] = (x + y) % 2 === 0 ? 0 : 255;
  }

  assert.ok(laplacianVariance(flat, 100, 100) < 1);
  assert.ok(laplacianVariance(sharp, 100, 100) > 10_000);
});

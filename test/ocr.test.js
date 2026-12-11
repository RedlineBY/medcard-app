import assert from 'node:assert/strict';
import test from 'node:test';

import { recognize, registerEngine } from '../src/ocr/index.js';

test('текстовый движок возвращает текст без слов', async () => {
  const result = await recognize('Гемоглобин 145 г/л 130 - 160', { engine: 'text' });
  assert.equal(result.engine, 'text');
  assert.match(result.text, /Гемоглобин/);
  assert.deepEqual(result.words, []);
  assert.equal(result.confidence, 1);
});

test('текстовый движок без текста даёт понятную ошибку', async () => {
  await assert.rejects(() => recognize({ dataUrl: 'data:image/png;base64,AAA' }, { engine: 'text' }), /text-движок/);
});

test('неизвестный движок перечисляет доступные', async () => {
  await assert.rejects(
    () => recognize('текст', { engine: 'nope' }),
    /неизвестный движок OCR: nope \(есть: text, tesseract, ppocr\)/,
  );
});

test('движок можно зарегистрировать снаружи', async () => {
  registerEngine('stub', async () => ({ engine: 'stub', text: 'ок', words: [], confidence: 0.5 }));
  const result = await recognize('что угодно', { engine: 'stub' });
  assert.equal(result.text, 'ок');
});

test('нормализация склеенных пробелов в ответе PP-OCR', async () => {
  const { normalizeOcrText } = await import('../src/ocr/ppocr.js');
  assert.equal(normalizeOcrText('1WBC'), '1 WBC');
  assert.equal(normalizeOcrText('2Neu#'), '2 Neu#');
  assert.equal(normalizeOcrText('8,72ммоль/л'), '8,72 ммоль/л');
  assert.equal(normalizeOcrText('10^9/L'), '10^9/L');
  assert.equal(normalizeOcrText('HbA1c'), 'HbA1c', 'буква-цифра-буква не разрывается');
  assert.equal(normalizeOcrText(''), '');
});
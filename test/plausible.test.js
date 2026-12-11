import assert from 'node:assert/strict';
import test from 'node:test';

import { formatGuess, lostCommaHint, refDecimals } from '../src/plausible.js';

test('потерянная запятая: 455 при референсе лейкоцитов 4–9 — это 4,55', () => {
  const hint = lostCommaHint({ value: 455, refLow: 4, refHigh: 9, decimals: 2 });
  assert.ok(hint);
  assert.equal(hint.factor, 100);
  assert.equal(hint.guess, 4.55);
});

test('потерянная запятая: 455 при референсе лимфоцитов 19–37 — это 45,5', () => {
  const hint = lostCommaHint({ value: 455, refLow: 19, refHigh: 37, decimals: 1 });
  assert.ok(hint);
  assert.equal(hint.factor, 10);
  assert.equal(hint.guess, 45.5);
});

test('нормальное значение подсказки не получает', () => {
  assert.equal(lostCommaHint({ value: 8.72, refLow: 4, refHigh: 9.5, decimals: 2 }), null);
  assert.equal(lostCommaHint({ value: 9.4, refLow: 4, refHigh: 9.5, decimals: 2 }), null);
});

test('целочисленный референс не считается потерей запятой', () => {
  // тромбоциты 150–450: значение 455 — это нормальный результат, а не 45,5
  assert.equal(lostCommaHint({ value: 455, refLow: 150, refHigh: 450, decimals: 0 }), null);
});

test('двузначная потеря: 886 при референсе 80–100 даёт 88,6', () => {
  const hint = lostCommaHint({ value: 886, refLow: 80, refHigh: 100, decimals: 1 });
  assert.deepEqual(hint, { guess: 88.6, factor: 10 });
});

test('без референса подсказки нет', () => {
  assert.equal(lostCommaHint({ value: 455, decimals: 1 }), null);
  assert.equal(lostCommaHint({ value: 455, refLow: null, refHigh: null, decimals: 1 }), null);
});

test('ноль и нечисло не трогаем', () => {
  assert.equal(lostCommaHint({ value: 0, refLow: 1, refHigh: 2, decimals: 1 }), null);
  assert.equal(lostCommaHint({ value: null, refLow: 1, refHigh: 2, decimals: 1 }), null);
});

test('точность подсказки берётся из референса', () => {
  assert.equal(refDecimals(4, 9), 0);
  assert.equal(refDecimals(4, 9.5), 1);
  assert.equal(refDecimals(0.8, 1.2), 1);
  assert.equal(formatGuess(45.5, 1), '45,5');
  assert.equal(formatGuess(45.5, 0), '46');
});

import assert from 'node:assert/strict';
import test from 'node:test';

import { BY_ID } from '../src/analytes.js';
import { manualMeasurement } from '../src/manual.js';
import { searchAnalytes } from '../src/search.js';

test('поиск: русское название и латинское сокращение находят одно и то же', () => {
  const byRu = searchAnalytes('гемоглобин');
  const byLat = searchAnalytes('HGB');
  assert.equal(byRu[0].analyte.id, 'hgb');
  assert.equal(byLat[0].analyte.id, 'hgb');
});

test('поиск: начало слова и опечатка', () => {
  assert.equal(searchAnalytes('гемогло')[0].analyte.id, 'hgb');
  assert.equal(searchAnalytes('гемоглабин')[0].analyte.id, 'hgb');
  assert.equal(searchAnalytes('алт')[0].analyte.id, 'alt');
});

test('поиск: мочу находит по контексту названия', () => {
  const urine = searchAnalytes('моча лейкоциты');
  assert.ok(urine.some((r) => r.analyte.id === 'urine_leukocytes'));
});

test('поиск: мусор не даёт результата', () => {
  assert.deepEqual(searchAnalytes('ыыыы'), []);
  assert.deepEqual(searchAnalytes('а'), []);
});

test('ручной ввод: число принимается с запятой и без', () => {
  const m = manualMeasurement(BY_ID.get('glu'), '4,7');
  assert.equal(m.valueNum, 4.7);
  assert.equal(m.valueCanonical, 4.7);
  assert.equal(m.source, 'manual');
  assert.equal(m.flag, 'unknown');
});

test('ручной ввод: с референсом флаг считается', () => {
  const m = manualMeasurement(BY_ID.get('glu'), '6,3', { refLow: 3.9, refHigh: 6.1 });
  assert.equal(m.flag, 'high');
  const ok = manualMeasurement(BY_ID.get('glu'), '4,7', { refLow: 3.9, refHigh: 6.1 });
  assert.equal(ok.flag, 'normal');
});

test('ручной ввод: качественный показатель помечается нормой или вне нормы', () => {
  const normal = manualMeasurement(BY_ID.get('urine_protein'), 'отрицательно');
  assert.equal(normal.flag, 'normal');
  const bad = manualMeasurement(BY_ID.get('urine_protein'), 'положительно');
  assert.equal(bad.flag, 'abnormal');
});

test('ручной ввод: пустое и нечисловое значение отклоняются', () => {
  assert.throws(() => manualMeasurement(BY_ID.get('hgb'), ''), /Пустое значение/);
  assert.throws(() => manualMeasurement(BY_ID.get('hgb'), 'около 140'), /Нужно число/);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { BY_ID, toCanonical } from '../src/analytes.js';
import { parseBlank } from '../src/blank.js';
import { evaluate, evaluateCorpus } from '../src/metric.js';
import { matchAnalyte, normalizeName, similarity } from '../src/normalize.js';
import { computeFlag, parseRef, parseValue, toNumber } from '../src/value.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, '..', 'fixtures');

function loadCase(name) {
  const text = fs.readFileSync(path.join(FIXTURES, `${name}.txt`), 'utf8');
  const expected = JSON.parse(fs.readFileSync(path.join(FIXTURES, `${name}.expected.json`), 'utf8'));
  return { name, text, expected, parsed: parseBlank(text) };
}

test('нормализация: ё, регистр, мусор OCR', () => {
  assert.equal(normalizeName('  Гемоглобин* '), 'гемоглобин');
  assert.equal(normalizeName('Общий БЕЛОК'), 'общий белок');
  assert.equal(normalizeName('СОЭ (ESR)'), 'соэ (esr)');
});

test('сопоставление: точное, латиница, скобки', () => {
  assert.equal(matchAnalyte('Гемоглобин').analyte.id, 'hgb');
  assert.equal(matchAnalyte('HGB').analyte.id, 'hgb');
  assert.equal(matchAnalyte('Гемоглобин (HGB)').analyte.id, 'hgb');
  assert.equal(matchAnalyte('СОЭ').analyte.id, 'esr');
  assert.equal(matchAnalyte('холестерин общий').analyte.id, 'chol');
});

test('сопоставление не путает близкие показатели', () => {
  assert.equal(matchAnalyte('ЛПНП').analyte.id, 'ldl');
  assert.equal(matchAnalyte('ЛПВП').analyte.id, 'hdl');
  assert.equal(matchAnalyte('АЛТ').analyte.id, 'alt');
  assert.equal(matchAnalyte('АСТ').analyte.id, 'ast');
  assert.equal(matchAnalyte('Аполипопротеин B').analyte, null);
});

test('похожесть строк: 1 для одинаковых, меньше для разных', () => {
  assert.equal(similarity('гемоглобин', 'гемоглобин'), 1);
  assert.ok(similarity('гемоглобин', 'гемоглобин*') > 0.9);
  assert.ok(similarity('гемоглобин', 'глюкоза') < 0.5);
});

test('разбор значения', () => {
  assert.deepEqual(parseValue('4,7'), { kind: 'number', value: 4.7, op: '' });
  assert.deepEqual(parseValue('<0,5'), { kind: 'number', value: 0.5, op: '<' });
  assert.deepEqual(parseValue('>=100'), { kind: 'number', value: 100, op: '>=' });
  assert.equal(parseValue('не обнаружено').kind, 'qualitative');
  assert.equal(parseValue('4,0–6,0').kind, 'range');
  assert.equal(parseValue('нет данных'), null);
  assert.equal(toNumber('4.71'), 4.71);
  assert.ok(Number.isNaN(toNumber('4,7,1')));
});

test('разбор референса', () => {
  assert.deepEqual(parseRef('130 - 160'), { kind: 'range', low: 130, high: 160, text: '130 - 160' });
  assert.equal(parseRef('3,9-6,1').kind, 'range');
  assert.equal(parseRef('< 15').kind, 'max');
  assert.equal(parseRef('до 15').high, 15);
  assert.equal(parseRef('—').kind, 'none');
  assert.equal(parseRef('').kind, 'none');
});

test('флаг считается по референсу', () => {
  assert.equal(computeFlag({ kind: 'number', value: 4.7 }, parseRef('3,9-6,1')), 'normal');
  assert.equal(computeFlag({ kind: 'number', value: 6.3 }, parseRef('3,9-6,1')), 'high');
  assert.equal(computeFlag({ kind: 'number', value: 2.1 }, parseRef('3,9-6,1')), 'low');
  assert.equal(computeFlag({ kind: 'number', value: 8 }, parseRef('< 15')), 'normal');
  assert.equal(computeFlag({ kind: 'number', value: 22 }, parseRef('< 15')), 'high');
  assert.equal(computeFlag({ kind: 'qualitative', text: 'не обнаружено' }, parseRef('')), 'unknown');
});

test('пересчёт единиц: только с проверенным коэффициентом', () => {
  assert.ok(Math.abs(toCanonical(BY_ID.get('glu'), 90, 'мг/дл') - 4.99) < 0.01);
  assert.equal(Math.round(toCanonical(BY_ID.get('crea'), 1, 'мг/дл') * 10) / 10, 88.4);
  assert.equal(toCanonical(BY_ID.get('hgb'), 14.5, 'г/дл'), 145);
  assert.equal(toCanonical(BY_ID.get('glu'), 4.7, 'ммоль/л'), 4.7);
  // единица без коэффициента — null, а не догадка
  assert.equal(toCanonical(BY_ID.get('glu'), 4.7, 'попугаи/л'), null);
});

test('разбор бланков: каждый fixture без ручных правок', () => {
  const names = ['blank-a', 'blank-b', 'blank-c'];
  for (const name of names) {
    const c = loadCase(name);
    const result = evaluate(c.parsed, c.expected);
    assert.equal(
      result.clean,
      true,
      `${name}: F1 ${result.f1.toFixed(2)}, не найдено ${result.misses.map((m) => m.analyteId).join(', ')}`,
    );
  }
});

test('сводка по корпусу: 100% документов без правок', () => {
  const cases = ['blank-a', 'blank-b', 'blank-c'].map(loadCase);
  const summary = evaluateCorpus(cases);
  assert.equal(summary.documents, 3);
  assert.equal(summary.clean, 3);
  assert.ok(summary.f1 > 0.99, `F1 ${summary.f1}`);
});

test('неизвестный показатель не теряется', () => {
  const c = loadCase('blank-c');
  assert.ok(c.parsed.unknown.some((u) => /аполипопротеин/i.test(u.nameRaw)));
});

test('шапка и служебные строки не становятся показателями', () => {
  const c = loadCase('blank-a');
  assert.ok(c.parsed.skipped.some((s) => /показатель/i.test(s.line)));
  const b = loadCase('blank-b');
  assert.ok(b.parsed.skipped.some((s) => /дата/i.test(s.line)));
});

test('дефект распознавания: неизвестная единица не пересчитывает значение', () => {
  const text = 'Глюкоза 4,7 мг/дл 3,9 - 6,1';
  const { measurements } = parseBlank(text);
  const row = measurements[0];
  assert.equal(row.analyteId, 'glu');
  assert.equal(row.valueNum, 4.7);
  // единица пересчитана, но референс остался в ммоль/л — сравнивать нельзя
  assert.equal(row.flag, 'unknown');
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseBlank } from '../src/blank.js';
import { evaluate } from '../src/metric.js';

// Реальные бланки: ВОКБ, июль 2026. Текст набран с фотографий вручную, чтобы
// проверять разбор, а не OCR. Фотографии лежат в ../incoming/.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, '..', 'fixtures');
const read = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

function load(name) {
  return {
    parsed: parseBlank(read(`${name}.txt`)),
    expected: JSON.parse(read(`${name}.expected.json`)),
  };
}

test('реальный ОАК: 25 строк, все показатели узнаны, флаги совпадают с бланком', () => {
  const { parsed, expected } = load('real-oak-2026-07-06');
  assert.equal(parsed.stats.unknown, 0);
  assert.equal(parsed.stats.matched, 25);

  const result = evaluate(parsed, expected);
  assert.equal(result.clean, true, `misses: ${result.misses.map((m) => `${m.analyteId}: ${m.problem}`).join('; ')}`);

  const byId = new Map(parsed.measurements.map((m) => [m.analyteId, m]));
  assert.equal(byId.get('lym_abs').flag, 'high');
  assert.equal(byId.get('neut').flag, 'low');
  assert.equal(byId.get('hgb').valueCanonical, 152);
  assert.equal(byId.get('esr').flag, 'normal');
});

test('реальная биохимия: 24 показателя, ничего не потеряно', () => {
  const { parsed, expected } = load('real-biohim-2026-07-06');
  assert.equal(parsed.stats.unknown, 0);
  assert.equal(parsed.stats.matched, 24);

  const result = evaluate(parsed, expected);
  assert.equal(result.clean, true, `misses: ${result.misses.map((m) => `${m.analyteId}: ${m.problem}`).join('; ')}`);
});

test('реальный бланк: абсолютные и процентные лейкоциты не путаются', () => {
  const { parsed } = load('real-oak-2026-07-06');
  const abs = parsed.measurements.filter((m) => m.analyteId?.endsWith('_abs'));
  const pct = parsed.measurements.filter((m) => ['neut', 'lymph', 'mono', 'eos', 'bas'].includes(m.analyteId));

  assert.equal(abs.length, 5);
  assert.equal(pct.length, 5);
  for (const row of abs) assert.equal(row.unitCanonical, '10^9/л');
  for (const row of pct) assert.equal(row.unitCanonical, '%');
});

test('реальный бланк: латинские единицы (10^9/L, fL, pg) приводятся к справочнику', () => {
  const { parsed } = load('real-oak-2026-07-06');
  const mcv = parsed.measurements.find((m) => m.analyteId === 'mcv');
  assert.equal(mcv.unitRaw, 'fL');
  assert.equal(mcv.unitCanonical, 'фл');
  assert.equal(mcv.flag, 'normal');
});

test('реальный бланк: единица в названии строки не ломает разбор', () => {
  const { parsed } = load('real-biohim-2026-07-06');
  const amy = parsed.measurements.find((m) => m.analyteId === 'amy');
  assert.equal(amy.valueNum, 44.7);
  assert.equal(amy.unitCanonical, 'Ед/л');
});

test('реальный бланк: строка исследования не становится показателем', () => {
  const { parsed } = load('real-biohim-2026-07-06');
  assert.ok(parsed.skipped.some((s) => /биохимическ/i.test(s.line)));
});

test('реальный ОАК 2025 (ВГЦП): 13 строк, палочкоядерные не путаются с сегментоядерными', () => {
  const { parsed, expected } = load('real-oak-2025-11-14');
  assert.equal(parsed.stats.unknown, 0);
  assert.equal(parsed.stats.matched, 13);

  const result = evaluate(parsed, expected);
  assert.equal(result.clean, true, `misses: ${result.misses.map((m) => `${m.analyteId}: ${m.problem}`).join('; ')}`);

  const byId = new Map(parsed.measurements.map((m) => [m.analyteId, m]));
  assert.equal(byId.get('neut_band').valueNum, 2);
  assert.equal(byId.get('neut').valueNum, 61);
});

test('анализ мочи: качественные строки разбираются и получают флаг нормы', () => {
  const { parsed, expected } = load('real-urine-2025-11-14');
  assert.equal(parsed.stats.unknown, 0);
  assert.equal(parsed.stats.matched, 8);

  const result = evaluate(parsed, expected);
  assert.equal(result.clean, true, `misses: ${result.misses.map((m) => `${m.analyteId}: ${m.problem}`).join('; ')}`);

  const byId = new Map(parsed.measurements.map((m) => [m.analyteId, m]));
  assert.equal(byId.get('urine_color').valueText, 'соломенно-желтый');
  assert.equal(byId.get('urine_color').valueKind, 'qualitative');
  assert.equal(byId.get('urine_color').flag, 'normal');
  assert.equal(byId.get('urine_leukocytes').valueText, '0-1');
  assert.equal(byId.get('urine_leukocytes').flag, 'normal');
  assert.equal(byId.get('urine_density').valueNum, 1014);
});

test('анализ мочи: «Белок» не путается с белком общим из крови', () => {
  const { parsed } = load('real-urine-2025-11-14');
  const protein = parsed.measurements.find((m) => m.nameRaw === 'Белок');
  assert.equal(protein.analyteId, 'urine_protein');
  assert.equal(protein.valueText, 'отрицательно');
});

test('анализ мочи: значение «вне нормы» помечается abnormal, а не числом', () => {
  const parsed = parseBlank('Анализ мочи общий\nБелок    положительно\nЛейкоциты    15-20');
  const protein = parsed.measurements.find((m) => m.analyteId === 'urine_protein');
  const leuco = parsed.measurements.find((m) => m.analyteId === 'urine_leukocytes');
  assert.equal(protein.flag, 'abnormal');
  assert.equal(leuco.flag, 'abnormal');
});

test('OCR-разметка: заглушки «—» перед названием не ломают строку', () => {
  // так выглядит строка после разметки по боксам: пустые колонки слева
  const parsed = parseBlank('—\t—\t1 WBC\t—\t8.72\t4.00 - 9.50');
  assert.equal(parsed.measurements.length, 1);
  assert.equal(parsed.measurements[0].analyteId, 'wbc');
  assert.equal(parsed.measurements[0].valueNum, 8.72);
});

test('OCR-разметка: заглушка между названием и значением тоже не мешает', () => {
  const parsed = parseBlank('Гемоглобин\t—\t145\tг/л\t130 - 160');
  assert.equal(parsed.measurements[0].analyteId, 'hgb');
  assert.equal(parsed.measurements[0].valueNum, 145);
  assert.equal(parsed.measurements[0].flag, 'normal');
});

test('ИНВИТРО (Беларусь): г/дл и тыс/мкл пересчитываются вместе с референсом', () => {
  const parsed = parseBlank([
    'Гемоглобин\t15.0\tг/дл\t13.1 - 17.2',
    'Лейкоциты\t6.00\tтыс/мкл\t4.5 - 11',
    'Эритроциты\t5.00\tмлн/мкл\t4.2 - 5.6',
    'Тромбоциты\t200\tтыс/мкл\t150 - 400',
  ].join('\n'));

  const hgb = parsed.measurements.find((m) => m.analyteId === 'hgb');
  assert.equal(hgb.valueCanonical, 150);
  assert.equal(hgb.refLow, 131);
  assert.equal(hgb.refHigh, 172);
  assert.equal(hgb.flag, 'normal', '150 г/л в норме 131–172, а не выше');

  const wbc = parsed.measurements.find((m) => m.analyteId === 'wbc');
  // тыс/мкл = 10^3/мкл = 10^9/л, коэффициент 1: 6 тыс/мкл и есть 6×10^9/л
  assert.equal(wbc.valueCanonical, 6);
  assert.equal(wbc.refHigh, 11);

  const plt = parsed.measurements.find((m) => m.analyteId === 'plt');
  assert.equal(plt.valueCanonical, 200);
  assert.equal(plt.flag, 'normal');

  const rbc = parsed.measurements.find((m) => m.analyteId === 'rbc');
  assert.equal(rbc.valueCanonical, 5);
  assert.equal(rbc.flag, 'normal');
});
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseBlank } from '../src/blank.js';
import { columnBoundaries, groupRows, layoutWords, median } from '../src/layout.js';
import { evaluate } from '../src/metric.js';
import { parseDocument } from '../src/pipeline.js';
import { boxesFromRows, rowsFromText } from '../src/testing/boxes.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, '..', 'fixtures');
const read = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

test('медиана', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), 0);
});

test('слова собираются в строки по вертикали', () => {
  const words = boxesFromRows([
    ['Гемоглобин', '145', 'г/л', '130 - 160'],
    ['Глюкоза', '4,7', 'ммоль/л', '3,9 - 6,1'],
  ]);
  const rows = groupRows(words);
  assert.equal(rows.length, 2);
  // «130 - 160» приходит тремя словами, поэтому слов больше, чем ячеек
  assert.equal(rows[0].words[0].text, 'Гемоглобин');
  assert.equal(rows[0].words.at(-1).text, '160');
  assert.equal(rows[1].words[0].text, 'Глюкоза');
});

test('колонки восстанавливаются по пустому месту между ними', () => {
  const words = boxesFromRows([
    ['Гемоглобин', '145', 'г/л', '130 - 160'],
    ['Лейкоциты', '6,1', '10^9/л', '4,0 - 9,0'],
  ]);
  const cuts = columnBoundaries(words);
  assert.equal(cuts.length, 3, `границ: ${cuts.length}, ожидалось 3`);
});

test('box-разметка: blank-a разбирается без правок', () => {
  const rows = rowsFromText(read('blank-a.txt'));
  const layout = layoutWords(boxesFromRows(rows));
  assert.equal(layout.columns, 4);
  assert.equal(layout.rows, rows.length);

  const parsed = parseBlank(layout.lines.join('\n'));
  const expected = JSON.parse(read('blank-a.expected.json'));
  const result = evaluate(parsed, expected);
  assert.equal(result.clean, true, `misses: ${result.misses.map((m) => m.analyteId).join(', ')}`);
});

test('box-разметка держит вместе слова внутри ячейки (одинарный пробел между словами)', () => {
  const rows = [
    ['С-реактивный белок', '1,2', 'мг/л', '0 - 5'],
    ['Холестерин общий', '5,2', 'ммоль/л', '3,0 - 5,2'],
  ];
  const layout = layoutWords(boxesFromRows(rows));
  assert.equal(layout.columns, 4);
  const parsed = parseBlank(layout.lines.join('\n'));
  assert.equal(parsed.measurements.length, 2);
  assert.equal(parsed.measurements[0].analyteId, 'crp');
  assert.equal(parsed.measurements[1].analyteId, 'chol');
});

test('пустая ячейка единицы не сдвигает колонки', () => {
  const rows = [
    ['Креатинин', '79', '', '62 - 106'],
    ['Гемоглобин', '145', 'г/л', '130 - 160'],
  ];
  const layout = layoutWords(boxesFromRows(rows));
  assert.equal(layout.columns, 4);
  const parsed = parseBlank(layout.lines.join('\n'));
  const crea = parsed.measurements.find((m) => m.analyteId === 'crea');
  assert.ok(crea, 'креатинин не найден');
  assert.equal(crea.valueNum, 79);
  assert.equal(crea.refLow, 62);
  assert.equal(crea.refHigh, 106);
});

test('box-разметка: широкая шапка не съедает границу колонок (blank-b)', () => {
  const layout = layoutWords(boxesFromRows(rowsFromText(read('blank-b.txt'))));
  assert.equal(layout.columns, 4);
  const parsed = parseBlank(layout.lines.join('\n'));
  const expected = JSON.parse(read('blank-b.expected.json'));
  assert.equal(evaluate(parsed, expected).clean, true);
});

test('конвейер: текст → parseDocument', async () => {
  const text = read('blank-b.txt');
  const result = await parseDocument(text);
  assert.equal(result.ocr.engine, 'text');
  assert.equal(result.layout.columns, 0);
  assert.equal(result.measurements.length, 9);
  assert.equal(result.stats.unknown, 0);
});

test('конвейер: слова разметки → parseDocument(engine=text) не ломается', async () => {
  const layout = layoutWords(boxesFromRows(rowsFromText(read('blank-a.txt'))));
  const result = await parseDocument(layout.lines.join('\n'));
  assert.equal(result.measurements.length, 12);
  assert.equal(result.stats.matched, 12);
});

test('конвейер отдаёт понятную ошибку за неизвестный движок', async () => {
  await assert.rejects(() => parseDocument('текст', { engine: 'magic' }), /неизвестный движок/);
});

test('tesseract без доступных файлов ругается по делу', async () => {
  await assert.rejects(
    () => parseDocument('fixtures/blank-a.txt', { engine: 'tesseract' }),
    /файлы движка распознавания недоступны/,
  );
});

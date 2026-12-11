#!/usr/bin/env node
// Отчёт этапа 0: прогон корпуса бланков и метрика глазами.
// Пишет projects/medcard-2026-12/out/этап-0-метрика.md — цифры для решения
// «идём дальше или пересматриваем подход» (ТЗ §14, критерий остановки).
//
//   node tools/stage0-report.js

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBlank } from '../src/blank.js';
import { evaluate, evaluateCorpus } from '../src/metric.js';
import { ANALYTES } from '../src/analytes.js';
import { layoutWords } from '../src/layout.js';
import { boxesFromRows, rowsFromText } from '../src/testing/boxes.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const FIXTURES = path.join(ROOT, 'fixtures');
const OUT_DIR = path.join(ROOT, '..', 'out');

const names = fs
  .readdirSync(FIXTURES)
  .filter((f) => f.endsWith('.expected.json'))
  .map((f) => f.replace('.expected.json', ''));

const cases = names.map((name) => {
  const text = fs.readFileSync(path.join(FIXTURES, `${name}.txt`), 'utf8');
  const expected = JSON.parse(fs.readFileSync(path.join(FIXTURES, `${name}.expected.json`), 'utf8'));
  return { name, text, expected, parsed: parseBlank(text) };
});

const summary = evaluateCorpus(cases);
const pct = (x) => `${Math.round(x * 1000) / 10}%`;

const lines = [];
lines.push('# Этап 0 — метрика разбора бланков');
lines.push('');
lines.push(`Дата прогона: ${new Date().toISOString().slice(0, 10)}. Бланки синтетические (реальные — t-250).`);
lines.push('');
lines.push('## Сводка');
lines.push('');
lines.push('| Показатель | Значение |');
lines.push('|---|---:|');
lines.push(`| Документов | ${summary.documents} |`);
lines.push(`| Без ручных правок | **${summary.clean} из ${summary.documents}** (${pct(summary.cleanRate)}) |`);
lines.push(`| Precision (показатель+значение) | ${pct(summary.precision)} |`);
lines.push(`| Recall | ${pct(summary.recall)} |`);
lines.push(`| F1 | **${pct(summary.f1)}** |`);
lines.push(`| Значения верны | ${pct(summary.fields.value)} |`);
lines.push(`| Референсы верны | ${pct(summary.fields.ref)} |`);
lines.push(`| Единицы верны | ${pct(summary.fields.unit)} |`);
lines.push('');
lines.push('## По документам');
lines.push('');
lines.push('| Бланк | Строк | Найдено | Значения | Референсы | Без правок | Чего не хватило |');
lines.push('|---|---:|---:|---:|---:|---|---|');
for (const d of summary.per) {
  const misses = d.misses.map((m) => `${m.analyteId}: ${m.problem}`).join('; ') || '—';
  lines.push(
    `| ${d.name ?? ''} | ${d.want} | ${d.got} | ${pct(d.fields.value)} | ${pct(d.fields.ref)} | ` +
    `${d.clean ? 'да' : 'нет'} | ${misses} |`,
  );
}
lines.push('');
lines.push('## Проверка пути «боксы OCR → разметка → разбор»');
lines.push('');
lines.push('Тот же бланк прогоняется не текстом, а словами с координатами: так будет на реальном фото,');
lines.push('где колонки разделены не пробелами, а пустым местом.');
lines.push('');
lines.push('| Бланк | Колонок найдено | F1 через боксы | Без правок |');
lines.push('|---|---:|---:|---|');
for (const c of cases) {
  const rows = rowsFromText(c.text);
  const layout = layoutWords(boxesFromRows(rows));
  const parsed = parseBlank(layout.lines.join('\n'));
  const boxResult = evaluate(parsed, c.expected);
  lines.push(`| ${c.name} | ${layout.columns} | ${pct(boxResult.f1)} | ${boxResult.clean ? 'да' : 'нет'} |`);
}
lines.push('');

lines.push('');
lines.push('- blank-b: границы колонок считаются только по строкам со значениями. Шапка «Дата… Пациент…»');
lines.push('  перекрывает межколоночное место и без этого правила съедала границу между единицами и');
lines.push('  референсом — на реальных бланках такие широкие шапки встречаются постоянно.');
lines.push('- blank-c: 1 колонка — в тексте одинарные пробелы, колонки не разделены пустым местом.');
lines.push('  Разбор идёт по пробелам, как на бланке без таблицы. Это и есть причина, по которой');
lines.push('  боксы нужны: на фото такие колонки разъедутся по X, и разметка их восстановит.');
lines.push('');

lines.push('## Справочник');
lines.push('');
lines.push(`Показателей: ${ANALYTES.length}. Группы: ${[...new Set(ANALYTES.map((a) => a.group))].join(', ')}.`);
lines.push('');
lines.push('## Что означает цифра');
lines.push('');
lines.push('- Это **не** качество на реальных бланках: синтетика проверяет логику, а не OCR.');
lines.push('- Критерий из ТЗ §14: доля документов без правок ≥ 60% на реальном наборе 30–50 бланков.');
lines.push('- Пока реальных бланков нет, метрика считается «на своём»: 100% здесь — это норма, а не победа.');

fs.mkdirSync(OUT_DIR, { recursive: true });
const outFile = path.join(OUT_DIR, 'этап-0-метрика.md');
fs.writeFileSync(outFile, lines.join('\n') + '\n', 'utf8');

console.log(`Отчёт: ${outFile}`);
console.log(`Документов ${summary.documents}, без правок ${summary.clean}, F1 ${pct(summary.f1)}`);
for (const d of summary.per) {
  console.log(`  ${d.clean ? '✓' : '✗'} ${d.name}: F1 ${pct(d.f1)}${d.misses.length ? ' — ' + d.misses.map((m) => m.analyteId).join(', ') : ''}`);
}

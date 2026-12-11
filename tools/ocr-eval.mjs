// Метрика этапа 0 на настоящем OCR: Windows OCR → разметка → разбор → сверка
// с эталоном. Это то, что до сих пор было пересказом фотографии руками.
//
//   powershell -File tools\win-ocr.ps1 -Image ..\incoming\<фото> -Out ..\out\ocr\<имя>.json
//   node tools/ocr-eval.mjs
//
// Скрипт ничего не запускает: Windows OCR вызывается отдельно (в песочнице нельзя
// порождать процессы с пайпами), здесь только чтение JSON и расчёт метрики.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseBlank } from '../src/blank.js';
import { layoutWords } from '../src/layout.js';
import { evaluate } from '../src/metric.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OCR_DIR = path.join(ROOT, '..', 'out', 'ocr');
const FIXTURES = path.join(ROOT, 'fixtures');

// какая фотография какому эталону соответствует
const CASES = [
  { name: 'clean-oak', title: 'ОАК — чистый синтетический бланк', expected: 'real-oak-2026-07-06.expected.json' },
  { name: 'clean-blank-a', title: 'Анализы — чистый синтетический бланк', expected: 'blank-a.expected.json' },
  { name: 'oak-2026-07-06', title: 'ОАК ВОКБ 06.07.2026 (как есть)', expected: 'real-oak-2026-07-06.expected.json' },
  { name: 'oak-2026-07-06-prep', title: 'ОАК ВОКБ 06.07.2026 (препроцессинг)', expected: 'real-oak-2026-07-06.expected.json' },
  { name: 'oak-2026-07-06-deskew', title: 'ОАК ВОКБ 06.07.2026 (выравнивание)', expected: 'real-oak-2026-07-06.expected.json' },
  { name: 'biohim-2026-07-06', title: 'Биохимия ВОКБ 06.07.2026 (как есть)', expected: 'real-biohim-2026-07-06.expected.json' },
  { name: 'biohim-2026-07-06-prep', title: 'Биохимия ВОКБ 06.07.2026 (препроцессинг)', expected: 'real-biohim-2026-07-06.expected.json' },
];

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

const pct = (x) => `${Math.round(x * 1000) / 10}%`;
const results = [];

for (const item of CASES) {
  const ocrFile = path.join(OCR_DIR, `${item.name}.json`);
  if (!fs.existsSync(ocrFile)) {
    console.log(`— ${item.title}: нет OCR (${item.name}.json), пропускаю`);
    continue;
  }

  const ocr = readJson(ocrFile);
  const layout = layoutWords(ocr.words);
  const parsed = parseBlank(layout.lines.join('\n'));
  const expected = readJson(path.join(FIXTURES, item.expected));
  const result = evaluate(parsed, expected);

  results.push({ item, ocr, layout, parsed, result });

  console.log(`\n=== ${item.title} ===`);
  console.log(`OCR: ${ocr.words.length} слов, ${ocr.lines.length} строк; разметка: ${layout.columns} колонок, ${layout.rows} строк`);
  console.log(`Разбор: разобрано ${parsed.stats.parsed}, узнано ${parsed.stats.matched}, неизвестных ${parsed.stats.unknown}`);
  console.log(`Сверка с бланком: найдено ${result.tp} из ${result.want}, F1 ${pct(result.f1)}, без правок: ${result.clean ? 'да' : 'нет'}`);
  if (result.misses.length) {
    console.log('Чего не хватило:');
    for (const miss of result.misses.slice(0, 12)) console.log(`  • ${miss.analyteId}: ${miss.problem}`);
  }
}

if (results.length) {
  const total = results.reduce((n, r) => n + r.result.want, 0);
  const found = results.reduce((n, r) => n + r.result.tp, 0);
  const clean = results.filter((r) => r.result.clean).length;
  console.log(`\nИТОГО: ${found} из ${total} полей (${pct(total ? found / total : 0)}), документов без правок ${clean} из ${results.length}`);
}

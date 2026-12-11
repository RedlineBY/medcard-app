// Быстрый обзор OCR: что разбор вытащил из каждого распознанного фото.
// Без эталона: смотрим, сколько показателей вообще узнано — чтобы понять,
// где стена в съёмке, а где в движке.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseBlank } from '../src/blank.js';
import { layoutWords } from '../src/layout.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OCR_DIR = path.join(HERE, '..', '..', 'out', 'ocr');

const files = fs.readdirSync(OCR_DIR).filter((f) => f.endsWith('.json'));
console.log('файл'.padEnd(44), 'слов'.padStart(5), 'колонок'.padStart(8), 'строк'.padStart(6), 'разобрано'.padStart(10), 'узнано'.padStart(7));

for (const file of files.sort()) {
  const ocr = JSON.parse(fs.readFileSync(path.join(OCR_DIR, file), 'utf8').replace(/^\uFEFF/, ''));
  const layout = layoutWords(ocr.words);
  const parsed = parseBlank(layout.lines.join('\n'));
  console.log(
    file.replace('.json', '').padEnd(44),
    String(ocr.words.length).padStart(5),
    String(layout.columns).padStart(8),
    String(layout.rows).padStart(6),
    String(parsed.stats.parsed).padStart(10),
    String(parsed.stats.matched).padStart(7),
  );
}

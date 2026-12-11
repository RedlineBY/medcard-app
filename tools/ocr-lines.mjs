import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { layoutWords } from '../src/layout.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');

const file = process.argv[2] ?? 'oak-2026-07-06';
const ocr = JSON.parse(
  fs.readFileSync(path.join(ROOT, '..', 'out', 'ocr', `${file}.json`), 'utf8').replace(/^\uFEFF/, ''),
);

const layout = layoutWords(ocr.words);
console.log(`колонок: ${layout.columns}, строк: ${layout.rows}`);
layout.lines.forEach((line, i) => {
  console.log(String(i).padStart(3), line.replace(/\t/g, ' | '));
});

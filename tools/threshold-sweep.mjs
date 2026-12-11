// Подбор порога нечёткого сопоставления под OCR-мусор.
// Считаем не «сколько угадали», а tp и fp: снижение порога добавляет и то и другое.
//
//   node tools/threshold-sweep.mjs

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

const CASES = [
  { file: 'oak-2026-07-06-prep', expected: 'real-oak-2026-07-06.expected.json' },
  { file: 'biohim-2026-07-06-prep', expected: 'real-biohim-2026-07-06.expected.json' },
];

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));

const prepared = CASES.map((c) => {
  const ocr = readJson(path.join(OCR_DIR, `${c.file}.json`));
  const lines = layoutWords(ocr.words).lines.join('\n');
  return { lines, expected: readJson(path.join(FIXTURES, c.expected)) };
});

const thresholds = [0.84, 0.8, 0.76, 0.72, 0.68, 0.64];
console.log('порог   tp   fp   fn   точность  полнота');
for (const threshold of thresholds) {
  let tp = 0; let fp = 0; let fn = 0;
  for (const item of prepared) {
    const parsed = parseBlank(item.lines, { matchThreshold: threshold });
    const result = evaluate(parsed, item.expected);
    tp += result.tp;
    fp += result.fp;
    fn += result.fn;
  }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  console.log(
    String(threshold).padEnd(7),
    String(tp).padStart(3),
    String(fp).padStart(4),
    String(fn).padStart(4),
    `${Math.round(precision * 100)}%`.padStart(9),
    `${Math.round(recall * 100)}%`.padStart(8),
  );
}

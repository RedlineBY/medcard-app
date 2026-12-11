// Проверка ONNX-моделей PP-OCR до переноса в браузер.
//
//   node tools/ppocr-probe.mjs
//
// Печатает имена входов/выходов и размерности: если у детектора сторона кратна
// 32, а у распознавателя высота 48 — модели подходят, можно писать конвейер.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODELS = path.join(HERE, '..', 'models');

const { InferenceSession } = await import('onnxruntime-node');

function describe(meta) {
  const entries = meta instanceof Map ? [...meta.entries()] : Object.entries(meta ?? {});
  return entries.map(([name, info]) => ({
    name,
    type: info?.type,
    dims: info?.dims ?? info?.dimensions ?? null,
  }));
}

for (const file of ['ppocr_det.onnx', 'ppocr_rec_cyrillic.onnx']) {
  const session = await InferenceSession.create(path.join(MODELS, file));
  console.log(`\n=== ${file}`);
  console.log('  входы:', JSON.stringify(describe(session.inputMetadata)));
  console.log('  выходы:', JSON.stringify(describe(session.outputMetadata)));
}

const yml = fs.readFileSync(path.join(MODELS, 'ppocr_rec_cyrillic.yml'), 'utf8');
const start = yml.indexOf('character_dict:');
const chars = [];
for (const line of yml.slice(start).split(/\r?\n/).slice(1)) {
  const m = line.match(/^\s*-\s+(.*)$/);
  if (!m) break;
  chars.push(m[1].replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1'));
}

console.log(`\nсловарь: ${chars.length} символов`);
console.log(`первые: ${chars.slice(0, 15).join(' ')}`);
console.log(`кириллица есть: ${/а/.test(chars.join('')) && /я/.test(chars.join(''))}`);

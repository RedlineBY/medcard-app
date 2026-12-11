// Собирает образец сводки для врача из фикстур и пишет standalone HTML.
// Дальше headless-Chrome печатает его в PDF — так проверяется печатная вёрстка
// без ручного клика «Печать» (и без сервера).
//
//   node tools/render-summary.mjs
//   chrome --headless=new --disable-gpu --no-pdf-header-footer \
//     --print-to-pdf=out/summary-sample.pdf out/summary-sample.html

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseBlank } from '../src/blank.js';
import { summaryDocument } from '../src/summary-html.js';
import { buildSummary } from '../src/summary.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const FIXTURES = path.join(ROOT, 'fixtures');
const OUT_DIR = path.join(ROOT, '..', 'out');

const read = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

function document(measuredAt, labId, fixture) {
  const parsed = parseBlank(read(fixture));
  return {
    id: `${fixture}-${measuredAt}`,
    measuredAt,
    labId,
    deletedAt: null,
    measurements: parsed.measurements,
  };
}

const documents = [
  document('2026-05-20', 'ВГЦП', 'blank-b.txt'),
  document('2026-07-06', 'ВОКБ', 'real-oak-2026-07-06.txt'),
  document('2026-11-14', 'Синэво', 'blank-a.txt'),
];

const events = [
  { title: 'Аденурик', dose: '100 мг', startAt: '2026-09-15T00:00:00.000Z', endAt: null },
  { title: 'Витамин D', dose: '2000 МЕ', startAt: '2026-10-01T00:00:00.000Z', endAt: '2026-11-01T00:00:00.000Z' },
];

const summary = buildSummary({
  profile: { label: 'Я', birthYear: 1981 },
  documents,
  events,
  from: '2025-11-14',
});

fs.mkdirSync(OUT_DIR, { recursive: true });
const htmlFile = path.join(OUT_DIR, 'summary-sample.html');
fs.writeFileSync(htmlFile, summaryDocument(summary), 'utf8');

console.log(`HTML: ${htmlFile}`);
console.log(`Показателей: ${summary.analytes.length}, отклонений: ${summary.deviations.length}, документов: ${summary.documents.length}`);
for (const d of summary.deviations) console.log(`  вне нормы: ${d.name} ${d.value} ${d.unit} (${d.refText})`);

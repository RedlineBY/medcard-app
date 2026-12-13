import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { LABS, labOptions, normalizeLab } from '../src/labs.js';
import { extractMeta } from '../src/meta.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (name) => fs.readFileSync(path.join(HERE, '..', 'fixtures', name), 'utf8');

test('лаборатория узнаётся по полному и короткому названию', () => {
  assert.equal(normalizeLab('УЗ "Витебская областная клиническая больница"')?.id, 'vokb');
  assert.equal(normalizeLab('ВОКБ')?.id, 'vokb');
  assert.equal(normalizeLab('ВГЦП г. Витебска')?.id, 'vgcp');
  assert.equal(normalizeLab('ГУЗ «Витебская центральная поликлиника»')?.id, 'vgcp');
});

test('неизвестная лаборатория не подменяется', () => {
  assert.equal(normalizeLab('Поликлиника №3'), null);
  assert.equal(normalizeLab('Синэво')?.id, 'synevo');
  assert.equal(normalizeLab('ИНВИТРО')?.id, 'invitro');
  assert.equal(normalizeLab(''), null);
  assert.equal(normalizeLab(null), null);
});

test('шапка реального бланка даёт каноническое имя лаборатории', () => {
  const meta = extractMeta(read('real-oak-2026-07-06.txt'));
  assert.equal(meta.lab?.name, 'Витебская областная клиническая больница');
});

test('подсказки для формы не пустые и содержат короткие имена', () => {
  const options = labOptions();
  assert.equal(options.length, LABS.length);
  for (const option of options) assert.ok(option.includes('—'));
});

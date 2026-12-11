import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseBlank } from '../src/blank.js';
import { extractMeta } from '../src/meta.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, '..', 'fixtures');
const read = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

test('мета: дата анализа и лаборатория из шапки ОАК ВОКБ', () => {
  const meta = extractMeta(read('real-oak-2026-07-06.txt'));
  assert.equal(meta.date, '2026-07-06');
  assert.equal(meta.lab?.id, 'vokb');
});

test('мета: дата рождения не принимается за дату анализа', () => {
  const meta = extractMeta(read('real-oak-2025-11-14.txt'));
  assert.equal(meta.date, '2025-11-14');
  assert.equal(meta.lab?.id, 'vgcp');
});

test('мета: анализ мочи — та же дата, та же лаборатория', () => {
  const meta = extractMeta(read('real-urine-2025-11-14.txt'));
  assert.equal(meta.date, '2025-11-14');
  assert.equal(meta.lab?.id, 'vgcp');
});

test('мета: если дат нет — не угадываем', () => {
  const meta = extractMeta('Гемоглобин 145 г/л 130-160');
  assert.equal(meta.date, null);
  assert.equal(meta.lab, null);
});

test('мета: дата рождения в одиночку не становится датой анализа', () => {
  const meta = extractMeta('Дата рождения: 01.07.1981\nГемоглобин 145');
  assert.equal(meta.date, null);
});

test('мета доступна из разбора бланка', () => {
  const parsed = parseBlank(read('real-biohim-2026-07-06.txt'));
  assert.equal(parsed.meta.date, '2026-07-06');
  assert.equal(parsed.meta.lab?.id, 'vokb');
});

test('дата рождения справа «г.р.» тоже распознаётся', () => {
  const meta = extractMeta('Фамилия: Иванов\n13.03.2002 г.р.\nГемоглобин 145 г/л', { today: '2026-12-08' });
  assert.equal(meta.birthDate, '2002-03-13');
  assert.equal(meta.date, null);
});

test('старая дата помечается подозрительной, но не выбрасывается', () => {
  const meta = extractMeta('Дата исследования: 13.03.2002\nГемоглобин 145', { today: '2026-12-08' });
  assert.equal(meta.date, '2002-03-13');
  assert.equal(meta.suspicious, true);
});

test('свежая дата не подозрительна', () => {
  const meta = extractMeta('Дата анализа: 06.07.2026\nГемоглобин 145', { today: '2026-12-08' });
  assert.equal(meta.date, '2026-07-06');
  assert.equal(meta.suspicious, false);
});

test('обе даты в бланке: анализ берём, рождение отдельно', () => {
  const meta = extractMeta('Дата рождения: 13.03.2002\nДата анализа: 06.07.2026\nГемоглобин 145', { today: '2026-12-08' });
  assert.equal(meta.date, '2026-07-06');
  assert.equal(meta.birthDate, '2002-03-13');
  assert.equal(meta.suspicious, false);
});
test('старше пяти лет — уже подозрительно', () => {
  const meta = extractMeta('Дата анализа: 01.01.2020\nГемоглобин 145', { today: '2026-12-08' });
  assert.equal(meta.suspicious, true);
});

test('четырёхлетняя дата ещё проходит', () => {
  const meta = extractMeta('Дата анализа: 01.12.2022\nГемоглобин 145', { today: '2026-12-08' });
  assert.equal(meta.suspicious, false);
  assert.equal(meta.date, '2022-12-01');
});
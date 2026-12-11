import assert from 'node:assert/strict';
import test from 'node:test';

import { detectReportKind } from '../src/report-kind.js';

test('ОАК узнаётся как анализы', () => {
  const kind = detectReportKind('Гемоглобин 145 г/л\nЛейкоциты 6,1 10^9/л');
  assert.equal(kind.kind, 'analyzes');
});

test('аллергопанель не притворяется анализами', () => {
  const text = [
    'Аллергопанель ALEX3',
    'Результат общего IgE: 366 kU/L',
    'Пыльца деревьев: Bet v 1 30.10 kU/L',
    'Молоко: Bos d 4 < 0.10 kU/L',
  ].join('\n');
  const kind = detectReportKind(text);
  assert.equal(kind.kind, 'allergens');
  assert.match(kind.advice, /не разбираем/);
});

test('биохимия с IgE в списке остаётся анализами', () => {
  // IgE встречается и в обычных назначениях — одного маркера мало
  const text = 'Билирубин 7,07 мкмоль/л\nКреатинин 88 мкмоль/л\nIgE общий 45 kU/L';
  assert.equal(detectReportKind(text).kind, 'analyzes');
});

test('пустой текст и мусор дают понятный ответ', () => {
  assert.equal(detectReportKind('').kind, 'unknown');
  assert.equal(detectReportKind('какой-то произвольный текст без показателей').kind, 'unknown');
});

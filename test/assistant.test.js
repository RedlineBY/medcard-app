import assert from 'node:assert/strict';
import test from 'node:test';

import {
  answer,
  answerAnalyte,
  answerChanges,
  answerDeviations,
  answerDue,
  answerFrequent,
} from '../src/assistant.js';

const docs = [
  {
    kind: 'analysis',
    measuredAt: '2026-07-06T00:00:00.000Z',
    labId: 'ВОКБ',
    measurements: [
      { analyteId: 'hgb', nameRaw: 'Гемоглобин', valueNum: 145, flag: 'normal', unitRaw: 'г/л' },
      { analyteId: 'lymph', nameRaw: 'Лимфоциты', valueNum: 48.4, flag: 'high', unitRaw: '%' },
    ],
  },
  {
    kind: 'analysis',
    measuredAt: '2026-08-07T00:00:00.000Z',
    labId: 'ИНВИТРО',
    measurements: [
      { analyteId: 'hgb', nameRaw: 'Гемоглобин', valueNum: 150, flag: 'normal', unitRaw: 'г/л' },
      { analyteId: 'lymph', nameRaw: 'Лимфоциты', valueNum: 52.2, flag: 'high', unitRaw: '%' },
      { analyteId: 'uric', nameRaw: 'Мочевая кислота', valueNum: 430, flag: 'high', unitRaw: 'мкмоль/л' },
    ],
  },
];

test('что вне нормы: по последнему анализу', () => {
  const text = answerDeviations(docs);
  assert.match(text, /07\.08\.2026/);
  assert.match(text, /Вне нормы: 2 показателя/);
  assert.match(text, /Лимфоциты/);
  assert.match(text, /Мочевая кислота/);
  assert.doesNotMatch(text, /Гемоглобин/);
});

test('что вне нормы: без анализов — подсказка', () => {
  assert.match(answerDeviations([]), /нет анализов/);
});

test('что изменилось: считает дельту между сдачами', () => {
  const text = answerChanges(docs);
  assert.match(text, /Гемоглобин: 145 → 150 \(\+5\)/);
  assert.match(text, /Мочевая кислота/);
  assert.match(text, /впервые/);
});

test('что изменилось: нужны два анализа', () => {
  assert.match(answerChanges([docs[1]]), /Нужны минимум два/);
});

test('что пора пересдать: по интервалам и датам', () => {
  const text = answerDue(docs, { hgb: 1, lymph: 12 }, new Date('2026-12-13T00:00:00Z'));
  assert.match(text, /Гемоглобин/);
  assert.doesNotMatch(text, /Лимфоциты/);
});

test('что пора пересдать: интервалы не заданы', () => {
  assert.match(answerDue(docs, {}), /Интервалы/);
});

test('частота показателей', () => {
  const text = answerFrequent(docs);
  assert.match(text, /Гемоглобин — 2 раз/);
});

test('вопрос про конкретный показатель', () => {
  const text = answerAnalyte(docs, 'мочевая');
  assert.match(text, /07\.08\.2026/);
  assert.match(text, /430/);
  assert.equal(answerAnalyte(docs, 'магний'), null);
});

test('диспетчер понимает основные вопросы', () => {
  assert.match(answer('что вне нормы?', { docs }), /Вне нормы/);
  assert.match(answer('что изменилось', { docs }), /Сравнение/);
  assert.match(answer('что пора пересдать', { docs, intervals: { hgb: 1 }, now: new Date('2026-12-13') }), /Пора пересдать/);
  assert.match(answer('мочевая кислота', { docs }), /Найдено/);
  assert.match(answer('привет', { docs }), /не понял/);
});

test('без диагнозов и рекомендаций в ответах', () => {
  const forbidden = ['рекоменд', 'диагноз', 'принимайте', 'лечени', 'назнач'];
  for (const text of [
    answerDeviations(docs), answerChanges(docs), answerFrequent(docs),
    answerDue(docs, { hgb: 1 }, new Date('2026-12-13')),
    answerAnalyte(docs, 'мочевая'),
  ]) {
    for (const word of forbidden) {
      assert.ok(!text.toLowerCase().includes(word), `в ответе есть «${word}»: ${text}`);
    }
  }
});

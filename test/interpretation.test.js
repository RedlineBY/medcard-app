import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FORBIDDEN_WORDS,
  explainDocument,
  explainMeasurement,
  summaryLine,
} from '../src/interpretation.js';

test('высокий показатель: считается процент превышения', () => {
  const result = explainMeasurement({ name: 'Лимфоциты', value: 52.2, unit: '%', low: 19, high: 37, flag: 'high' });
  assert.equal(result.direction, 'high');
  assert.match(result.text, /выше верхней границы/);
  assert.match(result.text, /на 41,1%/);
});

test('низкий показатель: считается процент недобора', () => {
  const result = explainMeasurement({ name: 'Нейтрофилы', value: 37.8, unit: '%', low: 48, high: 78, flag: 'low' });
  assert.equal(result.direction, 'low');
  assert.match(result.text, /ниже нижней границы/);
  assert.match(result.text, /на 21,3%/);
});

test('норма объясняется без пугающих слов', () => {
  const result = explainMeasurement({ name: 'Гемоглобин', value: 150, unit: 'г/л', low: 131, high: 172, flag: 'normal' });
  assert.equal(result.direction, 'normal');
  assert.match(result.text, /в пределах нормы/);
});

test('качественный показатель объясняется словами', () => {
  const bad = explainMeasurement({ name: 'Белок', value: 'положительно', qualitative: true, flag: 'abnormal' });
  assert.equal(bad.direction, 'high');
  assert.match(bad.text, /отличается от ожидаемого/);

  const ok = explainMeasurement({ name: 'Белок', value: 'отрицательно', qualitative: true, flag: 'normal' });
  assert.equal(ok.direction, 'normal');
});

test('границы только с одной стороны не ломают расчёт', () => {
  const result = explainMeasurement({ name: 'СОЭ', value: 20, unit: 'мм/ч', low: null, high: 15, flag: 'high' });
  assert.equal(result.direction, 'high');
  assert.match(result.text, /до 15/);
});

test('в тексте нет рекомендаций и диагнозов', () => {
  const samples = [
    { name: 'Лимфоциты', value: 52, unit: '%', low: 19, high: 37, flag: 'high' },
    { name: 'Гемоглобин', value: 90, unit: 'г/л', low: 131, high: 172, flag: 'low' },
    { name: 'Глюкоза', value: 5, unit: 'ммоль/л', low: 4.1, high: 5.9, flag: 'normal' },
  ];
  for (const sample of samples) {
    const { text } = explainMeasurement(sample);
    for (const word of FORBIDDEN_WORDS) {
      assert.ok(!text.toLowerCase().includes(word), `в тексте есть «${word}»: ${text}`);
    }
  }
});

test('сводка считает отклонения и не даёт оценок', () => {
  const measurements = [
    { name: 'Гемоглобин', value: 150, unit: 'г/л', refLow: 131, refHigh: 172, flag: 'normal' },
    { name: 'Лимфоциты', value: 52.2, unit: '%', refLow: 19, refHigh: 37, flag: 'high' },
    { name: 'Нейтрофилы', value: 37.8, unit: '%', refLow: 48, refHigh: 78, flag: 'low' },
  ];
  const summary = explainDocument(measurements);
  assert.equal(summary.total, 3);
  assert.equal(summary.normal, 1);
  assert.equal(summary.deviations.length, 2);

  const line = summaryLine(summary);
  assert.match(line, /2 из 3/);
  assert.match(line, /не диагноз/);
});

test('пустой документ объясняется по-человечески', () => {
  const summary = explainDocument([]);
  assert.equal(summary.total, 0);
  assert.match(summaryLine(summary), /нет показателей/);
});

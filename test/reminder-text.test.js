import assert from 'node:assert/strict';
import test from 'node:test';

import { formatReminder } from '../src/reminder-text.js';

test('свежая просрочка — в днях', () => {
  assert.deepEqual(formatReminder(-5), { text: 'просрочено на 5 дн.', tone: 'high' });
});

test('просрочка в месяцах вместо сотен дней', () => {
  assert.deepEqual(formatReminder(-63), { text: 'просрочено на 2 мес.', tone: 'high' });
});

test('старая просрочка не печатает тысячи дней', () => {
  assert.deepEqual(formatReminder(-8672), { text: 'просрочено больше года', tone: 'high' });
});

test('будущий срок: дни, месяцы, годы', () => {
  assert.deepEqual(formatReminder(10), { text: 'через 10 дн.', tone: 'sub' });
  assert.deepEqual(formatReminder(0), { text: 'сегодня', tone: 'sub' });
  assert.deepEqual(formatReminder(90), { text: 'через 3 мес.', tone: 'sub' });
  assert.deepEqual(formatReminder(800), { text: 'через 2 г.', tone: 'sub' });
});

test('мусор на входе не ломает вывод', () => {
  assert.deepEqual(formatReminder(Number.NaN), { text: '', tone: 'sub' });
  assert.deepEqual(formatReminder(null), { text: '', tone: 'sub' });
});

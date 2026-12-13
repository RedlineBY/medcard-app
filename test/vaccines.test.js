import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BELARUS_CALENDAR,
  ageInMonths,
  ageLabel,
  buildSchedule,
  statusFor,
} from '../src/vaccines.js';

test('календарь не пустой и без дублей идентификаторов', () => {
  assert.ok(BELARUS_CALENDAR.length >= 20);
  const ids = BELARUS_CALENDAR.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('возраст в месяцах считается с поправкой на день рождения', () => {
  assert.equal(ageInMonths('2026-01-15', new Date('2026-03-14T12:00:00Z')), 1);
  assert.equal(ageInMonths('2026-01-15', new Date('2026-03-15T12:00:00Z')), 2);
  assert.equal(ageInMonths('2020-06-01', new Date('2026-12-13T12:00:00Z')), 78);
  assert.equal(ageInMonths('не дата'), null);
});

test('статусы: сделано, срок пришёл, просрочено, ещё рано', () => {
  const item = { ageMonths: 2 };
  assert.equal(statusFor({ done: true }, item, 30), 'done');
  assert.equal(statusFor({}, item, 1), 'upcoming');
  assert.equal(statusFor({}, item, 2), 'due');
  assert.equal(statusFor({}, item, 6), 'overdue');
});

test('расписание помечает сделанные прививки и считает просрочки', () => {
  const { items, counts, ageMonths } = buildSchedule({
    birthDate: '2025-12-01',
    records: [{ vaccineId: 'hepb-1', done: true }, { vaccineId: 'bcg', done: true }],
  }, new Date('2026-12-13T12:00:00Z'));

  assert.equal(ageMonths, 12);
  assert.equal(counts.done, 2);
  assert.ok(counts.overdue > 0, 'к году часть прививок уже должна быть просрочена');

  const mmr = items.find((item) => item.id === 'mmr-1');
  assert.equal(mmr.status, 'due');
});

test('ближайшие сроки — только в пределах года и по возрастанию', () => {
  const { upcoming } = buildSchedule({ birthDate: '2026-06-01' }, new Date('2026-12-13T12:00:00Z'));
  assert.ok(upcoming.length > 0);
  const ages = upcoming.map((item) => item.ageMonths);
  assert.deepEqual(ages, [...ages].sort((a, b) => a - b));
  for (const item of upcoming) assert.ok(item.ageMonths <= 18);
});

test('без даты рождения статусы не выдумываются', () => {
  const { ageMonths, counts } = buildSchedule({});
  assert.equal(ageMonths, null);
  assert.equal(counts.upcoming, BELARUS_CALENDAR.length);
});

test('подписи возраста читаются по-русски', () => {
  assert.equal(ageLabel(0), 'при рождении');
  assert.equal(ageLabel(2), '2 мес.');
  assert.equal(ageLabel(12), '1 год');
  assert.equal(ageLabel(18), '1 год 6 мес.');
  assert.equal(ageLabel(72), '6 лет');
  assert.equal(ageLabel(312), '26 лет');
});

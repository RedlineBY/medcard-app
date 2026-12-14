import assert from 'node:assert/strict';
import test from 'node:test';

import { calendarItems, groupByDate, monthGrid, monthTitle } from '../src/calendar.js';

test('сетка месяца начинается с понедельника и содержит нужное число дней', () => {
  const weeks = monthGrid(2026, 11, new Date('2026-12-14T12:00:00Z')); // декабрь 2026
  assert.equal(weeks.length >= 5, true);
  for (const week of weeks) assert.equal(week.length, 7);
  assert.equal(weeks[0][0].date, '2026-11-30');
  assert.equal(weeks.flat().filter((d) => d.inMonth).length, 31);
  assert.equal(weeks.flat().find((d) => d.date === '2026-12-14').isToday, true);
});

test('название месяца по-русски', () => {
  assert.equal(monthTitle(2026, 11), 'Декабрь 2026');
  assert.equal(monthTitle(2026, 0), 'Январь 2026');
});

test('препараты: начало и конец курса', () => {
  const items = calendarItems({
    events: [
      { kind: 'drug', title: 'Аденурик', startAt: '2026-02-01T00:00:00Z', endAt: null },
      { kind: 'drug', title: 'Витамин D', startAt: '2026-12-01T00:00:00Z', endAt: '2026-12-20T00:00:00Z' },
      { kind: 'note', title: 'Заметка', startAt: '2026-12-05T00:00:00Z' },
    ],
  });
  assert.equal(items.length, 3);
  assert.equal(items[0].title, 'Начало приёма: Аденурик');
  assert.equal(items[2].title, 'Окончание приёма: Витамин D');
  assert.ok(items.every((i) => i.kind === 'med'));
});

test('пересдачи считаются от последней сдачи и интервала', () => {
  const items = calendarItems({
    docs: [{ measuredAt: '2026-11-14T00:00:00Z', measurements: [{ analyteId: 'hgb', nameRaw: 'Гемоглобин' }] }],
    intervals: { hgb: 3 },
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].date.slice(0, 7), '2027-02');
  assert.match(items[0].title, /Пересдать: Гемоглобин/);
});

test('прививки: только несделанные и только по возрасту', () => {
  const items = calendarItems({
    birthDate: '2025-12-01',
    vaccinations: [{ vaccineId: 'bcg' }],
    vaccineCalendar: [
      { id: 'bcg', name: 'БЦЖ-М', ageMonths: 0 },
      { id: 'dtp-1', name: 'АКДС, 1-я доза', ageMonths: 2 },
    ],
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'vaccine');
  assert.equal(items[0].date, '2026-02-01');
});

test('группировка по дате и пустые данные', () => {
  const grouped = groupByDate([
    { date: '2026-12-15', title: 'A' },
    { date: '2026-12-15', title: 'B' },
    { date: '2026-12-20', title: 'C' },
  ]);
  assert.equal(grouped.get('2026-12-15').length, 2);
  assert.equal(grouped.get('2026-12-20').length, 1);
  assert.deepEqual(calendarItems({}), []);
});

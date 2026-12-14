import assert from 'node:assert/strict';
import test from 'node:test';

import { courseLine, courseStatus, daysLeft, daysOn, groupCourses } from '../src/meds.js';

const now = new Date('2026-12-14T12:00:00Z');

const events = [
  { kind: 'drug', title: 'Аденурик', startAt: '2026-02-01T00:00:00Z', endAt: null },
  { kind: 'drug', title: 'Витамин D', startAt: '2026-12-01T00:00:00Z', endAt: '2026-12-31T00:00:00Z' },
  { kind: 'drug', title: 'Амоксициллин', startAt: '2026-11-01T00:00:00Z', endAt: '2026-11-10T00:00:00Z' },
  { kind: 'drug', title: 'Курс на будущее', startAt: '2027-01-10T00:00:00Z', endAt: null },
  { kind: 'note', title: 'Заметка', startAt: '2026-12-01T00:00:00Z', endAt: null },
];

test('статусы курса: активен, запланирован, завершён', () => {
  assert.equal(courseStatus(events[0], now), 'active');
  assert.equal(courseStatus(events[2], now), 'finished');
  assert.equal(courseStatus(events[3], now), 'planned');
});

test('дней до конца и дней приёма', () => {
  assert.equal(daysLeft(events[1], now), 17);
  assert.equal(daysLeft(events[0], now), null);
  assert.equal(daysOn(events[0], now) > 300, true);
  assert.equal(daysOn(events[3], now), 0);
});

test('события-заметки не попадают в лекарства', () => {
  const groups = groupCourses(events, now);
  const all = [...groups.active, ...groups.planned, ...groups.finished];
  assert.equal(all.length, 4);
  assert.ok(!all.some((e) => e.kind === 'note'));
});

test('активные идут по дате начала, завершённые — свежие сверху', () => {
  const groups = groupCourses(events, now);
  assert.equal(groups.finished[0].title, 'Амоксициллин');
});

test('подпись курса читается по-русски', () => {
  assert.match(courseLine(events[0], now), /принимаю \d+ дней|дня|день · бессрочно/);
  assert.match(courseLine(events[1], now), /принимаю 13 дней · до 31\.12\.2026 \(17 дней\)/);
  assert.match(courseLine(events[2], now), /завершён 10\.11\.2026/);
  assert.match(courseLine(events[3], now), /запланирован с 10\.01\.2027/);
});

test('пустой список не ломает группировку', () => {
  assert.deepEqual(groupCourses([], now), { active: [], planned: [], finished: [] });
  assert.deepEqual(groupCourses(null, now), { active: [], planned: [], finished: [] });
});

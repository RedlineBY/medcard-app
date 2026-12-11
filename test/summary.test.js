import assert from 'node:assert/strict';
import test from 'node:test';

import { addMonths, buildReminders, daysBetween, intervalFor } from '../src/reminders.js';
import { buildSparkline } from '../src/sparkline.js';
import { buildSummary, summaryIsEmpty } from '../src/summary.js';

function doc(date, rows, extra = {}) {
  return {
    id: date,
    measuredAt: date,
    labId: extra.lab ?? null,
    deletedAt: extra.deletedAt ?? null,
    measurements: rows.map(([analyteId, value, flag, refLow, refHigh]) => ({
      analyteId,
      valueNum: value,
      valueCanonical: value,
      unitCanonical: 'ед',
      flag,
      refKind: refLow != null && refHigh != null ? 'range' : 'none',
      refLow: refLow ?? null,
      refHigh: refHigh ?? null,
    })),
  };
}

const profile = { label: 'Я', birthYear: 1980 };

test('сводка: показатели, последние значения, отклонения, документы', () => {
  const documents = [
    doc('2026-03-01', [['hgb', 130, 'normal', 130, 160], ['glu', 5.0, 'normal', 3.9, 6.1]], { lab: 'A' }),
    doc('2026-11-14', [['hgb', 145, 'normal', 130, 160], ['glu', 6.6, 'high', 3.9, 6.1]], { lab: 'B' }),
  ];

  const summary = buildSummary({ profile, documents });
  assert.equal(summary.analytes.length, 2);
  assert.deepEqual(summary.analytes.map((a) => a.id).sort(), ['glu', 'hgb']);

  const glu = summary.analytes.find((a) => a.id === 'glu');
  assert.equal(glu.latest.value, 6.6);
  assert.equal(glu.points.length, 2);
  assert.equal(glu.trend, 'up');
  assert.equal(glu.refText, '3.9–6.1');

  assert.equal(summary.deviations.length, 1);
  assert.equal(summary.deviations[0].analyteId, 'glu');
  assert.equal(summary.documents.length, 2);
});

test('сводка: период отсекает старые документы', () => {
  const documents = [
    doc('2024-01-01', [['hgb', 120, 'low', 130, 160]]),
    doc('2026-11-14', [['hgb', 145, 'normal', 130, 160]]),
  ];
  const summary = buildSummary({ profile, documents, from: '2026-01-01' });
  assert.equal(summary.documents.length, 1);
  assert.equal(summary.analytes[0].points.length, 1);
  assert.equal(summary.deviations.length, 0);
});

test('сводка: выбор показателей и пустая сводка', () => {
  const documents = [doc('2026-11-14', [['hgb', 145, 'normal', 130, 160], ['glu', 5.1, 'normal', 3.9, 6.1]])];
  const summary = buildSummary({ profile, documents, analyteIds: ['hgb'] });
  assert.deepEqual(summary.analytes.map((a) => a.id), ['hgb']);
  assert.equal(summaryIsEmpty(buildSummary({ profile, documents: [] })), true);
});

test('напоминания: срок считается от последней сдачи', () => {
  const documents = [doc('2026-01-15', [['hgb', 145, 'normal', 130, 160]])];
  const [reminder] = buildReminders({ documents, today: '2026-12-07' });
  assert.equal(reminder.analyteId, 'hgb');
  assert.equal(reminder.dueDate.slice(0, 10), '2027-01-15');
  assert.equal(reminder.overdue, false);
});

test('напоминания: просрочка и сортировка по сроку', () => {
  const documents = [
    doc('2025-01-10', [['hgb', 145, 'normal', 130, 160]]),
    doc('2026-11-01', [['glu', 5.0, 'normal', 3.9, 6.1]]),
  ];
  const list = buildReminders({ documents, today: '2026-12-07' });
  assert.equal(list[0].analyteId, 'hgb');
  assert.equal(list[0].overdue, true);
  assert.ok(list[0].daysLeft < 0);
  assert.equal(list[1].analyteId, 'glu');
});

test('события попадают в сводку с датами и дозой', () => {
  const documents = [doc('2026-07-06', [['ua', 0.43, 'unknown', null, null]])];
  const summary = buildSummary({
    profile: { label: 'Я' },
    documents,
    events: [{ title: 'Аденурик', dose: '100 мг', startAt: '2026-07-14T00:00:00.000Z', endAt: null }],
  });

  assert.equal(summary.events.length, 1);
  assert.equal(summary.events[0].title, 'Аденурик');
  assert.equal(summary.events[0].dose, '100 мг');
});

test('удалённые события в сводку не попадают', () => {
  const summary = buildSummary({
    profile: { label: 'Я' },
    documents: [doc('2026-07-06', [['ua', 0.43, 'unknown', null, null]])],
    events: [{ title: 'Старое', startAt: '2026-01-01T00:00:00.000Z', deletedAt: '2026-02-01T00:00:00.000Z' }],
  });
  assert.deepEqual(summary.events, []);
});

test('напоминания: по показаниям не напоминаем, полгода для HbA1c', () => {
  const documents = [doc('2026-01-01', [['crp', 1.0, 'normal', 0, 5], ['hba1c', 5.4, 'normal', 4, 6]])];
  const list = buildReminders({ documents, today: '2026-12-07' });
  assert.deepEqual(list.map((r) => r.analyteId), ['hba1c']);
  assert.equal(list[0].dueDate.slice(0, 10), '2026-07-01');
  assert.equal(intervalFor('crp'), null);
  assert.equal(intervalFor('hgb'), 12);
});

test('напоминания: интервал можно переопределить под контроль лечения', () => {
  const documents = [doc('2026-01-10', [['ua', 0.43, 'unknown', null, null]])];

  const byDefault = buildReminders({ documents, today: '2026-12-07' });
  assert.equal(byDefault[0].dueDate.slice(0, 10), '2027-01-10');

  const custom = buildReminders({ documents, today: '2026-12-07', intervals: { ua: 3 } });
  assert.equal(custom[0].dueDate.slice(0, 10), '2026-04-10');
  assert.equal(custom[0].overdue, true);
});

test('напоминания: интервал 0 отключает, null возвращает значение по умолчанию', () => {
  const documents = [doc('2026-01-10', [['ua', 0.43, 'unknown', null, null]])];

  assert.deepEqual(buildReminders({ documents, today: '2026-12-07', intervals: { ua: 0 } }), []);

  const byDefault = buildReminders({ documents, today: '2026-12-07', intervals: { ua: null } });
  assert.equal(byDefault[0].dueDate.slice(0, 10), '2027-01-10');
});

test('прибавление месяцев не вылезает за конец месяца', () => {
  assert.equal(addMonths('2026-01-31', 1).slice(0, 10), '2026-02-28');
  assert.equal(addMonths('2026-03-31', 1).slice(0, 10), '2026-04-30');
  assert.equal(daysBetween('2026-01-01', '2026-01-31'), 30);
});

test('мини-график: путь, полоса референса, точки', () => {
  const line = buildSparkline([{ value: 4 }, { value: 6 }, { value: 5 }], { refLow: 3.9, refHigh: 6.1 });
  assert.ok(line.path.startsWith('M'));
  assert.equal(line.dots.length, 3);
  assert.ok(line.band.y0 < line.band.y1);

  const single = buildSparkline([{ value: 5 }]);
  assert.equal(single.dots.length, 1);
  assert.ok(single.path.startsWith('M'));

  const empty = buildSparkline([]);
  assert.equal(empty.path, null);
  assert.equal(empty.band, null);
});

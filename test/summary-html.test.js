import assert from 'node:assert/strict';
import test from 'node:test';

import { summaryDocument, summaryMarkup } from '../src/summary-html.js';

const summary = {
  profile: { label: 'Я' },
  period: { from: '2026-01-01', to: '2026-12-07' },
  analytes: [
    {
      id: 'glu', name: 'Глюкоза', unit: 'ммоль/л', refText: '3.9–6.1',
      latest: { value: 6.3, date: '2026-11-14' }, trend: 'up', points: [],
    },
  ],
  deviations: [
    { analyteId: 'glu', name: 'Глюкоза', value: 6.3, unit: 'ммоль/л', refText: '3.9–6.1', flag: 'high', date: '2026-11-14' },
  ],
  documents: [{ date: '2026-11-14', lab: 'Синэво', count: 12 }],
  events: [{ title: 'Аденурик', dose: '100 мг', startAt: '2026-07-14', endAt: null }],
  generatedAt: '2026-12-07T10:00:00.000Z',
};

test('сводка содержит обязательные разделы и дисклеймер', () => {
  const html = summaryMarkup(summary);
  assert.match(html, /Сводка анализов · Я/);
  assert.match(html, /Отклонения от референса/);
  assert.match(html, /Показатели/);
  assert.match(html, /Исходные документы/);
  assert.match(html, /Не являются медицинским документом/);
  assert.match(html, /14\.11\.2026/);
});

test('отклонение попадает в таблицу с флагом', () => {
  const html = summaryMarkup(summary);
  assert.match(html, /Глюкоза/);
  assert.match(html, /class="flag high"/);
});

test('пустые отклонения подписаны, а не оставлены пустой таблицей', () => {
  const html = summaryMarkup({ ...summary, deviations: [] });
  assert.match(html, /Отклонений от референса нет/);
});

test('значения и названия экранируются: HTML из данных не исполняется', () => {
  const html = summaryMarkup({
    ...summary,
    profile: { label: '<script>alert(1)</script>' },
    analytes: [{ ...summary.analytes[0], name: 'Глюкоза <b>' }],
  });
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /Глюкоза &lt;b&gt;/);
});

test('самостоятельный документ — валидная страница с печатными стилями', () => {
  const html = summaryDocument(summary);
  assert.ok(html.startsWith('<!doctype html>'));
  assert.match(html, /@page \{ size: A4/);
  assert.match(html, /Не являются медицинским документом/);
  assert.ok(html.trim().endsWith('</html>'));
});

test('сводка печатает приём препаратов с датой и дозой', () => {
  const html = summaryMarkup(summary);
  assert.match(html, /Приём препаратов и события/);
  assert.match(html, /Аденурик, 100 мг/);
  assert.match(html, /14\.07\.2026/);
  assert.match(html, /по настоящее/);
});

test('без событий раздела нет', () => {
  const html = summaryMarkup({ ...summary, events: [] });
  assert.equal(html.includes('Приём препаратов'), false);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import { filterDocuments, filterSummary, matchesQuery, normalizeQuery } from '../src/doc-search.js';

const docs = [
  {
    id: 'a1',
    kind: 'analysis',
    measuredAt: '2026-08-07T00:00:00.000Z',
    labId: 'ИНВИТРО',
    note: '',
    favorite: true,
    measurements: [
      { nameRaw: 'Гемоглобин', value: 150 },
      { nameRaw: 'Лимфоциты, %', value: 52.2 },
    ],
  },
  {
    id: 'c1',
    kind: 'conclusion',
    measuredAt: '2026-11-20T00:00:00.000Z',
    labId: 'ВОКБ',
    note: 'Приём терапевта: без жалоб, контроль через 6 месяцев',
    favorite: false,
    measurements: [],
  },
];

test('нормализация: регистр, ё и пробелы', () => {
  assert.equal(normalizeQuery('  Гемоглобин   Ёлка '), 'гемоглобин елка');
});

test('поиск по названию показателя и лаборатории', () => {
  assert.equal(matchesQuery(docs[0], 'лимфоцит'), true);
  assert.equal(matchesQuery(docs[0], 'инвитро'), true);
  assert.equal(matchesQuery(docs[0], 'вокб'), false);
});

test('поиск по дате в обеих формах', () => {
  assert.equal(matchesQuery(docs[0], '07.08.2026'), true);
  assert.equal(matchesQuery(docs[0], '2026-08-07'), true);
  assert.equal(matchesQuery(docs[1], '07.08.2026'), false);
});

test('поиск по тексту заключения, несколько слов', () => {
  assert.equal(matchesQuery(docs[1], 'терапевт контроль'), true);
  assert.equal(matchesQuery(docs[1], 'терапевт анестезия'), false);
});

test('пустой запрос показывает всё', () => {
  assert.equal(filterDocuments(docs, { query: '' }).length, 2);
});

test('фильтр по типу и избранному', () => {
  assert.equal(filterDocuments(docs, { kind: 'conclusion' }).length, 1);
  assert.equal(filterDocuments(docs, { favoritesOnly: true }).length, 1);
  assert.equal(filterDocuments(docs, { favoritesOnly: true, query: 'вокб' }).length, 0);
});

test('подпись показывает, сколько найдено', () => {
  assert.equal(filterSummary(2, 2), 'Всего документов: 2');
  assert.equal(filterSummary(2, 1), 'Найдено: 1 из 2');
  assert.equal(filterSummary(0, 0), 'Документов пока нет');
});

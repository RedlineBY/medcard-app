import assert from 'node:assert/strict';
import test from 'node:test';

import { buildChart, shortDate } from '../src/chart.js';

test('ось времени: точки стоят по датам, а не по индексам', () => {
  const chart = buildChart({
    points: [
      { measuredAt: '2026-01-10', value: 1 },
      { measuredAt: '2026-01-20', value: 2 },
      { measuredAt: '2026-06-01', value: 3 },
    ],
  });
  assert.equal(chart.empty, false);
  const xs = chart.dots.map((d) => d.x);
  assert.ok(xs[0] < xs[1] && xs[1] < xs[2], 'иксы должны возрастать');

  // первые две точки вплотную, третья далеко: разрыв по времени виден
  const closeGap = xs[1] - xs[0];
  const farGap = xs[2] - xs[1];
  assert.ok(farGap > closeGap * 5, `дальняя точка должна отстоять: ${closeGap} против ${farGap}`);
});

test('линия события встаёт на свою дату', () => {
  const chart = buildChart({
    points: [
      { measuredAt: '2026-01-10', value: 1 },
      { measuredAt: '2026-06-01', value: 3 },
    ],
    events: [{ startAt: '2026-03-15', title: 'Аденурик' }],
  });
  assert.equal(chart.eventLines.length, 1);
  const line = chart.eventLines[0];
  assert.ok(line.x > chart.dots[0].x && line.x < chart.dots[1].x);
  assert.equal(line.title, 'Аденурик');
});

test('событие вне периода не рисуется', () => {
  const chart = buildChart({
    points: [{ measuredAt: '2026-01-10', value: 1 }, { measuredAt: '2026-02-10', value: 2 }],
    events: [{ startAt: '2025-01-01', endAt: '2025-02-01', title: 'Старое' }],
  });
  assert.deepEqual(chart.eventLines, []);
});

test('полоса референса и подписи оси', () => {
  const chart = buildChart({
    points: [{ measuredAt: '2026-01-10', value: 5 }, { measuredAt: '2026-03-10', value: 6 }],
    refLow: 4,
    refHigh: 6.5,
  });
  assert.ok(chart.band.y0 < chart.band.y1, 'верх референса выше низа по Y');
  assert.equal(chart.xTicks.length, 3);
  assert.equal(chart.yTicks.length, 3);
  assert.match(chart.xTicks[0].label, /^\d{2}\.\d{2}\.\d{2}$/);
});

test('одна точка: график не пустой, точка в центре', () => {
  const chart = buildChart({ points: [{ measuredAt: '2026-01-10', value: 5 }] });
  assert.equal(chart.empty, false);
  assert.equal(chart.dots.length, 1);
  assert.equal(chart.area, null);
});

test('пустой вход и даты-мусор', () => {
  assert.equal(buildChart({ points: [] }).empty, true);
  assert.equal(buildChart({ points: [{ measuredAt: 'не дата', value: 1 }] }).empty, true);
});

test('короткая подпись даты', () => {
  assert.equal(shortDate(Date.parse('2026-07-06T00:00:00Z')), '06.07.26');
});

test('все сдачи в один день — одна подпись оси, а не три одинаковых', () => {
  const chart = buildChart({
    points: [
      { measuredAt: '2002-03-13', value: 3.4 },
      { measuredAt: '2002-03-13', value: 19 },
    ],
  });
  assert.equal(chart.xTicks.length, 1);
  assert.equal(chart.xTicks[0].label, '13.03.02');
  assert.equal(chart.xTicks[0].anchor, 'middle');
});

test('подписи оси не повторяются и не обрезаются по краям', () => {
  const chart = buildChart({
    points: [
      { measuredAt: '2026-01-10', value: 1 },
      { measuredAt: '2026-06-01', value: 3 },
    ],
  });
  const labels = chart.xTicks.map((t) => t.label);
  assert.equal(new Set(labels).size, labels.length);
  assert.equal(chart.xTicks[0].anchor, 'start');
  assert.equal(chart.xTicks[chart.xTicks.length - 1].anchor, 'end');
});
test('одна дата: точек без линии, чтобы не рисовать несуществующее время', () => {
  const chart = buildChart({
    points: [
      { measuredAt: '2002-03-13', value: 3.4 },
      { measuredAt: '2002-03-13', value: 19 },
    ],
  });
  assert.equal(chart.path, '');
  assert.equal(chart.area, null);
  assert.equal(chart.dots.length, 2);
});
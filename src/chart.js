// График динамики по настоящей оси времени.
//
// Прежний мини-график строился по индексам точек: две сдачи в июле и одна в январе
// выглядели как три равных шага — и вертикальная линия события соврала бы о дате.
// Здесь шкала X — календарь, поэтому линия начала препарата встаёт на своё место.
//
// Модуль чистый (без DOM): возвращает готовые координаты, рисует их app.js.

const DAY = 86_400_000;

function toMs(value) {
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : t;
}

/** Короткая подпись даты для оси: 06.07.26 */
export function shortDate(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${String(d.getUTCFullYear()).slice(2)}`;
}

function niceTicks(from, to, count = 3) {
  if (to <= from) return [from];
  const step = (to - from) / (count - 1);
  return Array.from({ length: count }, (_, i) => Math.round(from + step * i));
}

/**
 * @param {object} input
 * @param {Array<{measuredAt:string, value:number|null, flag?:string}>} input.points
 * @param {Array<{startAt:string, endAt?:string|null, title:string}>} [input.events]
 * @param {number} [input.refLow] @param {number} [input.refHigh]
 * @param {number} [input.width] @param {number} [input.height]
 */
export function buildChart({
  points = [],
  events = [],
  refLow = null,
  refHigh = null,
  width = 640,
  height = 240,
  padding = { top: 18, right: 12, bottom: 28, left: 44 },
} = {}) {
  const series = (points ?? [])
    .map((p) => ({ ...p, t: toMs(p.measuredAt), value: Number(p.value) }))
    .filter((p) => p.t != null)
    .sort((a, b) => a.t - b.t);

  if (!series.length) return { empty: true };

  const first = series[0];
  const last = series[series.length - 1];
  const t0 = first.t;
  const t1 = last.t > first.t ? last.t : first.t + DAY;
  const singleDay = first.t === last.t;

  const values = series.filter((p) => Number.isFinite(p.value)).map((p) => p.value);
  const bounds = [...values];
  if (Number.isFinite(refLow)) bounds.push(refLow);
  if (Number.isFinite(refHigh)) bounds.push(refHigh);

  let min = Math.min(...bounds);
  let max = Math.max(...bounds);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const span = max - min;
  min -= span * 0.08;
  max += span * 0.08;

  const innerW = width - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;

  const xOf = (t) => padding.left + ((t - t0) / (t1 - t0)) * innerW;
  const yOf = (v) => padding.top + innerH - ((v - min) / (max - min)) * innerH;
  const round = (n) => Math.round(n * 10) / 10;

  const dots = series
    .filter((p) => Number.isFinite(p.value))
    .map((p) => ({ x: round(xOf(p.t)), y: round(yOf(p.value)), value: p.value, flag: p.flag, t: p.t }));

  // Одна дата — линии нет: соединять точки «по времени» нечем, это была бы
  // выдумка. Остаются точки, а ось честно говорит, что день один.
  const path = singleDay ? '' : dots.map((d, i) => `${i === 0 ? 'M' : 'L'}${d.x} ${d.y}`).join(' ');
  const area = !singleDay && dots.length > 1
    ? `${path} L${dots[dots.length - 1].x} ${padding.top + innerH} L${dots[0].x} ${padding.top + innerH} Z`
    : null;

  const band = Number.isFinite(refLow) && Number.isFinite(refHigh)
    ? { y0: round(yOf(refHigh)), y1: round(yOf(refLow)) }
    : null;

  // Подписи оси: убираем дубли. Если все сдачи в один день, три одинаковые
  // «13.03.02» подряд — это шум; остаётся одна подпись по центру.
  const seenLabels = new Set();
  const xTicks = [];
  for (const t of singleDay ? [first.t] : niceTicks(t0, t1, 3)) {
    const label = shortDate(t);
    if (seenLabels.has(label)) continue;
    seenLabels.add(label);
    xTicks.push({ x: round(xOf(t)), label });
  }
  if (xTicks.length === 1) {
    xTicks[0].x = round(padding.left + innerW / 2);
  }
  xTicks.forEach((tick, index) => {
    tick.anchor = xTicks.length === 1 ? 'middle' : index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle';
  });
  const yTicks = [min, (min + max) / 2, max].map((v) => ({ y: round(yOf(v)), label: String(round(v)) }));

  // Линии событий: попадают на ось по дате, даже если анализ только один.
  const eventLines = (events ?? [])
    .map((event) => {
      const start = toMs(event.startAt);
      if (start == null) return null;
      const end = event.endAt ? toMs(event.endAt) : null;
      const visible = start <= t1 && (end == null ? start >= t0 : end >= t0);
      if (!visible) return null;
      return {
        x: round(xOf(Math.min(Math.max(start, t0), t1))),
        title: event.title,
        startAt: event.startAt,
        endAt: event.endAt ?? null,
      };
    })
    .filter(Boolean);

  return {
    empty: false,
    width,
    height,
    padding,
    path,
    area,
    band,
    dots,
    xTicks,
    yTicks,
    eventLines,
    axis: {
      x0: padding.left,
      x1: width - padding.right,
      y0: padding.top + innerH,
    },
    range: { from: t0, to: t1 },
  };
}

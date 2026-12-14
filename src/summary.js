// Сводка для врача (ТЗ §11): только факты из истории, без интерпретаций.
// Формируется в браузере, отдаётся печатью в PDF — сервер не участвует,
// поэтому экспорт не становится каналом утечки.

import { BY_ID } from './analytes.js';

const TREND_EPSILON = 0.02; // 2% — ниже этого считаем «без изменений»

function trendOf(points) {
  const nums = points.filter((p) => Number.isFinite(p.value));
  if (nums.length < 2) return null;
  const prev = nums[nums.length - 2].value;
  const last = nums[nums.length - 1].value;
  if (!Number.isFinite(prev) || prev === 0) return null;
  const delta = (last - prev) / Math.abs(prev);
  if (Math.abs(delta) < TREND_EPSILON) return 'flat';
  return delta > 0 ? 'up' : 'down';
}

function inRange(iso, from, to) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return false;
  if (from && t < Date.parse(from)) return false;
  if (to && t > Date.parse(to)) return false;
  return true;
}

function refText(point) {
  if (point.refLow != null && point.refHigh != null) return `${point.refLow}–${point.refHigh}`;
  if (point.refHigh != null) return `< ${point.refHigh}`;
  if (point.refLow != null) return `> ${point.refLow}`;
  return '—';
}

/**
 * @param {object} input
 * @param {{label:string, birthYear?:number|null}} input.profile
 * @param {Array} input.documents — как отдаёт store.listDocuments
 * @param {string} [input.from] — ISO-дата начала периода
 * @param {string} [input.to]
 * @param {string[]} [input.analyteIds] — какие показатели включать (по умолчанию все)
 */
export function buildSummary({ profile, documents, events = [], from = null, to = null, analyteIds = null, vaccinations = [], sos = null }) {
  const docs = (documents ?? [])
    .filter((doc) => !doc.deletedAt && inRange(doc.measuredAt, from, to))
    .sort((a, b) => a.measuredAt.localeCompare(b.measuredAt));

  const wanted = analyteIds ? new Set(analyteIds) : null;
  const byAnalyte = new Map();

  for (const doc of docs) {
    for (const m of doc.measurements) {
      if (!m.analyteId) continue;
      if (wanted && !wanted.has(m.analyteId)) continue;
      const analyte = BY_ID.get(m.analyteId);
      if (!analyte) continue;

      const point = {
        date: doc.measuredAt,
        // Качественный показатель («соломенно-желтый») в график не идёт числом,
        // но в таблицу попасть должен.
        value: m.valueKind === 'qualitative' ? m.valueText : (m.valueCanonical ?? m.valueNum),
        valueKind: m.valueKind,
        flag: m.flag,
        refLow: m.refLow,
        refHigh: m.refHigh,
        refKind: m.refKind,
        lab: doc.labId ?? null,
      };

      if (!byAnalyte.has(m.analyteId)) {
        byAnalyte.set(m.analyteId, {
          id: m.analyteId,
          name: analyte.name,
          unit: m.unitCanonical ?? analyte.unit,
          points: [],
        });
      }
      byAnalyte.get(m.analyteId).points.push(point);
    }
  }

  const analytes = [...byAnalyte.values()]
    .map((entry) => {
      const points = entry.points.sort((a, b) => a.date.localeCompare(b.date));
      const last = points[points.length - 1] ?? null;
      return {
        ...entry,
        points,
        latest: last,
        trend: trendOf(points),
        refText: last ? refText(last) : '—',
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  const deviations = analytes
    .filter((a) => a.latest && (a.latest.flag === 'high' || a.latest.flag === 'low' || a.latest.flag === 'abnormal'))
    .map((a) => ({
      analyteId: a.id,
      name: a.name,
      value: a.latest.value,
      unit: a.unit,
      refText: a.refText,
      flag: a.latest.flag,
      date: a.latest.date,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  return {
    profile: { label: profile.label, birthYear: profile.birthYear ?? null },
    period: {
      from: from ?? (docs[0]?.measuredAt ?? null),
      to: to ?? (docs[docs.length - 1]?.measuredAt ?? null),
    },
    analytes,
    deviations,
    documents: docs.map((doc) => ({
      date: doc.measuredAt,
      lab: doc.labId ?? null,
      count: doc.measurements.length,
    })),
    // События (препараты) — рядом с показателями, а не вместо них: врач видит
    // даты приёма и сам решает, что с этим делать.
    events: (events ?? [])
      .filter((event) => !event.deletedAt)
      .filter((event) => (to ? event.startAt <= to : true))
      .sort((a, b) => a.startAt.localeCompare(b.startAt))
      .map((event) => ({
        title: event.title,
        dose: event.dose || null,
        startAt: event.startAt,
        endAt: event.endAt ?? null,
      })),
    // Прививки и SOS-карточка — не показатели, но врачу их удобно видеть в отчёте.
    vaccinations: vaccinations ?? [],
    sos: sos ?? null,
    generatedAt: new Date().toISOString(),
  };
}

/** Для печати: сколько показателей попало и есть ли что печатать. */
export function summaryIsEmpty(summary) {
  return !summary || !summary.analytes.length;
}

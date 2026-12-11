// Напоминания о повторной сдаче: не медицинская рекомендация, а расписание
// из уже сданных анализов. «Пора повторить» = прошло больше интервала.
//
// Интервал — не диагноз и не норма: это сколько времени прошло с прошлой сдачи.
// Пользователь видит дату и решает сам; приложение не советует «сдайте срочно».

/** Месяцы между повторными сдачами. null — не напоминаем (сдаётся по показаниям). */
export const DEFAULT_INTERVALS = {
  hba1c: 6,
  crp: null,
  k: null,
  na: null,
  ca: null,
  mg: null,
  esr: 12,
  vitd: 12,
  b12: 12,
  ferritin: 12,
};

const FALLBACK_MONTHS = 12;

export function intervalFor(analyteId) {
  if (analyteId in DEFAULT_INTERVALS) return DEFAULT_INTERVALS[analyteId];
  return FALLBACK_MONTHS;
}

/** Прибавить месяцы к ISO-дате, не вылезая за конец месяца (31 марта + 1 мес → 30 апреля). */
export function addMonths(iso, months) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString();
}

export function daysBetween(fromIso, toIso) {
  const a = Date.parse(fromIso);
  const b = Date.parse(toIso);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.floor((b - a) / 86_400_000);
}

/**
 * @param {object} input
 * @param {Array} input.documents — документы истории
 * @param {string} [input.today] — ISO-дата «сегодня» (для тестов и для показа)
 * @param {object} [input.intervals] — переопределение интервалов
 * @returns {Array<{analyteId,lastDate,dueDate,daysLeft,overdue,title}>}
 */
export function buildReminders({ documents, today = new Date().toISOString(), intervals = {} }) {
  const lastByAnalyte = new Map();

  for (const doc of documents ?? []) {
    if (doc.deletedAt) continue;
    for (const m of doc.measurements) {
      if (!m.analyteId) continue;
      const prev = lastByAnalyte.get(m.analyteId);
      if (!prev || doc.measuredAt > prev) lastByAnalyte.set(m.analyteId, doc.measuredAt);
    }
  }

  const out = [];
  for (const [analyteId, lastDate] of lastByAnalyte) {
    // Переопределение: число > 0 — свой интервал, 0 — «не напоминать»,
    // null — «вернуть значение по умолчанию» (так его и трактуем).
    const hasOverride = Object.prototype.hasOwnProperty.call(intervals, analyteId);
    const override = hasOverride ? intervals[analyteId] : undefined;
    const months = override == null ? intervalFor(analyteId) : override;
    if (months == null || months === 0) continue;

    const dueDate = addMonths(lastDate, months);
    if (!dueDate) continue;
    const daysLeft = daysBetween(today, dueDate);
    out.push({
      analyteId,
      lastDate,
      dueDate,
      months,
      daysLeft,
      overdue: daysLeft != null && daysLeft < 0,
    });
  }

  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

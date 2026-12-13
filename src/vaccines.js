// Национальный календарь профилактических прививок Республики Беларусь.
//
// Источник: постановление МЗ РБ №42 (2018) с изменениями. Возрасты — в месяцах
// от рождения. Календарь — справочник «когда положено», а не медицинское
// предписание: приложение показывает сроки, решение принимает врач.
//
// statusFor() сравнивает календарь с записями человека и даёт один из статусов:
//   done      — прививка сделана
//   due       — срок пришёл, записи нет
//   overdue   — срок прошёл больше чем на GRACE_MONTHS
//   upcoming  — срок ещё не пришёл

export const GRACE_MONTHS = 1;

/** @typedef {{id:string, name:string, short:string, ageMonths:number, doses:number, note?:string}} CalendarItem */

/** @type {CalendarItem[]} */
export const BELARUS_CALENDAR = [
  { id: 'hepb-1', name: 'Гепатит B, 1-я доза', short: 'ГепB-1', ageMonths: 0, doses: 1, note: 'первые 12 часов жизни' },
  { id: 'bcg', name: 'БЦЖ-М (туберкулёз)', short: 'БЦЖ', ageMonths: 0, doses: 1, note: '3–5-й день жизни' },
  { id: 'hepb-2', name: 'Гепатит B, 2-я доза', short: 'ГепB-2', ageMonths: 1, doses: 1 },
  { id: 'pneumo-1', name: 'Пневмококковая инфекция, 1-я доза', short: 'Пневмо-1', ageMonths: 2, doses: 1 },
  { id: 'dtp-1', name: 'АКДС, 1-я доза', short: 'АКДС-1', ageMonths: 2, doses: 1 },
  { id: 'polio-1', name: 'Полиомиелит, 1-я доза', short: 'Полио-1', ageMonths: 2, doses: 1 },
  { id: 'hib-1', name: 'Хиб-инфекция, 1-я доза', short: 'Хиб-1', ageMonths: 2, doses: 1, note: 'по показаниям' },
  { id: 'pneumo-2', name: 'Пневмококковая инфекция, 2-я доза', short: 'Пневмо-2', ageMonths: 4, doses: 1 },
  { id: 'dtp-2', name: 'АКДС, 2-я доза', short: 'АКДС-2', ageMonths: 3, doses: 1 },
  { id: 'polio-2', name: 'Полиомиелит, 2-я доза', short: 'Полио-2', ageMonths: 3, doses: 1 },
  { id: 'hib-2', name: 'Хиб-инфекция, 2-я доза', short: 'Хиб-2', ageMonths: 3, doses: 1, note: 'по показаниям' },
  { id: 'dtp-3', name: 'АКДС, 3-я доза', short: 'АКДС-3', ageMonths: 4, doses: 1 },
  { id: 'polio-3', name: 'Полиомиелит, 3-я доза', short: 'Полио-3', ageMonths: 4, doses: 1 },
  { id: 'hib-3', name: 'Хиб-инфекция, 3-я доза', short: 'Хиб-3', ageMonths: 4, doses: 1, note: 'по показаниям' },
  { id: 'hepb-3', name: 'Гепатит B, 3-я доза', short: 'ГепB-3', ageMonths: 5, doses: 1 },
  { id: 'mmr-1', name: 'Корь, паротит, краснуха, 1-я доза', short: 'КПК-1', ageMonths: 12, doses: 1 },
  { id: 'pneumo-3', name: 'Пневмококковая инфекция, 3-я доза', short: 'Пневмо-3', ageMonths: 12, doses: 1 },
  { id: 'dtp-r1', name: 'АКДС, ревакцинация', short: 'АКДС-Р', ageMonths: 18, doses: 1 },
  { id: 'polio-r1', name: 'Полиомиелит, 1-я ревакцинация', short: 'Полио-Р1', ageMonths: 18, doses: 1 },
  { id: 'mmr-2', name: 'Корь, паротит, краснуха, 2-я доза', short: 'КПК-2', ageMonths: 72, doses: 1 },
  { id: 'dt-1', name: 'Дифтерия и столбняк (АДС-М)', short: 'АДС-М', ageMonths: 72, doses: 1 },
  { id: 'polio-r2', name: 'Полиомиелит, 2-я ревакцинация', short: 'Полио-Р2', ageMonths: 72, doses: 1 },
  { id: 'dt-2', name: 'Дифтерия и столбняк, ревакцинация', short: 'АДС-М-2', ageMonths: 192, doses: 1 },
  { id: 'dt-3', name: 'Дифтерия и столбняк, каждые 10 лет', short: 'АДС-М-3', ageMonths: 312, doses: 1, note: 'далее каждые 10 лет' },
  { id: 'flu', name: 'Грипп', short: 'Грипп', ageMonths: 6, doses: 1, note: 'ежегодно, по эпидпоказаниям' },
  { id: 'hpv', name: 'ВПЧ', short: 'ВПЧ', ageMonths: 108, doses: 2, note: 'по желанию, 9–13 лет' },
];

/** Возраст в месяцах на дату. */
export function ageInMonths(birthDate, onDate = new Date()) {
  const birth = new Date(birthDate);
  if (Number.isNaN(birth.getTime())) return null;
  const now = new Date(onDate);
  let months = (now.getFullYear() - birth.getFullYear()) * 12 + (now.getMonth() - birth.getMonth());
  if (now.getDate() < birth.getDate()) months -= 1;
  return Math.max(0, months);
}

/**
 * Статус одной прививки.
 * @param {{ageMonths:number, done?:boolean, doneAt?:string}} record
 * @param {{ageMonths:number}} item
 */
export function statusFor(record, item, ageMonthsNow, graceMonths = GRACE_MONTHS) {
  if (record?.done) return 'done';
  if (ageMonthsNow == null) return 'upcoming';

  const dueAt = item.ageMonths;
  if (ageMonthsNow < dueAt) return 'upcoming';
  if (ageMonthsNow >= dueAt + graceMonths) return 'overdue';
  return 'due';
}

/**
 * Календарь под конкретного человека: статусы + ближайшие сроки.
 * @param {{birthDate?:string, records?:Array<{vaccineId:string, done?:boolean}>}} profile
 */
export function buildSchedule(profile = {}, onDate = new Date()) {
  const age = profile.birthDate ? ageInMonths(profile.birthDate, onDate) : null;
  const done = new Set((profile.records ?? []).filter((r) => r.done !== false).map((r) => r.vaccineId));

  const items = BELARUS_CALENDAR.map((item) => ({
    ...item,
    status: statusFor({ ageMonths: item.ageMonths, done: done.has(item.id) }, item, age),
  }));

  const counts = items.reduce((acc, item) => {
    acc[item.status] = (acc[item.status] ?? 0) + 1;
    return acc;
  }, {});

  const upcoming = age == null
    ? []
    : items
      .filter((item) => item.status === 'upcoming' && item.ageMonths - age <= 12)
      .sort((a, b) => a.ageMonths - b.ageMonths);

  return { ageMonths: age, items, counts, upcoming };
}

/** Человеческая подпись срока: «2 месяца», «6 лет», «каждые 10 лет». */
export function ageLabel(months) {
  if (months == null) return '—';
  if (months === 0) return 'при рождении';
  if (months < 12) return `${months} мес.`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const plural = years === 1 ? 'год' : years < 5 ? 'года' : 'лет';
  return rest ? `${years} ${plural} ${rest} мес.` : `${years} ${plural}`;
}

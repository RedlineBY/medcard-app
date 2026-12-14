// Календарь здоровья: собирает в одну сетку месяца то, что уже есть в данных.
//
// Ничего не выдумывает: дни рождений и сроки прививок — из профиля и календаря,
// даты препаратов — из событий, пересдачи — из интервалов напоминаний.
// Цель — видеть «что когда», а не получать план лечения.

const DAY = 24 * 60 * 60 * 1000;

const isoDay = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Сетка месяца: массив недель, каждая — 7 дат (понедельник первый). */
export function monthGrid(year, month, today = new Date()) {
  const first = new Date(year, month, 1);
  const startOffset = (first.getDay() + 6) % 7; // понедельник = 0
  const start = new Date(year, month, 1 - startOffset);
  const weeks = [];
  let cursor = new Date(start);
  for (let w = 0; w < 6; w += 1) {
    const week = [];
    for (let d = 0; d < 7; d += 1) {
      week.push({
        date: isoDay(cursor),
        day: cursor.getDate(),
        inMonth: cursor.getMonth() === month,
        isToday: isoDay(cursor) === isoDay(today),
      });
      cursor = new Date(cursor.getTime() + DAY);
    }
    weeks.push(week);
    if (cursor.getMonth() !== month && cursor > new Date(year, month + 1, 1)) break;
  }
  return weeks;
}

const addMonths = (date, months) => {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
};

/**
 * События календаря.
 * @param {{events?:object[], intervals?:Record<string,number>, docs?:object[],
 *          vaccinations?:object[], birthDate?:string|null}} data
 * @returns {Array<{date:string, title:string, kind:'med'|'test'|'vaccine'}>}
 */
export function calendarItems({ events = [], intervals = {}, docs = [], vaccinations = [], vaccineCalendar = [], birthDate = null } = {}) {
  const items = [];

  // Препараты: начало и конец курса.
  for (const event of events ?? []) {
    if (event.deletedAt || (event.kind ?? 'drug') !== 'drug') continue;
    items.push({ date: isoDay(event.startAt), title: `Начало приёма: ${event.title}`, kind: 'med' });
    if (event.endAt) items.push({ date: isoDay(event.endAt), title: `Окончание приёма: ${event.title}`, kind: 'med' });
  }

  // Пересдачи: последняя сдача + интервал напоминания.
  if (intervals && docs?.length) {
    const lastSeen = new Map();
    for (const doc of docs) {
      for (const m of doc.measurements ?? []) {
        if (!m.analyteId) continue;
        if (!lastSeen.has(m.analyteId) || String(doc.measuredAt) > String(lastSeen.get(m.analyteId).date)) {
          lastSeen.set(m.analyteId, { name: m.nameRaw || m.analyteId, date: doc.measuredAt });
        }
      }
    }
    for (const [id, months] of Object.entries(intervals)) {
      if (!months) continue;
      const seen = lastSeen.get(id);
      if (!seen) continue;
      items.push({ date: isoDay(addMonths(new Date(seen.date), months)), title: `Пересдать: ${seen.name}`, kind: 'test' });
    }
  }

  // Прививки: возраст по календарю → примерная дата от рождения.
  // vaccinations — сделанные записи (vaccineId), vaccineCalendar — справочник.
  if (birthDate && vaccineCalendar?.length) {
    const birth = new Date(birthDate);
    if (!Number.isNaN(birth.getTime())) {
      const doneIds = new Set((vaccinations ?? []).map((v) => v.vaccineId));
      for (const item of vaccineCalendar) {
        if (!item.ageMonths || doneIds.has(item.id)) continue;
        items.push({ date: isoDay(addMonths(birth, item.ageMonths)), title: item.name, kind: 'vaccine' });
      }
    }
  }

  return items.sort((a, b) => a.date.localeCompare(b.date));
}

/** Сгруппировать события по дате: { '2026-12-15': [...] }. */
export function groupByDate(items = []) {
  const map = new Map();
  for (const item of items) {
    if (!map.has(item.date)) map.set(item.date, []);
    map.get(item.date).push(item);
  }
  return map;
}

/** Подпись месяца для шапки: «Декабрь 2026». */
export function monthTitle(year, month) {
  const names = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  return `${names[((month % 12) + 12) % 12]} ${year}`;
}

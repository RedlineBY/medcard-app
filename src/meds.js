// Лекарства: курсы приёма и их статус.
//
// Приложение не оценивает лечение и не считает «правильность» приёма — только
// показывает, что человек сам отметил: что принимает сейчас, что запланировано,
// что закончилось. Основа — события kind='drug' из хранилища.

const DAY = 24 * 60 * 60 * 1000;

/** Статус курса: активен, запланирован или завершён. */
export function courseStatus(event, now = new Date()) {
  const start = new Date(event.startAt).getTime();
  const end = event.endAt ? new Date(event.endAt).getTime() : null;
  const t = new Date(now).getTime();
  if (Number.isNaN(start)) return 'finished';
  if (t < start) return 'planned';
  if (end != null && t > end) return 'finished';
  return 'active';
}

/** Сколько дней осталось до конца курса; null — без срока/уже закончен. */
export function daysLeft(event, now = new Date()) {
  if (!event.endAt) return null;
  const end = new Date(event.endAt).getTime();
  const t = new Date(now).getTime();
  if (Number.isNaN(end) || end <= t) return null;
  return Math.ceil((end - t) / DAY);
}

/** Как долго уже принимается курс (дни), 0 — ещё не начат. */
export function daysOn(event, now = new Date()) {
  const start = new Date(event.startAt).getTime();
  const t = new Date(now).getTime();
  if (Number.isNaN(start) || t < start) return 0;
  return Math.max(0, Math.floor((t - start) / DAY));
}

/**
 * Разложить события-препараты по группам.
 * @param {object[]} events
 * @returns {{active:object[], planned:object[], finished:object[]}}
 */
export function groupCourses(events, now = new Date()) {
  const groups = { active: [], planned: [], finished: [] };
  for (const event of events ?? []) {
    if ((event.kind ?? 'drug') !== 'drug' || event.deletedAt) continue;
    groups[courseStatus(event, now)].push(event);
  }
  const byStart = (a, b) => String(a.startAt).localeCompare(String(b.startAt));
  groups.active.sort(byStart);
  groups.planned.sort(byStart);
  groups.finished.sort((a, b) => String(b.startAt).localeCompare(String(a.startAt)));
  return groups;
}

/** Короткая подпись для карточки: «принимаю 12 дней · до 01.02.2027». */
export function courseLine(event, now = new Date()) {
  const status = courseStatus(event, now);
  if (status === 'planned') return `запланирован с ${fmt(event.startAt)}`;
  if (status === 'active') {
    const on = daysOn(event, now);
    const left = daysLeft(event, now);
    const head = on === 0 ? 'начат сегодня' : `принимаю ${on} ${plural(on, 'день', 'дня', 'дней')}`;
    return left == null ? `${head} · бессрочно` : `${head} · до ${fmt(event.endAt)} (${left} ${plural(left, 'день', 'дня', 'дней')})`;
  }
  return `завершён ${fmt(event.endAt ?? event.startAt)}`;
}

function plural(n, one, few, many) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

function fmt(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`;
}

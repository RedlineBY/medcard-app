// Что можно вытащить из шапки бланка, не разбирая показатели: дату анализа,
// дату рождения и лабораторию. Это снимает ручной ввод на экране добавления.
//
// Главная ловушка: дата рождения встречается в шапке чаще даты анализа, и если
// принять её за дату сдачи, весь документ уезжает на годы назад (реальный случай:
// чужой бланк из интернета встал на 13.03.2002 — там была именно дата рождения).
// Поэтому дату рождения ищем и слева («рождени…»), и справа («г.р.»), а слишком
// старую дату помечаем подозрительной и не подставляем молча.

import { normalizeLab } from './labs.js';

const DATE_RE = /(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})/g;
// Подпись «дата рождения» должна стоять вплотную перед датой: иначе она
// перетянет на себя и следующую, уже настоящую дату анализа.
const BIRTH_BEFORE = /(?:рожден\w*|birth|\u0434\.\s*рождени)[^\d]{0,15}$/i;
const BIRTH_AFTER = /^\s*(?:г\.?\s*р\.?|год\s+рождения)/i;

/** Дата старше этого числа лет — скорее дата рождения, чем анализа. */
export const SUSPICIOUS_YEARS = 5;

function toIso(day, month, year) {
  let y = Number(year);
  if (y < 100) y += 2000;
  const d = Number(day);
  const m = Number(month);
  if (d < 1 || d > 31 || m < 1 || m > 12 || y < 1900 || y > 2100) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${y}-${pad(m)}-${pad(d)}`;
}

function findDates(text) {
  const out = [];
  for (const match of text.matchAll(DATE_RE)) {
    const iso = toIso(match[1], match[2], match[3]);
    if (!iso) continue;
    const start = match.index ?? 0;
    const end = start + match[0].length;
    out.push({
      iso,
      index: start,
      birth: BIRTH_BEFORE.test(text.slice(Math.max(0, start - 40), start))
        || BIRTH_AFTER.test(text.slice(end, end + 20)),
    });
  }
  return out;
}

function yearsAgo(iso) {
  const then = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(then)) return 0;
  return (Date.now() - then) / (365.25 * 86_400_000);
}

/**
 * @param {string} text — текст бланка
 * @param {{today?: string}} [options]
 * @returns {{date: string|null, birthDate: string|null, suspicious: boolean, lab: {id:string,name:string}|null}}
 */
export function extractMeta(text, { today = null } = {}) {
  const raw = String(text ?? '');
  if (!raw.trim()) return { date: null, birthDate: null, suspicious: false, lab: null };

  const all = findDates(raw);
  const birth = all.find((d) => d.birth) ?? null;
  const others = all.filter((d) => !d.birth);

  const date = others.length ? others[0].iso : null;
  const reference = today ? Date.parse(`${today}T00:00:00Z`) : Date.now();
  const age = date ? (reference - Date.parse(`${date}T00:00:00Z`)) / (365.25 * 86_400_000) : 0;

  return {
    date,
    birthDate: birth?.iso ?? null,
    suspicious: Boolean(date) && age > SUSPICIOUS_YEARS,
    lab: normalizeLab(raw),
  };
}

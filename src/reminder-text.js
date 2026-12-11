// Как показать просрочку по-человечески.
//
// «просрочено на 8672 дн.» — это 24 года: технически верно, читается как сбой.
// Поэтому крупные сроки переводим в месяцы и годы, а дни оставляем для свежих.

/**
 * @param {number} daysLeft — отрицательное число, если срок прошёл
 * @returns {{text:string, tone:'high'|'sub'}}
 */
export function formatReminder(daysLeft) {
  if (daysLeft == null || daysLeft === '') return { text: '', tone: 'sub' };
  const days = Number(daysLeft);
  if (!Number.isFinite(days)) return { text: '', tone: 'sub' };

  if (days >= 0) {
    if (days === 0) return { text: 'сегодня', tone: 'sub' };
    if (days < 31) return { text: `через ${days} дн.`, tone: 'sub' };
    if (days < 365) return { text: `через ${Math.round(days / 30)} мес.`, tone: 'sub' };
    return { text: `через ${Math.round(days / 365)} г.`, tone: 'sub' };
  }

  const overdue = Math.abs(days);
  if (overdue < 31) return { text: `просрочено на ${overdue} дн.`, tone: 'high' };
  if (overdue < 365) return { text: `просрочено на ${Math.round(overdue / 30)} мес.`, tone: 'high' };
  return { text: `просрочено больше года`, tone: 'high' };
}

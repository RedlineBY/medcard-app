// Поиск по документам истории и избранное.
//
// Не путать с src/search.js — там поиск показателя по справочнику для ручного
// ввода. Здесь — поиск по уже сохранённым документам человека.
//
// Ищем по тому, по чему человек помнит запись: названия лаборатории, дата,
// слова из заключения, названия показателей. Поиск офлайн и без индексов —
// документов у одного человека десятки, полный перебор дешевле.

/** Нормализация: регистр, ё→е, лишние пробелы. */
export function normalizeQuery(text) {
  return String(text ?? '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

/** Дата в трёх формах: «2026-08-07», «07.08.2026», «08.2026». */
function dateForms(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${iso.slice(0, 10)} ${dd}.${mm}.${yyyy} ${mm}.${yyyy}`;
}

/**
 * Совпадает ли документ с запросом.
 * @param {object} doc
 * @param {string} query
 */
export function matchesQuery(doc, query) {
  const q = normalizeQuery(query);
  if (!q) return true;

  const fields = [
    doc.labId ?? '',
    doc.note ?? '',
    doc.kind ?? '',
    dateForms(doc.measuredAt ?? ''),
    ...(doc.measurements ?? []).map((m) => `${m.nameRaw ?? ''} ${m.value ?? ''} ${m.valueText ?? ''}`),
  ];

  const haystack = normalizeQuery(fields.join(' '));
  return q.split(' ').every((word) => haystack.includes(word));
}

/**
 * Отфильтровать документы.
 * @param {object[]} docs
 * @param {{query?:string, kind?:string, favoritesOnly?:boolean}} filter
 */
export function filterDocuments(docs, { query = '', kind = 'all', favoritesOnly = false } = {}) {
  return docs.filter((doc) => {
    if (kind !== 'all' && (doc.kind ?? 'analysis') !== kind) return false;
    if (favoritesOnly && !doc.favorite) return false;
    return matchesQuery(doc, query);
  });
}

/** Подпись для пустого состояния: сколько документов из скольких показал фильтр. */
export function filterSummary(total, shown) {
  if (!total) return 'Документов пока нет';
  if (shown === total) return `Всего документов: ${total}`;
  return `Найдено: ${shown} из ${total}`;
}

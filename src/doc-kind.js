// Типы медицинских документов.
//
// У конкурента документы разложены по категориям — так ищут глазами. У нас
// раньше была одна лента анализов. Теперь у каждого документа есть тип;
// «Анализы» — единственный, который приложение разбирает по показателям,
// остальные хранятся как запись с текстом и фото.

export const DOC_KINDS = [
  { id: 'analysis', name: 'Анализы', short: 'Анализы' },
  { id: 'conclusion', name: 'Заключения врача', short: 'Заключения' },
  { id: 'imaging', name: 'Снимки (МРТ, КТ, УЗИ)', short: 'Снимки' },
  { id: 'prescription', name: 'Рецепты и назначения', short: 'Рецепты' },
  { id: 'other', name: 'Прочие документы', short: 'Прочие' },
];

export const DEFAULT_KIND = 'analysis';

export function kindName(id) {
  return (DOC_KINDS.find((kind) => kind.id === id) ?? DOC_KINDS[0]).name;
}

export function kindShort(id) {
  return (DOC_KINDS.find((kind) => kind.id === id) ?? DOC_KINDS[0]).short;
}

export function isKnownKind(id) {
  return DOC_KINDS.some((kind) => kind.id === id);
}

/** Анализ разбирается по показателям; остальным нужен только текст. */
export function needsMeasurements(id) {
  return (id || DEFAULT_KIND) === DEFAULT_KIND;
}

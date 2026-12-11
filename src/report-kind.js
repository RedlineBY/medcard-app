// Понимаем, что за отчёт перед нами, чтобы не обещать лишнего.
//
// Реальные лаборатории печатают разные типы отчётов: общий анализ крови,
// биохимия, моча — их мы разбираем. Аллергопанели (IgE, ALEX, ImmunoCAP)
// устроены иначе: коды аллергенов, значения в kU/L, вместо референса — цветная
// шкала. Справочник показателей туда не подходит, и «разобрать» такой отчёт
// значит выдать мусор. Честнее сказать об этом прямо.
//
// Аллергены в проекте отложены (решение Павла, 11.12.2026) — см. СТАТУС.md.

const ALLERGEN_MARKERS = [
  /kU\/?L/i,
  /аллерген/i,
  /alex\s*3?/i,
  /immunocap/i,
  /IgE/i,
  /сенсибилизац/i,
];

const LAB_MARKERS = [
  /гемоглобин/i,
  /лейкоцит/i,
  /эритроцит/i,
  /тромбоцит/i,
  /билирубин/i,
  /креатинин/i,
  /холестерин/i,
  /мочев(ая|ой)/i,
];

/**
 * @param {string} text — распознанный или вставленный текст бланка
 * @returns {{kind:'analyzes'|'allergens'|'unknown', title:string, advice:string}}
 */
export function detectReportKind(text) {
  const raw = String(text ?? '');
  if (!raw.trim()) return { kind: 'unknown', title: 'Пустой текст', advice: 'Вставьте текст бланка или распознайте фото.' };

  const allergenHits = ALLERGEN_MARKERS.filter((re) => re.test(raw)).length;
  const labHits = LAB_MARKERS.filter((re) => re.test(raw)).length;

  if (allergenHits >= 2 && labHits === 0) {
    return {
      kind: 'allergens',
      title: 'Похоже, это отчёт по аллергенам',
      advice: 'Такие отчёты мы пока не разбираем: у них коды аллергенов и шкала вместо норм. '
        + 'Сохраните фото как документ или введите значения вручную.',
    };
  }

  if (labHits > 0) return { kind: 'analyzes', title: 'Анализы', advice: '' };

  return {
    kind: 'unknown',
    title: 'Не похоже на бланк анализов',
    advice: 'Не нашёл знакомых показателей. Проверьте, что это анализ крови, биохимия или моча.',
  };
}

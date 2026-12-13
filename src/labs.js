// Справочник лабораторий: чтобы «ВГЦП г. Витебска» из шапки и рукописное
// «поликлиника» не превращались в две разные лаборатории в истории.
//
// Правило: неизвестное название не выбрасываем и не подменяем — сохраняем как
// есть. Список ниже только помогает подставить каноническое имя, когда шапка
// бланка узнана.

export const LABS = [
  {
    id: 'vokb',
    name: 'Витебская областная клиническая больница',
    short: 'ВОКБ',
    patterns: [/областная\s+клиническая\s+больница/i, /ВОКБ/i],
  },
  {
    id: 'vgcp',
    name: 'ВГЦП (Витебская центральная поликлиника)',
    short: 'ВГЦП',
    patterns: [/ВГЦП/i, /центральная\s+поликлиник/i, /ВГЦП\s+г\.\s*Витебска/i],
  },
  {
    id: 'synevo',
    name: 'Синэво',
    short: 'Синэво',
    patterns: [/синэво/i, /synevo/i],
  },
  {
    id: 'invitro',
    name: 'ИНВИТРО',
    short: 'ИНВИТРО',
    patterns: [/инвитро/i, /invitro/i],
  },
  {
    id: 'nordin',
    name: 'НОРДИН',
    short: 'НОРДИН',
    patterns: [/нордин/i, /nordin/i],
  },
];

/** Каноническая лаборатория по свободному названию или null. */
export function normalizeLab(rawName) {
  const text = String(rawName ?? '').trim();
  if (!text) return null;
  for (const lab of LABS) {
    if (lab.patterns.some((re) => re.test(text))) return { id: lab.id, name: lab.name };
  }
  return null;
}

/** Подписи для подсказки в форме: короткое и полное имя. */
export function labOptions() {
  return LABS.map((lab) => `${lab.short} — ${lab.name}`);
}

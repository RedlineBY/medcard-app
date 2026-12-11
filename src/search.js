// Поиск показателя по названию: для ручного ввода и для подсказок, когда
// распознавание не уверено. Работает по тем же синонимам, что и разбор бланка,
// поэтому «алт», «ALT» и «аланинаминотрансфераза» находят одно и то же.

import { ANALYTES } from './analytes.js';
import { expandParens, normalizeName, similarity } from './normalize.js';

/**
 * @param {string} query
 * @param {{limit?: number, minScore?: number}} options
 * @returns {Array<{analyte: object, score: number}>}
 */
export function searchAnalytes(query, options = {}) {
  const { limit = 8, minScore = 0.45 } = options;
  const q = expandParens(query);
  if (q.length < 2) return [];

  const results = [];

  for (const analyte of ANALYTES) {
    let best = 0;

    for (const synonym of [analyte.name, ...analyte.synonyms]) {
      const syn = expandParens(synonym);
      if (!syn) continue;

      if (syn === q) best = Math.max(best, 1);
      else if (syn.startsWith(q) || q.startsWith(syn)) best = Math.max(best, 0.9);
      else best = Math.max(best, similarity(q, syn));
    }

    // Подстрока в названии — полезно для «холестерин» → «ЛПВП (HDL)» и подобного.
    if (normalizeName(analyte.name).includes(q)) best = Math.max(best, 0.8);

    if (best >= minScore) results.push({ analyte, score: Math.round(best * 100) / 100 });
  }

  return results
    .sort((a, b) => b.score - a.score || a.analyte.name.localeCompare(b.analyte.name, 'ru'))
    .slice(0, limit);
}

// Нормализация строк и сопоставление показателя со справочником.
//
// Зачем отдельный модуль: одна и та же строка приходит из OCR с мусором
// («Гемоглобин» / «Гемоглобин*» / «HGB» / «Гемоглобин  (HGB)»), а справочник
// должен узнать показатель и не путать ЛПНП с ЛПВП, АЛТ с АСТ.

import { ANALYTES } from './analytes.js';

/** Нижний регистр, ё→е, единый вид, без мусора OCR. «#» помечает абсолютные значения. */
export function normalizeName(raw) {
  if (!raw) return '';
  return String(raw)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/#/g, ' abs ')
    .replace(/[«»"'`*†‡]/g, ' ')
    .replace(/[^a-zа-я0-9+\-/ ()]/gi, ' ')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

// Латинские и кириллические двойники. OCR на одном слове легко смешивает
// алфавиты: «MСV» — это латинские M и V с кириллической С посередине. Для
// коротких сокращений (≤ 6 символов) сводим двойников к латинице.
const HOMOGLYPHS = {
  а: 'a', в: 'b', е: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p',
  с: 'c', т: 't', у: 'y', х: 'x',
};

/**
 * Свёртка двойников только для коротких «слов»-аббревиатур.
 * Длинные русские слова не трогаем: иначе «содержание» станет «cодeржаhие».
 */
export function foldHomoglyphs(name) {
  return String(name ?? '').replace(/[a-zа-я]+/gi, (token) => (
    token.length <= 6 ? token.replace(/[авекмнорстух]/g, (ch) => HOMOGLYPHS[ch] ?? ch) : token
  ));
}

/** «Гемоглобин (HGB)» → «гемоглобин hgb» — скобки не мешают, а помогают искать. */
export function expandParens(name) {
  const s = normalizeName(name);
  return s.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Похожесть 0..1 — по отношению к длине более длинной строки. */
export function similarity(a, b) {
  if (!a || !b) return 0;
  const max = Math.max(a.length, b.length);
  return 1 - levenshtein(a, b) / max;
}

/**
 * Совпадение по словарю: сначала точное совпадение синонима (это надёжно),
 * потом начало строки (OCR часто обрезает хвост), потом нечёткое.
 * Короткие синонимы (< 3 знаков) не сравниваем нечётко: «k» похож на «na».
 */
export function matchAnalyte(rawName, options = {}) {
  const { threshold = 0.84, analytes = ANALYTES } = options;
  // Двойники латиницы/кириллицы сворачиваем с обеих сторон: иначе «MСV»
  // (латинские M, V и кириллическая С) не совпадёт с синонимом «mcv».
  const name = foldHomoglyphs(expandParens(rawName));
  if (!name) return { analyte: null, score: 0, reason: 'empty' };

  let best = { analyte: null, score: 0, reason: 'none', len: 0 };

  // При равной уверенности выигрывает более длинный синоним: «холестерин ЛПВП»
  // точнее, чем «холестерин», «билирубин прямой» точнее, чем «билирубин».
  const consider = (analyte, score, reason, synLength) => {
    if (score > best.score || (score === best.score && synLength > best.len)) {
      best = { analyte, score, reason, len: synLength };
    }
  };

  const words = name.split(/[\s,()]+/).filter(Boolean);

  for (const analyte of analytes) {
    for (const synonym of [analyte.name, ...analyte.synonyms]) {
      const syn = foldHomoglyphs(expandParens(synonym));

      if (syn === name) return { analyte, score: 1, reason: 'exact' };

      // «гемоглобин*» или «гемоглобин 145» — имя длиннее синонима
      if (name.startsWith(syn) && syn.length >= 4) consider(analyte, 0.97, 'prefix', syn.length);
      if (syn.startsWith(name) && name.length >= 4) consider(analyte, 0.95, 'prefix', syn.length);

      if (Math.min(syn.length, name.length) >= 3) {
        const score = similarity(name, syn);
        if (score >= threshold) consider(analyte, score, 'fuzzy', syn.length);
      }

      // «СОЭ по методу Вестергрена», «Гемоглобин (Hb)»: синоним стоит отдельным
      // словом — это надёжнее нечёткого сравнения и не путает «Fe» с «ферритином».
      if (syn.length >= 3 && words.includes(syn)) consider(analyte, 0.9, 'word', syn.length);
    }
  }

  return best;
}

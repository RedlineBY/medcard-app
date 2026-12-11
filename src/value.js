// Разбор значения, единицы и референсного интервала.
//
// В бланках встречается: «4,7», «<0,5», «>100», «4.5», «не обнаружено»,
// «отрицательно», «4,0–6,0» (интервал как результат), «1,2 *», «1,2 H».
// Всё это — данные, а не мусор: сохраняем как напечатано и, если можем, числом.

const QUALITATIVE = /^(не\s*обнаружено|не\s*обнар\.?|отрицательно|положительно|not\s+detected|negative|positive)$/i;

/** «4,7» → 4.7; «  » → NaN. */
export function toNumber(raw) {
  if (raw == null) return NaN;
  const s = String(raw).replace(/\s/g, '').replace(',', '.').replace(/^[<>≤≥+]+/, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Number(s);
}

/**
 * Разбор токена значения.
 * @returns {{kind:'number',value:number,op:string}|{kind:'qualitative',text:string}|{kind:'range',low:number,high:number}|null}
 */
export function parseValue(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().replace(/\s+/g, ' ');
  if (!s) return null;

  const clean = s.replace(/[*†‡]+$/g, '').replace(/\s+[HLНL↑↓]$/i, '').trim();

  if (QUALITATIVE.test(clean)) {
    return { kind: 'qualitative', text: clean.toLowerCase().replace(/\s+/g, ' ') };
  }

  const num = clean.match(/^(<=|>=|<|>|≤|≥)?\s*(-?\d+(?:[.,]\d+)?)$/);
  if (num) {
    const op = num[1] ? num[1].replace('≤', '<=').replace('≥', '>=') : '';
    return { kind: 'number', value: toNumber(num[2]), op };
  }

  const range = clean.match(/^(-?\d+(?:[.,]\d+)?)\s*[-–—]\s*(-?\d+(?:[.,]\d+)?)$/);
  if (range) {
    const low = toNumber(range[1]);
    const high = toNumber(range[2]);
    if (Number.isFinite(low) && Number.isFinite(high)) return { kind: 'range', low, high };
  }

  return null;
}

/**
 * Разбор референса: «130-160», «3,0 – 5,2», «< 15», «до 15», «менее 15», «> 200»,
 * «0 - 5». Пустой, «—», «не установлен» → {kind:'none'}.
 * @returns {{kind:'range'|'max'|'min'|'none', low:number|null, high:number|null, text:string}}
 */
export function parseRef(raw) {
  const text = raw == null ? '' : String(raw).trim().replace(/\s+/g, ' ');
  const empty = { kind: 'none', low: null, high: null, text };

  if (!text || /^[-–—]$/.test(text) || /не\s*установлен|не\s*определен|нет\s*данных/i.test(text)) {
    return empty;
  }

  const range = text.match(/^(-?\d+(?:[.,]\d+)?)\s*[-–—]\s*(-?\d+(?:[.,]\d+)?)$/);
  if (range) {
    return { kind: 'range', low: toNumber(range[1]), high: toNumber(range[2]), text };
  }

  const upper = text.match(/^(?:<=|<|≤|до|менее|меньше|не\s*более|max\.?)\s*(-?\d+(?:[.,]\d+)?)$/i);
  if (upper) return { kind: 'max', low: null, high: toNumber(upper[1]), text };

  const lower = text.match(/^(?:>=|>|≥|от|более|свыше|не\s*менее|min\.?)\s*(-?\d+(?:[.,]\d+)?)$/i);
  if (lower) return { kind: 'min', low: toNumber(lower[1]), high: null, text };

  // «м: 20-59 лет - 0.057-0.097»: референс часто дополнен возрастом и полом.
  // Берём последний диапазон в строке — он и есть норма.
  const ranges = [...text.matchAll(/(-?\d+(?:[.,]\d+)?)\s*[-–—]\s*(-?\d+(?:[.,]\d+)?)/g)];
  if (ranges.length) {
    const last = ranges[ranges.length - 1];
    const low = toNumber(last[1]);
    const high = toNumber(last[2]);
    if (Number.isFinite(low) && Number.isFinite(high)) return { kind: 'range', low, high, text };
  }

  return empty;
}

/**
 * Флаг считается по референсу в момент записи (ТЗ §6): лаборатория — источник нормы.
 * Для качественных результатов флага нет: «обнаружено» — это не «выше нормы».
 */
export function computeFlag(value, ref) {
  if (!value || value.kind !== 'number' || !ref) return 'unknown';
  const v = value.value;
  if (!Number.isFinite(v)) return 'unknown';

  if (ref.kind === 'range' && Number.isFinite(ref.low) && Number.isFinite(ref.high)) {
    if (v < ref.low) return 'low';
    if (v > ref.high) return 'high';
    return 'normal';
  }
  if (ref.kind === 'max' && Number.isFinite(ref.high)) {
    return v > ref.high ? 'high' : 'normal';
  }
  if (ref.kind === 'min' && Number.isFinite(ref.low)) {
    return v < ref.low ? 'low' : 'normal';
  }
  return 'unknown';
}

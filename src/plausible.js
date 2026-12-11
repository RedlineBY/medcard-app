// Подозрительные значения после распознавания.
//
// Замер на реальных фото показал главную ошибку OCR: десятичная запятая теряется,
// «45,5» приходит как «455», «88,6» — как «886». Значение при этом выглядит
// правдоподобно, и именно поэтому его пропускают глазами.
//
// Модуль ничего не исправляет сам: он говорит «похоже, потеряна запятая» и
// показывает вариант. Решение остаётся за человеком — приложение не имеет права
// молча менять медицинское значение.

/**
 * @param {{value:number, refLow?:number|null, refHigh?:number|null, decimals?:number}} input
 *   decimals — сколько знаков после запятой печатает этот показатель (из справочника).
 * @returns {{guess:number, factor:number}|null}
 */
export function lostCommaHint({ value, refLow = null, refHigh = null, decimals = 0 }) {
  const v = Number(value);
  if (!Number.isFinite(v) || v === 0) return null;
  if (!Number.isFinite(refLow) && !Number.isFinite(refHigh)) return null;

  // Если показатель печатают целым (тромбоциты 150–450), «455» — норма, а не
  // потерянная запятая. Подсказка нужна только дробным показателям.
  if (!(Number(decimals) > 0)) return null;

  const bound = Math.max(
    Math.abs(Number.isFinite(refHigh) ? refHigh : refLow),
    Math.abs(Number.isFinite(refLow) ? refLow : refHigh) || 0,
  );
  if (!bound) return null;

  // Значение уже с дробной частью — значит запятая на месте.
  if (!Number.isInteger(v)) return null;

  // Порог намеренно грубый: ошибаться в пользу «промолчать» безопаснее, чем
  // заваливать пользователя подсказками на нормальных результатах.
  if (Math.abs(v) <= bound * 4) return null;

  // Сдвиг выбираем не «на сколько порядков больше», а «какой вариант ближе к
  // референсу по порядку величины». Иначе для лейкоцитов (4–9) «455» превратится
  // в 45,5, хотя рядом лежит 4,55 — а для лимфоцитов (19–37) наоборот.
  const low = Math.max(
    Math.min(
      Number.isFinite(refLow) ? refLow : refHigh,
      Number.isFinite(refHigh) ? refHigh : refLow,
    ),
    1e-6,
  );
  const center = Math.sqrt(low * bound);

  let best = null;
  for (const factor of [10, 100, 1000]) {
    const guess = v / factor;
    const distance = Math.abs(Math.log10(Math.abs(guess) / center));
    if (!best || distance < best.distance) best = { factor, guess, distance };
  }

  return best ? { guess: best.guess, factor: best.factor } : null;
}

/** Сколько знаков после запятой печатает референс — чтобы подсказка не врала точностью. */
export function refDecimals(refLow, refHigh) {
  const text = String(Number.isFinite(refHigh) ? refHigh : refLow ?? '');
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : Math.min(2, text.length - dot - 1);
}

export function formatGuess(guess, decimals) {
  return Number(guess).toFixed(decimals).replace('.', ',');
}

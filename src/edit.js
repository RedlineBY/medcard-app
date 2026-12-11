// Правка значения пользователем на экране проверки.
//
// Одна функция на всё, потому что здесь легко разойтись: текст значения,
// число, каноническое значение и флаг должны меняться вместе. Если поправить
// только число, в истории останется старое значение (проверено на живом экране).

import { BY_ID, toCanonical } from './analytes.js';
import { computeFlag, parseValue } from './value.js';

/**
 * @param {object} row — измерение после разбора
 * @param {string} valueText — то, что пользователь видит в поле
 * @returns {object} новое измерение; если текст не менялся — тот же объект
 */
export function applyValueEdit(row, valueText) {
  const trimmed = String(valueText ?? '').trim();
  if (trimmed === row.valueText) return row;

  const value = parseValue(trimmed);
  const valueNum = value?.kind === 'number' ? value.value : null;
  const analyte = row.analyteId ? BY_ID.get(row.analyteId) : null;

  let valueCanonical = null;
  if (analyte && valueNum != null) {
    // Без округления: точность нужна для сравнения с референсом и для графика.
    valueCanonical = toCanonical(analyte, valueNum, row.unitCanonical ?? analyte.unit);
  }

  const flag = analyte && valueCanonical != null
    ? computeFlag({ kind: 'number', value: valueCanonical },
      { kind: row.refKind, low: row.refLow, high: row.refHigh })
    : 'unknown';

  return {
    ...row,
    valueText: trimmed,
    valueNum,
    valueCanonical,
    flag,
    source: 'manual',
    editedByUser: true,
  };
}

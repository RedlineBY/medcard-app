// Ручное измерение: пользователь вводит значение сам (рукописный бланк,
// смазанное фото, строка, которую OCR не взял).
//
// Референс при ручном вводе не спрашиваем: если его нет, флаг остаётся
// «неизвестно». Это честнее, чем подставить норму из справочника — норма
// принадлежит лаборатории, а не нам (ТЗ §6, §12).

import { parseValue } from './value.js';

/**
 * @param {object} analyte — запись из справочника
 * @param {string} valueText — то, что ввёл пользователь
 * @param {{unit?: string, refLow?: number|null, refHigh?: number|null}} options
 */
export function manualMeasurement(analyte, valueText, options = {}) {
  const text = String(valueText ?? '').trim();
  if (!analyte) throw new Error('Не выбран показатель');
  if (!text) throw new Error('Пустое значение');

  if (analyte.kind === 'qualitative') {
    const normalized = text.toLowerCase().replace(/\s+/g, ' ');
    const normals = (analyte.normalValues ?? []).map((v) => v.toLowerCase());
    return {
      analyteId: analyte.id,
      nameRaw: analyte.name,
      valueText: normalized,
      valueKind: 'qualitative',
      valueNum: null,
      unitRaw: '',
      unitCanonical: analyte.unit,
      valueCanonical: null,
      refKind: 'none',
      refLow: null,
      refHigh: null,
      refText: '',
      flag: normals.includes(normalized) ? 'normal' : 'abnormal',
      confidence: 1,
      source: 'manual',
      editedByUser: true,
    };
  }

  const value = parseValue(text);
  if (!value || value.kind !== 'number') {
    throw new Error('Нужно число, например 4,7 или 145');
  }

  const refLow = Number.isFinite(options.refLow) ? options.refLow : null;
  const refHigh = Number.isFinite(options.refHigh) ? options.refHigh : null;
  const valueNum = value.value;
  let flag = 'unknown';
  if (refLow != null && refHigh != null) {
    flag = valueNum < refLow ? 'low' : valueNum > refHigh ? 'high' : 'normal';
  }

  return {
    analyteId: analyte.id,
    nameRaw: analyte.name,
    valueText: text,
    valueKind: 'number',
    valueNum,
    unitRaw: options.unit ?? analyte.unit,
    unitCanonical: analyte.unit,
    valueCanonical: valueNum,
    refKind: refLow != null && refHigh != null ? 'range' : 'none',
    refLow,
    refHigh,
    refText: refLow != null && refHigh != null ? `${refLow}–${refHigh}` : '',
    flag,
    confidence: 1,
    source: 'manual',
    editedByUser: true,
  };
}

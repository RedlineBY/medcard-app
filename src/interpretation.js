// Расшифровка показателей — без диагнозов и рекомендаций.
//
// Что делает модуль: превращает числа и референсы в понятные фразы
// («лимфоциты выше верхней границы на 41%»). Что НЕ делает никогда:
// не называет причин, не ставит диагнозов, не советует лечение.
// Это принципиально: приложение показывает данные, решение — за врачом.
//
// Расшифровка работает офлайн, без модели и без сервера. Модель (если её
// включит пользователь) только пересказывает эти же факты человеческим языком.

/** Слова, которых не должно быть в тексте расшифровки. Используются в тестах. */
export const FORBIDDEN_WORDS = ['рекоменд', 'диагноз', 'принимайте', 'лечени', 'назнач', 'срочно обратитесь'];

const round = (value, digits = 1) => Number(Number(value).toFixed(digits));

/** Русский формат: десятичная запятая, без пробела перед «%» и «°». */
function fmt(value, unit = '') {
  const text = String(round(Number(value), 1)).replace('.', ',');
  const glue = /^(%|°|‰)/.test(unit) ? '' : ' ';
  return `${text}${unit ? glue + unit : ''}`;
}

/**
 * Объяснение одного показателя.
 * @returns {{direction:'high'|'low'|'normal'|'unknown', text:string}}
 */
export function explainMeasurement({ name, value, unit, low, high, flag, qualitative }) {
  const where = low != null && high != null ? `${low}–${high}` : high != null ? `до ${high}` : low != null ? `от ${low}` : null;

  if (qualitative) {
    const text = flag === 'abnormal'
      ? `${name}: результат «${value}» отличается от ожидаемого.`
      : `${name}: результат «${value}» в пределах ожидаемого.`;
    return { direction: flag === 'abnormal' ? 'high' : 'normal', text };
  }

  if (flag === 'high' && high != null && Number.isFinite(Number(value))) {
    const over = ((Number(value) - Number(high)) / Number(high)) * 100;
    return {
      direction: 'high',
      text: `${name} — ${fmt(value, unit)}, выше верхней границы (${where}) на ${String(round(Math.abs(over))).replace('.', ',')}%.`,
    };
  }

  if (flag === 'low' && low != null && Number.isFinite(Number(value))) {
    const under = ((Number(low) - Number(value)) / Number(low)) * 100;
    return {
      direction: 'low',
      text: `${name} — ${fmt(value, unit)}, ниже нижней границы (${where}) на ${String(round(Math.abs(under))).replace('.', ',')}%.`,
    };
  }

  if (flag === 'normal' || (flag == null && where)) {
    return { direction: 'normal', text: `${name} — ${fmt(value, unit)}, в пределах нормы (${where}).` };
  }

  return { direction: 'unknown', text: `${name} — ${fmt(value, unit)}${where ? `, норма ${where}` : ''}.` };
}

/**
 * Сводка по документу: сколько в норме, сколько нет, и фразы по отклонениям.
 * @returns {{total:number, normal:number, deviations:Array<{name:string, direction:string, text:string}>}}
 */
export function explainDocument(measurements = []) {
  const deviations = [];
  let normal = 0;

  for (const m of measurements) {
    const name = m.name ?? m.nameRaw ?? 'показатель';
    const { direction, text } = explainMeasurement({
      name,
      value: m.valueKind === 'qualitative' ? m.valueText : (m.valueCanonical ?? m.value),
      unit: m.unit ?? '',
      low: m.low ?? m.refLow,
      high: m.high ?? m.refHigh,
      flag: m.flag,
      qualitative: m.valueKind === 'qualitative',
    });

    if (direction === 'high' || direction === 'low') deviations.push({ name, direction, text });
    else if (direction === 'normal') normal += 1;
  }

  return { total: measurements.length, normal, deviations };
}

/** Человеческая шапка сводки — без оценок вроде «всё плохо». */
export function summaryLine({ total, normal, deviations }) {
  const bad = deviations.length;
  if (!total) return 'В документе нет показателей.';
  if (!bad) return `Все ${total} показателей в пределах указанных лабораторией норм.`;
  return `${bad} из ${total} показателей выходят за границы нормы. Это не диагноз — сравните с заключением врача.`;
}

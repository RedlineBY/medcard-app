// SOS-карточка: экстренная информация о человеке в одном месте.
//
// Что показываем врачу или бригаде скорой за один тап: группа крови, аллергии,
// хронические состояния, принимаемые препараты, экстренный контакт. Это
// сведения, которые человек вводит сам, — никакой интерпретации.

export const BLOOD_GROUPS = ['I (0)', 'II (A)', 'III (B)', 'IV (AB)'];
export const RH = ['+', '−', 'не знаю'];

export const EMPTY_SOS = {
  blood: '',
  rh: '',
  allergies: '',
  conditions: '',
  medications: '',
  contactName: '',
  contactPhone: '',
  note: '',
};

const clean = (value, max = 300) => String(value ?? '').trim().slice(0, max);

/** Привести запись к каноническому виду: обрезаем пробелы и длину. */
export function normalizeSos(input = {}) {
  // null приходит, когда SOS-карточка ещё не заполнена (например, в сводке врачу).
  const data = input ?? {};
  const sos = { ...EMPTY_SOS };
  sos.blood = BLOOD_GROUPS.includes(data.blood) ? data.blood : '';
  sos.rh = RH.includes(data.rh) ? data.rh : '';
  sos.allergies = clean(data.allergies);
  sos.conditions = clean(data.conditions);
  sos.medications = clean(data.medications);
  sos.contactName = clean(data.contactName, 80);
  sos.contactPhone = clean(data.contactPhone, 40);
  sos.note = clean(data.note, 500);
  return sos;
}

/** Заполнена ли карточка хоть чем-то — чтобы не показывать пустую «SOS». */
export function sosIsFilled(sos) {
  if (!sos) return false;
  return Object.values(sos).some((value) => String(value ?? '').trim() !== '');
}

/** Строка группы крови для крупного показа: «II (A) Rh+». */
export function bloodLine(sos) {
  if (!sos?.blood && !sos?.rh) return 'не указана';
  const group = sos.blood || 'группа не указана';
  const rh = sos.rh && sos.rh !== 'не знаю' ? ` Rh${sos.rh}` : '';
  return `${group}${rh}`;
}

/**
 * Что показать на карточке: только заполненные поля, в порядке важности.
 * @returns {Array<{label:string, value:string}>}
 */
export function sosLines(sos) {
  const normalized = normalizeSos(sos);
  const rows = [
    ['Группа крови', bloodLine(normalized)],
    ['Аллергии', normalized.allergies],
    ['Хронические состояния', normalized.conditions],
    ['Принимаю препараты', normalized.medications],
    ['Экстренный контакт', normalized.contactName],
    ['Телефон', normalized.contactPhone],
    ['Заметка', normalized.note],
  ];
  return rows.filter(([, value]) => value && value.trim() && value !== 'не указана')
    .map(([label, value]) => ({ label, value }));
}

/** Текст для копирования в буфер — вставляется в мессенджер или врачу. */
export function sosText(sos) {
  const lines = sosLines(sos);
  if (!lines.length) return 'SOS-карточка пустая.';
  return lines.map((line) => `${line.label}: ${line.value}`).join('\n');
}

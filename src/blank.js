// Разбор текста бланка в измерения. Вход — строки текста (пока OCR-текста,
// дальше — текст из OCR-движка). Выход — измерения с уверенностью и список
// строк, которые не разобрались: они не теряются, пользователь увидит их
// в экране проверки (ТЗ §7.3).

import { matchAnalyte, normalizeName } from './normalize.js';
import { computeFlag, parseRef, parseValue, toNumber } from './value.js';
import { BY_ID, normalizeUnit, toCanonical } from './analytes.js';
import { extractMeta } from './meta.js';
import { matchByAlias } from './aliases.js';

const NOISE = /^(показатель|результат|единиц|референс|норма|дата|время|пациент|фамили|имя|отчество|возраст|пол|лаборатор|адрес|телефон|e-?mail|итого|всего|заказ|№|наименование|учрежден|форма|исследование|биохимическ|анализ|биоматериал|комментар|примечани|подпис|врач|исполнител|заказчик|штрих|barcode|лиценз|отделени|диагноз|истори|участок|место|режим|проб|физическ|химическ|микроскопическ)/i;

// В анализе мочи «Глюкоза» — это глюкоза в моче, а не в крови. Без контекста
// документ не отличить, поэтому при явном признаке мочи имена берём из этой карты.
const URINE_ALIASES = {
  'цвет': 'urine_color',
  'цвет мочи': 'urine_color',
  'мутность': 'urine_transparency',
  'прозрачность': 'urine_transparency',
  'реакция': 'urine_reaction',
  'ph': 'urine_reaction',
  'относительная плотность': 'urine_density',
  'плотность': 'urine_density',
  'удельный вес': 'urine_density',
  'белок': 'urine_protein',
  'глюкоза': 'urine_glucose',
  'кетоновые тела': 'urine_ketones',
  'лейкоциты': 'urine_leukocytes',
  'эритроциты': 'urine_erythrocytes',
  'бактерии': 'urine_bacteria',
  'эпителий плоский': 'urine_epithelium',
  'плоский эпителий': 'urine_epithelium',
  'эпителий': 'urine_epithelium',
  'цилиндры': 'urine_cylinders',
  'соли': 'urine_salts',
};
const ROW_MARK = /^(h|l|н|в|↑|↓|n|normal|норма)$/i;
const SKIP_UNITS = new Set(['норма', 'референс', 'показатель', 'результат', 'ед', 'ед.']);

/** Похоже ли на единицу измерения, а не на число, референс или пометку H/L. */
export function looksLikeUnit(token) {
  const s = String(token ?? '').trim();
  if (!s) return false;
  if (SKIP_UNITS.has(s.toLowerCase())) return false;
  if (ROW_MARK.test(s)) return false;
  if (/^\d+[.,]?\d*$/.test(s)) return false;
  if (/^[\d.,]+\s*[-–—]\s*[\d.,]+$/.test(s)) return false;
  if (/^[<>≤≥]\s*[\d.,]+$/.test(s)) return false;
  return /[a-zа-яё%]/i.test(s);
}

/** «130 - 160» + «ммоль/л» из одной ячейки: референс иногда печатают без единицы. */
function splitUnitAndRef(restText) {
  const rest = restText.trim();
  if (!rest) return { unitRaw: '', refText: '' };

  const tokens = rest.split(/\s+/);
  let unitRaw = '';
  let i = 0;
  // «—» ставит разметка на место пустой ячейки: это «единицы нет», а не единица
  if (tokens[0] === '—' || tokens[0] === '–') {
    i = 1;
  } else if (looksLikeUnit(tokens[0])) {
    unitRaw = tokens[0];
    i = 1;
  }
  // единица может быть в скобках: «(г/л)»
  if (!unitRaw && /^\(.+\)$/.test(tokens[0] ?? '')) {
    unitRaw = tokens[0].replace(/[()]/g, '');
    i = 1;
  }
  return { unitRaw, refText: tokens.slice(i).join(' ').trim() };
}

/** Убирает порядковый номер из начала названия: «1 WBC» → «WBC», «17 MCHC» → «MCHC». */
function stripRowNumber(name) {
  return String(name).replace(/^\d+\s*[.)]?\s+/, '').trim();
}

function nameAndRest(line) {
  const cells = line.split(/\t+|\s{2,}/).map((c) => c.trim()).filter(Boolean);
  // Разметка ставит «—» на место пустой ячейки, и они оказываются ПЕРЕД названием:
  // «— | — | 1 WBC | — | 8.72 | 4.00 - 9.50». Такие заглушки в начале отбрасываем,
  // иначе имя показателя — это «—».
  while (cells.length && /^[—–]$/.test(cells[0])) cells.shift();

  if (cells.length >= 2) {
    // «С-реактивный белок 1,2   мг/л   0 - 5» — значение слиплось с названием
    const inline = cells[0].match(/^(?<name>.+?)\s+(?<val>(?:[<>≤≥]\s*)?-?\d+(?:[.,]\d+)?)$/);
    if (inline && normalizeName(inline.groups.name).length >= 3) {
      return {
        nameRaw: stripRowNumber(inline.groups.name),
        restText: cells.slice(1).join(' '),
        structured: true,
        valueToken: inline.groups.val,
      };
    }
    return { nameRaw: stripRowNumber(cells[0]), restText: cells.slice(1).join(' '), structured: true };
  }

  // Одна колонка: ищем первое число, после которого идёт единица/референс/конец.
  const re = /(?:[<>≤≥]\s*)?-?\d+(?:[.,]\d+)?/g;
  let m;
  while ((m = re.exec(line)) !== null) {
    const before = line.slice(0, m.index).trim();
    const after = line.slice(m.index + m[0].length).trim();
    if (normalizeName(before).length < 3) continue;
    if (before.endsWith('(') || before.endsWith('-')) continue;
    const { unitRaw, refText } = splitUnitAndRef(after);
    const tailOk = !after || looksLikeUnit(unitRaw) || parseRef(refText).kind !== 'none' ||
      parseRef(after).kind !== 'none' || ROW_MARK.test(after);
    if (!tailOk) continue;
    return { nameRaw: stripRowNumber(before), restText: after, structured: false, valueToken: m[0] };
  }
  return null;
}

/**
 * Разобрать бланк.
 * @param {string} text — текст бланка, строки через \n
 * @returns {{measurements:Array, unknown:Array, skipped:Array, stats:object}}
 */
export function parseBlank(text, options = {}) {
  const raw = String(text ?? '');
  const aliasMap = options.aliases ?? null;
  const matchOptions = { threshold: options.matchThreshold ?? 0.84 };
  const isUrine = /анализ\s+мочи|моча\s+общ/i.test(raw);
  const lines = raw.split(/\r?\n/);
  const measurements = [];
  const unknown = [];
  const skipped = [];

  for (const rawLine of lines) {
    const line = rawLine.replace(/\u00a0/g, ' ').trim();
    if (!line) continue;
    if (NOISE.test(line)) { skipped.push({ line, reason: 'header' }); continue; }

    const parts = nameAndRest(line);
    if (!parts) {
      // Качественный результат без единицы: «Гепатит C не обнаружено»
      const qual = line.match(/^(?<name>.+?)\s+(?<v>не\s*обнаружено|отрицательно|положительно)$/i);
      if (qual) {
        const analyteMatch = matchAnalyte(qual.groups.name);
        const value = parseValue(qual.groups.v);
        const m = buildMeasurement({
          nameRaw: qual.groups.name,
          value,
          unitRaw: '',
          refText: '',
          analyteMatch,
        });
        measurements.push(m);
        if (!m.analyteId) unknown.push({ line, nameRaw: m.nameRaw });
        continue;
      }
      skipped.push({ line, reason: 'не похоже на строку показателя' });
      continue;
    }

    let valueToken = parts.valueToken ?? '';
    let restText = parts.restText ?? '';

    // В анализе мочи «Глюкоза», «Белок», «Лейкоциты» — это показатели мочи,
    // а не крови. Контекст документа задаёт карту имён.
    const analyteMatch =
      matchByAlias(parts.nameRaw, aliasMap)
      ?? (isUrine
        ? (matchUrineAnalyte(parts.nameRaw) ?? matchAnalyte(parts.nameRaw, matchOptions))
        : matchAnalyte(parts.nameRaw, matchOptions));

    if (!valueToken) {
      // Качественный показатель берёт ВСЁ, что после названия: «0-1», «отрицательно»,
      // «соломенно-желтый». Числовой разбор к нему не применяем — иначе «0-1»
      // превратится в 0 и значение потеряется.
      if (analyteMatch.analyte?.kind === 'qualitative' && restText.trim()) {
        const m = buildMeasurement({
          nameRaw: parts.nameRaw,
          value: { kind: 'qualitative', text: restText.trim() },
          unitRaw: '',
          refText: '',
          analyteMatch,
          structured: parts.structured,
        });
        measurements.push(m);
        if (!m.analyteId) unknown.push({ line, nameRaw: m.nameRaw });
        continue;
      }

      // restText начинается со значения; отделяем его от единицы и референса.
      // Заглушка «—» (пустая колонка разметки) перед значением — не значение.
      restText = restText.replace(/^[—–]\s*/, '');
      const mVal = restText.match(/^((?:[<>≤≥]\s*)?-?\d+(?:[.,]\d+)?|не\s*обнаружено|отрицательно|положительно)\s*(.*)$/i);
      if (!mVal) {
        skipped.push({ line, reason: 'нет значения' });
        continue;
      }
      valueToken = mVal[1];
      restText = mVal[2];
    }

    const { unitRaw, refText } = splitUnitAndRef(restText);
    const value = parseValue(valueToken);
    if (!value) {
      if (analyteMatch.analyte?.kind === 'qualitative' && valueToken) {
        const m = buildMeasurement({
          nameRaw: parts.nameRaw,
          value: { kind: 'qualitative', text: valueToken },
          unitRaw: '',
          refText: '',
          analyteMatch,
          structured: parts.structured,
        });
        measurements.push(m);
        continue;
      }
      skipped.push({ line, reason: 'значение не разобрано' });
      continue;
    }

    const m = buildMeasurement({
      nameRaw: parts.nameRaw,
      value,
      unitRaw,
      refText,
      analyteMatch,
      structured: parts.structured,
    });
    measurements.push(m);
    if (!m.analyteId) unknown.push({ line, nameRaw: m.nameRaw });
  }

  const stats = {
    lines: lines.filter((l) => l.trim()).length,
    parsed: measurements.length,
    matched: measurements.filter((m) => m.analyteId).length,
    withValue: measurements.filter((m) => m.valueNum !== null).length,
    unknown: unknown.length,
    skipped: skipped.length,
    lowConfidence: measurements.filter((m) => m.confidence < 0.8).length,
  };

  return { measurements, unknown, skipped, stats, meta: extractMeta(raw) };
}

// Единицы, в которых лаборатории печатают значение и референс одной строкой
// (ИНВИТРО: 15,0 г/дл и 13,1–17,2 г/дл). Только для них пересчитываем референс
// вместе со значением. Для остальных пересчётов (мг/дл → ммоль/л) осторожно
// считаем, что референс уже в целевой единице, и флаг не выставляем.
const REF_SCALES_WITH_VALUE = new Set(['г/дл', 'млн/мкл', 'тыс/мкл', '10^6/мкл', '10^3/мкл']);

function buildMeasurement({ nameRaw, value, unitRaw, refText, analyteMatch, structured = true }) {
  const analyte = analyteMatch?.analyte ?? null;
  const ref = parseRef(refText);
  const valueNum = value?.kind === 'number' ? value.value : null;

  // Качественный показатель: слова не сравнивают с числами, поэтому флаг
  // «норма / вне нормы», а не «выше/ниже». Норма — список допустимых слов.
  if (analyte?.kind === 'qualitative') {
    const text = String(value?.text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
    const normals = (analyte.normalValues ?? []).map((v) => v.toLowerCase());
    const flag = !text ? 'unknown' : normals.includes(text) ? 'normal' : 'abnormal';
    return {
      analyteId: analyte.id,
      nameRaw,
      nameNormalized: normalizeName(nameRaw),
      group: analyte.group,
      valueText: text,
      valueKind: 'qualitative',
      valueNum: null,
      op: '',
      unitRaw: '',
      unitCanonical: analyte.unit,
      valueCanonical: null,
      refText: '',
      refKind: 'none',
      refLow: null,
      refHigh: null,
      flag,
      confidence: Math.round((analyteMatch?.score ?? 0) * 100) / 100,
      source: 'ocr',
      editedByUser: false,
      analyte: { id: analyte.id, name: analyte.name, unit: analyte.unit },
    };
  }

  let valueCanonical = null;
  let unitCanonical = null;
  let unitMismatch = false;
  if (analyte) {
    unitCanonical = analyte.unit;
    if (valueNum !== null) {
      // Каноническое значение не округляем: лаборатория печатает 39,6 Ед/л,
      // и «округлить до целых» значит потерять данные. Округление — только
      // при показе, по decimals из справочника.
      const unitNorm = normalizeUnit(unitRaw);
      const targetNorm = normalizeUnit(analyte.unit);

      if (unitNorm && unitNorm !== targetNorm) {
        const factor = analyte.factors[unitNorm];
        if (factor && REF_SCALES_WITH_VALUE.has(unitNorm)) {
          // Единица из «строчных»: переводим И значение, И референс.
          valueCanonical = valueNum * factor;
          if (ref.low != null) ref.low *= factor;
          if (ref.high != null) ref.high *= factor;
          ref.converted = true;
        } else if (factor) {
          // Пересчёт есть, но референс мог быть напечатан в целевой единице —
          // значение сохраняем, флаг не выставляем.
          valueCanonical = valueNum * factor;
          unitMismatch = true;
        } else {
          valueCanonical = null;
          unitMismatch = true;
        }
      } else {
        valueCanonical = toCanonical(analyte, valueNum, unitRaw || analyte.unit);
      }
    }
  }

  const flagEligible = analyte ? valueCanonical ?? valueNum : valueNum;
  const flag = !analyte || unitMismatch
    ? 'unknown'
    : computeFlag(flagEligible === null ? null : { kind: 'number', value: flagEligible }, ref);

  let confidence = analyteMatch?.score ?? 0;
  if (value?.kind === 'qualitative') confidence *= 0.9;
  if (ref.kind === 'none') confidence *= 0.9;
  if (!structured) confidence *= 0.95;

  return {
    analyteId: analyte?.id ?? null,
    nameRaw,
    nameNormalized: normalizeName(nameRaw),
    group: analyte?.group ?? null,
    valueText: valueTokenFrom(value),
    valueKind: value?.kind ?? 'unknown',
    valueNum,
    op: value?.op ?? '',
    unitRaw,
    unitCanonical,
    valueCanonical,
    refText,
    refKind: ref.kind,
    refLow: ref.low,
    refHigh: ref.high,
    flag,
    confidence: Math.round(confidence * 100) / 100,
    source: 'ocr',
    editedByUser: false,
    analyte: analyte ? { id: analyte.id, name: analyte.name, unit: analyte.unit } : null,
  };
}

function valueTokenFrom(value) {
  if (!value) return '';
  if (value.kind === 'number') return `${value.op}${value.value}`;
  if (value.kind === 'qualitative') return value.text;
  if (value.kind === 'range') return `${value.low}-${value.high}`;
  return '';
}

/** В моче имена совпадают с кровяными («Глюкоза», «Белок») — берём по карте. */
function matchUrineAnalyte(nameRaw) {
  const name = normalizeName(nameRaw);
  const id = URINE_ALIASES[name];
  if (!id) return null;
  const analyte = knownAnalyte(id);
  return analyte ? { analyte, score: 1, reason: 'urine' } : null;
}

export function round(n, decimals) {
  const k = 10 ** decimals;
  return Math.round(n * k) / k;
}

/** Быстрый доступ: есть ли показатель в справочнике. */
export function knownAnalyte(id) {
  return BY_ID.get(id) ?? null;
}

export { toNumber };

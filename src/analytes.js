// Справочник показателей: каноническая единица, коэффициенты пересчёта, синонимы.
//
// Правила (из ТЗ §7.6):
//   unit     — каноническая единица, в ней храним valueCanonical;
//   factors  — множитель «значение × factors[unit] = значение в канонической единице»;
//   decimals — сколько знаков показывать; больше — шум распознавания;
//   synonyms — как показатель печатают лаборатории (латиница, сокращения, скобки).
//
// Фактор добавляем только с проверенным источником. Нет фактора — единица
// остаётся как напечатано, valueCanonical = null (лучше пусто, чем ×18 наугад).

export const ANALYTES = [
  // --- Общий анализ крови ---
  {
    id: 'hgb', name: 'Гемоглобин', group: 'Кровь', unit: 'г/л', decimals: 0,
    synonyms: ['гемоглобин', 'hgb', 'hb', 'hemoglobin', 'гемоглобин (hgb)', 'hgb (гемоглобин)'],
    factors: { 'г/дл': 10, 'g/dl': 10, 'g/l': 1 },
  },
  {
    id: 'rbc', name: 'Эритроциты', group: 'Кровь', unit: '10^12/л', decimals: 2,
    synonyms: ['эритроциты', 'rbc', 'эритроциты (rbc)', 'red blood cells'],
    factors: { '10^12/л': 1, '10^12/l': 1, '10*12/л': 1, '×10^12/л': 1, 'млн/мкл': 1, '10^6/мкл': 1, '10*6/мкл': 1 },
  },
  {
    id: 'wbc', name: 'Лейкоциты', group: 'Кровь', unit: '10^9/л', decimals: 2,
    synonyms: ['лейкоциты', 'wbc', 'лейкоциты (wbc)', 'white blood cells'],
    factors: { '10^9/л': 1, '10^9/l': 1, '10*9/л': 1, '×10^9/л': 1, 'тыс/мкл': 1, '10^3/мкл': 1, '10*3/мкл': 1 },
  },
  {
    id: 'plt', name: 'Тромбоциты', group: 'Кровь', unit: '10^9/л', decimals: 0,
    synonyms: ['тромбоциты', 'plt', 'platelets', 'тромбоциты (plt)'],
    factors: { '10^9/л': 1, '10^9/l': 1, '×10^9/л': 1, 'тыс/мкл': 1, '10^3/мкл': 1, '10*3/мкл': 1 },
  },
  {
    id: 'hct', name: 'Гематокрит', group: 'Кровь', unit: '%', decimals: 1,
    synonyms: ['гематокрит', 'hct', 'hematocrit'],
    factors: { '%': 1 },
  },
  {
    id: 'mcv', name: 'Средний объём эритроцита (MCV)', group: 'Кровь', unit: 'фл', decimals: 1,
    synonyms: ['mcv', 'средний объем эритроцита', 'средний объём эритроцита (mcv)'],
    factors: { 'фл': 1, 'fl': 1 },
  },
  {
    id: 'mch', name: 'Среднее содержание Hb в эритроците (MCH)', group: 'Кровь', unit: 'пг', decimals: 1,
    // «МСН» — не опечатка: OCR читает латиницу MCH кириллическими М/Н,
    // и на бланках ИНВИТРО аббревиатура печатается кириллицей.
    synonyms: ['mch', 'мсн', 'мсн (ср. содер. нb в эр.)', 'среднее содержание гемоглобина в эритроците'],
    factors: { 'пг': 1, 'pg': 1 },
  },
  {
    id: 'mchc', name: 'Средняя концентрация Hb в эритроците (MCHC)', group: 'Кровь', unit: 'г/л', decimals: 0,
    synonyms: ['mchc', 'мснс', 'мснс (ср. конц. нb в эр.)', 'средняя концентрация гемоглобина в эритроците'],
    factors: { 'г/л': 1, 'g/l': 1, 'г/дл': 10, 'g/dl': 10 },
  },
  {
    id: 'esr', name: 'СОЭ', group: 'Кровь', unit: 'мм/ч', decimals: 0,
    synonyms: ['соэ', 'esr', 'скорость оседания эритроцитов', 'соэ (esr)', 'роэ'],
    factors: { 'мм/ч': 1 },
  },
  {
    id: 'neut', name: 'Нейтрофилы', group: 'Кровь', unit: '%', decimals: 1,
    synonyms: ['нейтрофилы', 'neut', 'neut%', 'neu%', 'нейтрофилы %', 'нейтрофилы, %', 'нейтрофилы сегментоядерные', 'сегментоядерные'],
    factors: { '%': 1 },
  },
  {
    id: 'neu_abs', name: 'Нейтрофилы (абс.)', group: 'Кровь', unit: '10^9/л', decimals: 2,
    synonyms: ['neu#', 'neut#', 'нейтрофилы абс', 'нейтрофилы (абс)', 'нейтрофилы 10^9/л'],
    factors: { '10^9/л': 1, '10^9/l': 1, '×10^9/л': 1, 'тыс/мкл': 1, '10^3/мкл': 1, '10*3/мкл': 1 },
  },
  {
    id: 'lymph', name: 'Лимфоциты', group: 'Кровь', unit: '%', decimals: 1,
    synonyms: ['лимфоциты', 'lymph', 'lym', 'lym%', 'lymph%', 'лимфоциты %'],
    factors: { '%': 1 },
  },
  {
    id: 'lym_abs', name: 'Лимфоциты (абс.)', group: 'Кровь', unit: '10^9/л', decimals: 2,
    synonyms: ['lym#', 'lymph#', 'лимфоциты абс', 'лимфоциты (абс)'],
    factors: { '10^9/л': 1, '10^9/l': 1, '×10^9/л': 1, 'тыс/мкл': 1, '10^3/мкл': 1, '10*3/мкл': 1 },
  },
  {
    id: 'mono', name: 'Моноциты', group: 'Кровь', unit: '%', decimals: 1,
    synonyms: ['моноциты', 'mono', 'mon', 'mon%', 'моноциты %'],
    factors: { '%': 1 },
  },
  {
    id: 'mon_abs', name: 'Моноциты (абс.)', group: 'Кровь', unit: '10^9/л', decimals: 2,
    synonyms: ['mon#', 'mono#', 'моноциты абс', 'моноциты (абс)'],
    factors: { '10^9/л': 1, '10^9/l': 1, '×10^9/л': 1, 'тыс/мкл': 1, '10^3/мкл': 1, '10*3/мкл': 1 },
  },
  {
    id: 'eos', name: 'Эозинофилы', group: 'Кровь', unit: '%', decimals: 1,
    synonyms: ['эозинофилы', 'eos', 'eos%', 'эозинофилы %'],
    factors: { '%': 1 },
  },
  {
    id: 'eos_abs', name: 'Эозинофилы (абс.)', group: 'Кровь', unit: '10^9/л', decimals: 2,
    synonyms: ['eos#', 'эозинофилы абс', 'эозинофилы (абс)'],
    factors: { '10^9/л': 1, '10^9/l': 1, '×10^9/л': 1, 'тыс/мкл': 1, '10^3/мкл': 1, '10*3/мкл': 1 },
  },
  {
    id: 'bas', name: 'Базофилы', group: 'Кровь', unit: '%', decimals: 1,
    synonyms: ['базофилы', 'bas', 'bas%', 'базофилы %'],
    factors: { '%': 1 },
  },
  {
    id: 'bas_abs', name: 'Базофилы (абс.)', group: 'Кровь', unit: '10^9/л', decimals: 2,
    synonyms: ['bas#', 'базофилы абс', 'базофилы (абс)'],
    factors: { '10^9/л': 1, '10^9/l': 1, '×10^9/л': 1, 'тыс/мкл': 1, '10^3/мкл': 1, '10*3/мкл': 1 },
  },
  {
    id: 'rdw_cv', name: 'RDW-CV', group: 'Кровь', unit: '%', decimals: 1,
    synonyms: ['rdw-cv', 'rdw cv', 'rdw%', 'анизоцитоз эритроцитов'],
    factors: { '%': 1 },
  },
  {
    id: 'rdw_sd', name: 'RDW-SD', group: 'Кровь', unit: 'фл', decimals: 1,
    synonyms: ['rdw-sd', 'rdw sd'],
    factors: { 'фл': 1, 'fl': 1 },
  },
  {
    id: 'mpv', name: 'Средний объём тромбоцитов (MPV)', group: 'Кровь', unit: 'фл', decimals: 1,
    synonyms: ['mpv', 'средний объем тромбоцитов'],
    factors: { 'фл': 1, 'fl': 1 },
  },
  {
    id: 'pdw', name: 'Ширина распределения тромбоцитов (PDW)', group: 'Кровь', unit: '%', decimals: 1,
    synonyms: ['pdw', 'ширина распределения тромбоцитов'],
    factors: { '%': 1 },
  },
  {
    id: 'pct', name: 'Тромбокрит (PCT)', group: 'Кровь', unit: '%', decimals: 3,
    synonyms: ['pct', 'тромбокрит', 'pct%'],
    factors: { '%': 1 },
  },
  {
    id: 'plcr', name: 'P-LCR', group: 'Кровь', unit: '%', decimals: 1,
    synonyms: ['p-lcr', 'p lcr', 'plcr', 'крупные тромбоциты'],
    factors: { '%': 1 },
  },

  // --- Биохимия ---
  {
    id: 'glu', name: 'Глюкоза', group: 'Биохимия', unit: 'ммоль/л', decimals: 2,
    synonyms: ['глюкоза', 'glucose', 'глюкоза (glu)', 'glu', 'сахар крови'],
    factors: { 'ммоль/л': 1, 'мг/дл': 1 / 18.0182, 'mg/dl': 1 / 18.0182 },
  },
  {
    id: 'hba1c', name: 'Гликированный гемоглобин (HbA1c)', group: 'Биохимия', unit: '%', decimals: 1,
    synonyms: ['hba1c', 'гликированный гемоглобин', 'гликозилированный гемоглобин', 'hba1c, %'],
    factors: { '%': 1 },
  },
  {
    id: 'chol', name: 'Холестерин общий', group: 'Биохимия', unit: 'ммоль/л', decimals: 2,
    synonyms: ['холестерин', 'холестерин общий', 'cholesterol', 'chol', 'хс общий'],
    factors: { 'ммоль/л': 1, 'мг/дл': 1 / 38.67, 'mg/dl': 1 / 38.67 },
  },
  {
    id: 'ldl', name: 'ЛПНП (LDL)', group: 'Биохимия', unit: 'ммоль/л', decimals: 2,
    synonyms: ['лпнп', 'ldl', 'ldl-c', 'холестерин лпнп', 'лпнп (ldl)', 'ldl холестерин'],
    factors: { 'ммоль/л': 1, 'мг/дл': 1 / 38.67, 'mg/dl': 1 / 38.67 },
  },
  {
    id: 'hdl', name: 'ЛПВП (HDL)', group: 'Биохимия', unit: 'ммоль/л', decimals: 2,
    synonyms: ['лпвп', 'hdl', 'hdl-c', 'холестерин лпвп', 'лпвп (hdl)', 'hdl холестерин'],
    factors: { 'ммоль/л': 1, 'мг/дл': 1 / 38.67, 'mg/dl': 1 / 38.67 },
  },
  {
    id: 'tg', name: 'Триглицериды', group: 'Биохимия', unit: 'ммоль/л', decimals: 2,
    synonyms: ['триглицериды', 'tg', 'triglycerides', 'нейтральные жиры'],
    factors: { 'ммоль/л': 1, 'мг/дл': 1 / 88.57, 'mg/dl': 1 / 88.57 },
  },
  {
    id: 'crea', name: 'Креатинин', group: 'Биохимия', unit: 'мкмоль/л', decimals: 0,
    synonyms: ['креатинин', 'creatinine', 'crea', 'креатинин (crea)', 'мкмоль/л креатинин'],
    factors: { 'мкмоль/л': 1, 'мг/дл': 88.4, 'mg/dl': 88.4 },
  },
  {
    id: 'urea', name: 'Мочевина', group: 'Биохимия', unit: 'ммоль/л', decimals: 1,
    synonyms: ['мочевина', 'urea'],
    factors: { 'ммоль/л': 1, 'мг/дл': 1 / 6.006, 'mg/dl': 1 / 6.006 },
  },
  {
    id: 'ua', name: 'Мочевая кислота', group: 'Биохимия', unit: 'мкмоль/л', decimals: 0,
    synonyms: ['мочевая кислота', 'uric acid', 'ua'],
    factors: { 'мкмоль/л': 1, 'мг/дл': 59.48, 'mg/dl': 59.48 },
  },
  {
    id: 'alt', name: 'АЛТ', group: 'Биохимия', unit: 'Ед/л', decimals: 0,
    synonyms: ['алт', 'alt', 'аланинаминотрансфераза', 'alt (алт)'],
    factors: { 'ед/л': 1, 'u/l': 1, 'е/л': 1 },
  },
  {
    id: 'ast', name: 'АСТ', group: 'Биохимия', unit: 'Ед/л', decimals: 0,
    synonyms: ['аст', 'ast', 'аспартатаминотрансфераза', 'ast (аст)'],
    factors: { 'ед/л': 1, 'u/l': 1, 'е/л': 1 },
  },
  {
    id: 'ggt', name: 'ГГТ', group: 'Биохимия', unit: 'Ед/л', decimals: 0,
    synonyms: ['ггт', 'ggt', 'гамма-глутаматтрансфераза', 'ггтп'],
    factors: { 'ед/л': 1, 'u/l': 1 },
  },
  {
    id: 'alp', name: 'Щелочная фосфатаза', group: 'Биохимия', unit: 'Ед/л', decimals: 0,
    synonyms: ['щелочная фосфатаза', 'alp', 'щф'],
    factors: { 'ед/л': 1, 'u/l': 1 },
  },
  {
    id: 'bil', name: 'Билирубин общий', group: 'Биохимия', unit: 'мкмоль/л', decimals: 1,
    synonyms: ['билирубин', 'билирубин общий', 'bilirubin', 'bil', 'bil-t'],
    factors: { 'мкмоль/л': 1, 'мг/дл': 17.1, 'mg/dl': 17.1 },
  },
  {
    id: 'bil_direct', name: 'Билирубин прямой', group: 'Биохимия', unit: 'мкмоль/л', decimals: 1,
    synonyms: ['билирубин прямой', 'прямой билирубин', 'bilirubin direct', 'bil-d'],
    factors: { 'мкмоль/л': 1, 'мг/дл': 17.1, 'mg/dl': 17.1 },
  },
  {
    id: 'tp', name: 'Белок общий', group: 'Биохимия', unit: 'г/л', decimals: 1,
    synonyms: ['белок общий', 'общий белок', 'total protein', 'tp'],
    factors: { 'г/л': 1, 'г/дл': 10, 'g/dl': 10 },
  },
  {
    id: 'alb', name: 'Альбумин', group: 'Биохимия', unit: 'г/л', decimals: 1,
    synonyms: ['альбумин', 'albumin', 'alb'],
    factors: { 'г/л': 1, 'г/дл': 10, 'g/dl': 10 },
  },
  {
    id: 'crp', name: 'С-реактивный белок', group: 'Биохимия', unit: 'мг/л', decimals: 1,
    synonyms: ['с-реактивный белок', 'срб', 'crp', 'сrp', 'c-reactive protein'],
    factors: { 'мг/л': 1, 'mg/l': 1 },
  },
  {
    id: 'ferritin', name: 'Ферритин', group: 'Биохимия', unit: 'нг/мл', decimals: 0,
    synonyms: ['ферритин', 'ferritin', 'fer', 'ферритин (ferritin)'],
    factors: { 'нг/мл': 1, 'мкг/л': 1, 'ng/ml': 1 },
  },
  {
    id: 'fe', name: 'Железо', group: 'Биохимия', unit: 'мкмоль/л', decimals: 1,
    synonyms: ['железо', 'железа', 'iron', 'fe', 'железо сыворотки', 'железо сывороточное'],
    factors: { 'мкмоль/л': 1, 'мкг/дл': 0.179, 'mcg/dl': 0.179 },
  },

  // --- Гормоны и витамины ---
  {
    id: 'tsh', name: 'ТТГ', group: 'Гормоны', unit: 'мЕд/л', decimals: 2,
    synonyms: ['ттг', 'tsh', 'тиреотропный гормон', 'ттг (tsh)'],
    factors: { 'мед/л': 1, 'мкме/мл': 1, 'мме/л': 1, 'miu/l': 1 },
  },
  {
    id: 'ft4', name: 'Т4 свободный', group: 'Гормоны', unit: 'пмоль/л', decimals: 1,
    synonyms: ['т4 свободный', 'ft4', 'свободный т4', 'т4 св.'],
    factors: { 'пмоль/л': 1, 'нг/дл': 12.87 },
  },
  {
    id: 'ft3', name: 'Т3 свободный', group: 'Гормоны', unit: 'пмоль/л', decimals: 1,
    synonyms: ['т3 свободный', 'ft3', 'свободный т3'],
    factors: { 'пмоль/л': 1, 'пг/мл': 1.536 },
  },
  {
    id: 'vitd', name: 'Витамин D 25-OH', group: 'Витамины', unit: 'нг/мл', decimals: 1,
    synonyms: ['витамин d', 'витамин д', '25-oh витамин d', 'vitamin d', '25(oh)d', 'витамин d (25-oh)'],
    factors: { 'нг/мл': 1, 'нмоль/л': 1 / 2.496, 'ng/ml': 1 },
  },
  {
    id: 'b12', name: 'Витамин B12', group: 'Витамины', unit: 'пг/мл', decimals: 0,
    synonyms: ['витамин b12', 'b12', 'цианокобаламин'],
    factors: { 'пг/мл': 1, 'пмоль/л': 1 / 0.738, 'pg/ml': 1 },
  },

  // --- Электролиты ---
  {
    id: 'k', name: 'Калий', group: 'Электролиты', unit: 'ммоль/л', decimals: 2,
    synonyms: ['калий', 'калия', 'k', 'potassium'],
    factors: { 'ммоль/л': 1, 'мэкв/л': 1 },
  },
  {
    id: 'na', name: 'Натрий', group: 'Электролиты', unit: 'ммоль/л', decimals: 1,
    synonyms: ['натрий', 'натрия', 'na', 'sodium'],
    factors: { 'ммоль/л': 1, 'мэкв/л': 1 },
  },
  {
    id: 'ca', name: 'Кальций общий', group: 'Электролиты', unit: 'ммоль/л', decimals: 2,
    synonyms: ['кальций', 'кальция', 'кальций общий', 'ca', 'calcium'],
    factors: { 'ммоль/л': 1, 'мг/дл': 0.2495 },
  },
  {
    id: 'mg', name: 'Магний', group: 'Электролиты', unit: 'ммоль/л', decimals: 2,
    synonyms: ['магний', 'магния', 'mg', 'magnesium'],
    factors: { 'ммоль/л': 1, 'мг/дл': 0.4114 },
  },
  {
    id: 'ai', name: 'Коэффициент атерогенности', group: 'Биохимия', unit: '', decimals: 1,
    synonyms: ['коэффициент атерогенности', 'индекс атерогенности'],
    factors: { '': 1 },
  },
  {
    id: 'cl', name: 'Хлор', group: 'Электролиты', unit: 'ммоль/л', decimals: 1,
    synonyms: ['хлор', 'хлора', 'хлориды', 'chloride', 'cl'],
    factors: { 'ммоль/л': 1 },
  },
  {
    id: 'amy', name: 'Альфа-амилаза', group: 'Биохимия', unit: 'Ед/л', decimals: 1,
    synonyms: ['альфа-амилаза', 'амилаза', 'amylase', 'amy'],
    factors: { 'ед/л': 1, 'u/l': 1 },
  },
  {
    id: 'rf', name: 'Ревматоидный фактор', group: 'Биохимия', unit: 'Ед/мл', decimals: 1,
    synonyms: ['ревматоидный фактор', 'рф'],
    factors: { 'ед/мл': 1, 'u/ml': 1, 'ме/мл': 1 },
  },
  {
    id: 'aso', name: 'Антистрептолизин-О', group: 'Биохимия', unit: 'Ед/мл', decimals: 0,
    synonyms: ['антистрептолизин-о', 'асло', 'aso'],
    factors: { 'ед/мл': 1, 'u/ml': 1, 'ме/мл': 1 },
  },

  // --- Моча: качественные строки -------------------------------------------------
  // kind: 'qualitative' — значение не число, а слово («соломенно-желтый»,
  // «прозрачная», «отрицательно»). normalValues — допустимые варианты нормы;
  // всё остальное — «вне нормы», а не «выше/ниже»: сравнивать слова бессмысленно.
  {
    id: 'urine_color', name: 'Моча: цвет', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['цвет', 'цвет мочи'],
    normalValues: ['соломенно-желтый', 'соломенно-желтая', 'светло-желтый', 'желтый', 'желтая'],
    factors: {},
  },
  {
    id: 'urine_transparency', name: 'Моча: прозрачность', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['мутность', 'прозрачность'],
    normalValues: ['прозрачная', 'прозрачный', 'полная'],
    factors: {},
  },
  {
    id: 'urine_reaction', name: 'Моча: реакция', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['реакция', 'ph', 'реакция мочи'],
    normalValues: ['кислая', 'кислый', 'слабокислая', 'нейтральная'],
    factors: {},
  },
  {
    id: 'urine_density', name: 'Моча: относительная плотность', group: 'Моча', unit: '', decimals: 0,
    synonyms: ['относительная плотность', 'плотность', 'удельный вес'],
    factors: {},
  },
  {
    id: 'urine_protein', name: 'Моча: белок', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['белок', 'белок в моче'],
    normalValues: ['отрицательно', 'не обнаружено', 'отсутствует', 'нет'],
    factors: {},
  },
  {
    id: 'urine_glucose', name: 'Моча: глюкоза', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['глюкоза в моче'],
    normalValues: ['отрицательно', 'не обнаружено', 'отсутствует', 'нет'],
    factors: {},
  },
  {
    id: 'urine_ketones', name: 'Моча: кетоновые тела', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['кетоновые тела', 'кетоны'],
    normalValues: ['отрицательно', 'не обнаружено', 'отсутствует', 'нет'],
    factors: {},
  },
  {
    id: 'urine_leukocytes', name: 'Моча: лейкоциты', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['лейкоциты в моче'],
    normalValues: ['0-1', '0-2', '1-2', 'единичные', 'отрицательно'],
    factors: {},
  },
  {
    id: 'urine_erythrocytes', name: 'Моча: эритроциты', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['эритроциты в моче'],
    normalValues: ['0-1', 'единичные', 'отрицательно'],
    factors: {},
  },
  {
    id: 'urine_bacteria', name: 'Моча: бактерии', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['бактерии'],
    normalValues: ['отрицательно', 'не обнаружено', 'единичные'],
    factors: {},
  },
  {
    id: 'urine_epithelium', name: 'Моча: эпителий плоский', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['эпителий плоский', 'плоский эпителий', 'эпителий'],
    normalValues: ['0-1', '0-2', 'единичные', 'не обнаружено'],
    factors: {},
  },
  {
    id: 'urine_cylinders', name: 'Моча: цилиндры', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['цилиндры'],
    normalValues: ['не обнаружено', 'отрицательно', 'единичные'],
    factors: {},
  },
  {
    id: 'urine_salts', name: 'Моча: соли', group: 'Моча', kind: 'qualitative', unit: '', decimals: 0,
    synonyms: ['соли'],
    normalValues: ['не обнаружено', 'отрицательно', 'единичные'],
    factors: {},
  },

  {
    id: 'neut_band', name: 'Нейтрофилы палочкоядерные', group: 'Кровь', unit: '%', decimals: 1,
    synonyms: ['нейтрофилы палочкоядерные', 'палочкоядерные', 'палочкоядерные нейтрофилы'],
    factors: { '%': 1 },
  },
];

/** Индекс: id → показатель. */
export const BY_ID = new Map(ANALYTES.map((a) => [a.id, a]));

/** Приводит значение к канонической единице. Нет фактора — null, а не догадка. */
export function toCanonical(analyte, value, unitRaw) {
  if (!Number.isFinite(value)) return null;
  const unit = normalizeUnit(unitRaw);
  if (!unit) return null;
  if (unit === normalizeUnit(analyte.unit)) return value;
  const factor = analyte.factors[unit];
  if (!factor) return null;
  return value * factor;
}

/** Единицы пишут по-разному: «Г/Л», «g/l», «fL», «Ед/л». Приводим к одному виду. */
export function normalizeUnit(unit) {
  if (!unit) return '';
  // Транслитерация латиницы в кириллицу: бланки печатают 10^9/L, g/L, fL, pg, а
  // справочник — 10^9/л, г/л, фл, пг. Без этого единица «не совпадает» и флаг
  // теряется, хотя значение и норма в порядке.
  const LATIN = { l: 'л', f: 'ф', g: 'г', p: 'п', m: 'м', d: 'д', n: 'н', k: 'к', u: 'у' };
  const ALIASES = { 'у/л': 'ед/л', 'у/мл': 'ед/мл', 'мм/час': 'мм/ч', 'е/л': 'ед/л' };

  const base = String(unit)
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/ё/g, 'е')
    .replace(/^×/, '')
    .replace(/,/g, '.')
    .replace(/^10\*/, '10^')
    .replace(/[a-z]/g, (ch) => LATIN[ch] ?? ch);

  return ALIASES[base] ?? base;
}
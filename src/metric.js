// Метрика качества разбора (ТЗ §7.8): F1 по полям и доля документов
// «без правок». Главная продуктовая метрика — clean, а не F1:
// пользователю важно, сколько бланков он подтвердил, ничего не поправив.

/** Сравнение значения с допуском: OCR путает последний знак, это не провал. */
function valueMatches(got, want) {
  if (want == null && got == null) return true;
  if (typeof want === 'number' && typeof got === 'number') {
    const tol = Math.max(0.05, Math.abs(want) * 0.01);
    return Math.abs(got - want) <= tol;
  }
  return String(got ?? '') === String(want ?? '');
}

function refMatches(row, want) {
  if (want === undefined) return true;
  return valueMatches(row.refLow, want.refLow) && valueMatches(row.refHigh, want.refHigh);
}

/**
 * @param {object} parsed — результат parseBlank
 * @param {object} expected — эталон fixture
 */
export function evaluate(parsed, expected) {
  const rows = parsed.measurements ?? [];
  const want = expected.measurements ?? [];

  const used = new Set();
  const fields = { value: 0, ref: 0, unit: 0 };
  let tp = 0;
  const misses = [];

  for (const w of want) {
    const idx = rows.findIndex((r, i) => !used.has(i) && r.analyteId === w.analyteId);
    if (idx < 0) {
      misses.push({ analyteId: w.analyteId, problem: 'не найден' });
      continue;
    }
    used.add(idx);
    const row = rows[idx];

    // Качественное значение («соломенно-желтый») сравниваем текстом: числа у него нет.
    const got = row.valueKind === 'qualitative' ? row.valueText : (row.valueCanonical ?? row.valueNum);
    const valueOk = valueMatches(got, w.value);
    const refOk = refMatches(row, w);
    const unitOk = !w.unit || row.unitCanonical === w.unit;

    if (valueOk) fields.value += 1;
    if (refOk) fields.ref += 1;
    if (unitOk) fields.unit += 1;

    if (valueOk) tp += 1;
    else misses.push({ analyteId: w.analyteId, problem: `значение ${row.valueNum} вместо ${w.value}` });
  }

  const matchedRows = used.size;
  const fp = matchedRows - tp;
  const fn = want.length - tp;
  const precision = matchedRows ? tp / matchedRows : 0;
  const recall = want.length ? tp / want.length : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;

  const clean = fp === 0 && fn === 0 && fields.value === want.length && fields.ref === want.length;

  return {
    name: expected.name ?? null,
    want: want.length,
    got: rows.length,
    tp, fp, fn,
    precision, recall, f1,
    fields: {
      value: want.length ? fields.value / want.length : 0,
      ref: want.length ? fields.ref / want.length : 0,
      unit: want.length ? fields.unit / want.length : 0,
    },
    clean,
    misses,
    unknown: (parsed.unknown ?? []).map((u) => u.nameRaw),
  };
}

/** Сводка по набору бланков — то, что показываем на этапе 0. */
export function evaluateCorpus(cases) {
  const per = cases.map((c) => evaluate(c.parsed, c.expected));
  const sum = (k) => per.reduce((n, d) => n + d[k], 0);
  const tp = sum('tp'), fp = sum('fp'), fn = sum('fn');
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;

  return {
    documents: per.length,
    clean: per.filter((d) => d.clean).length,
    cleanRate: per.length ? per.filter((d) => d.clean).length / per.length : 0,
    tp, fp, fn,
    precision,
    recall,
    f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
    fields: {
      value: per.length ? per.reduce((n, d) => n + d.fields.value, 0) / per.length : 0,
      ref: per.length ? per.reduce((n, d) => n + d.fields.ref, 0) / per.length : 0,
      unit: per.length ? per.reduce((n, d) => n + d.fields.unit, 0) / per.length : 0,
    },
    per,
  };
}

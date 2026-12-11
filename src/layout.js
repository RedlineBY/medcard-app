// Разметка OCR-вывода по боксам: слова → строки → колонки → строки текста.
//
// Зачем это отдельный шаг: на реальных бланках ячейки часто разделены не
// пробелами, а пустым местом. Текстовый разбор по пробелам на них ломается,
// а координаты слов остаются — по ним колонки восстанавливаются надёжно.
//
// Модель входа: слово {text, x0, y0, x1, y1} в пикселях (как отдаёт Tesseract
// и большинство OCR). Выход: строки с ячейками через табуляцию — ровно тот
// текст, который понимает parseBlank.

/** Медиана массива чисел. */
export function median(values) {
  const arr = [...values].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!arr.length) return 0;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

function normalizeWords(words) {
  return (words ?? [])
    .filter((w) => w && typeof w.text === 'string' && w.text.trim() !== '')
    .map((w) => ({
      text: w.text.trim(),
      x0: Number(w.x0 ?? w.left ?? 0),
      x1: Number(w.x1 ?? (Number(w.x0 ?? w.left ?? 0) + (w.width ?? 0))),
      y0: Number(w.y0 ?? w.top ?? 0),
      y1: Number(w.y1 ?? (Number(w.y0 ?? w.top ?? 0) + (w.height ?? 0))),
      conf: typeof w.conf === 'number' ? w.conf : 1,
    }));
}

/** Собрать слова в строки по вертикальному центру. */
export function groupRows(words, lineTolerance) {
  const list = normalizeWords(words);
  if (!list.length) return [];
  const h = median(list.map((w) => w.y1 - w.y0)) || 10;
  const tol = lineTolerance ?? Math.max(2, h * 0.55);

  const sorted = [...list].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  const rows = [];
  let current = null;

  for (const w of sorted) {
    const center = (w.y0 + w.y1) / 2;
    if (!current || Math.abs(center - current.center) > tol) {
      current = { center, words: [w] };
      rows.push(current);
    } else {
      current.words.push(w);
      current.center = (current.center * (current.words.length - 1) + center) / current.words.length;
    }
  }

  for (const row of rows) {
    row.words.sort((a, b) => a.x0 - b.x0);
    row.y = row.words[0].y0;
  }
  return rows;
}

/**
 * Найти вертикальные промежутки без слов — границы колонок.
 * Возвращает границы (x), между которыми стоят колонки.
 */
export function columnBoundaries(words, minGapPx) {
  const list = normalizeWords(words);
  if (!list.length) return [];

  const minX = Math.floor(Math.min(...list.map((w) => w.x0)));
  const maxX = Math.ceil(Math.max(...list.map((w) => w.x1)));
  const h = median(list.map((w) => w.y1 - w.y0)) || 10;
  const gap = minGapPx ?? Math.max(12, h * 1.2);

  const width = maxX - minX + 1;
  const occupied = new Uint8Array(width);
  for (const w of list) {
    const from = Math.max(0, Math.floor(w.x0) - minX);
    const to = Math.min(width - 1, Math.ceil(w.x1) - minX);
    for (let i = from; i <= to; i += 1) occupied[i] = 1;
  }

  // пустые полосы шириной больше gap — это межколоночное пространство
  const cuts = [];
  let runStart = -1;
  for (let i = 0; i < width; i += 1) {
    if (occupied[i] === 0) {
      if (runStart < 0) runStart = i;
    } else if (runStart >= 0) {
      if (i - runStart >= gap) cuts.push(minX + Math.floor((runStart + i) / 2));
      runStart = -1;
    }
  }

  return cuts;
}

/** Индекс колонки по центру слова. */
export function columnIndex(xCenter, cuts) {
  let idx = 0;
  for (const cut of cuts) {
    if (xCenter >= cut) idx += 1;
    else break;
  }
  return idx;
}

/**
 * Полная разметка: слова → строки текста с ячейками через табуляцию.
 * Пустая ячейка в середине строки заполняется «—», чтобы колонки не съезжали:
 * parseBlank трактует «—» как «единицы нет», и разбор не ломается.
 */
export function layoutWords(words, options = {}) {
  const rows = groupRows(words, options.lineTolerance);
  if (!rows.length) return { lines: [], columns: 0, rows: 0 };

  // Границы колонок считаем по строкам с числами: шапка «Дата… Пациент…» или
  // длинное название раздела перекрывают межколоночное место и съедают границу.
  // Строк с числами мало — берём все (таблица из одних подписей не наш случай).
  const isValueWord = (text) => /^(?:[<>≤≥]\s*)?-?\d+(?:[.,]\d+)?$/.test(String(text).trim());
  const numericRows = rows.filter((row) => row.words.some((w) => isValueWord(w.text)));
  const basis = options.cuts
    ? words
    : numericRows.length >= 3
      ? numericRows.flatMap((row) => row.words)
      : words;

  const cuts = options.cuts ?? columnBoundaries(basis, options.minGapPx);
  const columnCount = cuts.length + 1;

  const lines = rows.map((row) => {
    const cells = Array.from({ length: columnCount }, () => []);
    for (const w of row.words) {
      const idx = columnIndex((w.x0 + w.x1) / 2, cuts);
      cells[idx].push(w.text);
    }
    const text = cells.map((c) => c.join(' ').trim());
    while (text.length && text[text.length - 1] === '') text.pop();
    return text.map((c) => (c === '' ? '—' : c)).join('\t');
  });

  return { lines, columns: columnCount, rows: rows.length };
}

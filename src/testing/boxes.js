// Синтетические боксы OCR: строки из ячеек → слова с координатами.
// Нужны, чтобы проверять разметку без картинки, без движка распознавания
// и без установленных зависимостей. Используется тестами и отчётом этапа 0.

export function boxesFromRows(rows, options = {}) {
  const colX = options.colX ?? [0, 230, 340, 430];
  const rowH = options.rowH ?? 40;
  const charW = options.charW ?? 8;
  const words = [];

  rows.forEach((cells, r) => {
    const y0 = r * rowH;
    const y1 = y0 + 18;
    cells.forEach((cell, c) => {
      if (!cell) return;
      let x = colX[c] ?? c * 200;
      for (const word of String(cell).split(/\s+/)) {
        if (!word) continue;
        words.push({ text: word, x0: x, x1: x + word.length * charW, y0, y1, conf: 0.96 });
        x += word.length * charW + charW;
      }
    });
  });

  return words;
}

/** Строки бланка → массив ячеек: по табуляции или по двум и более пробелам. */
export function rowsFromText(text) {
  return String(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(/\t+|\s{2,}/).map((c) => c.trim()));
}

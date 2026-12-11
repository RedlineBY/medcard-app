// Конвейер документа: вход (картинка или текст) → OCR → разметка → измерения.
// Один вызов для интерфейса: parseDocument(фото, {engine:'tesseract'}).

import { parseBlank } from './blank.js';
import { layoutWords } from './layout.js';
import { recognize } from './ocr/index.js';

/**
 * @param {string|{path?:string,text?:string}} input — путь к картинке или текст
 * @param {{engine?:string, langs?:string, minGapPx?:number}} options
 */
export async function parseDocument(input, options = {}) {
  const ocr = await recognize(input, options);

  const layout = ocr.words?.length
    ? layoutWords(ocr.words, options)
    : { lines: String(ocr.text ?? '').split(/\r?\n/), columns: 0, rows: 0 };

  const parsed = parseBlank(layout.lines.join('\n'));

  return {
    ...parsed,
    ocr: { engine: ocr.engine, confidence: ocr.confidence, words: ocr.words?.length ?? 0 },
    layout: { columns: layout.columns, rows: layout.rows },
  };
}

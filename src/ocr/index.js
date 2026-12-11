// Адаптер распознавания: картинка → текст + слова с боксами.
//
// Движков два:
//   text      — вход уже текст (тесты, ручная вставка, буфер обмена);
//   tesseract — tesseract.js 7, ESM-сборка из node_modules, грузится динамически.
//
// Языковые данные лежат в ./lang (rus + eng, ~18 МБ сжатых): без них tesseract
// тянет их с CDN, а приложение обещает работу без сети. Установка одного раза:
//   npm.cmd install tesseract.js --ignore-scripts   (кэш npm должен быть внутри
//   проекта: песочница DSH не даёт писать в %LocalAppData%)
//   node tools/fetch-tessdata.mjs
// PP-OCR подключается третьим движком, интерфейс тот же.

const ENGINES = new Map();

export function registerEngine(name, fn) {
  ENGINES.set(name, fn);
}

/** Текст: единственный движок, которому не нужна картинка. */
registerEngine('text', async (input) => {
  const text = typeof input === 'string' ? input : input?.text;
  if (typeof text !== 'string') {
    throw new Error('text-движок ждёт строку с текстом бланка');
  }
  return { engine: 'text', text, words: [], confidence: 1 };
});

/**
 * tesseract.js. Возвращает слова с боксами — их разбирает layout.js.
 * Языки: rus+eng (латиница нужна для HGB, LDL и дат).
 */
registerEngine('tesseract', async (input, options = {}) => {
  // Приложение без сборщика, поэтому берём ESM-сборку пакета напрямую из
  // node_modules. Пути к воркеру, ядру и языковым данным — локальные: OCR должен
  // работать без сети, иначе «данные только на устройстве» превращается в фикцию.
  let module;
  try {
    module = await import('../../node_modules/tesseract.js/dist/tesseract.esm.min.js');
  } catch (importError) {
    // Две разные причины выглядят одинаково: пакета нет на диске или до него не
    // доехала сеть (локальный сервер не запущен). Проверяем доступность и
    // говорим разное, иначе пользователь ищет проблему не там.
    const reachable = await fetch('./node_modules/tesseract.js/package.json')
      .then((response) => response.ok)
      .catch(() => false);

    if (!reachable) {
      throw new Error(
        'файлы движка распознавания недоступны. Скорее всего не запущен локальный сервер: '
        + 'в папке app выполните «python -m http.server 8777» и обновите страницу (Ctrl+F5)',
      );
    }
    throw new Error(`движок tesseract.js не загрузился: ${importError.message}`);
  }
  const Tesseract = module.default ?? module;

  const langs = options.langs ?? 'rus+eng';
  const image = typeof input === 'string' ? input : input?.dataUrl ?? input?.path ?? input;
  if (!image) throw new Error('tesseract-движку нужна картинка');

  const workerOptions = {
    workerPath: options.workerPath ?? './node_modules/tesseract.js/dist/worker.min.js',
    corePath: options.corePath ?? './node_modules/tesseract.js-core',
    langPath: options.langPath ?? './lang',
    cacheMethod: 'none',
  };
  // logger только если это функция: undefined внутри tesseract падает на каждом слове
  if (typeof options.onProgress === 'function') workerOptions.logger = options.onProgress;

  const worker = await Tesseract.createWorker(langs, 1, workerOptions);

  try {
    // Третий аргумент — какие части результата вернуть. Без { blocks: true }
    // tesseract отдаёт только текст, и разметка по боксам теряет строки таблицы:
    // именно на этом ломались бланки с колонками.
    const { data } = await worker.recognize(image, {}, { blocks: true });

    const words = [];
    const push = (word) => {
      if (!word || !word.text) return;
      words.push({
        text: word.text,
        x0: word.bbox?.x0, y0: word.bbox?.y0, x1: word.bbox?.x1, y1: word.bbox?.y1,
        conf: typeof word.confidence === 'number' ? word.confidence / 100 : 1,
      });
    };

    // Разные версии отдают либо blocks → paragraphs → lines → words, либо сразу lines.
    if (Array.isArray(data?.words) && data.words.length) {
      data.words.forEach(push);
    } else if (Array.isArray(data?.lines)) {
      data.lines.forEach((line) => (line.words ?? []).forEach(push));
    } else {
      for (const block of data?.blocks ?? []) {
        for (const paragraph of block.paragraphs ?? []) {
          for (const line of paragraph.lines ?? []) (line.words ?? []).forEach(push);
        }
      }
    }

    return {
      engine: 'tesseract',
      text: data?.text ?? '',
      words,
      confidence: typeof data?.confidence === 'number' ? data.confidence / 100 : null,
    };
  } finally {
    await worker.terminate();
  }
});

/**
 * PP-OCR в браузере: детектор строк + кириллический распознаватель на wasm.
 * Модели маленькие (12,5 МБ) и работают офлайн — это путь для телефона,
 * в отличие от локальной модели на компьютере, которая телефону недоступна.
 */
registerEngine('ppocr', async (input, options = {}) => {
  const dataUrl = typeof input === 'string' ? input : input?.dataUrl;
  if (!dataUrl) throw new Error('ppocr ждёт картинку (dataUrl)');

  const image = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('не удалось прочитать картинку'));
    el.src = dataUrl;
  });

  // Версия в URL — чтобы после выгрузки на статический хостинг браузер не
  // держал десять минут старый код из кэша (GitHub Pages ставит max-age=600).
  const { ppocrRecognize } = await import('./ppocr.js?v=38');
  const result = await ppocrRecognize(image);
  return { engine: 'ppocr', text: result.text, words: result.words, confidence: null };
});

/** Распознать вход выбранным движком. */
export async function recognize(input, options = {}) {
  const engine = options.engine ?? 'text';
  const fn = ENGINES.get(engine);
  if (!fn) throw new Error(`неизвестный движок OCR: ${engine} (есть: ${[...ENGINES.keys()].join(', ')})`);
  return fn(input, options);
}

export function availableEngines() {
  return [...ENGINES.keys()];
}

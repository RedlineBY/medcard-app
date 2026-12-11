// PP-OCR в браузере: детектор строк + кириллический распознаватель.
//
// Почему это, а не большое «ИИ-модель»: приложение живёт в браузере телефона,
// где нет ни Ollama, ни CUDA. Значит модель должна быть маленькой и исполняться
// через WebAssembly. Здесь два ONNX-файла (детектор 4,6 МБ и распознаватель
// 7,9 МБ) плюс onnxruntime-web — всё локально, после первого запуска из кэша.
//
// Конвейер: картинка → карта вероятностей → рамки строк → кроп → CTC-декод.

// ESM-сборка: не засоряет globalThis и тянет только wasm-бэкенд.
// GPU-сборка: она умеет и webgpu, и wasm. Если браузер без WebGPU (старый
// телефон), сессия создастся на wasm — код тот же, меняется только провайдер.
//
// Файлы лежат в vendor/ort, а не в node_modules: приложение публикуется как
// статика (GitHub Pages), и node_modules в репозиторий не попадает. vendor/ort
// проверяем первым, node_modules — как запасной путь для локальной разработки.
const VENDOR_DIR = new URL('../../vendor/ort/', import.meta.url).href;
const NODE_MODULES_DIR = new URL('../../node_modules/onnxruntime-web/dist/', import.meta.url).href;
const ORT_CANDIDATES = [
  { esm: `${VENDOR_DIR}ort.webgpu.bundle.min.mjs`, wasm: VENDOR_DIR },
  { esm: `${NODE_MODULES_DIR}ort.webgpu.bundle.min.mjs`, wasm: NODE_MODULES_DIR },
  { esm: `${VENDOR_DIR}ort.wasm.bundle.min.mjs`, wasm: VENDOR_DIR },
  { esm: `${NODE_MODULES_DIR}ort.wasm.bundle.min.mjs`, wasm: NODE_MODULES_DIR },
];
// Модели по умолчанию. Набор можно переопределить: та же схема det+rec,
// но другие файлы (например, облегчённый PP-OCRv6 tiny).
const DEFAULT_MODELS = {
  // Детектор v4: на хорошем фото v6 tiny (1,7 МБ) не хуже, но на плохом
  // (ОАК под углом) теряет всё: 0 полей против 3. Оставляем v4 — 4,75 МБ.
  det: './models/ppocr_det.onnx',
  rec: './models/ppocr_rec_cyrillic.onnx',
  dict: './models/ppocr_rec_cyrillic.yml',
};

// 720 проверяли: время то же (~10 с), верных полей меньше (9 против 15).
// Узкое место — распознавание каждой строки, а не детекция, поэтому 960 оставляем.
const DET_LIMIT = 960;          // длинная сторона для детектора
const DET_THRESHOLD = 0.3;
const DET_BOX_THRESHOLD = 0.5;
const UNCLIP_RATIO = 1.6;
const REC_HEIGHT = 48;

let ortPromise = null;
let sessions = null;

function loadOrt() {
  if (!ortPromise) {
    ortPromise = (async () => {
      let lastError = null;
      for (const candidate of ORT_CANDIDATES) {
        try {
          const module = await import(candidate.esm);
          const ort = module.default ?? module;
          ort.env.wasm.wasmPaths = candidate.wasm;
          ort.env.wasm.numThreads = 1; // на телефоне потоки часто недоступны
          ort.env.logLevel = 'error';
          ort.backend = typeof navigator !== 'undefined' && navigator.gpu ? 'webgpu' : 'wasm';
          return ort;
        } catch (error) {
          lastError = error;
        }
      }
      throw new Error(`не удалось загрузить onnxruntime-web: ${lastError?.message ?? 'нет файлов'}`);
    })();
  }
  return ortPromise;
}

const sessionCache = new Map();

async function createSession(ort, url, providers) {
  try {
    return await ort.InferenceSession.create(url, { executionProviders: providers });
  } catch (error) {
    if (providers.length > 1) {
      // WebGPU может не поднять модель (не все операции поддержаны) — тогда
      // честно откатываемся на wasm, а не падаем целиком.
      return ort.InferenceSession.create(url, { executionProviders: ['wasm'] });
    }
    throw error;
  }
}

async function loadSessions(models = DEFAULT_MODELS) {
  const key = [models.det, models.rec, models.dict].join('|');
  if (!sessionCache.has(key)) {
    sessionCache.set(key, (async () => {
      const ort = await loadOrt();
      const providers = models.providers ?? (ort.backend === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm']);
      return {
        det: await createSession(ort, models.det, providers),
        rec: await createSession(ort, models.rec, providers),
        dict: await loadDict(models.dict),
        backend: providers[0],
      };
    })());
  }
  return sessionCache.get(key);
}

/** Словарь символов лежит в inference.yml рядом с моделью. */
async function loadDict(dictUrl = DEFAULT_MODELS.dict) {
  const text = await fetch(dictUrl).then((r) => r.text());
  const start = text.indexOf('character_dict:');
  const chars = [];
  for (const line of text.slice(start).split(/\r?\n/).slice(1)) {
    const m = line.match(/^\s*-\s+(.*)$/);
    if (!m) break;
    chars.push(m[1].replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1'));
  }
  return chars;
}

function toCanvas(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Изображение → CHW float32 с нормализацией. */
function toTensorData(imageData, mean, std) {
  const { data, width, height } = imageData;
  const size = width * height;
  const out = new Float32Array(3 * size);
  for (let i = 0; i < size; i += 1) {
    const p = i * 4;
    out[i] = (data[p] / 255 - mean[0]) / std[0];
    out[size + i] = (data[p + 1] / 255 - mean[1]) / std[1];
    out[2 * size + i] = (data[p + 2] / 255 - mean[2]) / std[2];
  }
  return out;
}

/** Связные области по маске → рамки (простая заливка, без OpenCV). */
function findBoxes(mask, width, height) {
  const seen = new Uint8Array(width * height);
  const boxes = [];
  const stack = [];

  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;

    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let area = 0;
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;

    while (stack.length) {
      const index = stack.pop();
      const x = index % width;
      const y = (index - x) / width;
      area += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0 && mask[index - 1] && !seen[index - 1]) { seen[index - 1] = 1; stack.push(index - 1); }
      if (x < width - 1 && mask[index + 1] && !seen[index + 1]) { seen[index + 1] = 1; stack.push(index + 1); }
      if (y > 0 && mask[index - width] && !seen[index - width]) { seen[index - width] = 1; stack.push(index - width); }
      if (y < height - 1 && mask[index + width] && !seen[index + width]) { seen[index + width] = 1; stack.push(index + width); }
    }

    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    if (area < 20 || w < 4 || h < 4) continue;
    if (area / (w * h) < 0.2) continue; // тонкие артефакты линий

    boxes.push({ x0: minX, y0: minY, x1: maxX, y1: maxY, area });
  }

  return boxes;
}

function unclip(box, ratio = UNCLIP_RATIO) {
  const w = box.x1 - box.x0 + 1;
  const h = box.y1 - box.y0 + 1;
  const distance = (w * h * ratio) / (2 * (w + h));
  return {
    x0: box.x0 - distance,
    y0: box.y0 - distance,
    x1: box.x1 + distance,
    y1: box.y1 + distance,
  };
}

/** Детекция строк: возвращает рамки в координатах исходной картинки. */
async function detect(canvas) {
  const { det } = await loadSessions();
  const ort = await loadOrt();

  const scale = Math.min(1, DET_LIMIT / Math.max(canvas.width, canvas.height));
  const width = Math.max(32, Math.round((canvas.width * scale) / 32) * 32);
  const height = Math.max(32, Math.round((canvas.height * scale) / 32) * 32);

  const resized = toCanvas(canvas, width, height);
  const imageData = resized.getContext('2d').getImageData(0, 0, width, height);
  const tensorData = toTensorData(imageData, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);

  const tensor = new ort.Tensor('float32', tensorData, [1, 3, height, width]);
  const feeds = { [det.inputNames[0]]: tensor };
  const output = await det.run(feeds);
  const prob = output[det.outputNames[0]].data;
  const outW = output[det.outputNames[0]].dims[3];
  const outH = output[det.outputNames[0]].dims[2];

  const mask = new Uint8Array(outW * outH);
  for (let i = 0; i < mask.length; i += 1) mask[i] = prob[i] > DET_THRESHOLD ? 1 : 0;

  const raw = findBoxes(mask, outW, outH)
    .map((box) => unclip(box))
    .map((box) => ({
      x0: (box.x0 / outW) * canvas.width,
      y0: (box.y0 / outH) * canvas.height,
      x1: (box.x1 / outW) * canvas.width,
      y1: (box.y1 / outH) * canvas.height,
    }))
    .filter((box) => box.x1 - box.x0 > 8 && box.y1 - box.y0 > 8)
    .map((box) => {
      const w = box.x1 - box.x0;
      const h = box.y1 - box.y0;
      return { ...box, score: w * h };
    })
    .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  return raw;
}

/** Распознавание строки: кроп → тензор → CTC. */
/** Кроп строки → тензорная строка (CHW, высота 48) с шириной, кратной 32. */
function cropLine(canvas, box) {
  const padX = 2;
  const padY = 1;
  const x0 = Math.max(0, Math.floor(box.x0) - padX);
  const y0 = Math.max(0, Math.floor(box.y0) - padY);
  const x1 = Math.min(canvas.width, Math.ceil(box.x1) + padX);
  const y1 = Math.min(canvas.height, Math.ceil(box.y1) + padY);

  const cropW = x1 - x0;
  const cropH = y1 - y0;
  if (cropW < 4 || cropH < 4) return null;

  const rawWidth = Math.round((cropW * REC_HEIGHT) / cropH);
  // Ширину округляем крупно (до 64): иначе почти каждая строка попадает в свою
  // группу и батчи вырождаются в поштучные прогоны. Лишнее — серый паддинг.
  const width = Math.min(1600, Math.max(64, Math.ceil(rawWidth / 64) * 64));

  const line = document.createElement('canvas');
  line.width = width;
  line.height = REC_HEIGHT;
  line.getContext('2d').drawImage(canvas, x0, y0, cropW, cropH, 0, 0, width, REC_HEIGHT);

  const imageData = line.getContext('2d').getImageData(0, 0, width, REC_HEIGHT);
  const size = width * REC_HEIGHT;
  const data = new Float32Array(3 * size);
  for (let i = 0; i < size; i += 1) {
    const p = i * 4;
    data[i] = imageData.data[p] / 255 - 0.5;
    data[size + i] = imageData.data[p + 1] / 255 - 0.5;
    data[2 * size + i] = imageData.data[p + 2] / 255 - 0.5;
  }

  return { width, data, bbox: { x0, y0, x1, y1 } };
}

/** CTC-декод одной строки из общего выхода батча. */
function decodeCtc(values, batchIndex, steps, classes, dict) {
  let text = '';
  let previous = -1;
  let confidence = 0;
  let counted = 0;

  for (let t = 0; t < steps; t += 1) {
    const offset = (batchIndex * steps + t) * classes;
    let bestId = 0;
    let bestValue = -Infinity;
    for (let c = 0; c < classes; c += 1) {
      const value = values[offset + c];
      if (value > bestValue) {
        bestValue = value;
        bestId = c;
      }
    }
    if (bestId !== 0 && bestId !== previous) {
      const char = dict[bestId - 1];
      if (char) text += char;
      counted += 1;
    }
    if (bestId !== 0) confidence += bestValue;
    previous = bestId;
  }

  return { text, confidence: counted ? confidence / counted : 0 };
}

/**
 * Распознавание пачкой: строки одинаковой ширины идут одним прогоном.
 * На странице 130–140 строк — по одной это 10 секунд, пачками заметно быстрее.
 */
async function recognizeCrops(crops, dict, rec, ort, batchSize = 4) {
  const results = [];

  for (let start = 0; start < crops.length; start += batchSize) {
    const chunk = crops.slice(start, start + batchSize);
    const width = chunk[0].width;
    const data = new Float32Array(chunk.length * 3 * REC_HEIGHT * width);
    chunk.forEach((crop, index) => data.set(crop.data, index * 3 * REC_HEIGHT * width));

    const tensor = new ort.Tensor('float32', data, [chunk.length, 3, REC_HEIGHT, width]);
    const output = await rec.run({ [rec.inputNames[0]]: tensor });
    const logits = output[rec.outputNames[0]];
    const [, steps, classes] = logits.dims;

    chunk.forEach((crop, index) => {
      const line = decodeCtc(logits.data, index, steps, classes, dict);
      results.push({ ...line, bbox: crop.bbox });
    });
  }

  return results;
}

/**
 * PP-OCR часто склеивает пробелы: «1WBC», «8,72ммоль», «Датаанализа».
 * Разбору нужны границы слов, поэтому аккуратно их восстанавливаем:
 *  - номер строки в начале («1WBC» → «1 WBC»);
 *  - пробел между числом и единицей, если цифра не внутри слова
 *    (чтобы не портить «HbA1c»).
 * Ничего не додумываем: только вставляем пробелы, символы не меняем.
 */
export function normalizeOcrText(text) {
  return String(text ?? '')
    .replace(/^(\d{1,2})(?=[A-Za-zА-Яа-я])/, '$1 ')
    .replace(/(?<![A-Za-zА-Яа-я])(\d)([а-яёa-z])/g, '$1 $2');
}

/** Полный проход: картинка → слова с координатами (как у tesseract). */
export async function ppocrRecognize(source, options = {}) {
  const models = { ...DEFAULT_MODELS, ...(options.models ?? {}) };
  const sessionsValue = await loadSessions(models);
  const ort = await loadOrt();
  const { det, rec, dict } = sessionsValue;

  const canvas = toCanvas(source, source.width ?? source.naturalWidth, source.height ?? source.naturalHeight);
  const boxes = await detect(canvas);

  // Строки разной ширины нельзя сложить в один тензор, поэтому группируем по
  // ширине: на бланке их обычно 3–5 разных, и это всё равно в разы быстрее,
  // чем по одному прогону на строку.
  const byWidth = new Map();
  for (const box of boxes) {
    const crop = cropLine(canvas, box);
    if (!crop) continue;
    if (!byWidth.has(crop.width)) byWidth.set(crop.width, []);
    byWidth.get(crop.width).push(crop);
  }

  const lines = [];
  for (const crops of byWidth.values()) {
    lines.push(...await recognizeCrops(crops, dict, rec, ort));
  }

  const words = lines
    .map((line) => ({
      text: normalizeOcrText(line.text),
      x0: line.bbox.x0,
      y0: line.bbox.y0,
      x1: line.bbox.x1,
      y1: line.bbox.y1,
      conf: line.confidence,
    }))
    .filter((word) => word.text.trim());

  return { words, text: words.map((w) => w.text).join('\n') };
}

export { loadOrt, loadSessions };

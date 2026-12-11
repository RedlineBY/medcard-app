// Разбор бланка локальной мультимодальной моделью через Ollama.
//
//   node tools/ollama-vision.mjs <фото> <эталон.json> [модель]
//
// Модель просим вернуть строгий JSON: название как напечатано, значение, единица,
// референс. Ничего не выдумываем на её стороне: значения проверяем, названия
// сопоставляем нашим справочником и меряем ту же метрику, что у tesseract.
//
// Почему так, а не «пусть модель сразу скажет, всё ли в норме»: приложение не
// имеет права интерпретировать анализы (ТЗ §12), поэтому от модели нужен только
// текст с картинки, а смысл считаем мы.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { matchAnalyte } from '../src/normalize.js';
import { evaluate } from '../src/metric.js';
import { parseBlank } from '../src/blank.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');

const OLLAMA = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434';
const MODEL = process.argv[4] ?? 'qwen2.5vl:3b';

const PROMPT = `Ты — OCR для медицинских бланков. На фото бланк анализов.
Верни ТОЛЬКО JSON без пояснений, в формате:
{"rows":[{"name":"как напечатано","value":"как напечатано","unit":"как напечатано","ref":"как напечатано"}]}
Правила: по одной строке на показатель; name копируй посимвольно, ничего не переводи и не сокращай;
value и ref — как напечатано, с запятыми; если поля нет — пустая строка; не добавляй строки, которых нет на фото.`;

async function askVision(model, imagePath) {
  const image = fs.readFileSync(imagePath).toString('base64');

  const response = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      format: 'json',
      options: { temperature: 0, num_predict: 2000 },
      messages: [{ role: 'user', content: PROMPT, images: [image] }],
    }),
  });

  if (!response.ok) throw new Error(`Ollama ответил ${response.status}: ${await response.text()}`);
  const payload = await response.json();
  return payload.message?.content ?? '';
}

function rowsToText(rows) {
  // Собираем из ответа модели тот же текстовый вид, что ждёт наш разбор:
  // «Название<TAB>значение<TAB>единица<TAB>референс».
  return rows
    .filter((row) => row && String(row.name ?? '').trim())
    .map((row) => [row.name, row.value, row.unit, row.ref].map((x) => String(x ?? '').trim()).join('\t'))
    .join('\n');
}

async function main() {
  const [imageArg, expectedArg, modelArg] = process.argv.slice(2);
  if (!imageArg || !expectedArg) {
    console.log('node tools/ollama-vision.mjs <фото> <эталон.json> [модель]');
    process.exit(2);
  }

  const imagePath = path.resolve(ROOT, imageArg);
  const expected = JSON.parse(fs.readFileSync(path.resolve(ROOT, expectedArg), 'utf8'));
  const model = modelArg ?? MODEL;

  const started = Date.now();
  const answer = await askVision(model, imagePath);
  const seconds = Math.round((Date.now() - started) / 100) / 10;

  let rows = [];
  try {
    const parsed = JSON.parse(answer);
    rows = Array.isArray(parsed) ? parsed : parsed.rows ?? [];
  } catch {
    const match = answer.match(/\{[\s\S]*\}/);
    rows = match ? (JSON.parse(match[0]).rows ?? []) : [];
  }

  const text = rowsToText(rows);
  const parsed = parseBlank(text);
  const result = evaluate(parsed, expected);

  console.log(`модель: ${model}`);
  console.log(`время: ${seconds} с, строк от модели: ${rows.length}`);
  console.log(`разобрано: ${parsed.stats.parsed}, узнано по справочнику: ${parsed.stats.matched}`);
  console.log(`верных полей: ${result.tp} из ${result.want}, ложных: ${result.fp}, F1 ${Math.round(result.f1 * 1000) / 10}%`);

  const unknown = parsed.measurements.filter((m) => !m.analyteId).map((m) => m.nameRaw);
  if (unknown.length) console.log('не сопоставлено:', unknown.slice(0, 10).join(' | '));

  if (process.env.DUMP) {
    fs.writeFileSync(path.join(ROOT, '..', 'out', `${process.env.DUMP}.json`), answer, 'utf8');
    console.log(`сырой ответ: out/${process.env.DUMP}.json`);
  }
}

main().catch((error) => {
  console.error('ошибка:', error.message);
  process.exit(1);
});

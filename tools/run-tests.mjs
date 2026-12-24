// Запуск всех тестов проекта: находит test/*.test.js и гоняет каждый файл.
//
//   node tools/run-tests.mjs            — все тесты
//   node tools/run-tests.mjs parser sos — только файлы, в имени которых есть строка
//
// Вывод каждого файла идёт напрямую в консоль (stdio: inherit) — так работает
// и в песочнице DSH, и в GitHub Actions. Итог: сколько файлов и тестов, код выхода.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const TEST_DIR = path.join(ROOT, 'test');

const filters = process.argv.slice(2).map((f) => f.toLowerCase());
const files = fs.readdirSync(TEST_DIR)
  .filter((name) => name.endsWith('.test.js'))
  .filter((name) => !filters.length || filters.some((f) => name.toLowerCase().includes(f)))
  .sort();

if (!files.length) {
  console.error('Тестовые файлы не найдены' + (filters.length ? ` по фильтру: ${filters.join(', ')}` : '.'));
  process.exit(1);
}

const failedFiles = [];

console.log(`Запускаю ${files.length} тестовых файлов…\n`);

for (const name of files) {
  const started = Date.now();
  const result = spawnSync(process.execPath, [path.join(TEST_DIR, name)], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const ok = result.status === 0;
  if (!ok) failedFiles.push(name);
  console.log(`${ok ? '✓' : '✗'} ${name} — ${ok ? 'ок' : 'ПАДЕНИЕ'} (${seconds} с)\n`);
}

console.log('====================================================');
console.log(`Файлов: ${files.length}. Прошли: ${files.length - failedFiles.length}. Упали: ${failedFiles.length}.`);
if (failedFiles.length) {
  console.log('Упавшие файлы:');
  for (const file of failedFiles) console.log('  - ' + file);
}
console.log('====================================================');

process.exit(failedFiles.length ? 1 : 0);

#!/usr/bin/env node
// Разбор одного бланка из файла — посмотреть глазами, что вытащил парсер.
//
//   node tools/parse-cli.js fixtures/blank-b.txt
//   node tools/parse-cli.js fixtures/*.txt --json
//
// Вход — текст бланка (пока текст; дальше сюда придёт текст из OCR).

import fs from 'node:fs';
import path from 'node:path';
import { parseBlank } from '../src/blank.js';

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const files = args.filter((a) => !a.startsWith('--'));

if (!files.length) {
  console.error('Нужен путь к файлу бланка: node tools/parse-cli.js fixtures/blank-a.txt');
  process.exit(2);
}

const FLAG = { low: 'ниже', normal: 'норма', high: 'выше', unknown: '—' };

for (const file of files) {
  const text = fs.readFileSync(path.resolve(file), 'utf8');
  const parsed = parseBlank(text);

  if (asJson) {
    console.log(JSON.stringify({ file, ...parsed }, null, 2));
    continue;
  }

  console.log(`\n=== ${path.basename(file)} ===`);
  console.log(
    ['Показатель'.padEnd(28), 'Значение'.padStart(9), 'Ед.'.padEnd(9),
      'Референс'.padEnd(13), 'Флаг'.padEnd(6), 'Увер.'].join(' '),
  );
  for (const m of parsed.measurements) {
    const name = (m.analyte?.name ?? `? ${m.nameRaw}`).slice(0, 28).padEnd(28);
    const value = (m.valueNum ?? m.valueText).toString().slice(0, 9).padStart(9);
    const unit = (m.unitCanonical ?? m.unitRaw ?? '').slice(0, 9).padEnd(9);
    const ref = m.refKind === 'range'
      ? `${m.refLow}–${m.refHigh}`
      : m.refKind === 'max'
        ? `< ${m.refHigh}`
        : m.refKind === 'min'
          ? `> ${m.refLow}`
          : '—';
    console.log(
      `${name} ${value} ${unit} ${ref.slice(0, 13).padEnd(13)} ${FLAG[m.flag].padEnd(6)} ${m.confidence.toFixed(2)}`,
    );
  }

  console.log(
    `\nстрок ${parsed.stats.lines}, разобрано ${parsed.stats.parsed}, ` +
    `узнано ${parsed.stats.matched}, неизвестных ${parsed.stats.unknown}, ` +
    `пропущено ${parsed.stats.skipped}, неуверенных ${parsed.stats.lowConfidence}`,
  );
  for (const u of parsed.unknown) console.log(`  неизвестный показатель: ${u.nameRaw}`);
  for (const s of parsed.skipped) console.log(`  пропущено (${s.reason}): ${s.line.slice(0, 70)}`);
}

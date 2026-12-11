#!/usr/bin/env node
// Демонстрация ядра: два бланка → зашифрованное хранилище → динамика показателя.
// Запуск: node tools/demo-flow.js
//
// Печатает то, что важно проверить глазами:
//   1) что видно в хранилище (шифротекст, ни одного показателя открытым текстом);
//   2) что видит пользователь (динамика с флагами);
//   3) что весит резервная копия и что она тоже зашифрована.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseBlank } from '../src/blank.js';
import { createVault, exportBackup } from '../src/crypto/vault.js';
import { createStore } from '../src/store/index.js';
import { memoryStorage } from '../src/store/storage.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (name) => fs.readFileSync(path.join(HERE, '..', 'fixtures', name), 'utf8');

const PHRASE = 'демо-фраза-медкарты';

const vault = await createVault(PHRASE); // боевой KDF: scrypt N=16384
const storage = memoryStorage();
const store = createStore(vault, storage);

const profile = await store.createProfile({ label: 'Я' });

await store.addDocument({
  profileId: profile.id,
  measuredAt: '2026-05-20',
  labId: 'lab-b',
  measurements: parseBlank(read('blank-b.txt')).measurements,
});
await store.addDocument({
  profileId: profile.id,
  measuredAt: '2026-11-14',
  labId: 'lab-a',
  measurements: parseBlank(read('blank-a.txt')).measurements,
});

console.log('=== 1. Что лежит в хранилище ===');
const dump = await storage.dump();
const keys = Object.keys(dump);
console.log(`записей: ${keys.length} (${keys.join(', ')})`);
const sample = JSON.stringify(dump[keys.find((k) => k.startsWith('doc:'))]);
console.log(`первая запись документа: ${sample.slice(0, 180)}…`);
console.log(`всего байт шифротекста: ${JSON.stringify(dump).length}`);

console.log('\n=== 2. Что видит пользователь ===');
for (const analyteId of ['hgb', 'glu', 'vitd']) {
  const points = await store.series({ profileId: profile.id, analyteId });
  if (!points.length) continue;
  console.log(`\n${analyteId}:`);
  for (const p of points) {
    const ref = p.refLow != null && p.refHigh != null ? `${p.refLow}–${p.refHigh}` : `до ${p.refHigh}`;
    console.log(
      `  ${p.measuredAt.slice(0, 10)}  ${String(p.value).padStart(6)} ${p.unit.padEnd(8)} ` +
      `референс ${ref.padEnd(10)} ${p.flag}`,
    );
  }
}

console.log('\n=== 3. Резервная копия ===');
const items = await store.exportItems();
const backup = await exportBackup(vault, items);
console.log(`записей в копии: ${items.length}, размер: ${backup.length} байт`);
console.log(`в копии видно слова «гемоглобин»: ${/гемоглобин/i.test(backup) ? 'ДА (ошибка!)' : 'нет'}`);
console.log('открыть копию без парольной фразы нельзя: ключ выводится только из фразы');

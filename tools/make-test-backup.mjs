// Одноразовая утилита: собрать резервную копию для проверки восстановления.
// Создаёт хранилище с фразой, кладёт профиль и документ из фикстуры, пишет JSON.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseBlank } from '../src/blank.js';
import { createVault, exportBackup } from '../src/crypto/vault.js';
import { createStore } from '../src/store/index.js';
import { memoryStorage } from '../src/store/storage.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', '..', 'out', 'test-backup.json');
const PHRASE = 'копия-тест-2026';

// KDF как в браузере: приложение создаёт копии с pbkdf2, значит и тест должен быть таким.
const vault = await createVault(PHRASE, { kdf: { name: 'pbkdf2', iterations: 600000 } });
const store = createStore(vault, memoryStorage());

const profile = await store.createProfile({ label: 'Восстановленный' });
const parsed = parseBlank(fs.readFileSync(path.join(HERE, '..', 'fixtures', 'real-oak-2026-07-06.txt'), 'utf8'));
await store.addDocument({
  profileId: profile.id,
  measuredAt: '2026-07-06',
  labId: 'ВОКБ',
  measurements: parsed.measurements,
});
await store.rememberAlias('Тромбоцитарный индекс', 'pct');

const items = await store.exportItems();
const backup = await exportBackup(vault, items);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, backup, 'utf8');

console.log(`Копия: ${OUT}`);
console.log(`Записей: ${items.length}, фраза: ${PHRASE}`);

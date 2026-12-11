import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildAliasMap, matchByAlias, unknownNames } from '../src/aliases.js';
import { parseBlank } from '../src/blank.js';
import { createVault, openVault } from '../src/crypto/vault.js';
import { createStore } from '../src/store/index.js';
import { memoryStorage } from '../src/store/storage.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, '..', 'fixtures');
const read = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

const KDF = { name: 'scrypt', N: 1024, r: 8, p: 1 };
const PHRASE = 'фраза для теста алиасов';

test('алиас применяется к точному названию', () => {
  const aliases = buildAliasMap([{ name: 'Гемоглобин (HGB)', analyteId: 'hgb' }]);
  const parsed = parseBlank('Гемоглобин (HGB)    145    г/л    130 - 160', { aliases });
  assert.equal(parsed.measurements[0].analyteId, 'hgb');
});

test('без алиаса то же название не узнаётся справочником', () => {
  const parsed = parseBlank('Тромбоцитарный индекс    0,27    %    0,1 - 0,3');
  assert.equal(parsed.measurements[0].analyteId, null);
});

test('алиас не перетягивает соседний показатель', () => {
  const aliases = buildAliasMap([{ name: 'Тромбоцитарный индекс', analyteId: 'pct' }]);
  const parsed = parseBlank(
    'Тромбоцитарный индекс    0,27    %    0,1 - 0,3\nТромбоциты    250    10^9/л    150 - 450',
    { aliases },
  );
  assert.equal(parsed.measurements[0].analyteId, 'pct');
  assert.equal(parsed.measurements[1].analyteId, 'plt');
});

test('неизвестные названия собираются без повторов', () => {
  const parsed = parseBlank('Загадочный показатель    5\nЗагадочный показатель    6\nЕщё один    7');
  const names = unknownNames(parsed);
  assert.equal(names.length, 2);
});

test('алиасы хранятся в шифрованном хранилище и переживают переоткрытие', async () => {
  const vault = await createVault(PHRASE, { kdf: KDF });
  const storage = memoryStorage();
  const store = createStore(vault, storage);

  await store.rememberAlias('Гемоглобин (HGB)', 'hgb');
  await store.rememberAlias('Гемоглобин (HGB)', 'hgb'); // повтор не плодит дубль
  const list = await store.getAliases();
  assert.equal(list.length, 1);

  const dump = JSON.stringify(await storage.dump()).toLowerCase();
  assert.ok(!dump.includes('гемоглобин'), 'название не должно лежать открытым текстом');

  const reopened = await openVault(PHRASE, vault.envelope);
  const store2 = createStore(reopened, storage);
  const list2 = await store2.getAliases();
  assert.equal(list2.length, 1);
  assert.equal(list2[0].analyteId, 'hgb');
});

test('алиасы попадают в резервную копию', async () => {
  const vault = await createVault(PHRASE, { kdf: KDF });
  const store = createStore(vault, memoryStorage());
  await store.rememberAlias('Хитрый показатель', 'crp');
  const items = await store.exportItems();
  assert.ok(items.some((i) => i.key === 'aliases'));
});

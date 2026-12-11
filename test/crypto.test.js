import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createVault,
  decryptJson,
  encryptJson,
  exportBackup,
  importBackup,
  openVault,
} from '../src/crypto/vault.js';

// N=1024 только для тестов: боевой KDF — 16384 и выше (по умолчанию в vault.js).
const KDF = { name: 'scrypt', N: 1024, r: 8, p: 1 };
const PHRASE = 'фраза для теста хранилища';

const vault = await createVault(PHRASE, { kdf: KDF });

test('конверт не содержит фразу и пароля', () => {
  const json = JSON.stringify(vault.envelope);
  assert.ok(!json.includes(PHRASE));
  assert.equal(vault.envelope.v, 1);
  assert.equal(vault.envelope.cipher, 'aes-256-gcm');
  assert.ok(vault.envelope.kdf.salt.length > 10);
});

test('открытие верной фразой', async () => {
  const opened = await openVault(PHRASE, vault.envelope);
  const box = await encryptJson(opened, { hello: 'мир' }, 'doc:1');
  const back = await decryptJson(opened, box, 'doc:1');
  assert.deepEqual(back, { hello: 'мир' });
});

test('короткая фраза не принимается', async () => {
  await assert.rejects(() => createVault('123'), /короче 8 символов/);
});

test('неверная фраза — понятная ошибка', async () => {
  await assert.rejects(() => openVault('другая фраза', vault.envelope), /Неверная парольная фраза/);
});

test('подмена шифротекста ловится', async () => {
  const box = await encryptJson(vault, { value: 145 }, 'doc:2');
  const bytes = Buffer.from(box.ct, 'base64');
  bytes[0] ^= 0xff;
  const broken = { iv: box.iv, ct: bytes.toString('base64') };
  await assert.rejects(() => decryptJson(vault, broken, 'doc:2'), /повреждена или подменена/);
});

test('запись нельзя переставить на место другой', async () => {
  const box = await encryptJson(vault, { value: 145 }, 'doc:3');
  await assert.rejects(() => decryptJson(vault, box, 'doc:4'), /повреждена или подменена/);
});

test('резервная копия: экспорт → импорт на «чистом устройстве»', async () => {
  const items = [
    { key: 'profile:1', value: { id: '1', label: 'Я' } },
    { key: 'doc:1', value: { id: '1', measurements: [{ analyteId: 'hgb', valueNum: 145 }] } },
  ];
  const backup = await exportBackup(vault, items);
  assert.ok(!backup.includes('Гемоглобин'));

  const restored = await importBackup(PHRASE, backup);
  assert.equal(restored.items.length, 2);
  assert.deepEqual(restored.items[0].value, items[0].value);
  assert.deepEqual(restored.items[1].value, items[1].value);
});

test('копия без фразы бесполезна', async () => {
  const backup = await exportBackup(vault, [{ key: 'doc:9', value: { secret: 1 } }]);
  await assert.rejects(() => importBackup('чужая фраза', backup), /Неверная парольная фраза/);
});

test('argon2id без libsodium говорит, что делать', async () => {
  await assert.rejects(
    () => createVault(PHRASE, { kdf: { name: 'argon2id' } }),
    /libsodium|argon2id/i,
  );
});

test('браузерный KDF pbkdf2: конверт открывается тем же ключом', async () => {
  const v = await createVault(PHRASE, { kdf: { name: 'pbkdf2', iterations: 1000 } });
  assert.equal(v.envelope.kdf.name, 'pbkdf2');

  const opened = await openVault(PHRASE, v.envelope);
  const box = await encryptJson(opened, { value: 4.7 }, 'doc:pbkdf2');
  assert.deepEqual(await decryptJson(opened, box, 'doc:pbkdf2'), { value: 4.7 });

  await assert.rejects(() => openVault('не та фраза', v.envelope), /Неверная парольная фраза/);
});

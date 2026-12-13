// Выпуск лицензионных кодов «Медкарты».
//
//   node tools/make-license.mjs init                     — создать пару ключей
//   node tools/make-license.mjs issue lifetime "Ольга"   — код «навсегда»
//   node tools/make-license.mjs issue sub 2027-12-31 "Я" — подписка до даты
//
// Приватный ключ лежит в tools/.license-private.json (в git не попадает).
// Публичный ключ из этого файла вшит в src/license.js: приложение проверяет
// подпись офлайн, без сервера.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PRIVATE_FILE = path.join(HERE, '.license-private.json');
const PUBLIC_FILE = path.join(HERE, '.license-public.json');

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
const unb64url = (text) => Buffer.from(text, 'base64url');

async function init() {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const priv = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');
  const pub = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64');

  fs.writeFileSync(PRIVATE_FILE, JSON.stringify({ privateKeyPkcs8: priv }, null, 2));
  fs.writeFileSync(PUBLIC_FILE, JSON.stringify({ publicKeyRaw: pub }, null, 2));

  console.log('Ключи созданы.');
  console.log('Приватный:', PRIVATE_FILE, '(не публиковать)');
  console.log('Публичный ключ (вставить в src/license.js):');
  console.log(pub);
}

async function issue(type, untilOrName, maybeName) {
  if (!fs.existsSync(PRIVATE_FILE)) {
    console.error('Нет приватного ключа. Сначала: node tools/make-license.mjs init');
    process.exit(2);
  }

  const { privateKeyPkcs8 } = JSON.parse(fs.readFileSync(PRIVATE_FILE, 'utf8'));
  const key = await crypto.subtle.importKey(
    'pkcs8',
    unb64url(privateKeyPkcs8),
    { name: 'Ed25519' },
    false,
    ['sign'],
  );

  const payload = { v: 1, plan: type === 'sub' ? 'subscription' : 'lifetime', issuedAt: new Date().toISOString() };
  if (type === 'sub') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(untilOrName ?? '')) {
      console.error('Для подписки нужна дата окончания: ГГГГ-ММ-ДД');
      process.exit(2);
    }
    payload.until = untilOrName;
    if (maybeName) payload.name = maybeName;
  } else if (untilOrName) {
    payload.name = untilOrName;
  }

  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const signature = await crypto.subtle.sign({ name: 'Ed25519' }, key, bytes);

  const code = `${b64url(bytes)}.${b64url(new Uint8Array(signature))}`;
  console.log('Код лицензии:');
  console.log(code);
  console.log('\nДанные:', JSON.stringify(payload));
}

const [command, arg1, arg2] = process.argv.slice(2);
if (command === 'init') await init();
else if (command === 'issue') await issue(arg1, arg2, process.argv[5]);
else {
  console.log('node tools/make-license.mjs init | issue lifetime "<имя>" | issue sub ГГГГ-ММ-ДД "<имя>"');
  process.exit(2);
}

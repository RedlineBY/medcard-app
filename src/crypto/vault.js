// Хранилище: парольная фраза → ключ → шифротекст. Сервер и диск не видят
// ни названий показателей, ни значений (ТЗ §8).
//
// Что здесь честно, а что нет:
//   • AES-256-GCM и случайные nonce — настоящие, ключ никогда не пишется на диск;
//   • KDF: scrypt (память-жёсткий, встроен в Node). Argon2id — целевой по ТЗ,
//     подключается тем же интерфейсом, когда появится libsodium; подмена KDF
//     меняет только блок `kdf` в конверте, данные перешифровываются при смене фразы;
//   • AAD привязывает запись к её ключу: нельзя переставить шифротекст одной
//     записи на место другой, GCM это поймает.
//
// Формат конверта (JSON):
//   { v:1, kdf:{name,salt,N,r,p}, cipher:'aes-256-gcm', check:{iv,ct} }
// `check` — шифротекст фиксированной строки: по нему отличаем «неверная фраза»
// от «данные повреждены», не трогая сами записи.

const VERSION = 1;
const CIPHER = 'aes-256-gcm';
const CHECK_TEXT = 'medcard-vault-check';
const KDF_DEFAULTS = { name: 'scrypt', N: 16384, r: 8, p: 1, keyLen: 32 };

// base64 без Buffer: один и тот же код живёт в Node (тесты) и в браузере.
const toB64 = (bytes) => {
  const arr = new Uint8Array(bytes);
  if (typeof Buffer !== 'undefined') return Buffer.from(arr).toString('base64');
  let binary = '';
  for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
  return btoa(binary);
};

const fromB64 = (text) => {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(text, 'base64'));
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
};

const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

async function getSubtle() {
  if (globalThis.crypto?.subtle) return globalThis.crypto.subtle;
  const { webcrypto } = await import('node:crypto');
  return webcrypto.subtle;
}

/**
 * Вывод ключа из фразы. Возвращает 32 байта.
 * Argon2id требует libsodium — если его нет, ошибка говорит, что делать,
 * а не молча подменяет KDF на слабый.
 */
export async function deriveKeyBytes(passphrase, saltB64, kdf = KDF_DEFAULTS) {
  if (typeof passphrase !== 'string' || passphrase.length < 8) {
    throw new Error('Парольная фраза короче 8 символов — так нельзя, фраза защищает всю историю');
  }
  const salt = fromB64(saltB64);

  if (kdf.name === 'scrypt') {
    // scrypt есть только в Node. В браузере он недоступен без WASM, и попытка
    // импортировать node:crypto даёт непонятную ошибку CORS — объясняем словами.
    const isNode = typeof process !== 'undefined' && Boolean(process.versions?.node);
    if (!isNode) {
      throw new Error(
        'Эта копия зашифрована KDF scrypt, а в браузере он недоступен. ' +
          'Откройте её в приложении на машине, где создавалась копия, или пересоздайте копию в браузере.',
      );
    }
    const { scrypt } = await import('node:crypto');
    return new Promise((resolve, reject) => {
      scrypt(passphrase, salt, kdf.keyLen ?? 32, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 256 * 1024 * 1024 },
        (err, key) => (err ? reject(err) : resolve(new Uint8Array(key))));
    });
  }

  if (kdf.name === 'argon2id') {
    let sodium;
    try {
      sodium = await import('libsodium-wrappers');
    } catch {
      throw new Error(
        'Argon2id требует libsodium: npm install libsodium-wrappers. ' +
          'До установки используйте scrypt — он тоже память-жёсткий, но не финальный по ТЗ.',
      );
    }
    await sodium.ready;
    return sodium.crypto_pwhash(
      kdf.keyLen ?? 32, passphrase, salt,
      sodium.crypto_pwhash_OPSLIMIT_MODERATE, sodium.crypto_pwhash_MEMLIMIT_MODERATE,
      sodium.crypto_pwhash_ALG_ARGON2ID13,
    );
  }

  // Браузерный путь без зависимостей: WebCrypto умеет PBKDF2-SHA256 нативно.
  // Слабее Argon2id при равном времени, поэтому итераций много (600 000) и это
  // осознанный временный компромисс: конверт помечает KDF, при появлении
  // libsodium данные перешифровываются на Argon2id.
  if (kdf.name === 'pbkdf2') {
    const subtle = await getSubtle();
    const base = await subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt,
        iterations: kdf.iterations ?? 600000,
        hash: kdf.hash ?? 'SHA-256',
      },
      base,
      256,
    );
    return new Uint8Array(bits);
  }

  throw new Error(`неизвестный KDF: ${kdf.name}`);
}

async function importKey(keyBytes) {
  const subtle = await getSubtle();
  return subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function seal(key, text, aad) {
  const subtle = await getSubtle();
  const iv = randomBytes(12);
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) },
    key,
    new TextEncoder().encode(text),
  );
  return { iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}

async function unseal(key, box, aad) {
  const subtle = await getSubtle();
  const plain = await subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(box.iv), additionalData: new TextEncoder().encode(aad) },
    key,
    fromB64(box.ct),
  );
  return new TextDecoder().decode(plain);
}

/** Создать новое хранилище: вернуть конверт (его можно писать на диск) и ключ. */
export async function createVault(passphrase, options = {}) {
  const kdf = { ...KDF_DEFAULTS, ...(options.kdf ?? {}) };
  const salt = toB64(randomBytes(16));
  const keyBytes = await deriveKeyBytes(passphrase, salt, kdf);
  const key = await importKey(keyBytes);
  const check = await seal(key, CHECK_TEXT, 'check');

  return {
    envelope: { v: VERSION, kdf: { ...kdf, salt }, cipher: CIPHER, check },
    key,
    keyBytes,
  };
}

/** Открыть хранилище: неверная фраза — понятная ошибка, а не «данные битые». */
export async function openVault(passphrase, envelope) {
  if (!envelope || envelope.v !== VERSION) throw new Error('Неизвестная версия хранилища');
  if (envelope.cipher !== CIPHER) throw new Error(`Неизвестный шифр: ${envelope.cipher}`);

  const keyBytes = await deriveKeyBytes(passphrase, envelope.kdf.salt, envelope.kdf);
  const key = await importKey(keyBytes);

  let plain;
  try {
    plain = await unseal(key, envelope.check, 'check');
  } catch {
    throw new Error('Неверная парольная фраза');
  }
  if (plain !== CHECK_TEXT) throw new Error('Неверная парольная фраза');

  return { envelope, key, keyBytes };
}

/** Зашифровать значение (объект) под ключом записи. */
export async function encryptJson(vault, value, aad) {
  return seal(vault.key, JSON.stringify(value), aad);
}

/** Расшифровать; ошибка GCM означает подмену или повреждение записи. */
export async function decryptJson(vault, box, aad) {
  try {
    return JSON.parse(await unseal(vault.key, box, aad));
  } catch {
    throw new Error('Запись повреждена или подменена');
  }
}

/**
 * Резервная копия: всё, что нужно для восстановления на чистом устройстве.
 * Сама копия — тоже шифротекст: файл без фразы бесполезен.
 */
export async function exportBackup(vault, items) {
  const entries = [];
  for (const { key, value } of items) {
    entries.push({ key, ...(await encryptJson(vault, value, key)) });
  }
  return JSON.stringify(
    { v: VERSION, createdAt: new Date().toISOString(), envelope: vault.envelope, items: entries },
    null,
    2,
  );
}

/** Восстановление из копии. Ничего не пишется на диск: возвращаем записи в память. */
export async function importBackup(passphrase, backupText) {
  const parsed = JSON.parse(backupText);
  if (parsed.v !== VERSION) throw new Error('Копия от другой версии приложения');

  const vault = await openVault(passphrase, parsed.envelope);
  const items = [];
  for (const entry of parsed.items ?? []) {
    const value = await decryptJson(vault, { iv: entry.iv, ct: entry.ct }, entry.key);
    items.push({ key: entry.key, value });
  }
  return { vault, items };
}

export const VAULT_VERSION = VERSION;

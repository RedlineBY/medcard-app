// Лицензии и ограничения бесплатного плана.
//
// Сервера у приложения нет, поэтому покупка проверяется офлайн: лицензионный код
// подписан Ed25519 приватным ключом владельца, а приложение проверяет подпись
// вшитым публичным ключом. Подделать код без приватного ключа нельзя.
//
// Принцип, который нельзя нарушать: при истечении подписки человек НЕ теряет
// доступ к своим данным. Просмотр, графики и экспорт остаются; ограничено только
// добавление нового сверх лимита и распознавание фото.

/** Публичный ключ (Ed25519, raw, base64). Приватный — только у владельца. */
export const PUBLIC_KEY_B64 = 'M+/FpCak+HlN4WlAo1r6mg2la6NXYAWx3BWrodEEffQ=';

export const FREE_LIMITS = {
  profiles: 1,
  documents: 20,
  ocr: false,
  report: true,
};

export const TRIAL_DAYS = 14;
export const TRIAL_DOCUMENTS = 20;

const B64URL = /^[A-Za-z0-9_-]+$/;

function decodeBase64Url(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  return Uint8Array.from(Buffer.from(padded, 'base64'));
}

/**
 * Проверить код лицензии.
 * @returns {Promise<{valid:boolean, plan:'lifetime'|'subscription'|null, until:string|null,
 *   name:string|null, reason:string}>}
 */
export async function verifyLicense(code, options = {}) {
  const { publicKeyB64 = PUBLIC_KEY_B64, now = new Date() } = options;
  const empty = { valid: false, plan: null, until: null, name: null };

  const raw = String(code ?? '').trim().replace(/\s+/g, '');
  if (!raw) return { ...empty, reason: 'пустой код' };

  const parts = raw.split('.');
  if (parts.length !== 2 || !B64URL.test(parts[0]) || !B64URL.test(parts[1])) {
    return { ...empty, reason: 'код повреждён' };
  }

  let payloadBytes;
  let signature;
  let payload;
  try {
    payloadBytes = decodeBase64Url(parts[0]);
    signature = decodeBase64Url(parts[1]);
    payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return { ...empty, reason: 'код не читается' };
  }

  if (payload?.v !== 1) return { ...empty, reason: 'неизвестная версия кода' };

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return { ...empty, reason: 'нет WebCrypto' };

  let valid = false;
  try {
    const key = await subtle.importKey('raw', decodeBase64Url(publicKeyB64), { name: 'Ed25519' }, false, ['verify']);
    valid = await subtle.verify({ name: 'Ed25519' }, key, signature, payloadBytes);
  } catch {
    return { ...empty, reason: 'не удалось проверить подпись' };
  }

  if (!valid) return { ...empty, reason: 'подпись не совпадает' };

  const plan = payload.plan === 'subscription' ? 'subscription' : 'lifetime';
  const until = plan === 'subscription' ? String(payload.until ?? '') : null;

  if (plan === 'subscription') {
    const end = Date.parse(`${until}T23:59:59Z`);
    if (Number.isNaN(end)) return { ...empty, reason: 'в коде нет срока' };
    if (end < now.getTime()) {
      return { valid: false, plan, until, name: payload.name ?? null, reason: 'срок подписки истёк' };
    }
  }

  return { valid: true, plan, until, name: payload.name ?? null, reason: 'ок' };
}

/** Пробный период: 14 дней или 20 документов, что раньше. */
export function trialState({ startedAt, documentsCount = 0, now = new Date() }) {
  const start = Date.parse(startedAt ?? '');
  if (Number.isNaN(start)) return { active: true, daysLeft: TRIAL_DAYS, docsLeft: TRIAL_DOCUMENTS };

  const daysLeft = Math.max(0, TRIAL_DAYS - Math.floor((now.getTime() - start) / 86_400_000));
  const docsLeft = Math.max(0, TRIAL_DOCUMENTS - documentsCount);
  return { active: daysLeft > 0 && docsLeft > 0, daysLeft, docsLeft };
}

/**
 * Итоговые права пользователя.
 * @returns {{pro:boolean, plan:string, canOcr:boolean, canAddProfile:boolean,
 *   canAddDocument:boolean, reason:string}}
 */
export function entitlements({ license = null, trial = null, profilesCount = 0, documentsCount = 0, beta = false }) {
  // Бета-тест: все функции открыты, лимиты не мешают тестировщикам.
  if (beta) {
    return {
      pro: true,
      plan: 'beta',
      canOcr: true,
      canAddProfile: true,
      canAddDocument: true,
      reason: 'бета-тест: всё открыто',
    };
  }

  const pro = Boolean(license?.valid);

  if (pro) {
    return {
      pro: true,
      plan: license.plan,
      canOcr: true,
      canAddProfile: true,
      canAddDocument: true,
      reason: license.plan === 'subscription' ? `подписка до ${license.until}` : 'куплено навсегда',
    };
  }

  const trialActive = Boolean(trial?.active);
  const limits = trialActive
    ? { profiles: Infinity, documents: Infinity, ocr: true }
    : { profiles: FREE_LIMITS.profiles, documents: FREE_LIMITS.documents, ocr: FREE_LIMITS.ocr };

  return {
    pro: false,
    plan: trialActive ? 'trial' : 'free',
    canOcr: limits.ocr,
    canAddProfile: profilesCount < limits.profiles,
    canAddDocument: documentsCount < limits.documents,
    reason: trialActive
      ? `пробный период: ${trial.daysLeft} дн. и ${trial.docsLeft} док.`
      : 'бесплатный план',
  };
}

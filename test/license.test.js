import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FREE_LIMITS,
  TRIAL_DAYS,
  TRIAL_DOCUMENTS,
  entitlements,
  trialState,
  verifyLicense,
} from '../src/license.js';

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
const unb64url = (text) => Buffer.from(text, 'base64url');

async function makeKeyPair() {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const publicKeyB64 = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64');
  return { pair, publicKeyB64 };
}

async function sign(pair, payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const signature = await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, bytes);
  return `${b64url(bytes)}.${b64url(new Uint8Array(signature))}`;
}

test('пожизненный код проходит проверку', async () => {
  const { pair, publicKeyB64 } = await makeKeyPair();
  const code = await sign(pair, { v: 1, plan: 'lifetime', name: 'Ольга' });
  const result = await verifyLicense(code, { publicKeyB64 });
  assert.equal(result.valid, true);
  assert.equal(result.plan, 'lifetime');
  assert.equal(result.name, 'Ольга');
});

test('подписка действует до срока и истекает после', async () => {
  const { pair, publicKeyB64 } = await makeKeyPair();
  const code = await sign(pair, { v: 1, plan: 'subscription', until: '2027-01-31' });

  const before = await verifyLicense(code, { publicKeyB64, now: new Date('2027-01-01T00:00:00Z') });
  assert.equal(before.valid, true);
  assert.equal(before.until, '2027-01-31');

  const after = await verifyLicense(code, { publicKeyB64, now: new Date('2027-02-01T00:00:00Z') });
  assert.equal(after.valid, false);
  assert.match(after.reason, /истёк/);
});

test('подделанный код не проходит', async () => {
  const { pair, publicKeyB64 } = await makeKeyPair();
  const code = await sign(pair, { v: 1, plan: 'lifetime' });
  const [payload, signature] = code.split('.');
  const forged = JSON.parse(Buffer.from(unb64url(payload)).toString('utf8'));
  forged.plan = 'lifetime';
  forged.name = 'Взлом';
  const tampered = `${b64url(new TextEncoder().encode(JSON.stringify(forged)))}.${signature}`;

  const result = await verifyLicense(tampered, { publicKeyB64 });
  assert.equal(result.valid, false);
  assert.match(result.reason, /подпись/);
});

test('чужой ключ не принимается', async () => {
  const { pair } = await makeKeyPair();
  const other = await makeKeyPair();
  const code = await sign(pair, { v: 1, plan: 'lifetime' });
  const result = await verifyLicense(code, { publicKeyB64: other.publicKeyB64 });
  assert.equal(result.valid, false);
});

test('мусор вместо кода даёт понятную причину', async () => {
  for (const code of ['', 'не код', 'abc.def', 'a.b.c']) {
    const result = await verifyLicense(code);
    assert.equal(result.valid, false);
    assert.ok(result.reason.length > 3);
  }
});

test('пробный период уменьшается по дням и документам', () => {
  const fresh = trialState({ startedAt: '2026-12-01T00:00:00Z', documentsCount: 0, now: new Date('2026-12-02T00:00:00Z') });
  assert.equal(fresh.active, true);
  assert.equal(fresh.daysLeft, TRIAL_DAYS - 1);
  assert.equal(fresh.docsLeft, TRIAL_DOCUMENTS);

  const byDocs = trialState({ startedAt: '2026-12-01T00:00:00Z', documentsCount: 20, now: new Date('2026-12-02T00:00:00Z') });
  assert.equal(byDocs.active, false);

  const byDays = trialState({ startedAt: '2026-11-01T00:00:00Z', documentsCount: 0, now: new Date('2026-12-02T00:00:00Z') });
  assert.equal(byDays.active, false);
});

test('права: пробный период открывает всё, бесплатный — по лимитам', () => {
  const trial = entitlements({
    trial: { active: true, daysLeft: 5, docsLeft: 10 },
    profilesCount: 3,
    documentsCount: 100,
  });
  assert.equal(trial.canOcr, true);
  assert.equal(trial.canAddProfile, true);

  const free = entitlements({ trial: { active: false }, profilesCount: 0, documentsCount: 0 });
  assert.equal(free.canOcr, false);
  assert.equal(free.canAddProfile, true);
  assert.equal(free.canAddDocument, true);

  const full = entitlements({ trial: { active: false }, profilesCount: 1, documentsCount: FREE_LIMITS.documents });
  assert.equal(full.canAddProfile, false);
  assert.equal(full.canAddDocument, false);
  assert.match(full.reason, /бесплатный/);
});

test('покупка снимает лимиты', () => {
  const pro = entitlements({ license: { valid: true, plan: 'lifetime' }, profilesCount: 5, documentsCount: 900 });
  assert.equal(pro.canAddProfile, true);
  assert.equal(pro.canAddDocument, true);
  assert.equal(pro.canOcr, true);
  assert.match(pro.reason, /навсегда/);
});

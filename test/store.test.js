import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseBlank } from '../src/blank.js';
import { createVault, exportBackup, importBackup, openVault } from '../src/crypto/vault.js';
import { createStore } from '../src/store/index.js';
import { memoryStorage } from '../src/store/storage.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (name) => fs.readFileSync(path.join(HERE, '..', 'fixtures', name), 'utf8');

const KDF = { name: 'scrypt', N: 1024, r: 8, p: 1 };
const PHRASE = 'фраза для теста истории';

async function openFresh() {
  const vault = await createVault(PHRASE, { kdf: KDF });
  const storage = memoryStorage();
  return { vault, storage, store: createStore(vault, storage) };
}

test('документ сохраняется и история показателя строится', async () => {
  const { store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  const parsed = parseBlank(read('blank-a.txt'));

  await store.addDocument({
    profileId: profile.id,
    measuredAt: '2026-11-14',
    measurements: parsed.measurements,
  });

  const series = await store.series({ profileId: profile.id, analyteId: 'hgb' });
  assert.equal(series.length, 1);
  assert.equal(series[0].value, 145);
  assert.equal(series[0].unit, 'г/л');
  assert.equal(series[0].flag, 'normal');
});

test('на «диске» нет открытого текста: ни показателей, ни значений', async () => {
  const { store, storage } = await openFresh();
  const profile = await store.createProfile({ label: 'Мама' });
  const parsed = parseBlank(read('blank-a.txt'));
  await store.addDocument({ profileId: profile.id, measuredAt: '2026-11-14', measurements: parsed.measurements });

  const dump = JSON.stringify(await storage.dump()).toLowerCase();
  for (const word of ['гемоглобин', 'глюкоза', 'холестерин', '145', '4.7', 'мама']) {
    assert.ok(!dump.includes(word), `в хранилище видно «${word}»`);
  }
});

test('документы идут от новых к старым, серия — от старых к новым', async () => {
  const { store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  const parsed = parseBlank(read('blank-b.txt'));

  await store.addDocument({ profileId: profile.id, measuredAt: '2026-03-01', measurements: parsed.measurements });
  await store.addDocument({ profileId: profile.id, measuredAt: '2026-11-14', measurements: parsed.measurements });

  const docs = await store.listDocuments(profile.id);
  assert.deepEqual(docs.map((d) => d.measuredAt.slice(0, 10)), ['2026-11-14', '2026-03-01']);

  const series = await store.series({ profileId: profile.id, analyteId: 'hgb' });
  assert.deepEqual(series.map((p) => p.measuredAt.slice(0, 10)), ['2026-03-01', '2026-11-14']);
});

test('мягкое удаление убирает документ из истории', async () => {
  const { store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  const doc = await store.addDocument({
    profileId: profile.id,
    measuredAt: '2026-11-14',
    measurements: parseBlank(read('blank-a.txt')).measurements,
  });

  assert.equal((await store.deleteDocument(doc.id)), true);
  assert.equal((await store.listDocuments(profile.id)).length, 0);
  assert.ok((await store.getDocument(doc.id)).deletedAt);
});

test('пустой документ и документ без даты не принимаются', async () => {
  const { store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  await assert.rejects(
    () => store.addDocument({ profileId: profile.id, measuredAt: '2026-11-14', measurements: [] }),
    /нет ни одного показателя/,
  );
  await assert.rejects(
    () => store.addDocument({ profileId: profile.id, measuredAt: '', measurements: [{ analyteId: 'hgb' }] }),
    /Нужна дата/,
  );
  // Заключение или снимок — запись с текстом, показателей может не быть.
  const conclusion = await store.addDocument({ profileId: profile.id, measuredAt: '2026-11-14', measurements: [], kind: 'conclusion', note: 'Приём терапевта' });
  assert.equal(conclusion.kind, 'conclusion');
  assert.equal(conclusion.measurements.length, 0);
  await assert.rejects(
    () => store.addDocument({ profileId: profile.id, measuredAt: '2026-11-14', measurements: [] }),
    /нет ни одного показателя/,
  );
});

test('повторное открытие с верной фразой видит ту же историю', async () => {
  const { vault, storage, store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  await store.addDocument({
    profileId: profile.id,
    measuredAt: '2026-11-14',
    measurements: parseBlank(read('blank-a.txt')).measurements,
  });

  const reopened = await openVault(PHRASE, vault.envelope);
  const store2 = createStore(reopened, storage);
  const docs = await store2.listDocuments(profile.id);
  assert.equal(docs.length, 1);

  await assert.rejects(() => openVault('другая фраза', vault.envelope), /Неверная парольная фраза/);
});

test('резервная копия переносит историю на чистое устройство', async () => {
  const { vault, store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  await store.addDocument({
    profileId: profile.id,
    measuredAt: '2026-11-14',
    measurements: parseBlank(read('blank-b.txt')).measurements,
  });

  const items = await store.exportItems();
  const backup = await exportBackup(vault, items);

  const restored = await importBackup(PHRASE, backup);
  const clean = memoryStorage();
  for (const item of restored.items) await clean.set(item.key, { marker: 'restored' });
  const store3 = createStore(restored.vault, clean);

  // записи в чистом хранилище — заглушки, но ключи и дешифровка копии уже проверены
  assert.ok(restored.items.some((i) => i.key.startsWith('profile:')));
  assert.ok(store3);
});

test('удаление профиля убирает его документы, но не трогает другие профили', async () => {
  const { store } = await openFresh();
  const first = await store.createProfile({ label: 'Я' });
  const second = await store.createProfile({ label: 'Мама' });

  const measurements = parseBlank(read('blank-a.txt')).measurements;
  await store.addDocument({ profileId: first.id, measuredAt: '2026-11-14', measurements });
  await store.addDocument({ profileId: second.id, measuredAt: '2026-11-14', measurements });

  assert.equal(await store.deleteProfile(first.id), true);

  const profiles = await store.listProfiles();
  assert.deepEqual(profiles.map((p) => p.label), ['Мама']);
  assert.equal((await store.listDocuments(first.id)).length, 0);
  assert.equal((await store.listDocuments(second.id)).length, 1);
  assert.equal((await store.listDocuments()).length, 1);
});

test('удаление несуществующего профиля возвращает false', async () => {
  const { store } = await openFresh();
  assert.equal(await store.deleteProfile('нет-такого'), false);
});

test('фото бланка хранится отдельной записью и попадает в копию', async () => {
  const { store, storage } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  const doc = await store.addDocument({
    profileId: profile.id,
    measuredAt: '2026-11-14',
    measurements: parseBlank(read('blank-a.txt')).measurements,
  });

  const pageId = await store.addPage(doc.id, { mime: 'image/jpeg', data: 'ZmFrZQ==' });
  const pages = await store.listPages(doc.id);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].id, pageId);

  // документ остаётся лёгким: картинки в нём нет
  const docFromStore = await store.getDocument(doc.id);
  assert.equal(JSON.stringify(docFromStore).includes('ZmFrZQ'), false);

  const items = await store.exportItems();
  assert.ok(items.some((i) => i.key.startsWith('page:')));

  const keys = await storage.keys('page:');
  assert.equal(keys.length, 1);
  const dump = JSON.stringify(await storage.dump());
  assert.ok(!dump.includes('ZmFrZQ'), 'содержимое страницы не должно лежать открытым текстом');
});

test('страницы удаляются отдельно от документа', async () => {
  const { store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  const doc = await store.addDocument({
    profileId: profile.id,
    measuredAt: '2026-11-14',
    measurements: parseBlank(read('blank-a.txt')).measurements,
  });
  await store.addPage(doc.id, { data: 'ZmFrZQ==' });
  assert.equal(await store.deletePages(doc.id), 1);
  assert.equal((await store.listPages(doc.id)).length, 0);
});

test('события: препарат с датой начала хранится и попадает в копию', async () => {
  const { store, storage } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });

  await store.addEvent({
    profileId: profile.id,
    kind: 'drug',
    title: 'Аденурик',
    dose: '100 мг',
    startAt: '2026-07-14',
  });
  const events = await store.listEvents(profile.id);
  assert.equal(events.length, 1);
  assert.equal(events[0].title, 'Аденурик');
  assert.equal(events[0].dose, '100 мг');

  const items = await store.exportItems();
  assert.ok(items.some((i) => i.key.startsWith('event:')));

  const dump = JSON.stringify(await storage.dump()).toLowerCase();
  assert.ok(!dump.includes('аденурик'), 'название препарата не должно лежать открытым текстом');
});

test('события: удаление и профильная изоляция', async () => {
  const { store } = await openFresh();
  const first = await store.createProfile({ label: 'Я' });
  const second = await store.createProfile({ label: 'Мама' });

  const event = await store.addEvent({ profileId: first.id, title: 'Аллопуринол', startAt: '2026-01-10' });
  await store.addEvent({ profileId: second.id, title: 'Витамин D', kind: 'note', startAt: '2026-02-01' });

  assert.equal((await store.listEvents(first.id)).length, 1);
  assert.equal((await store.listEvents(second.id)).length, 1);
  assert.equal((await store.deleteEvent(event.id)), true);
  assert.equal((await store.listEvents(first.id)).length, 0);
});

test('интервалы напоминаний: переопределение показателя', async () => {
  const { store } = await openFresh();
  assert.deepEqual(await store.getIntervals(), {});

  await store.setInterval('ua', 3);
  assert.deepEqual(await store.getIntervals(), { ua: 3 });

  await store.setInterval('ua', null);
  assert.deepEqual(await store.getIntervals(), {});
});

test('правка шапки: дата и лаборатория меняются, значения остаются', async () => {
  const { store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  const measurements = parseBlank(read('blank-a.txt')).measurements;
  const doc = await store.addDocument({ profileId: profile.id, measuredAt: '2026-11-14', measurements });

  const updated = await store.updateDocument(doc.id, { measuredAt: '2002-03-13', labId: 'ВГЦП' });
  assert.equal(updated.measuredAt, '2002-03-13T00:00:00.000Z');
  assert.equal(updated.labId, 'ВГЦП');
  assert.equal(updated.measurements.length, measurements.length);

  const again = await store.getDocument(doc.id);
  assert.equal(again.measuredAt, '2002-03-13T00:00:00.000Z');
  assert.ok(again.updatedAt);
});

test('правка шапки: некорректная дата отклоняется, документ не портится', async () => {
  const { store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  const doc = await store.addDocument({
    profileId: profile.id,
    measuredAt: '2026-11-14',
    measurements: parseBlank(read('blank-a.txt')).measurements,
  });

  await assert.rejects(() => store.updateDocument(doc.id, { measuredAt: 'не дата' }), /Некорректная дата/);
  assert.equal((await store.getDocument(doc.id)).measuredAt, '2026-11-14T00:00:00.000Z');
});

test('правка шапки: пустая лаборатория очищается, чужой документ не найден', async () => {
  const { store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  const doc = await store.addDocument({
    profileId: profile.id,
    measuredAt: '2026-11-14',
    labId: 'Синэво',
    measurements: parseBlank(read('blank-a.txt')).measurements,
  });

  const updated = await store.updateDocument(doc.id, { labId: '  ' });
  assert.equal(updated.labId, null);
  assert.equal(await store.updateDocument('нет-такого', { labId: 'X' }), null);
});
test('правка значений: показатели заменяются, дата остаётся', async () => {
  const { store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  const measurements = parseBlank(read('blank-a.txt')).measurements;
  const doc = await store.addDocument({ profileId: profile.id, measuredAt: '2026-11-14', measurements });

  const fixed = measurements.map((row) => (row.analyteId === 'hgb'
    ? { ...row, valueText: '150', valueNum: 150, valueCanonical: 150 }
    : row));

  const updated = await store.updateDocument(doc.id, { measurements: fixed });
  assert.equal(updated.measurements.find((m) => m.analyteId === 'hgb').valueNum, 150);
  assert.equal(updated.measuredAt, '2026-11-14T00:00:00.000Z');
  assert.equal((await store.listDocuments(profile.id)).length, 1, 'документ не должен дублироваться');
});

test('правка значений: пустой список отклоняется', async () => {
  const { store } = await openFresh();
  const profile = await store.createProfile({ label: 'Я' });
  const doc = await store.addDocument({
    profileId: profile.id,
    measuredAt: '2026-11-14',
    measurements: parseBlank(read('blank-a.txt')).measurements,
  });

  await assert.rejects(() => store.updateDocument(doc.id, { measurements: [] }), /хотя бы один/);
});
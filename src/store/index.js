// Шифрованное хранилище истории: профили и документы лежат на «диске»
// только в виде шифротекста, ключ живёт в памяти на время сессии (ТЗ §8).
//
// Ключи записей (`profile:<id>`, `doc:<id>`) — открытые. Это утечка метаданных:
// видно, сколько профилей и документов. ТЗ §8.3 её принимает осознанно
// (размер и количество — не диагноз), но менять местами шифротекст нельзя:
// AAD привязывает запись к её ключу, подмена ловится GCM.

import { decryptJson, encryptJson } from '../crypto/vault.js';

const PROFILE = 'profile:';
const DOC = 'doc:';
const ALIASES = 'aliases';
// Страницы (фото бланков) — отдельными записями: иначе расшифровка документа
// тянула бы мегабайты картинок при каждом открытии истории.
const PAGE = 'page:';
// События профиля: препараты, процедуры, заметки. Нужны, чтобы видеть не только
// «показатель снизился», но и когда начался приём — без интерпретаций.
const EVENT = 'event:';
const VACCINATION = 'vaccination:';
const SOS = 'sos:';
// Настраиваемые интервалы напоминаний: { analyteId: месяцев | null }.
const INTERVALS = 'intervals';

function newId() {
  return globalThis.crypto.randomUUID();
}

function nowIso() {
  return new Date().toISOString();
}

function assertProfileInput({ label }) {
  if (typeof label !== 'string' || label.trim() === '') {
    throw new Error('Профилю нужна подпись: «Я», «Мама» — без имени');
  }
  if (label.length > 40) throw new Error('Подпись профиля слишком длинная');
}

function assertDocumentInput({ profileId, measuredAt, measurements, kind }) {
  if (!profileId) throw new Error('Не указан профиль');
  if (!measuredAt || Number.isNaN(Date.parse(measuredAt))) throw new Error('Нужна дата документа');
  // Показатели обязательны только для анализов: заключение или снимок — это
  // запись с текстом и фото, разбирать в нём нечего.
  if ((kind ?? 'analysis') === 'analysis' && (!Array.isArray(measurements) || !measurements.length)) {
    throw new Error('В документе нет ни одного показателя');
  }
}

/** Ограничивает поля измерения — чтобы в историю не попал мусор из UI. */
function normalizeMeasurement(row) {
  return {
    analyteId: row.analyteId ?? null,
    nameRaw: row.nameRaw ?? '',
    valueText: row.valueText ?? '',
    valueKind: row.valueKind ?? 'unknown',
    valueNum: Number.isFinite(row.valueNum) ? row.valueNum : null,
    unitRaw: row.unitRaw ?? '',
    unitCanonical: row.unitCanonical ?? null,
    valueCanonical: Number.isFinite(row.valueCanonical) ? row.valueCanonical : null,
    refKind: row.refKind ?? 'none',
    refLow: Number.isFinite(row.refLow) ? row.refLow : null,
    refHigh: Number.isFinite(row.refHigh) ? row.refHigh : null,
    refText: row.refText ?? '',
    flag: row.flag ?? 'unknown',
    confidence: Number(row.confidence ?? 0),
    source: row.source ?? 'ocr',
    editedByUser: Boolean(row.editedByUser),
  };
}

/**
 * Открыть хранилище под готовым ключом.
 * @param {{key: CryptoKey, envelope: object}} vault
 * @param {{get:Function,set:Function,delete:Function,keys:Function}} storage
 */
export function createStore(vault, storage) {
  return {
    async createProfile({ label, birthYear = null, sex = null }) {
      assertProfileInput({ label });
      const profile = {
        id: newId(),
        label: label.trim(),
        birthYear: Number.isFinite(birthYear) ? birthYear : null,
        sex: sex === 'm' || sex === 'f' ? sex : null,
        createdAt: nowIso(),
        deletedAt: null,
      };
      await storage.set(PROFILE + profile.id, await encryptJson(vault, profile, PROFILE + profile.id));
      return profile;
    },

    async listProfiles() {
      const out = [];
      for (const key of await storage.keys(PROFILE)) {
        const box = await storage.get(key);
        if (!box) continue;
        const profile = await decryptJson(vault, box, key);
        if (!profile.deletedAt) out.push(profile);
      }
      return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    async addDocument({ profileId, measuredAt, labId = null, note = '', measurements, kind = 'analysis', favorite = false }) {
      assertDocumentInput({ profileId, measuredAt, measurements, kind });
      const document = {
        id: newId(),
        profileId,
        measuredAt: new Date(measuredAt).toISOString(),
        recordedAt: nowIso(),
        labId,
        note,
        kind,
        favorite: Boolean(favorite),
        deletedAt: null,
        measurements: (measurements ?? []).map(normalizeMeasurement),
      };
      await storage.set(DOC + document.id, await encryptJson(vault, document, DOC + document.id));
      return document;
    },

    async getDocument(id) {
      const key = DOC + id;
      const box = await storage.get(key);
      if (!box) return null;
      return decryptJson(vault, box, key);
    },

    async listDocuments(profileId) {
      const docs = [];
      for (const key of await storage.keys(DOC)) {
        const box = await storage.get(key);
        if (!box) continue;
        const doc = await decryptJson(vault, box, key);
        if (doc.deletedAt) continue;
        if (profileId && doc.profileId !== profileId) continue;
        docs.push(doc);
      }
      return docs.sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));
    },

    /** Мягкое удаление: документ пропадает из истории, но ключ и запись остаются. */
    async deleteDocument(id) {
      const doc = await this.getDocument(id);
      if (!doc) return false;
      doc.deletedAt = nowIso();
      await storage.set(DOC + id, await encryptJson(vault, doc, DOC + id));
      // Страницы удаляем совсем: мягкое удаление нужно для медицинских значений,
      // а фото бланка — тяжёлый балласт без смысла после удаления документа.
      await this.deletePages(id);
      return true;
    },

    /**
     * Правка «шапки» документа: дата сдачи, лаборатория, заметка.
     * Значения показателей не трогаем — для них есть экран проверки при вводе.
     * Меняем метку времени, а не данные: так ошибку в дате можно исправить,
     * не вводя все показатели заново.
     */
    async updateDocument(id, patch = {}) {
      const doc = await this.getDocument(id);
      if (!doc) return null;

      if (patch.measuredAt !== undefined) {
        const measuredAt = String(patch.measuredAt);
        if (Number.isNaN(Date.parse(measuredAt))) throw new Error('Некорректная дата сдачи');
        // Тот же формат, что у addDocument: полный ISO, иначе сортировка
        // и сравнение дат начинают зависеть от того, как ввели строку.
        doc.measuredAt = new Date(measuredAt).toISOString();
      }
      if (patch.labId !== undefined) {
        doc.labId = String(patch.labId ?? '').trim() || null;
      }
      if (patch.note !== undefined) {
        doc.note = String(patch.note ?? '').slice(0, 500);
      }
      if (patch.favorite !== undefined) {
        doc.favorite = Boolean(patch.favorite);
      }
      if (Array.isArray(patch.measurements)) {
        if (!patch.measurements.length) throw new Error('В документе должен остаться хотя бы один показатель');
        doc.measurements = patch.measurements;
      }

      doc.updatedAt = nowIso();
      await storage.set(DOC + id, await encryptJson(vault, doc, DOC + id));
      return doc;
    },

    async getProfile(id) {
      const key = PROFILE + id;
      const box = await storage.get(key);
      if (!box) return null;
      return decryptJson(vault, box, key);
    },

    /**
     * Удаление профиля (ТЗ US-8): его документы уходят из истории, остальные
     * профили не затрагиваются. Мягкое, как и с документами: запись остаётся
     * в хранилище, чтобы удаление по ошибке не означало безвозвратную потерю.
     */
    async deleteProfile(id) {
      const profile = await this.getProfile(id);
      if (!profile) return false;

      const docs = await this.listDocuments(id);
      for (const doc of docs) await this.deleteDocument(doc.id);

      profile.deletedAt = nowIso();
      const key = PROFILE + id;
      await storage.set(key, await encryptJson(vault, profile, key));
      return true;
    },

    /** Динамика показателя: значения по датам сдачи, по возрастанию даты. */
    async series({ profileId, analyteId }) {
      const docs = await this.listDocuments(profileId);
      const points = [];
      for (const doc of docs) {
        for (const m of doc.measurements) {
          if (m.analyteId !== analyteId) continue;
          points.push({
            documentId: doc.id,
            measuredAt: doc.measuredAt,
            value: m.valueCanonical ?? m.valueNum,
            valueText: m.valueText,
            valueKind: m.valueKind,
            unit: m.unitCanonical ?? m.unitRaw,
            refLow: m.refLow,
            refHigh: m.refHigh,
            flag: m.flag,
          });
        }
      }
      return points.sort((a, b) => a.measuredAt.localeCompare(b.measuredAt));
    },

    /**
     * Алиасы названий: пользователь один раз указал, что «Гемоглобин (HGB)»
     * из этой лаборатории — это hgb, и приложение запомнило. Шифруются как
     * остальные данные: список названий сам по себе — медицинская информация.
     */
    async getAliases() {
      const box = await storage.get(ALIASES);
      if (!box) return [];
      const data = await decryptJson(vault, box, ALIASES);
      return Array.isArray(data) ? data : [];
    },

    async setAliases(entries) {
      const clean = (Array.isArray(entries) ? entries : [])
        .filter((e) => e && typeof e.name === 'string' && e.name.trim() && typeof e.analyteId === 'string')
        .slice(0, 500);
      await storage.set(ALIASES, await encryptJson(vault, clean, ALIASES));
      return clean;
    },

    async rememberAlias(name, analyteId) {
      if (!name || !analyteId) return this.getAliases();
      const list = await this.getAliases();
      const key = String(name).trim().toLowerCase();
      const next = list.filter((e) => String(e.name).trim().toLowerCase() !== key);
      next.push({ name: String(name).trim(), analyteId, addedAt: nowIso() });
      return this.setAliases(next);
    },

    /**
     * Фото бланка. Храним отдельной записью на страницу: документ остаётся
     * лёгким, а картинка расшифровывается только когда её открыли.
     * @param {string} documentId
     * @param {{mime?: string, data: string}} page — base64 без префикса data:
     */
    async addPage(documentId, { mime = 'image/jpeg', data }) {
      if (!documentId) throw new Error('Нет документа для страницы');
      if (typeof data !== 'string' || !data) throw new Error('Пустая страница');
      const id = newId();
      const key = PAGE + documentId + ':' + id;
      const page = { id, documentId, mime, data, createdAt: nowIso() };
      await storage.set(key, await encryptJson(vault, page, key));
      return id;
    },

    async listPages(documentId) {
      const out = [];
      for (const key of await storage.keys(PAGE + documentId + ':')) {
        const box = await storage.get(key);
        if (!box) continue;
        out.push(await decryptJson(vault, box, key));
      }
      return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    async deletePages(documentId) {
      const keys = await storage.keys(PAGE + documentId + ':');
      for (const key of keys) await storage.delete(key);
      return keys.length;
    },

    // ---------------------------------------------------------------- события

    /**
     * Событие профиля: препарат, процедура или заметка.
     * startAt/endAt — даты, а не моменты: приём препарата меряется днями.
     */
    async getSos(profileId) {
      if (!profileId) return null;
      const key = SOS + profileId;
      const box = await storage.get(key);
      if (!box) return null;
      const record = await decryptJson(vault, box, key);
      return record.deletedAt ? null : record;
    },

    async saveSos(profileId, data = {}) {
      if (!profileId) throw new Error('Нет профиля для SOS-карточки');
      const key = SOS + profileId;
      const record = {
        profileId,
        ...data,
        updatedAt: nowIso(),
        deletedAt: null,
      };
      await storage.set(key, await encryptJson(vault, record, key));
      return record;
    },

    async addEvent({ profileId, kind = 'drug', title, dose = '', startAt, endAt = null, note = '' }) {
      if (!profileId) throw new Error('Нет профиля для события');
      if (typeof title !== 'string' || !title.trim()) throw new Error('У события должно быть название');
      if (!startAt || Number.isNaN(Date.parse(startAt))) throw new Error('Нужна дата начала');

      const event = {
        id: newId(),
        profileId,
        kind: kind === 'note' ? 'note' : 'drug',
        title: title.trim(),
        dose: String(dose ?? '').trim(),
        startAt: new Date(startAt).toISOString(),
        endAt: endAt && !Number.isNaN(Date.parse(endAt)) ? new Date(endAt).toISOString() : null,
        note: String(note ?? '').trim(),
        createdAt: nowIso(),
        deletedAt: null,
      };
      const key = EVENT + event.id;
      await storage.set(key, await encryptJson(vault, event, key));
      return event;
    },

    async listEvents(profileId) {
      const out = [];
      for (const key of await storage.keys(EVENT)) {
        const box = await storage.get(key);
        if (!box) continue;
        const event = await decryptJson(vault, box, key);
        if (event.deletedAt) continue;
        if (profileId && event.profileId !== profileId) continue;
        out.push(event);
      }
      return out.sort((a, b) => a.startAt.localeCompare(b.startAt));
    },

    async addVaccination({ profileId, vaccineId, doneAt, series = '', clinic = '', note = '' }) {
      if (!profileId) throw new Error('Нет профиля для прививки');
      if (!vaccineId) throw new Error('Не указана прививка');
      if (!doneAt || Number.isNaN(Date.parse(doneAt))) throw new Error('Нужна дата прививки');

      const record = {
        id: newId(),
        profileId,
        vaccineId,
        done: true,
        doneAt: new Date(doneAt).toISOString(),
        series: String(series ?? '').trim(),
        clinic: String(clinic ?? '').trim(),
        note: String(note ?? '').trim(),
        createdAt: nowIso(),
        deletedAt: null,
      };
      const key = VACCINATION + record.id;
      await storage.set(key, await encryptJson(vault, record, key));
      return record;
    },

    async listVaccinations(profileId) {
      const out = [];
      for (const key of await storage.keys(VACCINATION)) {
        const box = await storage.get(key);
        if (!box) continue;
        const record = await decryptJson(vault, box, key);
        if (record.deletedAt) continue;
        if (profileId && record.profileId !== profileId) continue;
        out.push(record);
      }
      return out.sort((a, b) => (a.doneAt ?? '').localeCompare(b.doneAt ?? ''));
    },

    async deleteVaccination(id) {
      const key = VACCINATION + id;
      const box = await storage.get(key);
      if (!box) return false;
      const record = await decryptJson(vault, box, key);
      record.deletedAt = nowIso();
      await storage.set(key, await encryptJson(vault, record, key));
      return true;
    },

    async deleteEvent(id) {
      const key = EVENT + id;
      const box = await storage.get(key);
      if (!box) return false;
      const event = await decryptJson(vault, box, key);
      event.deletedAt = nowIso();
      await storage.set(key, await encryptJson(vault, event, key));
      return true;
    },

    // ---------------------------------------------------------------- интервалы

    /** Переопределения интервалов напоминаний: { analyteId: месяцев | null }. */
    async getIntervals() {
      const box = await storage.get(INTERVALS);
      if (!box) return {};
      const data = await decryptJson(vault, box, INTERVALS);
      return data && typeof data === 'object' ? data : {};
    },

    async setInterval(analyteId, months) {
      if (!analyteId) return this.getIntervals();
      const current = await this.getIntervals();
      const next = { ...current };
      if (months == null) delete next[analyteId];
      else next[analyteId] = Number(months); // 0 — «не напоминать»
      await storage.set(INTERVALS, await encryptJson(vault, next, INTERVALS));
      return next;
    },

    /** Все записи для резервной копии: ключ + расшифрованное значение. */
    async exportItems() {
      const items = [];
      const keys = [
        ...(await storage.keys(PROFILE)),
        ...(await storage.keys(DOC)),
        ...(await storage.keys(PAGE)),
        ...(await storage.keys(EVENT)),
      ];
      for (const extra of [ALIASES, INTERVALS]) {
        const box = await storage.get(extra);
        if (box) keys.push(extra);
      }

      for (const key of keys) {
        const box = await storage.get(key);
        if (!box) continue;
        items.push({ key, value: await decryptJson(vault, box, key) });
      }
      return items;
    },
  };
}

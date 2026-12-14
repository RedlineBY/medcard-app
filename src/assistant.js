// «ИИ-помощник» без модели: отвечает на вопросы по уже сохранённым данным.
//
// Принцип тот же, что у расшифровки: только факты из истории — что сдано,
// какие значения, где выход за границы, что изменилось между сдачами, что пора
// пересдать. Никаких диагнозов, причин и рекомендаций по лечению.
//
// Сначала это ядро (проверяется тестами), потом к нему можно подключить
// локальную модель — она будет лишь пересказывать эти же факты.

import { normalizeQuery } from './doc-search.js';

export const ASSISTANT_CHIPS = [
  'Что вне нормы в последнем анализе?',
  'Что изменилось с прошлой сдачи?',
  'Что пора пересдать?',
  'Какие показатели я сдаю чаще всего?',
];

const plural = (n, one, few, many) => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
};

/** Документы-анализы, от новых к старым. */
function analyses(docs) {
  return (docs ?? [])
    .filter((doc) => (doc.kind ?? 'analysis') === 'analysis')
    .slice()
    .sort((a, b) => String(b.measuredAt).localeCompare(String(a.measuredAt)));
}

const fmtDate = (iso) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`;
};

const fmtValue = (m) => (m.valueKind === 'qualitative'
  ? m.valueText
  : String(m.valueCanonical ?? m.valueNum ?? m.value ?? ''));

/** Все показатели документа: [{id, name, value, flag, low, high, unit}] */
function rows(doc) {
  return (doc?.measurements ?? []).map((m) => ({
    id: m.analyteId ?? m.nameRaw,
    name: m.nameRaw || m.analyteId || 'показатель',
    value: fmtValue(m),
    flag: m.flag ?? 'normal',
    low: m.refLow ?? m.low ?? null,
    high: m.refHigh ?? m.high ?? null,
    unit: m.unitRaw ?? m.unit ?? '',
  }));
}

/** «Что вне нормы в последнем анализе?» */
export function answerDeviations(docs) {
  const latest = analyses(docs)[0];
  if (!latest) return 'В истории пока нет анализов. Добавьте первый бланк — и я смогу отвечать.';

  const bad = rows(latest).filter((r) => r.flag === 'high' || r.flag === 'low' || r.flag === 'abnormal');
  const head = `Последний анализ от ${fmtDate(latest.measuredAt)}${latest.labId ? ` (${latest.labId})` : ''}.`;
  if (!bad.length) return `${head} Все ${rows(latest).length} показателей в пределах референса лаборатории.`;

  const list = bad.map((r) => `${r.name} — ${r.value}${r.unit ? ' ' + r.unit : ''} (${r.flag === 'high' ? 'выше нормы' : r.flag === 'low' ? 'ниже нормы' : 'отклонение'})`).join('; ');
  return `${head} Вне нормы: ${bad.length} ${plural(bad.length, 'показатель', 'показателя', 'показателей')} — ${list}.`;
}

/** «Что изменилось с прошлой сдачи?» */
export function answerChanges(docs) {
  const list = analyses(docs);
  if (list.length < 2) return 'Нужны минимум два анализа, чтобы сравнить. Пока в истории — ' + (list.length ? 'один.' : 'ни одного.');

  const [latest, previous] = list;
  const before = new Map(rows(previous).map((r) => [r.id, r]));
  const changes = [];
  const newOnes = [];

  for (const r of rows(latest)) {
    const old = before.get(r.id);
    if (!old) { newOnes.push(r.name); continue; }
    const a = Number(r.value);
    const b = Number(old.value);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) continue;
    const delta = a - b;
    changes.push(`${r.name}: ${old.value} → ${r.value} (${delta > 0 ? '+' : ''}${Number(delta.toFixed(2))})`);
  }

  const head = `Сравнение ${fmtDate(previous.measuredAt)} и ${fmtDate(latest.measuredAt)}.`;
  if (!changes.length && !newOnes.length) return `${head} Значения не менялись.`;

  const parts = [];
  if (changes.length) parts.push(`Изменилось ${changes.length} ${plural(changes.length, 'показатель', 'показателя', 'показателей')}: ${changes.join('; ')}.`);
  if (newOnes.length) parts.push(`Появились впервые: ${newOnes.join(', ')}.`);
  return `${head} ${parts.join(' ')}`;
}

/**
 * «Что пора пересдать?» — по интервалам напоминаний и последним датам.
 * @param {object[]} docs
 * @param {Record<string, number>} intervals — {analyteId: месяцев}
 * @param {Date} [now]
 */
export function answerDue(docs, intervals, now = new Date()) {
  const list = analyses(docs);
  if (!list.length) return 'Пока нечего пересдавать: нет ни одного анализа.';
  if (!intervals || !Object.keys(intervals).length) return 'Интервалы напоминаний не заданы. Откройте показатель и выберите, как часто его сдавать.';

  const lastSeen = new Map();
  for (const doc of list) {
    for (const m of doc.measurements ?? []) {
      const id = m.analyteId;
      if (!id) continue;
      if (!lastSeen.has(id)) lastSeen.set(id, { name: m.nameRaw || id, date: doc.measuredAt });
    }
  }

  const due = [];
  for (const [id, months] of Object.entries(intervals)) {
    if (!months) continue;
    const seen = lastSeen.get(id);
    if (!seen) continue;
    const monthsPassed = (now - new Date(seen.date)) / (1000 * 60 * 60 * 24 * 30.44);
    if (monthsPassed >= months) due.push(`${seen.name} (последний раз ${fmtDate(seen.date)})`);
  }

  if (!due.length) return 'Сейчас пересдавать ничего не пора — все заданные интервалы выдержаны.';
  return `Пора пересдать: ${due.join('; ')}.`;
}

/** «Какие показатели я сдаю чаще всего?» */
export function answerFrequent(docs) {
  const list = analyses(docs);
  const counts = new Map();
  for (const doc of list) {
    for (const m of doc.measurements ?? []) {
      const name = m.nameRaw || m.analyteId;
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  if (!counts.size) return 'Пока нечего считать: нет сохранённых анализов.';

  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return `Чаще всего вы сдаёте: ${top.map(([name, n]) => `${name} — ${n} раз`).join('; ')}.`;
}

/** Поиск конкретного показателя: «а что с мочевой кислотой?» */
export function answerAnalyte(docs, query) {
  const q = normalizeQuery(query);
  if (!q) return null;

  const list = analyses(docs);
  const found = [];
  for (const doc of list) {
    for (const r of rows(doc)) {
      if (normalizeQuery(r.name).includes(q) || q.includes(normalizeQuery(r.name))) {
        found.push({ date: doc.measuredAt, ...r });
        break;
      }
    }
  }
  if (!found.length) return null;

  const history = found.map((r) => `${fmtDate(r.date)} — ${r.value}${r.unit ? ' ' + r.unit : ''}${r.flag === 'high' ? ' (выше нормы)' : r.flag === 'low' ? ' (ниже нормы)' : ''}`).join('; ');
  return `Найдено по запросу «${query}», ${found.length} ${plural(found.length, 'запись', 'записи', 'записей')}: ${history}.`;
}

/**
 * Главная точка входа: по вопросу выбрать ответ.
 * @returns {string}
 */
export function answer(query, { docs = [], intervals = {}, now = new Date() } = {}) {
  const q = normalizeQuery(query);
  if (!q) return 'Спросите что-нибудь про ваши анализы.';

  if (/(вне нормы|отклон|плох|выше нормы|ниже нормы)/.test(q)) return answerDeviations(docs);
  if (/(измени|динамик|сравн|стало|было)/.test(q)) return answerChanges(docs);
  if (/(пересда|пора|напомин|срок)/.test(q)) return answerDue(docs, intervals, now);
  if (/(част|какие показател|список показател)/.test(q)) return answerFrequent(docs);

  const analyte = answerAnalyte(docs, query);
  if (analyte) return analyte;

  return 'Пока не понял вопрос. Попробуйте: «что вне нормы», «что изменилось», «что пора пересдать» или назовите показатель.';
}

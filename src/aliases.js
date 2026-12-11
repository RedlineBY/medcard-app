// Алиасы: «как эта лаборатория называет показатель» → id из справочника.
//
// Зачем: справочник покрывает стандартные названия, но у каждой лаборатории свои
// формулировки, а на рукописных бланках — ещё и варианты OCR. Один раз показав
// пользователю список и получив выбор, приложение запоминает это для себя.
//
// Алиас — это подсказка, а не истина: он применяется только к точному
// нормализованному имени, поэтому не может «перетянуть» соседний показатель.

import { BY_ID } from './analytes.js';
import { normalizeName } from './normalize.js';

/** Собрать карту { нормализованное имя: analyteId } из записей хранилища. */
export function buildAliasMap(entries = []) {
  const map = Object.create(null);
  for (const entry of entries) {
    if (!entry || typeof entry.name !== 'string' || !entry.analyteId) continue;
    if (!BY_ID.has(entry.analyteId)) continue;
    const key = normalizeName(entry.name);
    if (!key) continue;
    map[key] = entry.analyteId;
  }
  return map;
}

/** Найти показатель по алиасу. Возвращает null, если алиаса нет. */
export function matchByAlias(nameRaw, aliasMap) {
  if (!aliasMap) return null;
  const key = normalizeName(nameRaw);
  if (!key) return null;
  const id = aliasMap[key];
  if (!id) return null;
  const analyte = BY_ID.get(id);
  return analyte ? { analyte, score: 1, reason: 'alias' } : null;
}

/** Уникальные нераспознанные названия из результата разбора — для экрана проверки. */
export function unknownNames(parsed) {
  const seen = new Set();
  const out = [];
  for (const item of parsed?.unknown ?? []) {
    const name = String(item.nameRaw ?? '').trim();
    const key = normalizeName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

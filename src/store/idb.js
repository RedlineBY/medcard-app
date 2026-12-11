// Хранилище на IndexedDB: тот же интерфейс, что у memoryStorage.
// Здесь лежит только шифротекст — расшифровка происходит в памяти (ТЗ §8.2).

function openDb(dbName, storeName) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function ask(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function createIdbStorage({ dbName = 'medcard', storeName = 'kv' } = {}) {
  const db = await openDb(dbName, storeName);
  const store = (mode) => db.transaction(storeName, mode).objectStore(storeName);

  return {
    async get(key) {
      const value = await ask(store('readonly').get(key));
      return value ?? null;
    },
    async set(key, value) {
      await ask(store('readwrite').put(value, key));
    },
    async delete(key) {
      await ask(store('readwrite').delete(key));
    },
    async keys(prefix = '') {
      const all = await ask(store('readonly').getAllKeys());
      return all.map(String).filter((k) => k.startsWith(prefix)).sort();
    },
    async clear() {
      await ask(store('readwrite').clear());
    },
    close() {
      db.close();
    },
  };
}

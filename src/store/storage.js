// Хранилище-заглушка для тестов и для «показать на экране до IndexedDB».
// Интерфейс совпадает с тем, что будет у IndexedDB: get/set/delete/keys.
// Здесь лежит только шифротекст — это проверяется тестом, а не обещанием.

export function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));

  return {
    async get(key) {
      if (!map.has(key)) return null;
      return structuredClone(map.get(key));
    },
    async set(key, value) {
      map.set(key, structuredClone(value));
    },
    async delete(key) {
      map.delete(key);
    },
    async keys(prefix = '') {
      return [...map.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
    async dump() {
      return JSON.parse(JSON.stringify(Object.fromEntries(map.entries())));
    },
  };
}

"use strict";

// Keep the most recently fetched public reports in IndexedDB.
export const reportCache = (() => {
  const database = new Promise(resolve => {
    if (!window.indexedDB) {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open("eastside-winter-roads", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("reports", { keyPath: "id" });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  async function readAll() {
    const db = await database;
    if (!db) return [];
    try {
      return await new Promise(resolve => {
        const request = db.transaction("reports", "readonly").objectStore("reports").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve([]);
      });
    } catch {
      return [];
    }
  }

  async function read(id) {
    const db = await database;
    if (!db) return null;
    try {
      return await new Promise(resolve => {
        const request = db.transaction("reports", "readonly").objectStore("reports").get(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function write(records) {
    if (!records.length) return;
    const db = await database;
    if (!db) return;
    try {
      const transaction = db.transaction("reports", "readwrite");
      const store = transaction.objectStore("reports");
      for (const record of records) {
        const request = store.get(record.id);
        request.onsuccess = () => {
          if (!(request.result?.fetchedAt > record.fetchedAt)) store.put(record);
        };
      }
      await new Promise(resolve => {
        transaction.oncomplete = transaction.onerror = transaction.onabort = resolve;
      });
    } catch {
      // A full or disabled cache must never prevent a live map update.
    }
  }

  return { readAll, read, write };
})();

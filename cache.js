"use strict";

// Keep the most recently fetched public reports in IndexedDB.
const reportCache = (() => {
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

  async function write(records) {
    if (!records.length) return;
    const db = await database;
    if (!db) return;
    try {
      const transaction = db.transaction("reports", "readwrite");
      const store = transaction.objectStore("reports");
      for (const record of records) store.put(record);
      await new Promise(resolve => {
        transaction.oncomplete = transaction.onerror = transaction.onabort = resolve;
      });
    } catch {
      // A full or disabled cache must never prevent a live map update.
    }
  }

  return { readAll, write };
})();

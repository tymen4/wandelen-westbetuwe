// Opslag van vondsten op het toestel: de gegevens met een klein plaatje in de ene bak, de foto zelf in de andere.
// Foto's zijn te groot voor localStorage, dus dit gebruikt IndexedDB. Alles blijft op het toestel.

import { cleanFind, cleanFinds } from './finds.js';

const DB = 'wwb2-vondsten';
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      let req;
      try { req = indexedDB.open(DB, 1); } catch (err) { reject(err); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('finds')) db.createObjectStore('finds', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('geblokkeerd'));
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

function run(stores, mode, work) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('afgebroken'));
    work(tx, (value) => { result = value; });
  }));
}

// Alle vondsten, nieuwste eerst, nagekeken. Lukt lezen niet, dan een lege lijst.
export async function listFinds() {
  try {
    const raw = await run(['finds'], 'readonly', (tx, done) => {
      const req = tx.objectStore('finds').getAll();
      req.onsuccess = () => done(req.result);
    });
    return cleanFinds(raw);
  } catch {
    return [];
  }
}

// Bewaart een vondst met zijn foto. Geeft true als het gelukt is.
export async function addFind(meta, blob) {
  const clean = cleanFind(meta);
  if (!clean || !(blob instanceof Blob)) return false;
  try {
    await run(['finds', 'photos'], 'readwrite', (tx) => {
      tx.objectStore('finds').put(clean);
      tx.objectStore('photos').put(blob, clean.id);
    });
    // Vraag het toestel de opslag niet zomaar op te ruimen. Mag geweigerd worden.
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export async function getPhoto(id) {
  try {
    const blob = await run(['photos'], 'readonly', (tx, done) => {
      const req = tx.objectStore('photos').get(id);
      req.onsuccess = () => done(req.result);
    });
    return blob instanceof Blob ? blob : null;
  } catch {
    return null;
  }
}

export async function removeFind(id) {
  try {
    await run(['finds', 'photos'], 'readwrite', (tx) => {
      tx.objectStore('finds').delete(id);
      tx.objectStore('photos').delete(id);
    });
    return true;
  } catch {
    return false;
  }
}

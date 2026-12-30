// Project photo albums.
//
// Photos live in IndexedDB (not the quote storage) because the quote storage
// is tiny — a handful of phone photos would fill it. IndexedDB holds far more.
// Every photo is shrunk before it's saved (a ~1600px version for viewing and a
// ~320px thumbnail for the grid), so each one is a few hundred KB instead of
// several MB, and the grid never has to decode full-size images.

const DB_NAME = "ovt-photos";
const STORE = "photos";
let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("albumId", "albumId", { unique: false });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
    });
  }
  return dbPromise;
}

function done(t) {
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function addPhoto(albumId, full, thumb) {
  const db = await openDb();
  const photo = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    albumId,
    full,
    thumb,
    addedAt: Date.now(),
  };
  const t = db.transaction(STORE, "readwrite");
  t.objectStore(STORE).put(photo);
  await done(t);
  return photo;
}

export async function listPhotos(albumId) {
  const db = await openDb();
  const rows = await new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).index("albumId").getAll(albumId);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return rows.sort((a, b) => a.addedAt - b.addedAt);
}

export async function countPhotos(albumId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).index("albumId").count(albumId);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function deletePhoto(id) {
  const db = await openDb();
  const t = db.transaction(STORE, "readwrite");
  t.objectStore(STORE).delete(id);
  await done(t);
}

export async function deleteAlbum(albumId) {
  const db = await openDb();
  const keys = await new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).index("albumId").getAllKeys(albumId);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  if (keys.length === 0) return;
  const t = db.transaction(STORE, "readwrite");
  keys.forEach((k) => t.objectStore(STORE).delete(k));
  await done(t);
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("unreadable image"));
    };
    img.src = url;
  });
}

function drawScaled(img, maxSide, quality) {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), "image/jpeg", quality);
  });
}

// Returns { full, thumb } blobs for a picked file.
export async function prepareImage(file) {
  const img = await loadImage(file);
  const full = await drawScaled(img, 1600, 0.78);
  const thumb = await drawScaled(img, 320, 0.7);
  return { full, thumb };
}

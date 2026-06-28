const DB_NAME = "llm-api-arena";
const DB_VERSION = 1;
const ARTIFACT_STORE = "artifacts";

let dbPromise = null;

export async function saveImageArtifacts(images = []) {
  return Promise.all((images || []).map(saveImageArtifact));
}

export async function hydrateStateArtifacts(state) {
  const chatMessages = await Promise.all(
    (state.chatMessages || []).map(async (message) => ({
      ...message,
      images: await hydrateImages(message.images || []),
    })),
  );
  return { ...state, chatMessages };
}

async function saveImageArtifact(image) {
  if (!image?.dataUrl) return image;
  const artifactId = image.artifactId || `artifact-${randomId()}`;
  const next = { ...image, artifactId };

  try {
    const db = await openArtifactDb();
    await putRecord(db, {
      id: artifactId,
      kind: "image",
      name: image.name || "image.png",
      type: image.type || "image/png",
      dataUrl: image.dataUrl,
      createdAt: image.createdAt || new Date().toISOString(),
    });
  } catch {
    return image;
  }

  return next;
}

async function hydrateImages(images) {
  return Promise.all(
    (images || []).map(async (image) => {
      if (image.dataUrl || !image.artifactId) return image;
      try {
        const artifact = await loadArtifact(image.artifactId);
        if (!artifact?.dataUrl) return image;
        return {
          ...image,
          name: image.name || artifact.name,
          type: image.type || artifact.type,
          dataUrl: artifact.dataUrl,
          omitted: false,
        };
      } catch {
        return image;
      }
    }),
  );
}

async function loadArtifact(id) {
  const db = await openArtifactDb();
  return getRecord(db, id);
}

function openArtifactDb() {
  if (!globalThis.indexedDB) return Promise.reject(new Error("IndexedDB is unavailable."));
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ARTIFACT_STORE)) {
        db.createObjectStore(ARTIFACT_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Failed to open IndexedDB."));
  });

  return dbPromise;
}

function putRecord(db, record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ARTIFACT_STORE, "readwrite");
    tx.objectStore(ARTIFACT_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Failed to save artifact."));
  });
}

function getRecord(db, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ARTIFACT_STORE, "readonly");
    const request = tx.objectStore(ARTIFACT_STORE).get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Failed to load artifact."));
  });
}

function randomId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

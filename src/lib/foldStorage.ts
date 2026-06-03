/**
 * Local stash for a sealed panel's SECRET — the panel image plus the salt that
 * unlocks its commitment. This is the whole reason the digital fold is honest:
 * during the commit phase the panel body never leaves the artist's device, so
 * there is nothing for a server, an admin, or the next artist to peek at. The
 * only thing published on-chain is the commitment hash (binding + hiding).
 *
 * At reveal time we read the secret back, prove it against the on-chain
 * commitment via reveal_panel, and only THEN upload the image for everyone to
 * unfold. If the device/stash is lost before reveal, the panel can't be opened
 * — that's the real (and thematic) cost of a trustless fold.
 *
 * Backed by IndexedDB because a panel image data-URL easily exceeds the ~5MB
 * localStorage ceiling.
 */

const DB_NAME = "lovebomb-fold";
const STORE = "panel-secrets";
const DB_VERSION = 1;

export interface PanelSecret {
  /** `${bombId}:${index}` — the key. */
  id: string;
  bombId: string;
  index: number;
  /** The full panel image, base64 data-URL. Stays here until reveal. */
  imageDataUrl: string;
  /** SHA-256 of the panel content, hex. Revealed on-chain at reveal time. */
  contentHashHex: string;
  /** The secret 32-byte salt, hex. Released only at reveal. */
  saltHex: string;
  /** When it was sealed (unix ms), for the artist's own reference. */
  sealedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

const keyOf = (bombId: string, index: number) => `${bombId}:${index}`;

/** Stash the secret for a panel the artist just sealed. */
export async function saveSecret(secret: PanelSecret): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(secret);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("save failed"));
    });
  } finally {
    db.close();
  }
}

/** Read back a sealed panel's secret at reveal time. Null if not on this device. */
export async function loadSecret(
  bombId: string,
  index: number
): Promise<PanelSecret | null> {
  const db = await openDb();
  try {
    return await new Promise<PanelSecret | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(keyOf(bombId, index));
      req.onsuccess = () => resolve((req.result as PanelSecret) ?? null);
      req.onerror = () => reject(req.error ?? new Error("load failed"));
    });
  } finally {
    db.close();
  }
}

/** Forget a secret once its panel has been successfully revealed. */
export async function clearSecret(bombId: string, index: number): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(keyOf(bombId, index));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("clear failed"));
    });
  } finally {
    db.close();
  }
}

/** Does this device hold an unrevealed secret for the given panel? */
export async function hasSecret(bombId: string, index: number): Promise<boolean> {
  return (await loadSecret(bombId, index)) !== null;
}

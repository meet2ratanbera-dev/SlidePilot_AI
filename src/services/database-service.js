import { DB_CONFIG } from '../utils/constants.js';
import { createId, getFileExtension, stripFileExtension } from '../utils/helpers.js';

let dbPromise = null;

function openDatabase() {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_CONFIG.NAME, DB_CONFIG.VERSION);

    request.onupgradeneeded = event => {
      const db = request.result;
      const transaction = request.transaction;
      const oldVersion = event.oldVersion;

      // Migrate v1 `files` (keyPath: 'name') to v2+ (keyPath: 'id') without deleting files
      if (oldVersion > 0 && oldVersion < 2 && db.objectStoreNames.contains(DB_CONFIG.STORES.FILES)) {
        const legacyStore = transaction.objectStore(DB_CONFIG.STORES.FILES);
        const migratedRecords = [];
        const cursorReq = legacyStore.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor) {
            const val = cursor.value;
            const now = new Date().toISOString();
            const originalName = val.originalName || val.name || 'Presentation.pptx';
            migratedRecords.push({
              id: val.id || createId(),
              ownerId: val.ownerId || null,
              name: stripFileExtension(val.name || originalName),
              originalName,
              fileType: val.fileType || getFileExtension(originalName) || 'pptx',
              fileSize: val.fileSize || val.blob?.size || 0,
              uploadedAt: val.uploadedAt || now,
              lastOpened: val.lastOpened || now,
              isFavourite: Boolean(val.isFavourite),
              category: val.category || 'General',
              bookmarks: Array.isArray(val.bookmarks) ? val.bookmarks : [],
              blob: val.blob,
              type: val.type || val.blob?.type || '',
              lastModified: val.lastModified || Date.now(),
            });
            cursor.continue();
          } else {
            db.deleteObjectStore(DB_CONFIG.STORES.FILES);
            const newStore = createFilesStore(db);
            for (const rec of migratedRecords) {
              newStore.put(rec);
            }
          }
        };
      } else if (!db.objectStoreNames.contains(DB_CONFIG.STORES.FILES)) {
        createFilesStore(db);
      } else if (oldVersion < 3) {
        const filesStore = transaction.objectStore(DB_CONFIG.STORES.FILES);
        if (!filesStore.indexNames.contains('ownerId')) {
          filesStore.createIndex('ownerId', 'ownerId', { unique: false });
        }
      }

      if (!db.objectStoreNames.contains(DB_CONFIG.STORES.NOTES)) {
        db.createObjectStore(DB_CONFIG.STORES.NOTES, { keyPath: 'presentationId' });
      }
      if (!db.objectStoreNames.contains(DB_CONFIG.STORES.ANALYTICS)) {
        const analyticsStore = db.createObjectStore(DB_CONFIG.STORES.ANALYTICS, { keyPath: 'id' });
        analyticsStore.createIndex('presentationId', 'presentationId', { unique: false });
        analyticsStore.createIndex('startedAt', 'startedAt', { unique: false });
        analyticsStore.createIndex('ownerId', 'ownerId', { unique: false });
      } else if (oldVersion < 3) {
        const analyticsStore = transaction.objectStore(DB_CONFIG.STORES.ANALYTICS);
        if (!analyticsStore.indexNames.contains('ownerId')) {
          analyticsStore.createIndex('ownerId', 'ownerId', { unique: false });
        }
      }
      if (!db.objectStoreNames.contains(DB_CONFIG.STORES.CHATS)) {
        db.createObjectStore(DB_CONFIG.STORES.CHATS, { keyPath: 'presentationId' });
      }
      if (!db.objectStoreNames.contains(DB_CONFIG.STORES.REHEARSALS)) {
        const rehStore = db.createObjectStore(DB_CONFIG.STORES.REHEARSALS, { keyPath: 'id' });
        rehStore.createIndex('ownerId', 'ownerId', { unique: false });
        rehStore.createIndex('startedAt', 'startedAt', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Could not open local IndexedDB storage.'));
    };
  });

  return dbPromise;
}

function createFilesStore(db) {
  const store = db.createObjectStore(DB_CONFIG.STORES.FILES, { keyPath: 'id' });
  store.createIndex('ownerId', 'ownerId', { unique: false });
  store.createIndex('originalName', 'originalName', { unique: false });
  store.createIndex('lastOpened', 'lastOpened', { unique: false });
  store.createIndex('isFavourite', 'isFavourite', { unique: false });
  return store;
}

function runTx(storeName, mode, operation) {
  return openDatabase().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try {
      const req = operation(store, tx);
      if (req && typeof req === 'object' && 'onsuccess' in req) {
        req.onsuccess = () => { result = req.result; };
      }
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || new Error(`IndexedDB error on ${storeName}`));
    tx.onabort = () => reject(tx.error || new Error(`IndexedDB transaction aborted on ${storeName}`));
  }));
}

function scopedKey(ownerId, presentationId) {
  return `${ownerId}::${presentationId}`;
}

export const databaseService = {
  resetConnectionForTests() {
    dbPromise = null;
  },

  async listPresentations(ownerId) {
    if (!ownerId) return [];
    const items = await runTx(DB_CONFIG.STORES.FILES, 'readonly', store => store.getAll());
    return (items || [])
      .filter(item => item.ownerId === ownerId)
      .map(stripBlobSummary);
  },

  async getPresentationRecord(id, ownerId) {
    if (!ownerId || !id) return null;
    const record = await runTx(DB_CONFIG.STORES.FILES, 'readonly', store => store.get(id));
    if (!record || record.ownerId !== ownerId) return null;
    return record;
  },

  async savePresentationRecord(record, ownerId) {
    const resolvedOwner = ownerId || record?.ownerId;
    if (!resolvedOwner) throw new Error('Authenticated user is required to save presentations.');
    const scopedRecord = { ...record, ownerId: resolvedOwner };
    await runTx(DB_CONFIG.STORES.FILES, 'readwrite', store => store.put(scopedRecord));
    return stripBlobSummary(scopedRecord);
  },

  async updatePresentationMetadata(id, patch, ownerId) {
    const existing = await this.getPresentationRecord(id, ownerId);
    if (!existing) throw new Error('Presentation not found.');
    const updated = { ...existing, ...patch, id, ownerId };
    await runTx(DB_CONFIG.STORES.FILES, 'readwrite', store => store.put(updated));
    return stripBlobSummary(updated);
  },

  async deletePresentation(id, ownerId) {
    const existing = await this.getPresentationRecord(id, ownerId);
    if (!existing) throw new Error('Presentation not found.');
    const key = scopedKey(ownerId, id);
    await runTx(DB_CONFIG.STORES.FILES, 'readwrite', store => store.delete(id));
    await runTx(DB_CONFIG.STORES.NOTES, 'readwrite', store => store.delete(key)).catch(() => {});
    await runTx(DB_CONFIG.STORES.CHATS, 'readwrite', store => store.delete(key)).catch(() => {});
  },

  async getSpeakerNotes(presentationId, ownerId) {
    if (!ownerId || !presentationId) return null;
    return runTx(DB_CONFIG.STORES.NOTES, 'readonly', store => store.get(scopedKey(ownerId, presentationId)));
  },

  async saveSpeakerNotes(presentationId, notesBySlide, ownerId) {
    if (!ownerId || !presentationId) throw new Error('Authenticated user is required.');
    return runTx(DB_CONFIG.STORES.NOTES, 'readwrite', store =>
      store.put({
        presentationId: scopedKey(ownerId, presentationId),
        rawPresentationId: presentationId,
        ownerId,
        notesBySlide,
        updatedAt: new Date().toISOString(),
      })
    );
  },

  async getChatHistory(presentationId, ownerId) {
    if (!ownerId || !presentationId) return [];
    const record = await runTx(DB_CONFIG.STORES.CHATS, 'readonly', store => store.get(scopedKey(ownerId, presentationId)));
    return record?.messages || [];
  },

  async saveChatHistory(presentationId, messages, ownerId) {
    if (!ownerId || !presentationId) throw new Error('Authenticated user is required.');
    return runTx(DB_CONFIG.STORES.CHATS, 'readwrite', store =>
      store.put({
        presentationId: scopedKey(ownerId, presentationId),
        rawPresentationId: presentationId,
        ownerId,
        messages,
        updatedAt: new Date().toISOString(),
      })
    );
  },

  async clearChatHistory(presentationId, ownerId) {
    if (!ownerId || !presentationId) return;
    return runTx(DB_CONFIG.STORES.CHATS, 'readwrite', store => store.delete(scopedKey(ownerId, presentationId)));
  },

  async saveAnalyticsSession(session, ownerId) {
    const resolvedOwner = ownerId || session?.ownerId;
    if (!resolvedOwner) throw new Error('Authenticated user is required.');
    return runTx(DB_CONFIG.STORES.ANALYTICS, 'readwrite', store =>
      store.put({ ...session, ownerId: resolvedOwner })
    );
  },

  async listAnalyticsSessions(ownerId) {
    if (!ownerId) return [];
    const sessions = await runTx(DB_CONFIG.STORES.ANALYTICS, 'readonly', store => store.getAll());
    return (sessions || [])
      .filter(s => s.ownerId === ownerId)
      .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  },

  async saveRehearsalSession(session, ownerId) {
    const resolvedOwner = ownerId || session?.ownerId;
    if (!resolvedOwner) throw new Error('Authenticated user is required.');
    return runTx(DB_CONFIG.STORES.REHEARSALS, 'readwrite', store =>
      store.put({ ...session, ownerId: resolvedOwner })
    );
  },

  async listRehearsalSessions(ownerId) {
    if (!ownerId) return [];
    const sessions = await runTx(DB_CONFIG.STORES.REHEARSALS, 'readonly', store => store.getAll());
    return (sessions || [])
      .filter(s => s.ownerId === ownerId)
      .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  },

  async getStorageUsage(ownerId) {
    if (!ownerId) return { deckCount: 0, totalBytes: 0 };
    const items = await this.listPresentations(ownerId);
    return {
      deckCount: items.length,
      totalBytes: items.reduce((acc, item) => acc + (Number(item.fileSize) || 0), 0),
    };
  },

  async exportUserData(ownerId) {
    if (!ownerId) throw new Error('Authenticated user is required.');
    const [files, notesAll, chatsAll, analytics, rehearsals] = await Promise.all([
      runTx(DB_CONFIG.STORES.FILES, 'readonly', s => s.getAll()),
      runTx(DB_CONFIG.STORES.NOTES, 'readonly', s => s.getAll()),
      runTx(DB_CONFIG.STORES.CHATS, 'readonly', s => s.getAll()),
      this.listAnalyticsSessions(ownerId),
      this.listRehearsalSessions(ownerId),
    ]);

    const userFiles = [];
    for (const rec of (files || []).filter(f => f.ownerId === ownerId)) {
      const { blob, ...meta } = rec;
      let base64 = null;
      if (blob && typeof blob.arrayBuffer === 'function') {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        base64 = uint8ToBase64(bytes);
      }
      userFiles.push({ ...meta, blobBase64: base64 });
    }

    return {
      schemaVersion: 3,
      exportedAt: new Date().toISOString(),
      presentations: userFiles,
      speakerNotes: (notesAll || []).filter(n => n.ownerId === ownerId),
      aiChats: (chatsAll || []).filter(c => c.ownerId === ownerId),
      analyticsSessions: analytics,
      rehearsalSessions: rehearsals,
    };
  },

  async importUserData(ownerId, backup) {
    if (!ownerId) throw new Error('Authenticated user is required.');
    if (!backup || typeof backup !== 'object') throw new Error('Invalid backup payload.');
    let importedCount = 0;

    for (const item of backup.presentations || []) {
      const blob = item.blobBase64
        ? new Blob([base64ToUint8(item.blobBase64)], { type: item.type || '' })
        : null;
      const { blobBase64, ...meta } = item;
      await this.savePresentationRecord({ ...meta, ownerId, ...(blob ? { blob } : {}) }, ownerId);
      importedCount += 1;
    }
    for (const note of backup.speakerNotes || []) {
      const rawId = note.rawPresentationId || note.presentationId?.split('::').pop();
      if (rawId) await this.saveSpeakerNotes(rawId, note.notesBySlide || {}, ownerId);
    }
    for (const chat of backup.aiChats || []) {
      const rawId = chat.rawPresentationId || chat.presentationId?.split('::').pop();
      if (rawId) await this.saveChatHistory(rawId, chat.messages || [], ownerId);
    }
    for (const session of backup.analyticsSessions || []) {
      await this.saveAnalyticsSession({ ...session, ownerId }, ownerId);
    }
    for (const reh of backup.rehearsalSessions || []) {
      await this.saveRehearsalSession({ ...reh, ownerId }, ownerId);
    }
    return { importedPresentations: importedCount };
  },

  async clearUserLocalData(ownerId) {
    if (!ownerId) return;
    const [files, notesAll, chatsAll, analytics, rehearsals] = await Promise.all([
      runTx(DB_CONFIG.STORES.FILES, 'readonly', s => s.getAll()),
      runTx(DB_CONFIG.STORES.NOTES, 'readonly', s => s.getAll()),
      runTx(DB_CONFIG.STORES.CHATS, 'readonly', s => s.getAll()),
      this.listAnalyticsSessions(ownerId),
      this.listRehearsalSessions(ownerId),
    ]);

    for (const f of (files || []).filter(x => x.ownerId === ownerId)) {
      await runTx(DB_CONFIG.STORES.FILES, 'readwrite', s => s.delete(f.id));
    }
    for (const n of (notesAll || []).filter(x => x.ownerId === ownerId)) {
      await runTx(DB_CONFIG.STORES.NOTES, 'readwrite', s => s.delete(n.presentationId));
    }
    for (const c of (chatsAll || []).filter(x => x.ownerId === ownerId)) {
      await runTx(DB_CONFIG.STORES.CHATS, 'readwrite', s => s.delete(c.presentationId));
    }
    for (const a of analytics) {
      await runTx(DB_CONFIG.STORES.ANALYTICS, 'readwrite', s => s.delete(a.id));
    }
    for (const r of rehearsals) {
      await runTx(DB_CONFIG.STORES.REHEARSALS, 'readwrite', s => s.delete(r.id));
    }
  },
};

function stripBlobSummary(record) {
  if (!record) return null;
  const { blob, ...meta } = record;
  return {
    ...meta,
    hasLocalBlob: Boolean(blob),
  };
}

function uint8ToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

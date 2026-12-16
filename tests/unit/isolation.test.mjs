import test from 'node:test';
import assert from 'node:assert/strict';
import { databaseService } from '../../src/services/database-service.js';
import { fileManager } from '../../src/modules/file-manager.js';

function createMemoryIndexedDB({ preseedV1 = [] } = {}) {
  const stores = new Map();
  let version = 0;

  if (preseedV1.length) {
    version = 1;
    const rows = new Map();
    for (const item of preseedV1) rows.set(item.name, item);
    stores.set('files', { keyPath: 'name', rows });
  }

  function makeReq(executor) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.({ target: req });
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
      }
    });
    return req;
  }

  const db = {
    objectStoreNames: { contains: name => stores.has(name) },
    createObjectStore(name, opts) {
      const meta = { keyPath: opts.keyPath, rows: new Map() };
      stores.set(name, meta);
      return {
        indexNames: { contains: () => false },
        createIndex: () => {},
        put: val => makeReq(() => {
          meta.rows.set(val[meta.keyPath], val);
          return val[meta.keyPath];
        }),
      };
    },
    deleteObjectStore(name) {
      stores.delete(name);
    },
    transaction(storeName) {
      const storeMeta = stores.get(storeName);
      const tx = { oncomplete: null, onerror: null, onabort: null };
      const storeApi = {
        put: val => makeReq(() => {
          storeMeta.rows.set(val[storeMeta.keyPath], val);
          queueMicrotask(() => tx.oncomplete?.());
          return val[storeMeta.keyPath];
        }),
        get: key => makeReq(() => {
          const val = storeMeta.rows.get(key);
          queueMicrotask(() => tx.oncomplete?.());
          return val;
        }),
        getAll: () => makeReq(() => {
          const val = Array.from(storeMeta.rows.values());
          queueMicrotask(() => tx.oncomplete?.());
          return val;
        }),
        openCursor: () => {
          const entries = Array.from(storeMeta.rows.values());
          let idx = 0;
          const req = { result: null, onsuccess: null, onerror: null };
          function step() {
            if (idx < entries.length) {
              req.result = {
                value: entries[idx++],
                continue: () => queueMicrotask(step),
              };
            } else {
              req.result = null;
            }
            req.onsuccess?.({ target: req });
          }
          queueMicrotask(step);
          return req;
        },
        delete: key => makeReq(() => {
          storeMeta.rows.delete(key);
          queueMicrotask(() => tx.oncomplete?.());
          return undefined;
        }),
      };
      tx.objectStore = () => storeApi;
      return tx;
    },
  };

  return {
    open(_name, targetVersion) {
      const req = { result: db, transaction: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        if (version < targetVersion) {
          req.transaction = { objectStore: name => db.transaction(name).objectStore(name) };
          req.onupgradeneeded?.({ oldVersion: version });
          version = targetVersion;
          setTimeout(() => req.onsuccess?.({ target: req }), 10);
          return;
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

test('presentations, notes, chats, analytics, rehearsals, and backups are isolated per account', async () => {
  databaseService.resetConnectionForTests();
  globalThis.indexedDB = createMemoryIndexedDB();
  const ls = new Map();
  globalThis.localStorage = {
    getItem: k => (ls.has(k) ? ls.get(k) : null),
    setItem: (k, v) => ls.set(k, String(v)),
    removeItem: k => ls.delete(k),
  };

  const userA = 'local-alice@example.com';
  const userB = 'local-bob@example.com';

  const fileA = new File(['dummy pptx'], 'alice-deck.pptx', {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });
  const uploadedA = await fileManager.uploadFile(userA, fileA, { category: 'Business & Pitch' });

  const listA = await fileManager.list(userA);
  const listB = await fileManager.list(userB);
  assert.equal(listA.length, 1);
  assert.equal(listA[0].id, uploadedA.id);
  assert.equal(listB.length, 0);

  // Duplicate filename upload preserves both decks cleanly with distinct UUIDs
  const secondA = await fileManager.uploadFile(userA, fileA, { category: 'Business & Pitch' });
  assert.notEqual(secondA.id, uploadedA.id);
  assert.equal((await fileManager.list(userA)).length, 2);

  // Bookmarks per presentation
  const bms = await fileManager.toggleBookmark(userA, uploadedA.id, 3);
  assert.deepEqual(bms, [3]);

  // User B cannot load, rename, or delete User A's deck
  assert.equal(await fileManager.loadPlayableFile(userB, uploadedA.id), null);
  await assert.rejects(() => fileManager.rename(userB, uploadedA.id, 'Hijacked'), /Presentation not found/);
  await assert.rejects(() => fileManager.remove(userB, uploadedA.id), /Presentation not found/);

  // Notes, AI chat, analytics, and rehearsals are isolated by ownerId
  await databaseService.saveSpeakerNotes(uploadedA.id, { 1: 'Alice secret note' }, userA);
  await databaseService.saveChatHistory(uploadedA.id, [{ role: 'user', content: 'Alice question' }], userA);
  await databaseService.saveAnalyticsSession(
    { id: 'sess-1', presentationName: 'alice-deck', durationSeconds: 120, startedAt: new Date().toISOString() },
    userA
  );
  await databaseService.saveRehearsalSession(
    { id: 'reh-1', presentationName: 'alice-deck', durationSeconds: 90, startedAt: new Date().toISOString() },
    userA
  );

  assert.equal((await databaseService.getSpeakerNotes(uploadedA.id, userA))?.notesBySlide?.[1], 'Alice secret note');
  assert.equal(await databaseService.getSpeakerNotes(uploadedA.id, userB), undefined);
  assert.equal((await databaseService.getChatHistory(uploadedA.id, userB)).length, 0);
  assert.equal((await databaseService.listAnalyticsSessions(userA)).length, 1);
  assert.equal((await databaseService.listAnalyticsSessions(userB)).length, 0);
  assert.equal((await databaseService.listRehearsalSessions(userA)).length, 1);
  assert.equal((await databaseService.listRehearsalSessions(userB)).length, 0);

  // Export & clear local data
  const backup = await databaseService.exportUserData(userA);
  assert.equal(backup.presentations.length, 2);
  assert.equal(backup.rehearsalSessions.length, 1);
  await databaseService.clearUserLocalData(userA);
  assert.equal((await fileManager.list(userA)).length, 0);
  await databaseService.importUserData(userA, backup);
  assert.equal((await fileManager.list(userA)).length, 2);
});

test('IndexedDB v1 to v4 migration preserves existing presentation files without loss', async () => {
  databaseService.resetConnectionForTests();
  const legacyBlob = new Blob(['legacy-pptx-bytes'], { type: 'application/octet-stream' });
  globalThis.indexedDB = createMemoryIndexedDB({
    preseedV1: [
      {
        name: 'Legacy Pitch.pptx',
        ownerId: 'local-legacy@example.com',
        blob: legacyBlob,
      },
    ],
  });

  const migrated = await databaseService.listPresentations('local-legacy@example.com');
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].originalName, 'Legacy Pitch.pptx');
  assert.equal(migrated[0].hasLocalBlob, true);
  assert.ok(migrated[0].id);
});

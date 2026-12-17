import test from 'node:test';
import assert from 'node:assert/strict';
import { databaseService } from '../../src/services/database-service.js';
import { fileManager } from '../../src/modules/file-manager.js';
import { setSupabaseClientOverride } from '../../src/services/supabase-client.js';
import { setStorageMode } from '../../src/services/storage-service.js';

function createMemoryIndexedDB() {
  const stores = new Map();
  let version = 0;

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
      };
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
          setTimeout(() => req.onsuccess?.({ target: req }), 5);
          return;
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

function createMockSupabase() {
  const bucketObjects = new Map();
  const tableRows = new Map();
  let activeUser = { id: 'user-uuid-1111' };

  return {
    setActiveUser(user) {
      activeUser = user;
    },
    auth: {
      async getUser() {
        if (!activeUser) return { data: { user: null }, error: { message: 'JWT expired', status: 401 } };
        return { data: { user: activeUser }, error: null };
      },
    },
    storage: {
      from() {
        return {
          async upload(path, blob) {
            if (!activeUser) return { error: { message: 'Unauthorized', status: 401 } };
            if (!path.startsWith(`${activeUser.id}/`)) {
              return { error: { message: 'new row violates row-level security policy', status: 403 } };
            }
            bucketObjects.set(path, blob);
            return { data: { path }, error: null };
          },
          async download(path) {
            if (!activeUser) return { data: null, error: { message: 'JWT expired', status: 401 } };
            if (!path.startsWith(`${activeUser.id}/`)) {
              return { data: null, error: { message: 'permission denied', status: 403 } };
            }
            const blob = bucketObjects.get(path);
            if (!blob) return { data: null, error: { message: 'Object not found', status: 404 } };
            return { data: blob, error: null };
          },
          async remove(paths) {
            for (const p of paths) bucketObjects.delete(p);
            return { error: null };
          },
        };
      },
    },
    from(table) {
      if (table !== 'presentations') {
        return {
          select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
          upsert: async () => ({ error: null }),
        };
      }
      return {
        async upsert(row) {
          if (!activeUser || row.user_id !== activeUser.id) {
            return { error: { message: 'violates row-level security policy', status: 403 } };
          }
          tableRows.set(row.id, { ...row });
          return { error: null };
        },
        select() {
          const filters = {};
          const chain = {
            eq(k, v) { filters[k] = v; return chain; },
            order() {
              const rows = Array.from(tableRows.values()).filter(r =>
                Object.entries(filters).every(([k, v]) => r[k] === v)
              );
              return Promise.resolve({ data: rows, error: null });
            },
            maybeSingle() {
              const match = Array.from(tableRows.values()).find(r =>
                Object.entries(filters).every(([k, v]) => r[k] === v)
              ) || null;
              return Promise.resolve({ data: match, error: null });
            },
          };
          return chain;
        },
        update(patch) {
          const filters = {};
          const chain = {
            eq(k, v) {
              filters[k] = v;
              if (filters.id && filters.user_id) {
                const existing = tableRows.get(filters.id);
                if (existing && existing.user_id === filters.user_id) {
                  tableRows.set(filters.id, { ...existing, ...patch });
                }
                return Promise.resolve({ error: null });
              }
              return chain;
            },
          };
          return chain;
        },
        delete() {
          const filters = {};
          const chain = {
            eq(k, v) {
              filters[k] = v;
              if (filters.id && filters.user_id) {
                const existing = tableRows.get(filters.id);
                if (existing && existing.user_id === filters.user_id) {
                  tableRows.delete(filters.id);
                }
                return Promise.resolve({ error: null });
              }
              return chain;
            },
          };
          return chain;
        },
      };
    },
  };
}

test('Module 2: Cloud upload on Device A is accessible on fresh Device B and isolated from User B', async () => {
  const ls = new Map();
  globalThis.localStorage = {
    getItem: k => (ls.has(k) ? ls.get(k) : null),
    setItem: (k, v) => ls.set(k, String(v)),
    removeItem: k => ls.delete(k),
  };
  const mockSupabase = createMockSupabase();
  setSupabaseClientOverride(mockSupabase);
  setStorageMode('cloud');

  try {
    // Device A (localhost): upload PPTX in Cloud Mode
    databaseService.resetConnectionForTests();
    globalThis.indexedDB = createMemoryIndexedDB();
    const pptBytes = new File(['PK-pptx-cloud-content'], 'CloudDeck.pptx', {
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    });

    const uploaded = await fileManager.uploadFile('user-uuid-1111', pptBytes, { category: 'Business & Pitch' });
    assert.equal(uploaded.cloudSynced, true);
    assert.ok(uploaded.storagePath.startsWith('user-uuid-1111/'));

    // Device B (Vercel): completely empty fresh IndexedDB!
    databaseService.resetConnectionForTests();
    globalThis.indexedDB = createMemoryIndexedDB();

    const cloudList = await fileManager.list('user-uuid-1111');
    assert.equal(cloudList.length, 1);
    assert.equal(cloudList[0].storageLocation, 'cloud');

    // Loading playable file downloads from Supabase Storage even though Device B IndexedDB was empty
    const playable = await fileManager.loadPlayableFile('user-uuid-1111', uploaded.id);
    assert.ok(playable);
    assert.equal(playable.file.name, 'CloudDeck.pptx');
    assert.equal(await playable.file.text(), 'PK-pptx-cloud-content');

    // Different account (User B) cannot see or load User A's cloud presentation
    mockSupabase.setActiveUser({ id: 'user-uuid-2222' });
    const otherList = await fileManager.list('user-uuid-2222');
    assert.equal(otherList.length, 0);
    const otherPlayable = await fileManager.loadPlayableFile('user-uuid-2222', uploaded.id);
    assert.equal(otherPlayable, null);

    // Expired auth on uncached Device C surfaces clear typed error rather than generic message
    databaseService.resetConnectionForTests();
    globalThis.indexedDB = createMemoryIndexedDB();
    mockSupabase.setActiveUser(null);
    await assert.rejects(
      () => fileManager.loadPlayableFile('user-uuid-1111', uploaded.id),
      /Authentication expired/i
    );
  } finally {
    setSupabaseClientOverride(null);
    setStorageMode('local');
  }
});

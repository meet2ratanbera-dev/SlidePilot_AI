import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabaseService } from '../../src/services/database-service.js';
import { createStorageService } from '../../src/services/storage-service.js';
import { createFileManager } from '../../src/modules/file-manager.js';

function createMemorySupabaseClient() {
  let currentUserId = null;
  const tables = {
    profiles: [],
    presentations: [],
    speaker_notes: [],
    ai_chats: [],
    analytics_sessions: [],
  };
  const storageObjects = new Map();

  function makeQuery(tableName) {
    const filters = [];
    let orderCfg = null;
    let op = 'select';
    let payload = null;
    let conflictKey = null;

    const builder = {
      select() {
        return builder;
      },
      insert(row) {
        op = 'insert';
        payload = row;
        return builder;
      },
      update(patch) {
        op = 'update';
        payload = patch;
        return builder;
      },
      upsert(row, opts = {}) {
        op = 'upsert';
        payload = row;
        conflictKey = opts.onConflict || 'id';
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(col, val) {
        filters.push([col, val]);
        return builder;
      },
      order(col, { ascending = true } = {}) {
        orderCfg = { col, ascending };
        return builder;
      },
      async maybeSingle() {
        const res = await execute();
        if (res.error) return res;
        return { data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data, error: null };
      },
      async single() {
        const res = await execute();
        if (res.error) return res;
        const row = Array.isArray(res.data) ? res.data[0] : res.data;
        return row ? { data: row, error: null } : { data: null, error: new Error('Row not found') };
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      },
    };

    async function execute() {
      const rows = tables[tableName];
      const matchesFilters = row => filters.every(([c, v]) => row[c] === v);

      if (op === 'insert') {
        const next = { ...payload };
        rows.push(next);
        return { data: [next], error: null };
      }

      if (op === 'upsert') {
        const idx = rows.findIndex(r => r[conflictKey] === payload[conflictKey]);
        const next = { ...payload };
        if (idx >= 0) rows[idx] = { ...rows[idx], ...next };
        else rows.push(next);
        return { data: [next], error: null };
      }

      if (op === 'update') {
        const updated = [];
        for (let i = 0; i < rows.length; i++) {
          if (matchesFilters(rows[i])) {
            rows[i] = { ...rows[i], ...payload };
            updated.push(rows[i]);
          }
        }
        return { data: updated, error: null };
      }

      if (op === 'delete') {
        const removed = [];
        for (let i = rows.length - 1; i >= 0; i--) {
          if (matchesFilters(rows[i])) {
            removed.push(rows[i]);
            rows.splice(i, 1);
          }
        }
        return { data: removed, error: null };
      }

      let result = rows.filter(matchesFilters);
      if (orderCfg) {
        result = [...result].sort((a, b) => {
          const av = a[orderCfg.col];
          const bv = b[orderCfg.col];
          return orderCfg.ascending ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
        });
      }
      return { data: result, error: null };
    }

    return builder;
  }

  return {
    storageObjects,
    setUser(userId) {
      currentUserId = userId;
    },
    auth: {
      async getUser() {
        return {
          data: { user: currentUserId ? { id: currentUserId } : null },
          error: null,
        };
      },
    },
    from(tableName) {
      return makeQuery(tableName);
    },
    storage: {
      from() {
        return {
          async upload(path, file) {
            storageObjects.set(path, file);
            return { error: null };
          },
          async download(path) {
            const file = storageObjects.get(path);
            return file ? { data: file, error: null } : { data: null, error: new Error('Not found') };
          },
          async copy(src, dest) {
            const file = storageObjects.get(src);
            if (!file) return { error: new Error('Source not found') };
            storageObjects.set(dest, file);
            return { error: null };
          },
          async remove(paths) {
            for (const p of paths) storageObjects.delete(p);
            return { error: null };
          },
        };
      },
    },
  };
}

test('presentations, storage blobs, notes, chats, and analytics are strictly isolated per Supabase user', async () => {
  const supabase = createMemorySupabaseClient();
  const db = createDatabaseService(() => supabase);
  const storage = createStorageService(() => supabase, () => 'presentations');
  const mgr = createFileManager({ db, storage });

  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';

  // Unauthenticated calls must fail
  supabase.setUser(null);
  await assert.rejects(() => mgr.list(userA), /Authenticated Supabase session is required/);

  // User A uploads a deck -> saved in Supabase Storage & Postgres
  supabase.setUser(userA);
  const fileA = new File(['dummy pptx'], 'alice-deck.pptx', {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });
  const uploadedA = await mgr.uploadFile(userA, fileA, { category: 'Business & Pitch' });
  assert.ok(uploadedA.storagePath.startsWith(`${userA}/${uploadedA.id}/`));
  assert.equal(supabase.storageObjects.has(uploadedA.storagePath), true);

  const listA = await mgr.list(userA);
  assert.equal(listA.length, 1);
  assert.equal(listA[0].id, uploadedA.id);

  // User A saves notes, AI chat, and analytics
  await db.saveSpeakerNotes(uploadedA.id, { 1: 'Alice secret note' }, userA);
  await db.saveChatHistory(uploadedA.id, [{ role: 'user', content: 'Alice question' }], userA);
  await db.saveAnalyticsSession(
    {
      id: '33333333-3333-4333-8333-333333333333',
      presentationId: uploadedA.id,
      presentationName: 'alice-deck',
      durationSeconds: 120,
      startedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
    },
    userA
  );

  // Switch to User B -> sees 0 decks and cannot access User A's data
  supabase.setUser(userB);
  const listB = await mgr.list(userB);
  assert.equal(listB.length, 0);
  assert.equal(await mgr.loadPlayableFile(userB, uploadedA.id), null);
  await assert.rejects(() => mgr.rename(userB, uploadedA.id, 'Hijacked'), /Presentation not found/);
  await assert.rejects(() => mgr.remove(userB, uploadedA.id), /Presentation not found/);
  assert.equal(await db.getSpeakerNotes(uploadedA.id, userB), null);
  assert.equal((await db.getChatHistory(uploadedA.id, userB)).length, 0);
  assert.equal((await db.listAnalyticsSessions(userB)).length, 0);

  // Switch back to User A -> duplicate & remove also manage Supabase Storage objects
  supabase.setUser(userA);
  assert.equal((await db.getSpeakerNotes(uploadedA.id, userA))?.notesBySlide?.[1], 'Alice secret note');
  assert.equal((await db.listAnalyticsSessions(userA)).length, 1);

  const copyA = await mgr.duplicate(userA, uploadedA.id);
  assert.equal(supabase.storageObjects.has(copyA.storagePath), true);
  assert.equal((await mgr.list(userA)).length, 2);

  await mgr.remove(userA, uploadedA.id);
  assert.equal(supabase.storageObjects.has(uploadedA.storagePath), false);
  assert.equal((await mgr.list(userA)).length, 1);
});

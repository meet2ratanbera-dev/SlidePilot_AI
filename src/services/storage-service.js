import { STORAGE_KEYS } from '../utils/constants.js';
import { databaseService } from './database-service.js';
import { getSupabaseBucket, getSupabaseClient, isSupabaseConfigured } from './supabase-client.js';

let lastCloudError = null;

export function getStorageMode() {
  if (typeof localStorage === 'undefined') return 'local';
  const saved = localStorage.getItem(STORAGE_KEYS.STORAGE_MODE);
  if (saved === 'local') return 'local';
  if (saved === 'cloud') return isSupabaseConfigured() ? 'cloud' : 'local';
  return isSupabaseConfigured() ? 'cloud' : 'local';
}

export function setStorageMode(mode) {
  if (mode === 'cloud' && !isSupabaseConfigured()) {
    throw new Error('Cloud mode requires VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.');
  }
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEYS.STORAGE_MODE, mode === 'cloud' ? 'cloud' : 'local');
  }
  return getStorageMode();
}

export function classifyCloudError(err, context = 'cloud') {
  const raw = String(err?.message || err?.error_description || err || 'Unknown cloud error');
  const lower = raw.toLowerCase();
  const status = Number(err?.status || err?.statusCode || 0);

  let code = 'DATABASE_ERROR';
  let message = raw;

  if (
    status === 401 ||
    lower.includes('jwt') ||
    lower.includes('expired') ||
    lower.includes('unauthenticated') ||
    lower.includes('not authenticated') ||
    lower.includes('refresh_token')
  ) {
    code = 'AUTH_EXPIRED';
    message = 'Authentication expired. Please sign in again to access your Cloud presentations.';
  } else if (
    status === 403 ||
    lower.includes('permission') ||
    lower.includes('row-level security') ||
    lower.includes('rls') ||
    lower.includes('policy') ||
    lower.includes('unauthorized')
  ) {
    code = 'STORAGE_PERMISSION_DENIED';
    message = context === 'storage'
      ? 'Storage permission denied. Verify you are signed into the owning account.'
      : 'Database permission denied by security policy.';
  } else if (
    status === 404 ||
    lower.includes('not found') ||
    lower.includes('object not found') ||
    lower.includes('no such')
  ) {
    code = 'FILE_NOT_FOUND';
    message = 'File not found in cloud storage. It may have been deleted or not finished uploading.';
  } else if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('timeout') ||
    lower.includes('fetch') ||
    err?.name === 'TypeError'
  ) {
    code = 'NETWORK_ERROR';
    message = 'Network connection error while contacting cloud storage. Check your internet connection.';
  } else if (context === 'storage') {
    code = 'STORAGE_ERROR';
    message = `Cloud storage error: ${raw}`;
  } else {
    code = 'DATABASE_ERROR';
    message = `Database request failed: ${raw}`;
  }

  const out = new Error(message);
  out.code = code;
  out.cause = err;
  return out;
}

function setLastCloudError(err) {
  lastCloudError = err ? { code: err.code || 'CLOUD_ERROR', message: err.message } : null;
  if (lastCloudError) {
    console.warn('[SlidePilot Cloud]', lastCloudError.code, lastCloudError.message);
  }
}

function mapCloudRowToRecord(row, existingLocal = null) {
  if (!row) return null;
  return {
    id: row.id,
    ownerId: row.user_id || existingLocal?.ownerId || null,
    name: row.name,
    originalName: row.original_name,
    fileType: row.file_type,
    fileSize: Number(row.file_size || 0),
    category: row.category || 'General',
    isFavourite: Boolean(row.is_favourite),
    slideCount: Number(row.slide_count || existingLocal?.slideCount || 0),
    bookmarks: existingLocal?.bookmarks || [],
    uploadedAt: row.uploaded_at,
    lastOpened: row.last_opened,
    storagePath: row.storage_path,
    hasLocalBlob: Boolean(existingLocal?.hasLocalBlob || existingLocal?.blob),
    storageLocation: (existingLocal?.hasLocalBlob || existingLocal?.blob) ? 'synced' : 'cloud',
  };
}

async function getAuthenticatedCloudUser() {
  const supabase = getSupabaseClient();
  if (!supabase) return { supabase: null, user: null, error: null };

  const { data, error } = await supabase.auth.getUser();
  if (error) {
    return { supabase, user: null, error: classifyCloudError(error, 'auth') };
  }
  if (!data?.user) {
    const authErr = new Error('Authentication expired. Please sign in with your Cloud account.');
    authErr.code = 'AUTH_EXPIRED';
    return { supabase, user: null, error: authErr };
  }
  return { supabase, user: data.user, error: null };
}

export const storageService = {
  isCloudAvailable: isSupabaseConfigured,
  getMode: getStorageMode,
  setMode: setStorageMode,
  getBucket: getSupabaseBucket,
  getLastError: () => lastCloudError,
  clearLastError: () => { lastCloudError = null; },

  async listPresentations(ownerId) {
    if (!ownerId) return [];
    setLastCloudError(null);
    const localItems = await databaseService.listPresentations(ownerId);
    if (getStorageMode() !== 'cloud') {
      return localItems.map(item => ({ ...item, storageLocation: 'local' }));
    }

    const { supabase, user, error: authError } = await getAuthenticatedCloudUser();
    if (authError || !user || !supabase) {
      if (authError) setLastCloudError(authError);
      return localItems.map(item => ({ ...item, storageLocation: 'local' }));
    }

    try {
      const { data, error } = await supabase
        .from('presentations')
        .select('id, user_id, name, original_name, file_type, file_size, category, is_favourite, slide_count, storage_path, uploaded_at, last_opened')
        .eq('user_id', user.id)
        .order('last_opened', { ascending: false });

      if (error) {
        setLastCloudError(classifyCloudError(error, 'database'));
        return localItems.map(item => ({ ...item, storageLocation: 'local' }));
      }

      const merged = new Map();
      for (const item of localItems) {
        merged.set(item.id, { ...item, storageLocation: 'local' });
      }
      for (const row of data || []) {
        const existing = merged.get(row.id);
        merged.set(row.id, mapCloudRowToRecord(row, existing));
      }
      return Array.from(merged.values());
    } catch (err) {
      setLastCloudError(classifyCloudError(err, 'database'));
      return localItems.map(item => ({ ...item, storageLocation: 'local' }));
    }
  },

  async getPresentationFromCloud(id) {
    if (!id || getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return null;
    setLastCloudError(null);
    const { supabase, user, error: authError } = await getAuthenticatedCloudUser();
    if (authError || !user || !supabase) {
      if (authError) setLastCloudError(authError);
      return null;
    }

    try {
      const { data, error } = await supabase
        .from('presentations')
        .select('id, user_id, name, original_name, file_type, file_size, category, is_favourite, slide_count, storage_path, uploaded_at, last_opened')
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (error) {
        setLastCloudError(classifyCloudError(error, 'database'));
        return null;
      }
      return mapCloudRowToRecord(data);
    } catch (err) {
      setLastCloudError(classifyCloudError(err, 'database'));
      return null;
    }
  },

  async syncPresentationToCloud(record) {
    if (getStorageMode() !== 'cloud' || !isSupabaseConfigured()) {
      return { synced: false, reason: 'local-mode' };
    }
    setLastCloudError(null);
    const { supabase, user, error: authError } = await getAuthenticatedCloudUser();
    if (authError || !user || !supabase) {
      const err = authError || classifyCloudError(new Error('Not authenticated'), 'auth');
      setLastCloudError(err);
      throw err;
    }

    const storagePath = record.storagePath || `${user.id}/${record.id}/${record.originalName}`;
    try {
      if (record.blob) {
        const { error: uploadError } = await supabase.storage
          .from(getSupabaseBucket())
          .upload(storagePath, record.blob, {
            upsert: true,
            contentType: record.type || 'application/octet-stream',
          });
        if (uploadError) {
          throw classifyCloudError(uploadError, 'storage');
        }
      }

      const { error: dbError } = await supabase.from('presentations').upsert({
        id: record.id,
        user_id: user.id,
        name: record.name,
        original_name: record.originalName,
        file_type: record.fileType,
        file_size: Number(record.fileSize || 0),
        category: record.category || 'General',
        is_favourite: Boolean(record.isFavourite),
        slide_count: Number(record.slideCount || 0),
        storage_path: storagePath,
        uploaded_at: record.uploadedAt,
        last_opened: record.lastOpened,
      });
      if (dbError) {
        throw classifyCloudError(dbError, 'database');
      }

      return { synced: true, storagePath };
    } catch (err) {
      const classified = err?.code ? err : classifyCloudError(err, 'storage');
      setLastCloudError(classified);
      throw classified;
    }
  },

  async syncPresentationMetadataPatch(id, patch = {}) {
    if (!id || getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return { synced: false };
    const { supabase, user } = await getAuthenticatedCloudUser();
    if (!user || !supabase) return { synced: false };

    const dbPatch = {};
    if (patch.name !== undefined) dbPatch.name = patch.name;
    if (patch.category !== undefined) dbPatch.category = patch.category;
    if (patch.isFavourite !== undefined) dbPatch.is_favourite = Boolean(patch.isFavourite);
    if (patch.slideCount !== undefined) dbPatch.slide_count = Number(patch.slideCount || 0);
    if (patch.lastOpened !== undefined) dbPatch.last_opened = patch.lastOpened;
    if (!Object.keys(dbPatch).length) return { synced: true };

    const { error } = await supabase
      .from('presentations')
      .update(dbPatch)
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) {
      setLastCloudError(classifyCloudError(error, 'database'));
      return { synced: false, error: error.message };
    }
    return { synced: true };
  },

  async downloadPresentationBlob(record, ownerId, { strict = false } = {}) {
    if (record?.blob) return record.blob;
    const resolvedOwner = ownerId || record?.ownerId;
    if (resolvedOwner && record?.id) {
      const local = await databaseService.getPresentationRecord(record.id, resolvedOwner);
      if (local?.blob) return local.blob;
    }

    if (!isSupabaseConfigured()) {
      if (strict) {
        const err = new Error('File not found locally and Cloud storage is not configured.');
        err.code = 'FILE_NOT_FOUND';
        throw err;
      }
      return null;
    }

    setLastCloudError(null);
    let storagePath = record?.storagePath;
    let resolvedRecord = record;

    if (!storagePath && record?.id) {
      const cloudMeta = await this.getPresentationFromCloud(record.id);
      if (cloudMeta?.storagePath) {
        storagePath = cloudMeta.storagePath;
        resolvedRecord = { ...cloudMeta, ...record, storagePath };
      }
    }

    if (!storagePath) {
      const metaErr = new Error('File metadata missing (storage path not recorded). Re-upload the presentation in Cloud Mode.');
      metaErr.code = 'METADATA_MISSING';
      setLastCloudError(metaErr);
      if (strict) throw metaErr;
      return null;
    }

    const { supabase, user, error: authError } = await getAuthenticatedCloudUser();
    if (authError || !user || !supabase) {
      const err = authError || classifyCloudError(new Error('Not authenticated'), 'auth');
      setLastCloudError(err);
      if (strict) throw err;
      return null;
    }

    try {
      const { data, error } = await supabase.storage
        .from(getSupabaseBucket())
        .download(storagePath);

      if (error || !data) {
        const classified = classifyCloudError(error || new Error('File not found in cloud storage.'), 'storage');
        setLastCloudError(classified);
        if (strict) throw classified;
        return null;
      }

      if (resolvedOwner) {
        await databaseService.savePresentationRecord({
          ...resolvedRecord,
          ownerId: resolvedOwner,
          storagePath,
          blob: data,
          type: resolvedRecord.type || data.type || '',
          lastModified: resolvedRecord.lastModified || Date.now(),
        }, resolvedOwner).catch(() => {});
      }
      return data;
    } catch (err) {
      const classified = err?.code ? err : classifyCloudError(err, 'storage');
      setLastCloudError(classified);
      if (strict) throw classified;
      return null;
    }
  },

  async deleteFromCloud(record) {
    if (getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return;
    const { supabase, user } = await getAuthenticatedCloudUser();
    if (!user || !supabase) return;
    if (record?.storagePath) {
      await supabase.storage.from(getSupabaseBucket()).remove([record.storagePath]).catch(() => {});
    }
    await supabase.from('presentations').delete().eq('id', record.id).eq('user_id', user.id);
  },

  async getSpeakerNotesFromCloud(presentationId) {
    if (!presentationId || getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return null;
    const { supabase, user } = await getAuthenticatedCloudUser();
    if (!user || !supabase) return null;
    const { data, error } = await supabase
      .from('speaker_notes')
      .select('notes_by_slide, updated_at')
      .eq('presentation_id', presentationId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (error || !data) return null;
    return { notesBySlide: data.notes_by_slide || {}, updatedAt: data.updated_at };
  },

  async syncSpeakerNotesToCloud(presentationId, notesBySlide) {
    if (getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return;
    const { supabase, user } = await getAuthenticatedCloudUser();
    if (!user || !supabase) return;
    await supabase.from('speaker_notes').upsert(
      {
        presentation_id: presentationId,
        user_id: user.id,
        notes_by_slide: notesBySlide || {},
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'presentation_id' }
    ).catch(() => {});
  },

  async getChatHistoryFromCloud(presentationId) {
    if (!presentationId || getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return null;
    const { supabase, user } = await getAuthenticatedCloudUser();
    if (!user || !supabase) return null;
    const { data, error } = await supabase
      .from('ai_chats')
      .select('messages, updated_at')
      .eq('presentation_id', presentationId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (error || !data) return null;
    return Array.isArray(data.messages) ? data.messages : [];
  },

  async syncChatHistoryToCloud(presentationId, messages) {
    if (getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return;
    const { supabase, user } = await getAuthenticatedCloudUser();
    if (!user || !supabase) return;
    await supabase.from('ai_chats').upsert(
      {
        presentation_id: presentationId,
        user_id: user.id,
        messages: Array.isArray(messages) ? messages : [],
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'presentation_id' }
    ).catch(() => {});
  },

  async syncAnalyticsToCloud(session) {
    if (getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return;
    const { supabase, user } = await getAuthenticatedCloudUser();
    if (!user || !supabase) return;
    await supabase.from('analytics_sessions').upsert({
      id: session.id,
      user_id: user.id,
      presentation_id: session.presentationId || null,
      presentation_name: session.presentationName || 'Untitled',
      total_slides: Number(session.totalSlides || 0),
      slides_covered: Number(session.slidesCovered || 0),
      duration_seconds: Number(session.durationSeconds || 0),
      voice_total: Number(session.voiceTotal || 0),
      voice_success: Number(session.voiceSuccess || 0),
      voice_failed: Number(session.voiceFailed || 0),
      slide_durations: session.slideDurations || {},
      navigation_history: session.navigationHistory || [],
      started_at: session.startedAt,
      ended_at: session.endedAt || new Date().toISOString(),
    }).catch(() => {});
  },

  async syncRehearsalToCloud(session) {
    if (getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return;
    const { supabase, user } = await getAuthenticatedCloudUser();
    if (!user || !supabase) return;
    await supabase.from('rehearsal_sessions').upsert({
      id: session.id,
      user_id: user.id,
      presentation_id: session.presentationId || null,
      presentation_name: session.presentationName || 'Untitled',
      total_slides: Number(session.totalSlides || 0),
      slides_practised: Number(session.slidesPractised || 0),
      duration_seconds: Number(session.durationSeconds || 0),
      covered_concepts: session.coveredConcepts || [],
      missing_concepts: session.missingConcepts || [],
      slide_reports: session.slideReports || [],
      ai_suggestions: session.aiSuggestions || null,
      started_at: session.startedAt,
      ended_at: session.endedAt || new Date().toISOString(),
    }).catch(() => {});
  },
};

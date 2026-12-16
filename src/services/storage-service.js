import { STORAGE_KEYS } from '../utils/constants.js';
import { databaseService } from './database-service.js';
import { getSupabaseBucket, getSupabaseClient, isSupabaseConfigured } from './supabase-client.js';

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

export const storageService = {
  isCloudAvailable: isSupabaseConfigured,
  getMode: getStorageMode,
  setMode: setStorageMode,
  getBucket: getSupabaseBucket,

  async listPresentations(ownerId) {
    if (!ownerId) return [];
    const localItems = await databaseService.listPresentations(ownerId);
    if (getStorageMode() !== 'cloud') {
      return localItems.map(item => ({ ...item, storageLocation: 'local' }));
    }

    const supabase = getSupabaseClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData?.user) {
      return localItems.map(item => ({ ...item, storageLocation: 'local' }));
    }

    const { data, error } = await supabase
      .from('presentations')
      .select('id, name, original_name, file_type, file_size, category, is_favourite, slide_count, storage_path, uploaded_at, last_opened')
      .eq('user_id', userData.user.id)
      .order('last_opened', { ascending: false });

    if (error) {
      return localItems.map(item => ({ ...item, storageLocation: 'local' }));
    }

    const merged = new Map();
    for (const item of localItems) {
      merged.set(item.id, { ...item, storageLocation: 'local' });
    }
    for (const row of data || []) {
      const existing = merged.get(row.id);
      merged.set(row.id, {
        id: row.id,
        name: row.name,
        originalName: row.original_name,
        fileType: row.file_type,
        fileSize: Number(row.file_size || 0),
        category: row.category || 'General',
        isFavourite: Boolean(row.is_favourite),
        slideCount: Number(row.slide_count || existing?.slideCount || 0),
        bookmarks: existing?.bookmarks || [],
        uploadedAt: row.uploaded_at,
        lastOpened: row.last_opened,
        storagePath: row.storage_path,
        hasLocalBlob: Boolean(existing?.hasLocalBlob),
        storageLocation: existing?.hasLocalBlob ? 'synced' : 'cloud',
      });
    }
    return Array.from(merged.values());
  },

  async syncPresentationToCloud(record) {
    if (getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return { synced: false, reason: 'local-mode' };
    const supabase = getSupabaseClient();
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    if (!user) return { synced: false, reason: 'unauthenticated' };

    const storagePath = `${user.id}/${record.id}/${record.originalName}`;
    if (record.blob) {
      const { error: uploadError } = await supabase.storage
        .from(getSupabaseBucket())
        .upload(storagePath, record.blob, { upsert: true, contentType: record.type || undefined });
      if (uploadError) throw uploadError;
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
    if (dbError) throw dbError;
    return { synced: true, storagePath };
  },

  async downloadPresentationBlob(record, ownerId) {
    if (record?.blob) return record.blob;
    const local = await databaseService.getPresentationRecord(record.id, ownerId || record.ownerId);
    if (local?.blob) return local.blob;

    if (!isSupabaseConfigured() || !record?.storagePath) return null;
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.storage
      .from(getSupabaseBucket())
      .download(record.storagePath);
    if (error || !data) return null;

    await databaseService.savePresentationRecord({
      ...record,
      blob: data,
      type: data.type || '',
      lastModified: Date.now(),
    }, ownerId || record.ownerId);
    return data;
  },

  async deleteFromCloud(record) {
    if (getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return;
    const supabase = getSupabaseClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData?.user) return;
    if (record?.storagePath) {
      await supabase.storage.from(getSupabaseBucket()).remove([record.storagePath]).catch(() => {});
    }
    await supabase.from('presentations').delete().eq('id', record.id).eq('user_id', userData.user.id);
  },

  async syncSpeakerNotesToCloud(presentationId, notesBySlide) {
    if (getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return;
    const supabase = getSupabaseClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData?.user) return;
    await supabase.from('speaker_notes').upsert(
      {
        presentation_id: presentationId,
        user_id: userData.user.id,
        notes_by_slide: notesBySlide || {},
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'presentation_id' }
    ).catch(() => {});
  },

  async syncChatHistoryToCloud(presentationId, messages) {
    if (getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return;
    const supabase = getSupabaseClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData?.user) return;
    await supabase.from('ai_chats').upsert(
      {
        presentation_id: presentationId,
        user_id: userData.user.id,
        messages: Array.isArray(messages) ? messages : [],
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'presentation_id' }
    ).catch(() => {});
  },

  async syncAnalyticsToCloud(session) {
    if (getStorageMode() !== 'cloud' || !isSupabaseConfigured()) return;
    const supabase = getSupabaseClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData?.user) return;
    await supabase.from('analytics_sessions').upsert({
      id: session.id,
      user_id: userData.user.id,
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
    const supabase = getSupabaseClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData?.user) return;
    await supabase.from('rehearsal_sessions').upsert({
      id: session.id,
      user_id: userData.user.id,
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

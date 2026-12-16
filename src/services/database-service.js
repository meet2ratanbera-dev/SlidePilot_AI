import { requireSupabaseClient } from './supabase-client.js';

const PRESENTATION_COLUMNS =
  'id, user_id, name, original_name, file_type, file_size, category, is_favourite, slide_count, storage_path, uploaded_at, last_opened';

function mapPresentationRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    ownerId: row.user_id,
    name: row.name,
    originalName: row.original_name,
    fileType: row.file_type,
    fileSize: Number(row.file_size || 0),
    category: row.category || 'General',
    isFavourite: Boolean(row.is_favourite),
    slideCount: Number(row.slide_count || 0),
    storagePath: row.storage_path,
    uploadedAt: row.uploaded_at,
    lastOpened: row.last_opened,
    storageLocation: 'supabase',
  };
}

function mapAnalyticsRow(row) {
  if (!row) return null;
  const totalSlides = Number(row.total_slides || 0);
  const slidesCovered = Number(row.slides_covered || 0);
  const durationSeconds = Number(row.duration_seconds || 0);
  const voiceTotal = Number(row.voice_total || 0);
  const voiceSuccess = Number(row.voice_success || 0);
  const voiceFailed = Number.isFinite(row.voice_failed)
    ? Number(row.voice_failed)
    : Math.max(0, voiceTotal - voiceSuccess);

  return {
    id: row.id,
    ownerId: row.user_id,
    presentationId: row.presentation_id,
    presentationName: row.presentation_name,
    totalSlides,
    slidesCovered,
    durationSeconds,
    averageSlideSeconds: slidesCovered > 0 ? Math.round(durationSeconds / slidesCovered) : durationSeconds,
    slideDurations: row.slide_durations || {},
    navigationHistory: Array.isArray(row.navigation_history) ? row.navigation_history : [],
    voiceTotal,
    voiceSuccess,
    voiceFailed,
    startedAt: row.started_at,
    endedAt: row.ended_at,
  };
}

async function requireAuthenticatedUser(supabase, ownerId) {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) {
    throw new Error('Authenticated Supabase session is required.');
  }
  if (ownerId && data.user.id !== ownerId) {
    throw new Error('Presentation not found.');
  }
  return data.user;
}

export function createDatabaseService(getClient = requireSupabaseClient) {
  return {
    async getProfile(ownerId) {
      if (!ownerId) return null;
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, avatar_url, preferred_voice_lang, created_at, updated_at')
        .eq('id', user.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },

    async updateProfile(ownerId, patch = {}) {
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const payload = {
        id: user.id,
        updated_at: new Date().toISOString(),
      };
      if (patch.fullName !== undefined) payload.full_name = patch.fullName;
      if (patch.avatarUrl !== undefined) payload.avatar_url = patch.avatarUrl;
      if (patch.preferredVoiceLang !== undefined) payload.preferred_voice_lang = patch.preferredVoiceLang;

      const { data, error } = await supabase
        .from('profiles')
        .upsert(payload)
        .select('id, full_name, avatar_url, preferred_voice_lang, created_at, updated_at')
        .single();
      if (error) throw error;
      return data;
    },

    async listPresentations(ownerId) {
      if (!ownerId) return [];
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const { data, error } = await supabase
        .from('presentations')
        .select(PRESENTATION_COLUMNS)
        .eq('user_id', user.id)
        .order('last_opened', { ascending: false });
      if (error) throw error;
      return (data || []).map(mapPresentationRow);
    },

    async getPresentationRecord(id, ownerId) {
      if (!ownerId || !id) return null;
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const { data, error } = await supabase
        .from('presentations')
        .select(PRESENTATION_COLUMNS)
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle();
      if (error) throw error;
      return mapPresentationRow(data);
    },

    async createPresentationRecord(record, ownerId) {
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId || record?.ownerId);
      const row = {
        id: record.id,
        user_id: user.id,
        name: record.name,
        original_name: record.originalName,
        file_type: record.fileType,
        file_size: Number(record.fileSize || 0),
        category: record.category || 'General',
        is_favourite: Boolean(record.isFavourite),
        slide_count: Number(record.slideCount || 0),
        storage_path: record.storagePath,
        uploaded_at: record.uploadedAt || new Date().toISOString(),
        last_opened: record.lastOpened || new Date().toISOString(),
      };
      const { data, error } = await supabase
        .from('presentations')
        .insert(row)
        .select(PRESENTATION_COLUMNS)
        .single();
      if (error) throw error;
      return mapPresentationRow(data);
    },

    async updatePresentationMetadata(id, patch, ownerId) {
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const dbPatch = {};
      if (patch.name !== undefined) dbPatch.name = patch.name;
      if (patch.originalName !== undefined) dbPatch.original_name = patch.originalName;
      if (patch.category !== undefined) dbPatch.category = patch.category;
      if (patch.isFavourite !== undefined) dbPatch.is_favourite = Boolean(patch.isFavourite);
      if (patch.slideCount !== undefined) dbPatch.slide_count = Number(patch.slideCount || 0);
      if (patch.lastOpened !== undefined) dbPatch.last_opened = patch.lastOpened;
      if (patch.storagePath !== undefined) dbPatch.storage_path = patch.storagePath;

      const { data, error } = await supabase
        .from('presentations')
        .update(dbPatch)
        .eq('id', id)
        .eq('user_id', user.id)
        .select(PRESENTATION_COLUMNS)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Presentation not found.');
      return mapPresentationRow(data);
    },

    async deletePresentation(id, ownerId) {
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const { data, error } = await supabase
        .from('presentations')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id)
        .select('id, storage_path')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Presentation not found.');
      return { id: data.id, storagePath: data.storage_path };
    },

    async getSpeakerNotes(presentationId, ownerId) {
      if (!ownerId || !presentationId) return null;
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const { data, error } = await supabase
        .from('speaker_notes')
        .select('presentation_id, notes_by_slide, updated_at')
        .eq('presentation_id', presentationId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return {
        presentationId: data.presentation_id,
        notesBySlide: data.notes_by_slide || {},
        updatedAt: data.updated_at,
      };
    },

    async saveSpeakerNotes(presentationId, notesBySlide, ownerId) {
      if (!ownerId || !presentationId) throw new Error('Authenticated user is required.');
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const { data, error } = await supabase
        .from('speaker_notes')
        .upsert(
          {
            presentation_id: presentationId,
            user_id: user.id,
            notes_by_slide: notesBySlide || {},
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'presentation_id' }
        )
        .select('presentation_id, notes_by_slide, updated_at')
        .single();
      if (error) throw error;
      return {
        presentationId: data.presentation_id,
        notesBySlide: data.notes_by_slide || {},
        updatedAt: data.updated_at,
      };
    },

    async getChatHistory(presentationId, ownerId) {
      if (!ownerId || !presentationId) return [];
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const { data, error } = await supabase
        .from('ai_chats')
        .select('messages')
        .eq('presentation_id', presentationId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (error) throw error;
      return Array.isArray(data?.messages) ? data.messages : [];
    },

    async saveChatHistory(presentationId, messages, ownerId) {
      if (!ownerId || !presentationId) throw new Error('Authenticated user is required.');
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const { error } = await supabase
        .from('ai_chats')
        .upsert(
          {
            presentation_id: presentationId,
            user_id: user.id,
            messages: Array.isArray(messages) ? messages : [],
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'presentation_id' }
        );
      if (error) throw error;
    },

    async clearChatHistory(presentationId, ownerId) {
      if (!ownerId || !presentationId) return;
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const { error } = await supabase
        .from('ai_chats')
        .delete()
        .eq('presentation_id', presentationId)
        .eq('user_id', user.id);
      if (error) throw error;
    },

    async saveAnalyticsSession(session, ownerId) {
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId || session?.ownerId);
      const row = {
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
        navigation_history: Array.isArray(session.navigationHistory) ? session.navigationHistory : [],
        started_at: session.startedAt,
        ended_at: session.endedAt || new Date().toISOString(),
      };
      const { data, error } = await supabase
        .from('analytics_sessions')
        .insert(row)
        .select('*')
        .single();
      if (error) throw error;
      return mapAnalyticsRow(data);
    },

    async listAnalyticsSessions(ownerId) {
      if (!ownerId) return [];
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const { data, error } = await supabase
        .from('analytics_sessions')
        .select('*')
        .eq('user_id', user.id)
        .order('started_at', { ascending: false });
      if (error) throw error;
      return (data || []).map(mapAnalyticsRow);
    },
  };
}

export const databaseService = createDatabaseService();

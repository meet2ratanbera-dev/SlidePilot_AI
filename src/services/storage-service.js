import { getSupabaseBucket, isSupabaseConfigured, requireSupabaseClient } from './supabase-client.js';

function sanitizeStorageFileName(fileName) {
  return String(fileName || 'presentation.pptx')
    .replace(/[/\\]+/g, '_')
    .replace(/[^\w.\-() ]+/g, '_')
    .trim() || 'presentation.pptx';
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

export function createStorageService(
  getClient = requireSupabaseClient,
  bucketName = getSupabaseBucket
) {
  return {
    isConfigured: isSupabaseConfigured,
    getBucket: bucketName,

    buildStoragePath(userId, presentationId, fileName) {
      return `${userId}/${presentationId}/${sanitizeStorageFileName(fileName)}`;
    },

    async uploadPresentationFile(ownerId, presentationId, file) {
      const supabase = getClient();
      const user = await requireAuthenticatedUser(supabase, ownerId);
      const storagePath = this.buildStoragePath(user.id, presentationId, file.name);
      const { error } = await supabase.storage
        .from(bucketName())
        .upload(storagePath, file, {
          upsert: true,
          contentType: file.type || undefined,
        });
      if (error) throw error;
      return storagePath;
    },

    async downloadPresentationBlob(record, ownerId) {
      if (!record?.storagePath) return null;
      const supabase = getClient();
      await requireAuthenticatedUser(supabase, ownerId || record.ownerId);
      const { data, error } = await supabase.storage
        .from(bucketName())
        .download(record.storagePath);
      if (error) throw error;
      return data || null;
    },

    async copyPresentationFile(ownerId, sourcePath, targetPath) {
      if (!sourcePath || !targetPath) throw new Error('Source and target storage paths are required.');
      const supabase = getClient();
      await requireAuthenticatedUser(supabase, ownerId);
      const bucket = supabase.storage.from(bucketName());

      if (typeof bucket.copy === 'function') {
        const { error } = await bucket.copy(sourcePath, targetPath);
        if (!error) return targetPath;
      }

      const { data, error: downloadError } = await bucket.download(sourcePath);
      if (downloadError || !data) throw downloadError || new Error('Could not read source presentation file.');
      const { error: uploadError } = await bucket.upload(targetPath, data, {
        upsert: true,
        contentType: data.type || undefined,
      });
      if (uploadError) throw uploadError;
      return targetPath;
    },

    async deletePresentationFile(ownerId, storagePath) {
      if (!storagePath) return;
      const supabase = getClient();
      await requireAuthenticatedUser(supabase, ownerId);
      const { error } = await supabase.storage
        .from(bucketName())
        .remove([storagePath]);
      if (error) throw error;
    },
  };
}

export const storageService = createStorageService();

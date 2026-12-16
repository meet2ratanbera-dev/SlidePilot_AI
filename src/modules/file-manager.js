import { createId, stripFileExtension } from '../utils/helpers.js';
import { sanitizePresentationName, validatePresentationFile } from '../utils/validators.js';
import { databaseService } from '../services/database-service.js';
import { storageService } from '../services/storage-service.js';

export function createFileManager({ db = databaseService, storage = storageService } = {}) {
  return {
    async list(ownerId, {
      search = '',
      fileType = 'all',
      category = 'all',
      favouritesOnly = false,
      sortBy = 'lastOpened',
    } = {}) {
      if (!ownerId) return [];
      let items = await db.listPresentations(ownerId);
      const query = search.trim().toLowerCase();

      if (query) {
        items = items.filter(item =>
          item.name.toLowerCase().includes(query) ||
          item.originalName.toLowerCase().includes(query) ||
          (item.category || '').toLowerCase().includes(query)
        );
      }
      if (fileType !== 'all') {
        items = items.filter(item => item.fileType === fileType);
      }
      if (category !== 'all') {
        items = items.filter(item => (item.category || 'General') === category);
      }
      if (favouritesOnly) {
        items = items.filter(item => item.isFavourite);
      }

      items.sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'size') return (b.fileSize || 0) - (a.fileSize || 0);
        if (sortBy === 'uploadedAt') return new Date(b.uploadedAt) - new Date(a.uploadedAt);
        return new Date(b.lastOpened) - new Date(a.lastOpened);
      });

      return items;
    },

    async getRecent(ownerId, limit = 6) {
      const items = await this.list(ownerId, { sortBy: 'lastOpened' });
      return items.slice(0, limit);
    },

    async uploadFile(ownerId, file, { category = 'General', slideCount = 0 } = {}) {
      if (!ownerId) throw new Error('Please log in before uploading presentations.');
      const validation = validatePresentationFile(file);
      if (!validation.valid) {
        throw new Error(validation.error);
      }

      const id = createId();
      const now = new Date().toISOString();
      const storagePath = await storage.uploadPresentationFile(ownerId, id, file);

      try {
        return await db.createPresentationRecord({
          id,
          ownerId,
          name: stripFileExtension(file.name),
          originalName: file.name,
          fileType: validation.fileType,
          fileSize: file.size,
          uploadedAt: now,
          lastOpened: now,
          isFavourite: false,
          category,
          slideCount,
          storagePath,
        }, ownerId);
      } catch (err) {
        await storage.deletePresentationFile(ownerId, storagePath).catch(() => {});
        throw err;
      }
    },

    async loadPlayableFile(ownerId, id) {
      if (!ownerId || !id) return null;
      const record = await db.getPresentationRecord(id, ownerId);
      if (!record) return null;
      const blob = await storage.downloadPresentationBlob(record, ownerId);
      if (!blob) return null;

      const updatedMeta = await db.updatePresentationMetadata(id, {
        lastOpened: new Date().toISOString(),
      }, ownerId);

      const file = new File([blob], record.originalName || `${record.name}.${record.fileType}`, {
        type: blob.type || '',
        lastModified: Date.now(),
      });
      return { metadata: updatedMeta, file };
    },

    async rename(ownerId, id, newName, category) {
      const clean = sanitizePresentationName(newName);
      if (!clean) throw new Error('Presentation name cannot be empty.');
      const patch = { name: clean };
      if (category) patch.category = category;
      return db.updatePresentationMetadata(id, patch, ownerId);
    },

    async toggleFavourite(ownerId, id) {
      const existing = await db.getPresentationRecord(id, ownerId);
      if (!existing) throw new Error('Presentation not found.');
      return db.updatePresentationMetadata(id, {
        isFavourite: !existing.isFavourite,
      }, ownerId);
    },

    async duplicate(ownerId, id) {
      const existing = await db.getPresentationRecord(id, ownerId);
      if (!existing) throw new Error('Presentation not found.');

      const newId = createId();
      const now = new Date().toISOString();
      const targetPath = storage.buildStoragePath(ownerId, newId, existing.originalName);
      await storage.copyPresentationFile(ownerId, existing.storagePath, targetPath);

      try {
        return await db.createPresentationRecord({
          id: newId,
          ownerId,
          name: `${existing.name} (Copy)`,
          originalName: existing.originalName,
          fileType: existing.fileType,
          fileSize: existing.fileSize,
          category: existing.category || 'General',
          isFavourite: false,
          slideCount: existing.slideCount || 0,
          storagePath: targetPath,
          uploadedAt: now,
          lastOpened: now,
        }, ownerId);
      } catch (err) {
        await storage.deletePresentationFile(ownerId, targetPath).catch(() => {});
        throw err;
      }
    },

    async remove(ownerId, id) {
      const deleted = await db.deletePresentation(id, ownerId);
      if (deleted?.storagePath) {
        await storage.deletePresentationFile(ownerId, deleted.storagePath);
      }
    },

    async updateSlideCount(ownerId, id, slideCount) {
      if (!ownerId || !id || !slideCount) return;
      await db.updatePresentationMetadata(id, { slideCount }, ownerId).catch(() => {});
    },
  };
}

export const fileManager = createFileManager();

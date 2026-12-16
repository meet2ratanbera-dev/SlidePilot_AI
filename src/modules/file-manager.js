import { STORAGE_KEYS } from '../utils/constants.js';
import { createId, getFileExtension, stripFileExtension } from '../utils/helpers.js';
import { sanitizePresentationName, validatePresentationFile } from '../utils/validators.js';
import { databaseService } from '../services/database-service.js';
import { storageService } from '../services/storage-service.js';

export const fileManager = {
  async list(ownerId, {
    search = '',
    fileType = 'all',
    category = 'all',
    favouritesOnly = false,
    sortBy = 'lastOpened',
  } = {}) {
    if (!ownerId) return [];
    let items = await storageService.listPresentations(ownerId);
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

  async findDuplicateCandidate(ownerId, file) {
    const existing = await databaseService.listPresentations(ownerId);
    return existing.find(item => item.originalName === file.name && Number(item.fileSize) === Number(file.size)) || null;
  },

  async uploadFile(ownerId, file, { category = 'General', slideCount = 0 } = {}) {
    if (!ownerId) throw new Error('Please log in before uploading presentations.');
    const validation = validatePresentationFile(file);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    const existingList = await databaseService.listPresentations(ownerId);
    const baseName = stripFileExtension(file.name);
    const hasSameName = existingList.some(d => d.name.toLowerCase() === baseName.toLowerCase());
    const finalName = hasSameName
      ? `${baseName} (${existingList.filter(d => d.name.toLowerCase().startsWith(baseName.toLowerCase())).length + 1})`
      : baseName;

    const now = new Date().toISOString();
    const record = {
      id: createId(),
      ownerId,
      name: finalName,
      originalName: file.name,
      fileType: validation.fileType,
      fileSize: file.size,
      uploadedAt: now,
      lastOpened: now,
      isFavourite: false,
      category,
      slideCount,
      bookmarks: [],
      blob: file,
      type: file.type || '',
      lastModified: file.lastModified || Date.now(),
    };

    const summary = await databaseService.savePresentationRecord(record, ownerId);
    this.syncRecentCache(ownerId);
    storageService.syncPresentationToCloud(record).catch(() => {});
    return summary;
  },

  async loadPlayableFile(ownerId, id) {
    if (!ownerId) return null;
    const record = await databaseService.getPresentationRecord(id, ownerId);
    if (!record) return null;
    const blob = await storageService.downloadPresentationBlob(record, ownerId);
    if (!blob) return null;

    const updatedMeta = await databaseService.updatePresentationMetadata(id, {
      lastOpened: new Date().toISOString(),
    }, ownerId);
    this.syncRecentCache(ownerId);

    const file = new File([blob], record.originalName || `${record.name}.${record.fileType}`, {
      type: record.type || blob.type || '',
      lastModified: record.lastModified || Date.now(),
    });
    return { metadata: updatedMeta, file };
  },

  async rename(ownerId, id, newName, category) {
    const clean = sanitizePresentationName(newName);
    if (!clean) throw new Error('Presentation name cannot be empty.');
    const patch = { name: clean };
    if (category) patch.category = category;
    const updated = await databaseService.updatePresentationMetadata(id, patch, ownerId);
    this.syncRecentCache(ownerId);
    const full = await databaseService.getPresentationRecord(id, ownerId);
    if (full) storageService.syncPresentationToCloud(full).catch(() => {});
    return updated;
  },

  async toggleFavourite(ownerId, id) {
    const existing = await databaseService.getPresentationRecord(id, ownerId);
    if (!existing) throw new Error('Presentation not found.');
    const updated = await databaseService.updatePresentationMetadata(id, {
      isFavourite: !existing.isFavourite,
    }, ownerId);
    const full = await databaseService.getPresentationRecord(id, ownerId);
    if (full) storageService.syncPresentationToCloud(full).catch(() => {});
    return updated;
  },

  async toggleBookmark(ownerId, id, slideNumber) {
    const existing = await databaseService.getPresentationRecord(id, ownerId);
    if (!existing) throw new Error('Presentation not found.');
    const current = Array.isArray(existing.bookmarks) ? existing.bookmarks : [];
    const next = current.includes(slideNumber)
      ? current.filter(n => n !== slideNumber)
      : [...current, slideNumber].sort((a, b) => a - b);
    const updated = await databaseService.updatePresentationMetadata(id, { bookmarks: next }, ownerId);
    return updated.bookmarks || [];
  },

  async duplicate(ownerId, id) {
    const existing = await databaseService.getPresentationRecord(id, ownerId);
    if (!existing) throw new Error('Presentation not found.');
    const now = new Date().toISOString();
    const copy = {
      ...existing,
      id: createId(),
      ownerId,
      name: `${existing.name} (Copy)`,
      uploadedAt: now,
      lastOpened: now,
      isFavourite: false,
    };
    const saved = await databaseService.savePresentationRecord(copy, ownerId);
    this.syncRecentCache(ownerId);
    storageService.syncPresentationToCloud(copy).catch(() => {});
    return saved;
  },

  async remove(ownerId, id) {
    const existing = await databaseService.getPresentationRecord(id, ownerId);
    await databaseService.deletePresentation(id, ownerId);
    this.syncRecentCache(ownerId);
    if (existing) storageService.deleteFromCloud(existing).catch(() => {});
  },

  async updateSlideCount(ownerId, id, slideCount) {
    if (!ownerId || !id || !slideCount) return;
    await databaseService.updatePresentationMetadata(id, { slideCount }, ownerId).catch(() => {});
  },

  async syncRecentCache(ownerId) {
    if (!ownerId || typeof localStorage === 'undefined') return;
    try {
      const items = await databaseService.listPresentations(ownerId);
      items.sort((a, b) => new Date(b.lastOpened) - new Date(a.lastOpened));
      const summary = items.slice(0, 6).map(item => ({
        id: item.id,
        name: item.originalName || `${item.name}.${item.fileType}`,
        type: (item.fileType || getFileExtension(item.originalName)).toUpperCase(),
        opened: item.lastOpened,
      }));
      localStorage.setItem(`${STORAGE_KEYS.RECENT}:${ownerId}`, JSON.stringify(summary));
      localStorage.removeItem(STORAGE_KEYS.RECENT);
    } catch {
      // Non-critical cache sync
    }
  },
};

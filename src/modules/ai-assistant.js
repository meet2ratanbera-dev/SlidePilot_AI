import { createId, retrieveRelevantSlides } from '../utils/helpers.js';
import { aiService } from '../services/ai-service.js';
import { databaseService } from '../services/database-service.js';
import { storageService } from '../services/storage-service.js';

export function createAiAssistant() {
  async function loadMessages(presentationId, ownerId) {
    if (!presentationId || !ownerId) return [];
    return databaseService.getChatHistory(presentationId, ownerId);
  }

  async function clearMessages(presentationId, ownerId) {
    if (!presentationId || !ownerId) return;
    await databaseService.clearChatHistory(presentationId, ownerId);
    storageService.syncChatHistoryToCloud(presentationId, []).catch(() => {});
  }

  function buildContext({ deckMeta, extractedDeck, currentSlideNumber = 1, customNotesMap = {}, query = '', mode = 'chat' }) {
    const slides = extractedDeck?.slides || [];
    const currentIdx = Math.max(0, Math.min(slides.length - 1, currentSlideNumber - 1));
    const currentSlide = slides[currentIdx] || null;
    const currentSlideNotes = customNotesMap[currentSlideNumber] ?? currentSlide?.notes ?? '';

    let relevantSlides = [];
    if (mode === 'deck_summary' || mode === 'questions' || mode === 'answers') {
      relevantSlides = slides.slice(0, 18).map(s => ({
        slideNumber: s.slideNumber,
        title: s.title,
        text: (s.text || '').slice(0, 400),
        notes: (customNotesMap[s.slideNumber] ?? s.notes ?? '').slice(0, 180),
      }));
    } else {
      const retrieved = retrieveRelevantSlides(slides, query, currentSlideNumber, 6);
      relevantSlides = retrieved.map(s => ({
        slideNumber: s.slideNumber,
        title: s.title,
        text: (s.text || '').slice(0, 1400),
        notes: (customNotesMap[s.slideNumber] ?? s.notes ?? '').slice(0, 500),
      }));
    }

    return {
      presentationName: deckMeta?.name || 'Untitled presentation',
      totalSlides: slides.length,
      currentSlide: currentSlideNumber,
      currentSlideTitle: currentSlide?.title || `Slide ${currentSlideNumber}`,
      currentSlideNotes,
      relevantSlides,
    };
  }

  async function captureSlideSnapshot(slideData) {
    if (!slideData?.thumbnailHtml) return null;
    try {
      const imgMatch = slideData.thumbnailHtml.match(/src="(data:image\/[^"]+)"/i);
      if (imgMatch?.[1]) {
        const [header, base64] = imgMatch[1].split(',');
        const mimeMatch = header.match(/data:([^;]+)/);
        return { imageBase64: base64, imageMimeType: mimeMatch?.[1] || 'image/jpeg' };
      }
      if (slideData.thumbnailHtml.includes('<svg')) {
        const svgBlob = new Blob([slideData.thumbnailHtml], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);
        const img = new Image();
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = url;
        });
        const canvas = document.createElement('canvas');
        canvas.width = 960;
        canvas.height = 540;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        const dataUrl = canvas.toDataURL('image/png');
        return { imageBase64: dataUrl.split(',')[1], imageMimeType: 'image/png' };
      }
    } catch {
      return null;
    }
    return null;
  }

  async function ask({
    ownerId,
    presentationId,
    deckMeta,
    extractedDeck,
    currentSlideNumber = 1,
    customNotesMap = {},
    prompt,
    mode = 'chat',
    responseLanguage = '',
    history = [],
    includeVisual = false,
    providerOverride = null,
    replaceLastAssistant = false,
    onStreamUpdate,
  }) {
    const context = buildContext({ deckMeta, extractedDeck, currentSlideNumber, customNotesMap, query: prompt, mode });
    let snapshot = null;
    if (includeVisual || mode === 'diagram') {
      const currentSlideData = extractedDeck?.slides?.[currentSlideNumber - 1];
      snapshot = await captureSlideSnapshot(currentSlideData);
    }

    let nextHistory = [...history];
    if (replaceLastAssistant && nextHistory.length >= 2 && nextHistory[nextHistory.length - 1].role === 'assistant') {
      nextHistory = nextHistory.slice(0, -1);
    } else {
      const userMsg = {
        id: createId(),
        role: 'user',
        content: prompt,
        mode,
        slideNumber: currentSlideNumber,
        createdAt: new Date().toISOString(),
      };
      nextHistory = [...nextHistory, userMsg];
    }

    const assistantMsg = {
      id: createId(),
      role: 'assistant',
      content: '',
      mode,
      slideNumber: currentSlideNumber,
      createdAt: new Date().toISOString(),
      provider: null,
      model: null,
      visionUsed: false,
    };

    onStreamUpdate?.([...nextHistory, { ...assistantMsg, streaming: true }]);

    const reply = await aiService.streamChat({
      message: prompt,
      mode,
      context: { ...context, responseLanguage },
      history: nextHistory.slice(-7, -1),
      responseLanguage,
      imageBase64: snapshot?.imageBase64,
      imageMimeType: snapshot?.imageMimeType,
      providerOverride,
      onDelta: partial => {
        assistantMsg.content = partial;
        onStreamUpdate?.([...nextHistory, { ...assistantMsg, streaming: true }]);
      },
    });

    assistantMsg.content = reply?.text || 'No response was returned.';
    assistantMsg.provider = reply?.provider || null;
    assistantMsg.model = reply?.model || null;
    assistantMsg.visionUsed = Boolean(reply?.visionUsed);

    const finalMessages = [...nextHistory, assistantMsg];
    if (presentationId && ownerId) {
      await databaseService.saveChatHistory(presentationId, finalMessages, ownerId);
      storageService.syncChatHistoryToCloud(presentationId, finalMessages).catch(() => {});
    }
    onStreamUpdate?.(finalMessages);
    return finalMessages;
  }

  return {
    loadMessages,
    clearMessages,
    ask,
  };
}

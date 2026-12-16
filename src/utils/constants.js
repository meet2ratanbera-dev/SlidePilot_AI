export const APP_NAME = 'SlidePilot AI';
export const APP_VERSION = '3.0.0';

export const STORAGE_KEYS = {
  THEME: 'slidepilot-theme',
  RECENT: 'slidepilot-recent',
  LOCAL_ACCOUNT: 'slidepilot-local-account',
  LOCAL_ACCOUNTS: 'slidepilot-local-accounts',
  STORAGE_MODE: 'slidepilot-storage-mode',
  VOICE_LANG: 'slidepilot-voice-lang',
  VOICE_TTS: 'slidepilot-voice-tts',
  WAKE_WORD_ENABLED: 'slidepilot-wake-word',
  AI_CONTEXT_PREF: 'slidepilot-ai-prefs',
  SESSION_ACTIVE_USER: 'slidepilot-session-user',
  PREFERENCES: 'slidepilot-preferences',
};

export const DB_CONFIG = {
  NAME: 'slidepilot-presentations',
  VERSION: 4,
  STORES: {
    FILES: 'files',
    NOTES: 'speaker_notes',
    ANALYTICS: 'analytics_sessions',
    CHATS: 'ai_chats',
    REHEARSALS: 'rehearsal_sessions',
  },
};

export const PRESENTATION_CATEGORIES = [
  'General',
  'Business & Pitch',
  'Engineering & Tech',
  'Education & Lecture',
  'Design & Product',
  'Research',
];

export const VOICE_LANGUAGES = [
  { code: 'en-IN', label: 'English (India)', short: 'EN-IN' },
  { code: 'en-US', label: 'English (US)', short: 'EN-US' },
  { code: 'hi-IN', label: 'हिन्दी (Hindi)', short: 'HI' },
  { code: 'bn-IN', label: 'বাংলা (Bengali)', short: 'BN' },
];

export const SPEAKER_NOTE_STYLES = [
  { id: 'short', label: 'Short Notes' },
  { id: 'detailed', label: 'Detailed Notes' },
  { id: 'simple', label: 'Simple Explanation' },
  { id: 'technical', label: 'Technical Explanation' },
  { id: 'examples', label: 'Examples' },
  { id: 'questions', label: 'Audience Questions' },
  { id: 'transitions', label: 'Transition Sentences' },
];

export const KEYBOARD_SHORTCUTS = [
  { key: '→ / Space / PageDown', action: 'Next slide', scope: 'Both windows' },
  { key: '← / PageUp', action: 'Previous slide', scope: 'Both windows' },
  { key: '+ / =', action: 'Zoom in slide', scope: 'Presenter / Projector' },
  { key: '-', action: 'Zoom out slide', scope: 'Presenter / Projector' },
  { key: '0', action: 'Reset zoom & pan', scope: 'Presenter / Projector' },
  { key: 'L', action: 'Toggle laser pointer', scope: 'Presenter Console' },
  { key: 'D', action: 'Toggle digital pen annotation', scope: 'Presenter Console' },
  { key: 'S', action: 'Toggle spotlight mode', scope: 'Presenter Console' },
  { key: 'B', action: 'Bookmark / unbookmark current slide', scope: 'Presenter Console' },
  { key: 'P', action: 'Pause / resume presentation', scope: 'Presenter Console' },
  { key: 'G', action: 'Toggle slide overview grid', scope: 'Presenter Console' },
  { key: 'F', action: 'Toggle fullscreen', scope: 'Projector window' },
  { key: 'Esc', action: 'Exit fullscreen or close modal/tool', scope: 'Global' },
];

export const AI_QUICK_ACTIONS = [
  { id: 'explain', label: 'Explain slide', prompt: 'Explain the current slide in clear, simple language for an audience.' },
  { id: 'summarize', label: 'Summarize slide', prompt: 'Give a concise 2-3 sentence summary of the current slide.' },
  { id: 'diagram', label: 'Explain diagram', prompt: 'Explain any diagram, chart, architecture, or visual flow shown or described on the current slide.' },
  { id: 'keypoints', label: 'Key points', prompt: 'Extract the most important key points from the current slide as bullets.' },
  { id: 'deck_summary', label: 'Deck summary', prompt: 'Summarize the entire presentation clearly, highlighting the main arc and takeaways.' },
  { id: 'find', label: 'Find info', prompt: 'Find where the main concepts on this slide are introduced or referenced across the deck.' },
  { id: 'simple_english', label: 'Simple English', prompt: 'Explain the technical concepts on this slide in plain, beginner-friendly English.' },
  { id: 'questions', label: 'Generate Q&A', prompt: 'Generate 5 likely audience and viva questions based on this presentation.' },
  { id: 'answers', label: 'Generate answers', prompt: 'Provide clear, presentation-grounded answers to likely audience questions for this slide.' },
  { id: 'related', label: 'Related topics', prompt: 'Suggest 3-5 relevant related topics or examples connected to this slide.' },
  { id: 'delivery', label: 'How to explain', prompt: 'Suggest how the presenter should explain and transition through this slide.' },
];

export const MESSAGE_TYPES = {
  READY: 'SLIDEPILOT_READY',
  CLOSED: 'SLIDEPILOT_CLOSED',
  FILE: 'SLIDEPILOT_FILE',
  STATE: 'SLIDEPILOT_STATE',
  NAV: 'SLIDEPILOT_NAV',
  GOTO: 'SLIDEPILOT_GOTO',
  HISTORY_BACK: 'SLIDEPILOT_HISTORY_BACK',
  FIND_SLIDE: 'SLIDEPILOT_FIND_SLIDE',
  FIND_RESULT: 'SLIDEPILOT_FIND_RESULT',
  ZOOM: 'SLIDEPILOT_ZOOM',
  ZOOM_RESET: 'SLIDEPILOT_ZOOM_RESET',
  PAN: 'SLIDEPILOT_PAN',
  FOCUS_IMAGE: 'SLIDEPILOT_FOCUS_IMAGE',
  PAUSE: 'SLIDEPILOT_PAUSE',
  PAUSED: 'SLIDEPILOT_PAUSED',
  SCREEN_MODE: 'SLIDEPILOT_SCREEN_MODE',
  LASER: 'SLIDEPILOT_LASER',
  ANNOTATION: 'SLIDEPILOT_ANNOTATION',
  SPOTLIGHT: 'SLIDEPILOT_SPOTLIGHT',
  DECK_INDEX: 'SLIDEPILOT_DECK_INDEX',
};

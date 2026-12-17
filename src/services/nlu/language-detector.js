const DIGIT_MAP = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

const ONES_AND_TEENS = {
  one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4,
  five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8,
  nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12,
  thirteen: 13, thirteenth: 13, fourteen: 14, fourteenth: 14, fifteen: 15, fifteenth: 15,
  sixteen: 16, sixteenth: 16, seventeen: 17, seventeenth: 17, eighteen: 18, eighteenth: 18,
  nineteen: 19, nineteenth: 19,
  // Hindi & Hinglish numbers
  ek: 1, pahla: 1, pehla: 1, 'एक': 1, 'पहला': 1,
  do: 2, dusra: 2, doosra: 2, 'दो': 2, 'दूसरा': 2,
  teen: 3, teesra: 3, 'तीन': 3, 'तीसरा': 3,
  char: 4, chautha: 4, 'चार': 4, 'चौथा': 4,
  paanch: 5, panch: 5, panchva: 5, 'पांच': 5, 'पाँच': 5,
  chhah: 6, chhe: 6, 'छह': 6, 'छः': 6,
  saat: 7, 'सात': 7,
  aath: 8, 'आठ': 8,
  nau: 9, 'नौ': 9,
  das: 10, 'दस': 10,
  // Bengali numbers
  dui: 2, dwitiyo: 2, 'এক': 1, 'প্রথম': 1, 'দুই': 2, 'দ্বিতীয়': 2,
  tin: 3, tritiyo: 3, 'তিন': 3, 'তৃতীয়': 3,
  'চার': 4, 'পাঁচ': 5,
  chhoy: 6, choy: 6, 'ছয়': 6, 'ছয়': 6,
  sat: 7, shat: 7, 'সাত': 7,
  aat: 8, 'আট': 8,
  noy: 9, 'নয়': 9, 'নয়': 9,
  dosh: 10, 'দশ': 10,
};

const TENS_MAP = {
  twenty: 20, twentieth: 20,
  thirty: 30, thirtieth: 30,
  forty: 40, fortieth: 40,
  fifty: 50, fiftieth: 50,
  sixty: 60, sixtieth: 60,
  seventy: 70, seventieth: 70,
  eighty: 80, eightieth: 80,
  ninety: 90, ninetieth: 90,
};

const TENS_PATTERN = '(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)';
const ONES_PATTERN = '(?:one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth)';

const ASR_TYPO_REPLACEMENTS = [
  [/\b(?:nex|neks|nest)\s+(?:slid|slide|slied|page)\b/gi, 'next slide'],
  [/\b(?:prevous|previus|prevoius|previous)\s+(?:lied|slid|slied|slide)\b/gi, 'previous slide'],
  [/\bgo\s+to\s+(?:slid|slied|slight)\b/gi, 'go to slide'],
  [/\bblack\s+(?:sheen|scream|screne)\b/gi, 'black screen'],
  [/\bwhite\s+(?:sheen|scream|screne)\b/gi, 'white screen'],
  [/\b(?:leser|lazer)\s+(?:pointer|pointr)?\b/gi, 'laser pointer'],
  [/\bspeaker\s+(?:nots|note|not)\b/gi, 'speaker notes'],
  [/\b(?:summarie|sumarize|sumarise)\b/gi, 'summarize'],
  [/\b(?:explin|explane|xplain)\b/gi, 'explain'],
  [/\b(?:diagrm|daigram|dyagram)\b/gi, 'diagram'],
  [/\b(?:spotlightt|spot light)\b/gi, 'spotlight'],
  [/\b(?:hi|hey|ok)\s+slide\s*pilot\b/gi, 'hey slidepilot'],
  [/\b(?:colours?|kolors?)\b/gi, 'color'],
  [/\b(?:high\s*liter|high\s*lighter|hiliter|hilite)\b/gi, 'highlighter'],
  [/\b(?:high\s+light)\b/gi, 'highlight'],
  [/\b(?:slide\s+show)\b/gi, 'slideshow'],
  [/\b(?:thikness|tickness|thikner)\b/gi, 'thickness'],
  [/\b(?:mick|mike)\b/gi, 'mic'],
  [/\b(?:presentaton|presentashun|presentashion)\b/gi, 'presentation'],
];

const HINGLISH_MARKERS = new Set([
  'agla', 'aage', 'pichla', 'peeche', 'piche', 'samjhao', 'samajhao', 'dikhao',
  'batao', 'bolo', 'karo', 'kijiye', 'kya', 'kaise', 'mein', 'me', 'ko', 'ka',
  'ki', 'ke', 'hai', 'hain', 'asan', 'aasan', 'bhasha', 'band', 'chalu', 'roko',
  'iska', 'iske', 'iski', 'ise', 'udaharan', 'misal', 'mat', 'nahi', 'nahin', 'pehle',
  'pehli', 'aakhiri', 'akhiri', 'thoda', 'aur', 'phir', 'fir', 'se', 'par', 'pe',
  'is', 'ye', 'yeh', 'woh', 'wo', 'kardo', 'karna', 'chahiye', 'do', 'de',
  'jao', 'banao', 'liye', 'abhi', 'rakho',
]);

const BANGLISH_MARKERS = new Set([
  'porer', 'poroborti', 'ager', 'age', 'pichone', 'piche', 'samne', 'bujhao',
  'bujhiye', 'bojhao', 'dekhau', 'dekhao', 'bolo', 'bolun', 'koro', 'korun',
  'dao', 'din', 'sohoj', 'sahaj', 'bhabe', 'bhashay', 'vasay', 'eta', 'eita',
  'ota', 'ta', 'ti', 'ektu', 'ekta', 'tarpor', 'bondho', 'shuru', 'shesh',
  'kore', 'kothay', 'kono', 'ar', 'amar', 'amake', 'naki',
]);

/**
 * Replace Devanagari & Bengali numerals with ASCII digits.
 */
export function convertLocalizedDigits(input) {
  return String(input || '').replace(/[०-९০-৯]/g, ch => DIGIT_MAP[ch] || ch);
}

/**
 * Parses Arabic digits, ordinal/cardinal English numbers up to 99,
 * and common Hindi/Bengali numbers 1-10.
 */
export function parseMultilingualNumber(value) {
  if (value === null || value === undefined) return null;
  const word = convertLocalizedDigits(String(value))
    .toLowerCase()
    .replace(/-/g, ' ')
    .trim();
  if (!word) return null;

  const numeric = Number(word);
  if (Number.isInteger(numeric) && numeric > 0) return numeric;
  if (ONES_AND_TEENS[word]) return ONES_AND_TEENS[word];
  if (TENS_MAP[word]) return TENS_MAP[word];

  const compound = word.match(new RegExp(`^(${TENS_PATTERN})\\s+(${ONES_PATTERN})$`));
  if (compound) {
    return TENS_MAP[compound[1]] + ONES_AND_TEENS[compound[2]];
  }
  return null;
}

/**
 * Extracts explicit self-correction tail such as
 * "Go to slide 5, sorry slide 6" or "actually move to conclusion".
 */
export function extractCorrectionClause(text) {
  const raw = String(text || '').trim();
  const patterns = [
    /(?:,\s*|\s+)(?:wait\s+no|no\s+wait|actually|i\s+mean|sorry|correction|not\s+that)\s*[,:\-]?\s*(.+)$/i,
    /(?:,\s*|\s+)(?:nahi\s+nahi|nahi\s+balki|mera\s+matlab)\s+(.+)$/i,
    /(?:,\s*|\s+)(?:na\s+mane|mane\s+hocche)\s+(.+)$/i,
  ];
  for (const p of patterns) {
    const m = raw.match(p);
    if (m?.[1]?.trim()) {
      return { corrected: true, effectiveText: m[1].trim(), originalText: raw };
    }
  }
  return { corrected: false, effectiveText: raw, originalText: raw };
}

/**
 * Detects whether an utterance negates an action rather than requesting it.
 */
export function detectNegation(text) {
  const lower = convertLocalizedDigits(String(text || '')).toLowerCase();
  const englishNeg = /\b(?:don't|dont|do not|never|stop trying to|please don't|please do not|not\s+now|cancel\s+that|no\s+need\s+to)\b/i.test(lower);
  const hindiNeg = /(?:^|\s)(?:मत|नहीं|ना\s+करें|बंद\s+मत|mat|nahi|nahin|na\s+karo)(?:\s|$|[.,!?])/i.test(lower);
  const bengaliNeg = /(?:^|\s)(?:করো\s*না|করবেন\s*না|যাবেন\s*না|দরকার\s*নেই|koro\s*na|korben\s*na|jaben\s*na|lagbe\s*na)(?:\s|$|[.,!?])/i.test(lower);
  // Distinguish "wait no, go to slide 6" (correction handled earlier) vs "don't go to next slide"
  return englishNeg || hindiNeg || bengaliNeg;
}

/**
 * Detects language & script mix across English, Hindi, Bengali, Hinglish, and Banglish.
 */
export function detectLanguage(rawText, preferredLanguage = 'en-IN') {
  const text = String(rawText || '').trim();
  // Exclude shared Indic danda punctuation (U+0964 '।', U+0965 '॥') from Devanagari-specific check
  const hasDevanagari = /[\u0900-\u0963\u0966-\u097F]/.test(text);
  const hasBengali = /[\u0980-\u09FF]/.test(text);
  const latinWords = (text.toLowerCase().match(/[a-z]{2,}/g) || []);
  const hasMeaningfulLatin = latinWords.length > 0;

  if (hasDevanagari && !hasBengali) {
    return {
      code: hasMeaningfulLatin ? 'hinglish' : 'hi',
      family: 'hi',
      speechLocale: 'hi-IN',
      label: hasMeaningfulLatin ? 'Hindi-English (Hinglish)' : 'Hindi',
      isMixed: hasMeaningfulLatin,
    };
  }

  if (hasBengali && !hasDevanagari) {
    return {
      code: hasMeaningfulLatin ? 'bn-en' : 'bn',
      family: 'bn',
      speechLocale: 'bn-IN',
      label: hasMeaningfulLatin ? 'Bengali-English' : 'Bengali',
      isMixed: hasMeaningfulLatin,
    };
  }

  if (hasDevanagari && hasBengali) {
    return {
      code: 'multilingual',
      family: 'hi',
      speechLocale: preferredLanguage || 'en-IN',
      label: 'Multilingual',
      isMixed: true,
    };
  }

  let hinglishHits = 0;
  let banglishHits = 0;
  for (const w of latinWords) {
    if (HINGLISH_MARKERS.has(w)) hinglishHits += 1;
    if (BANGLISH_MARKERS.has(w)) banglishHits += 1;
  }

  // Require clear signal (>= 2 markers or 1 strong unambiguous marker in short phrase)
  const strongHinglish = latinWords.some(w => ['samjhao', 'dikhao', 'agla', 'pichla', 'batao', 'kijiye', 'udaharan', 'aasan', 'asan', 'mein', 'iska', 'iske', 'banao', 'karo', 'aage', 'abhi'].includes(w));
  const strongBanglish = latinWords.some(w => ['bujhao', 'bujhiye', 'bojhao', 'porer', 'poroborti', 'ager', 'sohoj', 'sahaj', 'bhabe', 'bhashay', 'ektu', 'korun'].includes(w));

  if (banglishHits > hinglishHits && (banglishHits >= 2 || strongBanglish)) {
    return {
      code: 'bn-en',
      family: 'bn',
      speechLocale: 'bn-IN',
      label: 'Bengali-English',
      isMixed: true,
    };
  }

  if (hinglishHits >= 2 || strongHinglish) {
    return {
      code: 'hinglish',
      family: 'hi',
      speechLocale: 'hi-IN',
      label: 'Hinglish',
      isMixed: true,
    };
  }

  const normalizedPref = String(preferredLanguage || 'en-IN');
  const enCode = normalizedPref === 'en-US' ? 'en-US' : 'en-IN';
  return {
    code: enCode,
    family: 'en',
    speechLocale: enCode,
    label: enCode === 'en-US' ? 'English (US)' : 'English (India)',
    isMixed: false,
  };
}

/**
 * Normalizes voice/text utterance for hybrid NLU classification while preserving
 * original phrasing and technical keywords.
 */
export function normalizeUtterance(rawInput, preferredLanguage = 'en-IN') {
  const raw = String(rawInput || '').trim();
  const correction = extractCorrectionClause(raw);
  const working = correction.effectiveText;
  const language = detectLanguage(working, preferredLanguage);

  let cleaned = convertLocalizedDigits(working).normalize('NFKC');
  for (const [pattern, replacement] of ASR_TYPO_REPLACEMENTS) {
    cleaned = cleaned.replace(pattern, replacement);
  }

  const normalized = cleaned
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}\s?!,'-]/gu, ' ')
    .replace(/\b(?:hey slidepilot|ok slidepilot|slidepilot|please|kindly|could you|can you|would you|will you|for me|zara|jara|kripya|kripaya|daya kore|doya kore)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const commandText = normalized
    .replace(/'/g, '')
    .replace(/[?!,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    raw,
    effectiveRaw: working,
    corrected: correction.corrected,
    normalized,
    commandText,
    negated: detectNegation(working),
    language,
    isQuestion: /\?$/.test(working) ||
      /^(?:what|why|how|when|where|who|which|explain|can|could|tell|is|are|does|do|kya|kaise|kyon|কি|কেন|কিভাবে|কীভাবে)\b/i.test(normalized) ||
      /(?:क्या|कैसे|क्यों|কি|কেন|কী|কীভাবে|batao|samjhao|bolo|bujhao)/i.test(normalized),
  };
}

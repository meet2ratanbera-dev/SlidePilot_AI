import { parseMultilingualNumber } from '../services/nlu/language-detector.js';
import { classifyIntent, INTENT_CATEGORIES } from '../services/nlu/intent-classifier.js';

export { parseMultilingualNumber as parseSpokenNumber };

function toLegacyAction(nluAction) {
  if (!nluAction?.type) return null;
  const { type, intent, target, language, ...rest } = nluAction;
  if (type === 'SLIDEPILOT_AI_COMMAND') {
    return {
      type,
      mode: rest.mode || 'chat',
      prompt: rest.prompt || '',
    };
  }
  return { type, ...rest };
}

function buildHumanLabelAndSpoken(result, action) {
  switch (result.intent) {
    case 'NEXT_SLIDE':
      return { label: 'Next slide', spoken: 'Sure! Moving to the next slide.' };
    case 'PREVIOUS_SLIDE':
      return { label: 'Previous slide', spoken: 'Returning to the previous slide.' };
    case 'NAV_OFFSET': {
      const delta = action.delta || 1;
      const dir = delta < 0 ? 'Back' : 'Forward';
      const count = Math.abs(delta);
      return {
        label: `${dir} ${count} slides`,
        spoken: `Moving ${delta < 0 ? 'back' : 'forward'} ${count} slides.`,
      };
    }
    case 'FIRST_SLIDE':
      return { label: 'Go to first slide', spoken: 'Moving to slide one.' };
    case 'LAST_SLIDE':
      return { label: 'Go to last slide', spoken: 'Moving to the last slide.' };
    case 'GO_TO_SLIDE':
      return { label: `Go to slide ${action.page}`, spoken: `Moving to slide ${action.page}.` };
    case 'FIND_SLIDE':
      return { label: `Find “${action.query}”`, spoken: `Searching for ${action.query}.` };
    case 'HISTORY_BACK':
      return { label: 'Return to last visited slide', spoken: 'Returning to previous slide.' };
    case 'ZOOM_IN':
      return { label: 'Zoom in', spoken: 'Zooming in.' };
    case 'ZOOM_OUT':
      return { label: 'Zoom out', spoken: 'Zooming out.' };
    case 'ZOOM_RESET':
      return { label: 'Reset zoom', spoken: 'Resetting zoom.' };
    case 'PAN_VIEW': {
      const dir = action.x < 0 ? 'left' : action.x > 0 ? 'right' : action.y < 0 ? 'up' : 'down';
      return { label: `Pan view ${dir}`, spoken: `Moving view ${dir}.` };
    }
    case 'FOCUS_IMAGE':
      return {
        label: action.page ? `Focus diagram on slide ${action.page}` : 'Focus diagram on this slide',
        spoken: 'Focusing on the diagram.',
      };
    case 'START_PRESENTATION':
      return { label: 'Start presentation', spoken: 'Starting presentation.' };
    case 'PAUSE_PRESENTATION':
      return { label: 'Pause presentation', spoken: 'Pausing presentation.' };
    case 'RESUME_PRESENTATION':
      return { label: 'Resume presentation', spoken: 'Resuming presentation.' };
    case 'END_PRESENTATION':
      return { label: 'End presentation', spoken: 'Ending presentation.' };
    case 'BLACK_SCREEN':
      return { label: 'Black screen', spoken: 'Setting screen to black.' };
    case 'WHITE_SCREEN':
      return { label: 'White screen', spoken: 'Setting screen to white.' };
    case 'TOGGLE_LASER':
      return { label: 'Toggle laser pointer', spoken: 'Toggling laser pointer.' };
    case 'TOGGLE_PEN':
      if (action?.colorName) {
        return { label: `Activate ${action.colorName} pen`, spoken: `Pen activated in ${action.colorName}.` };
      }
      return { label: 'Toggle digital pen', spoken: 'Pen activated.' };
    case 'ACTIVATE_HIGHLIGHTER':
      if (action?.colorName) {
        return { label: `Highlighter (${action.colorName})`, spoken: `Highlight colour changed to ${action.colorName}.` };
      }
      return { label: 'Activate highlighter', spoken: 'Highlighter activated.' };
    case 'ACTIVATE_ERASER':
      return { label: 'Activate eraser', spoken: 'Eraser activated.' };
    case 'SET_PEN_WIDTH': {
      const toolLabel = action?.tool === 'highlighter' ? 'Highlight' : 'Pen';
      const dirLabel = (action?.delta || 0) < 0 ? 'decreased' : 'increased';
      return { label: `${toolLabel} thickness ${dirLabel}`, spoken: `${toolLabel} thickness ${dirLabel}.` };
    }
    case 'CLEAR_ANNOTATIONS':
      return { label: 'Clear annotations', spoken: 'Cleared all annotations.' };
    case 'TOGGLE_SPOTLIGHT':
      return { label: 'Toggle spotlight', spoken: 'Toggling spotlight.' };
    case 'MUTE_MIC':
      return { label: 'Mute microphone', spoken: '' };
    case 'UNMUTE_MIC':
      return { label: 'Unmute microphone', spoken: 'Microphone unmuted.' };
    case 'OPEN_SETTINGS':
      return { label: 'Open settings', spoken: 'Opening settings.' };
    case 'SHOW_CONTROLS':
      return { label: 'Show presentation controls', spoken: 'Showing presentation controls.' };
    case 'REPEAT_LAST':
      return { label: 'Repeat last command', spoken: 'Repeating last command.' };
    case 'GENERATE_SPEAKER_NOTES':
      return { label: 'AI: Generate speaker notes', spoken: 'Generating speaker notes for this slide.' };
    case 'MULTI_STEP_ACTION':
      return {
        label: `Multi-step: ${(result.entities?.subIntents || []).join(' → ')}`,
        spoken: 'Executing your multi-step request.',
      };
    default:
      if (action?.type === 'SLIDEPILOT_AI_COMMAND') {
        return {
          label: `AI: ${result.topic || action.mode}`,
          spoken: 'Asking SlidePilot AI.',
        };
      }
      return { label: result.intent, spoken: '' };
  }
}

/**
 * Rich natural-language classification wrapper preserving backward compatibility
 * for continuous voice presentation listeners while exposing multi-step NLU plans.
 */
export function interpretNaturalCommand(transcript, context = {}) {
  const result = classifyIntent(transcript, context);
  if (
    result.negated ||
    result.needsClarification ||
    result.intent === 'UNKNOWN' ||
    result.category === INTENT_CATEGORIES.CONVERSATION ||
    result.confidence < 0.72 ||
    !result.actions?.length
  ) {
    return { matched: false, nlu: result, actions: [], action: null };
  }

  const actions = result.actions.map(toLegacyAction).filter(Boolean);
  const primaryAction = actions[0] || null;
  const meta = buildHumanLabelAndSpoken(result, primaryAction);
  return {
    matched: Boolean(primaryAction),
    nlu: result,
    action: primaryAction,
    actions,
    isMultiStep: actions.length > 1,
    ...meta,
  };
}

/**
 * Legacy-compatible single-command parser used by fast interim speech processing
 * and unit contracts. Backed by the centralized hybrid NLU classifier.
 */
export function interpretPresentationCommand(transcript, { isPaused = false, preferredLanguage = 'en-IN' } = {}) {
  const res = interpretNaturalCommand(transcript, { isPaused, preferredLanguage, isPresenting: true, hasDeck: true });
  if (!res.matched || !res.action) return null;
  return {
    action: res.action,
    actions: res.actions,
    nlu: res.nlu,
    label: res.label,
    spoken: res.spoken,
  };
}

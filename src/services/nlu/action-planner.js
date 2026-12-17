export const DEFAULT_CONFIDENCE_THRESHOLDS = {
  high: 0.75,
  medium: 0.48,
};

const LIVE_PROJECTOR_ONLY_TYPES = new Set([
  'SLIDEPILOT_PAUSE',
  'SLIDEPILOT_END_PRESENT',
  'SLIDEPILOT_SCREEN_MODE',
  'SLIDEPILOT_TOGGLE_LASER',
  'SLIDEPILOT_TOGGLE_PEN',
  'SLIDEPILOT_PEN_TOOL',
  'SLIDEPILOT_PEN_WIDTH',
  'SLIDEPILOT_TOGGLE_SPOTLIGHT',
  'SLIDEPILOT_CLEAR_ANNOTATIONS',
  'SLIDEPILOT_FOCUS_IMAGE',
]);

const DECK_REQUIRED_VIEW_TYPES = new Set([
  'SLIDEPILOT_ZOOM',
  'SLIDEPILOT_ZOOM_RESET',
  'SLIDEPILOT_PAN',
]);

function dedupeAndResolveConflicts(actions) {
  const seen = new Set();
  const result = [];
  for (const act of actions) {
    if (!act?.type) continue;
    // Last screen mode / pause choice wins if conflicting modes appear in one plan
    if (act.type === 'SLIDEPILOT_SCREEN_MODE') {
      const idx = result.findIndex(a => a.type === 'SLIDEPILOT_SCREEN_MODE');
      if (idx >= 0) result.splice(idx, 1);
    }
    const sig = JSON.stringify(act);
    if (seen.has(sig)) continue;
    seen.add(sig);
    result.push(act);
  }
  return result;
}

/**
 * Validates and builds an execution plan from a classified NLU result,
 * enforcing slide bounds, active presentation checks, conflict prevention,
 * confidence thresholds, and confirmation on destructive actions.
 */
export function buildActionPlan(
  classification,
  sessionContext = {},
  options = {}
) {
  const thresholds = { ...DEFAULT_CONFIDENCE_THRESHOLDS, ...(options.thresholds || {}) };
  const requireEndConfirmation = options.requireEndConfirmation !== false;
  const totalSlides = Number(sessionContext.totalSlides || 0);
  const currentSlide = Number(sessionContext.currentSlide || 1);
  const isPresenting = Boolean(sessionContext.isPresenting);
  const hasDeck = Boolean(sessionContext.hasDeck ?? totalSlides > 0);

  if (!classification || classification.intent === 'UNKNOWN') {
    return {
      status: 'unrecognized',
      intent: 'UNKNOWN',
      actions: [],
      clarificationQuestion: 'I did not quite catch that. Could you rephrase what you want to do or ask?',
    };
  }

  if (classification.negated || classification.intent === 'NEGATED_COMMAND') {
    return {
      status: 'negated',
      intent: 'NEGATED_COMMAND',
      actions: [],
      message: 'Got it — I will not execute that action.',
    };
  }

  // Handle pending confirmation replies ("yes" / "no")
  if (sessionContext.pendingConfirmation) {
    if (classification.intent === 'CONFIRMATION_YES') {
      return {
        status: 'execute',
        intent: sessionContext.pendingConfirmation.intent || 'CONFIRMED_ACTION',
        actions: [sessionContext.pendingConfirmation.action],
        clearPending: true,
      };
    }
    if (classification.intent === 'CONFIRMATION_NO') {
      return {
        status: 'cancelled',
        intent: 'CONFIRMATION_NO',
        actions: [],
        clearPending: true,
        message: 'Okay, cancelled.',
      };
    }
  }

  // Handle greeting / thanks / goodbye without triggering presentation controls
  if (['GREETING', 'THANKS', 'GOODBYE'].includes(classification.intent)) {
    return {
      status: 'reply',
      intent: classification.intent,
      actions: [],
    };
  }

  // Medium-confidence clarification gate
  if (
    classification.needsClarification ||
    (classification.confidence >= thresholds.medium && classification.confidence < thresholds.high)
  ) {
    return {
      status: 'clarify',
      intent: classification.intent,
      actions: [],
      clarificationQuestion:
        classification.clarificationQuestion ||
        'Could you clarify which slide or action you meant?',
      pendingClarification: {
        originalIntent: classification.intent,
        actions: classification.actions || [],
      },
    };
  }

  // Low-confidence non-actionable fragment
  if (classification.confidence < thresholds.medium && classification.actions?.length === 0) {
    return {
      status: 'clarify',
      intent: classification.intent,
      actions: [],
      clarificationQuestion: 'I am not sure what action you meant. Would you like me to explain this slide or move to another slide?',
    };
  }

  const rawActions = Array.isArray(classification.actions) ? classification.actions : [];
  const cleanedActions = dedupeAndResolveConflicts(rawActions);

  // Track simulated slide cursor across multi-step plan validation
  let projectedSlide = currentSlide;

  for (const act of cleanedActions) {
    if (act.type === 'SLIDEPILOT_GOTO') {
      if (!hasDeck || totalSlides <= 0) {
        return {
          status: 'invalid',
          intent: classification.intent,
          actions: [],
          reason: 'Please upload or select a presentation first.',
        };
      }
      if (act.page === 'last') {
        projectedSlide = totalSlides;
      } else if (!Number.isInteger(act.page) || act.page < 1 || act.page > totalSlides) {
        return {
          status: 'invalid',
          intent: classification.intent,
          actions: [],
          reason: `Slide ${act.page} does not exist. This presentation has ${totalSlides} slide${totalSlides === 1 ? '' : 's'}.`,
        };
      } else {
        projectedSlide = act.page;
      }
    }

    if (act.type === 'SLIDEPILOT_NAV') {
      if (!hasDeck || totalSlides <= 0) {
        return {
          status: 'invalid',
          intent: classification.intent,
          actions: [],
          reason: 'Please upload or select a presentation first.',
        };
      }
      const next = projectedSlide + Number(act.delta || 0);
      if (projectedSlide === 1 && act.delta < 0) {
        return {
          status: 'boundary',
          intent: classification.intent,
          actions: [],
          reason: 'We are already on slide 1.',
        };
      }
      if (projectedSlide >= totalSlides && act.delta > 0) {
        return {
          status: 'boundary',
          intent: classification.intent,
          actions: [],
          reason: `We are already on the final slide (slide ${totalSlides}).`,
        };
      }
      projectedSlide = Math.max(1, Math.min(totalSlides, next));
    }

    if (DECK_REQUIRED_VIEW_TYPES.has(act.type) && !isPresenting && !hasDeck) {
      return {
        status: 'invalid',
        intent: classification.intent,
        actions: [],
        reason: 'Please upload or select a presentation first to zoom or pan.',
      };
    }

    if (LIVE_PROJECTOR_ONLY_TYPES.has(act.type) && !isPresenting) {
      return {
        status: 'blocked',
        intent: classification.intent,
        actions: [],
        reason: 'Start the presentation first to control the projector screen or presenter tools.',
      };
    }

    if (act.type === 'SLIDEPILOT_END_PRESENT' && requireEndConfirmation) {
      return {
        status: 'confirm',
        intent: 'END_PRESENTATION',
        actions: [],
        confirmQuestion: 'Are you sure you want to end the presentation? Say or type "yes" to confirm.',
        pendingConfirmation: {
          intent: 'END_PRESENTATION',
          action: act,
        },
      };
    }
  }

  return {
    status: 'execute',
    intent: classification.intent,
    actions: cleanedActions,
    projectedSlide,
    isMultiStep: cleanedActions.length > 1,
    clearPending: Boolean(sessionContext.pendingClarification),
  };
}

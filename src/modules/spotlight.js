export function createSpotlightController(onChange) {
  const state = {
    active: false,
    x: 0.5,
    y: 0.5,
    radius: 0.16, // normalized to stage width
    dimOpacity: 0.72,
  };

  function emit() {
    onChange?.({ ...state });
  }

  return {
    getState: () => ({ ...state }),
    toggle(force) {
      state.active = typeof force === 'boolean' ? force : !state.active;
      emit();
      return state.active;
    },
    move(x, y) {
      if (!state.active) return;
      state.x = Math.max(0.05, Math.min(0.95, x));
      state.y = Math.max(0.05, Math.min(0.95, y));
      emit();
    },
    setRadius(radius) {
      state.radius = Math.max(0.08, Math.min(0.35, Number(radius) || 0.16));
      emit();
    },
  };
}

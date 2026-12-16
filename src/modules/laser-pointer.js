export const LASER_SIZES = {
  sm: 10,
  md: 16,
  lg: 24,
};

export function createLaserController(onChange) {
  const state = {
    active: false,
    visible: false,
    size: 'md',
    x: 0.5,
    y: 0.5,
  };

  function emit() {
    onChange?.({ ...state, pxSize: LASER_SIZES[state.size] || 16 });
  }

  return {
    getState: () => ({ ...state, pxSize: LASER_SIZES[state.size] || 16 }),
    toggle(force) {
      state.active = typeof force === 'boolean' ? force : !state.active;
      if (!state.active) state.visible = false;
      emit();
      return state.active;
    },
    setSize(size) {
      if (LASER_SIZES[size]) {
        state.size = size;
        emit();
      }
    },
    move(x, y) {
      if (!state.active) return;
      state.x = Math.max(0, Math.min(1, x));
      state.y = Math.max(0, Math.min(1, y));
      state.visible = true;
      emit();
    },
    hide() {
      if (!state.visible) return;
      state.visible = false;
      emit();
    },
  };
}

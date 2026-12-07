import { useSettingsStore } from '@/stores/settingsStore';
import type { AnimationSpeed } from '@/types/Settings';

const SPEED_SCALE: Record<AnimationSpeed, number> = {
  off: 0,
  fast: 0.55,
  normal: 1,
  slow: 1.65,
};

export function resolveAnimationScale(speed: AnimationSpeed | undefined): number {
  return SPEED_SCALE[speed ?? 'normal'] ?? 1;
}

export function getAnimDuration(baseMs: number): number {
  const speed = useSettingsStore.getState().animationSpeed ?? 'normal';
  const scale = resolveAnimationScale(speed);
  if (scale <= 0) return 0;
  return Math.max(16, Math.round(baseMs * scale));
}

export function applyAnimationSpeed(speed: AnimationSpeed) {
  const scale = resolveAnimationScale(speed);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.animSpeed = speed;
    root.style.setProperty('--yap-anim-scale', String(scale));
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('yap-anim-speed', speed);
    }
  } catch {
    // ignore storage errors
  }
}

let initialized = false;

export function initAnimationSpeedSync() {
  if (initialized) return;
  initialized = true;

  applyAnimationSpeed(useSettingsStore.getState().animationSpeed ?? 'normal');

  useSettingsStore.subscribe((state, previous) => {
    const next = state.animationSpeed ?? 'normal';
    const prev = previous.animationSpeed ?? 'normal';
    if (next !== prev) {
      applyAnimationSpeed(next);
    }
  });
}

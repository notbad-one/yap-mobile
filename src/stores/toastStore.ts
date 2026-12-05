import { create } from 'zustand';

export type ToastKind = 'info' | 'error' | 'loading' | 'message';

export type ToastItem = {
  id: string;
  kind: ToastKind;
  message: string;
  description?: string;
  exiting: boolean;
};

type ToastState = {
  toasts: ToastItem[];
};

export const useToastStore = create<ToastState>(() => ({
  toasts: [],
}));

const timers = new Map<string, number>();
let seq = 1;

function clearTimer(id: string) {
  const timer = timers.get(id);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    timers.delete(id);
  }
}

export function dismissToast(id?: string) {
  if (!id) {
    for (const key of timers.keys()) clearTimer(key);
    useToastStore.setState({ toasts: [] });
    return;
  }

  clearTimer(id);
  const exists = useToastStore.getState().toasts.some((t) => t.id === id);
  if (!exists) return;

  useToastStore.setState((state) => ({
    toasts: state.toasts.map((t) => (t.id === id ? { ...t, exiting: true } : t)),
  }));

  const removeTimer = window.setTimeout(() => {
    timers.delete(id);
    useToastStore.setState((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  }, 220);
  timers.set(id, removeTimer);
}

export function pushToast(
  kind: ToastKind,
  message: string,
  options?: { description?: string; duration?: number; id?: string },
): string {
  const id = options?.id ?? `toast-${seq++}`;
  clearTimer(id);

  const duration =
    options?.duration ?? (kind === 'loading' ? Infinity : 5000);

  useToastStore.setState((state) => {
    const filtered = state.toasts.filter((t) => t.id !== id);
    const next = [...filtered, { id, kind, message, description: options?.description, exiting: false }];
    while (next.length > 2) {
      const removed = next.shift();
      if (removed) clearTimer(removed.id);
    }
    return { toasts: next };
  });

  if (Number.isFinite(duration) && duration > 0) {
    const timer = window.setTimeout(() => {
      dismissToast(id);
    }, duration);
    timers.set(id, timer);
  }

  return id;
}

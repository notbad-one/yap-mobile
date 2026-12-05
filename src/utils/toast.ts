import { dismissToast, pushToast } from '@/stores/toastStore';

export type ToastOptions = {
  id?: string;
  description?: string;
  duration?: number;
};

const serializeError = (error: unknown) => {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
};

export const toast = {
  info(message: string, options?: ToastOptions): void {
    pushToast('info', message, options);
  },

  error(message: string, error?: unknown, options?: ToastOptions): void {
    pushToast('error', message, {
      ...options,
      description: error === undefined ? options?.description : serializeError(error),
    });
  },

  loading(message: string, options?: ToastOptions): string {
    return pushToast('loading', message, options);
  },

  message(message: string, options?: ToastOptions): void {
    pushToast('message', message, options);
  },

  dismiss(id?: string | number): void {
    dismissToast(id !== undefined ? String(id) : undefined);
  },
};

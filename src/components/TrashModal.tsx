import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'preact/hooks';
import { IconRefresh, IconTrash, IconX } from '@/components/Icons';
import { invalidateCatalog } from '@/hooks/useLibrary';
import type { Track } from '@/types/Track';
import { isTauri } from '@/utils/isTauri';
import { toast } from '@/utils/toast';

type TrashEntry = {
  id: number;
  track: Track;
  removedAt: number;
  expiresAt: number;
};

type TrashState = {
  retentionDays: number;
  entries: TrashEntry[];
};

type TrashModalProps = {
  open: boolean;
  onClose: () => void;
};

const RETENTION_OPTIONS = [7, 14, 30, 90];

const requestAndroidMediaDelete = (paths: string[]): Promise<boolean> => {
  const bridge = (
    window as Window & {
      YapAndroidSystem?: { deleteMediaFiles?: (pathsJson: string, requestId: string) => string };
      __YAP_MEDIA_DELETE_RESULT__?: (id: string, ok: boolean) => void;
    }
  ).YapAndroidSystem;
  if (!bridge?.deleteMediaFiles || paths.length === 0) return Promise.resolve(false);

  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve) => {
    const win = window as Window & {
      __YAP_MEDIA_DELETE_RESULT__?: (id: string, ok: boolean) => void;
    };
    const prev = win.__YAP_MEDIA_DELETE_RESULT__;
    const timeoutId = window.setTimeout(() => {
      win.__YAP_MEDIA_DELETE_RESULT__ = prev;
      resolve(false);
    }, 60_000);
    win.__YAP_MEDIA_DELETE_RESULT__ = (id, ok) => {
      if (id !== requestId) {
        prev?.(id, ok);
        return;
      }
      window.clearTimeout(timeoutId);
      win.__YAP_MEDIA_DELETE_RESULT__ = prev;
      resolve(ok);
    };
    const status = bridge.deleteMediaFiles!(JSON.stringify(paths), requestId);
    if (status === 'deleted') {
      window.clearTimeout(timeoutId);
      win.__YAP_MEDIA_DELETE_RESULT__ = prev;
      resolve(true);
    } else if (status !== 'pending') {
      window.clearTimeout(timeoutId);
      win.__YAP_MEDIA_DELETE_RESULT__ = prev;
      resolve(false);
    }
  });
};

export function TrashModal({ open, onClose }: TrashModalProps) {
  const [data, setData] = useState<TrashState | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!isTauri()) {
      setData({ retentionDays: 30, entries: [] });
      return;
    }
    setLoading(true);
    try {
      const res = await invoke<TrashState>('library_trash_list');
      setData(res);
    } catch (error) {
      toast.error('Не удалось загрузить корзину', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void load();
  }, [open]);

  if (!open) return null;

  const handleRestore = async (id: number) => {
    try {
      await invoke('library_restore_track', { id });
      invalidateCatalog();
      toast.info('Трек восстановлен');
      void load();
    } catch (error) {
      toast.error('Не удалось восстановить трек', error);
    }
  };

  const purgeWithAndroidFallback = async (
    target: { type: 'entry'; id: number } | { type: 'all' },
    paths: string[],
  ) => {
    try {
      await invoke('library_purge_trash', { target });
      return true;
    } catch (error) {
      if (paths.length > 0 && (await requestAndroidMediaDelete(paths))) {
        await invoke('library_purge_trash', { target });
        return true;
      }
      throw error;
    }
  };

  const handlePurgeOne = async (id: number) => {
    const entry = data?.entries.find((item) => item.id === id);
    try {
      await purgeWithAndroidFallback({ type: 'entry', id }, entry ? [entry.track.path] : []);
      toast.info('Трек удалён навсегда');
      void load();
    } catch (error) {
      toast.error('Не удалось удалить трек', error);
    }
  };

  const handlePurgeAll = async () => {
    const paths = data?.entries.map((entry) => entry.track.path) ?? [];
    try {
      await purgeWithAndroidFallback({ type: 'all' }, paths);
      toast.info('Корзина очищена');
      void load();
    } catch (error) {
      toast.error('Не удалось очистить корзину', error);
    }
  };

  const handleRetention = async (days: number) => {
    try {
      await invoke('library_set_trash_retention', { days });
      setData((prev) => (prev ? { ...prev, retentionDays: days } : prev));
      toast.info(`Срок хранения: ${days} дн.`);
    } catch (error) {
      toast.error('Не удалось изменить срок хранения', error);
    }
  };

  return (
    <div
      className="yap-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/70"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="yap-sheet-enter flex max-h-[84dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[14px]"
      >
        <div className="mb-[12px] flex flex-none items-center justify-between">
          <h2 className="m-0 text-[17px] font-medium text-yap-text">Корзина</h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="mb-[12px] flex flex-none items-center justify-between gap-[8px] rounded-[12px] border border-yap-border bg-yap-surface p-[10px]">
          <span className="text-[12px] text-yap-muted">Хранить (дней):</span>
          <div className="flex gap-[4px]">
            {RETENTION_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => void handleRetention(days)}
                className={`h-[30px] rounded-[8px] px-[10px] text-[12px] font-medium ${
                  data?.retentionDays === days
                    ? 'bg-yap-accent text-white'
                    : 'bg-yap-hover text-yap-muted'
                }`}
              >
                {days}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-[12px] min-h-[160px] flex-1 overflow-y-auto [scrollbar-width:none]">
          {loading ? (
            <div className="flex h-[140px] items-center justify-center text-yap-muted">
              <span className="kit-spinner" />
            </div>
          ) : !data || data.entries.length === 0 ? (
            <div className="flex h-[140px] items-center justify-center text-[13px] text-yap-muted">
              Корзина пуста
            </div>
          ) : (
            <div className="flex flex-col gap-[6px]">
              {data.entries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-[10px] rounded-[12px] border border-yap-border bg-yap-surface px-[12px] py-[10px]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[14px] font-medium text-yap-text">
                      {entry.track.name}
                    </p>
                    <p className="m-0 truncate text-[12px] text-yap-muted">
                      {entry.track.artists.join(', ') || 'Неизвестный исполнитель'}
                    </p>
                  </div>
                  <div className="flex flex-none gap-[6px]">
                    <button
                      type="button"
                      aria-label="Восстановить"
                      onClick={() => void handleRestore(entry.id)}
                      className="flex h-[34px] w-[34px] items-center justify-center rounded-[8px] bg-yap-active-row text-yap-accent-light"
                    >
                      <IconRefresh size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label="Удалить навсегда"
                      onClick={() => void handlePurgeOne(entry.id)}
                      className="flex h-[34px] w-[34px] items-center justify-center rounded-[8px] bg-yap-danger-soft text-yap-danger-text"
                    >
                      <IconTrash size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {data && data.entries.length > 0 && (
          <button
            type="button"
            onClick={() => void handlePurgeAll()}
            className="h-[46px] w-full flex-none rounded-[12px] bg-yap-danger text-[14px] font-medium text-white"
          >
            Очистить корзину ({data.entries.length})
          </button>
        )}
      </div>
    </div>
  );
}

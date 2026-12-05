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

  const handlePurgeOne = async (id: number) => {
    try {
      await invoke('library_purge_trash', { target: { type: 'entry', id } });
      toast.info('Трек удалён навсегда');
      void load();
    } catch (error) {
      toast.error('Не удалось удалить трек', error);
    }
  };

  const handlePurgeAll = async () => {
    try {
      await invoke('library_purge_trash', { target: { type: 'all' } });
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
        className="yap-sheet-enter flex max-h-[84dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-[#27272a] bg-[#141418] px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[14px]"
      >
        <div className="mb-[12px] flex flex-none items-center justify-between">
          <h2 className="m-0 text-[17px] font-medium text-[#fafafa]">Корзина</h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full text-[#a1a1aa] hover:bg-[#27272a]"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="mb-[12px] flex flex-none items-center justify-between gap-[8px] rounded-[12px] border border-[#1c1c20] bg-[#101012] p-[10px]">
          <span className="text-[12px] text-[#a1a1aa]">Хранить (дней):</span>
          <div className="flex gap-[4px]">
            {RETENTION_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => void handleRetention(days)}
                className={`h-[30px] rounded-[8px] px-[10px] text-[12px] font-medium ${
                  data?.retentionDays === days
                    ? 'bg-[#2f4bbe] text-[#fafafa]'
                    : 'bg-[#1c1c1f] text-[#a1a1aa]'
                }`}
              >
                {days}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-[12px] min-h-[160px] flex-1 overflow-y-auto [scrollbar-width:none]">
          {loading ? (
            <div className="flex h-[140px] items-center justify-center text-[#a1a1aa]">
              <span className="kit-spinner" />
            </div>
          ) : !data || data.entries.length === 0 ? (
            <div className="flex h-[140px] items-center justify-center text-[13px] text-[#a1a1aa]">
              Корзина пуста
            </div>
          ) : (
            <div className="flex flex-col gap-[6px]">
              {data.entries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-[10px] rounded-[12px] border border-[#1c1c20] bg-[#101012] px-[12px] py-[10px]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[14px] font-medium text-[#fafafa]">
                      {entry.track.name}
                    </p>
                    <p className="m-0 truncate text-[12px] text-[#a1a1aa]">
                      {entry.track.artists.join(', ') || 'Неизвестный исполнитель'}
                    </p>
                  </div>
                  <div className="flex flex-none gap-[6px]">
                    <button
                      type="button"
                      aria-label="Восстановить"
                      onClick={() => void handleRestore(entry.id)}
                      className="flex h-[34px] w-[34px] items-center justify-center rounded-[8px] bg-[#181c29] text-[#6e8bf5]"
                    >
                      <IconRefresh size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label="Удалить навсегда"
                      onClick={() => void handlePurgeOne(entry.id)}
                      className="flex h-[34px] w-[34px] items-center justify-center rounded-[8px] bg-[#2a1618] text-[#fca5a5]"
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
            className="h-[46px] w-full flex-none rounded-[12px] bg-[#dc2626] text-[14px] font-medium text-[#fafafa]"
          >
            Очистить корзину ({data.entries.length})
          </button>
        )}
      </div>
    </div>
  );
}

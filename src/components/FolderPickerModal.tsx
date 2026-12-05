import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'preact/hooks';
import { IconChevronLeft, IconFolder, IconX } from '@/components/Icons';

type DirectoryEntry = {
  name: string;
  path: string;
};

type DirectoryListing = {
  path: string;
  parent: string | null;
  folders: DirectoryEntry[];
  audioCount: number;
};

type FolderPickerModalProps = {
  open: boolean;
  onClose: () => void;
  onSelect: (folderPath: string) => void;
};

const QUICK_ROOTS = [
  { label: 'Память', path: '/storage/emulated/0' },
  { label: 'Music', path: '/storage/emulated/0/Music' },
  { label: 'Download', path: '/storage/emulated/0/Download' },
];

export function FolderPickerModal({ open, onClose, onSelect }: FolderPickerModalProps) {
  const [listing, setListing] = useState<DirectoryListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDir = async (path?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await invoke<DirectoryListing>('list_directory', { path: path ?? null });
      setListing(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void loadDir();
  }, [open]);

  if (!open) return null;

  const currentPath = listing?.path ?? '/storage/emulated/0';

  return (
    <div
      className="yap-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/70"
      onClick={onClose}
    >
      <div
        className="yap-sheet-enter flex max-h-[84dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[14px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-[10px] flex flex-none items-center justify-between">
          <h2 className="m-0 text-[16px] font-medium text-yap-text">Выберите папку с музыкой</h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            className="flex h-[32px] w-[32px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated hover:text-yap-text"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="mb-[10px] flex flex-none gap-[6px] overflow-x-auto [scrollbar-width:none]">
          {QUICK_ROOTS.map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => void loadDir(item.path)}
              className={`h-[30px] flex-none rounded-full border px-[12px] text-[12px] font-medium transition-colors ${
                currentPath === item.path
                  ? 'border-yap-accent bg-yap-accent text-white'
                  : 'border-yap-border-strong bg-yap-surface text-yap-muted hover:text-yap-text'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="mb-[10px] flex flex-none items-center gap-[8px] rounded-[10px] border border-yap-border bg-yap-surface px-[10px] py-[8px]">
          {listing?.parent && (
            <button
              type="button"
              aria-label="На уровень выше"
              onClick={() => void loadDir(listing.parent!)}
              className="flex h-[28px] w-[28px] flex-none items-center justify-center rounded-[8px] bg-yap-hover text-yap-text hover:bg-yap-elevated"
            >
              <IconChevronLeft size={16} />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[12px] font-medium text-yap-text">{currentPath}</p>
            <p className="m-0 text-[11px] text-yap-muted">
              {listing
                ? `Папок: ${listing.folders.length}${listing.audioCount > 0 ? ` · Аудиофайлов: ${listing.audioCount}` : ''}`
                : 'Загрузка...'}
            </p>
          </div>
        </div>

        <div className="mb-[12px] min-h-[180px] flex-1 overflow-y-auto rounded-[12px] border border-yap-border bg-yap-surface p-[6px] [scrollbar-width:none]">
          {loading ? (
            <div className="flex h-[160px] items-center justify-center gap-[8px] text-[13px] text-yap-muted">
              <span className="kit-spinner" />
              <span>Открываем директорию...</span>
            </div>
          ) : error ? (
            <div className="flex h-[160px] flex-col items-center justify-center gap-[8px] px-[12px] text-center">
              <p className="m-0 text-[13px] text-yap-danger-text">{error}</p>
              <button
                type="button"
                onClick={() => void loadDir('/storage/emulated/0')}
                className="h-[34px] rounded-[8px] bg-yap-elevated px-[14px] text-[12px] text-yap-text"
              >
                В корень памяти
              </button>
            </div>
          ) : listing && listing.folders.length === 0 ? (
            <div className="flex h-[160px] flex-col items-center justify-center gap-[4px] text-center text-[13px] text-yap-muted">
              <span>В этой папке нет подпапок</span>
              {listing.audioCount > 0 && (
                <span className="text-[12px] text-yap-accent-light">
                  Найдено аудиофайлов: {listing.audioCount}
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-[2px]">
              {listing?.folders.map((folder) => (
                <button
                  key={folder.path}
                  type="button"
                  onClick={() => void loadDir(folder.path)}
                  className="flex h-[44px] w-full items-center gap-[10px] rounded-[10px] px-[10px] text-left transition-colors hover:bg-yap-hover"
                >
                  <IconFolder size={18} className="flex-none text-yap-accent" />
                  <span className="min-w-0 flex-1 truncate text-[14px] text-yap-text">
                    {folder.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={!listing || loading}
          onClick={() => {
            if (!listing) return;
            onSelect(listing.path);
            onClose();
          }}
          className="h-[46px] w-full flex-none rounded-[12px] bg-yap-accent text-[14px] font-medium text-white transition-colors hover:bg-yap-accent-hover disabled:opacity-50"
        >
          Выбрать эту папку
        </button>
      </div>
    </div>
  );
}

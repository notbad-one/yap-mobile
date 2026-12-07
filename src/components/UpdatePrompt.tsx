import { useRef } from 'preact/hooks';
import { IconRefresh } from '@/components/Icons';
import { useAnimatedSheet } from '@/hooks/useAnimatedSheet';
import { type UpdateInfo, useUpdaterStore } from '@/stores/updaterStore';

function formatMb(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function UpdatePrompt() {
  const availableUpdate = useUpdaterStore((s) => s.availableUpdate);
  const promptOpen = useUpdaterStore((s) => s.promptOpen);
  const downloading = useUpdaterStore((s) => s.downloading);
  const downloadedBytes = useUpdaterStore((s) => s.downloadedBytes);
  const totalBytes = useUpdaterStore((s) => s.totalBytes);
  const installUpdate = useUpdaterStore((s) => s.installUpdate);
  const dismissPrompt = useUpdaterStore((s) => s.dismissPrompt);

  const lastUpdateRef = useRef<UpdateInfo | null>(availableUpdate);
  if (availableUpdate?.hasUpdate) {
    lastUpdateRef.current = availableUpdate;
  }

  const isOpen = promptOpen && Boolean(availableUpdate?.hasUpdate);
  const {
    rendered,
    requestClose,
    backdropClass,
    backdropStyle,
    sheetEnterClass,
    sheetProps,
    sheetStyle,
  } = useAnimatedSheet({
    open: isOpen,
    onClose: dismissPrompt,
    swipeThreshold: 48,
    swipeDisabled: downloading,
  });

  const info = (availableUpdate?.hasUpdate ? availableUpdate : lastUpdateRef.current) ?? null;
  if (!rendered || !info) return null;

  const total = totalBytes ?? info.assetSize;
  const percent =
    total && total > 0 ? Math.min(100, Math.round((downloadedBytes / total) * 100)) : null;

  return (
    <div
      style={backdropStyle}
      className={`${backdropClass} fixed inset-0 z-50 flex touch-none items-end justify-center bg-black/70`}
      onClick={() => {
        if (!downloading) requestClose();
      }}
    >
      <div
        {...sheetProps}
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
        className={`${sheetEnterClass} flex max-h-[84dvh] w-full max-w-[480px] touch-none flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[10px]`}
      >
        <div className="mx-auto mb-[14px] h-[4px] w-[38px] flex-none rounded-full bg-yap-pill" />

        <div className="mb-[10px] flex flex-none items-center gap-[10px]">
          <div className="flex h-[42px] w-[42px] flex-none items-center justify-center rounded-[12px] bg-yap-accent/20 text-yap-accent-light">
            <IconRefresh size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[16px] font-medium text-yap-text">
              Доступно обновление v{info.latestVersion}
            </p>
            <p className="m-0 mt-[2px] text-[12px] text-yap-muted">
              Текущая версия v{info.currentVersion}
              {info.assetSize ? ` · ${formatMb(info.assetSize)}` : ''}
            </p>
          </div>
        </div>

        {info.notes && (
          <div
            data-update-notes
            className="mb-[12px] min-h-0 max-h-[38dvh] overflow-y-auto overscroll-contain touch-pan-y rounded-[12px] border border-yap-border bg-yap-surface px-[12px] py-[10px] [scrollbar-width:thin]"
          >
            <p className="m-0 whitespace-pre-wrap break-words text-[13px] leading-[1.45] text-yap-muted">
              {info.notes}
            </p>
          </div>
        )}

        {downloading && (
          <div className="mb-[12px] flex flex-none flex-col gap-[6px]">
            <div className="h-[6px] w-full overflow-hidden rounded-full bg-yap-elevated">
              <div
                className="h-full rounded-full bg-yap-accent transition-[width] duration-150 ease-out"
                style={{ width: `${percent ?? 15}%` }}
              />
            </div>
            <div className="flex justify-between text-[12px] text-yap-muted">
              <span>Загрузка APK...</span>
              <span>
                {formatMb(downloadedBytes)}
                {total ? ` / ${formatMb(total)} (${percent}%)` : ''}
              </span>
            </div>
          </div>
        )}

        <div className="flex gap-[8px]">
          <button
            type="button"
            disabled={downloading}
            onClick={() => requestClose()}
            className="h-[44px] flex-1 rounded-[12px] border border-yap-border-strong bg-yap-window text-[14px] font-medium text-yap-text hover:bg-yap-hover disabled:opacity-50"
          >
            Позже
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={() => void installUpdate()}
            className="flex h-[44px] flex-1 items-center justify-center gap-[8px] rounded-[12px] bg-yap-accent text-[14px] font-medium text-white hover:bg-yap-accent-hover disabled:opacity-80"
          >
            {downloading && <span className="kit-spinner text-[14px]" />}
            <span>Обновить</span>
          </button>
        </div>
      </div>
    </div>
  );
}

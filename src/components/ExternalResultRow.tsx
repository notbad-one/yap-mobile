import { useRef, useState } from 'preact/hooks';
import { IconDownload, IconPause, IconPlay, IconTrack, IconX } from '@/components/Icons';
import { type AudioPreview } from '@/stores/playerStore';
import { type Track } from '@/types/Track';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';
import { formatDownloadProgress } from '@/utils/musicDownload';
import { type MusicDownloadProgress, type MusicSearchResult } from '@/utils/ytDlp';

type Props = {
  result: MusicSearchResult;
  existing?: Track;
  downloading?: MusicDownloadProgress;
  preview?: AudioPreview | null;
  isPreviewTarget?: boolean;
  busy: boolean;
  onSelect: () => void;
  onCancel: () => void;
  onPreview?: () => void;
  onPreviewSeek?: (position: number) => void;
};

export function ExternalResultRow({
  result,
  existing,
  downloading,
  preview,
  isPreviewTarget = false,
  busy,
  onSelect,
  onCancel,
  onPreview,
  onPreviewSeek,
}: Props) {
  const [draggingTime, setDraggingTime] = useState<number | null>(null);
  const draggingTimeRef = useRef<number | null>(null);

  const durationLabel =
    result.duration && result.duration > 0 ? formatPlaybackTime(result.duration) : null;
  const percent =
    downloading?.phase === 'downloading' && downloading.percent !== null
      ? Math.max(0, Math.min(100, downloading.percent))
      : null;

  const activePreview = isPreviewTarget && preview ? preview : null;
  const previewLoading = Boolean(activePreview?.loading);
  const previewPlaying = Boolean(activePreview && !activePreview.loading && activePreview.playing);
  const previewDuration = activePreview?.duration ?? 0;
  const previewPosition = draggingTime ?? activePreview?.position ?? 0;
  const previewProgress =
    previewDuration > 0
      ? Math.min(100, Math.max(0, (previewPosition / previewDuration) * 100))
      : 0;

  const commitPreviewSeek = () => {
    const target = draggingTimeRef.current;
    draggingTimeRef.current = null;
    setDraggingTime(null);
    if (target !== null && activePreview && !activePreview.loading) {
      onPreviewSeek?.(target);
    }
  };

  return (
    <div
      className={`flex flex-col gap-[6px] rounded-[12px] border p-[10px] transition-colors ${
        activePreview
          ? 'border-yap-accent/60 bg-yap-active-row/35'
          : 'border-yap-border bg-yap-surface'
      }`}
    >
      <div className="flex items-center gap-[10px]">
        {!existing && onPreview ? (
          <button
            type="button"
            onClick={onPreview}
            aria-label={
              previewLoading
                ? 'Отменить предпросмотр'
                : previewPlaying
                  ? 'Пауза предпросмотра'
                  : 'Прослушать перед скачиванием'
            }
            className="relative flex h-[44px] w-[44px] flex-none items-center justify-center overflow-hidden rounded-[8px] bg-yap-surface-alt text-yap-muted active:scale-95"
          >
            {result.thumbnail ? (
              <img
                src={result.thumbnail}
                alt={result.title}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <IconTrack size={18} />
            )}
            <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white">
              {previewLoading ? (
                <span className="kit-spinner text-[14px]" />
              ) : previewPlaying ? (
                <IconPause size={16} />
              ) : (
                <IconPlay size={16} />
              )}
            </span>
          </button>
        ) : (
          <div className="relative flex h-[44px] w-[44px] flex-none items-center justify-center overflow-hidden rounded-[8px] bg-yap-surface-alt text-yap-muted">
            {result.thumbnail ? (
              <img
                src={result.thumbnail}
                alt={result.title}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <IconTrack size={18} />
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onSelect}
          disabled={!existing && busy && !downloading}
          className="min-w-0 flex-1 text-left disabled:opacity-60"
        >
          <p className="m-0 truncate text-[14px] font-medium text-yap-text">{result.title}</p>
          <p className="m-0 truncate text-[12px] text-yap-muted">
            {[
              result.artist,
              durationLabel,
              existing
                ? 'В медиатеке'
                : downloading
                  ? formatDownloadProgress(downloading)
                  : previewLoading
                    ? 'Загрузка превью...'
                    : activePreview
                      ? `${formatPlaybackTime(previewPosition)}${previewDuration > 0 ? ` / ${formatPlaybackTime(previewDuration)}` : ''}`
                      : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </button>

        {!existing && onPreview && (
          <button
            type="button"
            onClick={onPreview}
            aria-label={
              previewLoading
                ? 'Отменить предпросмотр'
                : previewPlaying
                  ? 'Пауза предпросмотра'
                  : 'Прослушать перед скачиванием'
            }
            className={`flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[8px] transition-colors ${
              activePreview
                ? 'bg-yap-accent text-white'
                : 'border border-yap-border bg-yap-surface-alt text-yap-text hover:bg-yap-hover'
            }`}
          >
            {previewLoading ? (
              <span className="kit-spinner text-[14px]" />
            ) : previewPlaying ? (
              <IconPause size={15} />
            ) : (
              <IconPlay size={15} />
            )}
          </button>
        )}

        {downloading ? (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Отменить скачивание"
            className="flex h-[34px] flex-none items-center gap-[4px] rounded-[8px] bg-yap-danger-soft px-[10px] text-[12px] font-medium text-yap-danger-text"
          >
            <IconX size={14} />
            <span>Отмена</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onSelect}
            disabled={!existing && busy}
            aria-label={existing ? 'Воспроизвести' : 'Скачать и воспроизвести'}
            className="flex h-[34px] flex-none items-center gap-[5px] rounded-[8px] bg-yap-active-row px-[10px] text-[12px] font-medium text-yap-accent-light disabled:opacity-50"
          >
            {existing ? <IconPlay size={14} /> : <IconDownload size={14} />}
            <span>{existing ? 'Играть' : 'Скачать'}</span>
          </button>
        )}
      </div>

      {activePreview && !activePreview.loading && previewDuration > 0 && (
        <div className="relative flex h-[18px] items-center">
          <div className="h-[4px] w-full overflow-hidden rounded-full bg-yap-elevated">
            <div
              className="h-full w-full origin-left rounded-full bg-yap-accent"
              style={{ transform: `scaleX(${previewProgress / 100})` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={previewDuration}
            step={0.2}
            value={previewPosition}
            aria-label="Позиция предпросмотра"
            onInput={(e) => {
              const pos = Number((e.target as HTMLInputElement).value);
              draggingTimeRef.current = pos;
              setDraggingTime(pos);
            }}
            onPointerUp={commitPreviewSeek}
            onTouchEnd={commitPreviewSeek}
            onPointerCancel={commitPreviewSeek}
            onKeyUp={commitPreviewSeek}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>
      )}

      {downloading && (
        <div className="h-[3px] w-full overflow-hidden rounded-full bg-yap-surface-alt">
          {percent !== null ? (
            <div
              className="h-full rounded-full bg-yap-accent transition-[width] duration-150"
              style={{ width: `${percent}%` }}
            />
          ) : (
            <div className="h-full w-1/3 animate-pulse rounded-full bg-yap-accent" />
          )}
        </div>
      )}
    </div>
  );
}

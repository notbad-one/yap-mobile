import { useRef, useState } from 'preact/hooks';
import { IconDownload, IconPause, IconPlay, IconX } from '@/components/Icons';
import { closePreview, seekPreview, setPreviewPlaying, usePlayerStore } from '@/stores/playerStore';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';
import { downloadAndPlayMusic, useMusicDownload } from '@/utils/musicDownload';
import { useMusicPreview } from '@/utils/musicPreview';

export function PreviewBar() {
  const preview = usePlayerStore((s) => s.preview);
  const previewResult = useMusicPreview((s) => s.result);
  const activeDownload = useMusicDownload((s) => s.active);
  const [draggingTime, setDraggingTime] = useState<number | null>(null);
  const draggingTimeRef = useRef<number | null>(null);

  if (!preview) return null;

  const duration = preview.duration ?? 0;
  const position = draggingTime ?? preview.position;
  const progress =
    duration > 0 ? Math.min(100, Math.max(0, (position / duration) * 100)) : 0;

  const commitSeek = () => {
    const target = draggingTimeRef.current;
    draggingTimeRef.current = null;
    setDraggingTime(null);
    if (target !== null && !preview.loading) {
      seekPreview(preview.id, target);
    }
  };

  return (
    <div className="flex w-full flex-col gap-[6px] rounded-[16px] border border-yap-accent/40 bg-yap-window px-[12px] py-[9px]">
      <div className="flex items-center gap-[10px]">
        {preview.loading ? (
          <div className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-full bg-yap-active-row text-yap-accent-light">
            <span className="kit-spinner text-[16px]" />
          </div>
        ) : (
          <button
            type="button"
            aria-label={preview.playing ? 'Пауза предпросмотра' : 'Воспроизвести предпросмотр'}
            onClick={() => setPreviewPlaying(preview.id, !preview.playing)}
            className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-full bg-yap-accent text-white active:scale-95"
          >
            {preview.playing ? <IconPause size={16} /> : <IconPlay size={16} />}
          </button>
        )}

        <div className="min-w-0 flex-1">
          <p className="m-0 truncate text-[13px] font-medium leading-[1.2] text-yap-text">
            {preview.title}
          </p>
          <p className="m-0 mt-[2px] truncate text-[11px] leading-[1.2] text-yap-muted">
            {preview.loading
              ? 'Загрузка превью...'
              : [
                  preview.artist || 'Предпросмотр',
                  duration > 0
                    ? `${formatPlaybackTime(position)} / ${formatPlaybackTime(duration)}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
          </p>
        </div>

        {previewResult && (
          <button
            type="button"
            aria-label="Скачать трек"
            disabled={activeDownload !== null}
            onClick={() => void downloadAndPlayMusic(previewResult)}
            className="flex h-[30px] flex-none items-center gap-[4px] rounded-[8px] bg-yap-active-row px-[9px] text-[12px] font-medium text-yap-accent-light disabled:opacity-50"
          >
            <IconDownload size={14} />
            <span>Скачать</span>
          </button>
        )}

        <button
          type="button"
          aria-label="Закрыть предпросмотр"
          onClick={() => closePreview(preview.id)}
          className="flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full text-yap-muted hover:bg-yap-hover hover:text-yap-text"
        >
          <IconX size={16} />
        </button>
      </div>

      {!preview.loading && duration > 0 && (
        <div className="relative flex h-[16px] items-center">
          <div className="h-[4px] w-full overflow-hidden rounded-full bg-yap-elevated">
            <div
              className="h-full w-full origin-left rounded-full bg-yap-accent"
              style={{ transform: `scaleX(${progress / 100})` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={duration}
            step={0.2}
            value={position}
            aria-label="Позиция предпросмотра"
            onInput={(e) => {
              const pos = Number((e.target as HTMLInputElement).value);
              draggingTimeRef.current = pos;
              setDraggingTime(pos);
            }}
            onPointerUp={commitSeek}
            onTouchEnd={commitSeek}
            onPointerCancel={commitSeek}
            onKeyUp={commitSeek}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>
      )}
    </div>
  );
}

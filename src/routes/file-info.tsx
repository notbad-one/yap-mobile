import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'preact/hooks';
import { IconChevronDown, IconEdit, IconFolder } from '@/components/Icons';
import { PlayerBottomNav } from '@/components/PlayerBottomNav';
import { TrackArtwork } from '@/components/TrackArtwork';
import { useSwipeDown } from '@/hooks/useSwipeDown';
import { usePlayerStore } from '@/stores/playerStore';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';
import { isTauri } from '@/utils/isTauri';
import { getLastLibraryPath } from '@/utils/playerNavigation';
import { getWebFileInfo } from '@/utils/webLibrary';

export const Route = createFileRoute('/file-info')({
  component: FileInfoPage,
});

type AudioInfo = {
  format: string;
  codec: string | null;
  bitrateKbps: number | null;
  sampleRateHz: number | null;
  bitDepth: number | null;
};

type TrackFileInfo = {
  size: number;
  format: string;
};

function formatFileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

function FileInfoPage() {
  const navigate = useNavigate();
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const openEdit = useTrackActionsStore((s) => s.openEdit);

  const [audioInfo, setAudioInfo] = useState<AudioInfo | null>(null);
  const [fileInfo, setFileInfo] = useState<TrackFileInfo | null>(null);

  useEffect(() => {
    if (!currentTrackPath) return;
    if (!isTauri()) {
      const webInfo = getWebFileInfo(currentTrackPath);
      if (webInfo) {
        setFileInfo(webInfo);
        setAudioInfo({ format: webInfo.format, codec: webInfo.format, bitrateKbps: null, sampleRateHz: null, bitDepth: null });
      }
      return;
    }
    let active = true;
    void invoke<AudioInfo>('track_audio_info', { path: currentTrackPath })
      .then((info) => {
        if (active) setAudioInfo(info);
      })
      .catch(() => undefined);
    void invoke<TrackFileInfo>('track_file_info', { path: currentTrackPath })
      .then((info) => {
        if (active) setFileInfo(info);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [currentTrackPath]);

  const title = currentTrack?.name ?? 'Нет активного трека';
  const subtitle = [
    currentTrack?.artists?.join(', '),
    currentTrack?.album ? `${currentTrack.album}${currentTrack.year ? ` (${currentTrack.year})` : ''}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const formatLabel = audioInfo?.format ?? fileInfo?.format ?? '—';
  const bitDepthLabel = audioInfo?.bitDepth ? `${audioInfo.bitDepth}-bit` : '—';
  const sampleRateLabel = audioInfo?.sampleRateHz
    ? `${(audioInfo.sampleRateHz / 1000).toFixed(1).replace(/\.0$/, '')} kHz`
    : '—';
  const { swipeProps, swipeStyle } = useSwipeDown({
    onDismiss: () => void navigate({ to: '/player', replace: true }),
  });

  return (
    <main
      {...swipeProps}
      style={swipeStyle}
      className="flex h-full flex-col justify-between px-[16px] pb-[max(18px,env(safe-area-inset-bottom))] pt-[6px]"
    >
      <div className="mx-auto mb-[4px] h-[4px] w-[36px] flex-none rounded-full bg-[#27272a]" />
      <div className="flex h-[44px] flex-none items-center justify-between">
        <div className="flex items-center gap-[10px]">
          <button
            type="button"
            aria-label="Свернуть плеер"
            onClick={() => void navigate({ to: getLastLibraryPath(), replace: true })}
            className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[#101012]/65 text-[#fafafa] hover:bg-[#1c1c1f]"
          >
            <IconChevronDown size={20} />
          </button>
          <h1 className="m-0 text-[18px] font-medium text-[#fafafa]">О файле</h1>
        </div>

        <button
          type="button"
          disabled={!currentTrack}
          onClick={() => {
            if (currentTrack) openEdit(currentTrack);
          }}
          className="flex h-[36px] items-center gap-[6px] rounded-full border border-[#27272a] bg-[#18181b] px-[14px] text-[13px] font-medium text-[#fafafa] hover:bg-[#27272a] disabled:opacity-50"
        >
          <IconEdit size={13} />
          <span>Теги</span>
        </button>
      </div>

      <div className="my-[10px] flex min-h-0 flex-1 flex-col gap-[10px] overflow-y-auto [scrollbar-width:none]">
        <div className="flex items-center gap-[12px] rounded-[14px] border border-[#1c1c1f] bg-[#101012] p-[12px]">
          <TrackArtwork path={currentTrackPath} active size={42} iconSize={20} />
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[15px] font-medium text-[#fafafa]">{title}</p>
            <p className="m-0 truncate text-[12px] text-[#a1a1aa]">{subtitle || '—'}</p>
          </div>
        </div>

        <section className="flex flex-col gap-[12px] rounded-[16px] border border-[#1c1c1f] bg-[#101012] p-[16px]">
          <h2 className="m-0 text-[15px] font-medium text-[#fafafa]">Аудиопоток</h2>
          <div className="grid grid-cols-3 gap-[8px]">
            <div className="flex flex-col items-center justify-center rounded-[12px] border border-[#2f4bbe]/30 bg-[#141418] p-[10px]">
              <span className="text-[15px] font-medium text-[#6e8bf5]">{formatLabel}</span>
              <span className="text-[11px] text-[#a1a1aa]">Формат</span>
            </div>
            <div className="flex flex-col items-center justify-center rounded-[12px] border border-[#2f4bbe]/30 bg-[#141418] p-[10px]">
              <span className="text-[15px] font-medium text-[#6e8bf5]">{bitDepthLabel}</span>
              <span className="text-[11px] text-[#a1a1aa]">Разрядность</span>
            </div>
            <div className="flex flex-col items-center justify-center rounded-[12px] border border-[#2f4bbe]/30 bg-[#141418] p-[10px]">
              <span className="text-[15px] font-medium text-[#6e8bf5]">{sampleRateLabel}</span>
              <span className="text-[11px] text-[#a1a1aa]">Частота</span>
            </div>
          </div>

          <div className="flex flex-col gap-[8px] text-[13px]">
            <div className="flex justify-between">
              <span className="text-[#a1a1aa]">Битрейт</span>
              <span className="text-[#fafafa]">
                {audioInfo?.bitrateKbps ? `${audioInfo.bitrateKbps} kbps` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#a1a1aa]">Кодек</span>
              <span className="text-[#fafafa]">{audioInfo?.codec ?? formatLabel}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#a1a1aa]">Длительность</span>
              <span className="text-[#fafafa]">
                {currentTrack?.duration ? formatPlaybackTime(currentTrack.duration) : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#a1a1aa]">Размер файла</span>
              <span className="text-[#fafafa]">
                {fileInfo?.size ? formatFileSize(fileInfo.size) : '—'}
              </span>
            </div>
          </div>
        </section>

        <section className="flex flex-col gap-[10px] rounded-[16px] border border-[#1c1c1f] bg-[#101012] p-[16px] text-[13px]">
          <h2 className="m-0 text-[15px] font-medium text-[#fafafa]">Метаданные и теги</h2>
          <div className="flex justify-between">
            <span className="text-[#a1a1aa]">Альбом</span>
            <span className="text-[#fafafa]">{currentTrack?.album ?? '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#a1a1aa]">Год</span>
            <span className="text-[#fafafa]">{currentTrack?.year ?? '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#a1a1aa]">Жанр</span>
            <span className="text-[#fafafa]">{currentTrack?.genre ?? '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#a1a1aa]">Номер трека</span>
            <span className="text-[#fafafa]">{currentTrack?.trackNumber ?? '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#a1a1aa]">ReplayGain</span>
            <span className="text-[#fafafa]">
              {currentTrack?.replayGainDb !== null && currentTrack?.replayGainDb !== undefined
                ? `${currentTrack.replayGainDb.toFixed(1)} dB`
                : '—'}
            </span>
          </div>
        </section>

        <section className="flex flex-col gap-[6px] rounded-[16px] border border-[#1c1c1f] bg-[#101012] p-[16px]">
          <div className="flex items-center gap-[8px]">
            <IconFolder size={16} className="text-[#2f4bbe]" />
            <span className="text-[14px] font-medium text-[#fafafa]">Расположение файла</span>
          </div>
          <p className="m-0 break-all text-[12px] text-[#a1a1aa]">
            {currentTrackPath ?? '—'}
          </p>
        </section>
      </div>

      <PlayerBottomNav />
    </main>
  );
}

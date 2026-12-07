import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  IconChevronDown,
  IconEdit,
  IconPause,
  IconPlay,
  IconRefresh,
  IconRepeat,
  IconShuffle,
  IconSkipBack,
  IconSkipForward,
  IconX,
} from '@/components/Icons';
import { PlayerBottomNav } from '@/components/PlayerBottomNav';
import { TrackArtwork } from '@/components/TrackArtwork';
import { invalidateCatalog } from '@/hooks/useLibrary';
import { useSwipeDown } from '@/hooks/useSwipeDown';
import { usePlayerStore } from '@/stores/playerStore';
import { geniusReady, useSettingsStore } from '@/stores/settingsStore';
import { geniusError, geniusLyrics } from '@/utils/genius';
import { getAnimDuration } from '@/utils/animation';
import { isTauri } from '@/utils/isTauri';
import { getLastLibraryPath } from '@/utils/playerNavigation';
import { toast } from '@/utils/toast';

export const Route = createFileRoute('/lyrics')({
  component: LyricsPage,
});

type LyricLine = { time: number | null; text: string };

const LRC_LINE = /^\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/;

function parseLyrics(rawLines: string[]): LyricLine[] {
  const parsed: LyricLine[] = [];
  for (const raw of rawLines) {
    for (const line of raw.split(/\r?\n/)) {
      const match = LRC_LINE.exec(line.trim());
      if (match) {
        const min = Number(match[1]);
        const sec = Number(match[2]);
        const frac = match[3] ? Number(match[3].padEnd(3, '0')) / 1000 : 0;
        const text = match[4].trim();
        if (text) parsed.push({ time: min * 60 + sec + frac, text });
      } else if (line.trim()) {
        parsed.push({ time: null, text: line.trim() });
      }
    }
  }
  return parsed;
}

function LyricsPage() {
  const navigate = useNavigate();
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const playing = usePlayerStore((s) => s.playing);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const setPlaying = usePlayerStore((s) => s.setPlaying);
  const playNext = usePlayerStore((s) => s.playNext);
  const playPrevious = usePlayerStore((s) => s.playPrevious);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const commitSeek = usePlayerStore((s) => s.commitSeek);
  const settings = useSettingsStore();

  const [externalRaw, setExternalRaw] = useState<string | null>(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const [fetching, setFetching] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorText, setEditorText] = useState('');
  const [saving, setSaving] = useState(false);

  const lyricsScrollRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Map<number, HTMLButtonElement | null>>(new Map());
  const manualScrollUntilRef = useRef(0);
  const centeredOpenKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setOffsetMs(currentTrack?.lyricsOffsetMs ?? 0);
  }, [currentTrack?.id, currentTrack?.lyricsOffsetMs]);

  useEffect(() => {
    if (!currentTrackPath || !isTauri()) {
      setExternalRaw(null);
      return;
    }
    let active = true;
    void invoke<{ sidecar?: string | null; fetched?: string | null } | null>('get_lyrics', {
      path: currentTrackPath,
    })
      .then((res) => {
        if (active) setExternalRaw(res?.sidecar ?? res?.fetched ?? null);
      })
      .catch(() => {
        if (active) setExternalRaw(null);
      });
    return () => {
      active = false;
    };
  }, [currentTrackPath]);

  const rawText = useMemo(() => {
    if (externalRaw) return externalRaw;
    if (currentTrack?.lyrics && currentTrack.lyrics.length > 0) {
      return currentTrack.lyrics.join('\n');
    }
    return '';
  }, [externalRaw, currentTrack]);

  const lines = useMemo(() => (rawText ? parseLyrics([rawText]) : []), [rawText]);
  const hasSynced = useMemo(() => lines.some((l) => l.time !== null), [lines]);

  const effectiveTime = currentTime + offsetMs / 1000;
  const activeIndex = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].time;
      if (t !== null && t <= effectiveTime) {
        idx = i;
      }
    }
    return idx;
  }, [lines, effectiveTime]);

  useEffect(() => {
    lineRefs.current.clear();
    manualScrollUntilRef.current = 0;
    centeredOpenKeyRef.current = null;
  }, [currentTrackPath, rawText]);

  useLayoutEffect(() => {
    if (!hasSynced || activeIndex < 0) return;
    const openKey = `${currentTrackPath ?? ''}|${rawText.length}`;
    const isInitialPositioning = centeredOpenKeyRef.current !== openKey;
    if (!isInitialPositioning && Date.now() < manualScrollUntilRef.current) return;

    let rafId = 0;
    const scrollToLine = (instant: boolean): boolean => {
      const container = lyricsScrollRef.current;
      const lineEl = lineRefs.current.get(activeIndex);
      if (!container || !lineEl || container.clientHeight <= 0) return false;
      const containerRect = container.getBoundingClientRect();
      const lineRect = lineEl.getBoundingClientRect();
      const targetTop = Math.max(
        0,
        Math.round(
          container.scrollTop + (lineRect.top - containerRect.top) - (container.clientHeight - lineRect.height) / 2,
        ),
      );
      const useSmooth = !instant && getAnimDuration(200) > 0;
      if (useSmooth) {
        container.scrollTo({ top: targetTop, behavior: 'smooth' });
      } else {
        container.scrollTop = targetTop;
      }
      return true;
    };

    if (scrollToLine(isInitialPositioning)) {
      if (isInitialPositioning) {
        centeredOpenKeyRef.current = openKey;
        rafId = window.requestAnimationFrame(() => {
          scrollToLine(true);
        });
      }
    } else {
      rafId = window.requestAnimationFrame(() => {
        if (scrollToLine(isInitialPositioning)) {
          centeredOpenKeyRef.current = openKey;
        }
      });
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [hasSynced, activeIndex, currentTrackPath, rawText]);

  const pauseAutoCenter = () => {
    manualScrollUntilRef.current = Date.now() + 3000;
  };

  const updateOffset = (nextOffset: number) => {
    const clamped = Math.max(-60000, Math.min(60000, nextOffset));
    setOffsetMs(clamped);
    if (currentTrack && isTauri()) {
      void invoke('library_set_lyrics_offset', {
        id: currentTrack.id,
        offsetMs: clamped === 0 ? null : clamped,
        clipOffsetMs: currentTrack.clipLyricsOffsetMs ?? null,
      })
        .then(() => invalidateCatalog())
        .catch(() => undefined);
    }
  };

  const handleFetchLyrics = async () => {
    if (!currentTrack || !currentTrackPath || fetching) return;
    setFetching(true);
    try {
      let found: string | null = null;
      if (geniusReady(settings)) {
        found = await geniusLyrics(currentTrack.name, currentTrack.artists);
      }
      if (!found) {
        toast.info(
          geniusReady(settings)
            ? 'Текст на Genius не найден — можно вставить вручную'
            : 'Подключите токен Genius в Настройках или вставьте текст вручную',
        );
        return;
      }
      await invoke('save_track_lyrics', {
        path: currentTrackPath,
        text: found,
        background: false,
        expectedFetched: null,
      });
      setExternalRaw(found);
      invalidateCatalog();
      toast.info('Текст загружен и сохранён');
    } catch (error) {
      toast.error(geniusError(error));
    } finally {
      setFetching(false);
    }
  };

  const handleSaveEdited = async (e: Event) => {
    e.preventDefault();
    if (!currentTrackPath) return;
    setSaving(true);
    try {
      await invoke('save_track_lyrics', {
        path: currentTrackPath,
        text: editorText,
        background: false,
        expectedFetched: null,
      });
      setExternalRaw(editorText);
      invalidateCatalog();
      toast.info('Текст трека сохранён');
      setEditorOpen(false);
    } catch (error) {
      toast.error('Не удалось сохранить текст', error);
    } finally {
      setSaving(false);
    }
  };

  const title = currentTrack?.name ?? 'Текст трека';
  const artist = currentTrack?.artists?.join(', ') ?? '';
  const { swipeProps, swipeStyle } = useSwipeDown({
    onDismiss: () => void navigate({ to: '/player', replace: true }),
  });

  return (
    <main
      {...swipeProps}
      style={swipeStyle}
      className="flex h-full flex-col justify-between px-[16px] pb-[max(18px,env(safe-area-inset-bottom))] pt-[6px]"
    >
      <div className="mx-auto mb-[4px] h-[4px] w-[36px] flex-none rounded-full bg-yap-elevated" />

      <div className="flex h-[44px] flex-none items-center justify-between gap-[8px]">
        <button
          type="button"
          aria-label="Свернуть плеер"
          onClick={() => void navigate({ to: getLastLibraryPath(), replace: true })}
          className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-full bg-yap-surface/65 text-yap-text hover:bg-yap-hover"
        >
          <IconChevronDown size={20} />
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-[10px]">
          <TrackArtwork path={currentTrackPath} active size={38} iconSize={16} />
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[14px] font-medium text-yap-text">{title}</p>
            {artist && <p className="m-0 truncate text-[12px] text-yap-muted">{artist}</p>}
          </div>
        </div>

        <button
          type="button"
          aria-label="Найти текст"
          disabled={fetching || !currentTrack}
          onClick={() => void handleFetchLyrics()}
          className="flex h-[36px] w-[36px] flex-none items-center justify-center rounded-full bg-yap-surface text-yap-text hover:bg-yap-hover disabled:opacity-50"
        >
          {fetching ? <span className="kit-spinner text-[14px]" /> : <IconRefresh size={16} />}
        </button>

        <button
          type="button"
          aria-label="Редактировать текст"
          disabled={!currentTrack}
          onClick={() => {
            setEditorText(rawText);
            setEditorOpen(true);
          }}
          className="flex h-[36px] w-[36px] flex-none items-center justify-center rounded-full bg-yap-surface text-yap-text hover:bg-yap-hover disabled:opacity-50"
        >
          <IconEdit size={16} />
        </button>
      </div>

      {hasSynced && (
        <div className="mt-[8px] flex flex-none items-center justify-between rounded-[12px] border border-yap-border bg-yap-surface px-[10px] py-[6px] text-[12px]">
          <span className="text-yap-muted">Сдвиг: {offsetMs > 0 ? `+${offsetMs}` : offsetMs} мс</span>
          <div className="flex items-center gap-[4px]">
            <button
              type="button"
              onClick={() => updateOffset(offsetMs - 200)}
              className="rounded-[6px] bg-yap-hover px-[8px] py-[4px] text-yap-text"
            >
              -200
            </button>
            <button
              type="button"
              onClick={() => updateOffset(0)}
              className="rounded-[6px] bg-yap-hover px-[8px] py-[4px] text-yap-muted"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => updateOffset(offsetMs + 200)}
              className="rounded-[6px] bg-yap-hover px-[8px] py-[4px] text-yap-text"
            >
              +200
            </button>
          </div>
        </div>
      )}

      <div
        ref={lyricsScrollRef}
        onTouchStart={pauseAutoCenter}
        onWheel={pauseAutoCenter}
        style={
          hasSynced
            ? {
                WebkitMaskImage:
                  'linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)',
                maskImage:
                  'linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)',
              }
            : undefined
        }
        className="my-[10px] flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden rounded-[20px] border border-yap-border bg-yap-surface px-[20px] [scrollbar-width:none]"
      >
        {lines.length === 0 ? (
          <div className="my-auto flex flex-col items-center gap-[12px] py-[28px] text-center">
            <span className="text-[14px] text-yap-muted">Текст для этого трека не найден</span>
            {currentTrack && (
              <div className="flex gap-[8px]">
                <button
                  type="button"
                  disabled={fetching}
                  onClick={() => void handleFetchLyrics()}
                  className="flex h-[38px] items-center gap-[6px] rounded-full bg-yap-accent px-[14px] text-[13px] font-medium text-white"
                >
                  {fetching ? <span className="kit-spinner text-[13px]" /> : <IconRefresh size={14} />}
                  <span>Найти в Genius</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditorText('');
                    setEditorOpen(true);
                  }}
                  className="h-[38px] rounded-full border border-yap-border-strong bg-yap-window px-[14px] text-[13px] font-medium text-yap-text"
                >
                  Добавить вручную
                </button>
              </div>
            )}
          </div>
        ) : (
          <div
            className={`flex w-full min-w-0 flex-col items-center text-center ${
              hasSynced ? 'gap-[22px] py-[32dvh]' : 'gap-[16px] py-[28px]'
            }`}
          >
            {lines.map((line, i) => {
              const isActive = i === activeIndex;
              const isPast = hasSynced && activeIndex >= 0 && i < activeIndex;
              return (
                <button
                  key={`${i}-${line.text}`}
                  ref={(el) => {
                    lineRefs.current.set(i, el);
                  }}
                  type="button"
                  disabled={line.time === null}
                  onClick={() => {
                    if (line.time !== null && currentTrackPath) {
                      manualScrollUntilRef.current = 0;
                      commitSeek(currentTrackPath, Math.max(0, line.time - offsetMs / 1000));
                    }
                  }}
                  className={`m-0 w-full max-w-full break-words [overflow-wrap:anywhere] px-[10px] text-center transition-[transform,scale,opacity,color] duration-250 ease-out will-change-[transform,opacity] ${
                    !hasSynced
                      ? 'text-[20px] font-medium leading-[1.45] text-yap-text/90'
                      : isActive
                        ? 'scale-100 text-[24px] font-bold leading-[1.32] text-yap-text opacity-100'
                        : isPast
                          ? 'scale-[0.91] text-[24px] font-bold leading-[1.32] text-yap-muted opacity-45 hover:opacity-85'
                          : 'scale-[0.93] text-[24px] font-bold leading-[1.32] text-yap-muted opacity-75 hover:opacity-100'
                  }`}
                >
                  {line.text}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex flex-none flex-col gap-[12px]">
        <div className="flex items-center justify-between px-[8px]">
          <button
            type="button"
            aria-label="Перемешать"
            onClick={toggleShuffle}
            className={`flex h-[42px] w-[42px] items-center justify-center rounded-full ${
              shuffle ? 'text-yap-accent-light' : 'text-yap-muted'
            }`}
          >
            <IconShuffle size={20} />
          </button>
          <button
            type="button"
            aria-label="Предыдущий трек"
            onClick={playPrevious}
            className="flex h-[48px] w-[48px] items-center justify-center rounded-full text-yap-text"
          >
            <IconSkipBack size={26} />
          </button>
          <button
            type="button"
            aria-label={playing ? 'Пауза' : 'Воспроизвести'}
            onClick={() => setPlaying(!playing)}
            className="flex h-[60px] w-[60px] items-center justify-center rounded-full bg-yap-text text-yap-bg"
          >
            {playing ? <IconPause size={24} /> : <IconPlay size={24} className="ml-[2px]" />}
          </button>
          <button
            type="button"
            aria-label="Следующий трек"
            onClick={playNext}
            className="flex h-[48px] w-[48px] items-center justify-center rounded-full text-yap-text"
          >
            <IconSkipForward size={26} />
          </button>
          <button
            type="button"
            aria-label="Повтор"
            onClick={cycleRepeat}
            className={`flex h-[42px] w-[42px] items-center justify-center rounded-full ${
              repeat !== 'off' ? 'text-yap-accent-light' : 'text-yap-muted'
            }`}
          >
            <IconRepeat size={20} />
          </button>
        </div>

        <PlayerBottomNav />
      </div>

      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70"
          onClick={() => setEditorOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSaveEdited(e)}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[14px]"
          >
            <div className="mb-[10px] flex items-center justify-between">
              <h2 className="m-0 text-[16px] font-medium text-yap-text">Редактор текста (.lrc)</h2>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setEditorOpen(false)}
                className="flex h-[32px] w-[32px] items-center justify-center rounded-full text-yap-muted"
              >
                <IconX size={18} />
              </button>
            </div>
            <textarea
              value={editorText}
              rows={12}
              placeholder="[00:12.50] Строка текста..."
              onInput={(e) => setEditorText((e.target as HTMLTextAreaElement).value)}
              className="mb-[12px] w-full flex-1 resize-none rounded-[12px] border border-yap-border-strong bg-yap-surface p-[12px] font-mono text-[13px] text-yap-text outline-none focus:border-yap-accent"
            />
            <button
              type="submit"
              disabled={saving}
              className="flex h-[46px] w-full items-center justify-center gap-[8px] rounded-[12px] bg-yap-accent text-[15px] font-medium text-white disabled:opacity-60"
            >
              {saving && <span className="kit-spinner" />}
              <span>Сохранить текст</span>
            </button>
          </form>
        </div>
      )}
    </main>
  );
}

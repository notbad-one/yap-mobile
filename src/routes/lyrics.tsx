import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  IconChevronDown,
  IconClock,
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
import { TrackArtwork } from '@/components/TrackArtwork';
import { invalidateCatalog } from '@/hooks/useLibrary';
import { useSwipeDown } from '@/hooks/useSwipeDown';
import { usePlayerStore } from '@/stores/playerStore';
import { collapsePlayer } from '@/stores/playerTransitionStore';
import { geniusReady, useSettingsStore } from '@/stores/settingsStore';
import { getAnimDuration } from '@/utils/animation';
import { geniusError, geniusLyrics } from '@/utils/genius';
import { isTauri } from '@/utils/isTauri';
import {
  findActiveLyricIndex,
  formatSyncClock,
  type LyricLine,
  parseLyrics,
  serializeLrc,
} from '@/utils/lrc';
import { toast } from '@/utils/toast';

export const Route = createFileRoute('/lyrics')({
  component: LyricsPage,
});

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

  // Manual synchronization mode state
  const [syncMode, setSyncMode] = useState(false);
  const [syncLines, setSyncLines] = useState<LyricLine[]>([]);
  const [syncSelectedIndex, setSyncSelectedIndex] = useState(0);
  const [syncSaving, setSyncSaving] = useState(false);
  const initialSyncLinesRef = useRef<LyricLine[]>([]);
  const initialSyncOffsetRef = useRef(0);

  const lyricsScrollRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Map<number, HTMLElement | null>>(new Map());
  const manualScrollUntilRef = useRef(0);
  const centeredOpenKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setOffsetMs(currentTrack?.lyricsOffsetMs ?? 0);
  }, [currentTrack?.id, currentTrack?.lyricsOffsetMs]);

  useEffect(() => {
    setSyncMode(false);
    setSyncLines([]);
    setSyncSelectedIndex(0);
  }, [currentTrackPath]);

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
  const displayLines = syncMode ? syncLines : lines;
  const hasSynced = useMemo(() => displayLines.some((l) => l.time !== null), [displayLines]);

  const effectiveTime = currentTime + offsetMs / 1000;
  const activeIndex = useMemo(
    () => findActiveLyricIndex(displayLines, effectiveTime),
    [displayLines, effectiveTime],
  );

  useEffect(() => {
    lineRefs.current.clear();
    manualScrollUntilRef.current = 0;
    centeredOpenKeyRef.current = null;
  }, [currentTrackPath, rawText, syncMode]);

  useLayoutEffect(() => {
    if (syncMode) {
      const container = lyricsScrollRef.current;
      const lineEl = lineRefs.current.get(syncSelectedIndex);
      if (!container || !lineEl || container.clientHeight <= 0) return;
      const containerRect = container.getBoundingClientRect();
      const lineRect = lineEl.getBoundingClientRect();
      const targetTop = Math.max(
        0,
        Math.round(
          container.scrollTop + (lineRect.top - containerRect.top) - (container.clientHeight - lineRect.height) / 2,
        ),
      );
      const useSmooth = getAnimDuration(180) > 0;
      if (useSmooth) {
        container.scrollTo({ top: targetTop, behavior: 'smooth' });
      } else {
        container.scrollTop = targetTop;
      }
      return;
    }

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
  }, [syncMode, syncSelectedIndex, hasSynced, activeIndex, currentTrackPath, rawText]);

  const pauseAutoCenter = () => {
    manualScrollUntilRef.current = Date.now() + 3000;
  };

  const persistOffsetMs = (clamped: number) => {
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

  const updateOffset = (nextOffset: number) => {
    const clamped = Math.max(-60000, Math.min(60000, nextOffset));
    setOffsetMs(clamped);
    if (!syncMode) {
      persistOffsetMs(clamped);
    }
  };

  const enterSyncMode = () => {
    if (lines.length === 0) return;
    const cloned = lines.map((l) => ({ ...l }));
    initialSyncLinesRef.current = lines.map((l) => ({ ...l }));
    initialSyncOffsetRef.current = offsetMs;
    setSyncLines(cloned);
    setSyncSelectedIndex(activeIndex >= 0 ? activeIndex : 0);
    setSyncMode(true);
  };

  const cancelSyncMode = () => {
    setOffsetMs(initialSyncOffsetRef.current);
    setSyncMode(false);
    setSyncLines([]);
  };

  const resetSyncDraft = () => {
    setSyncLines(initialSyncLinesRef.current.map((l) => ({ ...l })));
    setOffsetMs(initialSyncOffsetRef.current);
    setSyncSelectedIndex(0);
  };

  const stampSelectedLine = () => {
    if (!syncMode || syncLines.length === 0) return;
    const stamped = Math.max(0, Math.round((currentTime + offsetMs / 1000) * 100) / 100);
    const idx = Math.max(0, Math.min(syncLines.length - 1, syncSelectedIndex));
    setSyncLines((prev) =>
      prev.map((line, i) => (i === idx ? { ...line, time: stamped } : line)),
    );
    setSyncSelectedIndex((cur) => Math.min(syncLines.length - 1, cur + 1));
  };

  const nudgeSelectedLine = (deltaSec: number) => {
    setSyncLines((prev) =>
      prev.map((line, i) => {
        if (i !== syncSelectedIndex) return line;
        const base = line.time ?? Math.max(0, currentTime + offsetMs / 1000);
        const next = Math.max(0, Math.round((base + deltaSec) * 100) / 100);
        return { ...line, time: next };
      }),
    );
  };

  const clearSelectedLineTime = () => {
    setSyncLines((prev) =>
      prev.map((line, i) => (i === syncSelectedIndex ? { ...line, time: null } : line)),
    );
  };

  const handleSaveSynced = async () => {
    if (!currentTrackPath || syncSaving) return;
    const lrcText = serializeLrc(syncLines);
    if (!lrcText.trim()) return;
    setSyncSaving(true);
    try {
      if (isTauri()) {
        await invoke('save_track_lyrics', {
          path: currentTrackPath,
          text: lrcText,
          background: false,
          expectedFetched: null,
          sidecar: true,
          overwriteSidecar: true,
        });
        persistOffsetMs(offsetMs);
      }
      setExternalRaw(lrcText);
      invalidateCatalog();
      setSyncMode(false);
      toast.info('Синхронизация сохранена');
    } catch (error) {
      toast.error('Не удалось сохранить синхронизацию', error);
    } finally {
      setSyncSaving(false);
    }
  };

  const stampRef = useRef(stampSelectedLine);
  stampRef.current = stampSelectedLine;

  useEffect(() => {
    if (!syncMode || editorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        stampRef.current();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSyncSelectedIndex((i) => Math.min(syncLines.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSyncSelectedIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [syncMode, editorOpen, syncLines.length]);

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
      if (isTauri()) {
        await invoke('save_track_lyrics', {
          path: currentTrackPath,
          text: found,
          background: false,
          expectedFetched: null,
        });
      }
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
      if (isTauri()) {
        await invoke('save_track_lyrics', {
          path: currentTrackPath,
          text: editorText,
          background: false,
          expectedFetched: null,
          sidecar: editorText.includes('['),
          overwriteSidecar: editorText.includes('['),
        });
      }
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
    disabled: syncMode,
  });

  const selectedSyncLine = syncMode ? syncLines[syncSelectedIndex] : undefined;
  const lineTransitionMs = getAnimDuration(220);

  return (
    <main
      {...swipeProps}
      style={swipeStyle}
      className="flex h-full flex-col justify-between"
    >
      <div className="mx-auto mb-[4px] h-[4px] w-[36px] flex-none rounded-full bg-yap-elevated" />

      <div className="flex h-[44px] flex-none items-center justify-between gap-[6px]">
        <button
          type="button"
          aria-label="Свернуть плеер"
          onClick={() => collapsePlayer(navigate)}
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
          aria-label={syncMode ? 'Выйти из синхронизации' : 'Синхронизировать вручную'}
          disabled={!currentTrack || lines.length === 0}
          onClick={() => (syncMode ? cancelSyncMode() : enterSyncMode())}
          className={`flex h-[36px] flex-none items-center gap-[5px] rounded-full px-[11px] text-[12px] font-medium disabled:opacity-45 ${
            syncMode
              ? 'bg-yap-accent text-white'
              : 'bg-yap-surface text-yap-text hover:bg-yap-hover'
          }`}
        >
          <IconClock size={14} />
          <span>Синхр.</span>
        </button>

        <button
          type="button"
          aria-label="Найти текст"
          disabled={fetching || !currentTrack || syncMode}
          onClick={() => void handleFetchLyrics()}
          className="flex h-[36px] w-[36px] flex-none items-center justify-center rounded-full bg-yap-surface text-yap-text hover:bg-yap-hover disabled:opacity-45"
        >
          {fetching ? <span className="kit-spinner text-[14px]" /> : <IconRefresh size={16} />}
        </button>

        <button
          type="button"
          aria-label="Редактировать текст"
          disabled={!currentTrack || syncMode}
          onClick={() => {
            setEditorText(rawText);
            setEditorOpen(true);
          }}
          className="flex h-[36px] w-[36px] flex-none items-center justify-center rounded-full bg-yap-surface text-yap-text hover:bg-yap-hover disabled:opacity-45"
        >
          <IconEdit size={16} />
        </button>
      </div>

      {syncMode ? (
        <div className="mt-[8px] flex flex-none flex-col gap-[8px] rounded-[14px] border border-yap-accent/40 bg-yap-surface p-[10px]">
          <div className="flex flex-wrap items-center justify-between gap-[6px]">
            <div className="flex items-center gap-[8px]">
              <span className="text-[12px] font-medium text-yap-text">
                Строка {syncSelectedIndex + 1}/{syncLines.length}
              </span>
              <span className="rounded-[6px] bg-yap-surface-alt px-[7px] py-[2px] font-mono text-[11px] text-yap-accent-light tabular-nums">
                {formatSyncClock(currentTime)}
              </span>
            </div>

            <div className="flex items-center gap-[4px] text-[11px]">
              <span className="text-yap-muted">Сдвиг:</span>
              <button
                type="button"
                onClick={() => updateOffset(offsetMs - 200)}
                className="rounded-[6px] bg-yap-hover px-[6px] py-[3px] text-yap-text"
              >
                -200
              </button>
              <button
                type="button"
                onClick={() => updateOffset(0)}
                title="Сбросить сдвиг к 0 мс"
                className="min-w-[48px] rounded-[6px] bg-yap-hover px-[6px] py-[3px] text-yap-muted tabular-nums"
              >
                {offsetMs > 0 ? `+${offsetMs}мс` : `${offsetMs}мс`}
              </button>
              <button
                type="button"
                onClick={() => updateOffset(offsetMs + 200)}
                className="rounded-[6px] bg-yap-hover px-[6px] py-[3px] text-yap-text"
              >
                +200
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-[4px] text-[11px]">
            <button
              type="button"
              onClick={() => nudgeSelectedLine(-0.5)}
              className="rounded-[6px] bg-yap-elevated px-[8px] py-[5px] text-yap-text"
            >
              -0.5с
            </button>
            <button
              type="button"
              onClick={() => nudgeSelectedLine(-0.1)}
              className="rounded-[6px] bg-yap-elevated px-[8px] py-[5px] text-yap-text"
            >
              -0.1с
            </button>
            <div className="flex items-center gap-[4px]">
              <span className="min-w-[64px] text-center font-mono text-[12px] text-yap-text tabular-nums">
                {selectedSyncLine?.time !== null && selectedSyncLine?.time !== undefined
                  ? formatSyncClock(selectedSyncLine.time)
                  : '--:--.--'}
              </span>
              <button
                type="button"
                aria-label="Очистить таймкод строки"
                onClick={clearSelectedLineTime}
                className="flex h-[24px] w-[24px] items-center justify-center rounded-[6px] bg-yap-elevated text-yap-muted hover:text-yap-text"
              >
                <IconX size={12} />
              </button>
            </div>
            <button
              type="button"
              onClick={() => nudgeSelectedLine(0.1)}
              className="rounded-[6px] bg-yap-elevated px-[8px] py-[5px] text-yap-text"
            >
              +0.1с
            </button>
            <button
              type="button"
              onClick={() => nudgeSelectedLine(0.5)}
              className="rounded-[6px] bg-yap-elevated px-[8px] py-[5px] text-yap-text"
            >
              +0.5с
            </button>
          </div>

          <button
            type="button"
            onClick={stampSelectedLine}
            className="flex h-[36px] w-full items-center justify-center gap-[6px] rounded-[10px] bg-yap-accent px-[12px] text-[13px] font-medium text-white hover:bg-yap-accent-hover active:scale-[0.98]"
          >
            <span>Привязать строку</span>
            <span className="font-mono text-[12px] opacity-85 tabular-nums">
              {formatSyncClock(Math.max(0, currentTime + offsetMs / 1000))}
            </span>
          </button>

          <div className="flex items-center justify-between gap-[6px]">
            <div className="flex items-center gap-[6px] text-[12px]">
              <button
                type="button"
                onClick={cancelSyncMode}
                className="h-[32px] rounded-[8px] border border-yap-border-strong bg-yap-window px-[10px] text-yap-muted hover:text-yap-text"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={resetSyncDraft}
                className="h-[32px] rounded-[8px] border border-yap-border-strong bg-yap-window px-[10px] text-yap-muted hover:text-yap-text"
              >
                Сброс
              </button>
            </div>

            <button
              type="button"
              disabled={syncSaving}
              onClick={() => void handleSaveSynced()}
              className="flex h-[32px] flex-none items-center gap-[6px] rounded-[8px] border border-yap-accent/50 bg-yap-active-row px-[14px] text-[12px] font-medium text-yap-accent-light disabled:opacity-60"
            >
              {syncSaving && <span className="kit-spinner text-[12px]" />}
              <span>Сохранить</span>
            </button>
          </div>
        </div>
      ) : (
        hasSynced && (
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
        )
      )}

      <div
        ref={lyricsScrollRef}
        onTouchStart={pauseAutoCenter}
        onWheel={pauseAutoCenter}
        style={
          !syncMode && hasSynced
            ? {
                WebkitMaskImage:
                  'linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)',
                maskImage:
                  'linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)',
              }
            : undefined
        }
        className="my-[10px] flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden rounded-[20px] border border-yap-border bg-yap-surface px-[18px] [scrollbar-width:none]"
      >
        {displayLines.length === 0 ? (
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
        ) : syncMode ? (
          <div className="flex w-full min-w-0 flex-col gap-[6px] py-[12px]">
            {syncLines.map((line, i) => {
              const isSelected = i === syncSelectedIndex;
              const isPlayingHere = i === activeIndex;
              return (
                <div
                  key={`${i}-${line.text}`}
                  ref={(el) => {
                    lineRefs.current.set(i, el);
                  }}
                  className={`flex w-full min-w-0 items-center gap-[10px] rounded-[12px] border px-[10px] py-[8px] ${
                    isSelected
                      ? 'border-yap-accent bg-yap-active-row'
                      : isPlayingHere
                        ? 'border-yap-accent/40 bg-yap-surface-alt'
                        : 'border-yap-border bg-yap-window/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSyncSelectedIndex(i);
                      if (line.time !== null && currentTrackPath) {
                        commitSeek(currentTrackPath, Math.max(0, line.time - offsetMs / 1000));
                      }
                    }}
                    className={`flex-none rounded-[8px] px-[8px] py-[4px] font-mono text-[11px] tabular-nums ${
                      isPlayingHere
                        ? 'bg-yap-accent text-white'
                        : line.time !== null
                          ? 'bg-yap-elevated text-yap-text'
                          : 'bg-yap-surface-alt text-yap-muted'
                    }`}
                  >
                    {line.time !== null ? formatSyncClock(line.time) : '--:--.--'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSyncSelectedIndex(i)}
                    className={`min-w-0 flex-1 whitespace-normal break-normal [overflow-wrap:break-word] text-left text-[15px] leading-[1.35] ${
                      isSelected
                        ? 'font-semibold text-yap-text'
                        : isPlayingHere
                          ? 'font-medium text-yap-accent-light'
                          : 'text-yap-muted'
                    }`}
                  >
                    {line.text}
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            className={`flex w-full min-w-0 flex-col items-center text-center ${
              hasSynced ? 'gap-[22px] py-[32dvh]' : 'gap-[16px] py-[28px]'
            }`}
          >
            {displayLines.map((line, i) => {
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
                  style={
                    lineTransitionMs > 0
                      ? { transitionDuration: `${lineTransitionMs}ms` }
                      : { transitionDuration: '0ms' }
                  }
                  className={`m-0 w-full max-w-full min-w-0 whitespace-normal break-normal [overflow-wrap:break-word] px-[10px] text-center transition-[transform,scale,opacity,color] ease-out will-change-[transform,opacity] ${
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

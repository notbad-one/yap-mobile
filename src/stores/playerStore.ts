import { saveNow } from '@tauri-store/zustand';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import { subscribeToCatalog, tracksByPaths, type TrackQuery } from '@/hooks/useLibrary';
import { useSettingsStore } from '@/stores/settingsStore';
import { type Track } from '@/types/Track';
import { type TransitionPreset, type TransitionSettings, type VolumeNormalizationLevel } from '@/types/Settings';
import { isTauri } from '@/utils/isTauri';
import { spotifyShuffle } from '@/utils/shuffle';
import { toast } from '@/utils/toast';
import { getWebTrackByPath, queryWebTracks, webAudio } from '@/utils/webLibrary';

type RepeatMode = 'off' | 'all' | 'one';

export type AudioPreview = {
  id: number;
  title: string;
  artist: string;
  loading: boolean;
  playing: boolean;
  position: number;
  duration: number | null;
};

type AudioSnapshot = {
  revision: number;
  queueGeneration: number;
  queueIndex: number;
  queueLength: number;
  queuePaths?: string[];
  nextPath: string | null;
  previousPath?: string | null;
  clipId: number | null;
  timeline: number;
  shuffle: boolean;
  repeat: RepeatMode;
  path: string | null;
  playing: boolean;
  position: number;
  duration: number | null;
  volume: number;
  error: string | null;
  preview: AudioPreview | null;
  transition?: TransitionPreview;
};

export type TransitionWaveform = {
  bpm: number | null;
  waveform: number[];
  windowSeconds: number;
  silence: number;
  duration: number | null;
  fadeSeconds: number | null;
  hook: number | null;
};

type TransitionPreview = {
  preset: TransitionPreset;
  seconds: number;
  fromPath: string;
  toPath: string;
  trim: number;
  cue: number;
  status: 'waiting' | 'analyzing' | 'ready' | 'unavailable';
  tail: TransitionWaveform | null;
  head: TransitionWaveform | null;
};

type NativeTransitionSettings = Omit<TransitionSettings, 'enabled' | 'mode'> & { mode: TransitionSettings['mode'] | 'off' };

type AudioTrackPayload = Pick<Track, 'path' | 'replayGainDb'> & Partial<Pick<Track, 'artists' | 'album'>>;

type AudioAction =
  | { type: 'snapshot' | 'next' | 'previous' | 'toggleShuffle' | 'shuffleQueue' | 'cycleRepeat' }
  | { type: 'append'; track: AudioTrackPayload }
  | { type: 'appendTail'; tracks: AudioTrackPayload[] }
  | { type: 'jump'; index: number; generation: number }
  | { type: 'move'; from: number; to: number; generation: number }
  | { type: 'remove'; index: number; generation: number }
  | { type: 'configure'; volume: number; normalization: VolumeNormalizationLevel | 'off'; restartOnPrevious: boolean }
  | { type: 'configureTransitions'; settings: NativeTransitionSettings }
  | { type: 'queue'; tracks: AudioTrackPayload[]; index: number; position: number; playing: boolean }
  | { type: 'playing'; playing: boolean }
  | { type: 'volume'; volume: number }
  | { type: 'preparePreview'; title: string; artist: string }
  | { type: 'closePreview'; id: number; keepPaused?: boolean }
  | { type: 'previewPlaying'; id: number; playing: boolean }
  | { type: 'previewSeek'; id: number; position: number }
  | { type: 'stopClip'; id: number }
  | { type: 'seek'; path: string; position: number };

type PlayerState = {
  queueGeneration: number;
  queueIndex: number;
  shuffle: boolean;
  repeat: RepeatMode;
  toggleShuffle: () => void;
  shuffleQueue: () => void;
  cycleRepeat: () => void;
  jumpToQueueItem: (index: number, generation: number) => void;
  moveQueueItem: (from: number, to: number, generation: number) => void;
  removeQueueItem: (index: number, generation: number) => void;
  volume: number;
  currentTrack: Track | null;
  currentTrackPath: string | null;
  nextTrackPath: string | null;
  nextTrack: Track | null;
  prevTrackPath: string | null;
  prevTrack: Track | null;
  clipId: number | null;
  timeline: number;
  playing: boolean;
  currentTime: number;
  duration: number;
  preview: AudioPreview | null;
  transition: TransitionPreview | null;
  setVolume: (volume: number) => void;
  setPlaying: (playing: boolean) => void;
  commitSeek: (path: string, time: number) => void;
  playTrack: (track: Track, queue: Track[]) => void;
  playNext: () => void;
  playPrevious: () => void;
};

const PLAYER_STORE_ID = 'player';
let lastSnapshot: AudioSnapshot | undefined;
let pendingSeek: { path: string; target: number; seq: number; acked: boolean; until: number } | null = null;
let seekSeq = 0;
let lastSavedAt = 0;
let replenishInFlight = false;
let lastReplenishKey = '';
const QUEUE_REPLENISH_THRESHOLD = 5;
const QUEUE_REPLENISH_BATCH = 20;
let lastMediaSyncAt = 0;
let lastMediaKey = '';
const androidCoverPathCache = new Map<string, string>();
const androidCoverInFlight = new Set<string>();

type AndroidMediaBridge = {
  updateState: (
    title: string,
    artist: string,
    album: string,
    playing: boolean,
    positionMs: number,
    durationMs: number,
    coverPath?: string,
  ) => void;
};

const ensureAndroidCoverPath = (trackPath: string) => {
  if (!isTauri() || !trackPath || androidCoverPathCache.has(trackPath) || androidCoverInFlight.has(trackPath)) {
    return;
  }
  androidCoverInFlight.add(trackPath);
  void invoke<string | null>('get_cover_file', { path: trackPath, maxSize: 512 })
    .then((filePath) => {
      androidCoverPathCache.set(trackPath, filePath ?? '');
      if (usePlayerStore.getState().currentTrackPath === trackPath) {
        syncAndroidMediaNotification(true);
      }
    })
    .catch(() => {
      androidCoverPathCache.set(trackPath, '');
    })
    .finally(() => {
      androidCoverInFlight.delete(trackPath);
    });
};

const syncAndroidMediaNotification = (force = false) => {
  const bridge = (window as unknown as { YapAndroidMedia?: AndroidMediaBridge }).YapAndroidMedia;
  if (!bridge) return;
  const state = usePlayerStore.getState();
  if (!state.currentTrackPath && !state.currentTrack) return;
  const trackPath = state.currentTrackPath ?? state.currentTrack?.path ?? '';
  if (trackPath) ensureAndroidCoverPath(trackPath);
  const coverPath = trackPath ? (androidCoverPathCache.get(trackPath) ?? '') : '';
  const title = state.currentTrack?.name ?? state.currentTrackPath?.split(/[\\/]/).pop() ?? 'YAP';
  const artist = state.currentTrack?.artists?.join(', ') ?? '';
  const album = state.currentTrack?.album ?? '';
  const durationMs = Math.max(0, Math.round((state.duration || state.currentTrack?.duration || 0) * 1000));
  const positionMs = Math.max(0, Math.round((state.currentTime || 0) * 1000));
  const key = `${title}|${artist}|${state.playing}|${durationMs}|${coverPath}`;
  const now = Date.now();
  if (!force && key === lastMediaKey && now - lastMediaSyncAt < 1000) return;
  lastMediaKey = key;
  lastMediaSyncAt = now;
  try {
    bridge.updateState(title, artist, album, state.playing, positionMs, durationMs, coverPath);
  } catch {
    // ignore bridge errors
  }
};
let saveInFlight: Promise<void> | undefined;
let trackLookup = 0;
let nextTrackLookup = 0;
let prevTrackLookup = 0;
let prefetchedPath: string | null = null;
let prefetchedPrevPath: string | null = null;

const refreshCurrentTrack = (path: string | null) => {
  const lookup = ++trackLookup;
  if (!path) return;
  androidCoverPathCache.delete(path);
  void tracksByPaths([path]).then(([track]) => {
    if (lookup === trackLookup && usePlayerStore.getState().currentTrackPath === path) {
      const duration = lastSnapshot?.duration ?? track?.duration ?? 0;
      usePlayerStore.setState({ currentTrack: track ?? null, duration });
      syncAndroidMediaNotification(true);
    }
  }).catch((error) => console.warn('Could not load track metadata', error));
};

const refreshNextTrack = (path: string | null) => {
  const lookup = ++nextTrackLookup;
  if (!path) return;
  void tracksByPaths([path]).then(([track]) => {
    if (lookup === nextTrackLookup && usePlayerStore.getState().nextTrackPath === path) {
      usePlayerStore.setState({ nextTrack: track ?? null });
    }
  }).catch((error) => console.warn('Could not load next track metadata', error));
};

const refreshPrevTrack = (path: string | null) => {
  const lookup = ++prevTrackLookup;
  if (!path) return;
  void tracksByPaths([path]).then(([track]) => {
    if (lookup === prevTrackLookup && usePlayerStore.getState().prevTrackPath === path) {
      usePlayerStore.setState({ prevTrack: track ?? null });
    }
  }).catch((error) => console.warn('Could not load previous track metadata', error));
};

const SHUFFLE_STORAGE_KEY = 'yap-shuffle';

const readShufflePreference = () => {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(SHUFFLE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

const writeShufflePreference = (enabled: boolean) => {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SHUFFLE_STORAGE_KEY, enabled ? '1' : '0');
    }
  } catch {
    // ignore storage errors
  }
};

const persistedState = () => {
  const { volume, currentTrackPath, currentTime, shuffle } = usePlayerStore.getState();
  return { volume, currentTrackPath, currentTime, shuffle };
};

const savePlayerState = () => {
  const previousSave = saveInFlight ?? Promise.resolve();
  const state = persistedState();
  const write = previousSave.catch(() => undefined).then(async () => {
    await invoke('plugin:zustand|patch', { id: PLAYER_STORE_ID, state });
    await saveNow(PLAYER_STORE_ID);
  });
  saveInFlight = write;
  return write;
};

const applySnapshot = (snapshot: AudioSnapshot) => {
  const previous = lastSnapshot;
  if (previous && snapshot.revision <= previous.revision) {
    return;
  }
  lastSnapshot = snapshot;
  const state = usePlayerStore.getState();
  const resolveKnownTrack = (path: string | null) => {
    if (!path) return null;
    if (path === state.currentTrackPath) return state.currentTrack;
    if (path === state.nextTrackPath) return state.nextTrack;
    if (path === state.prevTrackPath) return state.prevTrack;
    return null;
  };
  const currentTrack = resolveKnownTrack(snapshot.path);
  const nextMetadataPath = snapshot.nextPath ?? null;
  const prevMetadataPath = snapshot.previousPath ?? null;
  const nextTrackChanged = nextMetadataPath !== prefetchedPath;
  const prevTrackChanged = prevMetadataPath !== prefetchedPrevPath;
  const nextTrack = nextTrackChanged ? resolveKnownTrack(nextMetadataPath) : state.nextTrack;
  const prevTrack = prevTrackChanged ? resolveKnownTrack(prevMetadataPath) : state.prevTrack;

  let nextTime = snapshot.position;
  if (pendingSeek) {
    const sameTrack = snapshot.path === pendingSeek.path;
    const nearTarget = sameTrack && Math.abs(snapshot.position - pendingSeek.target) <= 0.8;
    const expired = Date.now() > pendingSeek.until;
    if (!sameTrack || (pendingSeek.acked && nearTarget) || expired) {
      pendingSeek = null;
    } else {
      nextTime = pendingSeek.target;
    }
  }

  usePlayerStore.setState({
    queueGeneration: snapshot.queueGeneration,
    queueIndex: snapshot.queueIndex,
    shuffle: snapshot.shuffle,
    repeat: snapshot.repeat,
    currentTrack,
    currentTrackPath: snapshot.path,
    nextTrackPath: snapshot.nextPath,
    nextTrack,
    prevTrackPath: prevMetadataPath,
    prevTrack,
    clipId: snapshot.clipId,
    timeline: snapshot.timeline,
    playing: snapshot.playing,
    currentTime: nextTime,
    duration: snapshot.duration ?? currentTrack?.duration ?? 0,
    volume: snapshot.volume,
    preview: snapshot.preview,
    transition: snapshot.transition ?? null,
  });
  if (snapshot.error && snapshot.error !== previous?.error) {
    toast.error(snapshot.error);
  }

  const changedTrack = previous?.path !== snapshot.path;
  const shuffleChanged = previous !== undefined && previous.shuffle !== snapshot.shuffle;
  if (shuffleChanged) {
    writeShufflePreference(snapshot.shuffle);
  }
  syncAndroidMediaNotification(changedTrack || previous?.playing !== snapshot.playing);
  if (changedTrack) refreshCurrentTrack(snapshot.path);
  if (nextTrackChanged) {
    prefetchedPath = nextMetadataPath;
    refreshNextTrack(nextMetadataPath);
  }
  if (prevTrackChanged) {
    prefetchedPrevPath = prevMetadataPath;
    refreshPrevTrack(prevMetadataPath);
  }
  const paused = previous?.playing && !snapshot.playing;
  const checkpoint = snapshot.playing && Date.now() - lastSavedAt >= 15000;
  if (shuffleChanged || (snapshot.path && (changedTrack || paused || checkpoint))) {
    lastSavedAt = Date.now();
    void savePlayerState().catch((error) => console.warn('Could not save playback state', error));
  }
  maybeReplenishQueue(snapshot);
};

const fetchLibraryReplenishPool = async (): Promise<Track[]> => {
  if (!isTauri()) {
    return queryWebTracks({ sort: 'added', text: '' });
  }
  const collected: Track[] = [];
  let cursor: unknown = null;
  for (let pageIndex = 0; pageIndex < 3; pageIndex += 1) {
    const page = await invoke<{ tracks: Track[]; nextCursor: unknown }>('library_tracks_page', {
      query: { sort: 'added', text: '' },
      cursor,
    });
    if (page?.tracks?.length) {
      collected.push(...page.tracks);
    }
    if (!page?.nextCursor || collected.length >= 150) break;
    cursor = page.nextCursor;
  }
  return collected;
};

const maybeReplenishQueue = (snapshot: AudioSnapshot) => {
  if (!snapshot.path || snapshot.queueLength <= 0) return;
  const remaining = Math.max(0, snapshot.queueLength - (snapshot.queueIndex + 1));
  if (remaining > QUEUE_REPLENISH_THRESHOLD) return;

  const key = `${snapshot.queueGeneration}:${snapshot.queueIndex}:${snapshot.queueLength}`;
  if (replenishInFlight || lastReplenishKey === key) return;
  replenishInFlight = true;
  lastReplenishKey = key;

  void (async () => {
    try {
      const [libraryTracks, tail] = await Promise.all([
        fetchLibraryReplenishPool(),
        inspectQueue(snapshot.queueIndex).catch(() => ({
          entries: [],
          offset: snapshot.queueIndex,
          generation: snapshot.queueGeneration,
          length: snapshot.queueLength,
        })),
      ]);
      if (libraryTracks.length < 2) return;

      const upcomingPaths = new Set(tail.entries.map((e) => e.path));
      if (snapshot.path) upcomingPaths.add(snapshot.path);
      const lastEntry = tail.entries[tail.entries.length - 1];
      const lastPath = lastEntry?.path ?? snapshot.path;
      const lastTrack = lastEntry?.track ?? usePlayerStore.getState().currentTrack;

      const fresh = libraryTracks.filter((t) => !upcomingPaths.has(t.path));
      const pool =
        fresh.length > 0
          ? fresh
          : libraryTracks.filter((t) => t.path !== lastPath);
      if (pool.length === 0) return;

      const batch = spotifyShuffle(pool, lastTrack).slice(0, QUEUE_REPLENISH_BATCH);
      if (batch.length === 0) return;

      // Ensure queue did not change while fetching candidates.
      if (
        lastSnapshot &&
        (lastSnapshot.queueGeneration !== snapshot.queueGeneration ||
          lastSnapshot.queueIndex !== snapshot.queueIndex)
      ) {
        return;
      }

      if (!isTauri()) {
        webAudio.appendTail(batch);
      } else {
        await send({
          type: 'appendTail',
          tracks: batch.map(({ path, replayGainDb, artists, album }) => ({
            path,
            replayGainDb,
            artists,
            album,
          })),
        });
      }
    } catch (error) {
      console.warn('Could not auto-replenish queue', error);
    } finally {
      replenishInFlight = false;
    }
  })();
};

const send = async (action: AudioAction, seekId?: number) => {
  const snapshot = await invoke<AudioSnapshot>('audio_control', { action });
  if (action.type === 'seek' && pendingSeek && seekId === pendingSeek.seq) {
    pendingSeek.acked = true;
    pendingSeek.until = Date.now() + 350;
  }
  applySnapshot(snapshot);
  if (action.type === 'seek' && snapshot.path === action.path && !snapshot.error) {
    void savePlayerState().catch((error) => console.warn('Could not save playback position', error));
  }
  return snapshot;
};

const dispatch = (action: AudioAction) => {
  void send(action).catch((error) => toast.error('Не удалось выполнить команду плеера', error));
};

const queueAction = (queue: Track[], index: number, position: number, playing: boolean): AudioAction => ({
  type: 'queue',
  tracks: queue.map(({ path, replayGainDb, artists, album }) => ({ path, replayGainDb, artists, album })),
  index,
  position,
  playing,
});

export const playDownloadedTrack = async (track: Track, playing = true) => {
  const snapshot = await send(queueAction([track], 0, 0, playing));
  if (snapshot.error) return false;
  return snapshot.path === track.path && snapshot.playing === playing;
};

export const refreshPlayerSnapshot = () => send({ type: 'snapshot' });

export const startTrackClip = async (id: number, path: string, videoId: string | undefined) => {
  const snapshot = await invoke<AudioSnapshot>('start_track_clip', { id, path, videoId, autoplay: false });
  applySnapshot(snapshot);
  return snapshot.clipId === id;
};

export const stopTrackClip = (id: number) => dispatch({ type: 'stopClip', id });

type QueueTarget = { type: 'id'; id: number } | { type: 'path'; path: string } | { type: 'first' | 'last' };
const libraryOrder: TrackQuery = { sort: 'path', text: '' };

const startTrackQuery = async (query: TrackQuery, target: QueueTarget, position: number, playing: boolean) => {
  const snapshot = await invoke<AudioSnapshot | null>('library_play_tracks', { query, target, position, playing });
  if (snapshot) applySnapshot(snapshot);
  return snapshot;
};

export const playTrackQuery = (query: TrackQuery, target: QueueTarget) =>
  void startTrackQuery(query, target, 0, true).catch((error) => toast.error('Не удалось открыть очередь', error));

export const playSearchTrack = async (query: TrackQuery, track: Track, searchVideoIds: string[], keepPosition: boolean) => {
  const current = usePlayerStore.getState();
  const resume = keepPosition && current.currentTrackPath === track.path;
  const snapshot = await invoke<AudioSnapshot | null>('library_play_tracks', {
    query, target: { type: 'id', id: track.id }, searchVideoIds,
    position: resume ? current.currentTime : 0, playing: resume ? current.playing : true,
  });
  if (!snapshot) throw new Error('Трек недоступен в медиатеке.');
  applySnapshot(snapshot);
  return !snapshot.error && usePlayerStore.getState().currentTrackPath === track.path;
};

export const savePlayerStateOnExit = async () => {
  const { preview } = await send({ type: 'snapshot' });
  if (preview) await send({ type: 'closePreview', id: preview.id, keepPaused: true });
  await savePlayerState();
};

export const preparePreview = async (title: string, artist: string) => {
  const { preview } = await send({ type: 'preparePreview', title, artist });
  if (!preview) throw new Error('Предпросмотр отменён.');
  return preview.id;
};

export const closePreview = (id: number) => dispatch({ type: 'closePreview', id });
export const setPreviewPlaying = (id: number, playing: boolean) => dispatch({ type: 'previewPlaying', id, playing });
export const seekPreview = (id: number, position: number) => dispatch({ type: 'previewSeek', id, position });

export const playPlaylist = (id: number, trackId: number) =>
  void invoke<AudioSnapshot>('library_play_playlist', { id, trackId }).then(applySnapshot)
    .catch((error) => toast.error('Не удалось воспроизвести плейлист', error));

export const startPlaylistTransitionPreview = async (
  previewId: number, id: number, outgoingId: number, incomingId: number, settings: import('@/types/Settings').PlaylistTransition,
) => {
  const snapshot = await invoke<AudioSnapshot>('library_preview_playlist_transition', {
    previewId, id, outgoingId, incomingId, settings,
  });
  applySnapshot(snapshot);
  if (snapshot.error) throw new Error(snapshot.error);
};

const transitionAction = ({ enabled, mode, ...settings }: TransitionSettings): AudioAction =>
  ({ type: 'configureTransitions', settings: { ...settings, mode: enabled ? mode : 'off' } });

export const startPlayer = async () => {
  (window as unknown as { __YAP_MEDIA_ACTION__?: (action: string, valueMs: number) => void }).__YAP_MEDIA_ACTION__ = (
    action,
    valueMs,
  ) => {
    const store = usePlayerStore.getState();
    if (action === 'play') store.setPlaying(true);
    else if (action === 'pause') store.setPlaying(false);
    else if (action === 'next') store.playNext();
    else if (action === 'previous') store.playPrevious();
    else if (action === 'seek' && store.currentTrackPath) {
      store.commitSeek(store.currentTrackPath, Math.max(0, valueMs / 1000));
    }
  };
  const saved = await invoke<{
    volume?: number;
    currentTrackPath?: string;
    currentTime?: number;
    shuffle?: boolean;
  }>(
    'plugin:zustand|load',
    { id: PLAYER_STORE_ID },
  );
  const snapshot = await invoke<AudioSnapshot>('audio_control', { action: { type: 'snapshot' } });
  await listen<AudioSnapshot>('audio:state', (event) => applySnapshot(event.payload));
  await listen<string>('library:play-count', ({ payload }) => {
    if (payload === usePlayerStore.getState().currentTrackPath) refreshCurrentTrack(payload);
  });

  const { volumeNormEnabled, volumeNormLevel, restartOnPrevious, transitions } = useSettingsStore.getState();
  const volume = 1.0;
  await send({ type: 'configure', volume, normalization: volumeNormEnabled ? volumeNormLevel : 'off', restartOnPrevious });
  if (transitions.enabled) await send(transitionAction(transitions));
  applySnapshot(snapshot);
  const savedShuffle = typeof saved.shuffle === 'boolean' ? saved.shuffle : readShufflePreference();
  writeShufflePreference(savedShuffle);
  if (savedShuffle !== snapshot.shuffle) {
    await send({ type: 'toggleShuffle' });
  }
  if (!snapshot.path && saved.currentTrackPath) {
    const position = Number.isFinite(saved.currentTime) ? Math.max(0, saved.currentTime ?? 0) : 0;
    if (!await startTrackQuery(libraryOrder, { type: 'path', path: saved.currentTrackPath }, position, false)) {
      const path = await invoke<string | null>('library_resolve_path', { path: saved.currentTrackPath });
      if (path && path !== saved.currentTrackPath) {
        await startTrackQuery(libraryOrder, { type: 'path', path }, position, false);
      }
    }
  }

  let transitionUpdate = Promise.resolve();
  useSettingsStore.subscribe((state, previous) => {
    if (state.transitions !== previous.transitions && (state.transitions.enabled || previous.transitions.enabled)) {
      const action = transitionAction(state.transitions);
      transitionUpdate = transitionUpdate.then(async () => {
        await send(action);
      }).catch((error) => toast.error('Не удалось изменить режим переходов', error));
    }
    if (state.volumeNormEnabled !== previous.volumeNormEnabled || state.volumeNormLevel !== previous.volumeNormLevel
      || state.restartOnPrevious !== previous.restartOnPrevious) {
      dispatch({
        type: 'configure',
        volume: 1.0,
        normalization: state.volumeNormEnabled ? state.volumeNormLevel : 'off',
        restartOnPrevious: state.restartOnPrevious,
      });
    }
  });

  subscribeToCatalog(() => refreshCurrentTrack(usePlayerStore.getState().currentTrackPath));
};

export const addTrackToQueue = ({ path, replayGainDb, artists, album }: AudioTrackPayload) => {
  if (!isTauri()) {
    const track = getWebTrackByPath(path);
    if (track) webAudio.append(track);
    return Promise.resolve(undefined as unknown as AudioSnapshot);
  }
  return send({ type: 'append', track: { path, replayGainDb, artists, album } });
};

export const inspectQueue = async (offset: number) => {
  if (!isTauri()) {
    return webAudio.inspect(offset);
  }
  const { queuePaths = [], queueGeneration, queueLength } = await invoke<AudioSnapshot>('audio_control', {
    action: { type: 'inspectQueue', offset },
  });
  const metadata = new Map((await tracksByPaths(queuePaths)).map((track) => [track.path, track]));
  const entries = queuePaths.map((path) => ({ path, track: metadata.get(path) }));
  return { entries, offset, generation: queueGeneration, length: queueLength };
};

export const usePlayerStore = create<PlayerState>((_set, get) => {
  if (!isTauri()) {
    webAudio.subscribe((state) => {
      usePlayerStore.setState({
        playing: state.playing,
        currentTime: state.currentTime,
        duration: state.duration,
        currentTrack: state.currentTrack,
        currentTrackPath: state.currentTrackPath,
        nextTrack: state.nextTrack,
        nextTrackPath: state.nextTrackPath,
        prevTrack: state.prevTrack,
        prevTrackPath: state.prevTrackPath,
        queueIndex: state.queueIndex,
        queueGeneration: state.queueGeneration,
        shuffle: state.shuffle,
        repeat: state.repeat,
      });
    });
  }
  return {
  queueGeneration: 0,
  queueIndex: 0,
  nextTrackPath: null,
  nextTrack: null,
  prevTrackPath: null,
  prevTrack: null,
  clipId: null,
  timeline: 0,
  shuffle: readShufflePreference(),
  repeat: 'off',
  toggleShuffle: () => (isTauri() ? dispatch({ type: 'toggleShuffle' }) : webAudio.toggleShuffle()),
  shuffleQueue: () => (isTauri() ? dispatch({ type: 'shuffleQueue' }) : webAudio.shuffleQueue()),
  cycleRepeat: () => (isTauri() ? dispatch({ type: 'cycleRepeat' }) : webAudio.cycleRepeat()),
  jumpToQueueItem: (index, generation) => (isTauri() ? dispatch({ type: 'jump', index, generation }) : webAudio.jump(index)),
  moveQueueItem: (from, to, generation) =>
    isTauri() ? dispatch({ type: 'move', from, to, generation }) : webAudio.move(from, to),
  removeQueueItem: (index, generation) =>
    isTauri() ? dispatch({ type: 'remove', index, generation }) : webAudio.remove(index),
  volume: 1.0,
  currentTrack: null,
  currentTrackPath: null,
  playing: false,
  currentTime: 0,
  duration: 0,
  preview: null,
  transition: null,
  setVolume: (volume) => (isTauri() ? dispatch({ type: 'volume', volume }) : undefined),
  setPlaying: (playing) => (isTauri() ? dispatch({ type: 'playing', playing }) : webAudio.setPlaying(playing)),
  commitSeek: (path, position) => {
    if (!isTauri()) {
      webAudio.seek(position);
      return;
    }
    const seq = ++seekSeq;
    pendingSeek = { path, target: position, seq, acked: false, until: Date.now() + 900 };
    if (get().currentTrackPath === path) {
      usePlayerStore.setState({ currentTime: position });
    }
    void send({ type: 'seek', path, position }, seq).catch((error) => {
      if (pendingSeek?.seq === seq) pendingSeek = null;
      toast.error('Не удалось выполнить команду плеера', error);
    });
  },
  playTrack: (track, queue) => {
    if (!isTauri()) {
      webAudio.playTrack(track, queue);
      return;
    }
    const index = queue.findIndex((item) => item.path === track.path);
    if (index !== -1) {
      dispatch(queueAction(queue, index, 0, true));
    }
  },
  playNext: () => {
    if (!isTauri()) {
      webAudio.next();
      return;
    }
    if (get().currentTrackPath) {
      dispatch({ type: 'next' });
    } else {
      playTrackQuery(libraryOrder, { type: 'first' });
    }
  },
  playPrevious: () => {
    if (!isTauri()) {
      webAudio.previous();
      return;
    }
    if (get().currentTrackPath) {
      dispatch({ type: 'previous' });
    } else {
      playTrackQuery(libraryOrder, { type: 'last' });
    }
  },
};
});

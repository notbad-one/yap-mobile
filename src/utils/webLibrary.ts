import type { Track } from '@/types/Track';
import type { CollectionKind, TrackQuery } from '@/hooks/useLibrary';
import type { CollectionSummary } from '@/utils/collections';
import { spotifyShuffle } from '@/utils/shuffle';

const AUDIO_EXT = /\.(mp3|flac|wav|ogg|opus|m4a|aac|webm)$/i;

type WebTrackEntry = {
  track: Track;
  objectUrl: string;
  size: number;
  format: string;
  folder: string;
};

const entries: WebTrackEntry[] = [];
const byPath = new Map<string, WebTrackEntry>();
let nextId = 1;

const probeDuration = (url: string): Promise<number | null> =>
  new Promise((resolve) => {
    const audio = new Audio();
    const cleanup = () => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.src = '';
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, 2500);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(audio.duration) ? audio.duration : null;
      cleanup();
      resolve(dur);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(null);
    };
    audio.src = url;
  });

const parseMetaFromPath = (relPath: string, fileName: string) => {
  const parts = relPath.split('/').filter(Boolean);
  const rootFolder = parts[0] || 'Локальная папка';
  const parentFolder = parts.length >= 3 ? parts[parts.length - 2] : null;
  const stem = fileName.replace(/\.[^.]+$/, '');
  const cleaned = stem.replace(/^\d{1,3}\s*[-._)]\s*/, '');
  const trackNumMatch = /^(\d{1,3})\s*[-._)]\s*/.exec(stem);
  const trackNumber = trackNumMatch ? Number(trackNumMatch[1]) : null;

  let artist = parts.length >= 4 ? parts[parts.length - 3] : 'Неизвестный исполнитель';
  let title = cleaned;

  const dashSplit = cleaned.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    artist = dashSplit[0].trim();
    title = dashSplit.slice(1).join(' - ').trim();
  }

  return {
    rootFolder,
    album: parentFolder ?? rootFolder,
    artist,
    title: title || stem,
    trackNumber,
  };
};

export async function importBrowserFiles(
  fileList: FileList | File[],
  onProgress?: (current: number, total: number) => void,
): Promise<{ folderName: string; count: number }> {
  const files = Array.from(fileList).filter((f) => AUDIO_EXT.test(f.name));
  if (files.length === 0) {
    return { folderName: '', count: 0 };
  }

  let folderName = 'Локальная папка';
  let added = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const pathKey = `web://${relPath}`;
    const meta = parseMetaFromPath(relPath, file.name);
    if (i === 0) folderName = meta.rootFolder;

    if (!byPath.has(pathKey)) {
      const objectUrl = URL.createObjectURL(file);
      const duration = await probeDuration(objectUrl);
      const format = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
      const albumId = encodeURIComponent(`${meta.artist}::${meta.album}`);
      const track: Track = {
        id: nextId++,
        name: meta.title,
        artists: [meta.artist],
        lyrics: [],
        path: pathKey,
        album: meta.album,
        albumId,
        albumArtist: meta.artist,
        discNumber: 1,
        trackNumber: meta.trackNumber,
        genre: null,
        genres: [],
        year: null,
        releaseDate: null,
        playCount: 0,
        duration,
        replayGainDb: null,
      };
      const entry: WebTrackEntry = {
        track,
        objectUrl,
        size: file.size,
        format,
        folder: meta.rootFolder,
      };
      entries.push(entry);
      byPath.set(pathKey, entry);
      added++;
    }
    onProgress?.(i + 1, files.length);
  }

  return { folderName, count: added };
}

export function removeWebFolder(folderName: string) {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].folder === folderName) {
      URL.revokeObjectURL(entries[i].objectUrl);
      byPath.delete(entries[i].track.path);
      entries.splice(i, 1);
    }
  }
}

export function getWebTrackUrl(path: string): string | undefined {
  return byPath.get(path)?.objectUrl;
}

export function getWebTrackByPath(path: string): Track | undefined {
  return byPath.get(path)?.track;
}

export function getWebTracksByPaths(paths: string[]): Track[] {
  return paths.map((p) => byPath.get(p)?.track).filter((t): t is Track => Boolean(t));
}

export function getWebFileInfo(path: string): { size: number; format: string } | null {
  const e = byPath.get(path);
  return e ? { size: e.size, format: e.format } : null;
}

export function queryWebTracks(query: TrackQuery): Track[] {
  const q = query.text.trim().toLowerCase();
  const filtered = entries
    .map((e) => e.track)
    .filter((t) => {
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.artists.some((a) => a.toLowerCase().includes(q)) ||
        (t.album?.toLowerCase().includes(q) ?? false)
      );
    });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (query.sort === 'name') return a.name.localeCompare(b.name, 'ru');
    if (query.sort === 'artist') return (a.artists[0] ?? '').localeCompare(b.artists[0] ?? '', 'ru');
    if (query.sort === 'duration') return (a.duration ?? 0) - (b.duration ?? 0);
    return b.id - a.id;
  });
  return sorted;
}

export function queryWebCollections(kind: CollectionKind, text = ''): CollectionSummary[] {
  const q = text.trim().toLowerCase();
  const map = new Map<string, { name: string; subtitle: string | null; tracks: Track[] }>();

  for (const { track } of entries) {
    if (kind === 'album') {
      const id = track.albumId;
      const group = map.get(id) ?? {
        name: track.album ?? 'Без альбома',
        subtitle: track.albumArtist ?? track.artists[0] ?? null,
        tracks: [],
      };
      group.tracks.push(track);
      map.set(id, group);
    } else if (kind === 'artist') {
      const artistName = track.artists[0] ?? 'Неизвестный исполнитель';
      const id = artistName.toLowerCase();
      const group = map.get(id) ?? { name: artistName, subtitle: null, tracks: [] };
      group.tracks.push(track);
      map.set(id, group);
    }
  }

  return Array.from(map.entries())
    .map(([id, g]) => ({
      id,
      name: g.name,
      subtitle: g.subtitle,
      artists: g.subtitle ? [g.subtitle] : undefined,
      coverPath: g.tracks[0]?.path ?? null,
      duration: g.tracks.reduce((sum, t) => sum + (t.duration ?? 0), 0),
      trackCount: g.tracks.length,
      year: g.tracks[0]?.year ?? null,
      addedAt: g.tracks[0]?.id ?? null,
      firstTrackId: g.tracks[0]?.id ?? null,
    }))
    .filter((item) => !q || item.name.toLowerCase().includes(q) || (item.subtitle?.toLowerCase().includes(q) ?? false));
}

export function queryWebCollectionTracks(kind: CollectionKind, id: string): Track[] {
  if (kind === 'album') {
    return entries.filter((e) => e.track.albumId === id).map((e) => e.track);
  }
  if (kind === 'artist') {
    const decoded = decodeURIComponent(id).toLowerCase();
    return entries
      .filter((e) => e.track.artists.some((a) => a.toLowerCase() === decoded))
      .map((e) => e.track);
  }
  return [];
}

// --- Web HTML5 Audio Engine (for browser preview) ---
class WebAudioEngine {
  private audio = new Audio();
  private sourceQueue: Track[] = [];
  private queue: Track[] = [];
  private index = 0;
  private shuffle = (() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('yap-shuffle') === '1';
    } catch {
      return false;
    }
  })();
  private repeat: 'off' | 'all' | 'one' = 'off';
  private generation = 1;
  private listener: ((state: {
    playing: boolean;
    currentTime: number;
    duration: number;
    currentTrack: Track | null;
    currentTrackPath: string | null;
    nextTrack: Track | null;
    nextTrackPath: string | null;
    prevTrack: Track | null;
    prevTrackPath: string | null;
    queueIndex: number;
    queueGeneration: number;
    shuffle: boolean;
    repeat: 'off' | 'all' | 'one';
  }) => void) | null = null;

  constructor() {
    this.audio.addEventListener('timeupdate', () => this.emit());
    this.audio.addEventListener('loadedmetadata', () => this.emit());
    this.audio.addEventListener('play', () => this.emit());
    this.audio.addEventListener('pause', () => this.emit());
    this.audio.addEventListener('ended', () => {
      if (this.repeat === 'one') {
        this.audio.currentTime = 0;
        void this.audio.play();
      } else {
        this.next();
      }
    });
  }

  subscribe(fn: NonNullable<WebAudioEngine['listener']>) {
    this.listener = fn;
  }

  private emit() {
    const track = this.queue[this.index] ?? null;
    const nextTrack =
      this.queue.length > 1 ? (this.queue[(this.index + 1) % this.queue.length] ?? null) : null;
    const prevTrack =
      this.queue.length > 1
        ? (this.queue[(this.index - 1 + this.queue.length) % this.queue.length] ?? null)
        : null;
    this.listener?.({
      playing: !this.audio.paused && Boolean(track),
      currentTime: this.audio.currentTime || 0,
      duration: Number.isFinite(this.audio.duration) ? this.audio.duration : track?.duration ?? 0,
      currentTrack: track,
      currentTrackPath: track?.path ?? null,
      nextTrack,
      nextTrackPath: nextTrack?.path ?? null,
      prevTrack,
      prevTrackPath: prevTrack?.path ?? null,
      queueIndex: this.index,
      queueGeneration: this.generation,
      shuffle: this.shuffle,
      repeat: this.repeat,
    });
  }

  playTrack(track: Track, queue: Track[]) {
    this.sourceQueue = [...queue];
    if (this.shuffle && queue.length > 1) {
      const rest = spotifyShuffle(
        queue.filter((t) => t.path !== track.path),
        track,
      );
      this.queue = [track, ...rest];
      this.index = 0;
    } else {
      this.queue = [...queue];
      this.index = Math.max(0, this.queue.findIndex((t) => t.path === track.path));
    }
    this.generation++;
    this.replenishIfNeeded();
    this.loadAndPlay();
  }

  append(track: Track) {
    this.sourceQueue.push(track);
    this.queue.push(track);
    this.generation++;
    this.emit();
  }

  appendTail(tracks: Track[]) {
    if (tracks.length === 0) return;
    this.queue.push(...tracks);
    this.generation++;
    this.emit();
  }

  private replenishIfNeeded() {
    if (this.queue.length === 0 || entries.length < 2) return;
    const remaining = Math.max(0, this.queue.length - (this.index + 1));
    if (remaining > 5) return;
    const upcoming = new Set(this.queue.slice(this.index).map((t) => t.path));
    const allTracks = entries.map((e) => e.track);
    const lastTrack = this.queue[this.queue.length - 1];
    const fresh = allTracks.filter((t) => !upcoming.has(t.path));
    const pool = fresh.length > 0 ? fresh : allTracks.filter((t) => t.path !== lastTrack?.path);
    if (pool.length === 0) return;
    const batch = spotifyShuffle(pool, lastTrack).slice(0, 20);
    if (batch.length > 0) {
      this.queue.push(...batch);
      this.generation++;
    }
  }

  private loadAndPlay() {
    const track = this.queue[this.index];
    if (!track) return;
    const url = getWebTrackUrl(track.path);
    if (!url) return;
    this.audio.src = url;
    void this.audio.play().catch(() => undefined);
    this.emit();
  }

  setPlaying(playing: boolean) {
    if (playing) void this.audio.play().catch(() => undefined);
    else this.audio.pause();
    this.emit();
  }

  seek(position: number) {
    this.audio.currentTime = Math.max(0, position);
    this.emit();
  }

  next() {
    if (this.queue.length === 0) return;
    if (this.index + 1 < this.queue.length) {
      this.index++;
    } else if (this.repeat === 'all') {
      this.index = 0;
    } else if (this.shuffle && this.queue.length > 1) {
      const last = this.queue[this.index];
      this.queue = spotifyShuffle(this.sourceQueue.length > 0 ? this.sourceQueue : this.queue, last);
      this.index = 0;
      this.generation++;
    } else {
      this.audio.pause();
      this.emit();
      return;
    }
    this.replenishIfNeeded();
    this.loadAndPlay();
  }

  previous() {
    if (this.queue.length === 0) return;
    if (this.audio.currentTime > 4) {
      this.audio.currentTime = 0;
      this.emit();
      return;
    }
    this.index = this.index > 0 ? this.index - 1 : this.queue.length - 1;
    this.loadAndPlay();
  }

  jump(index: number) {
    if (index >= 0 && index < this.queue.length) {
      this.index = index;
      this.loadAndPlay();
    }
  }

  move(from: number, to: number) {
    if (
      from > this.index &&
      to > this.index &&
      from < this.queue.length &&
      to < this.queue.length &&
      from !== to
    ) {
      const [moved] = this.queue.splice(from, 1);
      if (moved) {
        this.queue.splice(to, 0, moved);
        this.generation++;
        this.emit();
      }
    }
  }

  remove(index: number) {
    if (index > this.index && index < this.queue.length) {
      this.queue.splice(index, 1);
      this.generation++;
      this.replenishIfNeeded();
      this.emit();
    }
  }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('yap-shuffle', this.shuffle ? '1' : '0');
      }
    } catch {
      // ignore storage errors
    }
    const current = this.queue[this.index];
    if (this.sourceQueue.length > 1) {
      if (this.shuffle && current) {
        const rest = spotifyShuffle(
          this.sourceQueue.filter((t) => t.path !== current.path),
          current,
        );
        this.queue = [current, ...rest];
        this.index = 0;
      } else {
        this.queue = [...this.sourceQueue];
        this.index = current ? Math.max(0, this.queue.findIndex((t) => t.path === current.path)) : 0;
      }
      this.generation++;
    }
    this.emit();
  }

  shuffleQueue() {
    this.shuffle = true;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('yap-shuffle', '1');
      }
    } catch {
      // ignore storage errors
    }
    const current = this.queue[this.index];
    if (current && this.queue.length > 1) {
      const prevUpcoming = this.queue.slice(this.index + 1).map((t) => t.path);
      const others = this.queue.filter((_, idx) => idx !== this.index);
      const shuffled = spotifyShuffle(others, current);
      if (
        shuffled.length >= 2 &&
        shuffled.length === prevUpcoming.length &&
        shuffled.every((t, i) => t.path === prevUpcoming[i])
      ) {
        const last = shuffled[shuffled.length - 1];
        shuffled[shuffled.length - 1] = shuffled[0];
        shuffled[0] = last;
      }
      this.queue = [current, ...shuffled];
      this.index = 0;
      this.generation++;
    }
    this.emit();
  }

  cycleRepeat() {
    this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
    this.emit();
  }

  inspect(offset: number) {
    const slice = this.queue.slice(offset);
    return {
      entries: slice.map((track) => ({ path: track.path, track })),
      offset,
      generation: this.generation,
      length: this.queue.length,
    };
  }
}

export const webAudio = new WebAudioEngine();

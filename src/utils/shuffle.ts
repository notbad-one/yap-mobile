import type { Track } from '@/types/Track';

function primaryArtistKey(track: Track, fallbackIndex: number): string {
  const artist = track.artists[0]?.trim().toLowerCase();
  if (artist) return artist;
  const albumArtist = track.albumArtist?.trim().toLowerCase();
  if (albumArtist) return albumArtist;
  return `__unknown_${fallbackIndex}`;
}

function albumKey(track: Track): string {
  return track.album?.trim().toLowerCase() ?? '';
}

function shuffleInPlace<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Spotify-style balanced shuffle:
 * 1) Groups tracks by artist (and spreads multi-album tracks within each artist).
 * 2) Distributes each artist's tracks evenly across [0, 1) with random phase + jitter.
 * 3) Runs a local swap pass to avoid back-to-back tracks by the same artist or album.
 */
export function spotifyShuffle(tracks: readonly Track[], avoidFirstTrack?: Track | null): Track[] {
  if (tracks.length <= 1) return [...tracks];

  const artistGroups = new Map<string, number[]>();
  tracks.forEach((track, index) => {
    const key = primaryArtistKey(track, index);
    const list = artistGroups.get(key) ?? [];
    list.push(index);
    artistGroups.set(key, list);
  });

  const positioned: Array<{ pos: number; index: number }> = [];

  for (const indices of artistGroups.values()) {
    // Sub-group by album inside artist so one artist's albums are also spread out
    const byAlbum = new Map<string, number[]>();
    for (const idx of indices) {
      const aKey = albumKey(tracks[idx]);
      const bucket = byAlbum.get(aKey) ?? [];
      bucket.push(idx);
      byAlbum.set(aKey, bucket);
    }

    const orderedArtistTracks: Array<{ subPos: number; index: number }> = [];
    for (const bucket of byAlbum.values()) {
      shuffleInPlace(bucket);
      const m = bucket.length;
      if (m === 1) {
        orderedArtistTracks.push({ subPos: Math.random(), index: bucket[0] });
      } else {
        const subStep = 1 / m;
        const subOffset = Math.random() * subStep;
        bucket.forEach((idx, i) => {
          const jitter = (Math.random() - 0.5) * 0.8 * subStep;
          const subPos = Math.min(0.999999, Math.max(0, i * subStep + subOffset + jitter));
          orderedArtistTracks.push({ subPos, index: idx });
        });
      }
    }
    orderedArtistTracks.sort((a, b) => a.subPos - b.subPos);

    const k = orderedArtistTracks.length;
    if (k === 1) {
      positioned.push({ pos: Math.random(), index: orderedArtistTracks[0].index });
    } else {
      const step = 1 / k;
      const offset = Math.random() * step;
      orderedArtistTracks.forEach((item, i) => {
        const jitter = (Math.random() - 0.5) * 0.8 * step;
        const pos = Math.min(0.999999, Math.max(0, i * step + offset + jitter));
        positioned.push({ pos, index: item.index });
      });
    }
  }

  positioned.sort((a, b) => a.pos - b.pos);
  const result = positioned.map((entry) => tracks[entry.index]);

  const conflicts = (a: Track, b: Track): boolean => {
    const aArtist = a.artists[0]?.trim().toLowerCase();
    const bArtist = b.artists[0]?.trim().toLowerCase();
    if (aArtist && bArtist && aArtist === bArtist) return true;
    const aAlbum = albumKey(a);
    const bAlbum = albumKey(b);
    return Boolean(aAlbum && bAlbum && aAlbum === bAlbum);
  };

  if (avoidFirstTrack && result.length > 1 && conflicts(avoidFirstTrack, result[0])) {
    const swapIdx = result.findIndex((candidate, idx) => idx > 0 && !conflicts(avoidFirstTrack, candidate));
    if (swapIdx > 0) {
      [result[0], result[swapIdx]] = [result[swapIdx], result[0]];
    }
  }

  for (let i = 1; i < result.length - 1; i += 1) {
    if (conflicts(result[i - 1], result[i])) {
      const windowEnd = Math.min(result.length, i + 12);
      for (let j = i + 1; j < windowEnd; j += 1) {
        if (!conflicts(result[i - 1], result[j]) && !conflicts(result[j], result[i + 1])) {
          [result[i], result[j]] = [result[j], result[i]];
          break;
        }
      }
    }
  }

  return result;
}

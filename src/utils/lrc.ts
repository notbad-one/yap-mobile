export type LyricLine = {
  time: number | null;
  text: string;
};

const LRC_TAG_GLOBAL = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_META_LINE = /^\[(ar|ti|al|by|offset|re|ve|length):.*\]$/i;

export function parseLyrics(rawLines: string[]): LyricLine[] {
  const timed: LyricLine[] = [];
  const plain: LyricLine[] = [];

  for (const raw of rawLines) {
    for (const rawLine of raw.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || LRC_META_LINE.test(trimmed)) continue;

      const timestamps: number[] = [];
      LRC_TAG_GLOBAL.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = LRC_TAG_GLOBAL.exec(trimmed)) !== null) {
        const min = Number(match[1]);
        const sec = Number(match[2]);
        const frac = match[3] ? Number(match[3].padEnd(3, '0')) / 1000 : 0;
        if (Number.isFinite(min) && Number.isFinite(sec) && Number.isFinite(frac)) {
          timestamps.push(min * 60 + sec + frac);
        }
      }

      const text = trimmed.replace(LRC_TAG_GLOBAL, '').trim();
      if (!text) continue;

      if (timestamps.length > 0) {
        for (const time of timestamps) {
          timed.push({ time, text });
        }
      } else {
        plain.push({ time: null, text });
      }
    }
  }

  if (timed.length > 0 && plain.length === 0) {
    timed.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
    return timed;
  }

  if (timed.length > 0) {
    // Mixed timed + untimed lines: preserve document order so manual partial sync stays predictable.
    const ordered: LyricLine[] = [];
    for (const raw of rawLines) {
      for (const rawLine of raw.split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (!trimmed || LRC_META_LINE.test(trimmed)) continue;
        const timestamps: number[] = [];
        LRC_TAG_GLOBAL.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = LRC_TAG_GLOBAL.exec(trimmed)) !== null) {
          const min = Number(match[1]);
          const sec = Number(match[2]);
          const frac = match[3] ? Number(match[3].padEnd(3, '0')) / 1000 : 0;
          timestamps.push(min * 60 + sec + frac);
        }
        const text = trimmed.replace(LRC_TAG_GLOBAL, '').trim();
        if (!text) continue;
        if (timestamps.length > 0) {
          for (const time of timestamps) ordered.push({ time, text });
        } else {
          ordered.push({ time: null, text });
        }
      }
    }
    return ordered;
  }

  return plain;
}

export function formatLrcTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalCs = Math.round(safe * 100);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
}

export function formatSyncClock(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalCs = Math.round(safe * 100);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function serializeLrc(lines: readonly LyricLine[]): string {
  return lines
    .map((line) => {
      const text = line.text.trim();
      if (!text) return '';
      if (line.time !== null && Number.isFinite(line.time)) {
        return `${formatLrcTimestamp(line.time)} ${text}`;
      }
      return text;
    })
    .filter(Boolean)
    .join('\n');
}

export function findActiveLyricIndex(lines: readonly LyricLine[], effectiveTime: number): number {
  let active = -1;
  let bestTime = -Infinity;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].time;
    if (t !== null && t <= effectiveTime && t >= bestTime) {
      bestTime = t;
      active = i;
    }
  }
  return active;
}

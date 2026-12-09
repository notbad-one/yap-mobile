import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'preact/hooks';
import { IconX } from '@/components/Icons';
import { useAnimatedSheet } from '@/hooks/useAnimatedSheet';
import { useMetadataLookup } from '@/hooks/useLibrary';
import { useSettingsStore } from '@/stores/settingsStore';
import type { Track } from '@/types/Track';
import { isTauri } from '@/utils/isTauri';

export type MetadataAttempt = {
  source: string;
  status: string;
  cached: boolean;
  catalogs: string[];
};

export type MetadataLogEntry = {
  track: Track;
  status: string;
  attempts?: MetadataAttempt[];
};

export type MetadataLogPage = {
  entries: MetadataLogEntry[];
  scanned: number;
  total: number;
  updated: number;
  issues: number;
};

type MetadataLogModalProps = {
  open: boolean;
  onClose: () => void;
};

const STATUS_LABELS: Record<string, string> = {
  updated: 'Обновлено',
  unchanged: 'Актуально',
  searching: 'Поиск...',
  missing: 'Не найдено',
  error: 'Ошибка',
  unavailable: 'Недоступен',
};

const SOURCE_LABELS: Record<string, string> = {
  deezer: 'Deezer',
  itunes: 'iTunes',
  musicBrainz: 'MusicBrainz',
  genius: 'Genius',
  ommr: 'OMMR',
};

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'updated':
      return 'bg-yap-active-row text-yap-accent-light';
    case 'error':
    case 'unavailable':
      return 'bg-yap-danger-soft text-yap-danger-text';
    case 'searching':
      return 'bg-yap-accent/20 text-yap-accent-light';
    default:
      return 'bg-yap-hover text-yap-muted';
  }
}

export function MetadataLogModal({ open, onClose }: MetadataLogModalProps) {
  const {
    rendered,
    requestClose,
    backdropClass,
    backdropStyle,
    sheetEnterClass,
    sheetProps,
    sheetStyle,
  } = useAnimatedSheet({ open, onClose });

  const [metaLog, setMetaLog] = useState<MetadataLogPage | null>(null);
  const [loading, setLoading] = useState(false);

  const musicFolders = useSettingsStore((s) => s.musicFolders);
  const [selectedFolder, setSelectedFolder] = useState(musicFolders[0] ?? '');
  const metadataLookupRunning = useMetadataLookup((s) => s.running);
  const logRevision = useMetadataLookup((s) => s.logRevision);

  useEffect(() => {
    if (!musicFolders.includes(selectedFolder)) {
      setSelectedFolder(musicFolders[0] ?? '');
    }
  }, [musicFolders, selectedFolder]);

  useEffect(() => {
    if (!open) return;
    if (!isTauri()) {
      setMetaLog(null);
      return;
    }
    const folder = selectedFolder || (musicFolders[0] ?? '');
    if (!folder) {
      setMetaLog(null);
      return;
    }
    let active = true;
    if (!metaLog) {
      setLoading(true);
    }
    void invoke<MetadataLogPage>('library_metadata_log', { folder, before: null })
      .then((res) => {
        if (active) setMetaLog(res);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, selectedFolder, musicFolders, logRevision, metadataLookupRunning]);

  if (!rendered) return null;

  const progressPercent =
    metaLog && metaLog.total > 0
      ? Math.min(100, Math.round((metaLog.scanned / metaLog.total) * 100))
      : 0;

  return (
    <div
      style={backdropStyle}
      className={`${backdropClass} fixed inset-0 z-50 flex items-end justify-center bg-black/70`}
      onClick={() => requestClose()}
    >
      <div
        {...sheetProps}
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
        className={`${sheetEnterClass} flex max-h-[84dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[10px]`}
      >
        <div className="mx-auto mb-[10px] h-[4px] w-[38px] flex-none rounded-full bg-yap-pill" />
        <div className="mb-[12px] flex flex-none items-center justify-between">
          <div className="flex items-center gap-[8px]">
            <h2 className="m-0 text-[17px] font-medium text-yap-text">Журнал метаданных</h2>
            {metadataLookupRunning && <span className="kit-spinner text-[14px] text-yap-accent-light" />}
          </div>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={() => requestClose()}
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated hover:text-yap-text"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="min-h-[220px] flex-1 overflow-y-auto [scrollbar-width:none]">
          {loading && !metaLog ? (
            <div className="flex h-[180px] items-center justify-center text-yap-muted">
              <span className="kit-spinner" />
            </div>
          ) : (
            <div className="flex flex-col gap-[8px]">
              {musicFolders.length > 1 && (
                <select
                  value={selectedFolder}
                  onChange={(e) => setSelectedFolder((e.target as HTMLSelectElement).value)}
                  className="h-[34px] w-full rounded-[10px] border border-yap-border-strong bg-yap-surface px-[10px] text-[12px] text-yap-text outline-none"
                >
                  {musicFolders.map((dir) => (
                    <option key={dir} value={dir}>
                      {dir}
                    </option>
                  ))}
                </select>
              )}

              {metaLog && metaLog.total > 0 && (
                <div className="flex flex-col gap-[6px] rounded-[12px] border border-yap-border bg-yap-surface p-[10px]">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-yap-muted">
                      {metadataLookupRunning ? 'Обновление тегов...' : 'Последняя проверка'}
                    </span>
                    <span className="font-medium text-yap-text">
                      {metaLog.scanned} / {metaLog.total} ({progressPercent}%)
                    </span>
                  </div>
                  <div className="h-[5px] w-full overflow-hidden rounded-full bg-yap-elevated">
                    <div
                      className="h-full rounded-full bg-yap-accent transition-[width] duration-200 ease-out"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {metaLog && (
                <div className="grid grid-cols-3 gap-[6px] text-center">
                  <div className="rounded-[10px] bg-yap-surface p-[8px]">
                    <p className="m-0 text-[16px] font-medium text-yap-accent-light">{metaLog.scanned}</p>
                    <p className="m-0 text-[11px] text-yap-muted">Проверено</p>
                  </div>
                  <div className="rounded-[10px] bg-yap-surface p-[8px]">
                    <p className="m-0 text-[16px] font-medium text-yap-accent-light">{metaLog.updated}</p>
                    <p className="m-0 text-[11px] text-yap-muted">Обновлено</p>
                  </div>
                  <div className="rounded-[10px] bg-yap-surface p-[8px]">
                    <p className="m-0 text-[16px] font-medium text-yap-danger-text">{metaLog.issues}</p>
                    <p className="m-0 text-[11px] text-yap-muted">Ошибок</p>
                  </div>
                </div>
              )}

              {!metaLog || metaLog.entries.length === 0 ? (
                <div className="flex h-[140px] items-center justify-center text-[13px] text-yap-muted">
                  Записей о метаданных пока нет
                </div>
              ) : (
                metaLog.entries.slice(0, 50).map((entry, idx) => (
                  <div
                    key={`${entry.track.path}-${idx}`}
                    className="flex items-center justify-between gap-[8px] rounded-[10px] bg-yap-surface px-[12px] py-[8px]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="m-0 truncate text-[13px] font-medium text-yap-text">
                        {entry.track.name}
                      </p>
                      <p className="m-0 truncate text-[11px] text-yap-muted">
                        {entry.track.artists.join(', ') || 'Без исполнителя'}
                      </p>
                      {entry.attempts && entry.attempts.length > 0 && (
                        <p className="m-0 mt-[2px] truncate text-[10px] text-yap-muted/80">
                          {entry.attempts
                            .map((a) => {
                              const label = SOURCE_LABELS[a.source] ?? a.source;
                              const mark =
                                a.status === 'found'
                                  ? '✓'
                                  : a.status === 'searching'
                                    ? '…'
                                    : a.status === 'error'
                                      ? '!'
                                      : '×';
                              return `${label} ${mark}`;
                            })
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    <span
                      className={`flex-none rounded-full px-[8px] py-[2px] text-[11px] ${statusBadgeClass(entry.status)}`}
                    >
                      {STATUS_LABELS[entry.status] ?? entry.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

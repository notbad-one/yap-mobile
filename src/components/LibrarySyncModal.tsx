import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'preact/hooks';
import { IconRefresh, IconSearch, IconX } from '@/components/Icons';
import { Switch } from '@/components/Switch';
import {
  cancelLibrarySync,
  configureLibrarySync,
  loadLibrarySync,
  runLibrarySync,
  useLibrarySync,
} from '@/stores/librarySyncStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { isTauri } from '@/utils/isTauri';

type Peer = { address: string; name: string; invite: string };

const PHASE_LABELS: Record<string, string> = {
  preparing: 'Проверка подключения',
  indexing: 'Сверка локальных треков',
  sending: 'Отправка треков',
  receiving: 'Получение треков',
  applying: 'Обновление медиатеки и плейлистов',
  publishing: 'Публикация изменений',
};

type LibrarySyncModalProps = {
  open: boolean;
  onClose: () => void;
};

export function LibrarySyncModal({ open, onClose }: LibrarySyncModalProps) {
  const { status, running, configuring, cancelling, approvalDeadline, progress, error } =
    useLibrarySync();
  const folders = useSettingsStore((s) => s.musicFolders);

  const [folder, setFolder] = useState('');
  const [automatic, setAutomatic] = useState(false);
  const [peers, setPeers] = useState<Peer[]>();
  const [selectedPeer, setSelectedPeer] = useState<Peer>();
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');

  useEffect(() => {
    if (!open || !isTauri()) return;
    void loadLibrarySync();
  }, [open]);

  useEffect(() => {
    setFolder(status?.config?.destination ?? folders[0] ?? '');
    setAutomatic(status?.config?.automatic ?? false);
    setSelectedPeer(undefined);
  }, [status?.config, folders]);

  if (!open) return null;

  const findPeers = async () => {
    if (!isTauri()) return;
    setScanning(true);
    setScanError('');
    try {
      setPeers(await invoke<Peer[]>('library_sync_discover'));
    } catch (reason) {
      setScanError(String(reason));
    } finally {
      setScanning(false);
    }
  };

  const target = folder || folders[0] || '';
  const invite = selectedPeer?.invite ?? status?.config?.invite ?? null;
  const busy = running || configuring;
  const ready = folders.includes(target) && Boolean(invite);

  const handleSaveAndSync = async () => {
    if (!ready) return;
    const ok = await configureLibrarySync({ folder: target, automatic, invite });
    if (ok) {
      void runLibrarySync();
    }
  };

  return (
    <div
      className="yap-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/70"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="yap-sheet-enter flex max-h-[86dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[14px]"
      >
        <div className="mb-[12px] flex flex-none items-center justify-between">
          <h2 className="m-0 text-[17px] font-medium text-yap-text">Синхронизация с ПК</h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-[12px] overflow-y-auto [scrollbar-width:none]">
          <div className="rounded-[12px] border border-yap-border bg-yap-surface p-[12px]">
            <p className="m-0 text-[13px] font-medium text-yap-text">Папка для синхронизации</p>
            <p className="m-0 mt-[2px] text-[12px] text-yap-muted">
              Входящие треки сохраняются в подпапку «YAP Sync».
            </p>
            {folders.length === 0 ? (
              <p className="m-0 mt-[8px] text-[12px] text-yap-danger-text">
                Сначала добавьте хотя бы одну папку медиатеки.
              </p>
            ) : (
              <select
                value={target}
                disabled={busy}
                onChange={(e) => setFolder((e.target as HTMLSelectElement).value)}
                className="mt-[8px] h-[40px] w-full rounded-[10px] border border-yap-border-strong bg-yap-window px-[10px] text-[13px] text-yap-text outline-none"
              >
                {folders.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="rounded-[12px] border border-yap-border bg-yap-surface p-[12px]">
            <div className="flex items-center justify-between gap-[10px]">
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[13px] font-medium text-yap-text">Сервер в Wi-Fi сети</p>
                <p className="m-0 truncate text-[12px] text-yap-muted">
                  {status?.address
                    ? `Подключено: ${status.address}`
                    : 'Включите YAP Sync на ПК в той же сети'}
                </p>
              </div>
              <button
                type="button"
                disabled={scanning || busy}
                onClick={() => void findPeers()}
                className="flex h-[36px] flex-none items-center gap-[6px] rounded-[10px] bg-yap-accent px-[12px] text-[12px] font-medium text-white disabled:opacity-50"
              >
                {scanning ? <span className="kit-spinner text-[12px]" /> : <IconSearch size={14} />}
                <span>Найти ПК</span>
              </button>
            </div>

            {scanError && <p className="m-0 mt-[8px] text-[12px] text-yap-danger-text">{scanError}</p>}

            {peers && peers.length === 0 && (
              <p className="m-0 mt-[8px] text-[12px] text-yap-muted">
                Серверы YAP Sync в локальной сети не найдены.
              </p>
            )}

            {peers && peers.length > 0 && (
              <div className="mt-[8px] flex flex-col gap-[6px]">
                {peers.map((peer) => {
                  const active = selectedPeer?.invite === peer.invite;
                  return (
                    <button
                      key={peer.address}
                      type="button"
                      onClick={() => setSelectedPeer(peer)}
                      className={`flex items-center justify-between rounded-[10px] border px-[10px] py-[8px] text-left text-[13px] ${
                        active
                          ? 'border-yap-accent bg-yap-active-row text-yap-text'
                          : 'border-yap-border-strong bg-yap-surface-alt text-yap-muted'
                      }`}
                    >
                      <span className="font-medium text-yap-text">{peer.name}</span>
                      <span className="text-[12px]">{peer.address}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between rounded-[12px] border border-yap-border bg-yap-surface px-[12px] py-[10px]">
            <div>
              <p className="m-0 text-[13px] font-medium text-yap-text">Автосинхронизация</p>
              <p className="m-0 text-[12px] text-yap-muted">Каждые 2 минуты при открытом плеере</p>
            </div>
            <Switch checked={automatic} onChange={setAutomatic} ariaLabel="Автосинхронизация" />
          </div>

          {approvalDeadline && (
            <div className="rounded-[12px] border border-yap-accent/50 bg-yap-active-row p-[12px] text-[12px] text-yap-text">
              Ожидается подтверждение доступа на компьютере в настройках YAP Sync...
            </div>
          )}

          {error && (
            <div className="rounded-[12px] border border-yap-danger/40 bg-yap-danger-soft p-[12px] text-[12px] text-yap-danger-text">
              {error}
            </div>
          )}

          {running && progress && (
            <div className="rounded-[12px] border border-yap-border bg-yap-surface p-[12px]">
              <p className="m-0 text-[13px] text-yap-text">
                {PHASE_LABELS[progress.phase] ?? progress.phase}
              </p>
              {progress.total ? (
                <p className="m-0 mt-[4px] text-[12px] text-yap-muted">
                  {progress.current} / {progress.total}
                </p>
              ) : null}
            </div>
          )}

          {status?.report && !running && (
            <div className="rounded-[12px] border border-yap-border bg-yap-surface p-[12px] text-[12px] text-yap-muted">
              Последний обмен: треков {status.report.tracks}, импортировано {status.report.imported},
              плейлистов {status.report.playlists}
            </div>
          )}
        </div>

        <div className="mt-[12px] flex flex-none gap-[8px]">
          {running ? (
            <button
              type="button"
              disabled={cancelling}
              onClick={() => void cancelLibrarySync()}
              className="h-[46px] w-full rounded-[12px] bg-yap-danger text-[14px] font-medium text-white"
            >
              Отменить синхронизацию
            </button>
          ) : (
            <button
              type="button"
              disabled={!ready || busy}
              onClick={() => void handleSaveAndSync()}
              className="flex h-[46px] w-full items-center justify-center gap-[8px] rounded-[12px] bg-yap-accent text-[14px] font-medium text-white disabled:opacity-50"
            >
              <IconRefresh size={16} />
              <span>Синхронизировать</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

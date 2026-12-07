import { create } from 'zustand';
import {
  closePreview,
  preparePreview,
  setPreviewPlaying,
  usePlayerStore,
} from '@/stores/playerStore';
import { isTauri } from '@/utils/isTauri';
import { toast } from '@/utils/toast';
import { type MusicSearchResult, startMusicPreview, YtDlpError } from '@/utils/ytDlp';

type MusicPreviewState = {
  videoId: string | null;
  previewId: number | null;
  result: MusicSearchResult | null;
};

export const useMusicPreview = create<MusicPreviewState>(() => ({
  videoId: null,
  previewId: null,
  result: null,
}));

let previewSeq = 0;

usePlayerStore.subscribe((state, previous) => {
  if (state.preview === previous.preview) return;
  const local = useMusicPreview.getState();
  if (!state.preview) {
    if (local.videoId !== null || local.previewId !== null || local.result !== null) {
      useMusicPreview.setState({ videoId: null, previewId: null, result: null });
    }
    return;
  }
  if (local.previewId !== null && state.preview.id !== local.previewId) {
    useMusicPreview.setState({ videoId: null, previewId: null, result: null });
  }
});

export const stopExternalPreview = () => {
  previewSeq += 1;
  const current = usePlayerStore.getState().preview;
  if (current) {
    closePreview(current.id);
  }
  useMusicPreview.setState({ videoId: null, previewId: null, result: null });
};

export const toggleExternalPreview = async (result: MusicSearchResult) => {
  if (!isTauri()) {
    toast.info('Предпросмотр доступен в нативном приложении');
    return;
  }

  const current = usePlayerStore.getState().preview;
  const active = useMusicPreview.getState();
  if (current && active.videoId === result.id) {
    if (current.loading) {
      stopExternalPreview();
    } else {
      setPreviewPlaying(current.id, !current.playing);
    }
    return;
  }

  const seq = ++previewSeq;
  useMusicPreview.setState({ videoId: result.id, previewId: null, result });
  try {
    const id = await preparePreview(result.title, result.artist ?? '');
    if (seq !== previewSeq) {
      closePreview(id);
      return;
    }
    useMusicPreview.setState({ videoId: result.id, previewId: id, result });
    await startMusicPreview(id, result.id);
  } catch (error) {
    if (error instanceof YtDlpError && error.state === 'previewCancelled') {
      return;
    }
    if (seq === previewSeq) {
      useMusicPreview.setState({ videoId: null, previewId: null, result: null });
    }
    toast.error(error instanceof Error ? error.message : 'Не удалось воспроизвести предпросмотр');
  }
};

export type VolumeNormalizationLevel = 'quiet' | 'normal' | 'loud';

export type TransitionPreset = 'auto' | 'blend' | 'linear' | 'dip' | 'rise' | 'bassSwap' | 'lowPass' | 'highPass' | 'cut' | 'outro' | 'hook';

export type PlaylistTransition = {
  preset: TransitionPreset;
  seconds: number;
  trim: number;
  cue: number;
  intensity: number;
};

export type TransitionSettings = {
  enabled: boolean;
  mode: 'smooth' | 'advanced';
  seconds: number;
  maxSeconds: number;
  preset: TransitionPreset;
  intensity: number;
  trimSilence: boolean;
  alignBeats: boolean;
};

export type ResolverMode = 'off' | 'local' | 'remote';

export type MetadataSource = 'auto' | 'ommr' | 'deezer' | 'itunes' | 'musicBrainz' | 'genius' | 'off';
export type LyricsSource = 'auto' | 'local' | import('@/utils/lyrica').LyricaProvider | 'genius';
export type DownloadBackend = 'youtube' | 'soundcloudrips';
export type SoundCloudRipsFormat = 'mp3' | 'm4a' | 'flac' | 'wav' | 'opus' | 'ogg' | 'aac' | 'webm';
export type ToolName = 'yt-dlp' | 'ffmpeg' | 'ommr' | 'lyrica' | 'genius';
export type ThemeMode = 'system' | 'light' | 'dark';
export type AnimationSpeed = 'off' | 'fast' | 'normal' | 'slow';
export type VolumeGestureBinding = { modifiers: number; key: string | null };

export type Settings = {
  theme: ThemeMode;
  animationSpeed?: AnimationSpeed;
  downloadBackend: DownloadBackend;
  soundcloudRipsFormat: SoundCloudRipsFormat;
  metadataSource: MetadataSource;
  showExternalAlbumTracks: boolean;
  lyricsSource: LyricsSource;
  showAudioInfo: boolean;
  separateVideoLyrics: boolean;
  suspendHiddenVideo: boolean;
  lyricaEnabled: boolean;
  resolverMode?: ResolverMode;
  resolverSources: string[];
  resolverUrl: string;
  musicFolders: string[];
  volumeNormEnabled: boolean;
  volumeNormLevel: VolumeNormalizationLevel;
  volumeGesture: VolumeGestureBinding | null;
  volumeGestureEnabled?: boolean;
  restartOnPrevious: boolean;
  pauseOnDisconnect?: boolean;
  onboardingCompleted?: boolean;
  transitions: TransitionSettings;
};

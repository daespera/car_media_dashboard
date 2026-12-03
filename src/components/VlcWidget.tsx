import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioLines,
  ExternalLink,
  EyeOff,
  Film,
  FolderOpen,
  Music,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Usb,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import {
  formatMediaSize,
  VlcLibraryService,
  VlcLibrarySnapshot,
  VlcMediaEntry,
} from '../services/vlcLibraryService';

type VlcViewTab = 'player' | 'library';
type DriveFilter = 'all' | 'externalOnly' | 'internalOnly';

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60)
    .toString()
    .padStart(2, '0');
  const secs = (total % 60).toString().padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mins}:${secs}` : `${mins}:${secs}`;
}

function displayMediaTitle(
  source: string | null,
  explicitTitle: string | null,
): string {
  if (explicitTitle) return explicitTitle;
  if (!source) return 'VLC Media Player';
  if (source.startsWith('blob:')) return 'Local Media File';
  const segments = source.split('/');
  const last = segments[segments.length - 1];
  return last || source;
}

export const VlcWidget: React.FC<{ mini: boolean }> = ({ mini }) => {
  const {
    vlcMediaSource,
    vlcMediaTitle,
    vlcDeepLink,
    isNavigationSpeaking,
    setVlcMediaSource,
    showToast,
  } = useAppState();

  const [viewTab, setViewTab] = useState<VlcViewTab>('player');
  const [driveFilter, setDriveFilter] = useState<DriveFilter>('all');
  const [isScanning, setIsScanning] = useState(false);
  const [librarySnapshot, setLibrarySnapshot] = useState<VlcLibrarySnapshot>(
    () => VlcLibraryService.createDefaultSnapshot(),
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [pausedByNav, setPausedByNav] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [positionSec, setPositionSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoPlayNextRef = useRef(false);

  // Reset player error/position when media source changes
  useEffect(() => {
    setHasError(false);
    setErrorMessage('');
    setPositionSec(0);
    setDurationSec(0);
    setPausedByNav(false);

    const video = videoRef.current;
    if (!video) return;

    video.load();
    if (autoPlayNextRef.current) {
      autoPlayNextRef.current = false;
      void video.play().catch(() => {
        setIsPlaying(false);
      });
    }
  }, [vlcMediaSource]);

  // Automatically pause/resume during spoken navigation directions
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (isNavigationSpeaking) {
      if (!video.paused && !pausedByNav) {
        setPausedByNav(true);
        video.pause();
      }
    } else if (pausedByNav) {
      setPausedByNav(false);
      void video.play().catch(() => {});
    }
  }, [isNavigationSpeaking, pausedByNav]);

  const activeIsAudio = useMemo(() => {
    const titleOrPath = vlcMediaTitle || vlcMediaSource || '';
    const dot = titleOrPath.lastIndexOf('.');
    if (dot >= 0) {
      return VlcLibraryService.isAudioExtension(titleOrPath.slice(dot));
    }
    const matching = librarySnapshot.items.find(
      (i) => i.path === vlcMediaSource,
    );
    return matching?.isAudio ?? false;
  }, [vlcMediaSource, vlcMediaTitle, librarySnapshot.items]);

  const filteredItems = useMemo(() => {
    switch (driveFilter) {
      case 'all':
        return librarySnapshot.items;
      case 'externalOnly':
        return librarySnapshot.items.filter((item) => item.isExternalDrive);
      case 'internalOnly':
        return librarySnapshot.items.filter((item) => !item.isExternalDrive);
    }
  }, [librarySnapshot.items, driveFilter]);

  const handleSelectDirectoryOrFiles = async () => {
    setIsScanning(true);
    try {
      const picker = (
        window as Window & {
          showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
        }
      ).showDirectoryPicker;

      if (picker) {
        const dirHandle = await picker();
        const collected: File[] = [];

        const walk = async (handle: FileSystemDirectoryHandle, depth = 0) => {
          if (depth > 3) return;
          for await (const entry of (
            handle as unknown as {
              values: () => AsyncIterable<FileSystemHandle>;
            }
          ).values()) {
            if (entry.kind === 'file') {
              const file = await (entry as FileSystemFileHandle).getFile();
              collected.push(file);
            } else if (entry.kind === 'directory') {
              await walk(entry as FileSystemDirectoryHandle, depth + 1);
            }
          }
        };

        await walk(dirHandle);
        const snapshot = VlcLibraryService.buildSnapshotFromFileList(
          collected,
          {
            isExternalDrive: true,
            volumeLabel: `Drive (${dirHandle.name})`,
          },
        );
        setLibrarySnapshot(snapshot);
        setIsScanning(false);
        return;
      }
    } catch {
      // User cancelled or directory picker unsupported — fall back to file input
    }

    setIsScanning(false);
    fileInputRef.current?.click();
  };

  const handleFilesPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const snapshot = VlcLibraryService.buildSnapshotFromFileList(files, {
      isExternalDrive: true,
      volumeLabel: 'External Drive (Selected)',
    });
    setLibrarySnapshot(snapshot);
    e.target.value = '';
  };

  const playLibraryEntry = (entry: VlcMediaEntry) => {
    autoPlayNextRef.current = true;
    setVlcMediaSource(entry.path, `${entry.title}.${entry.extension.toLowerCase()}`);
    setViewTab('player');
    setControlsVisible(false);
  };

  const togglePlayPause = () => {
    const video = videoRef.current;
    if (!video) return;
    setPausedByNav(false);
    if (video.paused) {
      void video.play().catch(() => {
        setHasError(true);
        setErrorMessage('Unable to play media in browser player');
      });
      setControlsVisible(false);
    } else {
      video.pause();
      setControlsVisible(true);
    }
  };

  const seekRelative = (seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const maxSec = durationSec > 0 ? durationSec : 0;
    const target = Math.max(0, Math.min(video.currentTime + seconds, maxSec));
    video.currentTime = target;
    setPositionSec(target);
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !isMuted;
    video.muted = nextMuted;
    setIsMuted(nextMuted);
  };

  const openVlcApp = () => {
    try {
      const target =
        vlcDeepLink && /^https?:\/\//i.test(vlcDeepLink)
          ? vlcDeepLink
          : 'https://play.google.com/store/apps/details?id=org.videolan.vlc';
      window.open(target, '_blank', 'noopener,noreferrer');
    } catch {
      showToast('Could not open VLC app');
    }
  };

  const externalDrives = librarySnapshot.volumes.filter(
    (v) => v.isExternalDrive,
  );
  const externalCount = externalDrives.length;
  const totalCount = librarySnapshot.items.length;
  const inLibrary = viewTab === 'library';

  const renderHeader = (insideStage: boolean) => (
    <div
      className={`flex items-center gap-2 ${
        insideStage ? 'mb-0' : mini ? 'mb-1.5' : 'mb-2.5'
      }`}
    >
      <div className="p-0.5 bg-[#131923]/92 rounded-lg border border-white/12 flex items-center shrink-0">
        <button
          type="button"
          onClick={() => setViewTab('player')}
          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
            viewTab === 'player'
              ? 'bg-[#F97316] text-[#0B0F17]'
              : 'text-[#CBD5E1] hover:text-white'
          }`}
        >
          Player
        </button>
        <button
          type="button"
          onClick={() => setViewTab('library')}
          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
            viewTab === 'library'
              ? 'bg-[#F97316] text-[#0B0F17]'
              : 'text-[#CBD5E1] hover:text-white'
          }`}
        >
          {totalCount > 0 ? `Library (${totalCount})` : 'Library'}
        </button>
      </div>

      <span
        className={`flex-1 min-w-0 truncate font-medium ${
          mini ? 'text-[11px]' : 'text-[13px]'
        } ${
          pausedByNav || externalCount > 0
            ? 'text-[#FDBA74]'
            : 'text-[#E2E8F0]'
        }`}
      >
        {pausedByNav
          ? 'Paused for navigation'
          : externalCount > 0
            ? `${externalCount} USB/SD drive${externalCount > 1 ? 's' : ''}`
            : displayMediaTitle(vlcMediaSource, vlcMediaTitle)}
      </span>

      {!mini && (
        <button
          type="button"
          onClick={openVlcApp}
          className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#38BDF8] hover:bg-white/5 rounded-lg cursor-pointer shrink-0"
        >
          <ExternalLink className="w-4 h-4" />
          <span>Open VLC</span>
        </button>
      )}
    </div>
  );

  if (hasError && viewTab === 'player') {
    return (
      <div className="w-full h-full bg-[#0F172A] p-4 flex items-center justify-center">
        <div className="flex flex-col items-center text-center max-w-sm">
          <AlertCircle className="w-9 h-9 text-[#F59E0B]" />
          <p className="mt-2.5 text-[13px] text-[#E2E8F0]">
            {errorMessage || 'Unable to open media in VLC player'}
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setHasError(false);
                setErrorMessage('');
                videoRef.current?.load();
              }}
              className="px-3.5 py-1.5 rounded-full bg-[#38BDF8] text-[#0B0F17] text-xs font-semibold cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setViewTab('library')}
              className="px-3.5 py-1.5 rounded-full border border-[#334155] text-[#CBD5E1] text-xs font-medium hover:bg-white/5 cursor-pointer"
            >
              Open Library
            </button>
            <button
              type="button"
              onClick={openVlcApp}
              className="px-3.5 py-1.5 rounded-full border border-[#334155] text-[#CBD5E1] text-xs font-medium hover:bg-white/5 flex items-center gap-1 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open VLC App</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`w-full h-full flex flex-col overflow-hidden ${
        inLibrary
          ? `bg-[#0B0F17] ${mini ? 'p-2.5' : 'p-[18px]'}`
          : 'bg-black p-0'
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="video/*,audio/*"
        onChange={handleFilesPicked}
        className="hidden"
      />

      {inLibrary ? (
        <>
          {renderHeader(false)}
          <div className="flex-1 min-h-0 flex flex-col">
            {/* External Storage Bar */}
            <div className="px-2.5 py-2 bg-[#131923] rounded-[10px] border border-white/10 flex items-center gap-2 shrink-0">
              <Usb
                className={`w-[18px] h-[18px] shrink-0 ${
                  externalDrives.length > 0
                    ? 'text-[#F97316]'
                    : 'text-[#64748B]'
                }`}
              />
              <span className="flex-1 min-w-0 truncate text-xs text-[#E2E8F0]">
                {externalDrives.length > 0
                  ? externalDrives
                      .map((d) => `${d.label} (${d.itemCount})`)
                      .join(' · ')
                  : 'Select a local folder or USB drive to mount media'}
              </span>
              <button
                type="button"
                onClick={handleSelectDirectoryOrFiles}
                className="px-2 py-1 text-[11px] font-medium text-[#38BDF8] hover:bg-white/5 rounded cursor-pointer shrink-0"
              >
                Mount Drive
              </button>
              <button
                type="button"
                disabled={isScanning}
                title="Rescan external drives and library"
                onClick={handleSelectDirectoryOrFiles}
                className="p-1 text-[#94A3B8] hover:text-white rounded cursor-pointer shrink-0"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`}
                />
              </button>
            </div>

            {/* Filter Tabs */}
            <div className="flex items-center gap-1.5 my-2 shrink-0">
              {(
                [
                  ['all', 'All'],
                  ['externalOnly', 'External Drive'],
                  ['internalOnly', 'Internal'],
                ] as const
              ).map(([value, label]) => {
                const selected = driveFilter === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setDriveFilter(value)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#F97316]/16 border-[#F97316]/45 text-[#FDBA74]'
                        : 'bg-[#131923] border-white/10 text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Media List */}
            <div className="flex-1 min-h-0 overflow-y-auto">
              {filteredItems.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center p-3 text-center">
                  <FolderOpen className="w-[30px] h-[30px] text-[#64748B]" />
                  <p className="mt-2 text-xs text-[#94A3B8]">
                    {driveFilter === 'externalOnly'
                      ? 'Select a local USB OTG / SD folder using Mount Drive.'
                      : 'No local video or audio files found.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#1E293B]">
                  {filteredItems.map((item) => {
                    const isCurrent = vlcMediaSource === item.path;
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => playLibraryEntry(item)}
                        className={`w-full flex items-center gap-3 px-2 rounded-lg text-left transition-colors cursor-pointer ${
                          mini ? 'py-1.5' : 'py-2.5'
                        } ${
                          isCurrent
                            ? 'bg-[#F97316]/12'
                            : 'hover:bg-[#131923]'
                        }`}
                      >
                        {item.isExternalDrive ? (
                          <Usb
                            className={`w-5 h-5 shrink-0 ${
                              isCurrent ? 'text-[#F97316]' : 'text-[#94A3B8]'
                            }`}
                          />
                        ) : item.isAudio ? (
                          <Music
                            className={`w-5 h-5 shrink-0 ${
                              isCurrent ? 'text-[#F97316]' : 'text-[#94A3B8]'
                            }`}
                          />
                        ) : (
                          <Film
                            className={`w-5 h-5 shrink-0 ${
                              isCurrent ? 'text-[#F97316]' : 'text-[#94A3B8]'
                            }`}
                          />
                        )}

                        <div className="flex-1 min-w-0">
                          <div
                            className={`text-[13px] truncate text-[#F8FAFC] ${
                              isCurrent ? 'font-semibold' : 'font-medium'
                            }`}
                          >
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[#94A3B8] truncate">
                            {item.volumeLabel} · {item.folderName} ·{' '}
                            {item.extension} · {formatMediaSize(item.sizeBytes)}
                          </div>
                        </div>

                        {isCurrent ? (
                          <AudioLines className="w-5 h-5 text-[#F97316] shrink-0" />
                        ) : (
                          <Play className="w-5 h-5 text-[#64748B] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        /* Player Stage */
        <div
          onClick={() => {
            if (!controlsVisible) setControlsVisible(true);
          }}
          className="relative flex-1 min-h-0 w-full flex items-center justify-center bg-black"
        >
          <video
            ref={videoRef}
            src={vlcMediaSource}
            preload="metadata"
            playsInline
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onTimeUpdate={(e) => setPositionSec(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) =>
              setDurationSec(e.currentTarget.duration || 0)
            }
            onError={() => {
              setHasError(true);
              setErrorMessage('Unable to open media in VLC player');
            }}
            className="w-full h-full object-contain"
          />

          {/* Audio Poster Overlay */}
          {activeIsAudio && (
            <div className="absolute inset-0 bg-[#131923] flex flex-col items-center justify-center p-4 pointer-events-none">
              <Music className="w-9 h-9 text-[#F97316]" />
              <span className="mt-1.5 text-[13px] font-semibold text-[#F8FAFC] truncate max-w-full">
                {displayMediaTitle(vlcMediaSource, vlcMediaTitle)}
              </span>
            </div>
          )}

          {/* Paused for Navigation Pill (when controls hidden) */}
          {pausedByNav && !controlsVisible && (
            <div className="absolute top-2.5 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-black/85 border border-[#FBBF24]/40 text-[11px] font-medium text-[#FCD34D]">
              Paused for navigation
            </div>
          )}

          {/* Overlay Controls */}
          {controlsVisible && (
            <>
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute top-0 left-0 right-0 bg-gradient-to-b from-black/85 via-black/50 to-transparent ${
                  mini ? 'px-2.5 pt-2 pb-4' : 'px-4 pt-3.5 pb-6'
                }`}
              >
                {renderHeader(true)}
              </div>

              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent ${
                  mini ? 'px-2.5 pt-4 pb-2' : 'px-4 pt-6 pb-3.5'
                }`}
              >
                <input
                  type="range"
                  min={0}
                  max={durationSec > 0 ? durationSec : 1}
                  step={0.1}
                  value={durationSec > 0 ? positionSec : 0}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (videoRef.current) {
                      videoRef.current.currentTime = val;
                    }
                    setPositionSec(val);
                  }}
                  className="w-full h-1 accent-[#F97316] cursor-pointer"
                />

                <div className="flex items-center justify-between gap-2 mt-1">
                  <span className="text-[11px] text-[#CBD5E1] tabular-nums">
                    {formatDuration(positionSec)}
                  </span>
                  <span
                    className={`flex-1 min-w-0 truncate text-center text-[11px] ${
                      pausedByNav
                        ? 'font-semibold text-[#FCD34D]'
                        : 'text-[#E2E8F0]'
                    }`}
                  >
                    {pausedByNav
                      ? 'Paused for navigation'
                      : displayMediaTitle(vlcMediaSource, vlcMediaTitle)}
                  </span>
                  <span className="text-[11px] text-[#CBD5E1] tabular-nums">
                    {formatDuration(durationSec)}
                  </span>
                </div>

                <div className="flex items-center justify-center gap-2 mt-1">
                  <button
                    type="button"
                    title="Rewind 10 seconds"
                    onClick={() => seekRelative(-10)}
                    className="p-1.5 text-white hover:bg-white/10 rounded-full cursor-pointer"
                  >
                    <RotateCcw className={mini ? 'w-5 h-5' : 'w-7 h-7'} />
                  </button>

                  <button
                    type="button"
                    title={isPlaying ? 'Pause' : 'Play'}
                    onClick={togglePlayPause}
                    className={`rounded-full bg-[#F97316] hover:bg-[#EA580C] text-[#0B0F17] flex items-center justify-center cursor-pointer transition-colors ${
                      mini ? 'w-9 h-9' : 'w-12 h-12'
                    }`}
                  >
                    {isPlaying ? (
                      <Pause
                        className={`${
                          mini ? 'w-5 h-5' : 'w-7 h-7'
                        } fill-current`}
                      />
                    ) : (
                      <Play
                        className={`${
                          mini ? 'w-5 h-5' : 'w-7 h-7'
                        } fill-current`}
                      />
                    )}
                  </button>

                  <button
                    type="button"
                    title="Forward 10 seconds"
                    onClick={() => seekRelative(10)}
                    className="p-1.5 text-white hover:bg-white/10 rounded-full cursor-pointer"
                  >
                    <RotateCw className={mini ? 'w-5 h-5' : 'w-7 h-7'} />
                  </button>

                  <button
                    type="button"
                    title={isMuted ? 'Unmute' : 'Mute'}
                    onClick={toggleMute}
                    className="p-1.5 text-white hover:bg-white/10 rounded-full cursor-pointer"
                  >
                    {isMuted ? (
                      <VolumeX className={mini ? 'w-5 h-5' : 'w-6 h-6'} />
                    ) : (
                      <Volume2 className={mini ? 'w-5 h-5' : 'w-6 h-6'} />
                    )}
                  </button>

                  <button
                    type="button"
                    title="Hide controls"
                    onClick={() => setControlsVisible(false)}
                    className="p-1.5 text-white hover:bg-white/10 rounded-full cursor-pointer"
                  >
                    <EyeOff className={mini ? 'w-5 h-5' : 'w-6 h-6'} />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

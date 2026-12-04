import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import {
  AlertCircle,
  AudioLines,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  EyeOff,
  Film,
  Folder,
  FolderOpen,
  Globe,
  HardDrive,
  ListMusic,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Usb,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { DEFAULT_SAMPLE_VLC_MEDIA } from '../services/apiKeyManager';
import {
  hasNativeMediaFolderPlugin,
  loadSavedNativeAndroidFolder,
  pickNativeAndroidFolder,
  scanNativeAndroidDeviceMedia,
} from '../services/androidMediaFolderPlugin';
import {
  collectFilesFromDirectoryHandle,
  DEFAULT_VLC_MUSIC_FOLDER,
  formatMediaSize,
  loadMusicDirectoryHandle,
  saveMusicDirectoryHandle,
  VlcLibraryService,
  VlcLibrarySnapshot,
  VlcMediaEntry,
} from '../services/vlcLibraryService';

type VlcViewTab = 'player' | 'library';
type VlcLibrarySection = 'audio' | 'video' | 'browse' | 'queue';
type AudioSubTab = 'tracks' | 'folders';
type RepeatMode = 'off' | 'all' | 'one';
type PickerTarget = 'music' | 'external';

type DirectoryHandleWithPermission = FileSystemDirectoryHandle & {
  queryPermission?: (opts: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (opts: { mode: 'read' }) => Promise<PermissionState>;
};

const ACCEPTED_MEDIA_TYPES =
  'audio/*,video/*,.mp3,.flac,.wav,.m4a,.ogg,.aac,.wma,.opus,.alac,.mp4,.mkv,.avi,.mov,.webm,.m4v,.3gp';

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
  const clean = source.split('?')[0];
  const segments = clean.split('/');
  const last = segments[segments.length - 1];
  return last || source;
}

function getBrowsePrefixItems(
  items: VlcMediaEntry[],
  volumeId: string,
  currentFolderPath: string,
): { subFolders: { name: string; fullPath: string; count: number }[]; directFiles: VlcMediaEntry[] } {
  const volumeItems = items.filter((item) => item.volumeId === volumeId);
  const folderCounts = new Map<string, number>();
  const directFiles: VlcMediaEntry[] = [];

  for (const item of volumeItems) {
    const rel = item.relativeFolderPath;
    if (rel === currentFolderPath) {
      directFiles.push(item);
      continue;
    }

    if (!currentFolderPath) {
      if (!rel) {
        directFiles.push(item);
      } else {
        const nextSeg = rel.split('/')[0];
        if (nextSeg) {
          folderCounts.set(nextSeg, (folderCounts.get(nextSeg) ?? 0) + 1);
        }
      }
    } else if (rel.startsWith(`${currentFolderPath}/`)) {
      const rest = rel.slice(currentFolderPath.length + 1);
      const nextSeg = rest.split('/')[0];
      if (nextSeg) {
        const childFullPath = `${currentFolderPath}/${nextSeg}`;
        folderCounts.set(
          childFullPath,
          (folderCounts.get(childFullPath) ?? 0) + 1,
        );
      }
    }
  }

  const subFolders = Array.from(folderCounts.entries())
    .map(([fullPath, count]) => {
      const parts = fullPath.split('/');
      return {
        name: parts[parts.length - 1] || fullPath,
        fullPath,
        count,
      };
    })
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  return { subFolders, directFiles };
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

  const [viewTab, setViewTab] = useState<VlcViewTab>('library');
  const [librarySection, setLibrarySection] =
    useState<VlcLibrarySection>('audio');
  const [audioSubTab, setAudioSubTab] = useState<AudioSubTab>('tracks');
  const [selectedAudioFolder, setSelectedAudioFolder] = useState<string | null>(
    null,
  );
  const [browseVolumeId, setBrowseVolumeId] = useState<string | null>(null);
  const [browseFolderPath, setBrowseFolderPath] = useState<string>('');
  const [streamUrlInput, setStreamUrlInput] = useState<string>('');
  const [showStreamBar, setShowStreamBar] = useState<boolean>(false);

  const [isScanning, setIsScanning] = useState(false);
  const [hasLoadedLocalMusic, setHasLoadedLocalMusic] = useState(false);
  const [savedMusicHandle, setSavedMusicHandle] =
    useState<DirectoryHandleWithPermission | null>(null);
  const [librarySnapshot, setLibrarySnapshot] = useState<VlcLibrarySnapshot>(
    () => VlcLibraryService.createDefaultSnapshot(),
  );

  // Playback queue & transport state
  const [queueItems, setQueueItems] = useState<VlcMediaEntry[]>([]);
  const [shuffleEnabled, setShuffleEnabled] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');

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
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const pickerModeRef = useRef<PickerTarget>('music');
  const autoPlayNextRef = useRef(false);
  const vlcMediaSourceRef = useRef(vlcMediaSource);
  vlcMediaSourceRef.current = vlcMediaSource;
  const librarySnapshotRef = useRef(librarySnapshot);
  librarySnapshotRef.current = librarySnapshot;
  const nativeAndroidAvailable = hasNativeMediaFolderPlugin();

  // Apply non-standard directory attributes cleanly for TypeScript strictness
  useEffect(() => {
    const folderEl = folderInputRef.current;
    if (!folderEl) return;
    folderEl.setAttribute('webkitdirectory', '');
    folderEl.setAttribute('directory', '');
  }, []);

  const applyScannedSnapshot = useCallback(
    (
      snapshot: VlcLibrarySnapshot,
      options: { isLocalMusic: boolean; autoCueFirst?: boolean },
    ) => {
      setLibrarySnapshot(snapshot);
      if (options.isLocalMusic) {
        setHasLoadedLocalMusic(true);
      }

      const audioList = snapshot.items.filter((i) => i.isAudio);
      const nextQueue = audioList.length > 0 ? audioList : snapshot.items;
      setQueueItems(nextQueue);

      const firstTrack = nextQueue[0];
      if (
        options.autoCueFirst &&
        firstTrack &&
        vlcMediaSourceRef.current === DEFAULT_SAMPLE_VLC_MEDIA
      ) {
        setVlcMediaSource(
          firstTrack.path,
          `${firstTrack.title}.${firstTrack.extension.toLowerCase()}`,
        );
      }
    },
    [setVlcMediaSource],
  );

  // Restore previously granted folder automatically on mount (native Android SAF or desktop directory handle)
  useEffect(() => {
    let cancelled = false;
    const restoreSavedMusicFolder = async () => {
      if (hasNativeMediaFolderPlugin()) {
        setIsScanning(true);
        try {
          const musicRes = await loadSavedNativeAndroidFolder('music');
          if (!cancelled && musicRes.found && musicRes.items.length > 0) {
            const snapshot = VlcLibraryService.buildSnapshotFromNativeItems(
              musicRes.items,
              {
                isExternalDrive: false,
                volumeLabel: musicRes.folderName || 'Local Music',
                rootPath: musicRes.folderUri || DEFAULT_VLC_MUSIC_FOLDER,
                existingSnapshot: librarySnapshotRef.current,
              },
            );
            applyScannedSnapshot(snapshot, {
              isLocalMusic: true,
              autoCueFirst: true,
            });
          }

          const extRes = await loadSavedNativeAndroidFolder('external');
          if (!cancelled && extRes.found && extRes.items.length > 0) {
            const snapshot = VlcLibraryService.buildSnapshotFromNativeItems(
              extRes.items,
              {
                isExternalDrive: true,
                volumeLabel: extRes.folderName
                  ? `Drive (${extRes.folderName})`
                  : 'External Drive',
                rootPath: extRes.folderUri || 'External Drive',
                existingSnapshot: librarySnapshotRef.current,
              },
            );
            applyScannedSnapshot(snapshot, {
              isLocalMusic: false,
              autoCueFirst: false,
            });
          }
        } catch {
          // Ignore restore errors on startup
        } finally {
          if (!cancelled) setIsScanning(false);
        }
        return;
      }

      const handle =
        (await loadMusicDirectoryHandle()) as DirectoryHandleWithPermission | null;
      if (!handle || cancelled) return;
      setSavedMusicHandle(handle);

      try {
        const perm = await handle.queryPermission?.({ mode: 'read' });
        if (perm !== 'granted' || cancelled) return;

        setIsScanning(true);
        const files = await collectFilesFromDirectoryHandle(handle);
        if (cancelled) return;
        const snapshot = VlcLibraryService.buildSnapshotFromFileList(files, {
          isExternalDrive: false,
          volumeLabel: handle.name || 'Local Music',
          rootPath: DEFAULT_VLC_MUSIC_FOLDER,
        });
        applyScannedSnapshot(snapshot, {
          isLocalMusic: true,
          autoCueFirst: true,
        });
      } catch {
        // Ignore permission/read errors on mount
      } finally {
        if (!cancelled) setIsScanning(false);
      }
    };

    void restoreSavedMusicFolder();
    return () => {
      cancelled = true;
    };
  }, [applyScannedSnapshot]);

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

  const activeEntry = useMemo(
    () => librarySnapshot.items.find((i) => i.path === vlcMediaSource) ?? null,
    [librarySnapshot.items, vlcMediaSource],
  );

  const activeIsAudio = useMemo(() => {
    if (activeEntry) return activeEntry.isAudio;
    const titleOrPath = vlcMediaTitle || vlcMediaSource || '';
    const dot = titleOrPath.lastIndexOf('.');
    if (dot >= 0) {
      return VlcLibraryService.isAudioExtension(titleOrPath.slice(dot));
    }
    return false;
  }, [activeEntry, vlcMediaSource, vlcMediaTitle]);

  const audioItems = useMemo(
    () => librarySnapshot.items.filter((item) => item.isAudio),
    [librarySnapshot.items],
  );

  const videoItems = useMemo(
    () => librarySnapshot.items.filter((item) => !item.isAudio),
    [librarySnapshot.items],
  );

  const audioFolders = useMemo(() => {
    const map = new Map<string, { folderName: string; items: VlcMediaEntry[] }>();
    for (const item of audioItems) {
      const key = item.relativeFolderPath || item.folderName || 'Music';
      const existing = map.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(key, {
          folderName: item.folderName || 'Music',
          items: [item],
        });
      }
    }
    return Array.from(map.entries())
      .map(([path, info]) => ({ path, ...info }))
      .sort((a, b) =>
        a.folderName.toLowerCase().localeCompare(b.folderName.toLowerCase()),
      );
  }, [audioItems]);

  const visibleAudioItems = useMemo(() => {
    if (!selectedAudioFolder) return audioItems;
    return audioItems.filter(
      (item) =>
        (item.relativeFolderPath || item.folderName || 'Music') ===
        selectedAudioFolder,
    );
  }, [audioItems, selectedAudioFolder]);

  const activeQueue = useMemo(() => {
    if (queueItems.length > 0) return queueItems;
    if (audioItems.length > 0) return audioItems;
    return librarySnapshot.items;
  }, [queueItems, audioItems, librarySnapshot.items]);

  const currentQueueIndex = useMemo(
    () => activeQueue.findIndex((item) => item.path === vlcMediaSource),
    [activeQueue, vlcMediaSource],
  );

  const handlePickedFiles = useCallback(
    (files: FileList | File[], isExternal: boolean) => {
      if (!files || files.length === 0) return;
      const fileArr = Array.from(files);
      const firstRel =
        (fileArr[0] as File & { webkitRelativePath?: string })
          .webkitRelativePath || '';
      const folderRootName = firstRel.includes('/')
        ? firstRel.split('/')[0]
        : '';

      const snapshot = VlcLibraryService.buildSnapshotFromFileList(fileArr, {
        isExternalDrive: isExternal,
        volumeLabel: isExternal
          ? folderRootName
            ? `Drive (${folderRootName})`
            : 'External Drive'
          : folderRootName || 'Local Music',
        rootPath: isExternal
          ? folderRootName || 'External Drive'
          : DEFAULT_VLC_MUSIC_FOLDER,
        existingSnapshot: librarySnapshot,
      });

      const addedCount = snapshot.items.filter((item) =>
        isExternal ? item.isExternalDrive : !item.isExternalDrive,
      ).length;

      if (addedCount === 0) {
        showToast('No supported audio or video files found in selection');
        return;
      }

      applyScannedSnapshot(snapshot, {
        isLocalMusic: !isExternal,
        autoCueFirst: true,
      });

      const hasNewAudio = snapshot.items.some((i) => i.isAudio);
      setLibrarySection(hasNewAudio ? 'audio' : 'video');
      showToast(
        `Loaded ${addedCount} media file${addedCount === 1 ? '' : 's'}`,
      );
    },
    [applyScannedSnapshot, librarySnapshot, showToast],
  );

  // SYNCHRONOUS File Picker (never awaits before .click() so Android WebView & iframes always open!)
  const openFilesPicker = (mode: PickerTarget = 'music') => {
    pickerModeRef.current = mode;
    const input = fileInputRef.current;
    if (!input) {
      showToast('Media picker unavailable on this device');
      return;
    }
    input.value = '';
    input.click();
  };

  // SYNCHRONOUS Folder Picker: uses showDirectoryPicker ONLY on top-level desktop;
  // otherwise immediately calls folderInputRef.click() with zero await!
  const openFolderPicker = (mode: PickerTarget = 'music') => {
    pickerModeRef.current = mode;
    const isInIframe =
      typeof window !== 'undefined' && window.self !== window.top;
    const isNative = Capacitor.isNativePlatform();
    const picker = (
      window as Window & {
        showDirectoryPicker?: (opts?: {
          id?: string;
          mode?: 'read' | 'readwrite';
          startIn?:
            | 'desktop'
            | 'documents'
            | 'downloads'
            | 'music'
            | 'pictures'
            | 'videos';
        }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;

    if (!isInIframe && !isNative && typeof picker === 'function') {
      void (async () => {
        setIsScanning(true);
        try {
          const dirHandle = await picker({
            id: mode === 'music' ? 'local-music' : 'external-drive',
            mode: 'read',
            startIn: mode === 'music' ? 'music' : 'downloads',
          });
          const files = await collectFilesFromDirectoryHandle(dirHandle);
          if (mode === 'music') {
            await saveMusicDirectoryHandle(dirHandle);
            setSavedMusicHandle(dirHandle as DirectoryHandleWithPermission);
          }
          const snapshot = VlcLibraryService.buildSnapshotFromFileList(files, {
            isExternalDrive: mode === 'external',
            volumeLabel:
              mode === 'music'
                ? dirHandle.name || 'Local Music'
                : `Drive (${dirHandle.name})`,
            rootPath:
              mode === 'music' ? DEFAULT_VLC_MUSIC_FOLDER : dirHandle.name,
            existingSnapshot: librarySnapshot,
          });
          applyScannedSnapshot(snapshot, {
            isLocalMusic: mode === 'music',
            autoCueFirst: true,
          });
          showToast(
            `Loaded ${files.length} file${files.length === 1 ? '' : 's'} from ${dirHandle.name}`,
          );
        } catch (err) {
          const errName = err instanceof Error ? err.name : '';
          if (errName !== 'AbortError') {
            showToast('Use Select Music to pick audio files directly');
          }
        } finally {
          setIsScanning(false);
        }
      })();
      return;
    }

    // Native Android APK: launch real Android folder tree chooser (ACTION_OPEN_DOCUMENT_TREE)
    if (hasNativeMediaFolderPlugin()) {
      void (async () => {
        setIsScanning(true);
        try {
          const result = await pickNativeAndroidFolder(mode);
          const snapshot = VlcLibraryService.buildSnapshotFromNativeItems(
            result.items,
            {
              isExternalDrive: mode === 'external',
              volumeLabel:
                mode === 'music'
                  ? result.folderName || 'Local Music'
                  : `Drive (${result.folderName || 'USB'})`,
              rootPath: result.folderUri || result.folderName,
              existingSnapshot: librarySnapshotRef.current,
            },
          );
          if (result.items.length === 0) {
            showToast(
              `No audio or video files found inside "${result.folderName}"`,
            );
            return;
          }
          applyScannedSnapshot(snapshot, {
            isLocalMusic: mode === 'music',
            autoCueFirst: true,
          });
          const hasAudio = result.items.some((i) => i.isAudio);
          setLibrarySection(hasAudio ? 'audio' : 'video');
          showToast(
            `Loaded ${result.items.length} file${result.items.length === 1 ? '' : 's'} from ${result.folderName}`,
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (!/cancel/i.test(msg)) {
            showToast('Could not open folder; try Select Music Files instead');
          }
        } finally {
          setIsScanning(false);
        }
      })();
      return;
    }

    const isAndroidBrowser =
      isNative ||
      (typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent));

    if (isAndroidBrowser) {
      const input = fileInputRef.current;
      if (input) {
        input.value = '';
        input.click();
        showToast(
          'Open your Music or USB folder in the picker and tap-hold to select multiple tracks',
        );
      }
      return;
    }

    const folderEl = folderInputRef.current;
    if (folderEl) {
      folderEl.value = '';
      folderEl.click();
      return;
    }
    fileInputRef.current?.click();
  };

  const handleScanDeviceMusic = async () => {
    if (!hasNativeMediaFolderPlugin()) {
      openFolderPicker('music');
      return;
    }
    setIsScanning(true);
    try {
      const result = await scanNativeAndroidDeviceMedia();
      if (result.items.length === 0) {
        showToast('No audio or video files found in Android MediaStore');
        return;
      }
      const snapshot = VlcLibraryService.buildSnapshotFromNativeItems(
        result.items,
        {
          isExternalDrive: false,
          volumeLabel: 'Device Media',
          rootPath: DEFAULT_VLC_MUSIC_FOLDER,
          existingSnapshot: librarySnapshotRef.current,
        },
      );
      applyScannedSnapshot(snapshot, {
        isLocalMusic: true,
        autoCueFirst: true,
      });
      const hasAudio = result.items.some((i) => i.isAudio);
      setLibrarySection(hasAudio ? 'audio' : 'video');
      showToast(
        `Scanned ${result.items.length} media file${result.items.length === 1 ? '' : 's'} on device`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      showToast(
        /denied/i.test(msg)
          ? 'Media permission denied — use Pick Music Folder instead'
          : 'Unable to scan device media',
      );
    } finally {
      setIsScanning(false);
    }
  };

  const handleSavedFolderReopen = async () => {
    if (!savedMusicHandle) {
      openFolderPicker('music');
      return;
    }
    setIsScanning(true);
    try {
      const perm = await savedMusicHandle.requestPermission?.({ mode: 'read' });
      if (perm === 'granted') {
        const files = await collectFilesFromDirectoryHandle(savedMusicHandle);
        const snapshot = VlcLibraryService.buildSnapshotFromFileList(files, {
          isExternalDrive: false,
          volumeLabel: savedMusicHandle.name || 'Local Music',
          rootPath: DEFAULT_VLC_MUSIC_FOLDER,
          existingSnapshot: librarySnapshot,
        });
        applyScannedSnapshot(snapshot, {
          isLocalMusic: true,
          autoCueFirst: true,
        });
        showToast(
          `Loaded ${snapshot.items.length} file${snapshot.items.length === 1 ? '' : 's'}`,
        );
        return;
      }
      openFilesPicker('music');
    } catch {
      openFilesPicker('music');
    } finally {
      setIsScanning(false);
    }
  };

  const handleInputChanged = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    handlePickedFiles(files, pickerModeRef.current === 'external');
    e.target.value = '';
  };

  const playEntry = useCallback(
    (entry: VlcMediaEntry, nextQueue?: VlcMediaEntry[], openPlayer = true) => {
      if (nextQueue && nextQueue.length > 0) {
        setQueueItems(nextQueue);
      }
      autoPlayNextRef.current = true;
      setVlcMediaSource(
        entry.path,
        `${entry.title}.${entry.extension.toLowerCase()}`,
      );
      if (openPlayer) {
        setViewTab('player');
        setControlsVisible(entry.isAudio);
      }
    },
    [setVlcMediaSource],
  );

  const playList = (list: VlcMediaEntry[], shuffle: boolean) => {
    if (list.length === 0) {
      openFilesPicker('music');
      return;
    }
    const ordered = [...list];
    if (shuffle && ordered.length > 1) {
      for (let i = ordered.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
      }
    }
    setShuffleEnabled(shuffle);
    playEntry(ordered[0], ordered, true);
  };

  const addToQueue = (entry: VlcMediaEntry) => {
    setQueueItems((prev) => {
      if (prev.some((i) => i.id === entry.id)) return prev;
      return [...prev, entry];
    });
    showToast(`Added "${entry.title}" to queue`);
  };

  const stepQueue = useCallback(
    (direction: 1 | -1, openPlayer = false) => {
      if (activeQueue.length === 0) return;

      if (shuffleEnabled && activeQueue.length > 1 && direction === 1) {
        const candidates = activeQueue.filter(
          (i) => i.path !== vlcMediaSource,
        );
        const pick =
          candidates[Math.floor(Math.random() * candidates.length)] ??
          activeQueue[0];
        playEntry(pick, undefined, openPlayer);
        return;
      }

      const idx = currentQueueIndex;
      let nextIdx = idx + direction;
      if (nextIdx >= activeQueue.length) {
        if (repeatMode === 'all' || direction === 1) {
          nextIdx = 0;
        } else {
          return;
        }
      } else if (nextIdx < 0) {
        nextIdx = activeQueue.length - 1;
      }

      const target = activeQueue[nextIdx];
      if (target) {
        playEntry(target, undefined, openPlayer);
      }
    },
    [
      activeQueue,
      currentQueueIndex,
      playEntry,
      repeatMode,
      shuffleEnabled,
      vlcMediaSource,
    ],
  );

  const handleTrackEnded = () => {
    const video = videoRef.current;
    if (repeatMode === 'one' && video) {
      video.currentTime = 0;
      void video.play().catch(() => {});
      return;
    }

    if (activeQueue.length === 0) {
      setIsPlaying(false);
      return;
    }

    const isLast = currentQueueIndex >= activeQueue.length - 1;
    if (isLast && repeatMode === 'off' && !shuffleEnabled) {
      setIsPlaying(false);
      setControlsVisible(true);
      return;
    }

    stepQueue(1, false);
  };

  const togglePlayPause = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const video = videoRef.current;
    if (!video) return;
    setPausedByNav(false);
    if (video.paused) {
      void video.play().catch(() => {
        setHasError(true);
        setErrorMessage('Unable to play media in browser player');
      });
      if (!activeIsAudio) setControlsVisible(false);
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

  const cycleRepeatMode = () => {
    setRepeatMode((prev) =>
      prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off',
    );
  };

  const handleOpenStream = (e: React.FormEvent) => {
    e.preventDefault();
    const url = streamUrlInput.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) {
      showToast('Enter a valid http:// or https:// media stream URL');
      return;
    }
    const cleanName = displayMediaTitle(url, null);
    const streamEntry: VlcMediaEntry = {
      id: `stream_${Date.now()}`,
      title: cleanName,
      path: url,
      folderName: 'Network Stream',
      relativeFolderPath: '',
      extension: VlcLibraryService.isAudioExtension(cleanName)
        ? 'AUDIO'
        : 'STREAM',
      volumeId: 'network_streams',
      volumeLabel: 'Network Stream',
      isExternalDrive: false,
      isAudio: VlcLibraryService.isAudioExtension(cleanName),
      sizeBytes: 0,
    };

    setLibrarySnapshot((prev) => ({
      ...prev,
      items: [streamEntry, ...prev.items],
    }));
    setStreamUrlInput('');
    setShowStreamBar(false);
    playEntry(streamEntry, [streamEntry, ...activeQueue], true);
  };

  const openVlcApp = async () => {
    const target =
      vlcDeepLink && /^https?:\/\//i.test(vlcDeepLink)
        ? vlcDeepLink
        : 'https://play.google.com/store/apps/details?id=org.videolan.vlc';
    if (Capacitor.isNativePlatform()) {
      try {
        await Browser.open({ url: target });
        return;
      } catch {
        // Fallback below
      }
    }
    const anchor = document.createElement('a');
    anchor.href = target;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.click();
  };

  const localMusicVolume = librarySnapshot.volumes.find(
    (v) => !v.isExternalDrive,
  );
  const externalDrives = librarySnapshot.volumes.filter(
    (v) => v.isExternalDrive,
  );
  const totalCount = librarySnapshot.items.length;
  const inLibrary = viewTab === 'library';

  const currentBrowseData = useMemo(() => {
    if (!browseVolumeId) return null;
    return getBrowsePrefixItems(
      librarySnapshot.items,
      browseVolumeId,
      browseFolderPath,
    );
  }, [librarySnapshot.items, browseVolumeId, browseFolderPath]);

  const renderHeader = (insideStage: boolean) => (
    <div
      className={`flex items-center gap-2 ${
        insideStage ? 'mb-0' : mini ? 'mb-1.5' : 'mb-2.5'
      }`}
    >
      <div className="p-0.5 bg-[#131923]/95 rounded-lg border border-white/12 flex items-center shrink-0">
        <button
          type="button"
          onClick={() => setViewTab('library')}
          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
            viewTab === 'library'
              ? 'bg-[#F97316] text-[#0B0F17]'
              : 'text-[#CBD5E1] hover:text-white'
          }`}
        >
          {totalCount > 0 ? `VLC Library (${totalCount})` : 'VLC Library'}
        </button>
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
      </div>

      <span
        className={`flex-1 min-w-0 truncate font-medium ${
          mini ? 'text-[11px]' : 'text-[13px]'
        } ${pausedByNav ? 'text-[#FDBA74]' : 'text-[#E2E8F0]'}`}
      >
        {pausedByNav
          ? 'Paused for navigation'
          : displayMediaTitle(vlcMediaSource, vlcMediaTitle)}
      </span>

      {!mini && (
        <button
          type="button"
          onClick={() => void openVlcApp()}
          className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#38BDF8] hover:bg-white/5 rounded-lg cursor-pointer shrink-0"
        >
          <ExternalLink className="w-4 h-4" />
          <span>Open VLC</span>
        </button>
      )}
    </div>
  );

  const renderTrackRow = (item: VlcMediaEntry, queueSource: VlcMediaEntry[]) => {
    const isCurrent = vlcMediaSource === item.path;
    return (
      <div
        key={item.id}
        className={`w-full flex items-center gap-2.5 px-2.5 rounded-lg transition-colors ${
          mini ? 'py-1.5' : 'py-2'
        } ${isCurrent ? 'bg-[#F97316]/14 border border-[#F97316]/30' : 'hover:bg-[#131923]'}`}
      >
        <button
          type="button"
          onClick={() => playEntry(item, queueSource, true)}
          className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
        >
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
              isCurrent
                ? 'bg-[#F97316]/20 text-[#F97316]'
                : 'bg-[#1E293B] text-[#94A3B8]'
            }`}
          >
            {isCurrent && isPlaying ? (
              <AudioLines className="w-4 h-4 text-[#F97316]" />
            ) : item.isExternalDrive ? (
              <Usb className="w-4 h-4" />
            ) : item.isAudio ? (
              <Music className="w-4 h-4" />
            ) : (
              <Film className="w-4 h-4" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div
              className={`text-[13px] truncate ${
                isCurrent
                  ? 'font-semibold text-[#FDBA74]'
                  : 'font-medium text-[#F8FAFC]'
              }`}
            >
              {item.title}
            </div>
            <div className="text-[11px] text-[#94A3B8] truncate">
              {item.folderName} · {item.extension} ·{' '}
              {formatMediaSize(item.sizeBytes)}
            </div>
          </div>
        </button>

        <button
          type="button"
          title="Add to queue"
          onClick={() => addToQueue(item)}
          className="p-1.5 text-[#94A3B8] hover:text-[#F97316] hover:bg-white/5 rounded-md cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>
    );
  };

  return (
    <div
      className={`w-full h-full flex flex-col overflow-hidden ${
        inLibrary
          ? `bg-[#0B0F17] ${mini ? 'p-2.5' : 'p-4'}`
          : 'bg-black p-0'
      }`}
    >
      {/* Hidden native inputs triggered SYNCHRONOUSLY for reliable Android/iFrame picking */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_MEDIA_TYPES}
        onChange={handleInputChanged}
        className="sr-only"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        onChange={handleInputChanged}
        className="sr-only"
      />

      {inLibrary ? (
        <>
          {renderHeader(false)}

          {/* VLC for Android Primary Tabs: Audio | Video | Browse | Queue */}
          <div className="grid grid-cols-4 gap-1 p-1 bg-[#131923] rounded-xl border border-white/10 mb-2 shrink-0">
            {(
              [
                ['audio', 'Audio', Music, audioItems.length],
                ['video', 'Video', Film, videoItems.length],
                ['browse', 'Browse', FolderOpen, null],
                ['queue', 'Queue', ListMusic, activeQueue.length],
              ] as const
            ).map(([key, label, Icon, count]) => {
              const selected = librarySection === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLibrarySection(key)}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#F97316] text-[#0B0F17]'
                      : 'text-[#94A3B8] hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                  {count !== null && count > 0 && (
                    <span
                      className={`text-[10px] tabular-nums ${
                        selected ? 'text-[#0B0F17]/80' : 'text-[#64748B]'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Main Section Scroll Area */}
          <div className="flex-1 min-h-0 flex flex-col">
            {librarySection === 'audio' && (
              <div className="flex-1 min-h-0 flex flex-col">
                {/* Audio Toolbar: Tracks/Folders + Select Music + Play All / Shuffle */}
                <div className="flex flex-wrap items-center gap-1.5 mb-2 shrink-0">
                  <div className="p-0.5 bg-[#131923] rounded-lg border border-white/10 flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        setAudioSubTab('tracks');
                        setSelectedAudioFolder(null);
                      }}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        audioSubTab === 'tracks'
                          ? 'bg-[#1E293B] text-white'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      Tracks
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAudioSubTab('folders');
                        setSelectedAudioFolder(null);
                      }}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        audioSubTab === 'folders'
                          ? 'bg-[#1E293B] text-white'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      Folders
                    </button>
                  </div>

                  {audioItems.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => playList(visibleAudioItems, false)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#131923] border border-white/10 text-[11px] font-medium text-[#E2E8F0] hover:border-[#F97316]/50 cursor-pointer"
                      >
                        <Play className="w-3 h-3 text-[#F97316] fill-current" />
                        <span>Play All</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => playList(visibleAudioItems, true)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#131923] border border-white/10 text-[11px] font-medium text-[#E2E8F0] hover:border-[#F97316]/50 cursor-pointer"
                      >
                        <Shuffle className="w-3 h-3 text-[#38BDF8]" />
                        <span>Shuffle</span>
                      </button>
                    </>
                  )}

                  <div className="ml-auto flex items-center gap-1.5">
                    {nativeAndroidAvailable ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openFolderPicker('music')}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#0B0F17] text-[11px] font-semibold cursor-pointer"
                        >
                          <FolderOpen className="w-3 h-3" />
                          <span>Pick Folder</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openFilesPicker('music')}
                          title="Select individual audio files"
                          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#131923] border border-white/12 text-[#CBD5E1] hover:text-white text-[11px] font-medium cursor-pointer"
                        >
                          <Music className="w-3 h-3 text-[#F97316]" />
                          {!mini && <span>Files</span>}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openFilesPicker('music')}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#0B0F17] text-[11px] font-semibold cursor-pointer"
                        >
                          <Music className="w-3 h-3" />
                          <span>Select Music</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openFolderPicker('music')}
                          title="Pick entire music folder"
                          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#131923] border border-white/12 text-[#CBD5E1] hover:text-white text-[11px] font-medium cursor-pointer"
                        >
                          <FolderOpen className="w-3 h-3 text-[#F97316]" />
                          {!mini && <span>Folder</span>}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Audio Content */}
                <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
                  {audioItems.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center p-4 text-center bg-[#131923]/60 rounded-xl border border-white/8">
                      <div className="w-11 h-11 rounded-full bg-[#F97316]/15 border border-[#F97316]/35 flex items-center justify-center">
                        <Music className="w-5 h-5 text-[#F97316]" />
                      </div>
                      <p className="mt-2.5 text-[13px] font-semibold text-[#F8FAFC]">
                        No audio tracks loaded yet
                      </p>
                      <p className="mt-1 text-[11px] text-[#94A3B8] max-w-xs">
                        {nativeAndroidAvailable
                          ? 'Pick an entire Music or USB folder, scan all device music automatically, or select individual songs.'
                          : 'Tap Select Music to pick songs from your phone or USB drive, or choose Folder to scan subfolders.'}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                        {nativeAndroidAvailable ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openFolderPicker('music')}
                              className="px-3.5 py-1.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#0B0F17] text-xs font-semibold cursor-pointer"
                            >
                              Pick Music Folder
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleScanDeviceMusic()}
                              className="px-3 py-1.5 rounded-lg bg-[#131923] border border-[#38BDF8]/40 text-[#38BDF8] hover:bg-white/5 text-xs font-medium cursor-pointer"
                            >
                              Scan Device Music
                            </button>
                            <button
                              type="button"
                              onClick={() => openFilesPicker('music')}
                              className="px-3 py-1.5 rounded-lg bg-[#131923] border border-white/15 text-[#E2E8F0] hover:bg-white/5 text-xs font-medium cursor-pointer"
                            >
                              Select Files
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openFilesPicker('music')}
                              className="px-3.5 py-1.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#0B0F17] text-xs font-semibold cursor-pointer"
                            >
                              Select Music Files
                            </button>
                            <button
                              type="button"
                              onClick={() => openFolderPicker('music')}
                              className="px-3 py-1.5 rounded-lg bg-[#131923] border border-white/15 text-[#E2E8F0] hover:bg-white/5 text-xs font-medium cursor-pointer"
                            >
                              Pick Music Folder
                            </button>
                            {savedMusicHandle && (
                              <button
                                type="button"
                                onClick={() => void handleSavedFolderReopen()}
                                className="px-3 py-1.5 rounded-lg bg-[#131923] border border-[#38BDF8]/35 text-[#38BDF8] hover:bg-white/5 text-xs font-medium cursor-pointer"
                              >
                                Reopen Saved Folder
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  ) : audioSubTab === 'folders' && !selectedAudioFolder ? (
                    <div className="space-y-1.5">
                      {audioFolders.map((folder) => (
                        <button
                          key={folder.path}
                          type="button"
                          onClick={() => setSelectedAudioFolder(folder.path)}
                          className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-[#131923] border border-white/8 hover:border-[#F97316]/40 text-left cursor-pointer"
                        >
                          <div className="w-9 h-9 rounded-lg bg-[#F97316]/15 flex items-center justify-center shrink-0">
                            <Folder className="w-4 h-4 text-[#F97316]" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-[13px] font-semibold text-[#F8FAFC] truncate">
                              {folder.folderName}
                            </div>
                            <div className="text-[11px] text-[#94A3B8] truncate">
                              {folder.items.length} track
                              {folder.items.length === 1 ? '' : 's'} ·{' '}
                              {folder.path}
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[#64748B] shrink-0" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {selectedAudioFolder && (
                        <button
                          type="button"
                          onClick={() => setSelectedAudioFolder(null)}
                          className="mb-1.5 flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#38BDF8] hover:bg-white/5 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>All Folders / {selectedAudioFolder}</span>
                        </button>
                      )}
                      {visibleAudioItems.map((item) =>
                        renderTrackRow(item, visibleAudioItems),
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {librarySection === 'video' && (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
                  <span className="text-xs font-medium text-[#94A3B8]">
                    {videoItems.length} video
                    {videoItems.length === 1 ? '' : 's'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openFilesPicker('music')}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#0B0F17] text-[11px] font-semibold cursor-pointer"
                    >
                      <Film className="w-3 h-3" />
                      <span>Select Videos</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openFolderPicker('music')}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#131923] border border-white/12 text-[#CBD5E1] hover:text-white text-[11px] font-medium cursor-pointer"
                    >
                      <FolderOpen className="w-3 h-3 text-[#F97316]" />
                      {!mini && <span>Folder</span>}
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto space-y-1">
                  {videoItems.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center p-4 text-center bg-[#131923]/60 rounded-xl border border-white/8">
                      <Film className="w-8 h-8 text-[#64748B]" />
                      <p className="mt-2 text-xs text-[#94A3B8]">
                        Tap Select Videos to play local MP4, MKV, or WebM files.
                      </p>
                    </div>
                  ) : (
                    videoItems.map((item) => renderTrackRow(item, videoItems))
                  )}
                </div>
              </div>
            )}

            {librarySection === 'browse' && (
              <div className="flex-1 min-h-0 flex flex-col">
                {browseVolumeId && currentBrowseData ? (
                  <>
                    {/* Directory Breadcrumb Bar */}
                    <div className="flex items-center gap-1.5 mb-2 px-2 py-1.5 bg-[#131923] rounded-lg border border-white/10 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (!browseFolderPath) {
                            setBrowseVolumeId(null);
                          } else {
                            const parts = browseFolderPath.split('/');
                            parts.pop();
                            setBrowseFolderPath(parts.join('/'));
                          }
                        }}
                        className="flex items-center gap-1 text-[11px] font-semibold text-[#F97316] hover:underline cursor-pointer shrink-0"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Back</span>
                      </button>
                      <span className="text-[11px] text-[#CBD5E1] truncate flex-1">
                        {browseVolumeId === 'internal_music'
                          ? 'Internal Storage'
                          : 'External Drive'}
                        {browseFolderPath ? ` / ${browseFolderPath}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          openFolderPicker(
                            browseVolumeId === 'ext_browser_drive'
                              ? 'external'
                              : 'music',
                          )
                        }
                        className="px-2 py-0.5 rounded bg-white/5 text-[11px] text-[#38BDF8] hover:bg-white/10 cursor-pointer shrink-0"
                      >
                        Rescan
                      </button>
                    </div>

                    <div className="flex-1 min-h-0 overflow-y-auto space-y-1">
                      {currentBrowseData.subFolders.map((sub) => (
                        <button
                          key={sub.fullPath}
                          type="button"
                          onClick={() => setBrowseFolderPath(sub.fullPath)}
                          className="w-full flex items-center gap-2.5 p-2 rounded-lg bg-[#131923] hover:bg-[#1E293B] border border-white/8 text-left cursor-pointer"
                        >
                          <Folder className="w-5 h-5 text-[#F97316] shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="text-[13px] font-medium text-[#F8FAFC] truncate">
                              {sub.name}
                            </div>
                            <div className="text-[11px] text-[#94A3B8]">
                              {sub.count} media file{sub.count === 1 ? '' : 's'}
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[#64748B] shrink-0" />
                        </button>
                      ))}

                      {currentBrowseData.directFiles.map((item) =>
                        renderTrackRow(item, currentBrowseData.directFiles),
                      )}

                      {currentBrowseData.subFolders.length === 0 &&
                        currentBrowseData.directFiles.length === 0 && (
                          <div className="p-6 text-center text-xs text-[#94A3B8]">
                            This directory has no loaded audio or video files yet.
                          </div>
                        )}
                    </div>
                  </>
                ) : (
                  <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
                    {/* Internal Storage Card */}
                    <div className="p-3 rounded-xl bg-[#131923] border border-white/10">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-[#F97316]/15 flex items-center justify-center shrink-0">
                          <HardDrive className="w-4 h-4 text-[#F97316]" />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (localMusicVolume && localMusicVolume.itemCount > 0) {
                              setBrowseVolumeId('internal_music');
                              setBrowseFolderPath('');
                            } else if (nativeAndroidAvailable) {
                              openFolderPicker('music');
                            } else {
                              openFilesPicker('music');
                            }
                          }}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="text-[13px] font-semibold text-[#F8FAFC] truncate">
                            {hasLoadedLocalMusic && localMusicVolume
                              ? localMusicVolume.label
                              : 'Internal Storage · Music'}
                          </div>
                          <div className="text-[11px] text-[#94A3B8] truncate">
                            {localMusicVolume && localMusicVolume.itemCount > 0
                              ? `${localMusicVolume.itemCount} files · ${localMusicVolume.rootPath}`
                              : DEFAULT_VLC_MUSIC_FOLDER}
                          </div>
                        </button>
                        {isScanning && (
                          <RefreshCw className="w-4 h-4 text-[#F97316] animate-spin shrink-0" />
                        )}
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openFolderPicker('music')}
                          className="px-2.5 py-1 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#0B0F17] text-[11px] font-semibold cursor-pointer"
                        >
                          Select Folder
                        </button>
                        <button
                          type="button"
                          onClick={() => openFilesPicker('music')}
                          className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[#E2E8F0] hover:bg-white/10 text-[11px] font-medium cursor-pointer"
                        >
                          Select Music
                        </button>
                        {nativeAndroidAvailable && (
                          <button
                            type="button"
                            onClick={() => void handleScanDeviceMusic()}
                            className="px-2.5 py-1 rounded-lg bg-white/5 border border-[#38BDF8]/30 text-[#38BDF8] hover:bg-white/10 text-[11px] font-medium cursor-pointer"
                          >
                            Scan Device
                          </button>
                        )}
                        {localMusicVolume && localMusicVolume.itemCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setBrowseVolumeId('internal_music');
                              setBrowseFolderPath('');
                            }}
                            className="ml-auto px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#38BDF8] hover:bg-white/5 cursor-pointer"
                          >
                            Browse Files →
                          </button>
                        )}
                      </div>
                    </div>

                    {/* External USB / SD Drive Card */}
                    <div className="p-3 rounded-xl bg-[#131923] border border-white/10">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-[#38BDF8]/15 flex items-center justify-center shrink-0">
                          <Usb className="w-4 h-4 text-[#38BDF8]" />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (externalDrives.length > 0) {
                              setBrowseVolumeId('ext_browser_drive');
                              setBrowseFolderPath('');
                            } else if (nativeAndroidAvailable) {
                              openFolderPicker('external');
                            } else {
                              openFilesPicker('external');
                            }
                          }}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="text-[13px] font-semibold text-[#F8FAFC] truncate">
                            External Drive · USB OTG / SD
                          </div>
                          <div className="text-[11px] text-[#94A3B8] truncate">
                            {externalDrives.length > 0
                              ? externalDrives
                                  .map((d) => `${d.label} (${d.itemCount})`)
                                  .join(' · ')
                              : 'Load media from connected USB flash drive or SD card'}
                          </div>
                        </button>
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {nativeAndroidAvailable ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openFolderPicker('external')}
                              className="px-2.5 py-1 rounded-lg bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#0B0F17] text-[11px] font-semibold cursor-pointer"
                            >
                              Mount Drive Folder
                            </button>
                            <button
                              type="button"
                              onClick={() => openFilesPicker('external')}
                              className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[#E2E8F0] hover:bg-white/10 text-[11px] font-medium cursor-pointer"
                            >
                              Select Files
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openFilesPicker('external')}
                              className="px-2.5 py-1 rounded-lg bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#0B0F17] text-[11px] font-semibold cursor-pointer"
                            >
                              Select Drive Files
                            </button>
                            <button
                              type="button"
                              onClick={() => openFolderPicker('external')}
                              className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[#E2E8F0] hover:bg-white/10 text-[11px] font-medium cursor-pointer"
                            >
                              Mount Drive Folder
                            </button>
                          </>
                        )}
                        {externalDrives.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setBrowseVolumeId('ext_browser_drive');
                              setBrowseFolderPath('');
                            }}
                            className="ml-auto px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#38BDF8] hover:bg-white/5 cursor-pointer"
                          >
                            Browse Drive →
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Network Stream (MRL) */}
                    <div className="p-3 rounded-xl bg-[#131923] border border-white/10">
                      <button
                        type="button"
                        onClick={() => setShowStreamBar((v) => !v)}
                        className="w-full flex items-center gap-2.5 text-left cursor-pointer"
                      >
                        <div className="w-9 h-9 rounded-lg bg-emerald-500/15 flex items-center justify-center shrink-0">
                          <Globe className="w-4 h-4 text-emerald-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] font-semibold text-[#F8FAFC]">
                            Open Network Stream
                          </div>
                          <div className="text-[11px] text-[#94A3B8] truncate">
                            Play direct HTTP/HTTPS audio, MP4, or radio stream URLs
                          </div>
                        </div>
                        <ChevronRight
                          className={`w-4 h-4 text-[#64748B] transition-transform ${
                            showStreamBar ? 'rotate-90' : ''
                          }`}
                        />
                      </button>

                      {showStreamBar && (
                        <form
                          onSubmit={handleOpenStream}
                          className="mt-2.5 flex items-center gap-1.5"
                        >
                          <input
                            type="url"
                            value={streamUrlInput}
                            onChange={(e) => setStreamUrlInput(e.target.value)}
                            placeholder="https://example.com/stream.mp3"
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-white/15 text-xs text-white placeholder-[#64748B] focus:outline-none focus:border-[#F97316]"
                          />
                          <button
                            type="submit"
                            className="px-3 py-1.5 rounded-lg bg-[#F97316] text-[#0B0F17] text-xs font-semibold cursor-pointer shrink-0"
                          >
                            Play
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {librarySection === 'queue' && (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="flex items-center gap-1.5 mb-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShuffleEnabled((s) => !s)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      shuffleEnabled
                        ? 'bg-[#F97316]/20 border-[#F97316]/50 text-[#FDBA74]'
                        : 'bg-[#131923] border-white/10 text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Shuffle {shuffleEnabled ? 'On' : 'Off'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={cycleRepeatMode}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      repeatMode !== 'off'
                        ? 'bg-[#F97316]/20 border-[#F97316]/50 text-[#FDBA74]'
                        : 'bg-[#131923] border-white/10 text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {repeatMode === 'one' ? (
                      <Repeat1 className="w-3.5 h-3.5" />
                    ) : (
                      <Repeat className="w-3.5 h-3.5" />
                    )}
                    <span>
                      Repeat:{' '}
                      {repeatMode === 'off'
                        ? 'Off'
                        : repeatMode === 'all'
                          ? 'All'
                          : 'One'}
                    </span>
                  </button>

                  {queueItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setQueueItems([])}
                      className="ml-auto flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-[#94A3B8] hover:text-rose-400 hover:bg-white/5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto space-y-1">
                  {activeQueue.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center p-4 text-center">
                      <ListMusic className="w-8 h-8 text-[#64748B]" />
                      <p className="mt-2 text-xs text-[#94A3B8]">
                        Playback queue is empty. Select music or videos to queue tracks.
                      </p>
                    </div>
                  ) : (
                    activeQueue.map((item, idx) => {
                      const isCurrent = vlcMediaSource === item.path;
                      return (
                        <button
                          key={`${item.id}_${idx}`}
                          type="button"
                          onClick={() => playEntry(item, activeQueue, true)}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left cursor-pointer ${
                            isCurrent
                              ? 'bg-[#F97316]/15 border border-[#F97316]/35'
                              : 'hover:bg-[#131923]'
                          }`}
                        >
                          <span className="w-5 text-center text-[11px] tabular-nums text-[#64748B] shrink-0">
                            {isCurrent ? '▶' : idx + 1}
                          </span>
                          <div className="flex-1 min-w-0">
                            <div
                              className={`text-[13px] truncate ${
                                isCurrent
                                  ? 'font-semibold text-[#FDBA74]'
                                  : 'font-medium text-[#F8FAFC]'
                              }`}
                            >
                              {item.title}
                            </div>
                            <div className="text-[11px] text-[#94A3B8] truncate">
                              {item.folderName} · {item.extension}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* VLC for Android Persistent Bottom Mini-Player Bar */}
          {vlcMediaSource && (
            <div
              onClick={() => setViewTab('player')}
              className="mt-2 bg-[#131923] border border-white/12 rounded-xl overflow-hidden cursor-pointer hover:border-[#F97316]/45 transition-colors shrink-0"
            >
              {/* Thin Progress Accent Line */}
              <div className="w-full h-0.5 bg-white/10">
                <div
                  className="h-full bg-[#F97316] transition-all"
                  style={{
                    width: `${
                      durationSec > 0
                        ? Math.min(100, (positionSec / durationSec) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>

              <div className="px-2.5 py-1.5 flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#F97316]/18 flex items-center justify-center shrink-0">
                  {activeIsAudio ? (
                    <Music className="w-4 h-4 text-[#F97316]" />
                  ) : (
                    <Film className="w-4 h-4 text-[#F97316]" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-[#F8FAFC] truncate">
                    {displayMediaTitle(vlcMediaSource, vlcMediaTitle)}
                  </div>
                  <div className="text-[10px] text-[#94A3B8] truncate">
                    {pausedByNav
                      ? 'Paused for navigation'
                      : activeEntry
                        ? `${activeEntry.folderName} · ${formatDuration(positionSec)} / ${formatDuration(durationSec)}`
                        : `${formatDuration(positionSec)} / ${formatDuration(durationSec)}`}
                  </div>
                </div>

                <div
                  onClick={(e) => e.stopPropagation()}
                  className="flex items-center gap-0.5 shrink-0"
                >
                  <button
                    type="button"
                    title="Previous track"
                    disabled={activeQueue.length < 2}
                    onClick={() => stepQueue(-1, false)}
                    className="p-1.5 text-[#CBD5E1] hover:text-white disabled:opacity-35 rounded-full cursor-pointer"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title={isPlaying ? 'Pause' : 'Play'}
                    onClick={togglePlayPause}
                    className="w-8 h-8 rounded-full bg-[#F97316] hover:bg-[#EA580C] text-[#0B0F17] flex items-center justify-center cursor-pointer"
                  >
                    {isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" />
                    )}
                  </button>
                  <button
                    type="button"
                    title="Next track"
                    disabled={activeQueue.length < 2}
                    onClick={() => stepQueue(1, false)}
                    className="p-1.5 text-[#CBD5E1] hover:text-white disabled:opacity-35 rounded-full cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      ) : hasError ? (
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
                onClick={() => void openVlcApp()}
                className="px-3.5 py-1.5 rounded-full border border-[#334155] text-[#CBD5E1] text-xs font-medium hover:bg-white/5 flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open VLC App</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Persistent Player Stage (kept mounted with CSS hidden in Library so playback continues uninterrupted) */}
      <div
        onClick={() => {
          if (!controlsVisible) setControlsVisible(true);
        }}
        className={
          inLibrary || hasError
            ? 'hidden'
            : 'relative flex-1 min-h-0 w-full flex items-center justify-center bg-black'
        }
      >
        <video
          ref={videoRef}
          src={vlcMediaSource}
          preload="metadata"
          playsInline
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={handleTrackEnded}
          onTimeUpdate={(e) => setPositionSec(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) =>
            setDurationSec(e.currentTarget.duration || 0)
          }
          onError={() => {
            setIsPlaying(false);
            setHasError(true);
            setErrorMessage('Unable to open media in VLC player');
          }}
          className={activeIsAudio ? 'hidden' : 'w-full h-full object-contain'}
        />

          {/* Audio Now-Playing Stage */}
          {activeIsAudio && (
            <div className="absolute inset-0 bg-gradient-to-b from-[#1A130D] via-[#131923] to-[#0B0F17] flex flex-col items-center justify-center p-4 pointer-events-none">
              <div
                className={`rounded-2xl bg-[#F97316]/15 border border-[#F97316]/35 flex items-center justify-center ${
                  mini ? 'w-14 h-14' : 'w-24 h-24'
                }`}
              >
                <Music
                  className={`text-[#F97316] ${
                    mini ? 'w-7 h-7' : 'w-12 h-12'
                  }`}
                />
              </div>
              <span
                className={`mt-2.5 font-semibold text-[#F8FAFC] truncate max-w-[90%] text-center ${
                  mini ? 'text-xs' : 'text-base'
                }`}
              >
                {displayMediaTitle(vlcMediaSource, vlcMediaTitle)}
              </span>
              <span className="mt-0.5 text-[11px] text-[#94A3B8] truncate max-w-[85%]">
                {activeEntry
                  ? `${activeEntry.folderName}${
                      currentQueueIndex >= 0
                        ? ` · Track ${currentQueueIndex + 1} of ${activeQueue.length}`
                        : ''
                    }`
                  : 'VLC Audio'}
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
                className={`absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent ${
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

                <div className="flex items-center justify-center gap-1.5 mt-1.5">
                  <button
                    type="button"
                    title={shuffleEnabled ? 'Shuffle On' : 'Shuffle Off'}
                    onClick={() => setShuffleEnabled((s) => !s)}
                    className={`p-1.5 rounded-full hover:bg-white/10 cursor-pointer ${
                      shuffleEnabled ? 'text-[#F97316]' : 'text-[#94A3B8]'
                    }`}
                  >
                    <Shuffle className={mini ? 'w-4 h-4' : 'w-5 h-5'} />
                  </button>

                  <button
                    type="button"
                    title="Previous track"
                    disabled={activeQueue.length < 2}
                    onClick={() => stepQueue(-1, false)}
                    className="p-1.5 text-white hover:bg-white/10 disabled:opacity-35 rounded-full cursor-pointer"
                  >
                    <SkipBack className={mini ? 'w-4 h-4' : 'w-5 h-5'} />
                  </button>

                  <button
                    type="button"
                    title="Rewind 10 seconds"
                    onClick={() => seekRelative(-10)}
                    className="p-1.5 text-white hover:bg-white/10 rounded-full cursor-pointer"
                  >
                    <RotateCcw className={mini ? 'w-4 h-4' : 'w-5 h-5'} />
                  </button>

                  <button
                    type="button"
                    title={isPlaying ? 'Pause' : 'Play'}
                    onClick={togglePlayPause}
                    className={`rounded-full bg-[#F97316] hover:bg-[#EA580C] text-[#0B0F17] flex items-center justify-center cursor-pointer transition-colors ${
                      mini ? 'w-9 h-9' : 'w-11 h-11'
                    }`}
                  >
                    {isPlaying ? (
                      <Pause
                        className={`${
                          mini ? 'w-4 h-4' : 'w-6 h-6'
                        } fill-current`}
                      />
                    ) : (
                      <Play
                        className={`${
                          mini ? 'w-4 h-4' : 'w-6 h-6'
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
                    <RotateCw className={mini ? 'w-4 h-4' : 'w-5 h-5'} />
                  </button>

                  <button
                    type="button"
                    title="Next track"
                    disabled={activeQueue.length < 2}
                    onClick={() => stepQueue(1, false)}
                    className="p-1.5 text-white hover:bg-white/10 disabled:opacity-35 rounded-full cursor-pointer"
                  >
                    <SkipForward className={mini ? 'w-4 h-4' : 'w-5 h-5'} />
                  </button>

                  <button
                    type="button"
                    title={`Repeat: ${repeatMode}`}
                    onClick={cycleRepeatMode}
                    className={`p-1.5 rounded-full hover:bg-white/10 cursor-pointer ${
                      repeatMode !== 'off' ? 'text-[#F97316]' : 'text-[#94A3B8]'
                    }`}
                  >
                    {repeatMode === 'one' ? (
                      <Repeat1 className={mini ? 'w-4 h-4' : 'w-5 h-5'} />
                    ) : (
                      <Repeat className={mini ? 'w-4 h-4' : 'w-5 h-5'} />
                    )}
                  </button>

                  {!mini && (
                    <button
                      type="button"
                      title={isMuted ? 'Unmute' : 'Mute'}
                      onClick={toggleMute}
                      className="p-1.5 text-white hover:bg-white/10 rounded-full cursor-pointer"
                    >
                      {isMuted ? (
                        <VolumeX className="w-5 h-5" />
                      ) : (
                        <Volume2 className="w-5 h-5" />
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    title="Hide controls"
                    onClick={() => setControlsVisible(false)}
                    className="p-1.5 text-white hover:bg-white/10 rounded-full cursor-pointer"
                  >
                    <EyeOff className={mini ? 'w-4 h-4' : 'w-5 h-5'} />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
    </div>
  );
};

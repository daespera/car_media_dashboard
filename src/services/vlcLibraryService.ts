import { DEFAULT_SAMPLE_VLC_MEDIA } from './apiKeyManager';
import {
  NativeScannedMediaItem,
  toWebViewPlayableUrl,
} from './androidMediaFolderPlugin';

export const DEFAULT_VLC_MUSIC_FOLDER = '/storage/emulated/0/Music';

export interface StorageVolumeInfo {
  id: string;
  label: string;
  rootPath: string;
  isExternalDrive: boolean;
  itemCount: number;
}

export interface VlcMediaEntry {
  id: string;
  title: string;
  path: string;
  folderName: string;
  relativeFolderPath: string;
  extension: string;
  volumeId: string;
  volumeLabel: string;
  isExternalDrive: boolean;
  isAudio: boolean;
  sizeBytes: number;
}

export interface VlcLibrarySnapshot {
  volumes: StorageVolumeInfo[];
  items: VlcMediaEntry[];
  hasMediaPermission: boolean;
  hasAllFilesAccess: boolean;
}

export interface ScannedFileItem {
  file: File;
  relativePath: string;
}

const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mkv',
  '.avi',
  '.mov',
  '.webm',
  '.m4v',
  '.ts',
  '.flv',
  '.wmv',
  '.3gp',
  '.mpg',
  '.mpeg',
]);

const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.flac',
  '.wav',
  '.aac',
  '.m4a',
  '.ogg',
  '.opus',
  '.wma',
  '.alac',
]);

const HANDLE_DB_NAME = 'nav_media_vlc_db';
const HANDLE_STORE_NAME = 'directory_handles';
const MUSIC_HANDLE_KEY = 'default_local_music';

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) {
        db.createObjectStore(HANDLE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open DB'));
  });
}

export async function saveMusicDirectoryHandle(
  handle: FileSystemDirectoryHandle,
): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLE_STORE_NAME).put(handle, MUSIC_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save handle'));
    });
    db.close();
  } catch {
    // Ignore storage failures in restricted WebViews
  }
}

export async function loadMusicDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openHandleDb();
    const handle = await new Promise<FileSystemDirectoryHandle | null>(
      (resolve, reject) => {
        const tx = db.transaction(HANDLE_STORE_NAME, 'readonly');
        const req = tx.objectStore(HANDLE_STORE_NAME).get(MUSIC_HANDLE_KEY);
        req.onsuccess = () =>
          resolve((req.result as FileSystemDirectoryHandle | undefined) ?? null);
        req.onerror = () =>
          reject(req.error ?? new Error('Failed to read handle'));
      },
    );
    db.close();
    return handle;
  } catch {
    return null;
  }
}

export async function collectFilesFromDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  maxDepth = 4,
): Promise<ScannedFileItem[]> {
  const collected: ScannedFileItem[] = [];

  const walk = async (
    handle: FileSystemDirectoryHandle,
    prefix: string,
    depth: number,
  ) => {
    if (depth > maxDepth) return;
    const iterable = (
      handle as unknown as {
        values: () => AsyncIterable<FileSystemHandle>;
      }
    ).values();
    for await (const entry of iterable) {
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.kind === 'file') {
        const file = await (entry as FileSystemFileHandle).getFile();
        collected.push({ file, relativePath: relPath });
      } else if (entry.kind === 'directory') {
        await walk(entry as FileSystemDirectoryHandle, relPath, depth + 1);
      }
    }
  };

  await walk(dirHandle, '', 0);
  return collected;
}

export function formatMediaSize(sizeBytes: number): string {
  if (sizeBytes <= 0) return 'Stream';
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;
  if (sizeBytes >= gb) return `${(sizeBytes / gb).toFixed(1)} GB`;
  if (sizeBytes >= mb) return `${(sizeBytes / mb).toFixed(1)} MB`;
  return `${Math.round(sizeBytes / kb)} KB`;
}

function normalizeScannedFiles(
  files: FileList | File[] | ScannedFileItem[],
): ScannedFileItem[] {
  if (!Array.isArray(files)) {
    return Array.from(files).map((file) => ({
      file,
      relativePath:
        (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        file.name,
    }));
  }
  if (files.length === 0) return [];
  const first = files[0];
  if ('file' in first && first.file instanceof File) {
    return files as ScannedFileItem[];
  }
  return (files as File[]).map((file) => ({
    file,
    relativePath:
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
      file.name,
  }));
}

export const VlcLibraryService = {
  isAudioExtension(ext: string): boolean {
    const normalized = ext.startsWith('.')
      ? ext.toLowerCase()
      : `.${ext.toLowerCase()}`;
    return AUDIO_EXTENSIONS.has(normalized);
  },

  isSupportedMediaPath(path: string): boolean {
    const clean = path.split('?')[0].toLowerCase();
    for (const ext of VIDEO_EXTENSIONS) {
      if (clean.endsWith(ext)) return true;
    }
    for (const ext of AUDIO_EXTENSIONS) {
      if (clean.endsWith(ext)) return true;
    }
    return false;
  },

  createDefaultSnapshot(): VlcLibrarySnapshot {
    const defaultEntry: VlcMediaEntry = {
      id: 'sample_big_buck_bunny',
      title: 'BigBuckBunny',
      path: DEFAULT_SAMPLE_VLC_MEDIA,
      folderName: 'Sample Video',
      relativeFolderPath: '',
      extension: 'MP4',
      volumeId: 'sample_videos',
      volumeLabel: 'Sample Media',
      isExternalDrive: false,
      isAudio: false,
      sizeBytes: 0,
    };

    return {
      volumes: [
        {
          id: 'internal_music',
          label: 'Local Music',
          rootPath: DEFAULT_VLC_MUSIC_FOLDER,
          isExternalDrive: false,
          itemCount: 0,
        },
      ],
      items: [defaultEntry],
      hasMediaPermission: true,
      hasAllFilesAccess: true,
    };
  },

  buildSnapshotFromFileList(
    files: FileList | File[] | ScannedFileItem[],
    options: {
      isExternalDrive?: boolean;
      volumeLabel?: string;
      rootPath?: string;
      existingSnapshot?: VlcLibrarySnapshot;
    } = {},
  ): VlcLibrarySnapshot {
    const isExternalDrive = options.isExternalDrive ?? false;
    const volumeId = isExternalDrive ? 'ext_browser_drive' : 'internal_music';
    const volumeLabel =
      options.volumeLabel ||
      (isExternalDrive ? 'External Drive' : 'Local Music');
    const rootPath =
      options.rootPath ||
      (isExternalDrive ? volumeLabel : DEFAULT_VLC_MUSIC_FOLDER);

    const normalized = normalizeScannedFiles(files);
    const pickedItems: VlcMediaEntry[] = [];

    for (const { file, relativePath } of normalized) {
      const mimeType = (file.type || '').toLowerCase();
      const hasAudioMime = mimeType.startsWith('audio/');
      const hasVideoMime = mimeType.startsWith('video/');
      if (
        !this.isSupportedMediaPath(file.name) &&
        !hasAudioMime &&
        !hasVideoMime
      ) {
        continue;
      }
      const dotIdx = file.name.lastIndexOf('.');
      const mimeSub = mimeType.includes('/') ? mimeType.split('/')[1] : '';
      const ext =
        dotIdx > 0
          ? file.name.slice(dotIdx + 1).toUpperCase()
          : mimeSub
            ? mimeSub.toUpperCase()
            : 'MEDIA';
      const title = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name;
      const isAudio =
        dotIdx > 0 ? this.isAudioExtension(ext) : hasAudioMime && !hasVideoMime;

      const cleanParts = relativePath
        .split('/')
        .map((p) => p.trim())
        .filter(Boolean);
      // Drop filename at the end; if top-level picked folder exists when >2 segments, keep subfolder hierarchy
      const dirParts = cleanParts.slice(0, -1);
      const relativeFolderPath =
        dirParts.length > 1 ? dirParts.slice(1).join('/') : dirParts.join('/');
      const folderName =
        dirParts.length > 0 ? dirParts[dirParts.length - 1] : volumeLabel;

      const objectUrl = URL.createObjectURL(file);

      pickedItems.push({
        id: `${volumeId}_${file.name}_${file.size}_${pickedItems.length}`,
        title,
        path: objectUrl,
        folderName,
        relativeFolderPath,
        extension: ext,
        volumeId,
        volumeLabel,
        isExternalDrive,
        isAudio,
        sizeBytes: file.size,
      });
    }

    pickedItems.sort((a, b) =>
      a.title.toLowerCase().localeCompare(b.title.toLowerCase()),
    );

    const prev = options.existingSnapshot ?? this.createDefaultSnapshot();
    // Preserve items from other volumes, drop sample entry once user loads real media
    const preservedOtherItems = prev.items.filter((item) => {
      if (item.volumeId === volumeId) return false;
      if (pickedItems.length > 0 && item.id === 'sample_big_buck_bunny') {
        return false;
      }
      return true;
    });

    // Revoke old blob URLs for the volume being replaced
    if (pickedItems.length > 0) {
      for (const oldItem of prev.items) {
        if (
          oldItem.volumeId === volumeId &&
          oldItem.path.startsWith('blob:')
        ) {
          try {
            URL.revokeObjectURL(oldItem.path);
          } catch {
            // Ignore revoke failures
          }
        }
      }
    }

    const mergedItems =
      pickedItems.length > 0
        ? [...pickedItems, ...preservedOtherItems]
        : prev.items;

    const otherVolumes = prev.volumes.filter((v) => v.id !== volumeId);
    const updatedVolume: StorageVolumeInfo = {
      id: volumeId,
      label: volumeLabel,
      rootPath,
      isExternalDrive,
      itemCount: pickedItems.length,
    };

    const volumes = isExternalDrive
      ? [...otherVolumes, updatedVolume]
      : [updatedVolume, ...otherVolumes];

    return {
      volumes,
      items: mergedItems,
      hasMediaPermission: true,
      hasAllFilesAccess: true,
    };
  },

  buildSnapshotFromNativeItems(
    nativeItems: NativeScannedMediaItem[],
    options: {
      isExternalDrive?: boolean;
      volumeLabel?: string;
      rootPath?: string;
      existingSnapshot?: VlcLibrarySnapshot;
    } = {},
  ): VlcLibrarySnapshot {
    const isExternalDrive = options.isExternalDrive ?? false;
    const volumeId = isExternalDrive ? 'ext_browser_drive' : 'internal_music';
    const volumeLabel =
      options.volumeLabel ||
      (isExternalDrive ? 'External Drive' : 'Local Music');
    const rootPath =
      options.rootPath ||
      (isExternalDrive ? volumeLabel : DEFAULT_VLC_MUSIC_FOLDER);

    const mappedItems: VlcMediaEntry[] = nativeItems
      .map((item, index) => {
        const playableUrl = toWebViewPlayableUrl(item.uri);
        if (!playableUrl) return null;
        return {
          id: `${volumeId}_${item.id}_${index}`,
          title: item.title || item.fileName,
          path: playableUrl,
          folderName: item.folderName || volumeLabel,
          relativeFolderPath: item.relativeFolderPath || '',
          extension: (item.extension || 'MEDIA').toUpperCase(),
          volumeId,
          volumeLabel,
          isExternalDrive,
          isAudio: Boolean(item.isAudio),
          sizeBytes: Number(item.sizeBytes) || 0,
        };
      })
      .filter((entry): entry is VlcMediaEntry => entry !== null);

    mappedItems.sort((a, b) =>
      a.title.toLowerCase().localeCompare(b.title.toLowerCase()),
    );

    const prev = options.existingSnapshot ?? this.createDefaultSnapshot();
    const preservedOtherItems = prev.items.filter((item) => {
      if (item.volumeId === volumeId) return false;
      if (mappedItems.length > 0 && item.id === 'sample_big_buck_bunny') {
        return false;
      }
      return true;
    });

    if (mappedItems.length > 0) {
      for (const oldItem of prev.items) {
        if (
          oldItem.volumeId === volumeId &&
          oldItem.path.startsWith('blob:')
        ) {
          try {
            URL.revokeObjectURL(oldItem.path);
          } catch {
            // Ignore revoke failures
          }
        }
      }
    }

    const mergedItems =
      mappedItems.length > 0
        ? [...mappedItems, ...preservedOtherItems]
        : prev.items;

    const otherVolumes = prev.volumes.filter((v) => v.id !== volumeId);
    const updatedVolume: StorageVolumeInfo = {
      id: volumeId,
      label: volumeLabel,
      rootPath,
      isExternalDrive,
      itemCount: mappedItems.length,
    };

    const volumes = isExternalDrive
      ? [...otherVolumes, updatedVolume]
      : [updatedVolume, ...otherVolumes];

    return {
      volumes,
      items: mergedItems,
      hasMediaPermission: true,
      hasAllFilesAccess: true,
    };
  },
};

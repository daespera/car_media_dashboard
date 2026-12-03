import { DEFAULT_SAMPLE_VLC_MEDIA } from './apiKeyManager';

export const DEFAULT_VLC_MUSIC_FOLDER = '/storage/emulated/0/Music';

export interface StorageVolumeInfo {
  id: string;
  label: string;
  rootPath: string;
  isExternalDrive: boolean;
  itemCount: number;
}

export interface VlcMediaEntry {
  title: string;
  path: string;
  folderName: string;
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
  maxDepth = 3,
): Promise<File[]> {
  const collected: File[] = [];

  const walk = async (handle: FileSystemDirectoryHandle, depth: number) => {
    if (depth > maxDepth) return;
    const iterable = (
      handle as unknown as {
        values: () => AsyncIterable<FileSystemHandle>;
      }
    ).values();
    for await (const entry of iterable) {
      if (entry.kind === 'file') {
        const file = await (entry as FileSystemFileHandle).getFile();
        collected.push(file);
      } else if (entry.kind === 'directory') {
        await walk(entry as FileSystemDirectoryHandle, depth + 1);
      }
    }
  };

  await walk(dirHandle, 0);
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
      title: 'BigBuckBunny',
      path: DEFAULT_SAMPLE_VLC_MEDIA,
      folderName: 'Music (Sample)',
      extension: 'MP4',
      volumeId: 'internal_music',
      volumeLabel: 'Local Music',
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
          itemCount: 1,
        },
      ],
      items: [defaultEntry],
      hasMediaPermission: true,
      hasAllFilesAccess: true,
    };
  },

  buildSnapshotFromFileList(
    files: FileList | File[],
    options: {
      isExternalDrive?: boolean;
      volumeLabel?: string;
      rootPath?: string;
    } = {},
  ): VlcLibrarySnapshot {
    const isExternalDrive = options.isExternalDrive ?? false;
    const baseSnapshot = this.createDefaultSnapshot();
    const volumeId = isExternalDrive ? 'ext_browser_drive' : 'internal_music';
    const volumeLabel =
      options.volumeLabel ||
      (isExternalDrive ? 'External Drive' : 'Local Music');
    const rootPath =
      options.rootPath ||
      (isExternalDrive ? volumeLabel : DEFAULT_VLC_MUSIC_FOLDER);

    const pickedItems: VlcMediaEntry[] = [];

    for (const file of Array.from(files)) {
      if (!this.isSupportedMediaPath(file.name)) continue;
      const dotIdx = file.name.lastIndexOf('.');
      const ext =
        dotIdx > 0 ? file.name.slice(dotIdx + 1).toUpperCase() : 'MEDIA';
      const title = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name;
      const relative = (file as File & { webkitRelativePath?: string })
        .webkitRelativePath;
      const parts = relative ? relative.split('/') : [];
      const folderName =
        parts.length >= 2 ? parts[parts.length - 2] : volumeLabel;
      const objectUrl = URL.createObjectURL(file);

      pickedItems.push({
        title,
        path: objectUrl,
        folderName,
        extension: ext,
        volumeId,
        volumeLabel,
        isExternalDrive,
        isAudio: this.isAudioExtension(ext),
        sizeBytes: file.size,
      });
    }

    pickedItems.sort((a, b) =>
      a.title.toLowerCase().localeCompare(b.title.toLowerCase()),
    );

    const volumes = isExternalDrive
      ? [
          ...baseSnapshot.volumes,
          ...(pickedItems.length > 0
            ? [
                {
                  id: volumeId,
                  label: volumeLabel,
                  rootPath,
                  isExternalDrive: true,
                  itemCount: pickedItems.length,
                },
              ]
            : []),
        ]
      : [
          {
            id: volumeId,
            label: volumeLabel,
            rootPath,
            isExternalDrive: false,
            itemCount: pickedItems.length,
          },
        ];

    const items =
      pickedItems.length > 0
        ? pickedItems
        : baseSnapshot.items;

    return {
      volumes,
      items,
      hasMediaPermission: true,
      hasAllFilesAccess: true,
    };
  },
};

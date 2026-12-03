import { DEFAULT_SAMPLE_VLC_MEDIA } from './apiKeyManager';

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
    const normalized = ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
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
      folderName: 'Cloud Sample',
      extension: 'MP4',
      volumeId: 'internal',
      volumeLabel: 'Internal Storage',
      isExternalDrive: false,
      isAudio: false,
      sizeBytes: 0,
    };

    return {
      volumes: [
        {
          id: 'internal',
          label: 'Internal Storage',
          rootPath: '/storage/emulated/0',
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
    options: { isExternalDrive: boolean; volumeLabel?: string } = {
      isExternalDrive: true,
    },
  ): VlcLibrarySnapshot {
    const baseSnapshot = this.createDefaultSnapshot();
    const volumeId = options.isExternalDrive ? 'ext_browser_drive' : 'internal_local';
    const volumeLabel =
      options.volumeLabel ||
      (options.isExternalDrive ? 'External Drive (Mounted)' : 'Local Folder');

    const pickedItems: VlcMediaEntry[] = [];

    for (const file of Array.from(files)) {
      if (!this.isSupportedMediaPath(file.name)) continue;
      const dotIdx = file.name.lastIndexOf('.');
      const ext = dotIdx > 0 ? file.name.slice(dotIdx + 1).toUpperCase() : 'MEDIA';
      const title = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name;
      const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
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
        isExternalDrive: options.isExternalDrive,
        isAudio: this.isAudioExtension(ext),
        sizeBytes: file.size,
      });
    }

    pickedItems.sort((a, b) =>
      a.title.toLowerCase().localeCompare(b.title.toLowerCase()),
    );

    const volumes = [...baseSnapshot.volumes];
    if (pickedItems.length > 0) {
      volumes.push({
        id: volumeId,
        label: volumeLabel,
        rootPath: volumeLabel,
        isExternalDrive: options.isExternalDrive,
        itemCount: pickedItems.length,
      });
    }

    return {
      volumes,
      items: [...pickedItems, ...baseSnapshot.items],
      hasMediaPermission: true,
      hasAllFilesAccess: true,
    };
  },
};

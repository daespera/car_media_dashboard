import { Capacitor, registerPlugin } from '@capacitor/core';

export interface NativeScannedMediaItem {
  id: string;
  title: string;
  fileName: string;
  uri: string;
  mimeType: string;
  extension: string;
  isAudio: boolean;
  sizeBytes: number;
  relativeFolderPath: string;
  folderName: string;
}

export interface NativeFolderScanResult {
  found?: boolean;
  mode?: 'music' | 'external';
  folderUri: string;
  folderName: string;
  items: NativeScannedMediaItem[];
}

interface MediaFolderPluginInterface {
  pickFolder(options: {
    mode: 'music' | 'external';
  }): Promise<NativeFolderScanResult>;
  loadSavedFolder(options: {
    mode: 'music' | 'external';
  }): Promise<NativeFolderScanResult>;
  scanDeviceMedia(): Promise<NativeFolderScanResult>;
}

const MediaFolder = registerPlugin<MediaFolderPluginInterface>('MediaFolder');

export function isNativeAndroidPlatform(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function hasNativeMediaFolderPlugin(): boolean {
  return (
    isNativeAndroidPlatform() && Capacitor.isPluginAvailable('MediaFolder')
  );
}

export function toWebViewPlayableUrl(rawUri: string): string {
  if (!rawUri) return '';
  if (
    rawUri.startsWith('http://') ||
    rawUri.startsWith('https://') ||
    rawUri.startsWith('blob:')
  ) {
    return rawUri;
  }
  return Capacitor.convertFileSrc(rawUri);
}

export async function pickNativeAndroidFolder(
  mode: 'music' | 'external',
): Promise<NativeFolderScanResult> {
  return MediaFolder.pickFolder({ mode });
}

export async function loadSavedNativeAndroidFolder(
  mode: 'music' | 'external',
): Promise<NativeFolderScanResult> {
  return MediaFolder.loadSavedFolder({ mode });
}

export async function scanNativeAndroidDeviceMedia(): Promise<NativeFolderScanResult> {
  return MediaFolder.scanDeviceMedia();
}

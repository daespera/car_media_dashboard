import 'dart:io';
import 'package:permission_handler/permission_handler.dart';

class StorageVolumeInfo {
  const StorageVolumeInfo({
    required this.id,
    required this.label,
    required this.rootPath,
    required this.isExternalDrive,
    required this.itemCount,
  });

  final String id;
  final String label;
  final String rootPath;
  final bool isExternalDrive;
  final int itemCount;

  StorageVolumeInfo copyWith({int? itemCount}) {
    return StorageVolumeInfo(
      id: id,
      label: label,
      rootPath: rootPath,
      isExternalDrive: isExternalDrive,
      itemCount: itemCount ?? this.itemCount,
    );
  }
}

class VlcMediaEntry {
  const VlcMediaEntry({
    required this.title,
    required this.path,
    required this.folderName,
    required this.extension,
    required this.volumeId,
    required this.volumeLabel,
    required this.isExternalDrive,
    required this.isAudio,
    required this.sizeBytes,
  });

  final String title;
  final String path;
  final String folderName;
  final String extension;
  final String volumeId;
  final String volumeLabel;
  final bool isExternalDrive;
  final bool isAudio;
  final int sizeBytes;

  String get formattedSize {
    if (sizeBytes <= 0) return 'Media';
    const kb = 1024;
    const mb = kb * 1024;
    const gb = mb * 1024;
    if (sizeBytes >= gb) {
      return '${(sizeBytes / gb).toStringAsFixed(1)} GB';
    }
    if (sizeBytes >= mb) {
      return '${(sizeBytes / mb).toStringAsFixed(1)} MB';
    }
    return '${(sizeBytes / kb).round()} KB';
  }
}

class VlcLibrarySnapshot {
  const VlcLibrarySnapshot({
    required this.volumes,
    required this.items,
    required this.hasMediaPermission,
    required this.hasAllFilesAccess,
  });

  final List<StorageVolumeInfo> volumes;
  final List<VlcMediaEntry> items;
  final bool hasMediaPermission;
  final bool hasAllFilesAccess;

  List<StorageVolumeInfo> get externalDrives =>
      volumes.where((v) => v.isExternalDrive).toList();
}

class VlcLibraryService {
  static const Set<String> _videoExtensions = {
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
  };

  static const Set<String> _audioExtensions = {
    '.mp3',
    '.flac',
    '.wav',
    '.aac',
    '.m4a',
    '.ogg',
    '.opus',
    '.wma',
  };

  static const List<String> _internalSubfolders = [
    'Movies',
    'Videos',
    'Video',
    'Music',
    'Audio',
    'Download',
    'Downloads',
    'DCIM',
    'Podcasts',
    'Audiobooks',
  ];

  static bool isAudioExtension(String ext) =>
      _audioExtensions.contains(ext.toLowerCase());

  static bool isSupportedMediaPath(String path) {
    final lower = path.toLowerCase();
    for (final ext in _videoExtensions) {
      if (lower.endsWith(ext)) return true;
    }
    for (final ext in _audioExtensions) {
      if (lower.endsWith(ext)) return true;
    }
    return false;
  }

  static Future<({bool mediaGranted, bool allFilesGranted})>
      requestPermissions({bool requestManageStorage = false}) async {
    if (!Platform.isAndroid) {
      return (mediaGranted: true, allFilesGranted: true);
    }

    final statuses = await <Permission>[
      Permission.videos,
      Permission.audio,
      Permission.storage,
    ].request();

    bool allFilesGranted = await Permission.manageExternalStorage.isGranted;
    if (requestManageStorage && !allFilesGranted) {
      final manageStatus = await Permission.manageExternalStorage.request();
      allFilesGranted = manageStatus.isGranted;
    }

    final bool mediaGranted = allFilesGranted ||
        (statuses[Permission.videos]?.isGranted ?? false) ||
        (statuses[Permission.audio]?.isGranted ?? false) ||
        (statuses[Permission.storage]?.isGranted ?? false);

    return (
      mediaGranted: mediaGranted,
      allFilesGranted: allFilesGranted,
    );
  }

  static Future<VlcLibrarySnapshot> scanLibrary({
    bool requestPermissionsFirst = true,
    bool requestAllFilesAccess = false,
  }) async {
    bool mediaGranted = true;
    bool allFilesGranted = true;

    if (requestPermissionsFirst) {
      final perm = await requestPermissions(
        requestManageStorage: requestAllFilesAccess,
      );
      mediaGranted = perm.mediaGranted;
      allFilesGranted = perm.allFilesGranted;
    } else if (Platform.isAndroid) {
      allFilesGranted = await Permission.manageExternalStorage.isGranted;
      mediaGranted = allFilesGranted ||
          await Permission.videos.isGranted ||
          await Permission.audio.isGranted ||
          await Permission.storage.isGranted;
    }

    final discoveredVolumes = _discoverStorageVolumes();
    final List<VlcMediaEntry> allItems = [];
    final List<StorageVolumeInfo> finalVolumes = [];
    final Set<String> seenPaths = {};

    for (final volume in discoveredVolumes) {
      final List<VlcMediaEntry> volumeItems = [];
      if (volume.isExternalDrive) {
        _scanDirectoryRecursive(
          dir: Directory(volume.rootPath),
          volume: volume,
          maxDepth: 5,
          currentDepth: 0,
          results: volumeItems,
          seenPaths: seenPaths,
        );
      } else {
        for (final folder in _internalSubfolders) {
          final subDir = Directory('${volume.rootPath}/$folder');
          if (_safeExists(subDir)) {
            _scanDirectoryRecursive(
              dir: subDir,
              volume: volume,
              maxDepth: 4,
              currentDepth: 0,
              results: volumeItems,
              seenPaths: seenPaths,
            );
          }
        }
      }

      volumeItems.sort(
        (a, b) => a.title.toLowerCase().compareTo(b.title.toLowerCase()),
      );
      allItems.addAll(volumeItems);
      finalVolumes.add(volume.copyWith(itemCount: volumeItems.length));
    }

    return VlcLibrarySnapshot(
      volumes: finalVolumes,
      items: allItems,
      hasMediaPermission: mediaGranted,
      hasAllFilesAccess: allFilesGranted,
    );
  }

  static List<StorageVolumeInfo> _discoverStorageVolumes() {
    final List<StorageVolumeInfo> volumes = [];
    final Set<String> addedRoots = {};

    if (!Platform.isAndroid) {
      return volumes;
    }

    const internalRoot = '/storage/emulated/0';
    if (_safeExists(Directory(internalRoot))) {
      volumes.add(
        const StorageVolumeInfo(
          id: 'internal',
          label: 'Internal Storage',
          rootPath: internalRoot,
          isExternalDrive: false,
          itemCount: 0,
        ),
      );
      addedRoots.add(internalRoot);
    }

    const storageDirPath = '/storage';
    final storageDir = Directory(storageDirPath);
    if (_safeExists(storageDir)) {
      try {
        for (final entity in storageDir.listSync(followLinks: false)) {
          if (entity is! Directory) continue;
          final name = entity.path.split('/').last;
          if (name.isEmpty ||
              name == 'emulated' ||
              name == 'self' ||
              name.startsWith('.')) {
            continue;
          }
          if (addedRoots.contains(entity.path)) continue;
          addedRoots.add(entity.path);
          volumes.add(
            StorageVolumeInfo(
              id: 'ext_$name',
              label: 'External Drive ($name)',
              rootPath: entity.path,
              isExternalDrive: true,
              itemCount: 0,
            ),
          );
        }
      } catch (_) {}
    }

    // Fallback mount points used by Android Automotive head units / OTG bridges
    for (final altMountParent in ['/mnt/media_rw', '/mnt/usb_storage', '/mnt/usb']) {
      final parentDir = Directory(altMountParent);
      if (!_safeExists(parentDir)) continue;
      try {
        for (final entity in parentDir.listSync(followLinks: false)) {
          if (entity is! Directory) continue;
          final name = entity.path.split('/').last;
          if (name.isEmpty || name.startsWith('.')) continue;
          if (addedRoots.contains(entity.path)) continue;
          addedRoots.add(entity.path);
          volumes.add(
            StorageVolumeInfo(
              id: 'usb_$name',
              label: 'USB Drive ($name)',
              rootPath: entity.path,
              isExternalDrive: true,
              itemCount: 0,
            ),
          );
        }
      } catch (_) {}
    }

    return volumes;
  }

  static void _scanDirectoryRecursive({
    required Directory dir,
    required StorageVolumeInfo volume,
    required int maxDepth,
    required int currentDepth,
    required List<VlcMediaEntry> results,
    required Set<String> seenPaths,
  }) {
    if (currentDepth > maxDepth) return;
    List<FileSystemEntity> entries;
    try {
      entries = dir.listSync(followLinks: false);
    } catch (_) {
      return;
    }

    for (final entity in entries) {
      final entityPath = entity.path;
      final baseName = entityPath.split('/').last;
      if (baseName.isEmpty || baseName.startsWith('.')) continue;

      if (entity is Directory) {
        if (baseName == 'Android' || baseName == 'LOST.DIR') continue;
        _scanDirectoryRecursive(
          dir: entity,
          volume: volume,
          maxDepth: maxDepth,
          currentDepth: currentDepth + 1,
          results: results,
          seenPaths: seenPaths,
        );
      } else if (entity is File && isSupportedMediaPath(entityPath)) {
        if (seenPaths.contains(entityPath)) continue;
        seenPaths.add(entityPath);

        final dotIdx = baseName.lastIndexOf('.');
        final ext = dotIdx > 0
            ? baseName.substring(dotIdx + 1).toUpperCase()
            : 'MEDIA';
        final title = dotIdx > 0 ? baseName.substring(0, dotIdx) : baseName;
        final parentFolder = dir.path == volume.rootPath
            ? volume.label
            : dir.path.split('/').last;

        int sizeBytes = 0;
        try {
          sizeBytes = entity.lengthSync();
        } catch (_) {}

        results.add(
          VlcMediaEntry(
            title: title,
            path: entityPath,
            folderName: parentFolder,
            extension: ext,
            volumeId: volume.id,
            volumeLabel: volume.label,
            isExternalDrive: volume.isExternalDrive,
            isAudio: isAudioExtension('.$ext'),
            sizeBytes: sizeBytes,
          ),
        );
      }
    }
  }

  static bool _safeExists(Directory dir) {
    try {
      return dir.existsSync();
    } catch (_) {
      return false;
    }
  }
}

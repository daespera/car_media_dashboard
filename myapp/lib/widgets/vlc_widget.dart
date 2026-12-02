import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_vlc_player/flutter_vlc_player.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../app_state.dart';
import '../services/vlc_library_service.dart';

enum _VlcViewTab { player, library }

enum _DriveFilter { all, externalOnly, internalOnly }

class VlcWidget extends StatefulWidget {
  const VlcWidget({
    super.key,
    required this.mini,
  });

  final bool mini;

  @override
  State<VlcWidget> createState() => _VlcWidgetState();
}

class _VlcWidgetState extends State<VlcWidget> {
  VlcPlayerController? _controller;
  String? _activeSource;
  bool _autoPlayNext = false;
  bool _hasError = false;
  String _errorMessage = '';
  bool _isPlaying = false;
  bool _isMuted = false;
  bool _pausedByNav = false;
  bool _controlsVisible = true;
  Duration _position = Duration.zero;
  Duration _duration = Duration.zero;

  _VlcViewTab _viewTab = _VlcViewTab.player;
  _DriveFilter _driveFilter = _DriveFilter.all;
  bool _isScanning = false;
  VlcLibrarySnapshot? _librarySnapshot;

  @override
  void initState() {
    super.initState();
    _scanDeviceLibrary(requestAllFilesAccess: false);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final appState = context.watch<AppState>();
    final source = appState.vlcMediaSource;
    if (_activeSource != source) {
      _pausedByNav = false;
      _initializeController(source, autoPlay: _autoPlayNext);
      _autoPlayNext = false;
    }

    final shouldPause = appState.isNavigationSpeaking;
    final controller = _controller;
    if (shouldPause) {
      if (controller != null && controller.value.isPlaying && !_pausedByNav) {
        _pausedByNav = true;
        controller.pause();
      }
    } else if (_pausedByNav) {
      _pausedByNav = false;
      controller?.play();
    }
  }

  Future<void> _scanDeviceLibrary({
    required bool requestAllFilesAccess,
  }) async {
    if (_isScanning) return;
    setState(() => _isScanning = true);

    final snapshot = await VlcLibraryService.scanLibrary(
      requestPermissionsFirst: true,
      requestAllFilesAccess: requestAllFilesAccess,
    );

    if (!mounted) return;
    setState(() {
      _librarySnapshot = snapshot;
      _isScanning = false;
    });
  }

  void _initializeController(String source, {bool autoPlay = false}) {
    _disposeController();
    _activeSource = source;
    _hasError = false;
    _errorMessage = '';
    _isPlaying = autoPlay;
    _position = Duration.zero;
    _duration = Duration.zero;

    final bool isLocalFile =
        source.startsWith('/') || source.startsWith('file://');
    final String filePath =
        source.startsWith('file://') ? source.substring(7) : source;

    final controller = isLocalFile
        ? VlcPlayerController.file(
            File(filePath),
            hwAcc: HwAcc.full,
            autoInitialize: true,
            autoPlay: autoPlay,
            options: VlcPlayerOptions(),
          )
        : VlcPlayerController.network(
            source,
            hwAcc: HwAcc.full,
            autoInitialize: true,
            autoPlay: autoPlay,
            options: VlcPlayerOptions(),
          );
    controller.addListener(_onPlayerUpdate);
    _controller = controller;
  }

  void _onPlayerUpdate() {
    final controller = _controller;
    if (controller == null || !mounted) return;
    final value = controller.value;

    if (value.hasError && !_hasError) {
      setState(() {
        _hasError = true;
        _errorMessage = value.errorDescription.isNotEmpty
            ? value.errorDescription
            : 'Unable to open media in VLC player';
      });
      return;
    }

    setState(() {
      _isPlaying = value.isPlaying;
      _position = value.position;
      _duration = value.duration;
    });
  }

  void _disposeController() {
    final controller = _controller;
    if (controller != null) {
      controller.removeListener(_onPlayerUpdate);
      controller.stopRendererScanning();
      controller.dispose();
      _controller = null;
    }
  }

  @override
  void dispose() {
    _disposeController();
    super.dispose();
  }

  Future<void> _openVlcApp(BuildContext context) async {
    final deepLinkText = context.read<AppState>().vlcDeepLink;
    final vlcUri = Uri.parse(deepLinkText);
    final playStoreUri = Uri.parse(
      'https://play.google.com/store/apps/details?id=org.videolan.vlc',
    );

    try {
      final launched = await launchUrl(
        vlcUri,
        mode: LaunchMode.externalApplication,
      );
      if (!launched) {
        await launchUrl(playStoreUri, mode: LaunchMode.externalApplication);
      }
    } catch (_) {
      try {
        await launchUrl(playStoreUri, mode: LaunchMode.externalApplication);
      } catch (_) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Could not open VLC app or Google Play Store'),
            ),
          );
        }
      }
    }
  }

  void _playLibraryEntry(VlcMediaEntry entry) {
    _autoPlayNext = true;
    context.read<AppState>().setVlcMediaSource(entry.path);
    setState(() {
      _viewTab = _VlcViewTab.player;
      _controlsVisible = false;
    });
  }

  Future<void> _togglePlayPause() async {
    final controller = _controller;
    if (controller == null) return;
    _pausedByNav = false;
    if (controller.value.isPlaying) {
      await controller.pause();
      if (mounted) {
        setState(() => _controlsVisible = true);
      }
    } else {
      await controller.play();
      if (mounted) {
        setState(() => _controlsVisible = false);
      }
    }
  }

  Future<void> _seekRelative(int seconds) async {
    final controller = _controller;
    if (controller == null) return;
    final targetSeconds = (_position.inSeconds + seconds)
        .clamp(0, _duration.inSeconds > 0 ? _duration.inSeconds : 0);
    await controller.seekTo(Duration(seconds: targetSeconds));
  }

  Future<void> _toggleMute() async {
    final controller = _controller;
    if (controller == null) return;
    final nextMuted = !_isMuted;
    await controller.setVolume(nextMuted ? 0 : 100);
    if (mounted) {
      setState(() => _isMuted = nextMuted);
    }
  }

  String _formatDuration(Duration duration) {
    final minutes = duration.inMinutes.remainder(60).toString().padLeft(2, '0');
    final seconds = duration.inSeconds.remainder(60).toString().padLeft(2, '0');
    if (duration.inHours > 0) {
      return '${duration.inHours}:$minutes:$seconds';
    }
    return '$minutes:$seconds';
  }

  String _displayMediaTitle(String? source) {
    if (source == null || source.isEmpty) return 'VLC Media Player';
    final segments = source.split('/');
    return segments.isNotEmpty && segments.last.isNotEmpty
        ? segments.last
        : source;
  }

  bool get _activeIsAudio {
    final source = _activeSource ?? '';
    final dot = source.lastIndexOf('.');
    if (dot < 0) return false;
    return VlcLibraryService.isAudioExtension(source.substring(dot));
  }

  List<VlcMediaEntry> get _filteredItems {
    final items = _librarySnapshot?.items ?? const <VlcMediaEntry>[];
    switch (_driveFilter) {
      case _DriveFilter.all:
        return items;
      case _DriveFilter.externalOnly:
        return items.where((item) => item.isExternalDrive).toList();
      case _DriveFilter.internalOnly:
        return items.where((item) => !item.isExternalDrive).toList();
    }
  }

  Widget _buildHeader(BuildContext context, {bool insideStage = false}) {
    final externalCount = _librarySnapshot?.externalDrives.length ?? 0;
    final totalCount = _librarySnapshot?.items.length ?? 0;

    return Padding(
      padding: EdgeInsets.only(bottom: insideStage ? 0 : (widget.mini ? 6 : 10)),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(2),
            decoration: BoxDecoration(
              color: const Color(0xEB131923),
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: Colors.white12),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                _TabButton(
                  label: 'Player',
                  active: _viewTab == _VlcViewTab.player,
                  onTap: () => setState(() => _viewTab = _VlcViewTab.player),
                ),
                _TabButton(
                  label: totalCount > 0 ? 'Library ($totalCount)' : 'Library',
                  active: _viewTab == _VlcViewTab.library,
                  onTap: () => setState(() => _viewTab = _VlcViewTab.library),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              _pausedByNav
                  ? 'Paused for navigation'
                  : (externalCount > 0
                      ? '$externalCount USB/SD drive${externalCount > 1 ? 's' : ''}'
                      : _displayMediaTitle(_activeSource)),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: widget.mini ? 11 : 13,
                color: (_pausedByNav || externalCount > 0)
                    ? const Color(0xFFFDBA74)
                    : const Color(0xFFE2E8F0),
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
          if (!widget.mini)
            TextButton.icon(
              onPressed: () => _openVlcApp(context),
              icon: const Icon(Icons.open_in_new_rounded, size: 16),
              label: const Text('Open VLC'),
            ),
        ],
      ),
    );
  }

  Widget _buildLibraryView(BuildContext context) {
    final snapshot = _librarySnapshot;
    final externalDrives = snapshot?.externalDrives ?? const <StorageVolumeInfo>[];
    final items = _filteredItems;

    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              color: const Color(0xFF131923),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: Colors.white10),
            ),
            child: Row(
              children: [
                Icon(
                  Icons.usb_rounded,
                  size: 18,
                  color: externalDrives.isNotEmpty
                      ? const Color(0xFFF97316)
                      : const Color(0xFF64748B),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    externalDrives.isNotEmpty
                        ? externalDrives
                            .map((d) => '${d.label} (${d.itemCount})')
                            .join(' · ')
                        : 'No external USB/SD drive mounted in /storage',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 12,
                      color: Color(0xFFE2E8F0),
                    ),
                  ),
                ),
                if (snapshot != null && !snapshot.hasAllFilesAccess)
                  TextButton(
                    onPressed: () =>
                        _scanDeviceLibrary(requestAllFilesAccess: true),
                    style: TextButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      minimumSize: const Size(0, 32),
                    ),
                    child: const Text(
                      'Grant Drive Access',
                      style: TextStyle(fontSize: 11),
                    ),
                  ),
                IconButton(
                  onPressed: _isScanning
                      ? null
                      : () => _scanDeviceLibrary(requestAllFilesAccess: false),
                  icon: _isScanning
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.refresh_rounded, size: 18),
                  tooltip: 'Rescan external drives and library',
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              _FilterTab(
                label: 'All',
                selected: _driveFilter == _DriveFilter.all,
                onTap: () => setState(() => _driveFilter = _DriveFilter.all),
              ),
              const SizedBox(width: 6),
              _FilterTab(
                label: 'External Drive',
                selected: _driveFilter == _DriveFilter.externalOnly,
                onTap: () =>
                    setState(() => _driveFilter = _DriveFilter.externalOnly),
              ),
              const SizedBox(width: 6),
              _FilterTab(
                label: 'Internal',
                selected: _driveFilter == _DriveFilter.internalOnly,
                onTap: () =>
                    setState(() => _driveFilter = _DriveFilter.internalOnly),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Expanded(
            child: _isScanning && snapshot == null
                ? const Center(child: CircularProgressIndicator(strokeWidth: 2))
                : items.isEmpty
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(
                                Icons.folder_open_rounded,
                                size: 30,
                                color: Color(0xFF64748B),
                              ),
                              const SizedBox(height: 8),
                              Text(
                                _driveFilter == _DriveFilter.externalOnly
                                    ? 'Connect an external USB OTG or SD drive, then tap Rescan.'
                                    : 'No local video or audio files found.',
                                textAlign: TextAlign.center,
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFF94A3B8),
                                ),
                              ),
                            ],
                          ),
                        ),
                      )
                    : ListView.separated(
                        itemCount: items.length,
                        separatorBuilder: (_, __) => const Divider(
                          height: 1,
                          color: Color(0xFF1E293B),
                        ),
                        itemBuilder: (context, index) {
                          final item = items[index];
                          final isCurrent = _activeSource == item.path;
                          return ListTile(
                            dense: widget.mini,
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 2,
                            ),
                            selected: isCurrent,
                            selectedTileColor:
                                const Color(0xFFF97316).withValues(alpha: 0.12),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(8),
                            ),
                            leading: Icon(
                              item.isExternalDrive
                                  ? Icons.usb_rounded
                                  : (item.isAudio
                                      ? Icons.audiotrack_rounded
                                      : Icons.movie_rounded),
                              color: isCurrent
                                  ? const Color(0xFFF97316)
                                  : const Color(0xFF94A3B8),
                              size: 20,
                            ),
                            title: Text(
                              item.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: isCurrent
                                    ? FontWeight.w600
                                    : FontWeight.w500,
                                color: const Color(0xFFF8FAFC),
                              ),
                            ),
                            subtitle: Text(
                              '${item.volumeLabel} · ${item.folderName} · ${item.extension} · ${item.formattedSize}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 11,
                                color: Color(0xFF94A3B8),
                              ),
                            ),
                            trailing: Icon(
                              isCurrent
                                  ? Icons.equalizer_rounded
                                  : Icons.play_arrow_rounded,
                              color: isCurrent
                                  ? const Color(0xFFF97316)
                                  : const Color(0xFF64748B),
                              size: 20,
                            ),
                            onTap: () => _playLibraryEntry(item),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }

  Widget _buildErrorFallback(BuildContext context) {
    return Container(
      color: const Color(0xFF0F172A),
      padding: const EdgeInsets.all(16),
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(
              Icons.error_outline_rounded,
              color: Color(0xFFF59E0B),
              size: 36,
            ),
            const SizedBox(height: 10),
            Text(
              _errorMessage,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 13, color: Color(0xFFE2E8F0)),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              alignment: WrapAlignment.center,
              children: [
                ElevatedButton(
                  onPressed: () {
                    if (_activeSource != null) {
                      setState(() {
                        _initializeController(_activeSource!);
                      });
                    }
                  },
                  child: const Text('Retry'),
                ),
                OutlinedButton(
                  onPressed: () => setState(() => _viewTab = _VlcViewTab.library),
                  child: const Text('Open Library'),
                ),
                OutlinedButton.icon(
                  onPressed: () => _openVlcApp(context),
                  icon: const Icon(Icons.open_in_new_rounded, size: 16),
                  label: const Text('Open VLC App'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if ((_hasError || _controller == null) &&
        _viewTab == _VlcViewTab.player) {
      return _buildErrorFallback(context);
    }

    final totalMs = _duration.inMilliseconds.toDouble();
    final currentMs = _position.inMilliseconds
        .toDouble()
        .clamp(0.0, totalMs > 0 ? totalMs : 1.0);

    final bool inLibrary = _viewTab == _VlcViewTab.library;

    return Container(
      color: inLibrary ? const Color(0xFF0B0F17) : Colors.black,
      padding: inLibrary ? EdgeInsets.all(widget.mini ? 10 : 18) : EdgeInsets.zero,
      child: Column(
        children: [
          if (inLibrary) ...[
            _buildHeader(context, insideStage: false),
            _buildLibraryView(context),
          ] else
            Expanded(
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () {
                  if (!_controlsVisible) {
                    setState(() => _controlsVisible = true);
                  }
                },
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    Center(
                      child: AspectRatio(
                        aspectRatio: 16 / 9,
                        child: AbsorbPointer(
                          child: _controller != null
                              ? VlcPlayer(
                                  controller: _controller!,
                                  aspectRatio: 16 / 9,
                                  placeholder: const Center(
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                    ),
                                  ),
                                )
                              : const SizedBox.shrink(),
                        ),
                      ),
                    ),
                    if (_activeIsAudio)
                      Container(
                        color: const Color(0xFF131923),
                        alignment: Alignment.center,
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(
                              Icons.music_note_rounded,
                              size: 36,
                              color: Color(0xFFF97316),
                            ),
                            const SizedBox(height: 6),
                            Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                              ),
                              child: Text(
                                _displayMediaTitle(_activeSource),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: Color(0xFFF8FAFC),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    if (_pausedByNav && !_controlsVisible)
                      Positioned(
                        top: 10,
                        left: 0,
                        right: 0,
                        child: Center(
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: Colors.black87,
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(
                                color: const Color(0x66FBBF24),
                              ),
                            ),
                            child: const Text(
                              'Paused for navigation',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w500,
                                color: Color(0xFFFCD34D),
                              ),
                            ),
                          ),
                        ),
                      ),
                    if (_controlsVisible) ...[
                      Positioned(
                        top: 0,
                        left: 0,
                        right: 0,
                        child: GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTap: () {},
                          child: Container(
                            padding: EdgeInsets.fromLTRB(
                              widget.mini ? 10 : 16,
                              widget.mini ? 8 : 14,
                              widget.mini ? 10 : 16,
                              widget.mini ? 18 : 26,
                            ),
                            decoration: const BoxDecoration(
                              gradient: LinearGradient(
                                begin: Alignment.topCenter,
                                end: Alignment.bottomCenter,
                                colors: [
                                  Color(0xD9000000),
                                  Color(0x88000000),
                                  Colors.transparent,
                                ],
                              ),
                            ),
                            child: _buildHeader(context, insideStage: true),
                          ),
                        ),
                      ),
                      Positioned(
                        bottom: 0,
                        left: 0,
                        right: 0,
                        child: GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTap: () {},
                          child: Container(
                            padding: EdgeInsets.fromLTRB(
                              widget.mini ? 10 : 16,
                              widget.mini ? 18 : 26,
                              widget.mini ? 10 : 16,
                              widget.mini ? 8 : 14,
                            ),
                            decoration: const BoxDecoration(
                              gradient: LinearGradient(
                                begin: Alignment.bottomCenter,
                                end: Alignment.topCenter,
                                colors: [
                                  Color(0xE6000000),
                                  Color(0x99000000),
                                  Colors.transparent,
                                ],
                              ),
                            ),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                SliderTheme(
                                  data: SliderTheme.of(context).copyWith(
                                    trackHeight: 3,
                                    thumbShape: const RoundSliderThumbShape(
                                      enabledThumbRadius: 6,
                                    ),
                                    overlayShape: const RoundSliderOverlayShape(
                                      overlayRadius: 12,
                                    ),
                                  ),
                                  child: Slider(
                                    value: totalMs > 0 ? currentMs : 0.0,
                                    min: 0.0,
                                    max: totalMs > 0 ? totalMs : 1.0,
                                    activeColor: const Color(0xFFF97316),
                                    inactiveColor: const Color(0x4DFFFFFF),
                                    onChanged: totalMs > 0
                                        ? (val) {
                                            _controller?.seekTo(
                                              Duration(
                                                milliseconds: val.toInt(),
                                              ),
                                            );
                                          }
                                        : null,
                                  ),
                                ),
                                Row(
                                  mainAxisAlignment:
                                      MainAxisAlignment.spaceBetween,
                                  children: [
                                    Text(
                                      _formatDuration(_position),
                                      style: const TextStyle(
                                        fontSize: 11,
                                        color: Color(0xFFCBD5E1),
                                      ),
                                    ),
                                    Expanded(
                                      child: Text(
                                        _pausedByNav
                                            ? 'Paused for navigation'
                                            : _displayMediaTitle(_activeSource),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        textAlign: TextAlign.center,
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: _pausedByNav
                                              ? FontWeight.w600
                                              : FontWeight.w400,
                                          color: _pausedByNav
                                              ? const Color(0xFFFCD34D)
                                              : const Color(0xFFE2E8F0),
                                        ),
                                      ),
                                    ),
                                    Text(
                                      _formatDuration(_duration),
                                      style: const TextStyle(
                                        fontSize: 11,
                                        color: Color(0xFFCBD5E1),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 2),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    IconButton(
                                      icon: const Icon(Icons.replay_10_rounded),
                                      iconSize: widget.mini ? 22 : 28,
                                      color: Colors.white,
                                      tooltip: 'Rewind 10 seconds',
                                      onPressed: () => _seekRelative(-10),
                                    ),
                                    const SizedBox(width: 8),
                                    IconButton.filled(
                                      icon: Icon(
                                        _isPlaying
                                            ? Icons.pause_rounded
                                            : Icons.play_arrow_rounded,
                                      ),
                                      iconSize: widget.mini ? 24 : 32,
                                      style: IconButton.styleFrom(
                                        backgroundColor:
                                            const Color(0xFFF97316),
                                        foregroundColor:
                                            const Color(0xFF0B0F17),
                                      ),
                                      tooltip: _isPlaying ? 'Pause' : 'Play',
                                      onPressed: _togglePlayPause,
                                    ),
                                    const SizedBox(width: 8),
                                    IconButton(
                                      icon: const Icon(Icons.forward_10_rounded),
                                      iconSize: widget.mini ? 22 : 28,
                                      color: Colors.white,
                                      tooltip: 'Forward 10 seconds',
                                      onPressed: () => _seekRelative(10),
                                    ),
                                    const SizedBox(width: 8),
                                    IconButton(
                                      icon: Icon(
                                        _isMuted
                                            ? Icons.volume_off_rounded
                                            : Icons.volume_up_rounded,
                                      ),
                                      iconSize: widget.mini ? 20 : 24,
                                      color: Colors.white,
                                      tooltip: _isMuted ? 'Unmute' : 'Mute',
                                      onPressed: _toggleMute,
                                    ),
                                    const SizedBox(width: 4),
                                    IconButton(
                                      icon: const Icon(
                                        Icons.visibility_off_rounded,
                                      ),
                                      iconSize: widget.mini ? 20 : 24,
                                      color: Colors.white,
                                      tooltip: 'Hide controls',
                                      onPressed: () => setState(
                                        () => _controlsVisible = false,
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _TabButton extends StatelessWidget {
  const _TabButton({
    required this.label,
    required this.active,
    required this.onTap,
  });

  final String label;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: active ? const Color(0xFFF97316) : Colors.transparent,
          borderRadius: BorderRadius.circular(6),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w600,
            color: active ? const Color(0xFF0B0F17) : const Color(0xFFCBD5E1),
          ),
        ),
      ),
    );
  }
}

class _FilterTab extends StatelessWidget {
  const _FilterTab({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: selected
              ? const Color(0xFFF97316).withValues(alpha: 0.16)
              : const Color(0xFF131923),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: selected
                ? const Color(0xFFF97316).withValues(alpha: 0.45)
                : Colors.white10,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w500,
            color: selected ? const Color(0xFFFDBA74) : const Color(0xFF94A3B8),
          ),
        ),
      ),
    );
  }
}

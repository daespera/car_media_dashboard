import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:youtube_player_flutter/youtube_player_flutter.dart';
import '../app_state.dart';
import '../services/youtube_service.dart';

class YoutubeWidget extends StatefulWidget {
  const YoutubeWidget({
    super.key,
    required this.mini,
  });

  final bool mini;

  @override
  State<YoutubeWidget> createState() => _YoutubeWidgetState();
}

class _YoutubeWidgetState extends State<YoutubeWidget> {
  final TextEditingController _queryController = TextEditingController();
  final TextEditingController _apiKeyController = TextEditingController();

  YoutubePlayerController? _controller;
  String _activeVideoId = '';
  bool _isPlaying = false;
  bool _isMuted = false;
  bool _pausedByNav = false;
  bool _isSearching = false;
  bool _showKeyBar = false;
  bool _searchViewOpen = false;
  List<YouTubeVideoSummary> _queue = List.of(YouTubeService.starterVideos);

  @override
  void initState() {
    super.initState();
    final appState = context.read<AppState>();
    _activeVideoId = appState.youtubeVideoId;
    _apiKeyController.text = appState.youtubeApiKey;
    _initPlayer(_activeVideoId);
  }

  void _initPlayer(String videoId) {
    _controller?.removeListener(_onPlayerUpdate);
    _controller?.dispose();

    final controller = YoutubePlayerController(
      initialVideoId: videoId,
      flags: const YoutubePlayerFlags(
        autoPlay: false,
        mute: false,
        enableCaption: false,
        controlsVisibleAtStart: true,
      ),
    )..addListener(_onPlayerUpdate);

    _controller = controller;
  }

  void _onPlayerUpdate() {
    final controller = _controller;
    if (controller == null || !mounted) return;
    final playing = controller.value.isPlaying;
    if (playing != _isPlaying) {
      setState(() => _isPlaying = playing);
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final appState = context.watch<AppState>();

    if (appState.youtubeVideoId != _activeVideoId) {
      _activeVideoId = appState.youtubeVideoId;
      _pausedByNav = false;
      _controller?.load(_activeVideoId);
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

  @override
  void dispose() {
    _queryController.dispose();
    _apiKeyController.dispose();
    _controller?.removeListener(_onPlayerUpdate);
    _controller?.dispose();
    super.dispose();
  }

  YouTubeVideoSummary get _activeSummary {
    for (final item in _queue) {
      if (item.videoId == _activeVideoId) return item;
    }
    return YouTubeVideoSummary(
      videoId: _activeVideoId,
      title: 'YouTube Video ($_activeVideoId)',
      channel: 'YouTube',
      durationLabel: 'Stream',
    );
  }

  void _selectVideo(YouTubeVideoSummary item) {
    _pausedByNav = false;
    setState(() {
      _searchViewOpen = false;
      if (!_queue.any((v) => v.videoId == item.videoId)) {
        _queue = [item, ..._queue];
      }
      _activeVideoId = item.videoId;
    });
    context.read<AppState>().setYoutubeVideoId(item.videoId);
    _controller?.load(item.videoId);
  }

  Future<void> _submitQueryOrUrl() async {
    final raw = _queryController.text.trim();
    if (raw.isEmpty) {
      setState(() => _searchViewOpen = true);
      return;
    }

    final parsedId = YouTubeService.extractVideoId(raw);
    if (parsedId != null) {
      _selectVideo(
        YouTubeVideoSummary(
          videoId: parsedId,
          title: 'YouTube Video ($parsedId)',
          channel: 'Direct Link',
          durationLabel: 'Video',
        ),
      );
      _queryController.clear();
      return;
    }

    final appState = context.read<AppState>();
    setState(() {
      _searchViewOpen = true;
      _isSearching = true;
    });
    final results = await YouTubeService.searchVideos(
      query: raw,
      apiKey: appState.youtubeApiKey,
    );
    if (!mounted) return;
    setState(() => _isSearching = false);

    if (results.isEmpty) {
      _showSnackBar('No YouTube results found for "$raw"');
      return;
    }

    setState(() {
      _queue = results;
    });
  }

  void _togglePlayPause() {
    final controller = _controller;
    if (controller == null) return;
    _pausedByNav = false;
    if (controller.value.isPlaying) {
      controller.pause();
    } else {
      controller.play();
    }
  }

  void _toggleMute() {
    final controller = _controller;
    if (controller == null) return;
    setState(() => _isMuted = !_isMuted);
    if (_isMuted) {
      controller.mute();
    } else {
      controller.unMute();
    }
  }

  void _stepVideo(int direction) {
    if (_queue.isEmpty) return;
    final idx = _queue.indexWhere((v) => v.videoId == _activeVideoId);
    final safeIdx = idx < 0 ? 0 : idx;
    final nextIdx = (safeIdx + direction + _queue.length) % _queue.length;
    _selectVideo(_queue[nextIdx]);
  }

  Future<void> _openYoutubeApp() async {
    final appUri = Uri.parse('youtube://watch?v=$_activeVideoId');
    final webUri = Uri.parse('https://www.youtube.com/watch?v=$_activeVideoId');
    try {
      final launched = await launchUrl(
        appUri,
        mode: LaunchMode.externalApplication,
      );
      if (!launched) {
        await launchUrl(webUri, mode: LaunchMode.externalApplication);
      }
    } catch (_) {
      try {
        await launchUrl(webUri, mode: LaunchMode.externalApplication);
      } catch (_) {
        _showSnackBar('Could not launch YouTube app');
      }
    }
  }

  Future<void> _showYoutubeKeyGuide() async {
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        backgroundColor: const Color(0xFF131923),
        title: const Text(
          'How to get a YouTube Data API v3 Key',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
        content: const Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '1. Open Google Cloud Console and select your project.',
              style: TextStyle(fontSize: 13, color: Color(0xFFCBD5E1), height: 1.4),
            ),
            SizedBox(height: 8),
            Text(
              '2. Go to APIs & Services > Library and enable "YouTube Data API v3".',
              style: TextStyle(fontSize: 13, color: Color(0xFFCBD5E1), height: 1.4),
            ),
            SizedBox(height: 8),
            Text(
              '3. Create or copy an API Key under Credentials and paste it here for optional quota-backed API search. Built-in YouTube search works without a key.',
              style: TextStyle(fontSize: 13, color: Color(0xFFCBD5E1), height: 1.4),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () async {
              Navigator.of(dialogContext).pop();
              await launchUrl(
                Uri.parse(
                  'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
                ),
                mode: LaunchMode.externalApplication,
              );
            },
            child: const Text('Open Cloud Console'),
          ),
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  void _showSnackBar(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message),
          behavior: SnackBarBehavior.floating,
          duration: const Duration(seconds: 2),
        ),
      );
  }

  @override
  Widget build(BuildContext context) {
    final appState = context.watch<AppState>();
    final active = _activeSummary;
    final pausedForNav = _pausedByNav || appState.isNavigationSpeaking;

    return Container(
      color: const Color(0xFF0B0F17),
      child: Column(
        children: [
          Container(
            height: widget.mini ? 40 : 48,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            color: const Color(0xFF131923),
            child: Row(
              children: [
                const Icon(
                  Icons.smart_display_rounded,
                  color: Color(0xFFFF0033),
                  size: 18,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    pausedForNav
                        ? 'Paused for navigation · ${active.title}'
                        : active.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: pausedForNav
                          ? const Color(0xFFFCD34D)
                          : const Color(0xFFF1F5F9),
                    ),
                  ),
                ),
                IconButton(
                  icon: Icon(
                    _searchViewOpen
                        ? Icons.close_rounded
                        : Icons.search_rounded,
                    size: 18,
                    color: _searchViewOpen
                        ? const Color(0xFFFF0033)
                        : const Color(0xFFE2E8F0),
                  ),
                  tooltip: _searchViewOpen ? 'Back to player' : 'Search YouTube',
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(
                    minWidth: 32,
                    minHeight: 32,
                  ),
                  onPressed: () =>
                      setState(() => _searchViewOpen = !_searchViewOpen),
                ),
                IconButton(
                  icon: Icon(
                    _showKeyBar ? Icons.close_rounded : Icons.key_rounded,
                    size: 17,
                    color: const Color(0xFF94A3B8),
                  ),
                  tooltip: 'Optional YouTube Data API v3 Key',
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
                  onPressed: () => setState(() => _showKeyBar = !_showKeyBar),
                ),
                IconButton(
                  icon: const Icon(
                    Icons.info_outline_rounded,
                    size: 17,
                    color: Color(0xFF94A3B8),
                  ),
                  tooltip: 'How to get a YouTube Data API v3 Key',
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
                  onPressed: _showYoutubeKeyGuide,
                ),
                TextButton(
                  onPressed: _openYoutubeApp,
                  style: TextButton.styleFrom(
                    foregroundColor: const Color(0xFFFF4D6D),
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    minimumSize: const Size(0, 32),
                  ),
                  child: const Text(
                    'Open YT',
                    style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                  ),
                ),
              ],
            ),
          ),
          if (_showKeyBar)
            Container(
              padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
              color: const Color(0xFF0F151F),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _apiKeyController,
                      obscureText: true,
                      style: const TextStyle(fontSize: 12),
                      decoration: const InputDecoration(
                        isDense: true,
                        hintText: 'Optional YouTube Data API v3 Key',
                        border: OutlineInputBorder(),
                        contentPadding: EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 8,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    onPressed: () async {
                      await appState.setYoutubeApiKey(_apiKeyController.text);
                      if (!mounted) return;
                      setState(() => _showKeyBar = false);
                      _showSnackBar('YouTube API key saved');
                    },
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFFFF0033),
                      foregroundColor: Colors.white,
                      minimumSize: const Size(0, 36),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                    ),
                    child: const Text('Save', style: TextStyle(fontSize: 12)),
                  ),
                ],
              ),
            ),
          if (!widget.mini || _searchViewOpen)
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 6),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _queryController,
                      onSubmitted: (_) => _submitQueryOrUrl(),
                      style: const TextStyle(fontSize: 13),
                      decoration: InputDecoration(
                        isDense: true,
                        hintText: 'Search YouTube videos...',
                        filled: true,
                        fillColor: const Color(0xFF131923),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 10,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton.icon(
                    onPressed: _isSearching ? null : _submitQueryOrUrl,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFFFF0033),
                      foregroundColor: Colors.white,
                      minimumSize: const Size(44, 40),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                    ),
                    icon: _isSearching
                        ? const SizedBox(
                            width: 14,
                            height: 14,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Icon(Icons.search_rounded, size: 17),
                    label: Text(
                      _isSearching ? 'Searching' : 'Search',
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),
                ],
              ),
            ),
          Expanded(
            child: Stack(
              children: [
                Visibility(
                  visible: !_searchViewOpen,
                  maintainState: true,
                  child: Column(
                    children: [
                      Expanded(
                        child: Center(
                          child: AspectRatio(
                            aspectRatio: 16 / 9,
                            child: _controller != null
                                ? YoutubePlayer(
                                    controller: _controller!,
                                    showVideoProgressIndicator: true,
                                    progressIndicatorColor:
                                        const Color(0xFFFF0033),
                                  )
                                : const Center(
                                    child: CircularProgressIndicator(
                                      color: Color(0xFFFF0033),
                                    ),
                                  ),
                          ),
                        ),
                      ),
                      Container(
                        height: widget.mini ? 48 : 54,
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        color: const Color(0xFF131923),
                        child: Row(
                          children: [
                            IconButton(
                              icon: const Icon(Icons.skip_previous_rounded),
                              iconSize: 22,
                              color: const Color(0xFFE2E8F0),
                              tooltip: 'Previous video',
                              onPressed: () => _stepVideo(-1),
                            ),
                            IconButton(
                              icon: Icon(
                                _isPlaying
                                    ? Icons.pause_circle_filled_rounded
                                    : Icons.play_circle_filled_rounded,
                              ),
                              iconSize: 32,
                              color: const Color(0xFFFF0033),
                              tooltip: _isPlaying ? 'Pause' : 'Play',
                              onPressed: _togglePlayPause,
                            ),
                            IconButton(
                              icon: const Icon(Icons.skip_next_rounded),
                              iconSize: 22,
                              color: const Color(0xFFE2E8F0),
                              tooltip: 'Next video',
                              onPressed: () => _stepVideo(1),
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                '${active.channel} · ${active.durationLabel}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 11,
                                  color: Color(0xFF94A3B8),
                                ),
                              ),
                            ),
                            IconButton(
                              icon: Icon(
                                _isMuted
                                    ? Icons.volume_off_rounded
                                    : Icons.volume_up_rounded,
                              ),
                              iconSize: 20,
                              color: const Color(0xFFCBD5E1),
                              tooltip: _isMuted ? 'Unmute' : 'Mute',
                              onPressed: _toggleMute,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                if (_searchViewOpen)
                  Container(
                    color: const Color(0xFF0B0F17),
                    child: _isSearching
                        ? const Center(
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                CircularProgressIndicator(
                                  color: Color(0xFFFF0033),
                                ),
                                SizedBox(height: 12),
                                Text(
                                  'Searching YouTube...',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: Color(0xFFCBD5E1),
                                  ),
                                ),
                              ],
                            ),
                          )
                        : ListView.separated(
                            padding: const EdgeInsets.symmetric(vertical: 6),
                            itemCount: _queue.length,
                            separatorBuilder: (_, __) => const Divider(
                              height: 1,
                              color: Color(0xFF1E293B),
                            ),
                            itemBuilder: (context, index) {
                              final item = _queue[index];
                              final isSelected = item.videoId == _activeVideoId;
                              return ListTile(
                                dense: true,
                                selected: isSelected,
                                selectedTileColor: const Color(0x1AFF0033),
                                leading: Icon(
                                  isSelected
                                      ? Icons.play_arrow_rounded
                                      : Icons.smart_display_outlined,
                                  color: isSelected
                                      ? const Color(0xFFFF4D6D)
                                      : const Color(0xFF94A3B8),
                                ),
                                title: Text(
                                  item.title,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 13,
                                    fontWeight: isSelected
                                        ? FontWeight.w600
                                        : FontWeight.w500,
                                    color: const Color(0xFFF1F5F9),
                                  ),
                                ),
                                subtitle: Text(
                                  '${item.channel} · ${item.durationLabel}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 11,
                                    color: Color(0xFF94A3B8),
                                  ),
                                ),
                                onTap: () => _selectVideo(item),
                              );
                            },
                          ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

import 'dart:convert';
import 'package:http/http.dart' as http;

class YouTubeVideoSummary {
  const YouTubeVideoSummary({
    required this.videoId,
    required this.title,
    required this.channel,
    required this.durationLabel,
  });

  final String videoId;
  final String title;
  final String channel;
  final String durationLabel;
}

class YouTubeService {
  static const List<YouTubeVideoSummary> starterVideos = [
    YouTubeVideoSummary(
      videoId: 'jfKfPfyJRdk',
      title: 'Lofi Hip Hop Radio — Beats to Drive & Relax',
      channel: 'Lofi Girl',
      durationLabel: 'Live',
    ),
    YouTubeVideoSummary(
      videoId: 'LXb3EKWsInQ',
      title: 'Costa Rica in 4K 60fps HDR',
      channel: 'Jacob + Katie Schwarz',
      durationLabel: '05:13',
    ),
    YouTubeVideoSummary(
      videoId: 'aqz-KE-bpKQ',
      title: 'Big Buck Bunny 60fps 4K',
      channel: 'Blender Foundation',
      durationLabel: '10:34',
    ),
    YouTubeVideoSummary(
      videoId: 'M7lc1UVf-VE',
      title: 'YouTube Player API Overview',
      channel: 'Google for Developers',
      durationLabel: '22:18',
    ),
  ];

  /// Extracts an 11-character YouTube video ID from common YouTube URLs or a raw ID.
  static String? extractVideoId(String rawInput) {
    final trimmed = rawInput.trim();
    if (trimmed.isEmpty) return null;

    final rawIdRegex = RegExp(r'^[A-Za-z0-9_-]{11}$');
    if (rawIdRegex.hasMatch(trimmed)) {
      return trimmed;
    }

    final uri = Uri.tryParse(trimmed);
    if (uri == null) return null;

    final host = uri.host.toLowerCase();
    if (host.contains('youtu.be') && uri.pathSegments.isNotEmpty) {
      final candidate = uri.pathSegments.first;
      if (rawIdRegex.hasMatch(candidate)) return candidate;
    }

    if (host.contains('youtube.com') || host.contains('youtube-nocookie.com')) {
      final vParam = uri.queryParameters['v'];
      if (vParam != null && rawIdRegex.hasMatch(vParam)) {
        return vParam;
      }

      if (uri.pathSegments.length >= 2) {
        final section = uri.pathSegments[0];
        final candidate = uri.pathSegments[1];
        if ((section == 'embed' || section == 'shorts' || section == 'live') &&
            rawIdRegex.hasMatch(candidate)) {
          return candidate;
        }
      }
    }

    return null;
  }

  /// Searches YouTube using YouTube Data API v3 when a key is provided, or
  /// falls back to YouTube web search results with no API key required.
  static Future<List<YouTubeVideoSummary>> searchVideos({
    required String query,
    String apiKey = '',
  }) async {
    final trimmedQuery = query.trim();
    if (trimmedQuery.isEmpty) return const [];

    final trimmedKey = apiKey.trim();
    if (trimmedKey.isNotEmpty) {
      try {
        final uri = Uri.https('www.googleapis.com', '/youtube/v3/search', {
          'part': 'snippet',
          'type': 'video',
          'maxResults': '10',
          'videoEmbeddable': 'true',
          'q': trimmedQuery,
          'key': trimmedKey,
        });

        final response = await http.get(uri);
        if (response.statusCode == 200) {
          final decoded = jsonDecode(response.body) as Map<String, dynamic>;
          final items = decoded['items'] as List<dynamic>? ?? const [];

          final results = <YouTubeVideoSummary>[];
          for (final raw in items) {
            final item = raw as Map<String, dynamic>;
            final idMap = item['id'] as Map<String, dynamic>?;
            final snippet = item['snippet'] as Map<String, dynamic>?;
            final videoId = idMap?['videoId'] as String?;
            if (videoId == null || videoId.isEmpty) continue;

            results.add(
              YouTubeVideoSummary(
                videoId: videoId,
                title: (snippet?['title'] as String?) ?? 'YouTube Video',
                channel: (snippet?['channelTitle'] as String?) ?? 'YouTube',
                durationLabel: 'Video',
              ),
            );
          }
          if (results.isNotEmpty) return results;
        }
      } catch (_) {
        // Fall back to direct YouTube web search below
      }
    }

    return _searchYouTubeHtml(trimmedQuery);
  }

  static Future<List<YouTubeVideoSummary>> _searchYouTubeHtml(
    String query,
  ) async {
    try {
      final uri = Uri.https('www.youtube.com', '/results', {
        'search_query': query,
        'hl': 'en',
        'gl': 'US',
      });
      final response = await http.get(uri, headers: {
        'User-Agent':
            'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      });
      if (response.statusCode != 200) return const [];

      final html = response.body;
      final markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
      String? jsonText;

      for (final marker in markers) {
        final idx = html.indexOf(marker);
        if (idx != -1) {
          final braceStart = html.indexOf('{', idx + marker.length);
          if (braceStart != -1) {
            jsonText = _extractBalancedJson(html, braceStart);
            if (jsonText != null) break;
          }
        }
      }
      if (jsonText == null) return const [];

      final decoded = jsonDecode(jsonText);
      final results = <YouTubeVideoSummary>[];
      final seen = <String>{};
      _collectVideoRenderers(decoded, seen, results, 12);
      return results;
    } catch (_) {
      return const [];
    }
  }

  static String? _extractBalancedJson(String source, int startIndex) {
    int depth = 0;
    bool inString = false;
    bool escaped = false;

    for (int i = startIndex; i < source.length; i++) {
      final unit = source.codeUnitAt(i);
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (unit == 92) {
          escaped = true;
        } else if (unit == 34) {
          inString = false;
        }
        continue;
      }

      if (unit == 34) {
        inString = true;
      } else if (unit == 123) {
        depth++;
      } else if (unit == 125) {
        depth--;
        if (depth == 0) {
          return source.substring(startIndex, i + 1);
        }
      }
    }
    return null;
  }

  static String _readRunsText(dynamic node) {
    if (node is! Map<String, dynamic>) return '';
    final simple = node['simpleText'];
    if (simple is String) return simple;
    final runs = node['runs'];
    if (runs is List) {
      return runs
          .whereType<Map<String, dynamic>>()
          .map((r) => r['text'])
          .whereType<String>()
          .join()
          .trim();
    }
    return '';
  }

  static void _collectVideoRenderers(
    dynamic node,
    Set<String> seen,
    List<YouTubeVideoSummary> results,
    int limit,
  ) {
    if (results.length >= limit || node == null) return;

    if (node is List) {
      for (final item in node) {
        if (results.length >= limit) break;
        _collectVideoRenderers(item, seen, results, limit);
      }
      return;
    }

    if (node is Map<String, dynamic>) {
      final vr = node['videoRenderer'];
      if (vr is Map<String, dynamic>) {
        final videoId = vr['videoId'];
        if (videoId is String && videoId.isNotEmpty && !seen.contains(videoId)) {
          final title = _readRunsText(vr['title']);
          if (title.isNotEmpty) {
            seen.add(videoId);
            final channel = _readRunsText(vr['ownerText']).isNotEmpty
                ? _readRunsText(vr['ownerText'])
                : (_readRunsText(vr['longBylineText']).isNotEmpty
                    ? _readRunsText(vr['longBylineText'])
                    : 'YouTube');
            final duration = _readRunsText(vr['lengthText']).isNotEmpty
                ? _readRunsText(vr['lengthText'])
                : 'Live';
            results.add(
              YouTubeVideoSummary(
                videoId: videoId,
                title: title,
                channel: channel,
                durationLabel: duration,
              ),
            );
          }
        }
      }

      for (final value in node.values) {
        if (results.length >= limit) break;
        if (value is Map || value is List) {
          _collectVideoRenderers(value, seen, results, limit);
        }
      }
    }
  }
}

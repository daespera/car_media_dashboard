import 'dart:convert';
import 'dart:math';
import 'package:crypto/crypto.dart';
import 'package:http/http.dart' as http;

class SpotifyTrackSummary {
  const SpotifyTrackSummary({
    required this.id,
    required this.title,
    required this.artist,
    required this.uri,
  });

  final String id;
  final String title;
  final String artist;
  final String uri;
}

class SpotifyAuthService {
  static const String redirectUri = 'navmedia://callback';
  static const List<String> scopes = [
    'user-read-private',
    'user-read-email',
    'user-read-playback-state',
    'user-modify-playback-state',
    'user-library-read',
  ];

  static String generateCodeVerifier() {
    const chars =
        'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
    final random = Random.secure();
    return List.generate(64, (_) => chars[random.nextInt(chars.length)]).join();
  }

  static String createCodeChallenge(String verifier) {
    final digest = sha256.convert(utf8.encode(verifier));
    return base64UrlEncode(digest.bytes).replaceAll('=', '');
  }

  static Uri buildAuthorizationUri({
    required String clientId,
    required String codeChallenge,
  }) {
    return Uri.https('accounts.spotify.com', '/authorize', {
      'client_id': clientId,
      'response_type': 'code',
      'redirect_uri': redirectUri,
      'code_challenge_method': 'S256',
      'code_challenge': codeChallenge,
      'scope': scopes.join(' '),
    });
  }

  static Future<String?> exchangeCodeForToken({
    required String clientId,
    required String code,
    required String codeVerifier,
  }) async {
    final response = await http.post(
      Uri.https('accounts.spotify.com', '/api/token'),
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: {
        'client_id': clientId,
        'grant_type': 'authorization_code',
        'code': code,
        'redirect_uri': redirectUri,
        'code_verifier': codeVerifier,
      },
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final jsonMap = jsonDecode(response.body) as Map<String, dynamic>;
      return jsonMap['access_token'] as String?;
    }
    return null;
  }

  static Future<String?> fetchProfileDisplayName(String accessToken) async {
    final response = await http.get(
      Uri.https('api.spotify.com', '/v1/me'),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final data = jsonDecode(response.body) as Map<String, dynamic>;
      return (data['display_name'] as String?) ??
          (data['id'] as String?) ??
          'Spotify Listener';
    }
    return null;
  }

  static Future<List<SpotifyTrackSummary>> fetchSavedTracks(
    String accessToken,
  ) async {
    final response = await http.get(
      Uri.https('api.spotify.com', '/v1/me/tracks', {'limit': '8'}),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      return const [];
    }
    final data = jsonDecode(response.body) as Map<String, dynamic>;
    final items = (data['items'] as List<dynamic>?) ?? const [];
    return items.map((raw) {
      final track = (raw as Map<String, dynamic>)['track'] as Map<String, dynamic>;
      final artists = (track['artists'] as List<dynamic>?) ?? const [];
      final artistName = artists.isNotEmpty
          ? ((artists.first as Map<String, dynamic>)['name'] as String? ?? 'Artist')
          : 'Artist';
      return SpotifyTrackSummary(
        id: track['id'] as String? ?? '',
        title: track['name'] as String? ?? 'Unknown Track',
        artist: artistName,
        uri: track['uri'] as String? ?? '',
      );
    }).toList();
  }

  static Future<bool> sendPlayerCommand({
    required String accessToken,
    required String method,
    required String endpoint,
    Map<String, dynamic>? body,
  }) async {
    final uri = Uri.https('api.spotify.com', '/v1/me/player/$endpoint');
    final headers = <String, String>{
      'Authorization': 'Bearer $accessToken',
      if (body != null) 'Content-Type': 'application/json',
    };
    final http.Response response;
    if (method == 'PUT') {
      response = await http.put(
        uri,
        headers: headers,
        body: body != null ? jsonEncode(body) : null,
      );
    } else {
      response = await http.post(uri, headers: headers);
    }
    return response.statusCode >= 200 && response.statusCode < 300;
  }
}

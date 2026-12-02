import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class ApiKeyManager {
  static const _storage = FlutterSecureStorage();

  static const _mapsKey = 'google_maps_api_key';
  static const _vlcMediaSourceKey = 'default_vlc_url';
  static const _vlcDeepLinkKey = 'vlc_deep_link';
  static const _spotifyClientIdKey = 'spotify_client_id';
  static const _spotifyTokenKey = 'spotify_access_token';
  static const _spotifyDisplayNameKey = 'spotify_display_name';
  static const _youtubeApiKey = 'youtube_data_api_key';
  static const _youtubeVideoIdKey = 'youtube_last_video_id';

  static const String defaultSampleVlcMedia =
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
  static const String defaultVlcDeepLink = 'vlc://';
  static const String defaultSpotifyRedirectUri = 'navmedia://callback';
  static const String defaultYoutubeVideoId = 'jfKfPfyJRdk';

  static Future<void> saveMapsKey(String key) {
    return _storage.write(key: _mapsKey, value: key);
  }

  static Future<String?> getMapsKey() {
    return _storage.read(key: _mapsKey);
  }

  static Future<void> saveVlcUrl(String source) {
    return _storage.write(key: _vlcMediaSourceKey, value: source);
  }

  static Future<String?> getVlcUrl() {
    return _storage.read(key: _vlcMediaSourceKey);
  }

  static Future<void> saveVlcDeepLink(String scheme) {
    return _storage.write(key: _vlcDeepLinkKey, value: scheme);
  }

  static Future<String?> getVlcDeepLink() {
    return _storage.read(key: _vlcDeepLinkKey);
  }

  static Future<void> saveSpotifySession({
    required String clientId,
    required String accessToken,
    required String displayName,
  }) async {
    await _storage.write(key: _spotifyClientIdKey, value: clientId);
    await _storage.write(key: _spotifyTokenKey, value: accessToken);
    await _storage.write(key: _spotifyDisplayNameKey, value: displayName);
  }

  static Future<void> clearSpotifySession() async {
    await _storage.delete(key: _spotifyTokenKey);
    await _storage.delete(key: _spotifyDisplayNameKey);
  }

  static Future<String?> getSpotifyClientId() =>
      _storage.read(key: _spotifyClientIdKey);

  static Future<String?> getSpotifyAccessToken() =>
      _storage.read(key: _spotifyTokenKey);

  static Future<String?> getSpotifyDisplayName() =>
      _storage.read(key: _spotifyDisplayNameKey);

  static Future<void> saveYoutubeApiKey(String key) {
    return _storage.write(key: _youtubeApiKey, value: key);
  }

  static Future<String?> getYoutubeApiKey() => _storage.read(key: _youtubeApiKey);

  static Future<void> saveYoutubeVideoId(String videoId) {
    return _storage.write(key: _youtubeVideoIdKey, value: videoId);
  }

  static Future<String?> getYoutubeVideoId() =>
      _storage.read(key: _youtubeVideoIdKey);

  static Future<void> clearWorkbenchSettings() async {
    await _storage.delete(key: _mapsKey);
    await _storage.delete(key: _vlcMediaSourceKey);
    await _storage.delete(key: _vlcDeepLinkKey);
  }

  static Future<void> clearAll() => _storage.deleteAll();
}

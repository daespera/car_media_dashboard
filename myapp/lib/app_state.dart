import 'package:flutter/foundation.dart';
import '../services/api_key_manager.dart';

enum ActiveApp { defaultView, map, spotify, youtube, vlc }

enum MediaApp { vlc, spotify, youtube }

class AppState extends ChangeNotifier {
  ActiveApp _activeApp = ActiveApp.defaultView;
  MediaApp _currentMediaApp = MediaApp.vlc;

  String? _mapsApiKey;
  String _vlcMediaSource = ApiKeyManager.defaultSampleVlcMedia;
  String _vlcDeepLink = ApiKeyManager.defaultVlcDeepLink;

  String _spotifyClientId = '';
  String _spotifyAccessToken = '';
  String _spotifyDisplayName = '';

  String _youtubeApiKey = '';
  String _youtubeVideoId = ApiKeyManager.defaultYoutubeVideoId;

  bool _settingsLoaded = false;
  bool _isNavigationSpeaking = false;

  ActiveApp get activeApp => _activeApp;
  MediaApp get currentMediaApp => _currentMediaApp;
  String? get mapsApiKey => _mapsApiKey;
  String get vlcMediaSource => _vlcMediaSource;
  String get vlcDeepLink => _vlcDeepLink;
  String get spotifyClientId => _spotifyClientId;
  String get spotifyAccessToken => _spotifyAccessToken;
  String get spotifyDisplayName => _spotifyDisplayName;
  String get youtubeApiKey => _youtubeApiKey;
  String get youtubeVideoId => _youtubeVideoId;
  bool get settingsLoaded => _settingsLoaded;
  bool get isNavigationSpeaking => _isNavigationSpeaking;

  void setNavigationSpeaking(bool speaking) {
    if (_isNavigationSpeaking == speaking) return;
    _isNavigationSpeaking = speaking;
    notifyListeners();
  }

  bool get hasMapsApiKey =>
      _mapsApiKey != null && _mapsApiKey!.trim().isNotEmpty;

  bool get isSpotifyLoggedIn => _spotifyAccessToken.trim().isNotEmpty;

  Future<void> loadSettings() async {
    final storedKey = await ApiKeyManager.getMapsKey();
    final storedVlcSource = await ApiKeyManager.getVlcUrl();
    final storedVlcLink = await ApiKeyManager.getVlcDeepLink();
    final storedSpotifyId = await ApiKeyManager.getSpotifyClientId();
    final storedSpotifyToken = await ApiKeyManager.getSpotifyAccessToken();
    final storedSpotifyName = await ApiKeyManager.getSpotifyDisplayName();
    final storedYoutubeKey = await ApiKeyManager.getYoutubeApiKey();
    final storedYoutubeVideoId = await ApiKeyManager.getYoutubeVideoId();

    _mapsApiKey = storedKey?.trim();
    _vlcMediaSource =
        (storedVlcSource != null && storedVlcSource.trim().isNotEmpty)
            ? storedVlcSource.trim()
            : ApiKeyManager.defaultSampleVlcMedia;
    _vlcDeepLink = (storedVlcLink != null && storedVlcLink.trim().isNotEmpty)
        ? storedVlcLink.trim()
        : ApiKeyManager.defaultVlcDeepLink;
    _spotifyClientId = storedSpotifyId?.trim() ?? '';
    _spotifyAccessToken = storedSpotifyToken?.trim() ?? '';
    _spotifyDisplayName = storedSpotifyName?.trim() ?? '';
    _youtubeApiKey = storedYoutubeKey?.trim() ?? '';
    _youtubeVideoId =
        (storedYoutubeVideoId != null && storedYoutubeVideoId.trim().isNotEmpty)
            ? storedYoutubeVideoId.trim()
            : ApiKeyManager.defaultYoutubeVideoId;
    _settingsLoaded = true;
    notifyListeners();
  }

  Future<void> loginSpotifySession({
    required String clientId,
    required String accessToken,
    required String displayName,
  }) async {
    _spotifyClientId = clientId.trim();
    _spotifyAccessToken = accessToken.trim();
    _spotifyDisplayName = displayName.trim();
    await ApiKeyManager.saveSpotifySession(
      clientId: _spotifyClientId,
      accessToken: _spotifyAccessToken,
      displayName: _spotifyDisplayName,
    );
    notifyListeners();
  }

  Future<void> logoutSpotifySession() async {
    _spotifyAccessToken = '';
    _spotifyDisplayName = '';
    await ApiKeyManager.clearSpotifySession();
    notifyListeners();
  }

  Future<void> setYoutubeApiKey(String key) async {
    _youtubeApiKey = key.trim();
    await ApiKeyManager.saveYoutubeApiKey(_youtubeApiKey);
    notifyListeners();
  }

  Future<void> setYoutubeVideoId(String videoId) async {
    final trimmed = videoId.trim();
    if (trimmed.isEmpty) return;
    _youtubeVideoId = trimmed;
    await ApiKeyManager.saveYoutubeVideoId(trimmed);
    notifyListeners();
  }

  void setVlcMediaSource(String source) {
    final trimmed = source.trim();
    if (trimmed.isEmpty) return;
    _vlcMediaSource = trimmed;
    notifyListeners();
  }

  void maximize(ActiveApp app) {
    _activeApp = app;
    notifyListeners();
  }

  void minimize() {
    if (_activeApp == ActiveApp.spotify) {
      _currentMediaApp = MediaApp.spotify;
    } else if (_activeApp == ActiveApp.youtube) {
      _currentMediaApp = MediaApp.youtube;
    } else if (_activeApp == ActiveApp.vlc) {
      _currentMediaApp = MediaApp.vlc;
    }
    _activeApp = ActiveApp.defaultView;
    notifyListeners();
  }
}

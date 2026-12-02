import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../app_state.dart';
import '../services/spotify_auth_service.dart';

class SpotifyWidget extends StatefulWidget {
  const SpotifyWidget({
    super.key,
    required this.mini,
  });

  final bool mini;

  @override
  State<SpotifyWidget> createState() => _SpotifyWidgetState();
}

class _SpotifyWidgetState extends State<SpotifyWidget> {
  final TextEditingController _clientIdController = TextEditingController();
  final TextEditingController _tokenController = TextEditingController();

  bool _showTokenInput = false;
  bool _isAuthenticating = false;
  bool _isLoadingTracks = false;
  String? _pendingCodeVerifier;
  List<SpotifyTrackSummary> _savedTracks = const [];
  SpotifyTrackSummary? _activeTrack;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final appState = context.read<AppState>();
    if (_clientIdController.text.isEmpty && appState.spotifyClientId.isNotEmpty) {
      _clientIdController.text = appState.spotifyClientId;
    }
    if (appState.isSpotifyLoggedIn && _savedTracks.isEmpty && !_isLoadingTracks) {
      _loadSavedTracks(appState.spotifyAccessToken);
    }
  }

  @override
  void dispose() {
    _clientIdController.dispose();
    _tokenController.dispose();
    super.dispose();
  }

  Future<void> _loadSavedTracks(String token) async {
    setState(() => _isLoadingTracks = true);
    final tracks = await SpotifyAuthService.fetchSavedTracks(token);
    if (!mounted) return;
    setState(() {
      _savedTracks = tracks;
      _activeTrack ??= tracks.isNotEmpty ? tracks.first : null;
      _isLoadingTracks = false;
    });
  }

  Future<void> _startOAuthLogin() async {
    final clientId = _clientIdController.text.trim();
    if (clientId.isEmpty) {
      _showSnackBar('Enter your Spotify Client ID to sign in');
      return;
    }

    final verifier = SpotifyAuthService.generateCodeVerifier();
    final challenge = SpotifyAuthService.createCodeChallenge(verifier);
    _pendingCodeVerifier = verifier;

    final authUri = SpotifyAuthService.buildAuthorizationUri(
      clientId: clientId,
      codeChallenge: challenge,
    );

    try {
      final launched = await launchUrl(
        authUri,
        mode: LaunchMode.externalApplication,
      );
      if (!launched) {
        _showSnackBar('Could not open Spotify login page');
        return;
      }
      if (mounted) {
        setState(() => _showTokenInput = true);
      }
      _showSnackBar(
        'Complete sign-in in browser or paste your Spotify token below',
      );
    } catch (_) {
      _showSnackBar('Unable to launch Spotify OAuth');
    }
  }

  Future<void> _signInWithTokenOrCode() async {
    final rawInput = _tokenController.text.trim();
    if (rawInput.isEmpty) {
      _showSnackBar('Paste your Spotify access token or callback code');
      return;
    }

    setState(() => _isAuthenticating = true);
    final clientId = _clientIdController.text.trim();
    String? accessToken = rawInput;

    // Support pasting full navmedia://callback?code=... URL or raw authorization code
    if (rawInput.contains('code=') ||
        (_pendingCodeVerifier != null && !rawInput.startsWith('BQ'))) {
      final uri = Uri.tryParse(rawInput);
      final code = uri?.queryParameters['code'] ?? rawInput;
      if (clientId.isNotEmpty && _pendingCodeVerifier != null) {
        accessToken = await SpotifyAuthService.exchangeCodeForToken(
          clientId: clientId,
          code: code,
          codeVerifier: _pendingCodeVerifier!,
        );
      }
    }

    if (accessToken == null || accessToken.isEmpty) {
      if (mounted) {
        setState(() => _isAuthenticating = false);
        _showSnackBar('Spotify token exchange failed — verify Client ID');
      }
      return;
    }

    final displayName =
        await SpotifyAuthService.fetchProfileDisplayName(accessToken) ??
            'Spotify Account';

    if (!mounted) return;
    await context.read<AppState>().loginSpotifySession(
          clientId: clientId,
          accessToken: accessToken,
          displayName: displayName,
        );
    await _loadSavedTracks(accessToken);

    if (!mounted) return;
    setState(() {
      _isAuthenticating = false;
      _tokenController.clear();
    });
    _showSnackBar('Signed in to Spotify as $displayName');
  }

  Future<void> _sendTransport({
    required String method,
    required String endpoint,
    Map<String, dynamic>? body,
  }) async {
    final token = context.read<AppState>().spotifyAccessToken;
    if (token.isEmpty) {
      _showSnackBar('Log in to Spotify first');
      return;
    }
    final ok = await SpotifyAuthService.sendPlayerCommand(
      accessToken: token,
      method: method,
      endpoint: endpoint,
      body: body,
    );
    if (!ok && mounted) {
      _showSnackBar(
        'No active Spotify Connect device — tap Open Spotify',
      );
    }
  }

  Future<void> _openSpotify() async {
    final spotifyUri = Uri.parse('spotify://');
    final playStoreUri = Uri.parse(
      'https://play.google.com/store/apps/details?id=com.spotify.music',
    );
    try {
      final launched = await launchUrl(
        spotifyUri,
        mode: LaunchMode.externalApplication,
      );
      if (!launched) {
        await launchUrl(playStoreUri, mode: LaunchMode.externalApplication);
      }
    } catch (_) {
      try {
        await launchUrl(playStoreUri, mode: LaunchMode.externalApplication);
      } catch (_) {
        _showSnackBar('Could not open Spotify or Google Play Store');
      }
    }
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

  Future<void> _showSpotifyKeyGuide() async {
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        backgroundColor: const Color(0xFF131923),
        title: const Text(
          'How to get a Spotify Client ID',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
        content: const Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '1. Log in to the Spotify Developer Dashboard and click Create app.',
              style: TextStyle(fontSize: 13, color: Color(0xFFCBD5E1), height: 1.4),
            ),
            SizedBox(height: 8),
            Text(
              '2. Add ${SpotifyAuthService.redirectUri} under Redirect URIs in your app settings.',
              style: TextStyle(fontSize: 13, color: Color(0xFFCBD5E1), height: 1.4),
            ),
            SizedBox(height: 8),
            Text(
              '3. Copy your Client ID from Basic Information and paste it here (PKCE needs no Client Secret).',
              style: TextStyle(fontSize: 13, color: Color(0xFFCBD5E1), height: 1.4),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () async {
              Navigator.of(dialogContext).pop();
              await launchUrl(
                Uri.parse('https://developer.spotify.com/dashboard'),
                mode: LaunchMode.externalApplication,
              );
            },
            child: const Text('Open Dashboard'),
          ),
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final appState = context.watch<AppState>();
    if (!appState.isSpotifyLoggedIn) {
      return _buildLoginView(context);
    }
    return _buildConnectedPlayerView(context, appState);
  }

  Widget _buildLoginView(BuildContext context) {
    return Container(
      color: const Color(0xFF0B0F17),
      padding: EdgeInsets.all(widget.mini ? 14 : 24),
      child: Center(
        child: SingleChildScrollView(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 400),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Container(
                      width: widget.mini ? 36 : 48,
                      height: widget.mini ? 36 : 48,
                      decoration: BoxDecoration(
                        color: const Color(0xFF10B981).withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(
                        Icons.music_note_rounded,
                        color: const Color(0xFF10B981),
                        size: widget.mini ? 20 : 26,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Log in to Spotify',
                            style: TextStyle(
                              fontSize: widget.mini ? 15 : 19,
                              fontWeight: FontWeight.w600,
                              color: const Color(0xFFF8FAFC),
                            ),
                          ),
                          const Text(
                            'Sign in directly inside Spotify',
                            style: TextStyle(
                              fontSize: 11,
                              color: Color(0xFF94A3B8),
                            ),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(
                        Icons.info_outline_rounded,
                        size: 20,
                        color: Color(0xFF94A3B8),
                      ),
                      tooltip:
                          '1. Open developer.spotify.com/dashboard  2. Add Redirect URI ${SpotifyAuthService.redirectUri}  3. Copy Client ID',
                      onPressed: _showSpotifyKeyGuide,
                    ),
                  ],
                ),
                SizedBox(height: widget.mini ? 12 : 20),
                TextField(
                  controller: _clientIdController,
                  autocorrect: false,
                  style: const TextStyle(fontSize: 13),
                  decoration: const InputDecoration(
                    labelText: 'Spotify Client ID',
                    hintText: '32-char Client ID',
                    isDense: true,
                    border: OutlineInputBorder(),
                    filled: true,
                    fillColor: Color(0xFF131923),
                  ),
                ),
                const SizedBox(height: 8),
                const Text(
                  'Redirect URI: ${SpotifyAuthService.redirectUri}',
                  style: TextStyle(fontSize: 11, color: Color(0xFF94A3B8)),
                ),
                const SizedBox(height: 12),
                ElevatedButton.icon(
                  onPressed: _isAuthenticating ? null : _startOAuthLogin,
                  icon: const Icon(Icons.login_rounded, size: 18),
                  label: const Text('Log in with Spotify'),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: const Color(0xFF052E16),
                    minimumSize: Size.fromHeight(widget.mini ? 40 : 46),
                    textStyle: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                if (_showTokenInput) ...[
                  TextField(
                    controller: _tokenController,
                    autocorrect: false,
                    style: const TextStyle(fontSize: 12),
                    decoration: const InputDecoration(
                      labelText: 'Access Token or Callback Code',
                      hintText: 'BQA... or callback URL',
                      isDense: true,
                      border: OutlineInputBorder(),
                      filled: true,
                      fillColor: Color(0xFF131923),
                    ),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton(
                    onPressed: _isAuthenticating ? null : _signInWithTokenOrCode,
                    child: _isAuthenticating
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Text('Connect Spotify Session'),
                  ),
                ] else
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      TextButton(
                        onPressed: () => setState(() => _showTokenInput = true),
                        child: const Text(
                          'Use Token',
                          style: TextStyle(fontSize: 12),
                        ),
                      ),
                      TextButton.icon(
                        onPressed: _openSpotify,
                        icon: const Icon(Icons.open_in_new_rounded, size: 15),
                        label: const Text(
                          'Open App',
                          style: TextStyle(fontSize: 12),
                        ),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildConnectedPlayerView(BuildContext context, AppState appState) {
    final trackTitle = _activeTrack?.title ?? 'Midnight Drive (Coastline Mix)';
    final trackArtist = _activeTrack?.artist ?? 'Spotify Library';

    return Container(
      color: const Color(0xFF0B0F17),
      padding: EdgeInsets.all(widget.mini ? 12 : 24),
      child: Column(
        children: [
          Row(
            children: [
              Icon(
                appState.isNavigationSpeaking
                    ? Icons.pause_circle_filled_rounded
                    : Icons.verified_user_rounded,
                size: 16,
                color: appState.isNavigationSpeaking
                    ? const Color(0xFFFCD34D)
                    : const Color(0xFF10B981),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  appState.isNavigationSpeaking
                      ? 'Paused for navigation'
                      : 'Signed in as ${appState.spotifyDisplayName.isNotEmpty ? appState.spotifyDisplayName : "Spotify User"}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w500,
                    color: appState.isNavigationSpeaking
                        ? const Color(0xFFFCD34D)
                        : const Color(0xFFE2E8F0),
                  ),
                ),
              ),
              TextButton(
                onPressed: () => appState.logoutSpotifySession(),
                style: TextButton.styleFrom(
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  minimumSize: const Size(0, 32),
                ),
                child: const Text(
                  'Log out',
                  style: TextStyle(fontSize: 11, color: Color(0xFF94A3B8)),
                ),
              ),
            ],
          ),
          Expanded(
            child: Center(
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: widget.mini ? 64 : 132,
                      height: widget.mini ? 64 : 132,
                      decoration: BoxDecoration(
                        color: const Color(0xFF1E293B),
                        borderRadius: BorderRadius.circular(widget.mini ? 12 : 18),
                        border: Border.all(color: const Color(0xFF334155)),
                      ),
                      child: Icon(
                        Icons.music_note_rounded,
                        size: widget.mini ? 32 : 58,
                        color: const Color(0xFF10B981),
                      ),
                    ),
                    SizedBox(height: widget.mini ? 8 : 16),
                    Text(
                      trackTitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: widget.mini ? 14 : 20,
                        fontWeight: FontWeight.w600,
                        color: const Color(0xFFF8FAFC),
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      trackArtist,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: widget.mini ? 11 : 13,
                        color: const Color(0xFF94A3B8),
                      ),
                    ),
                    SizedBox(height: widget.mini ? 8 : 18),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        IconButton(
                          icon: const Icon(Icons.skip_previous_rounded),
                          iconSize: widget.mini ? 24 : 34,
                          tooltip: 'Previous track',
                          onPressed: () => _sendTransport(
                            method: 'POST',
                            endpoint: 'previous',
                          ),
                        ),
                        const SizedBox(width: 10),
                        IconButton.filled(
                          icon: const Icon(Icons.play_arrow_rounded),
                          iconSize: widget.mini ? 26 : 38,
                          style: IconButton.styleFrom(
                            backgroundColor: const Color(0xFF10B981),
                            foregroundColor: const Color(0xFF052E16),
                          ),
                          tooltip: 'Play',
                          onPressed: () => _sendTransport(
                            method: 'PUT',
                            endpoint: 'play',
                            body: _activeTrack != null &&
                                    _activeTrack!.uri.isNotEmpty
                                ? {
                                    'uris': [_activeTrack!.uri],
                                  }
                                : null,
                          ),
                        ),
                        const SizedBox(width: 10),
                        IconButton(
                          icon: const Icon(Icons.skip_next_rounded),
                          iconSize: widget.mini ? 24 : 34,
                          tooltip: 'Next track',
                          onPressed: () => _sendTransport(
                            method: 'POST',
                            endpoint: 'next',
                          ),
                        ),
                      ],
                    ),
                    if (!widget.mini && _savedTracks.isNotEmpty) ...[
                      const SizedBox(height: 18),
                      const Align(
                        alignment: Alignment.centerLeft,
                        child: Text(
                          'Liked Tracks',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: Color(0xFFE2E8F0),
                          ),
                        ),
                      ),
                      const SizedBox(height: 6),
                      ..._savedTracks.take(4).map((track) {
                        final isSelected = _activeTrack?.id == track.id;
                        return ListTile(
                          dense: true,
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 8,
                          ),
                          selected: isSelected,
                          leading: Icon(
                            Icons.audiotrack_rounded,
                            size: 18,
                            color: isSelected
                                ? const Color(0xFF10B981)
                                : const Color(0xFF94A3B8),
                          ),
                          title: Text(
                            track.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 13),
                          ),
                          subtitle: Text(
                            track.artist,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 11),
                          ),
                          onTap: () => setState(() => _activeTrack = track),
                        );
                      }),
                    ],
                  ],
                ),
              ),
            ),
          ),
          TextButton.icon(
            onPressed: _openSpotify,
            icon: const Icon(Icons.open_in_new_rounded, size: 15),
            label: const Text('Open Spotify'),
          ),
        ],
      ),
    );
  }
}

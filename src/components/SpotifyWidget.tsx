import React, { useCallback, useEffect, useState } from 'react';
import {
  Disc3,
  ExternalLink,
  Info,
  LogIn,
  Music,
  PauseCircle,
  Play,
  ShieldCheck,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import {
  SpotifyAuthService,
  SpotifyTrackSummary,
} from '../services/spotifyAuthService';

const VERIFIER_STORAGE_KEY = 'navmedia_spotify_code_verifier';
const CLIENT_ID_STORAGE_KEY = 'navmedia_spotify_pending_client_id';

function safeSessionGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSessionSet(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore restricted sessionStorage in embedded Android WebViews
  }
}

function safeSessionRemove(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore restricted sessionStorage
  }
}

export const SpotifyWidget: React.FC<{ mini: boolean }> = ({ mini }) => {
  const {
    spotifyClientId,
    spotifyAccessToken,
    spotifyDisplayName,
    isSpotifyLoggedIn,
    isNavigationSpeaking,
    loginSpotifySession,
    logoutSpotifySession,
    showToast,
  } = useAppState();

  const [clientIdInput, setClientIdInput] = useState(spotifyClientId);
  const [tokenInput, setTokenInput] = useState('');
  const [showTokenInput, setShowTokenInput] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [isLoadingTracks, setIsLoadingTracks] = useState(false);
  const [savedTracks, setSavedTracks] = useState<SpotifyTrackSummary[]>([]);
  const [activeTrack, setActiveTrack] = useState<SpotifyTrackSummary | null>(
    null,
  );
  const [showGuideDialog, setShowGuideDialog] = useState(false);

  useEffect(() => {
    if (!clientIdInput && spotifyClientId) {
      setClientIdInput(spotifyClientId);
    }
  }, [spotifyClientId, clientIdInput]);

  const loadSavedTracks = useCallback(async (token: string) => {
    setIsLoadingTracks(true);
    const tracks = await SpotifyAuthService.fetchSavedTracks(token);
    setSavedTracks(tracks);
    setActiveTrack((prev) => prev ?? (tracks.length > 0 ? tracks[0] : null));
    setIsLoadingTracks(false);
  }, []);

  useEffect(() => {
    if (isSpotifyLoggedIn && savedTracks.length === 0 && !isLoadingTracks) {
      void loadSavedTracks(spotifyAccessToken);
    }
  }, [
    isSpotifyLoggedIn,
    spotifyAccessToken,
    savedTracks.length,
    isLoadingTracks,
    loadSavedTracks,
  ]);

  // Handle Spotify OAuth callback ?code=... if redirected back to the web app
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const pendingVerifier = safeSessionGet(VERIFIER_STORAGE_KEY);
    const pendingClientId =
      safeSessionGet(CLIENT_ID_STORAGE_KEY) || spotifyClientId;

    if (code && pendingVerifier && pendingClientId) {
      safeSessionRemove(VERIFIER_STORAGE_KEY);
      safeSessionRemove(CLIENT_ID_STORAGE_KEY);
      try {
        window.history.replaceState({}, document.title, window.location.pathname);
      } catch {
        // Ignore history restrictions
      }

      setIsAuthenticating(true);
      void (async () => {
        const accessToken = await SpotifyAuthService.exchangeCodeForToken({
          clientId: pendingClientId,
          code,
          codeVerifier: pendingVerifier,
        });
        if (accessToken) {
          const displayName =
            (await SpotifyAuthService.fetchProfileDisplayName(accessToken)) ??
            'Spotify Account';
          loginSpotifySession({
            clientId: pendingClientId,
            accessToken,
            displayName,
          });
          await loadSavedTracks(accessToken);
          showToast(`Signed in to Spotify as ${displayName}`);
        } else {
          showToast('Spotify token exchange failed — verify Client ID');
        }
        setIsAuthenticating(false);
      })();
    }
  }, [spotifyClientId, loginSpotifySession, loadSavedTracks, showToast]);

  const startOAuthLogin = async () => {
    const clientId = clientIdInput.trim();
    if (!clientId) {
      showToast('Enter your Spotify Client ID to sign in');
      return;
    }

    const verifier = SpotifyAuthService.generateCodeVerifier();
    const challenge = await SpotifyAuthService.createCodeChallenge(verifier);
    safeSessionSet(VERIFIER_STORAGE_KEY, verifier);
    safeSessionSet(CLIENT_ID_STORAGE_KEY, clientId);

    const authUrl = SpotifyAuthService.buildAuthorizationUrl({
      clientId,
      codeChallenge: challenge,
    });

    setShowTokenInput(true);
    window.open(authUrl, '_blank', 'noopener,noreferrer');
    showToast(
      'Complete sign-in in browser or paste your Spotify token below',
    );
  };

  const signInWithTokenOrCode = async () => {
    const rawInput = tokenInput.trim();
    if (!rawInput) {
      showToast('Paste your Spotify access token or callback code');
      return;
    }

    setIsAuthenticating(true);
    const clientId = clientIdInput.trim();
    let accessToken: string | null = rawInput;
    const pendingVerifier = safeSessionGet(VERIFIER_STORAGE_KEY);

    if (
      rawInput.includes('code=') ||
      (pendingVerifier && !rawInput.startsWith('BQ'))
    ) {
      let code = rawInput;
      try {
        const parsed = new URL(rawInput);
        code = parsed.searchParams.get('code') ?? rawInput;
      } catch {
        // Use raw input as code
      }
      if (clientId && pendingVerifier) {
        accessToken = await SpotifyAuthService.exchangeCodeForToken({
          clientId,
          code,
          codeVerifier: pendingVerifier,
        });
      }
    }

    if (!accessToken) {
      setIsAuthenticating(false);
      showToast('Spotify token exchange failed — verify Client ID');
      return;
    }

    const displayName =
      (await SpotifyAuthService.fetchProfileDisplayName(accessToken)) ??
      'Spotify Account';

    loginSpotifySession({
      clientId,
      accessToken,
      displayName,
    });
    await loadSavedTracks(accessToken);
    setIsAuthenticating(false);
    setTokenInput('');
    showToast(`Signed in to Spotify as ${displayName}`);
  };

  const sendTransport = async (params: {
    method: 'PUT' | 'POST';
    endpoint: string;
    body?: Record<string, unknown>;
  }) => {
    if (!spotifyAccessToken) {
      showToast('Log in to Spotify first');
      return;
    }
    const ok = await SpotifyAuthService.sendPlayerCommand({
      accessToken: spotifyAccessToken,
      method: params.method,
      endpoint: params.endpoint,
      body: params.body,
    });
    if (!ok) {
      showToast('No active Spotify Connect device — tap Open Spotify');
    }
  };

  const openSpotify = () => {
    window.open('https://open.spotify.com', '_blank', 'noopener,noreferrer');
  };

  const guideModal = showGuideDialog && (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="bg-[#131923] border border-[#232C3B] rounded-2xl max-w-md w-full p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-semibold text-[#F8FAFC]">
            How to get a Spotify Client ID
          </h3>
          <button
            type="button"
            onClick={() => setShowGuideDialog(false)}
            className="text-[#94A3B8] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <ol className="space-y-2 text-[13px] text-[#CBD5E1] leading-relaxed list-decimal list-inside">
          <li>
            Log in to the Spotify Developer Dashboard and click Create app.
          </li>
          <li>
            Add{' '}
            <code className="text-[#10B981] break-all">
              {SpotifyAuthService.redirectUri}
            </code>{' '}
            under Redirect URIs in your app settings.
          </li>
          <li>
            Copy your Client ID from Basic Information and paste it here (PKCE
            needs no Client Secret).
          </li>
        </ol>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setShowGuideDialog(false);
              window.open(
                'https://developer.spotify.com/dashboard',
                '_blank',
                'noopener,noreferrer',
              );
            }}
            className="px-3 py-1.5 text-xs font-medium text-[#38BDF8] hover:bg-white/5 rounded-lg cursor-pointer"
          >
            Open Dashboard
          </button>
          <button
            type="button"
            onClick={() => setShowGuideDialog(false)}
            className="px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:bg-white/5 rounded-lg cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );

  if (!isSpotifyLoggedIn) {
    return (
      <div
        className={`w-full h-full bg-[#0B0F17] overflow-y-auto flex items-center justify-center ${
          mini ? 'p-3.5' : 'p-6'
        }`}
      >
        {guideModal}
        <div className="w-full max-w-[400px] flex flex-col">
          <div className="flex items-center gap-2.5">
            <div
              className={`rounded-xl bg-[#10B981]/16 flex items-center justify-center shrink-0 ${
                mini ? 'w-9 h-9' : 'w-12 h-12'
              }`}
            >
              <Music
                className={`text-[#10B981] ${mini ? 'w-5 h-5' : 'w-6 h-6'}`}
              />
            </div>
            <div className="flex-1 min-w-0">
              <h2
                className={`font-semibold text-[#F8FAFC] ${
                  mini ? 'text-[15px]' : 'text-[19px]'
                }`}
              >
                Log in to Spotify
              </h2>
              <p className="text-[11px] text-[#94A3B8]">
                Sign in directly inside Spotify
              </p>
            </div>
            <button
              type="button"
              title="How to get a Spotify Client ID"
              onClick={() => setShowGuideDialog(true)}
              className="w-8 h-8 flex items-center justify-center text-[#94A3B8] hover:text-white rounded-lg cursor-pointer"
            >
              <Info className="w-5 h-5" />
            </button>
          </div>

          <div className={mini ? 'mt-3' : 'mt-5'}>
            <label className="block text-[11px] text-[#94A3B8] mb-1">
              Spotify Client ID
            </label>
            <input
              type="text"
              value={clientIdInput}
              onChange={(e) => setClientIdInput(e.target.value)}
              placeholder="32-char Client ID"
              className="w-full px-3 py-2 text-[13px] bg-[#131923] border border-[#334155] rounded-md text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#10B981]"
            />
          </div>

          <p className="mt-2 text-[11px] text-[#94A3B8] truncate">
            Redirect URI: {SpotifyAuthService.redirectUri}
          </p>

          <button
            type="button"
            disabled={isAuthenticating}
            onClick={startOAuthLogin}
            className={`mt-3 w-full rounded-full bg-[#10B981] hover:bg-[#059669] text-[#052E16] font-semibold text-[13px] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
              mini ? 'h-10' : 'h-[46px]'
            }`}
          >
            <LogIn className="w-[18px] h-[18px]" />
            <span>Log in with Spotify</span>
          </button>

          <div className="mt-2">
            {showTokenInput ? (
              <div className="space-y-2 mt-1">
                <input
                  type="text"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="BQA... or callback URL"
                  className="w-full px-3 py-2 text-xs bg-[#131923] border border-[#334155] rounded-md text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#10B981]"
                />
                <button
                  type="button"
                  disabled={isAuthenticating}
                  onClick={signInWithTokenOrCode}
                  className="w-full py-2 rounded-full border border-[#334155] text-xs font-medium text-[#38BDF8] hover:bg-white/5 flex items-center justify-center cursor-pointer"
                >
                  {isAuthenticating ? (
                    <span className="w-4 h-4 border-2 border-[#38BDF8] border-t-transparent rounded-full animate-spin" />
                  ) : (
                    'Connect Spotify Session'
                  )}
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowTokenInput(true)}
                  className="px-2.5 py-1.5 text-xs text-[#38BDF8] hover:bg-white/5 rounded-lg cursor-pointer"
                >
                  Use Token
                </button>
                <button
                  type="button"
                  onClick={openSpotify}
                  className="px-2.5 py-1.5 text-xs text-[#38BDF8] hover:bg-white/5 rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open App</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const trackTitle = activeTrack?.title ?? 'Midnight Drive (Coastline Mix)';
  const trackArtist = activeTrack?.artist ?? 'Spotify Library';

  return (
    <div
      className={`w-full h-full bg-[#0B0F17] flex flex-col ${
        mini ? 'p-3' : 'p-6'
      }`}
    >
      {/* Status Header */}
      <div className="flex items-center gap-1.5 shrink-0">
        {isNavigationSpeaking ? (
          <PauseCircle className="w-4 h-4 text-[#FCD34D] shrink-0" />
        ) : (
          <ShieldCheck className="w-4 h-4 text-[#10B981] shrink-0" />
        )}
        <span
          className={`flex-1 min-w-0 truncate text-xs font-medium ${
            isNavigationSpeaking ? 'text-[#FCD34D]' : 'text-[#E2E8F0]'
          }`}
        >
          {isNavigationSpeaking
            ? 'Paused for navigation'
            : `Signed in as ${spotifyDisplayName || 'Spotify User'}`}
        </span>
        <button
          type="button"
          onClick={logoutSpotifySession}
          className="px-2 py-1 text-[11px] text-[#94A3B8] hover:text-white rounded cursor-pointer"
        >
          Log out
        </button>
      </div>

      {/* Main Player Center */}
      <div className="flex-1 min-h-0 overflow-y-auto flex items-center justify-center">
        <div className="w-full max-w-md flex flex-col items-center py-2">
          <div
            className={`bg-[#1E293B] border border-[#334155] flex items-center justify-center ${
              mini ? 'w-16 h-16 rounded-xl' : 'w-[132px] h-[132px] rounded-[18px]'
            }`}
          >
            <Music
              className={`text-[#10B981] ${mini ? 'w-8 h-8' : 'w-14 h-14'}`}
            />
          </div>

          <h3
            className={`font-semibold text-[#F8FAFC] text-center truncate w-full px-2 ${
              mini ? 'mt-2 text-sm' : 'mt-4 text-xl'
            }`}
          >
            {trackTitle}
          </h3>
          <p
            className={`text-[#94A3B8] text-center truncate w-full px-2 mt-0.5 ${
              mini ? 'text-[11px]' : 'text-[13px]'
            }`}
          >
            {trackArtist}
          </p>

          <div
            className={`flex items-center justify-center gap-2.5 ${
              mini ? 'mt-2' : 'mt-4'
            }`}
          >
            <button
              type="button"
              title="Previous track"
              onClick={() =>
                sendTransport({ method: 'POST', endpoint: 'previous' })
              }
              className="p-2 text-[#E2E8F0] hover:text-white hover:bg-white/5 rounded-full cursor-pointer"
            >
              <SkipBack className={mini ? 'w-6 h-6' : 'w-8 h-8'} />
            </button>

            <button
              type="button"
              title="Play"
              onClick={() =>
                sendTransport({
                  method: 'PUT',
                  endpoint: 'play',
                  body:
                    activeTrack && activeTrack.uri
                      ? { uris: [activeTrack.uri] }
                      : undefined,
                })
              }
              className={`rounded-full bg-[#10B981] hover:bg-[#059669] text-[#052E16] flex items-center justify-center cursor-pointer transition-colors ${
                mini ? 'w-10 h-10' : 'w-14 h-14'
              }`}
            >
              <Play
                className={`${mini ? 'w-6 h-6' : 'w-9 h-9'} fill-current`}
              />
            </button>

            <button
              type="button"
              title="Next track"
              onClick={() =>
                sendTransport({ method: 'POST', endpoint: 'next' })
              }
              className="p-2 text-[#E2E8F0] hover:text-white hover:bg-white/5 rounded-full cursor-pointer"
            >
              <SkipForward className={mini ? 'w-6 h-6' : 'w-8 h-8'} />
            </button>
          </div>

          {!mini && savedTracks.length > 0 && (
            <div className="w-full mt-5">
              <div className="text-[13px] font-semibold text-[#E2E8F0] mb-1.5">
                Liked Tracks
              </div>
              <div className="space-y-1">
                {savedTracks.slice(0, 4).map((track) => {
                  const isSelected = activeTrack?.id === track.id;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => setActiveTrack(track)}
                      className={`w-full flex items-center gap-3 px-2 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#10B981]/15'
                          : 'hover:bg-[#131923]'
                      }`}
                    >
                      <Disc3
                        className={`w-[18px] h-[18px] shrink-0 ${
                          isSelected ? 'text-[#10B981]' : 'text-[#94A3B8]'
                        }`}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] text-[#F8FAFC] truncate">
                          {track.title}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] truncate">
                          {track.artist}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer Open Spotify */}
      <div className="flex justify-center shrink-0 pt-1">
        <button
          type="button"
          onClick={openSpotify}
          className="flex items-center gap-1.5 text-xs font-medium text-[#38BDF8] hover:text-[#7DD3FC] py-1.5 px-3 rounded-lg hover:bg-white/5 cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Open Spotify</span>
        </button>
      </div>
    </div>
  );
};

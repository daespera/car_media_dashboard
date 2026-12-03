import React, { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Disc3,
  ExternalLink,
  Heart,
  History,
  Info,
  Library,
  ListMusic,
  LogIn,
  Music,
  PauseCircle,
  Play,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import {
  SPOTIFY_APK_REDIRECT_URI,
  SpotifyAuthService,
  SpotifyCollectionSummary,
  SpotifyTrackSummary,
} from '../services/spotifyAuthService';

const VERIFIER_STORAGE_KEY = 'navmedia_spotify_code_verifier';
const CLIENT_ID_STORAGE_KEY = 'navmedia_spotify_pending_client_id';
const REDIRECT_URI_STORAGE_KEY = 'navmedia_spotify_pending_redirect_uri';
const STATE_STORAGE_KEY = 'navmedia_spotify_pending_state';

type SpotifyViewTab = 'player' | 'library' | 'search';
type SpotifyLibrarySubTab = 'liked' | 'playlists' | 'albums' | 'recent';

function safeSessionGet(key: string): string | null {
  try {
    return (
      window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key)
    );
  } catch {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }
}

function safeSessionSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore restricted localStorage
  }
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore restricted sessionStorage in embedded Android WebViews
  }
}

function safeSessionRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore restricted localStorage
  }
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
    openSettings,
    showToast,
  } = useAppState();

  const [clientIdInput, setClientIdInput] = useState(spotifyClientId);
  const [tokenInput, setTokenInput] = useState('');
  const [showTokenInput, setShowTokenInput] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [showGuideDialog, setShowGuideDialog] = useState(false);
  const [copiedRedirect, setCopiedRedirect] = useState(false);

  const [viewTab, setViewTab] = useState<SpotifyViewTab>('player');
  const [libraryTab, setLibraryTab] = useState<SpotifyLibrarySubTab>('liked');
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(false);
  const [hasLoadedLibrary, setHasLoadedLibrary] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [accessError, setAccessError] = useState<string | undefined>();
  const [playlistsError, setPlaylistsError] = useState<string | undefined>();
  const [albumsError, setAlbumsError] = useState<string | undefined>();
  const [likedError, setLikedError] = useState<string | undefined>();
  const [recentError, setRecentError] = useState<string | undefined>();

  const [likedTracks, setLikedTracks] = useState<SpotifyTrackSummary[]>([]);
  const [playlists, setPlaylists] = useState<SpotifyCollectionSummary[]>([]);
  const [albums, setAlbums] = useState<SpotifyCollectionSummary[]>([]);
  const [recentTracks, setRecentTracks] = useState<SpotifyTrackSummary[]>([]);
  const [activeTrack, setActiveTrack] = useState<SpotifyTrackSummary | null>(
    null,
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeDeviceName, setActiveDeviceName] = useState<string>('');
  const [pausedByNav, setPausedByNav] = useState(false);

  const [activeCollection, setActiveCollection] =
    useState<SpotifyCollectionSummary | null>(null);
  const [collectionTracks, setCollectionTracks] = useState<
    SpotifyTrackSummary[]
  >([]);
  const [collectionError, setCollectionError] = useState<string | undefined>();
  const [isLoadingCollection, setIsLoadingCollection] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchTracks, setSearchTracks] = useState<SpotifyTrackSummary[]>([]);
  const [searchCollections, setSearchCollections] = useState<
    SpotifyCollectionSummary[]
  >([]);
  const [searchError, setSearchError] = useState<string | undefined>();
  const [hasSearched, setHasSearched] = useState(false);

  const isPlayingRef = useRef(false);

  useEffect(() => {
    setClientIdInput(spotifyClientId);
  }, [spotifyClientId]);

  const loadLibraryAndPlayback = useCallback(async (token: string) => {
    if (!token) return;
    setIsLoadingLibrary(true);
    const [lib, playback] = await Promise.all([
      SpotifyAuthService.fetchLibrary(token),
      SpotifyAuthService.fetchPlaybackState(token),
    ]);

    setSessionExpired(lib.needsReconnect);
    setAccessError(lib.accessError);
    setPlaylistsError(lib.playlistsError);
    setAlbumsError(lib.albumsError);
    setLikedError(lib.likedError);
    setRecentError(lib.recentError);
    setLikedTracks(lib.likedTracks);
    setPlaylists(lib.playlists);
    setAlbums(lib.albums);
    setRecentTracks(lib.recentTracks);
    setHasLoadedLibrary(true);

    if (playback?.track) {
      setActiveTrack(playback.track);
      setIsPlaying(playback.isPlaying);
      isPlayingRef.current = playback.isPlaying;
      setActiveDeviceName(playback.deviceName ?? '');
    } else {
      const firstFallback = lib.likedTracks[0] ?? lib.recentTracks[0] ?? null;
      setActiveTrack((prev) => prev ?? firstFallback);
    }

    setIsLoadingLibrary(false);
  }, []);

  useEffect(() => {
    if (isSpotifyLoggedIn && !hasLoadedLibrary && !isLoadingLibrary) {
      void loadLibraryAndPlayback(spotifyAccessToken);
    }
  }, [
    isSpotifyLoggedIn,
    spotifyAccessToken,
    hasLoadedLibrary,
    isLoadingLibrary,
    loadLibraryAndPlayback,
  ]);

  useEffect(() => {
    if (!isSpotifyLoggedIn) {
      setHasLoadedLibrary(false);
      setSessionExpired(false);
      setAccessError(undefined);
      setPlaylistsError(undefined);
      setAlbumsError(undefined);
      setLikedError(undefined);
      setRecentError(undefined);
      setLikedTracks([]);
      setPlaylists([]);
      setAlbums([]);
      setRecentTracks([]);
      setActiveCollection(null);
      setCollectionTracks([]);
      setCollectionError(undefined);
      setSearchTracks([]);
      setSearchCollections([]);
      setSearchError(undefined);
      setHasSearched(false);
    }
  }, [isSpotifyLoggedIn]);

  const completeOAuthCode = useCallback(
    async (code: string) => {
      const pendingVerifier = safeSessionGet(VERIFIER_STORAGE_KEY);
      const pendingClientId =
        safeSessionGet(CLIENT_ID_STORAGE_KEY) || spotifyClientId;
      const pendingRedirectUri =
        safeSessionGet(REDIRECT_URI_STORAGE_KEY) ?? undefined;
      if (!code || !pendingVerifier || !pendingClientId) return;

      safeSessionRemove(VERIFIER_STORAGE_KEY);
      safeSessionRemove(CLIENT_ID_STORAGE_KEY);
      safeSessionRemove(REDIRECT_URI_STORAGE_KEY);
      setIsAuthenticating(true);

      const tokenResult = await SpotifyAuthService.exchangeCodeForToken({
        clientId: pendingClientId,
        code,
        codeVerifier: pendingVerifier,
        redirectUri: pendingRedirectUri,
      });
      if (tokenResult?.accessToken) {
        const { accessToken, grantedScopes } = tokenResult;
        const displayName =
          (await SpotifyAuthService.fetchProfileDisplayName(accessToken)) ??
          'Spotify Account';
        loginSpotifySession({
          clientId: pendingClientId,
          accessToken,
          displayName,
        });
        setViewTab('library');
        await loadLibraryAndPlayback(accessToken);
        if (
          grantedScopes.length > 0 &&
          (!grantedScopes.includes('playlist-read-private') ||
            !grantedScopes.includes('user-library-read'))
        ) {
          showToast(
            'Signed in, but some Spotify library permissions were not granted',
          );
        } else {
          showToast(`Signed in to Spotify as ${displayName}`);
        }
      } else {
        showToast('Spotify token exchange failed — verify Client ID & Redirect URI');
      }
      setIsAuthenticating(false);
    },
    [spotifyClientId, loginSpotifySession, loadLibraryAndPlayback, showToast],
  );

  // Listen for postMessage callback from Spotify OAuth popup (/auth/spotify/callback)
  useEffect(() => {
    const handleOAuthMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }
      const data = event.data as
        | { type?: string; code?: string; error?: string; state?: string }
        | undefined;
      if (data?.type !== 'SPOTIFY_OAUTH_CALLBACK') return;

      const expectedState = safeSessionGet(STATE_STORAGE_KEY);
      if (expectedState && data.state && data.state !== expectedState) {
        return;
      }
      safeSessionRemove(STATE_STORAGE_KEY);

      if (data.code) {
        void completeOAuthCode(data.code);
      } else if (data.error) {
        showToast('Spotify sign-in was cancelled');
      }
    };

    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [completeOAuthCode, showToast]);

  // Fallback: handle ?code=... if redirected back directly to root URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    if (!code) return;

    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch {
      // Ignore history restrictions
    }
    void completeOAuthCode(code);
  }, [completeOAuthCode]);

  // Handle navmedia://callback?code=... deep links inside standalone Android APK
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    const listenerPromise = CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      if (!active || !url.startsWith(SPOTIFY_APK_REDIRECT_URI)) return;
      void Browser.close().catch(() => {});
      try {
        const parsed = new URL(url);
        const code = parsed.searchParams.get('code');
        if (code) {
          void completeOAuthCode(code);
        }
      } catch {
        // Ignore malformed deep link
      }
    });

    return () => {
      active = false;
      void listenerPromise.then((handle) => handle.remove()).catch(() => {});
    };
  }, [completeOAuthCode]);

  const startOAuthLogin = async (overrideClientId?: string) => {
    const clientId = (overrideClientId ?? clientIdInput).trim();
    if (!clientId) {
      showToast('Enter your Spotify Client ID to sign in');
      return;
    }

    const redirectUri = SpotifyAuthService.redirectUri;
    const state = `navmedia_popup_${SpotifyAuthService.generateCodeVerifier().slice(0, 16)}`;
    const verifier = SpotifyAuthService.generateCodeVerifier();
    const challenge = await SpotifyAuthService.createCodeChallenge(verifier);
    safeSessionSet(VERIFIER_STORAGE_KEY, verifier);
    safeSessionSet(CLIENT_ID_STORAGE_KEY, clientId);
    safeSessionSet(REDIRECT_URI_STORAGE_KEY, redirectUri);
    safeSessionSet(STATE_STORAGE_KEY, state);

    const authUrl = SpotifyAuthService.buildAuthorizationUrl({
      clientId,
      codeChallenge: challenge,
      redirectUri,
      state,
      showDialog: true,
    });

    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url: authUrl });
      showToast('Approve Spotify permissions to return to Nav+Media');
    } else {
      const popup = window.open(
        authUrl,
        'spotify_oauth_popup',
        'width=520,height=700',
      );
      if (!popup) {
        setShowTokenInput(true);
        showToast('Allow popups to complete Spotify sign-in automatically');
      } else {
        showToast('Approve permissions in the Spotify popup to return');
      }
    }
  };

  const reconnectSpotify = () => {
    const activeClientId = (clientIdInput || spotifyClientId).trim();
    logoutSpotifySession();
    if (activeClientId) {
      void startOAuthLogin(activeClientId);
    } else {
      showToast('Enter your Spotify Client ID to reconnect');
    }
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
    const pendingRedirectUri =
      safeSessionGet(REDIRECT_URI_STORAGE_KEY) ?? undefined;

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
        const tokenResult = await SpotifyAuthService.exchangeCodeForToken({
          clientId,
          code,
          codeVerifier: pendingVerifier,
          redirectUri: pendingRedirectUri,
        });
        accessToken = tokenResult?.accessToken ?? null;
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
    setViewTab('library');
    await loadLibraryAndPlayback(accessToken);
    setIsAuthenticating(false);
    setTokenInput('');
    showToast(`Signed in to Spotify as ${displayName}`);
  };

  const sendTransport = useCallback(
    async (params: {
      method: 'PUT' | 'POST';
      endpoint: string;
      body?: Record<string, unknown>;
    }) => {
      if (!spotifyAccessToken) {
        showToast('Log in to Spotify first');
        return false;
      }
      const res = await SpotifyAuthService.sendPlayerCommand({
        accessToken: spotifyAccessToken,
        method: params.method,
        endpoint: params.endpoint,
        body: params.body,
      });
      if (res.status === 401) {
        setSessionExpired(true);
        showToast('Spotify session expired — please reconnect');
        return false;
      }
      if (!res.ok) {
        showToast(
          res.errorMessage ||
            'Open Spotify on your device first to start Spotify Connect',
        );
        return false;
      }
      return true;
    },
    [spotifyAccessToken, showToast],
  );

  // Automatically pause Spotify during spoken navigation directions
  useEffect(() => {
    if (!isSpotifyLoggedIn) return;
    if (isNavigationSpeaking) {
      if (isPlayingRef.current && !pausedByNav) {
        setPausedByNav(true);
        isPlayingRef.current = false;
        setIsPlaying(false);
        void sendTransport({ method: 'PUT', endpoint: 'pause' });
      }
    } else if (pausedByNav) {
      setPausedByNav(false);
      isPlayingRef.current = true;
      setIsPlaying(true);
      void sendTransport({ method: 'PUT', endpoint: 'play' });
    }
  }, [isNavigationSpeaking, isSpotifyLoggedIn, pausedByNav, sendTransport]);

  const playTrack = async (
    track: SpotifyTrackSummary,
    contextUri?: string,
  ) => {
    setActiveTrack(track);
    setViewTab('player');
    const body: Record<string, unknown> = contextUri
      ? { context_uri: contextUri, offset: { uri: track.uri } }
      : { uris: [track.uri] };
    const ok = await sendTransport({
      method: 'PUT',
      endpoint: 'play',
      body,
    });
    if (ok) {
      setIsPlaying(true);
      isPlayingRef.current = true;
    }
  };

  const playCollection = async (collection: SpotifyCollectionSummary) => {
    const ok = await sendTransport({
      method: 'PUT',
      endpoint: 'play',
      body: { context_uri: collection.uri },
    });
    if (ok) {
      setIsPlaying(true);
      isPlayingRef.current = true;
      setViewTab('player');
      showToast(`Playing ${collection.title}`);
    }
  };

  const openCollection = async (collection: SpotifyCollectionSummary) => {
    setViewTab('library');
    setActiveCollection(collection);
    setCollectionTracks([]);
    setCollectionError(undefined);
    setIsLoadingCollection(true);

    const res = await SpotifyAuthService.fetchCollectionTracks({
      accessToken: spotifyAccessToken,
      collection,
    });
    setIsLoadingCollection(false);
    if (res.unauthorized) {
      setSessionExpired(true);
      return;
    }
    setCollectionError(res.errorMessage);
    setCollectionTracks(res.tracks);
  };

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = searchQuery.trim();
    if (!q || !spotifyAccessToken) return;

    setIsSearching(true);
    setHasSearched(true);
    setSearchError(undefined);
    const res = await SpotifyAuthService.searchSpotify({
      accessToken: spotifyAccessToken,
      query: q,
    });
    setIsSearching(false);
    if (res.unauthorized) {
      setSessionExpired(true);
      return;
    }
    setSearchError(res.errorMessage);
    setSearchTracks(res.tracks);
    setSearchCollections(res.collections);
  };

  const togglePlayPause = async () => {
    if (isPlaying) {
      const ok = await sendTransport({ method: 'PUT', endpoint: 'pause' });
      if (ok) {
        setIsPlaying(false);
        isPlayingRef.current = false;
      }
      return;
    }
    const ok = await sendTransport({
      method: 'PUT',
      endpoint: 'play',
      body: activeTrack?.uri ? { uris: [activeTrack.uri] } : undefined,
    });
    if (ok) {
      setIsPlaying(true);
      isPlayingRef.current = true;
    }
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
              {SPOTIFY_APK_REDIRECT_URI}
            </code>{' '}
            (for the standalone Android APK) and/or{' '}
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
          <a
            href="https://developer.spotify.com/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setShowGuideDialog(false)}
            className="px-3 py-1.5 text-xs font-medium text-[#38BDF8] hover:bg-white/5 rounded-lg cursor-pointer"
          >
            Open Dashboard
          </a>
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
                Connect library, search &amp; playback
              </p>
            </div>
            <button
              type="button"
              title="Configure Spotify in Settings"
              onClick={openSettings}
              className="w-8 h-8 flex items-center justify-center text-[#94A3B8] hover:text-white rounded-lg cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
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

          <div className="mt-2 flex items-center gap-2">
            <p className="flex-1 min-w-0 text-[11px] text-[#94A3B8] truncate">
              Redirect URI: {SpotifyAuthService.redirectUri}
            </p>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(SpotifyAuthService.redirectUri)
                  .then(() => {
                    setCopiedRedirect(true);
                    showToast('Redirect URI copied');
                    window.setTimeout(() => setCopiedRedirect(false), 1800);
                  })
                  .catch(() => {});
              }}
              className="px-2 py-1 rounded bg-[#131923] border border-[#334155] hover:border-[#10B981] text-[10px] font-medium text-[#CBD5E1] flex items-center gap-1 shrink-0 cursor-pointer"
            >
              {copiedRedirect ? (
                <Check className="w-3 h-3 text-[#10B981]" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>{copiedRedirect ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          <button
            type="button"
            disabled={isAuthenticating}
            onClick={() => void startOAuthLogin()}
            className={`mt-3 w-full rounded-full bg-[#10B981] hover:bg-[#059669] text-[#052E16] font-semibold text-[13px] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
              mini ? 'h-10' : 'h-[46px]'
            }`}
          >
            <LogIn className="w-[18px] h-[18px]" />
            <span>Log in with Spotify</span>
          </button>

          <p className="mt-1.5 text-[11px] text-[#64748B] text-center leading-snug">
            Spotify blocks embedded sign-in, so login opens a quick Spotify
            popup and returns automatically.
          </p>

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
                <a
                  href="https://open.spotify.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 text-xs text-[#38BDF8] hover:bg-white/5 rounded-lg flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open App</span>
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const trackTitle = activeTrack?.title ?? 'Ready to Play';
  const trackArtist =
    activeTrack?.artist ??
    (activeDeviceName ? `Connected · ${activeDeviceName}` : 'Spotify Library');

  const renderTrackRow = (
    track: SpotifyTrackSummary,
    contextUri?: string,
  ) => {
    const isSelected = activeTrack?.uri === track.uri;
    return (
      <button
        key={`${track.id}-${track.uri}`}
        type="button"
        onClick={() => void playTrack(track, contextUri)}
        className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
          isSelected ? 'bg-[#10B981]/15' : 'hover:bg-[#131923]'
        }`}
      >
        {track.imageUrl ? (
          <img
            src={track.imageUrl}
            alt={track.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded object-cover bg-[#1E293B] shrink-0"
          />
        ) : (
          <div className="w-10 h-10 rounded bg-[#1E293B] flex items-center justify-center shrink-0">
            <Disc3
              className={`w-5 h-5 ${
                isSelected ? 'text-[#10B981]' : 'text-[#94A3B8]'
              }`}
            />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div
            className={`text-[13px] truncate ${
              isSelected
                ? 'text-[#10B981] font-semibold'
                : 'text-[#F8FAFC] font-medium'
            }`}
          >
            {track.title}
          </div>
          <div className="text-[11px] text-[#94A3B8] truncate">
            {track.artist}
            {track.durationLabel ? ` · ${track.durationLabel}` : ''}
          </div>
        </div>
        <Play
          className={`w-4 h-4 shrink-0 ${
            isSelected ? 'text-[#10B981]' : 'text-[#64748B]'
          }`}
        />
      </button>
    );
  };

  const renderCollectionRow = (col: SpotifyCollectionSummary) => (
    <button
      key={`${col.type}-${col.id}`}
      type="button"
      onClick={() => void openCollection(col)}
      className="w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-left hover:bg-[#131923] transition-colors cursor-pointer"
    >
      {col.imageUrl ? (
        <img
          src={col.imageUrl}
          alt={col.title}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="w-10 h-10 rounded object-cover bg-[#1E293B] shrink-0"
        />
      ) : (
        <div className="w-10 h-10 rounded bg-[#1E293B] flex items-center justify-center shrink-0">
          <ListMusic className="w-5 h-5 text-[#10B981]" />
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className="text-[13px] font-medium text-[#F8FAFC] truncate">
          {col.title}
        </div>
        <div className="text-[11px] text-[#94A3B8] truncate">
          {col.subtitle}
        </div>
      </div>
      <ChevronRight className="w-4 h-4 text-[#64748B] shrink-0" />
    </button>
  );

  return (
    <div className="w-full h-full bg-[#0B0F17] flex flex-col overflow-hidden">
      {/* Status Header */}
      <div
        className={`flex items-center gap-1.5 px-3 bg-[#131923] shrink-0 ${
          mini ? 'h-10' : 'h-12'
        }`}
      >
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
          title="Refresh Spotify library & playback"
          onClick={() => void loadLibraryAndPlayback(spotifyAccessToken)}
          disabled={isLoadingLibrary}
          className="w-7 h-7 flex items-center justify-center text-[#94A3B8] hover:text-white rounded-lg hover:bg-white/5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isLoadingLibrary ? 'animate-spin' : ''}`}
          />
        </button>
        <button
          type="button"
          onClick={logoutSpotifySession}
          className="px-2 py-1 text-[11px] text-[#94A3B8] hover:text-white rounded cursor-pointer"
        >
          Log out
        </button>
      </div>

      {/* Top View Tabs: Player / Library / Search */}
      <div className="px-3 pt-2 pb-1.5 flex items-center gap-1.5 border-b border-[#1E293B] shrink-0">
        {(
          [
            { id: 'player', label: 'Player', icon: Music },
            { id: 'library', label: 'Library', icon: Library },
            { id: 'search', label: 'Search', icon: Search },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = viewTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setViewTab(id)}
              className={`flex-1 flex items-center justify-center gap-1.5 h-8 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#10B981] text-[#052E16]'
                  : 'bg-[#131923] text-[#CBD5E1] hover:bg-[#1E293B]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Session / Spotify Access Warning */}
      {(sessionExpired || accessError) && (
        <div className="mx-3 mt-2 px-3 py-2 rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/40 flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-[11px] font-medium text-[#FDE68A] leading-snug break-words">
              {accessError
                ? `Spotify blocked access (${accessError})`
                : 'Spotify session expired — tap Reconnect to refresh'}
            </p>
            {accessError && (
              <p className="text-[10px] text-[#FCD34D]/85 leading-snug">
                In Spotify Developer Dashboard, ensure your Spotify account is
                listed under User Management and the app owner has Spotify
                Premium.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={reconnectSpotify}
            className="px-2.5 py-1 rounded bg-[#10B981] text-[#052E16] text-[11px] font-semibold shrink-0 cursor-pointer"
          >
            Reconnect
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {viewTab === 'player' && (
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col justify-between p-3">
            <div className="flex-1 flex flex-col items-center justify-center py-2">
              {activeTrack?.imageUrl ? (
                <img
                  src={activeTrack.imageUrl}
                  alt={trackTitle}
                  referrerPolicy="no-referrer"
                  className={`object-cover border border-[#334155] shadow-lg ${
                    mini
                      ? 'w-16 h-16 rounded-xl'
                      : 'w-[132px] h-[132px] rounded-[18px]'
                  }`}
                />
              ) : (
                <div
                  className={`bg-[#1E293B] border border-[#334155] flex items-center justify-center ${
                    mini
                      ? 'w-16 h-16 rounded-xl'
                      : 'w-[132px] h-[132px] rounded-[18px]'
                  }`}
                >
                  <Music
                    className={`text-[#10B981] ${
                      mini ? 'w-8 h-8' : 'w-14 h-14'
                    }`}
                  />
                </div>
              )}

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
                    void sendTransport({ method: 'POST', endpoint: 'previous' })
                  }
                  className="p-2 text-[#E2E8F0] hover:text-white hover:bg-white/5 rounded-full cursor-pointer"
                >
                  <SkipBack className={mini ? 'w-6 h-6' : 'w-8 h-8'} />
                </button>

                <button
                  type="button"
                  title={isPlaying ? 'Pause' : 'Play'}
                  onClick={() => void togglePlayPause()}
                  className={`rounded-full bg-[#10B981] hover:bg-[#059669] text-[#052E16] flex items-center justify-center cursor-pointer transition-colors ${
                    mini ? 'w-10 h-10' : 'w-14 h-14'
                  }`}
                >
                  {isPlaying ? (
                    <PauseCircle className={mini ? 'w-6 h-6' : 'w-9 h-9'} />
                  ) : (
                    <Play
                      className={`${mini ? 'w-6 h-6' : 'w-9 h-9'} fill-current`}
                    />
                  )}
                </button>

                <button
                  type="button"
                  title="Next track"
                  onClick={() =>
                    void sendTransport({ method: 'POST', endpoint: 'next' })
                  }
                  className="p-2 text-[#E2E8F0] hover:text-white hover:bg-white/5 rounded-full cursor-pointer"
                >
                  <SkipForward className={mini ? 'w-6 h-6' : 'w-8 h-8'} />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-center gap-3 shrink-0 pt-1">
              <button
                type="button"
                onClick={() => setViewTab('library')}
                className="flex items-center gap-1.5 text-xs font-medium text-[#10B981] hover:text-[#34D399] py-1.5 px-2.5 rounded-lg hover:bg-white/5 cursor-pointer"
              >
                <Library className="w-3.5 h-3.5" />
                <span>Library</span>
              </button>
              <button
                type="button"
                onClick={() => setViewTab('search')}
                className="flex items-center gap-1.5 text-xs font-medium text-[#E2E8F0] hover:text-white py-1.5 px-2.5 rounded-lg hover:bg-white/5 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Search</span>
              </button>
              <a
                href="https://open.spotify.com"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-xs font-medium text-[#38BDF8] hover:text-[#7DD3FC] py-1.5 px-2.5 rounded-lg hover:bg-white/5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Spotify</span>
              </a>
            </div>
          </div>
        )}

        {viewTab === 'library' && (
          <div className="flex-1 min-h-0 flex flex-col">
            {activeCollection ? (
              <>
                <div className="flex items-center gap-2.5 px-3 py-2 bg-[#131923] border-b border-[#1E293B] shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCollection(null);
                      setCollectionTracks([]);
                      setCollectionError(undefined);
                    }}
                    title="Back to library"
                    className="w-8 h-8 flex items-center justify-center rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[#F1F5F9] cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-semibold text-[#F8FAFC] truncate">
                      {activeCollection.title}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] truncate">
                      {activeCollection.subtitle}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void playCollection(activeCollection)}
                    className="px-3 py-1.5 rounded-full bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Play</span>
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
                  {isLoadingCollection ? (
                    <div className="h-full flex items-center justify-center py-8">
                      <div className="w-6 h-6 border-2 border-[#10B981] border-t-transparent rounded-full animate-spin" />
                    </div>
                  ) : collectionTracks.length > 0 ? (
                    collectionTracks.map((t) =>
                      renderTrackRow(t, activeCollection.uri),
                    )
                  ) : (
                    <div className="text-center text-xs text-[#94A3B8] py-8 px-4 space-y-2">
                      <p>
                        {collectionError
                          ? `Spotify blocked reading tracks (${collectionError}). Tap Play above to start it directly on Spotify Connect.`
                          : `No playable tracks found in this ${activeCollection.type}.`}
                      </p>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="px-3 py-2 flex items-center gap-1.5 border-b border-[#1E293B] shrink-0 overflow-x-auto">
                  {(
                    [
                      { id: 'liked', label: 'Liked', icon: Heart },
                      { id: 'playlists', label: 'Playlists', icon: ListMusic },
                      { id: 'albums', label: 'Albums', icon: Disc3 },
                      { id: 'recent', label: 'Recent', icon: History },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => {
                    const active = libraryTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setLibraryTab(id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 shrink-0 cursor-pointer ${
                          active
                            ? 'bg-[#1E293B] text-[#10B981]'
                            : 'text-[#94A3B8] hover:text-white hover:bg-[#131923]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
                  {isLoadingLibrary ? (
                    <div className="h-full flex flex-col items-center justify-center gap-2 py-8">
                      <div className="w-6 h-6 border-2 border-[#10B981] border-t-transparent rounded-full animate-spin" />
                      <span className="text-xs text-[#94A3B8]">
                        Loading your Spotify library...
                      </span>
                    </div>
                  ) : (
                    <>
                      {libraryTab === 'liked' &&
                        (likedTracks.length > 0 ? (
                          likedTracks.map((t) => renderTrackRow(t))
                        ) : (
                          <div className="text-center text-xs text-[#94A3B8] py-8 px-4 space-y-3">
                            <p>
                              {likedError
                                ? `Could not load liked songs (${likedError}).`
                                : 'No liked songs found yet. Check Playlists or Recent, or tap Refresh.'}
                            </p>
                            {likedError && (
                              <button
                                type="button"
                                onClick={reconnectSpotify}
                                className="px-3 py-1.5 rounded-full bg-[#10B981] text-[#052E16] text-xs font-semibold cursor-pointer"
                              >
                                Reconnect Spotify
                              </button>
                            )}
                          </div>
                        ))}

                      {libraryTab === 'playlists' &&
                        (playlists.length > 0 ? (
                          playlists.map((pl) => renderCollectionRow(pl))
                        ) : (
                          <div className="text-center text-xs text-[#94A3B8] py-8 px-4 space-y-3">
                            <p>
                              {playlistsError
                                ? `Could not load playlists (${playlistsError}).`
                                : 'No playlists found on this Spotify account yet.'}
                            </p>
                            <button
                              type="button"
                              onClick={reconnectSpotify}
                              className="px-3 py-1.5 rounded-full bg-[#10B981] text-[#052E16] text-xs font-semibold cursor-pointer"
                            >
                              Reconnect Spotify
                            </button>
                          </div>
                        ))}

                      {libraryTab === 'albums' &&
                        (albums.length > 0 ? (
                          albums.map((alb) => renderCollectionRow(alb))
                        ) : (
                          <div className="text-center text-xs text-[#94A3B8] py-8 px-4 space-y-3">
                            <p>
                              {albumsError
                                ? `Could not load albums (${albumsError}).`
                                : 'No saved albums found yet.'}
                            </p>
                            <button
                              type="button"
                              onClick={reconnectSpotify}
                              className="px-3 py-1.5 rounded-full bg-[#10B981] text-[#052E16] text-xs font-semibold cursor-pointer"
                            >
                              Reconnect Spotify
                            </button>
                          </div>
                        ))}

                      {libraryTab === 'recent' &&
                        (recentTracks.length > 0 ? (
                          recentTracks.map((t) => renderTrackRow(t))
                        ) : (
                          <div className="text-center text-xs text-[#94A3B8] py-8 px-4 space-y-3">
                            <p>
                              {recentError
                                ? `Could not load recent tracks (${recentError}).`
                                : 'No recently played tracks found.'}
                            </p>
                            {recentError && (
                              <button
                                type="button"
                                onClick={reconnectSpotify}
                                className="px-3 py-1.5 rounded-full bg-[#10B981] text-[#052E16] text-xs font-semibold cursor-pointer"
                              >
                                Reconnect Spotify
                              </button>
                            )}
                          </div>
                        ))}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {viewTab === 'search' && (
          <div className="flex-1 min-h-0 flex flex-col">
            <form
              onSubmit={(e) => void handleSearch(e)}
              className="px-3 pt-2 pb-2 flex items-center gap-2 border-b border-[#1E293B] shrink-0"
            >
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search songs, artists, playlists..."
                className="flex-1 min-w-0 px-3 py-2 text-[13px] bg-[#131923] border border-[#334155] rounded-[10px] text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#10B981]"
              />
              <button
                type="submit"
                disabled={isSearching}
                className="h-9 px-3 rounded-full bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
              >
                {isSearching ? (
                  <span className="w-3.5 h-3.5 border-2 border-[#052E16] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                <span>Search</span>
              </button>
            </form>

            <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-3">
              {isSearching ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 py-8">
                  <div className="w-6 h-6 border-2 border-[#10B981] border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs text-[#94A3B8]">
                    Searching Spotify...
                  </span>
                </div>
              ) : !hasSearched ? (
                <div className="text-center text-xs text-[#94A3B8] py-8 px-4">
                  Search Spotify for tracks, albums, or playlists to play.
                </div>
              ) : searchError ? (
                <div className="text-center text-xs text-[#FDE68A] py-8 px-4">
                  Spotify search failed ({searchError}).
                </div>
              ) : searchTracks.length === 0 && searchCollections.length === 0 ? (
                <div className="text-center text-xs text-[#94A3B8] py-8 px-4">
                  No Spotify results found for &quot;{searchQuery}&quot;.
                </div>
              ) : (
                <>
                  {searchTracks.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                        Tracks
                      </div>
                      <div className="space-y-1">
                        {searchTracks.map((t) => renderTrackRow(t))}
                      </div>
                    </div>
                  )}

                  {searchCollections.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                        Playlists &amp; Albums
                      </div>
                      <div className="space-y-1">
                        {searchCollections.map((col) =>
                          renderCollectionRow(col),
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

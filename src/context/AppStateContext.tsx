import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  ApiKeyManager,
  DEFAULT_SAMPLE_VLC_MEDIA,
  DEFAULT_VLC_DEEP_LINK,
  DEFAULT_YOUTUBE_VIDEO_ID,
} from '../services/apiKeyManager';

export type ActiveApp = 'defaultView' | 'map' | 'spotify' | 'youtube' | 'vlc';
export type MediaApp = 'vlc' | 'spotify' | 'youtube';

interface AppStateContextValue {
  activeApp: ActiveApp;
  currentMediaApp: MediaApp;
  mapsApiKey: string;
  customMapsApiKey: string;
  hasMapsApiKey: boolean;
  hasProvisionedMapsKey: boolean;
  vlcMediaSource: string;
  vlcMediaTitle: string | null;
  vlcDeepLink: string;
  spotifyClientId: string;
  spotifyAccessToken: string;
  spotifyDisplayName: string;
  isSpotifyLoggedIn: boolean;
  youtubeApiKey: string;
  youtubeVideoId: string;
  settingsLoaded: boolean;
  isNavigationSpeaking: boolean;
  isSettingsOpen: boolean;
  toastMessage: string | null;
  setNavigationSpeaking: (speaking: boolean) => void;
  openSettings: () => void;
  closeSettings: () => void;
  showToast: (message: string) => void;
  loadSettings: () => void;
  saveWorkbenchSettings: (params: {
    mapsKey: string;
    spotifyClientId?: string;
    vlcSource: string;
    vlcDeepLink: string;
  }) => void;
  clearWorkbenchSettings: () => void;
  loginSpotifySession: (params: {
    clientId: string;
    accessToken: string;
    displayName: string;
  }) => void;
  logoutSpotifySession: () => void;
  setYoutubeApiKey: (key: string) => void;
  setYoutubeVideoId: (videoId: string) => void;
  setVlcMediaSource: (source: string, title?: string) => void;
  maximize: (app: ActiveApp) => void;
  minimize: () => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

const PROVISIONED_MAPS_KEY = (
  import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? ''
).trim();

export const AppStateProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [activeApp, setActiveApp] = useState<ActiveApp>('defaultView');
  const [currentMediaApp, setCurrentMediaApp] = useState<MediaApp>('vlc');

  const [customMapsApiKey, setCustomMapsApiKeyState] = useState('');
  const [mapsApiKey, setMapsApiKeyState] = useState(PROVISIONED_MAPS_KEY);
  const [vlcMediaSource, setVlcMediaSourceState] = useState(
    DEFAULT_SAMPLE_VLC_MEDIA,
  );
  const [vlcMediaTitle, setVlcMediaTitle] = useState<string | null>(null);
  const [vlcDeepLink, setVlcDeepLinkState] = useState(DEFAULT_VLC_DEEP_LINK);

  const [spotifyClientId, setSpotifyClientId] = useState('');
  const [spotifyAccessToken, setSpotifyAccessToken] = useState('');
  const [spotifyDisplayName, setSpotifyDisplayName] = useState('');

  const [youtubeApiKey, setYoutubeApiKeyState] = useState('');
  const [youtubeVideoId, setYoutubeVideoIdState] = useState(
    DEFAULT_YOUTUBE_VIDEO_ID,
  );

  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [isNavigationSpeaking, setIsNavigationSpeaking] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const loadSettings = useCallback(() => {
    const storedMapsKey = ApiKeyManager.getMapsKey()?.trim() ?? '';
    const storedVlcSource = ApiKeyManager.getVlcUrl()?.trim() ?? '';
    const storedVlcLink = ApiKeyManager.getVlcDeepLink()?.trim() ?? '';
    const storedSpotifyId = ApiKeyManager.getSpotifyClientId()?.trim() ?? '';
    const storedSpotifyToken =
      ApiKeyManager.getSpotifyAccessToken()?.trim() ?? '';
    const storedSpotifyName =
      ApiKeyManager.getSpotifyDisplayName()?.trim() ?? '';
    const storedYoutubeKey = ApiKeyManager.getYoutubeApiKey()?.trim() ?? '';
    const storedYoutubeVideoId =
      ApiKeyManager.getYoutubeVideoId()?.trim() ?? '';

    setCustomMapsApiKeyState(storedMapsKey);
    setMapsApiKeyState(storedMapsKey || PROVISIONED_MAPS_KEY);
    setVlcMediaSourceState(storedVlcSource || DEFAULT_SAMPLE_VLC_MEDIA);
    setVlcMediaTitle(null);
    setVlcDeepLinkState(storedVlcLink || DEFAULT_VLC_DEEP_LINK);
    setSpotifyClientId(storedSpotifyId);
    setSpotifyAccessToken(storedSpotifyToken);
    setSpotifyDisplayName(storedSpotifyName);
    setYoutubeApiKeyState(storedYoutubeKey);
    setYoutubeVideoIdState(storedYoutubeVideoId || DEFAULT_YOUTUBE_VIDEO_ID);
    setSettingsLoaded(true);
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const saveWorkbenchSettings = useCallback(
    (params: {
      mapsKey: string;
      spotifyClientId?: string;
      vlcSource: string;
      vlcDeepLink: string;
    }) => {
      const cleanMaps = params.mapsKey.trim();
      const cleanVlcSource =
        params.vlcSource.trim() || DEFAULT_SAMPLE_VLC_MEDIA;
      const cleanVlcDeepLink =
        params.vlcDeepLink.trim() || DEFAULT_VLC_DEEP_LINK;

      ApiKeyManager.saveMapsKey(cleanMaps);
      if (params.spotifyClientId !== undefined) {
        ApiKeyManager.saveSpotifyClientId(params.spotifyClientId);
      }
      ApiKeyManager.saveVlcUrl(cleanVlcSource);
      ApiKeyManager.saveVlcDeepLink(cleanVlcDeepLink);
      loadSettings();
    },
    [loadSettings],
  );

  const clearWorkbenchSettings = useCallback(() => {
    ApiKeyManager.clearWorkbenchSettings();
    loadSettings();
  }, [loadSettings]);

  const loginSpotifySession = useCallback(
    (params: { clientId: string; accessToken: string; displayName: string }) => {
      const clientId = params.clientId.trim();
      const accessToken = params.accessToken.trim();
      const displayName = params.displayName.trim();
      setSpotifyClientId(clientId);
      setSpotifyAccessToken(accessToken);
      setSpotifyDisplayName(displayName);
      ApiKeyManager.saveSpotifySession({ clientId, accessToken, displayName });
    },
    [],
  );

  const logoutSpotifySession = useCallback(() => {
    setSpotifyAccessToken('');
    setSpotifyDisplayName('');
    ApiKeyManager.clearSpotifySession();
  }, []);

  const setYoutubeApiKey = useCallback((key: string) => {
    const clean = key.trim();
    setYoutubeApiKeyState(clean);
    ApiKeyManager.saveYoutubeApiKey(clean);
  }, []);

  const setYoutubeVideoId = useCallback((videoId: string) => {
    const clean = videoId.trim();
    if (!clean) return;
    setYoutubeVideoIdState(clean);
    ApiKeyManager.saveYoutubeVideoId(clean);
  }, []);

  const setVlcMediaSource = useCallback((source: string, title?: string) => {
    const clean = source.trim();
    if (!clean) return;
    setVlcMediaSourceState(clean);
    setVlcMediaTitle(title ?? null);
  }, []);

  const maximize = useCallback((app: ActiveApp) => {
    setActiveApp(app);
  }, []);

  const minimize = useCallback(() => {
    setActiveApp((prev) => {
      if (prev === 'spotify') setCurrentMediaApp('spotify');
      else if (prev === 'youtube') setCurrentMediaApp('youtube');
      else if (prev === 'vlc') setCurrentMediaApp('vlc');
      return 'defaultView';
    });
  }, []);

  return (
    <AppStateContext.Provider
      value={{
        activeApp,
        currentMediaApp,
        mapsApiKey,
        customMapsApiKey,
        hasMapsApiKey: mapsApiKey.trim().length > 0,
        hasProvisionedMapsKey: PROVISIONED_MAPS_KEY.length > 0,
        vlcMediaSource,
        vlcMediaTitle,
        vlcDeepLink,
        spotifyClientId,
        spotifyAccessToken,
        spotifyDisplayName,
        isSpotifyLoggedIn: spotifyAccessToken.trim().length > 0,
        youtubeApiKey,
        youtubeVideoId,
        settingsLoaded,
        isNavigationSpeaking,
        isSettingsOpen,
        toastMessage,
        setNavigationSpeaking: setIsNavigationSpeaking,
        openSettings: () => setIsSettingsOpen(true),
        closeSettings: () => setIsSettingsOpen(false),
        showToast,
        loadSettings,
        saveWorkbenchSettings,
        clearWorkbenchSettings,
        loginSpotifySession,
        logoutSpotifySession,
        setYoutubeApiKey,
        setYoutubeVideoId,
        setVlcMediaSource,
        maximize,
        minimize,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
};

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used within AppStateProvider');
  }
  return ctx;
}

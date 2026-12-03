export const DEFAULT_SAMPLE_VLC_MEDIA =
  'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
export const DEFAULT_VLC_DEEP_LINK = 'vlc://';
export const DEFAULT_SPOTIFY_REDIRECT_URI =
  typeof window !== 'undefined'
    ? `${window.location.origin}/`
    : 'navmedia://callback';
export const DEFAULT_YOUTUBE_VIDEO_ID = 'jfKfPfyJRdk';

const KEYS = {
  mapsKey: 'google_maps_api_key',
  vlcMediaSource: 'default_vlc_url',
  vlcDeepLink: 'vlc_deep_link',
  spotifyClientId: 'spotify_client_id',
  spotifyToken: 'spotify_access_token',
  spotifyDisplayName: 'spotify_display_name',
  youtubeApiKey: 'youtube_data_api_key',
  youtubeVideoId: 'youtube_last_video_id',
} as const;

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / iframe restrictions
  }
}

function safeDelete(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage restrictions
  }
}

export const ApiKeyManager = {
  saveMapsKey(key: string): void {
    safeSet(KEYS.mapsKey, key);
  },

  getMapsKey(): string | null {
    return safeGet(KEYS.mapsKey);
  },

  saveVlcUrl(source: string): void {
    safeSet(KEYS.vlcMediaSource, source);
  },

  getVlcUrl(): string | null {
    return safeGet(KEYS.vlcMediaSource);
  },

  saveVlcDeepLink(scheme: string): void {
    safeSet(KEYS.vlcDeepLink, scheme);
  },

  getVlcDeepLink(): string | null {
    return safeGet(KEYS.vlcDeepLink);
  },

  saveSpotifySession(params: {
    clientId: string;
    accessToken: string;
    displayName: string;
  }): void {
    safeSet(KEYS.spotifyClientId, params.clientId);
    safeSet(KEYS.spotifyToken, params.accessToken);
    safeSet(KEYS.spotifyDisplayName, params.displayName);
  },

  clearSpotifySession(): void {
    safeDelete(KEYS.spotifyToken);
    safeDelete(KEYS.spotifyDisplayName);
  },

  saveSpotifyClientId(clientId: string): void {
    const clean = clientId.trim();
    if (clean) {
      safeSet(KEYS.spotifyClientId, clean);
    } else {
      safeDelete(KEYS.spotifyClientId);
    }
  },

  getSpotifyClientId(): string | null {
    return safeGet(KEYS.spotifyClientId);
  },

  getSpotifyAccessToken(): string | null {
    return safeGet(KEYS.spotifyToken);
  },

  getSpotifyDisplayName(): string | null {
    return safeGet(KEYS.spotifyDisplayName);
  },

  saveYoutubeApiKey(key: string): void {
    safeSet(KEYS.youtubeApiKey, key);
  },

  getYoutubeApiKey(): string | null {
    return safeGet(KEYS.youtubeApiKey);
  },

  saveYoutubeVideoId(videoId: string): void {
    safeSet(KEYS.youtubeVideoId, videoId);
  },

  getYoutubeVideoId(): string | null {
    return safeGet(KEYS.youtubeVideoId);
  },

  clearWorkbenchSettings(): void {
    safeDelete(KEYS.mapsKey);
    safeDelete(KEYS.spotifyClientId);
    safeDelete(KEYS.vlcMediaSource);
    safeDelete(KEYS.vlcDeepLink);
  },
};

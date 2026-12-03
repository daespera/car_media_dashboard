import { Capacitor } from '@capacitor/core';

export const SPOTIFY_APK_REDIRECT_URI = 'navmedia://callback';

export interface SpotifyTrackSummary {
  id: string;
  title: string;
  artist: string;
  album?: string;
  albumId?: string;
  albumUri?: string;
  uri: string;
  imageUrl?: string;
  durationLabel?: string;
}

export interface SpotifyCollectionSummary {
  id: string;
  title: string;
  subtitle: string;
  uri: string;
  type: 'playlist' | 'album';
  imageUrl?: string;
  trackCount?: number;
}

export interface SpotifyLibraryData {
  likedTracks: SpotifyTrackSummary[];
  playlists: SpotifyCollectionSummary[];
  albums: SpotifyCollectionSummary[];
  recentTracks: SpotifyTrackSummary[];
  unauthorized: boolean;
  needsReconnect: boolean;
  accessError?: string;
  playlistsError?: string;
  albumsError?: string;
  likedError?: string;
  recentError?: string;
}

export interface SpotifyPlaybackState {
  isPlaying: boolean;
  track: SpotifyTrackSummary | null;
  deviceName?: string;
}

const SCOPES = [
  'user-read-private',
  'user-read-email',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-library-read',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-read-recently-played',
];

interface RawSpotifyImage {
  url?: string;
}

interface RawSpotifyTrack {
  id?: string;
  name?: string;
  uri?: string;
  duration_ms?: number;
  artists?: Array<{ name?: string }>;
  album?: {
    id?: string;
    name?: string;
    uri?: string;
    total_tracks?: number;
    images?: RawSpotifyImage[];
  };
}

function formatDurationMs(ms?: number): string | undefined {
  if (typeof ms !== 'number' || ms <= 0) return undefined;
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function pickSpotifyImage(images?: RawSpotifyImage[]): string | undefined {
  if (!Array.isArray(images) || images.length === 0) return undefined;
  const preferred = images[1]?.url ?? images[0]?.url;
  if (typeof preferred === 'string' && preferred.startsWith('https://')) {
    return preferred;
  }
  return undefined;
}

function mapTrack(
  raw: RawSpotifyTrack | null | undefined,
  fallbackAlbum?: string,
  fallbackImageUrl?: string,
): SpotifyTrackSummary | null {
  if (!raw) return null;
  const uri = raw.uri || (raw.id ? `spotify:track:${raw.id}` : '');
  if (!uri) return null;
  const title = raw.name?.trim() || 'Unknown Track';
  const artist =
    raw.artists
      ?.map((a) => a.name?.trim())
      .filter(Boolean)
      .join(', ') || 'Artist';
  return {
    id: raw.id || uri,
    title,
    artist,
    album: raw.album?.name ?? fallbackAlbum,
    albumId: raw.album?.id,
    albumUri:
      raw.album?.uri ||
      (raw.album?.id ? `spotify:album:${raw.album.id}` : undefined),
    uri,
    imageUrl: pickSpotifyImage(raw.album?.images) ?? fallbackImageUrl,
    durationLabel: formatDurationMs(raw.duration_ms),
  };
}

async function spotifyGet<T>(
  url: string,
  accessToken: string,
): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
  errorMessage?: string;
}> {
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      let errorMessage: string | undefined;
      try {
        const rawText = await response.text();
        if (rawText) {
          try {
            const errJson = JSON.parse(rawText) as {
              error?: { message?: string } | string;
              error_description?: string;
            };
            if (typeof errJson?.error === 'string') {
              errorMessage = errJson.error;
            } else {
              errorMessage =
                errJson?.error?.message || errJson?.error_description;
            }
          } catch {
            // Spotify returns plain text for some 403 responses (e.g. Developer Dashboard allowlist)
            errorMessage = rawText.trim().slice(0, 220);
          }
        }
      } catch {
        // Ignore unreadable error body
      }
      return { ok: false, status: response.status, data: null, errorMessage };
    }
    const data = (await response.json()) as T;
    return { ok: true, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: null, errorMessage: 'Network error' };
  }
}

export const SpotifyAuthService = {
  get redirectUri(): string {
    if (Capacitor.isNativePlatform()) {
      return SPOTIFY_APK_REDIRECT_URI;
    }
    if (typeof window !== 'undefined') {
      return `${window.location.origin}/`;
    }
    return SPOTIFY_APK_REDIRECT_URI;
  },

  generateCodeVerifier(): string {
    const chars =
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
    const bytes = new Uint8Array(64);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => chars[b % chars.length]).join('');
  },

  async createCodeChallenge(verifier: string): Promise<string> {
    const data = new TextEncoder().encode(verifier);
    const digest = await window.crypto.subtle.digest('SHA-256', data);
    const base64 = btoa(String.fromCharCode(...new Uint8Array(digest)));
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },

  buildAuthorizationUrl(params: {
    clientId: string;
    codeChallenge: string;
    redirectUri?: string;
    state?: string;
    showDialog?: boolean;
  }): string {
    const url = new URL('https://accounts.spotify.com/authorize');
    url.searchParams.set('client_id', params.clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', params.redirectUri ?? this.redirectUri);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('scope', SCOPES.join(' '));
    if (params.showDialog !== false) {
      url.searchParams.set('show_dialog', 'true');
    }
    if (params.state) {
      url.searchParams.set('state', params.state);
    }
    return url.toString();
  },

  async exchangeCodeForToken(params: {
    clientId: string;
    code: string;
    codeVerifier: string;
    redirectUri?: string;
  }): Promise<{ accessToken: string; grantedScopes: string[] } | null> {
    try {
      const body = new URLSearchParams({
        client_id: params.clientId,
        grant_type: 'authorization_code',
        code: params.code,
        redirect_uri: params.redirectUri ?? this.redirectUri,
        code_verifier: params.codeVerifier,
      });

      const response = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });

      if (!response.ok) return null;
      const json = (await response.json()) as {
        access_token?: string;
        scope?: string;
      };
      if (!json.access_token) return null;
      const grantedScopes = (json.scope ?? '')
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        accessToken: json.access_token,
        grantedScopes,
      };
    } catch {
      return null;
    }
  },

  async fetchProfileDisplayName(accessToken: string): Promise<string | null> {
    const res = await spotifyGet<{ display_name?: string; id?: string }>(
      'https://api.spotify.com/v1/me',
      accessToken,
    );
    if (!res.ok || !res.data) return null;
    return res.data.display_name || res.data.id || 'Spotify Listener';
  },

  async fetchSavedTracks(accessToken: string): Promise<SpotifyTrackSummary[]> {
    const res = await spotifyGet<{
      items?: Array<{ track?: RawSpotifyTrack; item?: RawSpotifyTrack }>;
    }>('https://api.spotify.com/v1/me/tracks?limit=25', accessToken);
    if (!res.ok || !res.data) return [];
    const tracks: SpotifyTrackSummary[] = [];
    for (const row of res.data.items ?? []) {
      const mapped = mapTrack(row.track ?? row.item);
      if (mapped) tracks.push(mapped);
    }
    return tracks;
  },

  async fetchLibrary(accessToken: string): Promise<SpotifyLibraryData> {
    const [likedRes, playlistsRes, albumsRes, recentRes] = await Promise.all([
      spotifyGet<{
        items?: Array<{ track?: RawSpotifyTrack; item?: RawSpotifyTrack }>;
      }>('https://api.spotify.com/v1/me/tracks?limit=20', accessToken),
      spotifyGet<{
        items?: Array<{
          id?: string;
          name?: string;
          uri?: string;
          images?: RawSpotifyImage[];
          owner?: { display_name?: string; id?: string };
          tracks?: { total?: number };
          items?: { total?: number };
        } | null>;
      }>('https://api.spotify.com/v1/me/playlists?limit=20', accessToken),
      spotifyGet<{
        items?: Array<{
          album?: {
            id?: string;
            name?: string;
            uri?: string;
            total_tracks?: number;
            images?: RawSpotifyImage[];
            artists?: Array<{ name?: string }>;
          };
        } | null>;
      }>('https://api.spotify.com/v1/me/albums?limit=20', accessToken),
      spotifyGet<{
        items?: Array<{ track?: RawSpotifyTrack; item?: RawSpotifyTrack }>;
      }>(
        'https://api.spotify.com/v1/me/player/recently-played?limit=20',
        accessToken,
      ),
    ]);

    const unauthorized =
      likedRes.status === 401 ||
      playlistsRes.status === 401 ||
      albumsRes.status === 401 ||
      recentRes.status === 401;

    const first403 = [
      { label: 'Liked songs', res: likedRes },
      { label: 'Playlists', res: playlistsRes },
      { label: 'Albums', res: albumsRes },
      { label: 'Recent tracks', res: recentRes },
    ].find((entry) => entry.res.status === 403);

    const accessError = first403
      ? `${first403.label}: ${first403.res.errorMessage || 'HTTP 403 Forbidden'}`
      : undefined;

    const needsReconnect = unauthorized || Boolean(first403);

    const likedTracks: SpotifyTrackSummary[] = [];
    for (const row of likedRes.data?.items ?? []) {
      const mapped = mapTrack(row.track ?? row.item);
      if (mapped) likedTracks.push(mapped);
    }

    const playlists: SpotifyCollectionSummary[] = [];
    for (const pl of playlistsRes.data?.items ?? []) {
      if (!pl || !pl.id) continue;
      const uri = pl.uri || `spotify:playlist:${pl.id}`;
      const count = pl.items?.total ?? pl.tracks?.total;
      const owner =
        pl.owner?.display_name?.trim() || pl.owner?.id?.trim() || 'Spotify';
      playlists.push({
        id: pl.id,
        title: pl.name?.trim() || 'Untitled Playlist',
        subtitle:
          typeof count === 'number' ? `${owner} · ${count} tracks` : owner,
        uri,
        type: 'playlist',
        imageUrl: pickSpotifyImage(pl.images),
        trackCount: count,
      });
    }

    const albums: SpotifyCollectionSummary[] = [];
    const seenAlbumIds = new Set<string>();
    for (const entry of albumsRes.data?.items ?? []) {
      const alb = entry?.album;
      if (!alb?.id) continue;
      const uri = alb.uri || `spotify:album:${alb.id}`;
      seenAlbumIds.add(alb.id);
      const artist =
        alb.artists
          ?.map((a) => a.name?.trim())
          .filter(Boolean)
          .join(', ') || 'Artist';
      albums.push({
        id: alb.id,
        title: alb.name?.trim() || 'Album',
        subtitle:
          typeof alb.total_tracks === 'number'
            ? `${artist} · ${alb.total_tracks} tracks`
            : artist,
        uri,
        type: 'album',
        imageUrl: pickSpotifyImage(alb.images),
        trackCount: alb.total_tracks,
      });
    }

    const seenRecent = new Set<string>();
    const recentTracks: SpotifyTrackSummary[] = [];
    for (const row of recentRes.data?.items ?? []) {
      const mapped = mapTrack(row.track ?? row.item);
      if (mapped && !seenRecent.has(mapped.id)) {
        seenRecent.add(mapped.id);
        recentTracks.push(mapped);
      }
    }

    // If the user has no explicitly saved albums in Spotify, surface unique albums
    // from their Liked and Recently Played songs so the Albums tab stays useful.
    if (albums.length === 0 && !albumsRes.errorMessage) {
      for (const track of [...likedTracks, ...recentTracks]) {
        if (!track.albumId || !track.album || seenAlbumIds.has(track.albumId)) {
          continue;
        }
        seenAlbumIds.add(track.albumId);
        albums.push({
          id: track.albumId,
          title: track.album,
          subtitle: `${track.artist} · From your tracks`,
          uri: track.albumUri || `spotify:album:${track.albumId}`,
          type: 'album',
          imageUrl: track.imageUrl,
        });
      }
    }

    return {
      likedTracks,
      playlists,
      albums,
      recentTracks,
      unauthorized,
      needsReconnect,
      accessError,
      playlistsError: !playlistsRes.ok
        ? playlistsRes.errorMessage || `HTTP ${playlistsRes.status}`
        : undefined,
      albumsError: !albumsRes.ok
        ? albumsRes.errorMessage || `HTTP ${albumsRes.status}`
        : undefined,
      likedError: !likedRes.ok
        ? likedRes.errorMessage || `HTTP ${likedRes.status}`
        : undefined,
      recentError: !recentRes.ok
        ? recentRes.errorMessage || `HTTP ${recentRes.status}`
        : undefined,
    };
  },

  async fetchCollectionTracks(params: {
    accessToken: string;
    collection: SpotifyCollectionSummary;
  }): Promise<{
    tracks: SpotifyTrackSummary[];
    unauthorized: boolean;
    errorMessage?: string;
  }> {
    const { accessToken, collection } = params;
    if (collection.type === 'playlist') {
      type PlaylistItemsResp = {
        items?: Array<{
          item?: RawSpotifyTrack | null;
          track?: RawSpotifyTrack | null;
        }>;
      };

      // Try Spotify 2026 /items endpoint first, then fall back to /tracks
      let res = await spotifyGet<PlaylistItemsResp>(
        `https://api.spotify.com/v1/playlists/${encodeURIComponent(collection.id)}/items?limit=30`,
        accessToken,
      );
      if (!res.ok && res.status !== 401) {
        res = await spotifyGet<PlaylistItemsResp>(
          `https://api.spotify.com/v1/playlists/${encodeURIComponent(collection.id)}/tracks?limit=30`,
          accessToken,
        );
      }

      if (res.status === 401) return { tracks: [], unauthorized: true };
      if (!res.ok) {
        return {
          tracks: [],
          unauthorized: false,
          errorMessage: res.errorMessage || `HTTP ${res.status}`,
        };
      }

      const tracks: SpotifyTrackSummary[] = [];
      for (const row of res.data?.items ?? []) {
        const mapped = mapTrack(
          row.item ?? row.track,
          collection.title,
          collection.imageUrl,
        );
        if (mapped) tracks.push(mapped);
      }
      return { tracks, unauthorized: false };
    }

    const res = await spotifyGet<{ items?: RawSpotifyTrack[] }>(
      `https://api.spotify.com/v1/albums/${encodeURIComponent(collection.id)}/tracks?limit=30`,
      accessToken,
    );
    if (res.status === 401) return { tracks: [], unauthorized: true };
    if (!res.ok) {
      return {
        tracks: [],
        unauthorized: false,
        errorMessage: res.errorMessage || `HTTP ${res.status}`,
      };
    }
    const tracks: SpotifyTrackSummary[] = [];
    for (const item of res.data?.items ?? []) {
      const mapped = mapTrack(item, collection.title, collection.imageUrl);
      if (mapped) tracks.push(mapped);
    }
    return { tracks, unauthorized: false };
  },

  async searchSpotify(params: {
    accessToken: string;
    query: string;
  }): Promise<{
    tracks: SpotifyTrackSummary[];
    collections: SpotifyCollectionSummary[];
    unauthorized: boolean;
    errorMessage?: string;
  }> {
    const trimmed = params.query.trim();
    if (!trimmed) return { tracks: [], collections: [], unauthorized: false };

    const url = new URL('https://api.spotify.com/v1/search');
    url.searchParams.set('q', trimmed);
    url.searchParams.set('type', 'track,playlist,album');
    url.searchParams.set('limit', '10');

    const res = await spotifyGet<{
      tracks?: { items?: RawSpotifyTrack[] };
      playlists?: {
        items?: Array<{
          id?: string;
          name?: string;
          uri?: string;
          images?: RawSpotifyImage[];
          owner?: { display_name?: string };
          tracks?: { total?: number };
          items?: { total?: number };
        } | null>;
      };
      albums?: {
        items?: Array<{
          id?: string;
          name?: string;
          uri?: string;
          total_tracks?: number;
          images?: RawSpotifyImage[];
          artists?: Array<{ name?: string }>;
        } | null>;
      };
    }>(url.toString(), params.accessToken);

    if (res.status === 401) {
      return { tracks: [], collections: [], unauthorized: true };
    }
    if (!res.ok || !res.data) {
      return {
        tracks: [],
        collections: [],
        unauthorized: false,
        errorMessage: res.errorMessage,
      };
    }

    const tracks: SpotifyTrackSummary[] = [];
    for (const t of res.data.tracks?.items ?? []) {
      const mapped = mapTrack(t);
      if (mapped) tracks.push(mapped);
    }

    const collections: SpotifyCollectionSummary[] = [];
    for (const pl of res.data.playlists?.items ?? []) {
      if (!pl?.id) continue;
      collections.push({
        id: pl.id,
        title: pl.name?.trim() || 'Playlist',
        subtitle: `Playlist · ${pl.owner?.display_name?.trim() || 'Spotify'}`,
        uri: pl.uri || `spotify:playlist:${pl.id}`,
        type: 'playlist',
        imageUrl: pickSpotifyImage(pl.images),
        trackCount: pl.items?.total ?? pl.tracks?.total,
      });
    }
    for (const alb of res.data.albums?.items ?? []) {
      if (!alb?.id) continue;
      const artist =
        alb.artists
          ?.map((a) => a.name?.trim())
          .filter(Boolean)
          .join(', ') || 'Artist';
      collections.push({
        id: alb.id,
        title: alb.name?.trim() || 'Album',
        subtitle: `Album · ${artist}`,
        uri: alb.uri || `spotify:album:${alb.id}`,
        type: 'album',
        imageUrl: pickSpotifyImage(alb.images),
        trackCount: alb.total_tracks,
      });
    }

    return { tracks, collections, unauthorized: false };
  },

  async fetchPlaybackState(
    accessToken: string,
  ): Promise<SpotifyPlaybackState | null> {
    const res = await spotifyGet<{
      is_playing?: boolean;
      device?: { name?: string };
      item?: RawSpotifyTrack | null;
    }>('https://api.spotify.com/v1/me/player', accessToken);

    if (!res.ok || !res.data) return null;
    return {
      isPlaying: Boolean(res.data.is_playing),
      track: mapTrack(res.data.item),
      deviceName: res.data.device?.name,
    };
  },

  async sendPlayerCommand(params: {
    accessToken: string;
    method: 'PUT' | 'POST';
    endpoint: string;
    body?: Record<string, unknown>;
  }): Promise<{ ok: boolean; status: number; errorMessage?: string }> {
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${params.accessToken}`,
      };
      if (params.body) {
        headers['Content-Type'] = 'application/json';
      }

      const response = await fetch(
        `https://api.spotify.com/v1/me/player/${params.endpoint}`,
        {
          method: params.method,
          headers,
          body: params.body ? JSON.stringify(params.body) : undefined,
        },
      );
      let errorMessage: string | undefined;
      if (!response.ok) {
        try {
          const rawText = await response.text();
          if (rawText) {
            try {
              const errJson = JSON.parse(rawText) as {
                error?: { message?: string };
              };
              errorMessage = errJson?.error?.message;
            } catch {
              errorMessage = rawText.trim().slice(0, 180);
            }
          }
        } catch {
          // Ignore unreadable body
        }
      }
      return { ok: response.ok, status: response.status, errorMessage };
    } catch {
      return { ok: false, status: 0 };
    }
  },
};

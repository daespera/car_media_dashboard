export interface SpotifyTrackSummary {
  id: string;
  title: string;
  artist: string;
  uri: string;
}

const SCOPES = [
  'user-read-private',
  'user-read-email',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-library-read',
];

export const SpotifyAuthService = {
  get redirectUri(): string {
    if (typeof window !== 'undefined') {
      return `${window.location.origin}/`;
    }
    return 'navmedia://callback';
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
  }): string {
    const url = new URL('https://accounts.spotify.com/authorize');
    url.searchParams.set('client_id', params.clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', this.redirectUri);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('scope', SCOPES.join(' '));
    return url.toString();
  },

  async exchangeCodeForToken(params: {
    clientId: string;
    code: string;
    codeVerifier: string;
  }): Promise<string | null> {
    try {
      const body = new URLSearchParams({
        client_id: params.clientId,
        grant_type: 'authorization_code',
        code: params.code,
        redirect_uri: this.redirectUri,
        code_verifier: params.codeVerifier,
      });

      const response = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });

      if (!response.ok) return null;
      const json = (await response.json()) as { access_token?: string };
      return json.access_token ?? null;
    } catch {
      return null;
    }
  },

  async fetchProfileDisplayName(accessToken: string): Promise<string | null> {
    try {
      const response = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) return null;
      const data = (await response.json()) as {
        display_name?: string;
        id?: string;
      };
      return data.display_name || data.id || 'Spotify Listener';
    } catch {
      return null;
    }
  },

  async fetchSavedTracks(accessToken: string): Promise<SpotifyTrackSummary[]> {
    try {
      const response = await fetch(
        'https://api.spotify.com/v1/me/tracks?limit=8',
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      if (!response.ok) return [];
      const data = (await response.json()) as {
        items?: Array<{
          track?: {
            id?: string;
            name?: string;
            uri?: string;
            artists?: Array<{ name?: string }>;
          };
        }>;
      };

      return (data.items ?? []).map((raw) => {
        const track = raw.track ?? {};
        const artistName = track.artists?.[0]?.name ?? 'Artist';
        return {
          id: track.id ?? '',
          title: track.name ?? 'Unknown Track',
          artist: artistName,
          uri: track.uri ?? '',
        };
      });
    } catch {
      return [];
    }
  },

  async sendPlayerCommand(params: {
    accessToken: string;
    method: 'PUT' | 'POST';
    endpoint: string;
    body?: Record<string, unknown>;
  }): Promise<boolean> {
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
      return response.ok;
    } catch {
      return false;
    }
  },
};

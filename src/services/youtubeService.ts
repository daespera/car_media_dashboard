export interface YouTubeVideoSummary {
  videoId: string;
  title: string;
  channel: string;
  durationLabel: string;
}

export const STARTER_VIDEOS: YouTubeVideoSummary[] = [
  {
    videoId: 'jfKfPfyJRdk',
    title: 'Lofi Hip Hop Radio — Beats to Drive & Relax',
    channel: 'Lofi Girl',
    durationLabel: 'Live',
  },
  {
    videoId: 'LXb3EKWsInQ',
    title: 'Costa Rica in 4K 60fps HDR',
    channel: 'Jacob + Katie Schwarz',
    durationLabel: '05:13',
  },
  {
    videoId: 'aqz-KE-bpKQ',
    title: 'Big Buck Bunny 60fps 4K',
    channel: 'Blender Foundation',
    durationLabel: '10:34',
  },
  {
    videoId: 'M7lc1UVf-VE',
    title: 'YouTube Player API Overview',
    channel: 'Google for Developers',
    durationLabel: '22:18',
  },
];

const RAW_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export const YouTubeService = {
  extractVideoId(rawInput: string): string | null {
    const trimmed = rawInput.trim();
    if (!trimmed) return null;

    if (RAW_ID_REGEX.test(trimmed)) {
      return trimmed;
    }

    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return null;
    }

    const host = url.hostname.toLowerCase();
    const pathSegments = url.pathname.split('/').filter(Boolean);

    if (host.includes('youtu.be') && pathSegments.length > 0) {
      const candidate = pathSegments[0];
      if (RAW_ID_REGEX.test(candidate)) return candidate;
    }

    if (
      host.includes('youtube.com') ||
      host.includes('youtube-nocookie.com')
    ) {
      const vParam = url.searchParams.get('v');
      if (vParam && RAW_ID_REGEX.test(vParam)) {
        return vParam;
      }

      if (pathSegments.length >= 2) {
        const [section, candidate] = pathSegments;
        if (
          (section === 'embed' || section === 'shorts' || section === 'live') &&
          RAW_ID_REGEX.test(candidate)
        ) {
          return candidate;
        }
      }
    }

    return null;
  },

  async searchVideos(params: {
    query: string;
    apiKey?: string;
  }): Promise<YouTubeVideoSummary[]> {
    const trimmedQuery = params.query.trim();
    if (!trimmedQuery) return [];

    const trimmedKey = (params.apiKey ?? '').trim();
    if (trimmedKey) {
      try {
        const url = new URL('https://www.googleapis.com/youtube/v3/search');
        url.searchParams.set('part', 'snippet');
        url.searchParams.set('type', 'video');
        url.searchParams.set('maxResults', '10');
        url.searchParams.set('videoEmbeddable', 'true');
        url.searchParams.set('q', trimmedQuery);
        url.searchParams.set('key', trimmedKey);

        const response = await fetch(url.toString());
        if (response.ok) {
          const decoded = (await response.json()) as {
            items?: Array<{
              id?: { videoId?: string };
              snippet?: { title?: string; channelTitle?: string };
            }>;
          };
          const results: YouTubeVideoSummary[] = [];
          for (const item of decoded.items ?? []) {
            const videoId = item.id?.videoId;
            if (!videoId) continue;
            results.push({
              videoId,
              title: item.snippet?.title ?? 'YouTube Video',
              channel: item.snippet?.channelTitle ?? 'YouTube',
              durationLabel: 'Video',
            });
          }
          if (results.length > 0) return results;
        }
      } catch {
        // Fall back to server proxy YouTube search below
      }
    }

    try {
      const response = await fetch(
        `/api/youtube/search?q=${encodeURIComponent(trimmedQuery)}`,
      );
      if (!response.ok) return [];
      const data = (await response.json()) as {
        results?: YouTubeVideoSummary[];
      };
      return data.results ?? [];
    } catch {
      return [];
    }
  },
};

export interface YouTubeVideoSummary {
  videoId: string;
  title: string;
  channel: string;
  durationLabel: string;
  channelId?: string;
  channelUrl?: string;
}

export interface YouTubeChannelSummary {
  channelId: string;
  title: string;
  handle: string;
  subscriberCount: string;
  channelUrl: string;
  avatarUrl?: string;
}

export const STARTER_VIDEOS: YouTubeVideoSummary[] = [
  {
    videoId: 'jfKfPfyJRdk',
    title: 'Lofi Hip Hop Radio — Beats to Drive & Relax',
    channel: 'Lofi Girl',
    durationLabel: 'Live',
    channelUrl: '/@LofiGirl',
  },
  {
    videoId: 'LXb3EKWsInQ',
    title: 'Costa Rica in 4K 60fps HDR',
    channel: 'Jacob + Katie Schwarz',
    durationLabel: '05:13',
    channelUrl: '/@JacobKatieSchwarz',
  },
  {
    videoId: 'aqz-KE-bpKQ',
    title: 'Big Buck Bunny 60fps 4K',
    channel: 'Blender Foundation',
    durationLabel: '10:34',
    channelUrl: '/@BlenderFoundation',
  },
  {
    videoId: 'M7lc1UVf-VE',
    title: 'YouTube Player API Overview',
    channel: 'Google for Developers',
    durationLabel: '22:18',
    channelUrl: '/@GoogleforDevelopers',
  },
];

const RAW_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const HANDLE_REGEX = /^@[A-Za-z0-9._-]{2,60}$/;
const CHANNEL_ID_REGEX = /^UC[A-Za-z0-9_-]{10,40}$/;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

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

  extractChannelTarget(rawInput: string): {
    channelId?: string;
    channelUrl?: string;
  } | null {
    const trimmed = rawInput.trim();
    if (!trimmed) return null;

    if (HANDLE_REGEX.test(trimmed)) {
      return { channelUrl: `/${trimmed}` };
    }

    if (CHANNEL_ID_REGEX.test(trimmed)) {
      return { channelId: trimmed, channelUrl: `/channel/${trimmed}` };
    }

    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return null;
    }

    const host = url.hostname.toLowerCase();
    if (!host.includes('youtube.com')) return null;

    const segments = url.pathname.split('/').filter(Boolean);
    if (segments.length === 0) return null;

    if (segments[0].startsWith('@') && HANDLE_REGEX.test(segments[0])) {
      return { channelUrl: `/${segments[0]}` };
    }

    if (
      segments.length >= 2 &&
      segments[0] === 'channel' &&
      CHANNEL_ID_REGEX.test(segments[1])
    ) {
      return { channelId: segments[1], channelUrl: `/channel/${segments[1]}` };
    }

    if (
      segments.length >= 2 &&
      (segments[0] === 'c' || segments[0] === 'user') &&
      /^[A-Za-z0-9._-]+$/.test(segments[1])
    ) {
      return { channelUrl: `/${segments[0]}/${segments[1]}` };
    }

    return null;
  },

  async searchAll(params: {
    query: string;
    apiKey?: string;
  }): Promise<{
    videos: YouTubeVideoSummary[];
    channels: YouTubeChannelSummary[];
  }> {
    const trimmedQuery = params.query.trim();
    if (!trimmedQuery) return { videos: [], channels: [] };

    const trimmedKey = (params.apiKey ?? '').trim();
    if (trimmedKey) {
      try {
        const url = new URL('https://www.googleapis.com/youtube/v3/search');
        url.searchParams.set('part', 'snippet');
        url.searchParams.set('type', 'video,channel');
        url.searchParams.set('maxResults', '16');
        url.searchParams.set('q', trimmedQuery);
        url.searchParams.set('key', trimmedKey);

        const response = await fetch(url.toString());
        if (response.ok) {
          const decoded = (await response.json()) as {
            items?: Array<{
              id?: { kind?: string; videoId?: string; channelId?: string };
              snippet?: {
                title?: string;
                channelTitle?: string;
                channelId?: string;
                thumbnails?: { default?: { url?: string }; medium?: { url?: string } };
              };
            }>;
          };
          const videos: YouTubeVideoSummary[] = [];
          const channels: YouTubeChannelSummary[] = [];

          for (const item of decoded.items ?? []) {
            const channelId = item.id?.channelId ?? item.snippet?.channelId;
            if (item.id?.channelId) {
              const title = decodeHtmlEntities(
                item.snippet?.title ?? item.snippet?.channelTitle ?? 'Channel',
              );
              channels.push({
                channelId: item.id.channelId,
                title,
                handle: '',
                subscriberCount: '',
                channelUrl: `/channel/${item.id.channelId}`,
                avatarUrl:
                  item.snippet?.thumbnails?.medium?.url ??
                  item.snippet?.thumbnails?.default?.url,
              });
              continue;
            }

            const videoId = item.id?.videoId;
            if (!videoId) continue;
            videos.push({
              videoId,
              title: decodeHtmlEntities(item.snippet?.title ?? 'YouTube Video'),
              channel: decodeHtmlEntities(item.snippet?.channelTitle ?? 'YouTube'),
              durationLabel: 'Video',
              ...(channelId
                ? { channelId, channelUrl: `/channel/${channelId}` }
                : {}),
            });
          }
          if (videos.length > 0 || channels.length > 0) {
            return { videos, channels };
          }
        }
      } catch {
        // Fall back to server proxy YouTube search below
      }
    }

    try {
      const response = await fetch(
        `/api/youtube/search?q=${encodeURIComponent(trimmedQuery)}`,
      );
      if (!response.ok) return { videos: [], channels: [] };
      const data = (await response.json()) as {
        results?: YouTubeVideoSummary[];
        channels?: YouTubeChannelSummary[];
      };
      return {
        videos: data.results ?? [],
        channels: data.channels ?? [],
      };
    } catch {
      return { videos: [], channels: [] };
    }
  },

  async searchVideos(params: {
    query: string;
    apiKey?: string;
  }): Promise<YouTubeVideoSummary[]> {
    const { videos } = await this.searchAll(params);
    return videos;
  },

  async fetchChannelVideos(params: {
    channelId?: string;
    channelUrl?: string;
    title?: string;
    apiKey?: string;
  }): Promise<{
    channelTitle: string;
    channelId?: string;
    channelUrl?: string;
    videos: YouTubeVideoSummary[];
  }> {
    const trimmedKey = (params.apiKey ?? '').trim();
    const rawChannelId = (params.channelId ?? '').trim();

    if (trimmedKey && CHANNEL_ID_REGEX.test(rawChannelId)) {
      try {
        const chUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
        chUrl.searchParams.set('part', 'contentDetails,snippet');
        chUrl.searchParams.set('id', rawChannelId);
        chUrl.searchParams.set('key', trimmedKey);

        const chRes = await fetch(chUrl.toString());
        if (chRes.ok) {
          const chData = (await chRes.json()) as {
            items?: Array<{
              snippet?: { title?: string };
              contentDetails?: { relatedPlaylists?: { uploads?: string } };
            }>;
          };
          const channelItem = chData.items?.[0];
          const uploadsId =
            channelItem?.contentDetails?.relatedPlaylists?.uploads;
          const channelTitle =
            channelItem?.snippet?.title ?? params.title ?? 'Channel';

          if (uploadsId) {
            const plUrl = new URL(
              'https://www.googleapis.com/youtube/v3/playlistItems',
            );
            plUrl.searchParams.set('part', 'snippet,contentDetails');
            plUrl.searchParams.set('maxResults', '24');
            plUrl.searchParams.set('playlistId', uploadsId);
            plUrl.searchParams.set('key', trimmedKey);

            const plRes = await fetch(plUrl.toString());
            if (plRes.ok) {
              const plData = (await plRes.json()) as {
                items?: Array<{
                  contentDetails?: { videoId?: string };
                  snippet?: {
                    title?: string;
                    resourceId?: { videoId?: string };
                  };
                }>;
              };
              const videos: YouTubeVideoSummary[] = [];
              for (const item of plData.items ?? []) {
                const videoId =
                  item.contentDetails?.videoId ??
                  item.snippet?.resourceId?.videoId;
                if (!videoId) continue;
                videos.push({
                  videoId,
                  title: decodeHtmlEntities(
                    item.snippet?.title ?? 'YouTube Video',
                  ),
                  channel: channelTitle,
                  durationLabel: 'Video',
                  channelId: rawChannelId,
                  channelUrl: `/channel/${rawChannelId}`,
                });
              }
              if (videos.length > 0) {
                return {
                  channelTitle,
                  channelId: rawChannelId,
                  channelUrl: params.channelUrl ?? `/channel/${rawChannelId}`,
                  videos,
                };
              }
            }
          }
        }
      } catch {
        // Fall back to server proxy channel fetch below
      }
    }

    try {
      const qs = new URLSearchParams();
      if (params.channelUrl) qs.set('url', params.channelUrl);
      if (rawChannelId) qs.set('id', rawChannelId);
      const response = await fetch(`/api/youtube/channel?${qs.toString()}`);
      if (!response.ok) {
        return {
          channelTitle: params.title ?? '',
          channelId: rawChannelId || undefined,
          channelUrl: params.channelUrl,
          videos: [],
        };
      }
      const data = (await response.json()) as {
        channelTitle?: string;
        channelId?: string;
        channelUrl?: string;
        results?: YouTubeVideoSummary[];
      };
      return {
        channelTitle: data.channelTitle || params.title || 'Channel',
        channelId: data.channelId ?? (rawChannelId || undefined),
        channelUrl: data.channelUrl ?? params.channelUrl,
        videos: data.results ?? [],
      };
    } catch {
      return {
        channelTitle: params.title ?? '',
        channelId: rawChannelId || undefined,
        channelUrl: params.channelUrl,
        videos: [],
      };
    }
  },
};

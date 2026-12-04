import { Capacitor, CapacitorHttp } from '@capacitor/core';
import {
  normalizeYouTubeChannelPath,
  parseYouTubeChannelHtml,
  parseYouTubeSearchData,
  parseYouTubeSearchHtml,
  YOUTUBE_DESKTOP_HEADERS,
  YouTubeChannelSummary,
  YouTubeVideoSummary,
} from './youtubeHtmlParser';

export type { YouTubeChannelSummary, YouTubeVideoSummary };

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

async function searchYouTubeNative(query: string): Promise<{
  videos: YouTubeVideoSummary[];
  channels: YouTubeChannelSummary[];
}> {
  try {
    const url = new URL('https://www.youtube.com/results');
    url.searchParams.set('search_query', query);
    url.searchParams.set('hl', 'en');

    const res = await CapacitorHttp.get({
      url: url.toString(),
      headers: YOUTUBE_DESKTOP_HEADERS,
      responseType: 'text',
    });

    if (res.status >= 200 && res.status < 300) {
      const html =
        typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
      const parsed = parseYouTubeSearchHtml(html);
      if (parsed.results.length > 0 || parsed.channels.length > 0) {
        return { videos: parsed.results, channels: parsed.channels };
      }
    }
  } catch {
    // Fall through to Innertube search endpoint
  }

  try {
    const innertubeRes = await CapacitorHttp.post({
      url: 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
      headers: {
        ...YOUTUBE_DESKTOP_HEADERS,
        'Content-Type': 'application/json',
        Origin: 'https://www.youtube.com',
        Referer: 'https://www.youtube.com/',
      },
      data: {
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20250101.00.00',
            hl: 'en',
          },
        },
        query,
      },
    });

    if (innertubeRes.status >= 200 && innertubeRes.status < 300) {
      const parsedData =
        typeof innertubeRes.data === 'string'
          ? JSON.parse(innertubeRes.data)
          : innertubeRes.data;
      const parsed = parseYouTubeSearchData(parsedData);
      return { videos: parsed.results, channels: parsed.channels };
    }
  } catch {
    // Ignore native search fallback error
  }

  return { videos: [], channels: [] };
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
    errorReason?: 'needs_api_key' | 'api_key_error';
    errorMessage?: string;
  }> {
    const trimmedQuery = params.query.trim();
    if (!trimmedQuery) return { videos: [], channels: [] };

    const trimmedKey = (params.apiKey ?? '').trim();
    let apiKeyErrorMessage = '';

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
        } else {
          try {
            const errJson = (await response.json()) as {
              error?: { message?: string };
            };
            apiKeyErrorMessage =
              errJson.error?.message || `YouTube API error (${response.status})`;
          } catch {
            apiKeyErrorMessage = `YouTube API error (${response.status})`;
          }
        }
      } catch {
        apiKeyErrorMessage = 'Could not reach YouTube Data API';
      }
    }

    // Native Capacitor Android/iOS: fetch YouTube directly via native HTTP (no local Express server needed)
    if (Capacitor.isNativePlatform()) {
      const nativeResult = await searchYouTubeNative(trimmedQuery);
      if (nativeResult.videos.length > 0 || nativeResult.channels.length > 0) {
        return nativeResult;
      }
    }

    // Web with Express backend (/api/youtube/search)
    try {
      const response = await fetch(
        `/api/youtube/search?q=${encodeURIComponent(trimmedQuery)}`,
      );
      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || !contentType.includes('application/json')) {
        return {
          videos: [],
          channels: [],
          errorReason: apiKeyErrorMessage ? 'api_key_error' : 'needs_api_key',
          errorMessage:
            apiKeyErrorMessage ||
            'Static hosting has no search backend. Add a free YouTube Data API v3 key to search here.',
        };
      }
      const data = (await response.json()) as {
        results?: YouTubeVideoSummary[];
        channels?: YouTubeChannelSummary[];
      };
      return {
        videos: data.results ?? [],
        channels: data.channels ?? [],
      };
    } catch {
      return {
        videos: [],
        channels: [],
        errorReason: apiKeyErrorMessage ? 'api_key_error' : 'needs_api_key',
        errorMessage:
          apiKeyErrorMessage ||
          'Built-in search server unavailable here. Add a free YouTube Data API v3 key to search.',
      };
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
        // Fall back to native / server channel fetch below
      }
    }

    if (Capacitor.isNativePlatform()) {
      const basePath = normalizeYouTubeChannelPath({
        channelUrl: params.channelUrl,
        channelId: rawChannelId,
      });
      if (basePath) {
        try {
          const targetUrl = new URL(`https://www.youtube.com${basePath}/videos`);
          targetUrl.searchParams.set('hl', 'en');
          const res = await CapacitorHttp.get({
            url: targetUrl.toString(),
            headers: YOUTUBE_DESKTOP_HEADERS,
            responseType: 'text',
          });
          if (res.status >= 200 && res.status < 300) {
            const html =
              typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
            const parsed = parseYouTubeChannelHtml(html, basePath, rawChannelId);
            if (parsed.results.length > 0) {
              return {
                channelTitle: parsed.channelTitle || params.title || 'Channel',
                channelId: parsed.channelId ?? (rawChannelId || undefined),
                channelUrl: parsed.channelUrl,
                videos: parsed.results,
              };
            }
          }
        } catch {
          // Fall through
        }
      }
    }

    try {
      const qs = new URLSearchParams();
      if (params.channelUrl) qs.set('url', params.channelUrl);
      if (rawChannelId) qs.set('id', rawChannelId);
      const response = await fetch(`/api/youtube/channel?${qs.toString()}`);
      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || !contentType.includes('application/json')) {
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

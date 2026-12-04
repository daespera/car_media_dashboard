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

export const YOUTUBE_DESKTOP_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+999',
};

const SAFE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const SAFE_CHANNEL_PATH_RE =
  /^\/(?:@[A-Za-z0-9._-]+|channel\/UC[A-Za-z0-9_-]{10,40}|c\/[A-Za-z0-9._-]+|user\/[A-Za-z0-9._-]+)$/;
const SAFE_CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{10,40}$/;

function extractBalancedJson(source: string, startIndex: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIndex; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(startIndex, i + 1);
      }
    }
  }
  return null;
}

function readRunsText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as Record<string, unknown>;
  if (typeof obj.simpleText === 'string') return obj.simpleText.trim();
  if (typeof obj.content === 'string') return obj.content.trim();
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) =>
        r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string'
          ? (r as Record<string, unknown>).text
          : '',
      )
      .join('')
      .trim();
  }
  return '';
}

function sanitizeAvatarUrl(rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return undefined;
  const candidate = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl.trim();
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return undefined;
    const host = parsed.hostname.toLowerCase();
    if (
      host.endsWith('.ggpht.com') ||
      host.endsWith('.googleusercontent.com') ||
      host.endsWith('.ytimg.com')
    ) {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function extractYtInitialData(html: string): unknown | null {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx !== -1) {
      const braceStart = html.indexOf('{', idx + marker.length);
      if (braceStart !== -1 && braceStart - (idx + marker.length) < 16) {
        const jsonText = extractBalancedJson(html, braceStart);
        if (jsonText) {
          try {
            return JSON.parse(jsonText);
          } catch {
            // Try next marker
          }
        }
      }
    }
  }
  return null;
}

function extractLockupDuration(lockup: Record<string, unknown>): string {
  const contentImage = lockup.contentImage as Record<string, unknown> | undefined;
  const thumbVm = contentImage?.thumbnailViewModel as Record<string, unknown> | undefined;
  const overlays = Array.isArray(thumbVm?.overlays) ? thumbVm.overlays : [];
  for (const overlay of overlays) {
    if (!overlay || typeof overlay !== 'object') continue;
    const bottom = (overlay as Record<string, unknown>).thumbnailBottomOverlayViewModel as
      | Record<string, unknown>
      | undefined;
    const badges = Array.isArray(bottom?.badges) ? bottom.badges : [];
    for (const badge of badges) {
      if (!badge || typeof badge !== 'object') continue;
      const badgeVm = (badge as Record<string, unknown>).thumbnailBadgeViewModel as
        | Record<string, unknown>
        | undefined;
      if (typeof badgeVm?.text === 'string' && badgeVm.text.trim()) {
        return badgeVm.text.trim();
      }
    }
  }
  return 'Video';
}

function extractVideoFromRenderer(
  obj: Record<string, unknown>,
  fallbackChannel = 'YouTube',
  fallbackChannelId?: string,
  fallbackChannelUrl?: string,
): YouTubeVideoSummary | null {
  const videoId = obj.videoId;
  if (typeof videoId !== 'string' || !SAFE_VIDEO_ID_RE.test(videoId)) {
    return null;
  }
  const title = readRunsText(obj.title);
  if (!title) return null;

  const ownerRuns = Array.isArray((obj.ownerText as Record<string, unknown> | undefined)?.runs)
    ? ((obj.ownerText as Record<string, unknown>).runs as Array<Record<string, unknown>>)
    : Array.isArray((obj.shortBylineText as Record<string, unknown> | undefined)?.runs)
      ? ((obj.shortBylineText as Record<string, unknown>).runs as Array<Record<string, unknown>>)
      : [];
  const firstOwner = ownerRuns[0];
  const ownerNav = firstOwner?.navigationEndpoint as Record<string, unknown> | undefined;
  const ownerUrlRaw = (
    (ownerNav?.commandMetadata as Record<string, unknown> | undefined)
      ?.webCommandMetadata as Record<string, unknown> | undefined
  )?.url;
  const ownerBrowseId = (
    ownerNav?.browseEndpoint as Record<string, unknown> | undefined
  )?.browseId;

  const ownerText = readRunsText(obj.ownerText);
  const longBylineText = readRunsText(obj.longBylineText);
  const shortBylineText = readRunsText(obj.shortBylineText);
  const channel = ownerText || longBylineText || shortBylineText || fallbackChannel;
  const duration = readRunsText(obj.lengthText) || 'Live';

  const channelUrl =
    typeof ownerUrlRaw === 'string' && SAFE_CHANNEL_PATH_RE.test(ownerUrlRaw)
      ? ownerUrlRaw
      : fallbackChannelUrl;
  const channelId =
    typeof ownerBrowseId === 'string' && SAFE_CHANNEL_ID_RE.test(ownerBrowseId)
      ? ownerBrowseId
      : fallbackChannelId;

  return {
    videoId,
    title,
    channel,
    durationLabel: duration,
    ...(channelId ? { channelId } : {}),
    ...(channelUrl ? { channelUrl } : {}),
  };
}

export function collectSearchResults(
  node: unknown,
  seenVideos: Set<string>,
  seenChannels: Set<string>,
  videos: YouTubeVideoSummary[],
  channels: YouTubeChannelSummary[],
  videoLimit: number,
  channelLimit: number,
  fallbackChannel = 'YouTube',
  fallbackChannelId?: string,
  fallbackChannelUrl?: string,
): void {
  if ((videos.length >= videoLimit && channels.length >= channelLimit) || !node) {
    return;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      if (videos.length >= videoLimit && channels.length >= channelLimit) break;
      collectSearchResults(
        item,
        seenVideos,
        seenChannels,
        videos,
        channels,
        videoLimit,
        channelLimit,
        fallbackChannel,
        fallbackChannelId,
        fallbackChannelUrl,
      );
    }
    return;
  }

  if (typeof node === 'object') {
    const record = node as Record<string, unknown>;

    if (
      channels.length < channelLimit &&
      record.channelRenderer &&
      typeof record.channelRenderer === 'object'
    ) {
      const cr = record.channelRenderer as Record<string, unknown>;
      const channelId = typeof cr.channelId === 'string' ? cr.channelId.trim() : '';
      const title = readRunsText(cr.title);
      const navUrl = (
        (
          (cr.navigationEndpoint as Record<string, unknown> | undefined)
            ?.commandMetadata as Record<string, unknown> | undefined
        )?.webCommandMetadata as Record<string, unknown> | undefined
      )?.url;

      const textA = readRunsText(cr.subscriberCountText);
      const textB = readRunsText(cr.videoCountText);
      let handle = '';
      let subscriberCount = '';
      for (const candidate of [textA, textB]) {
        if (!candidate) continue;
        if (candidate.startsWith('@') && !handle) {
          handle = candidate;
        } else if (
          candidate.toLowerCase().includes('subscriber') &&
          !subscriberCount
        ) {
          subscriberCount = candidate;
        } else if (!subscriberCount) {
          subscriberCount = candidate;
        }
      }

      const channelUrl =
        typeof navUrl === 'string' && SAFE_CHANNEL_PATH_RE.test(navUrl)
          ? navUrl
          : SAFE_CHANNEL_ID_RE.test(channelId)
            ? `/channel/${channelId}`
            : '';

      if (title && channelUrl && !seenChannels.has(channelId || channelUrl)) {
        seenChannels.add(channelId || channelUrl);
        const thumbs = (cr.thumbnail as Record<string, unknown> | undefined)
          ?.thumbnails;
        const avatarRaw =
          Array.isArray(thumbs) && thumbs.length > 0
            ? (thumbs[thumbs.length - 1] as Record<string, unknown>)?.url ??
              (thumbs[0] as Record<string, unknown>)?.url
            : undefined;
        channels.push({
          channelId: channelId || channelUrl,
          title,
          handle,
          subscriberCount,
          channelUrl,
          avatarUrl: sanitizeAvatarUrl(avatarRaw),
        });
      }
    }

    if (videos.length < videoLimit) {
      const rendererCandidate =
        (record.videoRenderer && typeof record.videoRenderer === 'object'
          ? (record.videoRenderer as Record<string, unknown>)
          : null) ??
        (record.gridVideoRenderer && typeof record.gridVideoRenderer === 'object'
          ? (record.gridVideoRenderer as Record<string, unknown>)
          : null);

      if (rendererCandidate) {
        const parsed = extractVideoFromRenderer(
          rendererCandidate,
          fallbackChannel,
          fallbackChannelId,
          fallbackChannelUrl,
        );
        if (parsed && !seenVideos.has(parsed.videoId)) {
          seenVideos.add(parsed.videoId);
          videos.push(parsed);
        }
      }

      if (record.lockupViewModel && typeof record.lockupViewModel === 'object') {
        const lockup = record.lockupViewModel as Record<string, unknown>;
        const videoId =
          typeof lockup.contentId === 'string' ? lockup.contentId.trim() : '';
        const contentType =
          typeof lockup.contentType === 'string' ? lockup.contentType : '';
        if (
          SAFE_VIDEO_ID_RE.test(videoId) &&
          (!contentType || contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') &&
          !seenVideos.has(videoId)
        ) {
          const meta = lockup.metadata as Record<string, unknown> | undefined;
          const lockupMeta = meta?.lockupMetadataViewModel as
            | Record<string, unknown>
            | undefined;
          const title = readRunsText(lockupMeta?.title);
          if (title) {
            seenVideos.add(videoId);
            videos.push({
              videoId,
              title,
              channel: fallbackChannel,
              durationLabel: extractLockupDuration(lockup),
              ...(fallbackChannelId ? { channelId: fallbackChannelId } : {}),
              ...(fallbackChannelUrl ? { channelUrl: fallbackChannelUrl } : {}),
            });
          }
        }
      }
    }

    for (const value of Object.values(record)) {
      if (videos.length >= videoLimit && channels.length >= channelLimit) break;
      if (value && typeof value === 'object') {
        collectSearchResults(
          value,
          seenVideos,
          seenChannels,
          videos,
          channels,
          videoLimit,
          channelLimit,
          fallbackChannel,
          fallbackChannelId,
          fallbackChannelUrl,
        );
      }
    }
  }
}

export function parseYouTubeSearchData(decoded: unknown): {
  results: YouTubeVideoSummary[];
  channels: YouTubeChannelSummary[];
} {
  if (!decoded) return { results: [], channels: [] };
  const results: YouTubeVideoSummary[] = [];
  const channels: YouTubeChannelSummary[] = [];
  collectSearchResults(
    decoded,
    new Set<string>(),
    new Set<string>(),
    results,
    channels,
    16,
    6,
  );
  return { results, channels };
}

export function parseYouTubeSearchHtml(html: string): {
  results: YouTubeVideoSummary[];
  channels: YouTubeChannelSummary[];
} {
  const decoded = extractYtInitialData(html);
  return parseYouTubeSearchData(decoded);
}

export function normalizeYouTubeChannelPath(params: {
  channelUrl?: string;
  channelId?: string;
}): string | null {
  const rawUrl = (params.channelUrl ?? '').trim();
  const rawId = (params.channelId ?? '').trim();

  if (rawUrl) {
    let candidatePath = rawUrl;
    if (/^https?:\/\//i.test(rawUrl)) {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.username || parsed.password) return null;
        const host = parsed.hostname.toLowerCase();
        if (
          host !== 'youtube.com' &&
          host !== 'www.youtube.com' &&
          host !== 'm.youtube.com'
        ) {
          return null;
        }
        candidatePath = parsed.pathname;
      } catch {
        return null;
      }
    }

    if (!candidatePath.startsWith('/')) {
      candidatePath = `/${candidatePath}`;
    }
    candidatePath = candidatePath.replace(
      /\/(?:videos|shorts|streams|playlists|community|featured|about)?\/?$/i,
      '',
    );
    if (SAFE_CHANNEL_PATH_RE.test(candidatePath)) {
      return candidatePath;
    }
  }

  if (rawId) {
    if (SAFE_CHANNEL_ID_RE.test(rawId)) {
      return `/channel/${rawId}`;
    }
    const handlePath = rawId.startsWith('/') ? rawId : `/${rawId}`;
    if (SAFE_CHANNEL_PATH_RE.test(handlePath)) {
      return handlePath;
    }
  }

  return null;
}

export function parseYouTubeChannelHtml(
  html: string,
  basePath: string,
  channelIdParam?: string,
): {
  channelTitle: string;
  channelId?: string;
  channelUrl: string;
  results: YouTubeVideoSummary[];
} {
  const decoded = extractYtInitialData(html) as Record<string, unknown> | null;
  if (!decoded) {
    return { channelTitle: '', channelUrl: basePath, results: [] };
  }

  const meta = (decoded.metadata as Record<string, unknown> | undefined)
    ?.channelMetadataRenderer as Record<string, unknown> | undefined;
  const header = decoded.header as Record<string, unknown> | undefined;
  const pageHeader = header?.pageHeaderRenderer as Record<string, unknown> | undefined;
  const tabbedHeader = header?.c4TabbedHeaderRenderer as Record<string, unknown> | undefined;

  const channelTitle =
    (typeof meta?.title === 'string' ? meta.title.trim() : '') ||
    (typeof pageHeader?.pageTitle === 'string' ? pageHeader.pageTitle.trim() : '') ||
    (typeof tabbedHeader?.title === 'string' ? tabbedHeader.title.trim() : '') ||
    basePath.replace(/^\//, '');

  const resolvedChannelId =
    typeof meta?.externalId === 'string' && SAFE_CHANNEL_ID_RE.test(meta.externalId)
      ? meta.externalId
      : channelIdParam && SAFE_CHANNEL_ID_RE.test(channelIdParam)
        ? channelIdParam
        : undefined;

  const results: YouTubeVideoSummary[] = [];
  collectSearchResults(
    decoded,
    new Set<string>(),
    new Set<string>(),
    results,
    [],
    24,
    0,
    channelTitle,
    resolvedChannelId,
    basePath,
  );

  return {
    channelTitle,
    channelId: resolvedChannelId,
    channelUrl: basePath,
    results,
  };
}

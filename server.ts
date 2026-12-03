import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

interface YouTubeVideoSummary {
  videoId: string;
  title: string;
  channel: string;
  durationLabel: string;
  channelId?: string;
  channelUrl?: string;
}

interface YouTubeChannelSummary {
  channelId: string;
  title: string;
  handle: string;
  subscriberCount: string;
  channelUrl: string;
  avatarUrl?: string;
}

const YOUTUBE_DESKTOP_HEADERS = {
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

function extractYtInitialData(html: string): unknown | null {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx !== -1) {
      const braceStart = html.indexOf('{', idx + marker.length);
      if (braceStart !== -1) {
        const jsonText = extractBalancedJson(html, braceStart);
        if (jsonText) {
          return JSON.parse(jsonText);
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

function collectSearchResults(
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

    if (channels.length < channelLimit && record.channelRenderer && typeof record.channelRenderer === 'object') {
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
        } else if (candidate.toLowerCase().includes('subscriber') && !subscriberCount) {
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
        const thumbs = (cr.thumbnail as Record<string, unknown> | undefined)?.thumbnails;
        const avatarRaw = Array.isArray(thumbs) && thumbs.length > 0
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
        const videoId = typeof lockup.contentId === 'string' ? lockup.contentId.trim() : '';
        const contentType = typeof lockup.contentType === 'string' ? lockup.contentType : '';
        if (
          SAFE_VIDEO_ID_RE.test(videoId) &&
          (!contentType || contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') &&
          !seenVideos.has(videoId)
        ) {
          const meta = lockup.metadata as Record<string, unknown> | undefined;
          const lockupMeta = meta?.lockupMetadataViewModel as Record<string, unknown> | undefined;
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

async function searchYouTubeHtml(query: string): Promise<{
  results: YouTubeVideoSummary[];
  channels: YouTubeChannelSummary[];
}> {
  try {
    const url = new URL('https://www.youtube.com/results');
    url.searchParams.set('search_query', query);
    url.searchParams.set('hl', 'en');
    url.searchParams.set('gl', 'US');

    const response = await fetch(url.toString(), {
      headers: YOUTUBE_DESKTOP_HEADERS,
    });
    if (!response.ok) return { results: [], channels: [] };

    const html = await response.text();
    const decoded = extractYtInitialData(html);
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
  } catch {
    return { results: [], channels: [] };
  }
}

function normalizeYouTubeChannelPath(params: {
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

async function fetchChannelVideosHtml(params: {
  channelUrl?: string;
  channelId?: string;
}): Promise<{
  channelTitle: string;
  channelId?: string;
  channelUrl: string;
  results: YouTubeVideoSummary[];
} | null> {
  const basePath = normalizeYouTubeChannelPath(params);
  if (!basePath) return null;

  try {
    const targetUrl = new URL(`https://www.youtube.com${basePath}/videos`);
    targetUrl.searchParams.set('hl', 'en');
    targetUrl.searchParams.set('gl', 'US');

    const response = await fetch(targetUrl.toString(), {
      headers: YOUTUBE_DESKTOP_HEADERS,
    });
    if (!response.ok) {
      return { channelTitle: '', channelUrl: basePath, results: [] };
    }

    const html = await response.text();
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
        : params.channelId && SAFE_CHANNEL_ID_RE.test(params.channelId)
          ? params.channelId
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
  } catch {
    return { channelTitle: '', channelUrl: basePath, results: [] };
  }
}

async function startServer() {
  const app = express();
  const port = 3000;
  const __dirname = path.dirname(fileURLToPath(import.meta.url));

  app.get('/api/youtube/search', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
    if (!query) {
      res.json({ results: [], channels: [] });
      return;
    }
    const payload = await searchYouTubeHtml(query);
    res.json(payload);
  });

  app.get('/api/youtube/channel', async (req, res) => {
    const channelUrl = typeof req.query.url === 'string' ? req.query.url.trim().slice(0, 300) : '';
    const channelId = typeof req.query.id === 'string' ? req.query.id.trim().slice(0, 100) : '';
    const payload = await fetchChannelVideosHtml({ channelUrl, channelId });
    if (!payload) {
      res.status(400).json({
        error: 'Invalid YouTube channel identifier',
        channelTitle: '',
        results: [],
      });
      return;
    }
    res.json(payload);
  });

  const sendSpotifyPopupCallback = (
    res: express.Response,
    params: { code: string; error: string; state: string },
  ) => {
    const safePayload = JSON.stringify({
      type: 'SPOTIFY_OAUTH_CALLBACK',
      code: params.code,
      error: params.error,
      state: params.state,
    }).replace(/</g, '\\u003c');
    const fallbackHref = params.code
      ? `/?code=${encodeURIComponent(params.code)}`
      : params.error
        ? `/?spotify_error=${encodeURIComponent(params.error)}`
        : '/';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Spotify Sign-In · Nav+Media</title>
    <style>
      body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0B0F17; color: #F8FAFC; display: flex; align-items: center; justify-content: center; min-height: 100vh; text-align: center; padding: 24px; }
      a { color: #10B981; font-weight: 600; }
    </style>
  </head>
  <body>
    <div>
      <p>${params.error ? 'Spotify sign-in was cancelled.' : 'Spotify connected! Returning to Nav+Media...'}</p>
      <p><a id="return-link" href="${fallbackHref}">Return to Nav+Media</a></p>
    </div>
    <script>
      (function () {
        var payload = ${safePayload};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(payload, '*');
            window.close();
            return;
          }
        } catch (e) {}
        if (payload.code) {
          window.location.replace('/?code=' + encodeURIComponent(payload.code));
        }
      })();
    </script>
  </body>
</html>`);
  };

  app.get('/', (req, res, next) => {
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const error = typeof req.query.error === 'string' ? req.query.error : '';
    if (state.startsWith('navmedia_popup_') && (code || error)) {
      sendSpotifyPopupCallback(res, { code, error, state });
      return;
    }
    next();
  });

  app.get(['/auth/spotify/callback', '/auth/spotify/callback/'], (req, res) => {
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const error = typeof req.query.error === 'string' ? req.query.error : '';
    sendSpotifyPopupCallback(res, { code, error, state });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${port}`);
  });
}

startServer();

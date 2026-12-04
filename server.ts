import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  normalizeYouTubeChannelPath,
  parseYouTubeChannelHtml,
  parseYouTubeSearchHtml,
  YOUTUBE_DESKTOP_HEADERS,
  YouTubeChannelSummary,
  YouTubeVideoSummary,
} from './src/services/youtubeHtmlParser';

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
    return parseYouTubeSearchHtml(html);
  } catch {
    return { results: [], channels: [] };
  }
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
    return parseYouTubeChannelHtml(html, basePath, params.channelId);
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

import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

interface YouTubeVideoSummary {
  videoId: string;
  title: string;
  channel: string;
  durationLabel: string;
}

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
  if (typeof obj.simpleText === 'string') return obj.simpleText;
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

function collectVideoRenderers(
  node: unknown,
  seen: Set<string>,
  results: YouTubeVideoSummary[],
  limit: number,
): void {
  if (results.length >= limit || !node) return;

  if (Array.isArray(node)) {
    for (const item of node) {
      if (results.length >= limit) break;
      collectVideoRenderers(item, seen, results, limit);
    }
    return;
  }

  if (typeof node === 'object') {
    const record = node as Record<string, unknown>;
    const vr = record.videoRenderer;
    if (vr && typeof vr === 'object') {
      const vrObj = vr as Record<string, unknown>;
      const videoId = vrObj.videoId;
      if (typeof videoId === 'string' && videoId && !seen.has(videoId)) {
        const title = readRunsText(vrObj.title);
        if (title) {
          seen.add(videoId);
          const ownerText = readRunsText(vrObj.ownerText);
          const longBylineText = readRunsText(vrObj.longBylineText);
          const channel = ownerText || longBylineText || 'YouTube';
          const duration = readRunsText(vrObj.lengthText) || 'Live';
          results.push({
            videoId,
            title,
            channel,
            durationLabel: duration,
          });
        }
      }
    }

    for (const value of Object.values(record)) {
      if (results.length >= limit) break;
      if (value && typeof value === 'object') {
        collectVideoRenderers(value, seen, results, limit);
      }
    }
  }
}

async function searchYouTubeHtml(query: string): Promise<YouTubeVideoSummary[]> {
  try {
    const url = new URL('https://www.youtube.com/results');
    url.searchParams.set('search_query', query);
    url.searchParams.set('hl', 'en');
    url.searchParams.set('gl', 'US');

    const response = await fetch(url.toString(), {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!response.ok) return [];

    const html = await response.text();
    const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
    let jsonText: string | null = null;

    for (const marker of markers) {
      const idx = html.indexOf(marker);
      if (idx !== -1) {
        const braceStart = html.indexOf('{', idx + marker.length);
        if (braceStart !== -1) {
          jsonText = extractBalancedJson(html, braceStart);
          if (jsonText) break;
        }
      }
    }
    if (!jsonText) return [];

    const decoded = JSON.parse(jsonText);
    const results: YouTubeVideoSummary[] = [];
    const seen = new Set<string>();
    collectVideoRenderers(decoded, seen, results, 12);
    return results;
  } catch {
    return [];
  }
}

async function startServer() {
  const app = express();
  const port = 3000;
  const __dirname = path.dirname(fileURLToPath(import.meta.url));

  app.get('/api/youtube/search', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!query) {
      res.json({ results: [] });
      return;
    }
    const results = await searchYouTubeHtml(query);
    res.json({ results });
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

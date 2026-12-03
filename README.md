# Nav+Media — Split-Screen Navigation & Media Dashboard

An adaptive web application ported from the `Nav+Media` Flutter Android project using React, TypeScript, Vite, Tailwind CSS, and Express.

## Features

- **Adaptive Split-Screen Layout**:
  - **Portrait Mode**: Vertical split with Maps on top (`42%` height), swappable media slot in the middle (`58%` height), and a `70px` bottom navigation bar (`Maps`, `Spotify`, `YouTube`, `VLC`, `Settings`).
  - **Landscape Mode**: Side-by-side split with Maps on the left (`35%` width) and the media slot + bottom navigation bar on the right (`65%` width).
  - **Fullscreen & SideDock**: Maximizing any app switches to fullscreen with a `64px` adaptive `SideDock`; minimizing returns to split view and swaps the active media slot.
- **Maps & Voice Guidance**: Dynamic Google Maps JavaScript SDK integration (with dark automotive fallback), traffic toggle, simulated Market St → Embarcadero drive navigation, and Web Speech API spoken turn-by-turn prompts that automatically pause/resume embedded media playback.
- **Spotify**: OAuth 2.0 PKCE login and token connection, saved tracks list, and Spotify Connect Web API transport controls.
- **YouTube**: Embedded IFrame Player API with play/pause/mute sync, URL/video ID parsing, optional YouTube Data API v3 search, and built-in backend search proxy (`/api/youtube/search`).
- **VLC Media Player**: HTML5 video/audio player with overlay controls, local/USB folder mounting via File System Access API / file picker, and drive filtering (`All`, `External Drive`, `Internal`).
- **Settings Workbench**: Persistent browser storage (`localStorage`) for Google Maps API key and VLC defaults.

## Development

```bash
npm install
npm run dev
```

The server listens on `http://0.0.0.0:3000`.

# Nav+Media — Split-Screen Navigation & Media Android App

An adaptive Flutter Android application designed for both **portrait** and **landscape** orientations:

- **Portrait Mode**: Stacked vertical split with a full-width Google Map on top (`42%` height), a single-slot swappable media player in the middle (`58%` height), and a full-width `70px` bottom navigation bar (`Maps`, `Spotify`, `YouTube`, `VLC`, `Settings`). Fullscreen mode docks controls along the bottom (`64px` bar) for natural thumb reach.
- **Landscape Mode**: Side-by-side split with Google Map on the left (`35%` width) and the media slot + bottom navigation bar on the right (`65%` width). Fullscreen mode docks the `64px` `SideDock` along the right edge.

Minimizing any fullscreen media app returns to the split view and swaps the active media slot to whichever media app was just minimized.

---

## Build Commands

```bash
flutter create myapp
cd myapp
# Paste all generated files from this project into myapp/
flutter pub get
flutter build apk --release
```

The release APK is generated at:

```text
build/app/outputs/flutter-apk/app-release.apk
```

Before building for release, replace `YOUR_GOOGLE_MAPS_API_KEY` in `android/app/src/main/AndroidManifest.xml` with your Google Maps Platform Android API key.

---

## Known Limitations & Implementation Notes

1. **Credentials Workbench in NavBar Settings**:
   - The bottom `NavBar` includes **Settings** (`Maps`, `Spotify`, `YouTube`, `VLC`, `Settings`) acting as a runtime workbench for **Google Maps API Key** and **VLC Media Player** defaults (`Default Media File Path or URI`, `VLC App Launch URI`). All fields are stored in Android Keystore via `flutter_secure_storage`.
   - Note on Google Maps: `google_maps_flutter` reads `com.google.android.geo.API_KEY` from `android/app/src/main/AndroidManifest.xml` at app startup. Passing a key dynamically at runtime requires custom native Android platform-channel initialization before `SupportMapFragment` loads. As specified for the MVP, `AndroidManifest.xml` provides the build-time key while `ApiKeyManager` gates map rendering behind Settings configuration (`"Add Google Maps API key in Settings"` when unset).

2. **App-Level Spotify Login & Playback**:
   - Spotify authentication lives directly inside **Spotify** (`SpotifyWidget` + `SpotifyAuthService`) using OAuth 2.0 PKCE (`navmedia://callback` deep link) or token entry, rather than in Settings.
   - Once signed in, `SpotifyWidget` loads your Spotify profile and saved tracks from the Spotify Web API (`/v1/me`, `/v1/me/tracks`), routes transport commands to active Spotify Connect devices (`/v1/me/player/*`), and provides **Open Spotify** (`spotify://`) with Google Play Store fallback.

3. **In-Car Navigation Mode & Spoken Voice Pause/Resume**:
   - `MapWidget` configures a tilted 3D driving camera (`zoom: 16.5`, `tilt: 45°`), dark automotive map styling, live traffic overlay (`trafficEnabled`), a flat rotating vehicle puck marker, recenter action, a voice guidance toggle, and spoken turn-by-turn prompts (`NavVoiceService` via `flutter_tts`).
   - While speaking directions, `NavVoiceService` requests transient Android audio focus (`AudioFocusGainType.gainTransient`) so **Spotify** pauses during voice directions and resumes afterward, and sets `AppState.isNavigationSpeaking` so **embedded VLC** and **YouTube** automatically pause playback while directions are spoken and resume immediately afterward. For full live turn-by-turn routing on Android, integrate the **Google Navigation SDK for Android** or fetch live polylines from the **Google Routes API**.

4. **YouTube Player (URL, Search & Pause-for-Navigation)**:
   - `YoutubeWidget` embeds `youtube_player_flutter` with transport controls, direct YouTube URL/video ID parsing (`youtube.com/watch?v=`, `youtu.be/`, `shorts/`, `live/`), starter queue, optional YouTube Data API v3 live search (`YouTubeService`), **Open YT** (`youtube://` / web fallback), and automatic pause/resume during spoken navigation directions.

5. **VLC Media Player (Library, External Drives & App Launcher)**:
   - `VlcWidget` embeds `flutter_vlc_player` with a **Player / Library** switch.
   - `VlcLibraryService` (`lib/services/vlc_library_service.dart`) uses `permission_handler` (`READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`, `READ_EXTERNAL_STORAGE`, and Android 11+ `MANAGE_EXTERNAL_STORAGE`) to index local internal media folders (`Movies`, `Music`, `Download`, `DCIM`) AND connected **external USB OTG / SD card drives** mounted under `/storage/<VOLUME_ID>`, `/mnt/media_rw`, or `/mnt/usb_storage`.
   - Tapping any item loads it via `VlcPlayerController.file` (or `.network` for URIs) inside the player, and **Open VLC** launches the installed **VLC for Android** app (`vlc://` / `org.videolan.vlc`) with a Google Play Store fallback.

6. **ProGuard Rules for `flutter_vlc_player`**:
   - Release builds (`flutter build apk --release`) enable R8/ProGuard minification. If VLC native classes are stripped during release shrinking, add the following rules to `android/app/proguard-rules.pro` (and reference it in `android/app/build.gradle`):

```proguard
-keep class org.videolan.libvlc.** { *; }
-keep interface org.videolan.libvlc.** { *; }
-keep class software.solid.fluttervlcplayer.** { *; }
```

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Info, X } from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import {
  DEFAULT_SAMPLE_VLC_MEDIA,
  DEFAULT_VLC_DEEP_LINK,
} from '../services/apiKeyManager';
import {
  SPOTIFY_APK_REDIRECT_URI,
  SpotifyAuthService,
} from '../services/spotifyAuthService';

interface GuideDialogState {
  title: string;
  steps: string[];
  docsUrl?: string;
  docsLabel?: string;
}

export const SettingsPage: React.FC = () => {
  const {
    customMapsApiKey,
    hasProvisionedMapsKey,
    spotifyClientId,
    vlcMediaSource,
    vlcDeepLink,
    closeSettings,
    saveWorkbenchSettings,
    clearWorkbenchSettings,
    showToast,
  } = useAppState();

  const [mapsKeyInput, setMapsKeyInput] = useState(customMapsApiKey);
  const [spotifyClientIdInput, setSpotifyClientIdInput] =
    useState(spotifyClientId);
  const [vlcSourceInput, setVlcSourceInput] = useState(
    vlcMediaSource || DEFAULT_SAMPLE_VLC_MEDIA,
  );
  const [vlcDeepLinkInput, setVlcDeepLinkInput] = useState(
    vlcDeepLink || DEFAULT_VLC_DEEP_LINK,
  );
  const [obscureMapsKey, setObscureMapsKey] = useState(true);
  const [guideDialog, setGuideDialog] = useState<GuideDialogState | null>(null);

  useEffect(() => {
    setMapsKeyInput(customMapsApiKey);
    setSpotifyClientIdInput(spotifyClientId);
    setVlcSourceInput(vlcMediaSource || DEFAULT_SAMPLE_VLC_MEDIA);
    setVlcDeepLinkInput(vlcDeepLink || DEFAULT_VLC_DEEP_LINK);
  }, [customMapsApiKey, spotifyClientId, vlcMediaSource, vlcDeepLink]);

  const handleSave = () => {
    saveWorkbenchSettings({
      mapsKey: mapsKeyInput,
      spotifyClientId: spotifyClientIdInput,
      vlcSource: vlcSourceInput,
      vlcDeepLink: vlcDeepLinkInput,
    });
    showToast('Settings saved securely');
  };

  const handleClear = () => {
    clearWorkbenchSettings();
    showToast('Stored Maps, Spotify & VLC settings cleared');
  };

  return (
    <div className="fixed inset-0 z-40 bg-[#0B0F17] flex flex-col overflow-hidden pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      {/* Guide Dialog */}
      {guideDialog && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#131923] border border-[#232C3B] rounded-2xl max-w-md w-full p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-semibold text-[#F8FAFC]">
                {guideDialog.title}
              </h3>
              <button
                type="button"
                onClick={() => setGuideDialog(null)}
                className="text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="space-y-2 text-[13px] text-[#CBD5E1] leading-relaxed list-decimal list-inside">
              {guideDialog.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <div className="mt-5 flex justify-end gap-2">
              {guideDialog.docsUrl && guideDialog.docsLabel && (
                <a
                  href={guideDialog.docsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setGuideDialog(null)}
                  className="px-3 py-1.5 text-xs font-medium text-[#38BDF8] hover:bg-white/5 rounded-lg cursor-pointer"
                >
                  {guideDialog.docsLabel}
                </a>
              )}
              <button
                type="button"
                onClick={() => setGuideDialog(null)}
                className="px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:bg-white/5 rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AppBar */}
      <header className="h-14 px-3 bg-[#131923] flex items-center gap-2 shrink-0">
        <button
          type="button"
          title="Back"
          onClick={closeSettings}
          className="w-10 h-10 flex items-center justify-center rounded-full text-[#F8FAFC] hover:bg-white/5 cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-lg font-medium text-[#F8FAFC]">
          Settings · Workbench
        </h1>
      </header>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5">
        <div className="max-w-xl mx-auto flex flex-col">
          {/* Google Maps Platform */}
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              Google Maps Platform
            </h2>
            <button
              type="button"
              title="How to get a Google Maps API Key"
              onClick={() =>
                setGuideDialog({
                  title: 'How to get a Google Maps API Key',
                  steps: [
                    'Open Google Cloud Console and select or create a billing-enabled project.',
                    'Enable "Maps JavaScript API", "Places API (New)", and "Routes API" under APIs & Services > Library.',
                    'Go to APIs & Services > Credentials > Create Credentials > API Key, then paste it here.',
                  ],
                  docsUrl:
                    'https://developers.google.com/maps/documentation/javascript/get-api-key?utm_campaign=gmp_mcp_codeassist_v1_aistudio',
                  docsLabel: 'Maps API Key Docs',
                })
              }
              className="w-8 h-8 flex items-center justify-center text-[#94A3B8] hover:text-white rounded-lg cursor-pointer"
            >
              <Info className="w-5 h-5" />
            </button>
          </div>
          <p className="mt-1.5 text-[13px] text-[#94A3B8]">
            {hasProvisionedMapsKey && !customMapsApiKey
              ? 'Free Google Maps key is active. Optionally enter a custom key below to override it locally.'
              : 'Stored locally in your browser without rebuilding.'}
          </p>

          <div className="mt-3 relative">
            <label className="block text-[11px] text-[#94A3B8] mb-1">
              Google Maps API Key{hasProvisionedMapsKey ? ' (Optional Override)' : ''}
            </label>
            <div className="relative">
              <input
                type={obscureMapsKey ? 'password' : 'text'}
                value={mapsKeyInput}
                onChange={(e) => setMapsKeyInput(e.target.value)}
                placeholder={
                  hasProvisionedMapsKey
                    ? 'Provisioned key active — paste custom AIza... to override'
                    : 'AIza...'
                }
                className="w-full px-3 py-2.5 pr-10 text-sm bg-[#131923] border border-[#334155] rounded-md text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#38BDF8]"
              />
              <button
                type="button"
                title={obscureMapsKey ? 'Show key' : 'Hide key'}
                onClick={() => setObscureMapsKey((prev) => !prev)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#94A3B8] hover:text-white cursor-pointer"
              >
                {obscureMapsKey ? (
                  <Eye className="w-4 h-4" />
                ) : (
                  <EyeOff className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div className="my-6 h-[2px] bg-[#232C3B]" />

          {/* Spotify */}
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F8FAFC]">Spotify</h2>
            <button
              type="button"
              title="How to get a Spotify Client ID"
              onClick={() =>
                setGuideDialog({
                  title: 'How to get a Spotify Client ID',
                  steps: [
                    'Log in to the Spotify Developer Dashboard (free) and click Create app.',
                    `Add ${SPOTIFY_APK_REDIRECT_URI} (for the standalone Android APK) and/or ${SpotifyAuthService.redirectUri} under Redirect URIs in your app settings.`,
                    'Copy your Client ID from Basic Information and paste it here (PKCE needs no Client Secret).',
                  ],
                  docsUrl: 'https://developer.spotify.com/dashboard',
                  docsLabel: 'Open Spotify Dashboard',
                })
              }
              className="w-8 h-8 flex items-center justify-center text-[#94A3B8] hover:text-white rounded-lg cursor-pointer"
            >
              <Info className="w-5 h-5" />
            </button>
          </div>
          <p className="mt-1.5 text-[13px] text-[#94A3B8]">
            Free OAuth Client ID for signing in and controlling Spotify Connect.
          </p>

          <div className="mt-3">
            <label className="block text-[11px] text-[#94A3B8] mb-1">
              Spotify Client ID
            </label>
            <input
              type="text"
              value={spotifyClientIdInput}
              onChange={(e) => setSpotifyClientIdInput(e.target.value)}
              placeholder="32-char Client ID"
              className="w-full px-3 py-2.5 text-sm bg-[#131923] border border-[#334155] rounded-md text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#10B981]"
            />
            <p className="mt-1.5 text-[11px] text-[#94A3B8] truncate">
              Redirect URI: {SpotifyAuthService.redirectUri} (APK: {SPOTIFY_APK_REDIRECT_URI})
            </p>
          </div>

          <div className="my-6 h-[2px] bg-[#232C3B]" />

          {/* VLC Media Player */}
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              VLC Media Player
            </h2>
            <button
              type="button"
              title="VLC Media Player Setup"
              onClick={() =>
                setGuideDialog({
                  title: 'VLC Media Player Setup',
                  steps: [
                    'No API key is required for VLC.',
                    'Enter a default media stream URL or select local/USB files directly inside the VLC Library tab.',
                    'Keep vlc:// as the app launch scheme.',
                  ],
                })
              }
              className="w-8 h-8 flex items-center justify-center text-[#94A3B8] hover:text-white rounded-lg cursor-pointer"
            >
              <Info className="w-5 h-5" />
            </button>
          </div>
          <p className="mt-1.5 text-[13px] text-[#94A3B8]">
            Default media stream URI or file URL, plus the VLC app launch
            scheme.
          </p>

          <div className="mt-3">
            <label className="block text-[11px] text-[#94A3B8] mb-1">
              Default Media File Path or URI
            </label>
            <input
              type="text"
              value={vlcSourceInput}
              onChange={(e) => setVlcSourceInput(e.target.value)}
              placeholder={DEFAULT_SAMPLE_VLC_MEDIA}
              className="w-full px-3 py-2.5 text-sm bg-[#131923] border border-[#334155] rounded-md text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          <div className="mt-3">
            <label className="block text-[11px] text-[#94A3B8] mb-1">
              VLC App Launch URI
            </label>
            <input
              type="text"
              value={vlcDeepLinkInput}
              onChange={(e) => setVlcDeepLinkInput(e.target.value)}
              placeholder={DEFAULT_VLC_DEEP_LINK}
              className="w-full px-3 py-2.5 text-sm bg-[#131923] border border-[#334155] rounded-md text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          <button
            type="button"
            onClick={handleSave}
            className="mt-6 h-12 rounded-full bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#0B0F17] font-semibold text-[15px] transition-colors cursor-pointer"
          >
            Save Settings
          </button>

          <button
            type="button"
            onClick={handleClear}
            className="mt-3 py-2 text-sm font-medium text-[#94A3B8] hover:text-white transition-colors cursor-pointer"
          >
            Clear Stored Settings
          </button>
        </div>
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Info,
  KeyRound,
  PauseCircle,
  Play,
  PlayCircle,
  Search,
  SkipBack,
  SkipForward,
  Tv,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import {
  STARTER_VIDEOS,
  YouTubeChannelSummary,
  YouTubeService,
  YouTubeVideoSummary,
} from '../services/youtubeService';

interface ActiveChannelView {
  title: string;
  subtitle?: string;
}

export const YoutubeWidget: React.FC<{ mini: boolean }> = ({ mini }) => {
  const {
    youtubeApiKey,
    youtubeVideoId,
    isNavigationSpeaking,
    setYoutubeApiKey,
    setYoutubeVideoId,
    showToast,
  } = useAppState();

  const [query, setQuery] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState(youtubeApiKey);
  const [activeVideoId, setActiveVideoId] = useState(youtubeVideoId);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [pausedByNav, setPausedByNav] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('Searching YouTube...');
  const [showKeyBar, setShowKeyBar] = useState(false);
  const [searchViewOpen, setSearchViewOpen] = useState(false);
  const [showGuideDialog, setShowGuideDialog] = useState(false);
  const [queue, setQueue] = useState<YouTubeVideoSummary[]>(STARTER_VIDEOS);
  const [channels, setChannels] = useState<YouTubeChannelSummary[]>([]);
  const [activeChannel, setActiveChannel] = useState<ActiveChannelView | null>(
    null,
  );
  const [previousSearchState, setPreviousSearchState] = useState<{
    queue: YouTubeVideoSummary[];
    channels: YouTubeChannelSummary[];
  } | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [searchError, setSearchError] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const isPlayingRef = useRef(false);

  useEffect(() => {
    setApiKeyInput(youtubeApiKey);
  }, [youtubeApiKey]);

  useEffect(() => {
    if (youtubeVideoId !== activeVideoId) {
      setActiveVideoId(youtubeVideoId);
      setPausedByNav(false);
    }
  }, [youtubeVideoId, activeVideoId]);

  const postYtCommand = useCallback(
    (func: string, args: unknown[] = []) => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(
        JSON.stringify({
          event: 'command',
          func,
          args,
        }),
        '*',
      );
    },
    [],
  );

  // Listen to YouTube IFrame API state events
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (typeof event.data !== 'string') return;
      if (!event.origin.includes('youtube.com')) return;
      try {
        const payload = JSON.parse(event.data) as {
          event?: string;
          info?: { playerState?: number };
        };
        if (
          payload.event === 'infoDelivery' &&
          typeof payload.info?.playerState === 'number'
        ) {
          const playing = payload.info.playerState === 1;
          isPlayingRef.current = playing;
          setIsPlaying(playing);
        }
      } catch {
        // Ignore non-JSON postMessages
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  // Automatically pause/resume during spoken navigation directions
  useEffect(() => {
    if (isNavigationSpeaking) {
      if (isPlayingRef.current && !pausedByNav) {
        setPausedByNav(true);
        postYtCommand('pauseVideo');
      }
    } else if (pausedByNav) {
      setPausedByNav(false);
      postYtCommand('playVideo');
    }
  }, [isNavigationSpeaking, pausedByNav, postYtCommand]);

  const activeSummary = useMemo<YouTubeVideoSummary>(() => {
    const match = queue.find((item) => item.videoId === activeVideoId);
    return (
      match ?? {
        videoId: activeVideoId,
        title: `YouTube Video (${activeVideoId})`,
        channel: 'YouTube',
        durationLabel: 'Stream',
      }
    );
  }, [queue, activeVideoId]);

  const selectVideo = (item: YouTubeVideoSummary) => {
    setPausedByNav(false);
    setSearchViewOpen(false);
    setQueue((prev) =>
      prev.some((v) => v.videoId === item.videoId) ? prev : [item, ...prev],
    );
    setActiveVideoId(item.videoId);
    setYoutubeVideoId(item.videoId);
  };

  const openChannel = async (target: {
    channelId?: string;
    channelUrl?: string;
    title?: string;
    subtitle?: string;
  }) => {
    const snapshotQueue = queue;
    const snapshotChannels = channels;
    const wasInChannel = activeChannel !== null;

    setSearchViewOpen(true);
    setIsSearching(true);
    setLoadingLabel(`Loading ${target.title || 'channel'} videos...`);

    const response = await YouTubeService.fetchChannelVideos({
      channelId: target.channelId,
      channelUrl: target.channelUrl,
      title: target.title,
      apiKey: youtubeApiKey,
    });

    setIsSearching(false);

    if (response.videos.length === 0) {
      showToast(
        `No public videos found for ${response.channelTitle || target.title || 'channel'}`,
      );
      return;
    }

    if (!wasInChannel) {
      setPreviousSearchState({
        queue: snapshotQueue,
        channels: snapshotChannels,
      });
    }
    setActiveChannel({
      title: response.channelTitle || target.title || 'Channel',
      subtitle: target.subtitle,
    });
    setQueue(response.videos);
  };

  const exitChannelView = () => {
    if (previousSearchState) {
      setQueue(previousSearchState.queue);
      setChannels(previousSearchState.channels);
      setPreviousSearchState(null);
    }
    setActiveChannel(null);
  };

  const submitQueryOrUrl = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const raw = query.trim();
    if (!raw) {
      setSearchViewOpen(true);
      return;
    }

    const parsedId = YouTubeService.extractVideoId(raw);
    if (parsedId) {
      selectVideo({
        videoId: parsedId,
        title: `YouTube Video (${parsedId})`,
        channel: 'Direct Link',
        durationLabel: 'Video',
      });
      setQuery('');
      return;
    }

    const channelTarget = YouTubeService.extractChannelTarget(raw);
    if (channelTarget) {
      setActiveChannel(null);
      await openChannel({
        channelId: channelTarget.channelId,
        channelUrl: channelTarget.channelUrl,
        title: raw,
      });
      return;
    }

    setSearchViewOpen(true);
    setIsSearching(true);
    setSearchError(null);
    setLoadingLabel('Searching YouTube...');
    const {
      videos,
      channels: matchedChannels,
      errorMessage,
    } = await YouTubeService.searchAll({
      query: raw,
      apiKey: youtubeApiKey,
    });
    setIsSearching(false);

    if (videos.length === 0 && matchedChannels.length === 0) {
      if (errorMessage) {
        setSearchError(errorMessage);
      }
      showToast(errorMessage || `No YouTube results found for "${raw}"`);
      return;
    }

    setSearchError(null);
    setActiveChannel(null);
    setPreviousSearchState(null);
    setChannels(matchedChannels);
    if (videos.length > 0) {
      setQueue(videos);
    }
  };

  const togglePlayPause = () => {
    setPausedByNav(false);
    if (isPlaying) {
      postYtCommand('pauseVideo');
      setIsPlaying(false);
      isPlayingRef.current = false;
    } else {
      postYtCommand('playVideo');
      setIsPlaying(true);
      isPlayingRef.current = true;
    }
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    postYtCommand(nextMuted ? 'mute' : 'unMute');
  };

  const stepVideo = (direction: number) => {
    if (queue.length === 0) return;
    const idx = queue.findIndex((v) => v.videoId === activeVideoId);
    const safeIdx = idx < 0 ? 0 : idx;
    const nextIdx = (safeIdx + direction + queue.length) % queue.length;
    selectVideo(queue[nextIdx]);
  };

  const pausedForNav = pausedByNav || isNavigationSpeaking;
  const embedSrc = `https://www.youtube.com/embed/${encodeURIComponent(
    activeVideoId,
  )}?enablejsapi=1&playsinline=1&rel=0&origin=${encodeURIComponent(
    typeof window !== 'undefined' ? window.location.origin : '',
  )}`;

  const openYoutubeHref = `https://www.youtube.com/watch?v=${encodeURIComponent(
    activeVideoId,
  )}`;

  return (
    <div className="w-full h-full bg-[#0B0F17] flex flex-col overflow-hidden">
      {/* Guide Dialog */}
      {showGuideDialog && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#131923] border border-[#232C3B] rounded-2xl max-w-md w-full p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-semibold text-[#F8FAFC]">
                How to get a YouTube Data API v3 Key
              </h3>
              <button
                type="button"
                onClick={() => setShowGuideDialog(false)}
                className="text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="space-y-2 text-[13px] text-[#CBD5E1] leading-relaxed list-decimal list-inside">
              <li>Open Google Cloud Console and select your project.</li>
              <li>
                Go to APIs &amp; Services &gt; Library and enable &quot;YouTube
                Data API v3&quot;.
              </li>
              <li>
                Create or copy an API Key under Credentials and paste it here
                for optional quota-backed API search. Built-in YouTube search
                and channel browsing work without a key.
              </li>
            </ol>
            <div className="mt-5 flex justify-end gap-2">
              <a
                href="https://console.cloud.google.com/apis/library/youtube.googleapis.com"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setShowGuideDialog(false)}
                className="px-3 py-1.5 text-xs font-medium text-[#38BDF8] hover:bg-white/5 rounded-lg"
              >
                Open Cloud Console
              </a>
              <button
                type="button"
                onClick={() => setShowGuideDialog(false)}
                className="px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:bg-white/5 rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header Bar */}
      <div
        className={`flex items-center gap-2 px-2.5 bg-[#131923] shrink-0 ${
          mini ? 'h-10' : 'h-12'
        }`}
      >
        <Tv className="w-[18px] h-[18px] text-[#FF0033] shrink-0" />
        <span
          className={`flex-1 min-w-0 truncate text-xs font-medium ${
            pausedForNav ? 'text-[#FCD34D]' : 'text-[#F1F5F9]'
          }`}
        >
          {pausedForNav
            ? `Paused for navigation · ${activeSummary.title}`
            : activeSummary.title}
        </span>

        <button
          type="button"
          title={searchViewOpen ? 'Back to player' : 'Search YouTube'}
          onClick={() => setSearchViewOpen((prev) => !prev)}
          className={`w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/5 cursor-pointer ${
            searchViewOpen ? 'text-[#FF0033]' : 'text-[#E2E8F0]'
          }`}
        >
          {searchViewOpen ? (
            <X className="w-[18px] h-[18px]" />
          ) : (
            <Search className="w-[18px] h-[18px]" />
          )}
        </button>

        <button
          type="button"
          title="Optional YouTube Data API v3 Key"
          onClick={() => setShowKeyBar((prev) => !prev)}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/5 cursor-pointer"
        >
          {showKeyBar ? (
            <X className="w-[17px] h-[17px]" />
          ) : (
            <KeyRound className="w-[17px] h-[17px]" />
          )}
        </button>

        <button
          type="button"
          title="How to get a YouTube Data API v3 Key"
          onClick={() => setShowGuideDialog(true)}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/5 cursor-pointer"
        >
          <Info className="w-[17px] h-[17px]" />
        </button>

        <a
          href={openYoutubeHref}
          target="_blank"
          rel="noopener noreferrer"
          className="px-2 py-1 text-[11px] font-semibold text-[#FF4D6D] hover:bg-white/5 rounded-lg shrink-0"
        >
          Open YT
        </a>
      </div>

      {/* Optional API Key Bar */}
      {showKeyBar && (
        <div className="px-2.5 py-2 bg-[#0F151F] flex items-center gap-2 shrink-0">
          <input
            type="password"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder="Optional YouTube Data API v3 Key"
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-[#131923] border border-[#334155] rounded text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#FF0033]"
          />
          <button
            type="button"
            onClick={() => {
              setYoutubeApiKey(apiKeyInput);
              setShowKeyBar(false);
              showToast('YouTube API key saved');
            }}
            className="px-3 h-9 rounded-full bg-[#FF0033] hover:bg-[#E1002D] text-white text-xs font-medium cursor-pointer"
          >
            Save
          </button>
        </div>
      )}

      {/* Search Input Row */}
      {(!mini || searchViewOpen) && (
        <form
          onSubmit={submitQueryOrUrl}
          className="px-3 pt-2 pb-1.5 flex items-center gap-2 shrink-0"
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search videos, channels, or @handle..."
            className="flex-1 min-w-0 px-3 py-2 text-[13px] bg-[#131923] border border-[#334155] rounded-[10px] text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#FF0033]"
          />
          <button
            type="submit"
            disabled={isSearching}
            className="h-10 px-3 rounded-full bg-[#FF0033] hover:bg-[#E1002D] text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
          >
            {isSearching ? (
              <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>{isSearching ? 'Searching' : 'Search'}</span>
          </button>
        </form>
      )}

      {/* Player + Search View Stack */}
      <div className="relative flex-1 min-h-0">
        {/* Player View (kept mounted so playback state persists across search toggle) */}
        <div
          className={`w-full h-full flex flex-col ${
            searchViewOpen ? 'hidden' : 'flex'
          }`}
        >
          <div className="flex-1 min-h-0 flex items-center justify-center bg-black">
            <div className="w-full h-full max-h-full aspect-video flex items-center justify-center">
              <iframe
                ref={iframeRef}
                key={activeVideoId}
                src={embedSrc}
                title={activeSummary.title}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                onLoad={() => {
                  // Subscribe to IFrame API state changes
                  iframeRef.current?.contentWindow?.postMessage(
                    JSON.stringify({ event: 'listening' }),
                    '*',
                  );
                }}
              />
            </div>
          </div>

          {/* Transport Bar */}
          <div
            className={`px-3 bg-[#131923] flex items-center gap-1 shrink-0 ${
              mini ? 'h-12' : 'h-[54px]'
            }`}
          >
            <button
              type="button"
              title="Previous video"
              onClick={() => stepVideo(-1)}
              className="p-1.5 text-[#E2E8F0] hover:text-white rounded-full cursor-pointer"
            >
              <SkipBack className="w-[22px] h-[22px]" />
            </button>

            <button
              type="button"
              title={isPlaying ? 'Pause' : 'Play'}
              onClick={togglePlayPause}
              className="p-1 text-[#FF0033] hover:text-[#FF335C] rounded-full cursor-pointer"
            >
              {isPlaying ? (
                <PauseCircle className="w-8 h-8" />
              ) : (
                <PlayCircle className="w-8 h-8" />
              )}
            </button>

            <button
              type="button"
              title="Next video"
              onClick={() => stepVideo(1)}
              className="p-1.5 text-[#E2E8F0] hover:text-white rounded-full cursor-pointer"
            >
              <SkipForward className="w-[22px] h-[22px]" />
            </button>

            {activeSummary.channelUrl || activeSummary.channelId ? (
              <button
                type="button"
                title={`Browse ${activeSummary.channel} channel`}
                onClick={() =>
                  openChannel({
                    channelId: activeSummary.channelId,
                    channelUrl: activeSummary.channelUrl,
                    title: activeSummary.channel,
                  })
                }
                className="ml-1.5 flex-1 min-w-0 truncate text-left text-[11px] text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
              >
                {activeSummary.channel} · {activeSummary.durationLabel}
              </button>
            ) : (
              <span className="ml-1.5 flex-1 min-w-0 truncate text-[11px] text-[#94A3B8]">
                {activeSummary.channel} · {activeSummary.durationLabel}
              </span>
            )}

            <button
              type="button"
              title={isMuted ? 'Unmute' : 'Mute'}
              onClick={toggleMute}
              className="p-1.5 text-[#CBD5E1] hover:text-white rounded-full cursor-pointer"
            >
              {isMuted ? (
                <VolumeX className="w-5 h-5" />
              ) : (
                <Volume2 className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>

        {/* Search / Channel / Queue Overlay */}
        {searchViewOpen && (
          <div className="absolute inset-0 bg-[#0B0F17] overflow-y-auto py-1.5">
            {isSearching ? (
              <div className="h-full flex flex-col items-center justify-center gap-3">
                <div className="w-7 h-7 border-2 border-[#FF0033] border-t-transparent rounded-full animate-spin" />
                <span className="text-xs text-[#CBD5E1]">{loadingLabel}</span>
              </div>
            ) : (
              <div>
                {searchError && (
                  <div className="mx-3 mt-1 mb-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2">
                    <p className="text-xs text-amber-200 leading-snug">
                      {searchError}
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowKeyBar(true)}
                      className="px-2.5 py-1 rounded-lg bg-[#FF0033] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      Add API Key
                    </button>
                  </div>
                )}

                {/* Active Channel Header */}
                {activeChannel && (
                  <div className="sticky top-0 z-10 flex items-center gap-2.5 px-3 py-2 bg-[#131923] border-b border-[#1E293B]">
                    {previousSearchState && (
                      <button
                        type="button"
                        onClick={exitChannelView}
                        title="Back to search results"
                        className="w-8 h-8 flex items-center justify-center rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[#F1F5F9] cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-semibold text-[#F8FAFC] truncate">
                        {activeChannel.title}
                      </div>
                      <div className="text-[11px] text-[#94A3B8] truncate">
                        {activeChannel.subtitle
                          ? `${activeChannel.subtitle} · ${queue.length} videos`
                          : `${queue.length} channel videos`}
                      </div>
                    </div>
                  </div>
                )}

                {/* Matching Channels Section */}
                {!activeChannel && channels.length > 0 && (
                  <div className="px-3 pt-1.5 pb-2 border-b border-[#1E293B]">
                    <div className="flex items-center gap-1.5 px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                      <Users className="w-3.5 h-3.5 text-[#FF4D6D]" />
                      <span>Channels</span>
                    </div>
                    <div className="space-y-1.5">
                      {channels.map((ch) => {
                        const metaParts = [ch.handle, ch.subscriberCount].filter(
                          Boolean,
                        );
                        const subtitle = metaParts.join(' · ');
                        return (
                          <button
                            key={ch.channelId || ch.channelUrl}
                            type="button"
                            onClick={() =>
                              openChannel({
                                channelId: ch.channelId,
                                channelUrl: ch.channelUrl,
                                title: ch.title,
                                subtitle,
                              })
                            }
                            className="w-full flex items-center gap-3 px-3 py-2 rounded-xl bg-[#131923] hover:bg-[#1B2433] border border-[#1E293B] text-left transition-colors cursor-pointer"
                          >
                            {ch.avatarUrl ? (
                              <img
                                src={ch.avatarUrl}
                                alt={ch.title}
                                className="w-9 h-9 rounded-full object-cover bg-[#1E293B] shrink-0"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-[#1E293B] flex items-center justify-center shrink-0">
                                <Users className="w-4 h-4 text-[#FF4D6D]" />
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="text-[13px] font-semibold text-[#F8FAFC] truncate">
                                {ch.title}
                              </div>
                              <div className="text-[11px] text-[#94A3B8] truncate">
                                {subtitle || 'YouTube Channel'}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 text-[11px] font-medium text-[#FF4D6D] shrink-0">
                              <span>Videos</span>
                              <ChevronRight className="w-4 h-4" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Video Results / Channel Videos */}
                <div className="divide-y divide-[#1E293B]">
                  {queue.map((item) => {
                    const isSelected = item.videoId === activeVideoId;
                    const canOpenChannel =
                      !activeChannel &&
                      Boolean(item.channelUrl || item.channelId);
                    const hasBrokenThumb = Boolean(brokenThumbs[item.videoId]);
                    const thumbUrl = `https://i.ytimg.com/vi/${encodeURIComponent(
                      item.videoId,
                    )}/mqdefault.jpg`;

                    return (
                      <div
                        key={item.videoId}
                        className={`flex items-center gap-2 pr-2 transition-colors ${
                          isSelected
                            ? 'bg-[#FF0033]/10'
                            : 'hover:bg-[#131923]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectVideo(item)}
                          className="flex-1 min-w-0 flex items-center gap-3 pl-3 pr-2 py-2 text-left cursor-pointer"
                        >
                          <div
                            className={`relative ${
                              mini ? 'w-20' : 'w-24'
                            } aspect-video rounded-lg overflow-hidden bg-[#131923] border shrink-0 flex items-center justify-center ${
                              isSelected
                                ? 'border-[#FF0033]'
                                : 'border-[#1E293B]'
                            }`}
                          >
                            {!hasBrokenThumb ? (
                              <img
                                src={thumbUrl}
                                alt={item.title}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setBrokenThumbs((prev) => ({
                                    ...prev,
                                    [item.videoId]: true,
                                  }))
                                }
                                className="w-full h-full object-cover"
                              />
                            ) : isSelected ? (
                              <Play className="w-5 h-5 text-[#FF4D6D]" />
                            ) : (
                              <Tv className="w-5 h-5 text-[#94A3B8]" />
                            )}

                            {isSelected && !hasBrokenThumb && (
                              <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                                <Play className="w-4 h-4 text-[#FF4D6D] fill-[#FF4D6D]" />
                              </div>
                            )}

                            {item.durationLabel && (
                              <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-[10px] leading-none font-medium text-[#F8FAFC]">
                                {item.durationLabel}
                              </span>
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div
                              className={`text-[13px] leading-snug line-clamp-2 text-[#F1F5F9] ${
                                isSelected ? 'font-semibold' : 'font-medium'
                              }`}
                            >
                              {item.title}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#94A3B8] truncate">
                              {item.channel}
                            </div>
                          </div>
                        </button>

                        {canOpenChannel && (
                          <button
                            type="button"
                            title={`Open ${item.channel} channel`}
                            onClick={() =>
                              openChannel({
                                channelId: item.channelId,
                                channelUrl: item.channelUrl,
                                title: item.channel,
                              })
                            }
                            className="px-2 py-1 text-[11px] font-medium text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B] rounded-lg shrink-0 cursor-pointer"
                          >
                            Channel
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

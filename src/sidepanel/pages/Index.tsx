/**
 * Video workspace page: follows the active YouTube tab, restores saved summary and caption state from storage, and starts summary and caption runs.
 */

import { CaptionControls } from "@ui/components/CaptionControls";
import { TranscriptPanel } from "@ui/components/TranscriptPanel";
import { VideoChat } from "@ui/components/VideoChat";
import { useToast } from "@ui/hooks/use-toast";
import { useVideoProcessing, type VideoProcessingOptions } from "@ui/hooks/use-video-processing";
import { currentVideoUrlFromMessage, fetchCurrentVideoState } from "@ui/lib/current-video";
import { subscribeToStoredVideoState } from "@ui/lib/stored-video-state-sync";
import { getCurrentVideoTab, getCurrentVideoUrl } from "@ui/lib/video-utils";
import { exampleData } from "@ui/services/example-data";
import {
  getRecommendationFilterSettings,
  setRecommendationFilterSetting,
} from "@ui/services/recommendationFilters";
import { triggerCaptionGeneration } from "@ui/services/streaming";
import { useCallback, useEffect, useRef, useState } from "react";

import { DEFAULTS, MESSAGE_ACTIONS, STORAGE_KEYS } from "@/core/constants";
import {
  FEED_FILTER_STORAGE_KEYS,
  FEED_HIDE_FILTER_KEYS,
  hasActiveHideFilters,
} from "@/core/recommendationFilters";
import { getStorageValue, setStorageValue } from "@/core/storage";
import type { ChromeMessage } from "@/core/utils/chrome";
import { extractVideoId } from "@/core/utils/url";

import {
  EMPTY_VIDEO_STATE,
  getTrackedStorageKeys,
  isVideoInfoForVideo,
  loadCachedVideoState,
} from "./index/cachedVideoState";
import { WorkspaceHeader } from "./index/WorkspaceHeader";

interface VideoSyncRequest {
  revision: number;
  kind: "navigation" | "retry" | "manual";
}

type CurrentVideoLoadResult = "started" | "superseded" | "unavailable";

// Line widths per paragraph; the short last lines make the placeholder read as paragraphs of speech.
const TRANSCRIPT_SKELETON_PARAGRAPHS = [
  ["100%", "94%", "97%", "58%"],
  ["96%", "100%", "71%"],
  ["98%", "92%", "100%", "64%"],
];

const RECOMMENDATION_FILTER_STORAGE_KEYS = new Set(
  FEED_HIDE_FILTER_KEYS.map((key) => FEED_FILTER_STORAGE_KEYS[key]),
);

const Index = () => {
  const [view, setView] = useState<"Transcript" | "Chat">("Transcript");
  const [transcriptToolbar, setTranscriptToolbar] = useState<HTMLDivElement | null>(null);
  const [isCaptionTrackLoading, setIsCaptionTrackLoading] = useState(false);
  const summaryStartRef = useRef(false);
  const currentUrlVideoIdRef = useRef<string | null>(null);
  const activeTabLookupRef = useRef(0);
  const videoSyncSequenceRef = useRef(0);
  const [initialUrl, setInitialUrl] = useState<string>("");
  const [videoSyncRequest, setVideoSyncRequest] = useState<VideoSyncRequest>({
    revision: 0,
    kind: "navigation",
  });
  const [isRefreshingVideo, setIsRefreshingVideo] = useState(false);
  const [isResolvingVideo, setIsResolvingVideo] = useState(true);
  const [hasActiveVideo, setHasActiveVideo] = useState(false);
  const [isExampleMode, setIsExampleMode] = useState(false);
  const [lastProcessedUrl, setLastProcessedUrl] = useState<string>("");
  const [showSubtitles, setShowSubtitles] = useState<boolean>(DEFAULTS.SHOW_SUBTITLES);
  const [recommendationFiltersEnabled, setRecommendationFiltersEnabled] = useState(false);
  const { toast } = useToast();
  const {
    isLoading,
    error,
    summaryResult,
    scrapedVideoInfo,
    scrapedTranscript,
    captionState,
    captionSegments,
    cancelCurrentRun,
    updateState,
    processVideo,
  } = useVideoProcessing();

  const requestVideoSync = useCallback((kind: VideoSyncRequest["kind"] = "navigation") => {
    setVideoSyncRequest((current) => ({
      revision: current.revision + 1,
      kind,
    }));
  }, []);

  const loadCurrentTabUrl = useCallback(
    async (kind: VideoSyncRequest["kind"] = "navigation"): Promise<CurrentVideoLoadResult> => {
      const lookupSequence = activeTabLookupRef.current + 1;
      activeTabLookupRef.current = lookupSequence;
      setIsResolvingVideo(true);
      const url = await getCurrentVideoUrl();
      if (lookupSequence !== activeTabLookupRef.current) return "superseded";
      if (!url) {
        videoSyncSequenceRef.current += 1;
        currentUrlVideoIdRef.current = null;
        cancelCurrentRun();
        setHasActiveVideo(false);
        setInitialUrl("");
        setLastProcessedUrl("");
        setIsExampleMode(false);
        setIsRefreshingVideo(false);
        setIsResolvingVideo(false);
        updateState(EMPTY_VIDEO_STATE);
        return "unavailable";
      }

      setHasActiveVideo(true);
      setIsExampleMode(false);
      setInitialUrl((previousUrl) => (previousUrl === url ? previousUrl : url));
      requestVideoSync(kind);
      return "started";
    },
    [cancelCurrentRun, requestVideoSync, updateState],
  );

  useEffect(() => {
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).get("example") === "1") {
      setIsResolvingVideo(false);
      return;
    }
    void loadCurrentTabUrl();

    const handleTabUpdate = (
      _tabId: number,
      changeInfo: chrome.tabs.TabChangeInfo,
      tab: chrome.tabs.Tab,
    ) => {
      if (tab.active && (changeInfo.url || changeInfo.title || changeInfo.status === "complete")) {
        void loadCurrentTabUrl(changeInfo.url ? "navigation" : "retry");
      }
    };

    const handleTabActivated = () => {
      void loadCurrentTabUrl();
    };

    if (typeof chrome !== "undefined" && chrome.tabs) {
      chrome.tabs.onUpdated.addListener(handleTabUpdate);
      chrome.tabs.onActivated.addListener(handleTabActivated);
    }

    return () => {
      if (typeof chrome !== "undefined" && chrome.tabs) {
        chrome.tabs.onUpdated.removeListener(handleTabUpdate);
        chrome.tabs.onActivated.removeListener(handleTabActivated);
      }
    };
  }, [loadCurrentTabUrl]);

  useEffect(() => {
    if (typeof chrome === "undefined" || !chrome.runtime?.onMessage) {
      return;
    }

    const handleRuntimeMessage = (message: ChromeMessage, sender: chrome.runtime.MessageSender) => {
      const nextUrl = currentVideoUrlFromMessage(message);
      if (!nextUrl) return false;

      void (async () => {
        const activeTab = await getCurrentVideoTab();
        const nextVideoId = extractVideoId(nextUrl);
        if (
          !sender.tab?.id ||
          sender.tab.id !== activeTab?.id ||
          nextVideoId !== extractVideoId(activeTab?.url ?? "")
        ) {
          return;
        }

        activeTabLookupRef.current += 1;
        setHasActiveVideo(true);
        setIsResolvingVideo(true);
        setIsExampleMode(false);
        setInitialUrl((previousUrl) => (previousUrl === nextUrl ? previousUrl : nextUrl));
        requestVideoSync();
      })();
      return false;
    };

    chrome.runtime.onMessage.addListener(handleRuntimeMessage);
    return () => {
      chrome.runtime.onMessage.removeListener(handleRuntimeMessage);
    };
  }, [requestVideoSync]);

  useEffect(() => {
    const loadShowSubtitles = async () => {
      try {
        const stored = await getStorageValue<boolean>(STORAGE_KEYS.SHOW_SUBTITLES);
        if (stored !== null) {
          setShowSubtitles(stored !== false);
        }
      } catch (error) {
        console.error("Failed to load subtitles overlay setting:", error);
      }
    };

    loadShowSubtitles();
  }, []);

  useEffect(() => {
    const loadRecommendationFilterState = async () => {
      try {
        const settings = await getRecommendationFilterSettings();
        setRecommendationFiltersEnabled(hasActiveHideFilters(settings));
      } catch (error) {
        console.error("Failed to load recommendation filter settings:", error);
      }
    };

    void loadRecommendationFilterState();

    if (typeof chrome === "undefined" || !chrome.storage?.onChanged) {
      return;
    }

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string,
    ) => {
      if (areaName !== "local") return;
      if (!Object.keys(changes).some((key) => RECOMMENDATION_FILTER_STORAGE_KEYS.has(key))) {
        return;
      }
      void loadRecommendationFilterState();
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  useEffect(() => {
    if (!initialUrl || isExampleMode) return;

    const nextVideoId = extractVideoId(initialUrl);
    if (!nextVideoId) return;

    let cancelled = false;
    const syncSequence = videoSyncSequenceRef.current + 1;
    videoSyncSequenceRef.current = syncSequence;

    const syncStateForVideoChange = async () => {
      try {
        const videoChanged = currentUrlVideoIdRef.current !== nextVideoId;
        const isManualRefresh = videoSyncRequest.kind === "manual";
        const forceRefresh = videoSyncRequest.kind !== "navigation";
        currentUrlVideoIdRef.current = nextVideoId;
        if (videoChanged || isManualRefresh) {
          cancelCurrentRun();
        }
        setLastProcessedUrl(initialUrl);
        if (videoChanged) {
          setView("Transcript");
          setIsCaptionTrackLoading(false);
          updateState(EMPTY_VIDEO_STATE);
        } else if (isManualRefresh) {
          updateState(EMPTY_VIDEO_STATE);
        }

        if (!forceRefresh && videoChanged) {
          const cachedState = await loadCachedVideoState(nextVideoId);
          if (cancelled || syncSequence !== videoSyncSequenceRef.current) return;
          updateState(cachedState ?? EMPTY_VIDEO_STATE);
        }

        const fetchedState = await fetchCurrentVideoState(nextVideoId, {
          forceRefresh,
        });
        if (
          cancelled ||
          syncSequence !== videoSyncSequenceRef.current ||
          currentUrlVideoIdRef.current !== nextVideoId
        ) {
          return;
        }

        if (!fetchedState) {
          if (isManualRefresh) {
            toast({
              title: "Refresh failed",
              description:
                "Couldn't read the active video yet. Try again after the page finishes loading.",
              variant: "destructive",
            });
          }
          return;
        }

        updateState({
          scrapedVideoInfo: fetchedState.videoInfo,
          scrapedTranscript: fetchedState.transcript,
          captionState: fetchedState.captionState,
          captionSegments: fetchedState.captionSegments,
        });
      } catch (error) {
        console.error("Failed to sync current video state:", error);
        if (videoSyncRequest.kind === "manual" && syncSequence === videoSyncSequenceRef.current) {
          toast({
            title: "Refresh failed",
            description: "Couldn't refresh the active video.",
            variant: "destructive",
          });
        }
      } finally {
        if (syncSequence === videoSyncSequenceRef.current) {
          setIsRefreshingVideo(false);
          setIsResolvingVideo(false);
        }
      }
    };

    void syncStateForVideoChange();

    return () => {
      cancelled = true;
    };
  }, [cancelCurrentRun, initialUrl, isExampleMode, toast, updateState, videoSyncRequest]);

  useEffect(() => {
    const trackedUrl = initialUrl || lastProcessedUrl;
    if (!trackedUrl || isLoading || isExampleMode) return;

    const videoId = extractVideoId(trackedUrl);
    if (!videoId || typeof chrome === "undefined" || !chrome.storage?.onChanged) return;

    return subscribeToStoredVideoState({
      relevantKeys: getTrackedStorageKeys(videoId),
      loadState: () => loadCachedVideoState(videoId),
      updateState: ({
        summaryResult,
        scrapedVideoInfo,
        scrapedTranscript,
        captionState,
        captionSegments,
      }) => {
        // Storage owns content, not the foreground request's loading or error state.
        updateState({
          ...(summaryResult ? { summaryResult } : {}),
          ...(scrapedVideoInfo ? { scrapedVideoInfo } : {}),
          ...(typeof scrapedTranscript === "string" ? { scrapedTranscript } : {}),
          // A summary-only cache entry has no caption data to replace the live track.
          ...(captionState || captionSegments?.length
            ? { captionState, captionSegments: captionSegments ?? [] }
            : {}),
        });
      },
      addStorageListener: (listener) => chrome.storage.onChanged.addListener(listener),
      removeStorageListener: (listener) => chrome.storage.onChanged.removeListener(listener),
      onError: (error) => {
        console.error("Failed to sync stored video state:", error);
      },
    });
  }, [initialUrl, isExampleMode, isLoading, lastProcessedUrl, updateState]);

  const handleToggleSubtitles = async () => {
    const nextState = !showSubtitles;
    setShowSubtitles(nextState);

    try {
      await setStorageValue(STORAGE_KEYS.SHOW_SUBTITLES, nextState);
    } catch (error) {
      console.error("Failed to save subtitles overlay setting:", error);
      setShowSubtitles(!nextState);
      toast({
        title: "Update failed",
        description: "Couldn't update subtitles overlay setting.",
        variant: "destructive",
      });
      return;
    }

    broadcastToggleSubtitles(nextState);
  };

  const handleToggleRecommendationFilters = async () => {
    const nextState = !recommendationFiltersEnabled;
    setRecommendationFiltersEnabled(nextState);

    try {
      await Promise.all(
        FEED_HIDE_FILTER_KEYS.map((key) => setRecommendationFilterSetting(key, nextState)),
      );
    } catch (error) {
      console.error("Failed to save recommendation filter settings:", error);
      try {
        const settings = await getRecommendationFilterSettings();
        setRecommendationFiltersEnabled(hasActiveHideFilters(settings));
      } catch (reloadError) {
        console.error("Failed to reload recommendation filter settings:", reloadError);
        setRecommendationFiltersEnabled(!nextState);
      }
      toast({
        title: "Update failed",
        description: "Couldn't update recommendation filters.",
        variant: "destructive",
      });
    }
  };

  const loadExample = useCallback(() => {
    setIsExampleMode(true);
    updateState({
      scrapedVideoInfo: exampleData.videoInfo,
      scrapedTranscript: exampleData.transcript,
      captionState: null,
      captionSegments: [],
      summaryResult: exampleData,
      isLoading: false,
      error: null,
    });

    setView("Chat");
  }, [updateState]);

  useEffect(() => {
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).get("example") === "1") {
      loadExample();
    }
  }, [loadExample]);

  const resolveVideoUrl = async (url: string): Promise<string | null> => {
    const trimmed = url.trim();
    if (trimmed) return trimmed;

    const currentTabUrl = await getCurrentVideoUrl();
    if (!currentTabUrl) return null;

    setInitialUrl(currentTabUrl);
    return currentTabUrl;
  };

  const broadcastToggleSubtitles = (nextState: boolean) => {
    if (typeof chrome === "undefined" || !chrome.tabs) return;

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      tabs.forEach((tab) => {
        if (!tab.id) return;
        chrome.tabs.sendMessage(
          tab.id,
          {
            action: MESSAGE_ACTIONS.TOGGLE_SUBTITLES,
            showSubtitles: nextState,
          },
          () => {
            if (chrome.runtime.lastError) {
              // Ignore when the content script isn't present (non-YouTube pages).
            }
          },
        );
      });
    });
  };

  const resolveVideoSource = async (url: string): Promise<string | null> => {
    const videoUrl = await resolveVideoUrl(url);
    if (videoUrl) return videoUrl;

    toast({
      title: "No video selected",
      description: "Open a YouTube watch page.",
    });
    return null;
  };

  const handleVideoSubmit = async (url: string, options?: VideoProcessingOptions) => {
    if (summaryStartRef.current || isLoading) return;
    summaryStartRef.current = true;
    const lookup = activeTabLookupRef.current;
    try {
      setIsExampleMode(false);

      const videoUrl = await resolveVideoSource(url);
      if (lookup !== activeTabLookupRef.current) return;
      if (!videoUrl) return;

      setLastProcessedUrl(videoUrl);

      const currentTranscript =
        extractVideoId(videoUrl) === currentUrlVideoIdRef.current
          ? scrapedTranscript || summaryResult?.transcript
          : undefined;
      const processingOptions = {
        ...options,
        transcript: options?.transcript || currentTranscript || undefined,
      };

      const result = await processVideo(videoUrl, processingOptions);
      if (lookup !== activeTabLookupRef.current) return;
      if (!result.success) {
        const error = result.error || {
          message: "Processing failed",
          type: "processing",
        };
        updateState({ error });

        toast({
          title: "Processing failed",
          description: error.message,
          variant: "destructive",
        });

        console.error("Processing error:", error.message);
      }
    } finally {
      summaryStartRef.current = false;
    }
  };

  const handleCaptionTrackChange = async (captionTrackId: string) => {
    const videoId = currentUrlVideoIdRef.current;
    if (!videoId || isCaptionTrackLoading) return;
    setIsCaptionTrackLoading(true);
    try {
      const state = await fetchCurrentVideoState(videoId, { captionTrackId });
      if (currentUrlVideoIdRef.current !== videoId) return;
      if (!state) throw new Error("The active video changed before the track could load.");
      updateState({
        scrapedVideoInfo: state.videoInfo,
        scrapedTranscript: state.transcript,
        captionState: state.captionState,
        captionSegments: state.captionSegments,
      });
    } finally {
      if (currentUrlVideoIdRef.current === videoId) setIsCaptionTrackLoading(false);
    }
  };

  const handleCaptionSubmit = async (rewriteLanguage: string | null) => {
    const videoId = currentUrlVideoIdRef.current;
    if (!videoId || !captionState || isCaptionTrackLoading || captionState.status === "refining")
      return;
    updateState({
      captionState: {
        ...captionState,
        status: "refining",
        translatedInto: rewriteLanguage ?? undefined,
        error: undefined,
      },
    });
    try {
      await triggerCaptionGeneration(initialUrl || lastProcessedUrl, {
        forceRegenerate: true,
        captionTrackId: captionState.selectedTrackId,
        confirmTranslation: captionState.translationRequired === true,
        rewriteLanguage,
      });
    } catch (error) {
      if (currentUrlVideoIdRef.current === videoId) {
        updateState({
          captionState: {
            ...captionState,
            status: "error",
            error: error instanceof Error ? error.message : "Caption refinement failed.",
          },
        });
      }
      throw error;
    }
  };

  const handleRefreshCurrentVideo = async () => {
    if (isRefreshingVideo) return;

    setIsRefreshingVideo(true);
    const result = await loadCurrentTabUrl("manual");
    if (result === "started") return;

    setIsRefreshingVideo(false);
    if (result === "superseded") return;

    toast({
      title: "Refresh failed",
      description: "Open a YouTube video in the active tab, then try again.",
      variant: "destructive",
    });
  };

  const activeVideoId = extractVideoId(initialUrl || lastProcessedUrl);
  const summaryVideoInfo = isVideoInfoForVideo(summaryResult?.videoInfo, activeVideoId)
    ? summaryResult?.videoInfo
    : null;
  const cachedVideoInfo = isVideoInfoForVideo(scrapedVideoInfo, activeVideoId)
    ? scrapedVideoInfo
    : null;
  const videoInfo = isExampleMode ? exampleData.videoInfo : cachedVideoInfo || summaryVideoInfo;
  const translationPending = captionState?.translationRequired && captionState.status !== "refined";
  const transcript = translationPending ? null : scrapedTranscript || summaryResult?.transcript;

  const isTrackLoading = isCaptionTrackLoading || isResolvingVideo || isLoading;
  const videoId = (isExampleMode ? extractVideoId(exampleData.videoInfo.url) : activeVideoId) || "";

  const chatOpen = !!videoId && view === "Chat";
  const captionControls =
    videoId && captionState?.tracks.length ? (
      <CaptionControls
        key={videoId}
        captionState={captionState}
        isTrackLoading={isTrackLoading}
        hasTranscript={Boolean(transcript)}
        onTrackChange={handleCaptionTrackChange}
        onRewrite={handleCaptionSubmit}
      />
    ) : null;

  return (
    <div className="video-workspace flex h-dvh flex-col overflow-hidden bg-background">
      <WorkspaceHeader
        video={videoInfo}
        loading={isResolvingVideo}
        showCaptions={showSubtitles}
        onToggleCaptions={handleToggleSubtitles}
        recommendationFiltersEnabled={recommendationFiltersEnabled}
        onToggleRecommendationFilters={() => void handleToggleRecommendationFilters()}
        isRefreshingVideo={isRefreshingVideo}
        onRefreshVideo={() => void handleRefreshCurrentVideo()}
      />
      {videoId && (
        <nav aria-label="Video tools" className="workspace-bar sidepanel-container shrink-0">
          <div className="workspace-tabs">
            {(["Transcript", "Chat"] as const).map((name) => (
              <button
                type="button"
                key={name}
                aria-pressed={view === name}
                className="workspace-tab"
                onClick={() => setView(name)}
              >
                {name}
              </button>
            ))}
          </div>
          {!chatOpen && (
            <div className="workspace-tools">
              {/* TranscriptPanel renders Search and Copy here, so its search state stays its own. */}
              <div ref={setTranscriptToolbar} className="contents" />
              {captionControls}
            </div>
          )}
        </nav>
      )}
      <main
        aria-label="Transcript"
        hidden={chatOpen}
        className="sidepanel-container min-h-0 flex-1 overflow-y-auto"
      >
        {transcript ? (
          <TranscriptPanel
            key={videoId}
            transcript={transcript}
            metadata={videoInfo}
            toolbar={transcriptToolbar}
            selectedTrackId={captionState?.selectedTrackId}
            segments={captionSegments}
            videoId={activeVideoId}
            isCaptionTrackLoading={isTrackLoading}
            isOpen={!chatOpen}
          />
        ) : isResolvingVideo ? (
          <div
            role="status"
            aria-label="Loading transcript"
            className="space-y-7 py-5 motion-safe:animate-pulse"
          >
            {TRANSCRIPT_SKELETON_PARAGRAPHS.map((widths, index) => (
              <div key={index} className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-3">
                <div className="mt-1 h-3 w-8 rounded-full bg-muted" />
                <div className="space-y-3.5">
                  {widths.map((width, line) => (
                    <div key={line} className="h-3.5 rounded-full bg-muted" style={{ width }} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p
            role="status"
            className="mx-auto max-w-xs py-10 text-center text-sm leading-relaxed text-muted-foreground"
          >
            {!videoId
              ? "Open a YouTube video to read its transcript or ask a question."
              : translationPending
                ? "Use Translate above to create English captions, or choose another track."
                : "No transcript is available for this video."}
          </p>
        )}
      </main>
      <VideoChat
        key={isExampleMode ? "example" : videoId}
        videoId={videoId}
        transcript={transcript || ""}
        isOpen={chatOpen}
        onOpen={() => setView("Chat")}
        videoReady={hasActiveVideo && !isResolvingVideo}
        contextLoading={isResolvingVideo}
        preview={isExampleMode}
        summary={summaryResult?.summary}
        videoInfo={videoInfo}
        isGenerating={isLoading}
        summaryError={error}
        onGenerate={(options) => void handleVideoSubmit(initialUrl || lastProcessedUrl, options)}
        onLoadExample={loadExample}
      />
    </div>
  );
};

export default Index;

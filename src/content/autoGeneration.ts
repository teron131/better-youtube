/**
 * Owns automatic subtitle generation eligibility, scheduling, and visibility-aware cancellation.
 */

import { STORAGE_KEYS, TIMING } from "@/core/constants";
import { isChromeContextValid as isExtensionContextValid } from "@/core/utils/chrome";
import { extractVideoId } from "@/core/utils/url";

import { isCurrentVideo } from "./videoHelpers";

export { isExtensionContextValid };

// Each video auto-generates at most once until clearAutoGenTrigger releases it.
const autoGenTriggered = new Set<string>();
const autoGenVisibilityWaiters = new Map<string, () => void>();
const TAB_VISIBLE_STATE = "visible";

export const AUTO_GENERATION_STORAGE_KEYS = [
  STORAGE_KEYS.AUTO_GENERATE,
  STORAGE_KEYS.LLM_API_KEY,
  STORAGE_KEYS.GEMINI_API_KEY,
] as const;

/** Also cancels the video's pending wait for the tab to become visible. */
export function clearAutoGenTrigger(videoId: string): void {
  autoGenTriggered.delete(videoId);
  autoGenVisibilityWaiters.get(videoId)?.();
  autoGenVisibilityWaiters.delete(videoId);
}

interface StorageResult {
  [key: string]: unknown;
}

export function canAutoGenerate(videoId: string, storageResult: StorageResult): boolean {
  if (storageResult[STORAGE_KEYS.AUTO_GENERATE] !== true) {
    console.log("Auto-gen skipped: setting disabled");
    return false;
  }

  const hasLlmKey = !!String(storageResult[STORAGE_KEYS.LLM_API_KEY] || "").trim();
  const hasGeminiKey = !!String(storageResult[STORAGE_KEYS.GEMINI_API_KEY] || "").trim();
  if (!hasLlmKey && !hasGeminiKey) {
    console.log("Auto-gen skipped: missing summarizer API key");
    return false;
  }

  if (autoGenTriggered.has(videoId)) {
    console.log("Auto-gen skipped: already triggered for video", videoId);
    return false;
  }

  return true;
}

function isVideoIdSame(originalVideoId: string): boolean {
  if (!isCurrentVideo(originalVideoId)) {
    const currentVideoId = extractVideoId(window.location.href);
    console.log("Auto-gen cancel: video ID changed", originalVideoId, "->", currentVideoId);
    clearAutoGenTrigger(originalVideoId);
    return false;
  }
  return true;
}

/** Releases the video's trigger when captions were turned off in the meantime. */
function areCaptionsEnabled(videoId: string): Promise<boolean> {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.SHOW_SUBTITLES], (checkResult) => {
      const captionsStillEnabled = checkResult[STORAGE_KEYS.SHOW_SUBTITLES] !== false;
      if (!captionsStillEnabled) {
        console.log("Auto-gen cancel: captions disabled");
        clearAutoGenTrigger(videoId);
        resolve(false);
      } else {
        resolve(true);
      }
    });
  });
}

async function executeAutoGen(
  videoId: string,
  triggerFn: () => void | Promise<void>,
): Promise<void> {
  if (!isVideoIdSame(videoId)) return;

  if (!(await areCaptionsEnabled(videoId)) || !isVideoIdSame(videoId)) return;

  try {
    await triggerFn();
  } catch (error) {
    console.error("Auto-gen execution failed:", error);
    clearAutoGenTrigger(videoId);
  }
}

function waitForVisibleTab(videoId: string, triggerFn: () => void): void {
  if (document.visibilityState === TAB_VISIBLE_STATE) {
    triggerFn();
    return;
  }

  if (autoGenVisibilityWaiters.has(videoId)) {
    return;
  }

  console.log("Auto-gen waiting for the tab to become visible:", videoId);

  const cleanup = () => {
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    autoGenVisibilityWaiters.delete(videoId);
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState !== TAB_VISIBLE_STATE) return;

    cleanup();

    if (!isExtensionContextValid()) {
      console.log("Context invalidated before auto-generation, aborting.");
      clearAutoGenTrigger(videoId);
      return;
    }

    console.log("Auto-gen visibility restored; triggering now for", videoId);
    triggerFn();
  };

  autoGenVisibilityWaiters.set(videoId, cleanup);
  document.addEventListener("visibilitychange", handleVisibilityChange);
}

function triggerWhenReady(videoId: string, triggerFn: () => void | Promise<void>): void {
  waitForVisibleTab(videoId, () => {
    void executeAutoGen(videoId, triggerFn);
  });
}

/** Reserve the video before waiting so a second load cannot schedule another run. */
export function scheduleAutoGen(
  videoId: string,
  triggerFn: () => void | Promise<void>,
  withDelay: boolean,
): void {
  autoGenTriggered.add(videoId);

  const triggerMode = withDelay ? "waiting for page to load..." : "triggering immediately...";
  console.log("Auto-gen enabled,", triggerMode, "videoId:", videoId);

  if (withDelay) {
    setTimeout(() => {
      if (!isExtensionContextValid()) {
        console.log("Context invalidated before auto-generation, aborting.");
        clearAutoGenTrigger(videoId);
        return;
      }
      console.log("Auto-gen delay elapsed; waiting for visible tab:", videoId);
      triggerWhenReady(videoId, triggerFn);
    }, TIMING.AUTO_GENERATION_DELAY_MS);
  } else {
    triggerWhenReady(videoId, triggerFn);
  }
}

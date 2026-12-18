/**
 * Overlays the extension's captions on the YouTube player, timing each update to the next caption boundary rather than a fixed polling interval.
 * One overlay and one controller exist per page, held in module state.
 */

import { ELEMENT_IDS, YOUTUBE } from "@/core/constants";
import { getCaptionFontSizes } from "@/core/fontSize";
import type { SubtitleSegment } from "@/core/storage";
import { extractVideoId } from "@/core/utils/url";

const MIN_SUBTITLE_SYNC_DELAY_MS = 50;
const MAX_SUBTITLE_SYNC_DELAY_MS = 1000;
const SUBTITLE_SYNC_LOOKAHEAD_MS = 120;

let videoPlayer: HTMLVideoElement | null = null;
let videoContainer: HTMLElement | null = null;
let activeVideoId: string | null = null;
let cachedPageUrl = "";
let cachedPageVideoId: string | null = null;

function getCurrentPageVideoId(): string | null {
  const currentUrl = window.location.href;
  if (currentUrl !== cachedPageUrl) {
    cachedPageUrl = currentUrl;
    cachedPageVideoId = extractVideoId(currentUrl);
  }

  return cachedPageVideoId;
}

class SubtitleView {
  private container: HTMLDivElement | null = null;
  private textElement: HTMLDivElement | null = null;
  private currentText = "";
  private isVisible = false;

  constructor() {
    this.ensureElements();
  }

  /** Reuses overlay elements already in the page, such as those left by a content script orphaned by an extension update, so the player never gets two overlays. */
  ensureElements(): void {
    const existingContainer = document.getElementById(
      ELEMENT_IDS.SUBTITLE_CONTAINER,
    ) as HTMLDivElement | null;
    const existingText = document.getElementById(
      ELEMENT_IDS.SUBTITLE_TEXT,
    ) as HTMLDivElement | null;
    if (existingContainer && existingText) {
      this.container = existingContainer;
      this.textElement = existingText;
      this.currentText = existingText.textContent || "";
      this.isVisible = getComputedStyle(existingContainer).display !== "none";
      return;
    }

    this.container = document.createElement("div");
    this.container.id = ELEMENT_IDS.SUBTITLE_CONTAINER;
    this.container.style.position = "absolute";
    this.container.style.zIndex = "9999";
    this.container.style.pointerEvents = "none";
    this.container.style.display = "none";

    this.textElement = document.createElement("div");
    this.textElement.id = ELEMENT_IDS.SUBTITLE_TEXT;
    this.container.appendChild(this.textElement);

    if (videoContainer) {
      if (getComputedStyle(videoContainer).position === "static") {
        videoContainer.style.position = "relative";
      }
      videoContainer.appendChild(this.container);
      console.log("Subtitle container added to video container.");
    } else {
      console.error("Cannot add subtitle container, video container not found.");
    }
  }

  setText(text: string): void {
    if (this.textElement && this.currentText !== text) {
      this.textElement.textContent = text;
      this.currentText = text;
    }
  }

  show(): void {
    if (this.container && !this.isVisible) {
      this.container.style.display = "block";
      this.isVisible = true;
    }
  }

  hide(): void {
    if (this.container && this.isVisible) {
      this.container.style.display = "none";
      this.isVisible = false;
    }
    if (this.textElement && this.currentText) {
      this.textElement.textContent = "";
      this.currentText = "";
    }
  }

  applyFontSize(scale: number): void {
    const sizeConfig = getCaptionFontSizes(scale);

    document.documentElement.style.setProperty("--caption-font-size-base", sizeConfig.base);
    document.documentElement.style.setProperty("--caption-font-size-max", sizeConfig.max);
    document.documentElement.style.setProperty("--caption-font-size-min", sizeConfig.min);
    document.documentElement.style.setProperty(
      "--caption-font-size-fullscreen",
      sizeConfig.fullscreen,
    );
    document.documentElement.style.setProperty(
      "--caption-font-size-fullscreen-max",
      sizeConfig.fullscreenMax,
    );

    // The stylesheet chooses normal or fullscreen constraints; remove the previous renderer's inline override.
    this.textElement?.style.removeProperty("font-size");
  }
}

class SubtitleController {
  private syncTimeoutId: number | null = null;
  private videoPlayer: HTMLVideoElement;
  private subtitles: SubtitleSegment[] = [];
  // Running maximum of endTime, so findSubtitleIndex can stop scanning back once no earlier caption can still be on screen.
  private maxEndTimeThroughIndex: number[] = [];
  private view: SubtitleView;
  private activeSubtitleIndex = -1;
  private normalizedSubtitleCache = new Map<number, string>();

  constructor(videoPlayer: HTMLVideoElement, subtitles: SubtitleSegment[], view: SubtitleView) {
    this.videoPlayer = videoPlayer;
    this.view = view;
    this.replaceSubtitles(subtitles);
  }

  start(): void {
    this.attachEventListeners();
    this.syncPlayback();
  }

  stop(): void {
    this.stopScheduledSync();
    this.detachEventListeners();
    this.view.hide();
  }

  updateSubtitles(subtitles: SubtitleSegment[]): void {
    this.replaceSubtitles(subtitles);
    this.activeSubtitleIndex = -1;
    this.syncPlayback();
  }

  private replaceSubtitles(subtitles: SubtitleSegment[]): void {
    this.subtitles = subtitles;
    this.normalizedSubtitleCache.clear();
    let maxEndTime = Number.NEGATIVE_INFINITY;
    this.maxEndTimeThroughIndex = subtitles.map((subtitle) => {
      maxEndTime = Math.max(maxEndTime, subtitle.endTime);
      return maxEndTime;
    });
  }

  private syncPlayback = (): void => {
    this.stopScheduledSync();

    if (activeVideoId && getCurrentPageVideoId() !== activeVideoId) {
      stopSubtitleDisplay();
      return;
    }

    if (Number.isNaN(this.videoPlayer.currentTime)) {
      this.scheduleNextSync(MAX_SUBTITLE_SYNC_DELAY_MS);
      return;
    }

    const currentTime = this.videoPlayer.currentTime * 1000;
    const nextSubtitleIndex = this.findSubtitleIndex(currentTime);
    const nextSyncDelay = this.getNextSyncDelay(currentTime, nextSubtitleIndex);

    if (nextSubtitleIndex === this.activeSubtitleIndex) {
      this.scheduleNextSync(nextSyncDelay);
      return;
    }

    this.activeSubtitleIndex = nextSubtitleIndex;

    if (nextSubtitleIndex < 0) {
      this.view.hide();
      this.scheduleNextSync(nextSyncDelay);
      return;
    }

    const normalizedText = this.getNormalizedSubtitleText(nextSubtitleIndex);
    if (!normalizedText) {
      this.view.hide();
      this.scheduleNextSync(nextSyncDelay);
      return;
    }

    this.view.setText(normalizedText);
    this.view.show();
    this.scheduleNextSync(nextSyncDelay);
  };

  private getNormalizedSubtitleText(subtitleIndex: number): string {
    const cachedText = this.normalizedSubtitleCache.get(subtitleIndex);
    if (cachedText !== undefined) {
      return cachedText;
    }

    const normalizedText = normalizeSubtitleText(this.subtitles[subtitleIndex]?.text || "");
    this.normalizedSubtitleCache.set(subtitleIndex, normalizedText);
    return normalizedText;
  }

  private findSubtitleIndex(timeMs: number): number {
    // YouTube transcript ranges can overlap; prefer the latest started active segment.
    const latestStartedIndex = this.findLatestStartedSubtitleIndex(timeMs);

    for (let index = latestStartedIndex; index >= 0; index--) {
      if (this.maxEndTimeThroughIndex[index] <= timeMs) {
        return -1;
      }

      const subtitle = this.subtitles[index];
      if (timeMs >= subtitle.startTime && timeMs < subtitle.endTime) {
        return index;
      }
    }

    return -1;
  }

  private findLatestStartedSubtitleIndex(timeMs: number): number {
    let low = 0;
    let high = this.subtitles.length;

    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (this.subtitles[mid].startTime <= timeMs) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }

    return low - 1;
  }

  private getNextSyncDelay(currentTimeMs: number, activeSubtitleIndex: number): number {
    const nextSubtitleStartMs =
      this.subtitles[this.findLatestStartedSubtitleIndex(currentTimeMs) + 1]?.startTime ?? null;
    const activeSubtitle = this.subtitles[activeSubtitleIndex];
    const activeSubtitleEndMs =
      activeSubtitle && currentTimeMs < activeSubtitle.endTime ? activeSubtitle.endTime : null;
    const nextBoundaryMs =
      nextSubtitleStartMs === null
        ? activeSubtitleEndMs
        : activeSubtitleEndMs === null
          ? nextSubtitleStartMs
          : Math.min(activeSubtitleEndMs, nextSubtitleStartMs);

    if (nextBoundaryMs === null) {
      return MAX_SUBTITLE_SYNC_DELAY_MS;
    }

    const playbackRate = Math.max(this.videoPlayer.playbackRate || 1, 0.25);
    const mediaDelayMs = nextBoundaryMs - currentTimeMs;
    const wallClockDelayMs = (mediaDelayMs - SUBTITLE_SYNC_LOOKAHEAD_MS) / playbackRate;

    return Math.max(
      MIN_SUBTITLE_SYNC_DELAY_MS,
      Math.min(MAX_SUBTITLE_SYNC_DELAY_MS, Math.ceil(wallClockDelayMs)),
    );
  }

  private scheduleNextSync(delayMs: number): void {
    if (this.videoPlayer.paused || this.videoPlayer.ended) {
      return;
    }

    this.syncTimeoutId = window.setTimeout(this.syncPlayback, delayMs);
  }

  private stopScheduledSync(): void {
    if (this.syncTimeoutId !== null) {
      window.clearTimeout(this.syncTimeoutId);
      this.syncTimeoutId = null;
    }
  }

  private handlePlay = (): void => {
    this.syncPlayback();
  };

  private handlePause = (): void => {
    this.stopScheduledSync();
  };

  private handleEnded = (): void => {
    this.stopScheduledSync();
    this.view.hide();
  };

  private handleSeeked = (): void => {
    this.activeSubtitleIndex = -1;
    this.syncPlayback();
  };

  private handleTimeUpdate = (): void => {
    this.syncPlayback();
  };

  private attachEventListeners(): void {
    this.videoPlayer.addEventListener("play", this.handlePlay);
    this.videoPlayer.addEventListener("pause", this.handlePause);
    this.videoPlayer.addEventListener("ended", this.handleEnded);
    this.videoPlayer.addEventListener("seeked", this.handleSeeked);
    this.videoPlayer.addEventListener("timeupdate", this.handleTimeUpdate);
    this.videoPlayer.addEventListener("ratechange", this.syncPlayback);
  }

  private detachEventListeners(): void {
    this.videoPlayer.removeEventListener("play", this.handlePlay);
    this.videoPlayer.removeEventListener("pause", this.handlePause);
    this.videoPlayer.removeEventListener("ended", this.handleEnded);
    this.videoPlayer.removeEventListener("seeked", this.handleSeeked);
    this.videoPlayer.removeEventListener("timeupdate", this.handleTimeUpdate);
    this.videoPlayer.removeEventListener("ratechange", this.syncPlayback);
  }
}

let activeController: SubtitleController | null = null;
let subtitleView: SubtitleView | null = null;

export function isNewVideoPlayer(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLVideoElement &&
    target !== videoPlayer &&
    target.matches(YOUTUBE.SELECTORS.VIDEO_PLAYER)
  );
}

/** Caches the player and its container in module state, which every later rendering call depends on. */
export function findVideoElements(): boolean {
  const player = document.querySelector<HTMLVideoElement>(YOUTUBE.SELECTORS.VIDEO_PLAYER);
  if (player !== videoPlayer) clearRenderer();
  videoPlayer = player;
  if (!videoPlayer) return false;

  videoContainer =
    document.querySelector(YOUTUBE.SELECTORS.MOVIE_PLAYER) ||
    document.querySelector(YOUTUBE.SELECTORS.VIDEO_CONTAINER) ||
    videoPlayer.parentElement;

  return !!videoContainer;
}

export function createSubtitleElements(): void {
  if (!subtitleView) {
    subtitleView = new SubtitleView();
  } else {
    subtitleView.ensureElements();
  }
}

export function applyCaptionFontSize(scale: number): void {
  if (!subtitleView) createSubtitleElements();
  subtitleView?.applyFontSize(scale);
}

/** Updates the running controller in place for the same video; a different video restarts it. */
export function startSubtitleDisplay(currentSubtitles: SubtitleSegment[], videoId: string): void {
  if (!videoPlayer) {
    return;
  }

  if (!subtitleView) createSubtitleElements();
  if (!subtitleView) return;

  if (activeController && activeVideoId === videoId) {
    activeController.updateSubtitles(currentSubtitles);
    return;
  }

  stopSubtitleDisplay();
  activeVideoId = videoId;

  console.log("Starting subtitle display sync.");

  activeController = new SubtitleController(videoPlayer, currentSubtitles, subtitleView);
  activeController.start();
}

function stopSubtitleDisplay(): void {
  activeController?.stop();
  activeController = null;
  activeVideoId = null;
}

export function clearRenderer(): void {
  stopSubtitleDisplay();
  subtitleView?.hide();
}

function normalizeSubtitleText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

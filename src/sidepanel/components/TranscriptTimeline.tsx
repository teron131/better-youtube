/** Displays timed captions as paragraphs of speech that highlight playback until the reader scrolls, drags, selects, or searches. */

import { LocateFixed } from "lucide-react";
import {
  type KeyboardEvent,
  memo,
  type MutableRefObject,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { SubtitleSegment } from "@/core/storage";
import { formatTimestamp } from "@/core/utils/date";

import { Button } from "./ui/button";

interface TranscriptTimelineProps {
  segments: readonly SubtitleSegment[];
  content: readonly ReactNode[];
  activeMatchIndex: number | null;
  currentTimeMs: number | null;
  canSeek: boolean;
  controls: ReactNode;
  onSeek: (timeMs: number) => Promise<void>;
}

// Fractions of the list's height: a followed or browsed phrase lands on the reading line, and following turns the page only once the spoken phrase leaves the band.
const READING_LINE = 0.25;
const FOLLOW_BAND_TOP = 0.08;
const FOLLOW_BAND_BOTTOM = 0.75;

/**
 * The text stays still while the highlight moves through it; any reader-driven scroll, rail drag, keyboard browse, text selection, or search match stops following until the reader syncs back or seeks.
 * Requires at least one segment.
 */
export function TranscriptTimeline({
  segments,
  content,
  activeMatchIndex,
  currentTimeMs,
  canSeek,
  controls,
  onSeek,
}: TranscriptTimelineProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const phraseRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const programmaticScroll = useRef(false);
  const scrollFrame = useRef(0);
  const followedIndex = useRef(-1);
  const [following, setFollowing] = useState(true);
  const [browseIndex, setBrowseIndex] = useState(0);
  const paragraphs = useMemo(() => groupParagraphs(segments), [segments]);
  const firstTime = segments[0].startTime;
  const lastTime = segments[segments.length - 1].startTime;
  const endTime = segments[segments.length - 1].endTime;
  const playbackIndex = currentTimeMs === null ? -1 : findCaptionIndex(segments, currentTimeMs);
  const currentBrowseIndex =
    following && playbackIndex >= 0 ? playbackIndex : Math.min(browseIndex, segments.length - 1);
  const position =
    following && currentTimeMs !== null ? currentTimeMs : segments[currentBrowseIndex].startTime;
  const cursor = Math.max(firstTime, Math.min(position, lastTime));
  const elapsed = (cursor - firstTime) / Math.max(1, lastTime - firstTime);
  // The latest started caption stays spoken through the pause after it; only a caption still on screen is current.
  const playedIndex = currentTimeMs !== null && currentTimeMs < firstTime ? -1 : playbackIndex;
  const activeIndex =
    playedIndex >= 0 && currentTimeMs !== null && currentTimeMs < segments[playedIndex].endTime
      ? playedIndex
      : -1;

  /** Browsing changes only scroll position; seeking is exclusively a timestamp's or phrase's click. */
  const scrollToCaption = useCallback((index: number, behavior: ScrollBehavior = "auto") => {
    const list = listRef.current;
    const phrase = phraseRefs.current[index];
    if (!list || !phrase) return;
    programmaticScroll.current = true;
    let top = phrase.offsetTop - list.clientHeight * READING_LINE;
    // A paragraph that starts just above the reading line is shown from its first line.
    const paragraph = phrase.closest<HTMLElement>(".caption-paragraph");
    if (paragraph && paragraph.offsetTop >= top) top = paragraph.offsetTop;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollTo({ top, behavior: reduceMotion ? "auto" : behavior });
    setBrowseIndex(index);
    cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = requestAnimationFrame(() => {
        programmaticScroll.current = false;
      });
    });
  }, []);

  useEffect(() => () => cancelAnimationFrame(scrollFrame.current), []);

  const stopFollowing = useCallback(() => {
    followedIndex.current = -1;
    setFollowing(false);
  }, []);

  // The first follow jumps into place; later captions scroll only when the spoken phrase nears an edge.
  useEffect(() => {
    if (!following || playbackIndex < 0 || playbackIndex === followedIndex.current) return;
    const firstFollow = followedIndex.current === -1;
    followedIndex.current = playbackIndex;
    const list = listRef.current;
    const phrase = phraseRefs.current[playbackIndex];
    if (!list || !phrase) return;
    const listTop = list.getBoundingClientRect().top;
    const { top, bottom } = phrase.getBoundingClientRect();
    const inBand =
      top - listTop >= list.clientHeight * FOLLOW_BAND_TOP &&
      bottom - listTop <= list.clientHeight * FOLLOW_BAND_BOTTOM;
    if (firstFollow || !inBand) scrollToCaption(playbackIndex, firstFollow ? "auto" : "smooth");
  }, [following, playbackIndex, scrollToCaption]);

  useEffect(() => {
    if (activeMatchIndex === null) return;
    const match = listRef.current?.querySelector<HTMLElement>(
      `mark[data-match-index="${activeMatchIndex}"]`,
    );
    const index = Number(match?.closest<HTMLElement>("[data-caption-index]")?.dataset.captionIndex);
    if (match && Number.isInteger(index)) {
      stopFollowing();
      scrollToCaption(index);
    }
  }, [activeMatchIndex, content, scrollToCaption, stopFollowing]);

  const seekTime = useCallback(
    (index: number) => {
      setFollowing(true);
      void onSeek(segments[index].startTime);
    },
    [onSeek, segments],
  );

  // A click that ends a text selection is a selection, not a seek.
  const seekPhrase = useCallback(
    (index: number) => {
      if (canSeek && window.getSelection()?.isCollapsed !== false) seekTime(index);
    },
    [canSeek, seekTime],
  );

  const handleScroll = () => {
    const list = listRef.current;
    // Not gated on `following`: the scroll from the wheel step that stops following arrives before that state renders.
    if (!list || programmaticScroll.current) return;
    if (list.scrollTop <= 0) {
      setBrowseIndex(0);
      return;
    }
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 1) {
      setBrowseIndex(segments.length - 1);
      return;
    }
    // Phrases on one line share an offsetTop, so offsets stay in caption order for the search.
    const anchor = list.scrollTop + list.clientHeight * READING_LINE;
    let low = 0;
    let high = segments.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((phraseRefs.current[middle]?.offsetTop ?? 0) <= anchor) low = middle;
      else high = middle - 1;
    }
    setBrowseIndex(low);
  };

  const handleTimelineKey = (event: KeyboardEvent<HTMLInputElement>) => {
    let index: number;
    switch (event.key) {
      case "ArrowUp":
      case "ArrowRight":
        index = Math.min(segments.length - 1, currentBrowseIndex + 1);
        break;
      case "ArrowDown":
      case "ArrowLeft":
        index = Math.max(0, currentBrowseIndex - 1);
        break;
      case "Home":
        index = 0;
        break;
      case "End":
        index = segments.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    stopFollowing();
    scrollToCaption(index);
  };

  return (
    <div
      className="caption-timeline flex h-full min-h-48 flex-col"
      data-hours={endTime >= 3_600_000}
    >
      {controls}
      {lastTime > firstTime && (
        <input
          type="range"
          className="caption-timeline-rail shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{
            backgroundImage: `linear-gradient(to right, var(--playback) ${elapsed * 100}%, hsl(var(--border)) ${elapsed * 100}%)`,
          }}
          aria-label="Browse captions without seeking video"
          aria-valuetext={`${formatTimestamp(position)} of ${formatTimestamp(endTime)}`}
          title={`${formatTimestamp(position)} of ${formatTimestamp(endTime)}. Drag to browse captions`}
          min={firstTime}
          max={lastTime}
          step={1}
          value={cursor}
          onChange={(event) => {
            stopFollowing();
            scrollToCaption(findCaptionIndex(segments, Number(event.target.value)));
          }}
          onKeyDown={handleTimelineKey}
        />
      )}
      {/* Sync floats over the text so stopping to read never shifts the lines being read. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={listRef}
          role="region"
          aria-label="Timestamped captions"
          className="caption-timeline-lines relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
          onScroll={handleScroll}
          onWheel={stopFollowing}
          onTouchMove={stopFollowing}
          onPointerDown={(event) => {
            // Seeking keeps following, so pressing a timestamp or seekable phrase must not stop it first.
            if (
              event.target instanceof Element &&
              !event.target.closest("button, [data-seekable]")
            ) {
              stopFollowing();
            }
          }}
          onPointerUp={() => {
            // Following would scroll a selection away while it is being copied.
            if (window.getSelection()?.isCollapsed === false) stopFollowing();
          }}
        >
          {paragraphs.map(({ first, last }) => (
            <Paragraph
              key={first}
              segments={segments}
              content={content}
              first={first}
              last={last}
              played={Math.min(Math.max(playedIndex, first - 1), last + 1)}
              active={activeIndex >= first && activeIndex <= last ? activeIndex : -1}
              canSeek={canSeek}
              onSeekTime={seekTime}
              onSeekPhrase={seekPhrase}
              phraseRefs={phraseRefs}
            />
          ))}
        </div>
        {!following && currentTimeMs !== null && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="absolute inset-x-0 bottom-3 mx-auto h-9 w-fit gap-1.5 rounded-full px-3.5 text-[13px] font-semibold shadow-lg shadow-black/60 duration-150 animate-in fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none"
            onClick={() => setFollowing(true)}
          >
            <LocateFixed aria-hidden="true" />
            Sync to video · <span className="tabular-nums">{formatTimestamp(currentTimeMs)}</span>
          </Button>
        )}
      </div>
    </div>
  );
}

interface ParagraphProps {
  segments: readonly SubtitleSegment[];
  content: readonly ReactNode[];
  first: number;
  last: number;
  /** The latest started caption, clamped to `first - 1`…`last + 1` so paragraphs away from the playhead keep equal props and skip rendering. */
  played: number;
  /** The caption still on screen, or -1 when it is outside this paragraph. */
  active: number;
  canSeek: boolean;
  onSeekTime: (index: number) => void;
  onSeekPhrase: (index: number) => void;
  phraseRefs: MutableRefObject<Array<HTMLSpanElement | null>>;
}

const Paragraph = memo(function Paragraph({
  segments,
  content,
  first,
  last,
  played,
  active,
  canSeek,
  onSeekTime,
  onSeekPhrase,
  phraseRefs,
}: ParagraphProps) {
  const timestamp = formatTimestamp(segments[first].startTime);
  const phrases: ReactNode[] = [];
  for (let index = first; index <= last; index++) {
    if (index > first)
      phrases.push(captionSeparator(segments[index - 1].text, segments[index].text));
    phrases.push(
      <span
        key={index}
        ref={(element) => {
          phraseRefs.current[index] = element;
        }}
        data-caption-index={index}
        data-seekable={canSeek || undefined}
        data-spoken={(index <= played && index !== active) || undefined}
        aria-current={index === active ? "true" : undefined}
        className="caption-phrase"
        title={canSeek ? `Seek to ${formatTimestamp(segments[index].startTime)}` : undefined}
        onClick={() => onSeekPhrase(index)}
      >
        {content[index]}
      </span>,
    );
  }
  return (
    <div
      className="caption-paragraph"
      data-current={(played >= first && played <= last) || undefined}
    >
      <button
        type="button"
        className="caption-timestamp min-h-6 select-none text-[13px] font-semibold leading-6 tabular-nums"
        aria-label={`Seek video to ${timestamp}`}
        title={canSeek ? `Seek to ${timestamp}` : "Open this video to seek"}
        disabled={!canSeek}
        onClick={() => onSeekTime(first)}
      >
        {timestamp}
      </button>
      <p className="select-text">{phrases}</p>
    </div>
  );
});

// A paragraph ends at a pause, at a sentence end once it holds a few lines, or at a hard cap so unpunctuated auto-captions still break. Lengths are characters, since the goal is paragraphs a few lines long whatever the speaking rate.
const PAUSE_MS = 2_000;
const SENTENCE_BREAK_AFTER_CHARS = 120;
const PARAGRAPH_MAX_CHARS = 360;
// Matches a closing sentence mark and any closing quotes or brackets: `"Six Math Essentials."` and `本です。」` end sentences; `I have a` does not.
const SENTENCE_END = /[.!?。！？]["'”’)\]」』]*$/u;

/** Groups caption indices into paragraphs, in order and covering every segment. */
function groupParagraphs(segments: readonly SubtitleSegment[]) {
  const paragraphs: Array<{ first: number; last: number }> = [];
  let first = 0;
  let length = segments[0].text.length;
  for (let index = 1; index < segments.length; index++) {
    const previous = segments[index - 1];
    if (
      segments[index].startTime - previous.endTime >= PAUSE_MS ||
      length >= PARAGRAPH_MAX_CHARS ||
      (length >= SENTENCE_BREAK_AFTER_CHARS && SENTENCE_END.test(previous.text.trim()))
    ) {
      paragraphs.push({ first, last: index - 1 });
      first = index;
      length = 0;
    }
    length += segments[index].text.length;
  }
  paragraphs.push({ first, last: segments.length - 1 });
  return paragraphs;
}

// Chinese and Japanese captions join without a space: `日本語` + `です` → `日本語です`; others take one: `I'm a` + `professor` → `I'm a professor`.
const UNSPACED_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

export function captionSeparator(previous: string, next: string) {
  return UNSPACED_SCRIPT.test(previous.trimEnd().slice(-1)) ||
    UNSPACED_SCRIPT.test(next.trimStart().charAt(0))
    ? ""
    : " ";
}

/** Finds the latest started caption without scanning hundreds of rows on every playback tick. */
function findCaptionIndex(segments: readonly SubtitleSegment[], timeMs: number): number {
  let low = 0;
  let high = segments.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (segments[middle].startTime <= timeMs) low = middle;
    else high = middle - 1;
  }
  return low;
}

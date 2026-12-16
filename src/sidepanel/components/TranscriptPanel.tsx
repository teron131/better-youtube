/** Displays, searches, and copies the selected caption track's transcript, and seeks the video from its timestamps and phrases. Search and Copy render into the page's tool bar. */

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Button } from "@ui/components/ui/button";
import { Input } from "@ui/components/ui/input";
import { useToast } from "@ui/hooks/use-toast";
import { useVideoPlayback } from "@ui/hooks/use-video-playback";
import { buildTranscriptWithMetadata, type TranscriptCopyMetadata } from "@ui/lib/transcript-copy";
import { ChevronDown, ChevronUp, ClipboardList, Copy, Search, X } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import type { SubtitleSegment } from "@/core/storage";

import { captionSeparator, TranscriptTimeline } from "./TranscriptTimeline";

interface TranscriptPanelProps {
  transcript: string;
  segments: readonly SubtitleSegment[];
  videoId: string | null;
  metadata?: TranscriptCopyMetadata | null;
  /** Where Search and Copy render; null while another view owns the bar. */
  toolbar: HTMLElement | null;
  selectedTrackId: string | undefined;
  isCaptionTrackLoading: boolean;
  isOpen: boolean;
}

export const TranscriptPanel = ({
  transcript,
  segments,
  videoId,
  metadata,
  toolbar,
  selectedTrackId,
  isCaptionTrackLoading,
  isOpen,
}: TranscriptPanelProps) => {
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0);
  const [isCopyMenuOpen, setIsCopyMenuOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchButton = useRef<HTMLButtonElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();
  const { currentTimeMs, isAvailable, seekTo } = useVideoPlayback(
    videoId,
    isOpen && segments.length > 0,
  );
  const searchResult = useMemo(
    () =>
      highlightTranscriptLines(
        segments.length ? segments.map((segment) => segment.text) : [transcript],
        deferredSearchQuery,
        currentMatchIndex,
      ),
    [segments, transcript, deferredSearchQuery, currentMatchIndex],
  );
  const { text: captionText, matchCount } = searchResult;

  const copyTranscript = async (withDetails: boolean) => {
    try {
      await navigator.clipboard.writeText(
        withDetails ? buildTranscriptWithMetadata(captionText, metadata) : captionText,
      );
      toast({
        title: "Copied!",
        description: withDetails
          ? "Transcript and video details copied to clipboard"
          : "Transcript copied to clipboard",
      });
    } catch {
      toast({
        title: "Copy failed",
        description: withDetails
          ? "Unable to copy transcript details"
          : "Unable to copy transcript",
        variant: "destructive",
      });
    }
  };

  const seekToCaption = useCallback(
    async (timeMs: number) => {
      try {
        await seekTo(timeMs);
      } catch (error) {
        toast({
          title: "Unable to seek video",
          description: error instanceof Error ? error.message : undefined,
          variant: "destructive",
        });
      }
    },
    [seekTo, toast],
  );

  useEffect(() => {
    setCurrentMatchIndex((index) => Math.min(index, Math.max(0, matchCount - 1)));
  }, [matchCount]);

  const handleSearch = useCallback((query: string) => {
    setSearchQuery(query);
    setCurrentMatchIndex(0);
  }, []);

  const navigateMatches = useCallback(
    (direction: "next" | "prev") => {
      if (matchCount === 0) return;

      if (direction === "next") {
        setCurrentMatchIndex((prev) => (prev + 1) % matchCount);
      } else {
        setCurrentMatchIndex((prev) => (prev - 1 + matchCount) % matchCount);
      }
    },
    [matchCount],
  );

  const closeSearch = useCallback(() => {
    setSearching(false);
    searchButton.current?.focus();
    setSearchQuery("");
    setCurrentMatchIndex(0);
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape") closeSearch();
      if (e.key === "Enter" && matchCount > 0) {
        e.preventDefault();
        navigateMatches("next");
      }
    },
    [closeSearch, matchCount, navigateMatches],
  );

  useEffect(() => {
    if (!segments.length && transcriptRef.current && deferredSearchQuery.trim()) {
      const marks = transcriptRef.current.querySelectorAll("mark");
      if (marks[currentMatchIndex]) {
        marks[currentMatchIndex].scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    }
  }, [currentMatchIndex, deferredSearchQuery, segments.length]);

  const controls = searching && (
    <div className="flex min-h-11 shrink-0 items-center gap-1 pb-1">
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="text"
          autoFocus
          placeholder="Search transcript"
          aria-label="Search transcript"
          value={searchQuery}
          onChange={(e) => handleSearch(e.target.value)}
          onKeyDown={handleKeyDown}
          className={`h-9 rounded-full border-0 bg-muted pl-9 text-sm focus-visible:ring-1 focus-visible:ring-muted-foreground focus-visible:ring-offset-0 ${searchQuery ? "pr-28" : "pr-10"}`}
        />
        <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {searchQuery && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {matchCount > 0 ? `${currentMatchIndex + 1}/${matchCount}` : "No matches"}
            </span>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={closeSearch}
            aria-label="Close search"
            className="size-7 rounded-full"
          >
            <X />
          </Button>
        </div>
      </div>
      {matchCount > 0 && (
        <>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigateMatches("prev")}
            aria-label="Previous search match"
            className="size-9 shrink-0 rounded-full"
          >
            <ChevronUp />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigateMatches("next")}
            aria-label="Next search match"
            className="size-9 shrink-0 rounded-full"
          >
            <ChevronDown />
          </Button>
        </>
      )}
    </div>
  );

  const tools = (
    <>
      <Button
        type="button"
        ref={searchButton}
        variant="ghost"
        size="icon"
        className="size-8 rounded-full aria-pressed:bg-accent"
        aria-label="Search transcript"
        aria-pressed={searching}
        title="Search transcript"
        onClick={() => (searching ? closeSearch() : setSearching(true))}
      >
        <Search />
      </Button>
      <PopoverPrimitive.Root open={isCopyMenuOpen} onOpenChange={setIsCopyMenuOpen}>
        <PopoverPrimitive.Trigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full data-[state=open]:bg-accent"
            aria-label="Copy transcript"
            title="Copy transcript"
            disabled={isCaptionTrackLoading || !captionText}
          >
            <Copy aria-hidden="true" />
          </Button>
        </PopoverPrimitive.Trigger>
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            align="end"
            sideOffset={4}
            className="panel-popover z-50 min-w-[12rem] overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
          >
            {COPY_CHOICES.map(({ withDetails, label, icon: ChoiceIcon }) => (
              <button
                key={label}
                type="button"
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground"
                onClick={() => {
                  setIsCopyMenuOpen(false);
                  void copyTranscript(withDetails);
                }}
              >
                <ChoiceIcon className="text-muted-foreground" aria-hidden="true" />
                {label}
              </button>
            ))}
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
    </>
  );
  return (
    <>
      {toolbar && createPortal(tools, toolbar)}
      {segments.length ? (
        <TranscriptTimeline
          key={selectedTrackId || "captions"}
          segments={segments}
          content={searchResult.content}
          activeMatchIndex={deferredSearchQuery.trim() && matchCount ? currentMatchIndex : null}
          currentTimeMs={currentTimeMs}
          canSeek={isAvailable && !isCaptionTrackLoading}
          onSeek={seekToCaption}
          controls={controls}
        />
      ) : (
        <>
          {controls}
          <div ref={transcriptRef} className="contain-layout py-3">
            <div className="select-text whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
              {searchResult.content[0]}
            </div>
          </div>
        </>
      )}
    </>
  );
};

const COPY_CHOICES = [
  { withDetails: false, label: "Transcript only", icon: Copy },
  { withDetails: true, label: "With video details", icon: ClipboardList },
] as const;

/** Keeps search matches continuous across caption boundaries while rendering timestamps separately. */
function highlightTranscriptLines(lines: string[], query: string, activeMatchIndex: number) {
  let text = "";
  const starts = lines.map((line, index) => {
    if (index > 0) text += captionSeparator(lines[index - 1], line);
    const start = text.length;
    text += line;
    return start;
  });
  const matches = query.trim()
    ? Array.from(text.matchAll(new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi")))
    : [];
  let firstMatch = 0;
  const content = lines.map((line, lineIndex) => {
    const lineStart = starts[lineIndex];
    if (!matches.length) return line;
    const lineEnd = lineStart + line.length;
    while (
      firstMatch < matches.length &&
      matches[firstMatch].index + matches[firstMatch][0].length <= lineStart
    ) {
      firstMatch++;
    }
    const nodes: ReactNode[] = [];
    let cursor = 0;
    for (
      let index = firstMatch;
      index < matches.length && matches[index].index < lineEnd;
      index++
    ) {
      const match = matches[index];
      const start = Math.max(0, match.index - lineStart);
      const end = Math.min(line.length, match.index + match[0].length - lineStart);
      if (start > cursor) nodes.push(line.slice(cursor, start));
      nodes.push(
        <mark
          key={index}
          data-match-index={index}
          className={
            index === activeMatchIndex
              ? "bg-primary text-primary-foreground"
              : "bg-accent text-foreground"
          }
        >
          {line.slice(start, end)}
        </mark>,
      );
      cursor = end;
    }
    if (cursor < line.length) nodes.push(line.slice(cursor));
    return nodes;
  });
  return { text, matchCount: matches.length, content };
}

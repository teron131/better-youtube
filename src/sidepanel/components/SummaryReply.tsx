/** Keeps the saved Markdown in the conversation and navigates its rendered headings without moving the video. */

import * as Popover from "@radix-ui/react-popover";
import { ChevronDown, Copy, List, Loader2, RefreshCw } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import type { ApiError, VideoInfoResponse } from "@/core/types";
import { generateSummaryMarkdown } from "@/core/utils/markdown";
import { s2tw } from "@/core/utils/text";

import { useToast } from "../hooks/use-toast";
import { ErrorDisplay } from "./ErrorDisplay";
import { Markdown } from "./Markdown";
import { Button } from "./ui/button";

interface SummaryReplyProps {
  summary?: string;
  videoInfo?: VideoInfoResponse;
  isGenerating: boolean;
  /** False while a run can't start, such as before the active video resolves or while chat is answering. */
  canRun: boolean;
  onGenerate?: () => void;
  error: ApiError | null;
  onLoadExample: () => void;
}

export function SummaryReply({
  summary,
  videoInfo,
  isGenerating,
  canRun,
  onGenerate,
  error,
  onLoadExample,
}: SummaryReplyProps) {
  const { toast } = useToast();
  const retryLabel = summary ? "Regenerate summary" : "Try again";
  const body = useRef<HTMLDivElement>(null);
  const [sections, setSections] = useState<Section[]>([]);

  // Use Streamdown's output so code fences, inline formatting and duplicate headings need no second parser.
  useLayoutEffect(() => {
    const content = body.current?.querySelector<HTMLElement>(".chat-markdown");
    if (!content) {
      setSections([]);
      return;
    }
    const entries: Section[] = Array.from(
      content.querySelectorAll<HTMLElement>(":scope > :is(h1,h2,h3)"),
    ).flatMap((element) => {
      const time = element.querySelector<HTMLElement>("[data-start-time]")?.dataset.startTime;
      const label = (time ? element.firstElementChild : element)?.textContent?.trim();
      return label ? [{ element, label, time }] : [];
    });
    if (entries.length && entries[0].element !== content.firstElementChild) {
      entries.unshift({ element: content, label: "Overview", overview: true });
    }
    setSections(entries);
  }, [summary]);

  async function copy() {
    if (!summary) return;
    try {
      await navigator.clipboard.writeText(generateSummaryMarkdown(summary, videoInfo));
      toast({ title: "Summary copied" });
    } catch {
      toast({ title: "Could not copy summary", variant: "destructive" });
    }
  }

  return (
    <article aria-label="Video summary" className="summary-reply">
      <div className="sticky top-0 z-10 mb-4 flex h-12 items-center gap-1 border-b border-border bg-background text-muted-foreground">
        <h2 className="mr-auto text-sm font-semibold text-foreground">Summary</h2>
        {sections.length > 1 && <SectionMenu sections={sections} />}
        {summary && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 rounded-full"
            aria-label="Copy summary"
            title="Copy summary"
            onClick={() => void copy()}
          >
            <Copy />
          </Button>
        )}
        {onGenerate && !isGenerating && (
          <Button
            type="button"
            variant="ghost"
            size={summary ? "icon" : "sm"}
            className={summary ? "size-8 rounded-full" : "rounded-full"}
            aria-label={retryLabel}
            title={retryLabel}
            disabled={!canRun}
            onClick={onGenerate}
          >
            <RefreshCw />
            {!summary && "Try again"}
          </Button>
        )}
      </div>
      {isGenerating && (
        <p role="status" className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Preparing your summary…
        </p>
      )}
      {error && !isGenerating && <ErrorDisplay error={error} onLoadExample={onLoadExample} />}
      {summary && (
        <div
          ref={body}
          className={`summary-text transition-opacity ${isGenerating ? "opacity-50" : ""}`}
          aria-busy={isGenerating}
        >
          <Markdown>{s2tw(summary)}</Markdown>
        </div>
      )}
    </article>
  );
}

interface Section {
  element: HTMLElement;
  label: string;
  time?: string;
  overview?: boolean;
}

function SectionMenu({ sections }: { sections: Section[] }) {
  const target = useRef<HTMLElement | null>(null);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-8 gap-1.5 rounded-full px-2 text-[13px]"
          aria-label="Jump to summary section"
        >
          <List />
          {sections.length} sections
          <ChevronDown />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="center"
          sideOffset={6}
          collisionPadding={16}
          className="panel-popover z-50 w-[min(23rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border bg-popover p-1.5 text-popover-foreground shadow-xl"
          aria-label="Summary sections"
          onCloseAutoFocus={(event) => {
            const heading = target.current;
            target.current = null;
            if (!heading?.isConnected) return;
            event.preventDefault();
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
            heading.scrollIntoView({ block: "start" });
          }}
        >
          {sections.map(({ element, label, time, overview }, index) => (
            <Popover.Close asChild key={index}>
              <button
                className="flex w-full items-baseline gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                onClick={() => {
                  target.current = element;
                }}
              >
                <span className="w-[4.5em] shrink-0 text-xs font-medium tabular-nums text-muted-foreground">
                  {overview ? <List className="size-4" /> : (time ?? index + 1)}
                </span>
                <span className="min-w-0 break-words">{label}</span>
              </button>
            </Popover.Close>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

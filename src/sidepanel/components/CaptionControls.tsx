/**
 * Refine acts on the current transcript. The adjacent menu controls track selection and translation.
 * Choosing another track while a run is refining cancels that run in the background.
 */

import * as Popover from "@radix-ui/react-popover";
import { Button } from "@ui/components/ui/button";
import { Input } from "@ui/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui/components/ui/select";
import { useUserPreferences } from "@ui/hooks/use-config";
import { useToast } from "@ui/hooks/use-toast";
import { Check, ChevronDown, Languages, Loader2, WandSparkles, X } from "lucide-react";
import { useEffect, useState } from "react";

import { describeLanguage, isSameLanguage, preferredRewriteLanguage } from "@/core/language";
import type { CaptionState } from "@/core/storage";
import type { CaptionTrack } from "@/core/types";

interface CaptionControlsProps {
  captionState: CaptionState;
  isTrackLoading: boolean;
  /** False while the selected track has no caption text yet, which blocks a refine but not a required translation. */
  hasTranscript: boolean;
  onTrackChange: (trackId: string) => Promise<void>;
  /** `rewriteLanguage` is the language to translate into, or null to refine in the captions' own language. */
  onRewrite: (rewriteLanguage: string | null) => Promise<void>;
}

export function CaptionControls({
  captionState,
  isTrackLoading,
  hasTranscript,
  onTrackChange,
  onRewrite,
}: CaptionControlsProps) {
  const { preferences } = useUserPreferences();
  const { toast } = useToast();
  const [customLanguage, setCustomLanguage] = useState("");
  const selectedTrack = captionState.tracks.find(
    (track) => track.id === captionState.selectedTrackId,
  );
  const isRefining = captionState.status === "refining";
  const translationRequired = captionState.translationRequired === true;
  const translationPending = translationRequired && captionState.status !== "refined";

  const preferredLanguage = selectedTrack
    ? preferredRewriteLanguage(
        selectedTrack.languageCode,
        translationRequired,
        preferences.targetLanguage,
      )
    : null;
  const target = customLanguage.trim();
  const isBusy = isTrackLoading || isRefining;
  const progress = captionState.progress;
  const progressPercent = progress
    ? Math.round((progress.completedBatches / progress.totalBatches) * 100)
    : null;
  const resultLanguage = captionState.translatedInto || (translationRequired ? "en" : null);
  const runningLabel = resultLanguage
    ? `Translating into ${describeLanguage(resultLanguage)}`
    : "Refining captions";
  const canRewrite = !isBusy && !!selectedTrack && (hasTranscript || translationPending);
  const isRefined = captionState.status === "refined" && !resultLanguage;
  const actionLabel = translationRequired
    ? "Translate into English"
    : "Refine captions in the same language";

  const actionIcon = translationRequired ? Languages : isRefined ? Check : WandSparkles;
  const ActionIcon = isRefining ? Loader2 : actionIcon;
  const idleLabel = translationRequired ? "Translate" : isRefined ? "Refined" : "Refine";
  const busyLabel =
    progressPercent !== null ? progressPercent + "%" : resultLanguage ? "Translating" : "Refining";

  // Reset the translation field on track changes so a language typed for the previous track never carries over.
  useEffect(() => {
    const defaultTarget =
      selectedTrack && !isSameLanguage("en", selectedTrack.languageCode) ? "English" : "";
    setCustomLanguage(preferredLanguage ? describeLanguage(preferredLanguage) : defaultTarget);
  }, [preferredLanguage, captionState.selectedTrackId, selectedTrack?.languageCode]);

  const changeTrack = async (trackId: string) => {
    try {
      await onTrackChange(trackId);
    } catch (error) {
      toast({
        title: "Unable to load caption track",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    }
  };

  const rewrite = async (rewriteLanguage: string | null) => {
    try {
      await onRewrite(rewriteLanguage);
    } catch (error) {
      toast({
        title: rewriteLanguage ? "Caption translation failed" : "Caption refinement failed",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    }
  };

  return (
    <Popover.Root>
      <div className="flex items-center rounded-full bg-secondary">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="caption-action h-8 gap-1.5 rounded-l-full rounded-r-none pl-3 pr-2 font-semibold disabled:opacity-75"
          disabled={!canRewrite}
          aria-label={isRefining ? runningLabel : actionLabel}
          aria-busy={isRefining}
          title={isRefining ? runningLabel : actionLabel}
          onClick={() => void rewrite(translationRequired ? "en" : null)}
        >
          <ActionIcon className={isRefining ? "animate-spin" : undefined} />
          <span className="caption-action-label">{isRefining ? busyLabel : idleLabel}</span>
        </Button>
        <Popover.Trigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Caption tools"
            title="Caption track and translation"
            className="relative size-8 rounded-l-none rounded-r-full border-l border-white/15 text-muted-foreground data-[state=open]:text-foreground"
          >
            <ChevronDown />
            {captionState.error && (
              <span
                className="absolute right-0 top-0 size-2 rounded-full bg-destructive"
                aria-label="Caption error"
              />
            )}
          </Button>
        </Popover.Trigger>
      </div>
      <Popover.Portal>
        <Popover.Content
          aria-label="Caption tools"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="panel-popover z-40 w-[min(23rem,calc(100vw-2rem))] space-y-4 overflow-y-auto rounded-3xl border bg-popover p-4 shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold tracking-tight">Captions</h2>
            <Popover.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 rounded-full"
                aria-label="Close captions"
              >
                <X />
              </Button>
            </Popover.Close>
          </div>
          <div className="space-y-2">
            <div className="text-[13px] text-muted-foreground">Caption track</div>
            <Select
              value={captionState.selectedTrackId}
              onValueChange={(trackId) => void changeTrack(trackId)}
              disabled={isTrackLoading}
            >
              <SelectTrigger
                aria-label="Caption track"
                title={selectedTrack ? captionTrackLabel(selectedTrack) : undefined}
                className="h-10 min-w-0 rounded-xl border-0 bg-muted text-sm"
              >
                <SelectValue placeholder="Choose captions" />
              </SelectTrigger>
              <SelectContent className="max-w-[calc(100vw-2rem)]">
                {captionState.tracks.map((track) => (
                  <SelectItem key={track.id} value={track.id}>
                    {captionTrackLabel(track)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!translationRequired && (
            <div className="space-y-2">
              <label
                className="block text-[13px] text-muted-foreground"
                htmlFor="translation-target"
              >
                Translate to
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="translation-target"
                  type="text"
                  placeholder="Language"
                  aria-label="Translation language"
                  value={customLanguage}
                  disabled={isBusy}
                  onChange={(event) => setCustomLanguage(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.nativeEvent.isComposing &&
                      target &&
                      canRewrite
                    )
                      void rewrite(target);
                  }}
                  className="h-10 min-w-0 flex-1 rounded-xl border-0 bg-muted text-sm focus-visible:ring-1 focus-visible:ring-muted-foreground focus-visible:ring-offset-0"
                />
                <Button
                  size="sm"
                  className="h-10 rounded-xl"
                  disabled={!canRewrite || !target}
                  onClick={() => void rewrite(target)}
                >
                  <Languages /> Translate
                </Button>
              </div>
            </div>
          )}
          {isRefining ? (
            <div className="space-y-1.5 pt-1">
              <div
                className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground"
                title={
                  progress
                    ? `${progress.completedBatches} of ${progress.totalBatches} batches done`
                    : undefined
                }
              >
                <span role="status" className="min-w-0 truncate">
                  {progress ? runningLabel : `${runningLabel}…`}
                </span>
                {progressPercent !== null && (
                  <span className="shrink-0 font-mono tabular-nums text-foreground">
                    {progressPercent}%
                  </span>
                )}
              </div>
              <div
                role="progressbar"
                aria-label={runningLabel}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent ?? undefined}
                className="h-1 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
                  style={{ width: `${progressPercent ?? 0}%` }}
                />
              </div>
            </div>
          ) : captionState.error ? (
            <p role="alert" className="break-words text-xs text-destructive">
              {captionState.error}
            </p>
          ) : translationPending ? (
            <p role="status" className="text-xs text-muted-foreground">
              YouTube has no English version of this track. Press Translate to create one.
            </p>
          ) : captionState.status === "refined" ? (
            <p role="status" className="text-xs text-muted-foreground">
              {resultLanguage
                ? `Showing captions translated into ${describeLanguage(resultLanguage)}`
                : "Showing refined captions"}
            </p>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function captionTrackLabel(track: CaptionTrack): string {
  if (track.kind === "translated") return "English · Translation";
  // Keep the origin only in the suffix, e.g. "English (auto-generated)" → "English · Auto".
  const name = track.name.replace(/\s*\(auto-generated\)\s*$/i, "") || track.languageCode;
  return `${name} · ${track.kind === "manual" ? "Manual" : "Auto"}`;
}

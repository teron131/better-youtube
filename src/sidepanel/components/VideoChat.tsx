/** Owns the video conversation and bottom composer; successful summary edits are committed by the background agent. */

import {
  ArrowUp,
  ArrowUpLeft,
  Lightbulb,
  Loader2,
  MessageCircleQuestion,
  SquarePen,
  TextQuote,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  CHAT_ACTION,
  CHAT_CONTEXT_MESSAGES,
  CHAT_PROMPT_LIMIT,
  type ChatMessage,
  type ChatResponse,
} from "@/core/agent/conversation";
import { MESSAGE_ACTIONS, TIMING } from "@/core/constants";
import { createRequestId } from "@/core/requestId";
import type { ApiError, VideoInfoResponse } from "@/core/types";
import { sendChromeMessage } from "@/core/utils/chrome";

import { useModelSelection, useUserPreferences } from "../hooks/use-config";
import type { VideoProcessingOptions } from "../hooks/use-video-processing";
import { toModelComboboxOption } from "../lib/model-options";
import { Markdown } from "./Markdown";
import { ModelIcon } from "./ModelIcon";
import { SummaryReply } from "./SummaryReply";
import { Button } from "./ui/button";
import { EditableCombobox } from "./ui/editable-combobox";

interface VideoChatProps {
  videoId: string;
  transcript: string;
  isOpen: boolean;
  onOpen: () => void;
  summary?: string;
  videoInfo: VideoInfoResponse | null;
  isGenerating: boolean;
  summaryError: ApiError | null;
  onGenerate: (options: VideoProcessingOptions) => void;
  onLoadExample: () => void;
  videoReady: boolean;
  contextLoading: boolean;
  preview?: boolean;
}

// Store only the position of the summary in the conversation. The background owns its editable text.
type Turn = ChatMessage | { role: "summary" };

const starters = [
  {
    icon: Lightbulb,
    label: "Explain with an example",
    prompt: "Can you explain the main idea with a concrete example?",
  },
  {
    icon: MessageCircleQuestion,
    label: "What’s left unanswered?",
    prompt: "What questions does the video leave unanswered, and why do they matter?",
  },
];

function loadMessages(key: string): Turn[] {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || "[]");
    return Array.isArray(value)
      ? value.filter(
          (item) =>
            item?.role === "summary" ||
            ((item?.role === "user" || item?.role === "assistant") &&
              typeof item.content === "string"),
        )
      : [];
  } catch {
    return [];
  }
}

export function VideoChat({
  videoId,
  transcript,
  isOpen,
  onOpen,
  summary,
  videoInfo,
  isGenerating,
  summaryError,
  onGenerate,
  onLoadExample,
  videoReady,
  contextLoading,
  preview,
}: VideoChatProps) {
  const storageKey = preview ? "video-chat:example" : `video-chat:${videoId}`;
  const [messages, setMessages] = useState<Turn[]>(() => loadMessages(storageKey));
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { preferences, updatePreferences } = useUserPreferences();
  const { summarizerModels } = useModelSelection();
  const modelOptions = summarizerModels.map((model) => ({
    ...toModelComboboxOption(model),
    // The provider icon replaces its name, e.g. "OpenAI: GPT" → "GPT".
    label: model.label.replace(/^[^/:]+[/:]\s*/, ""),
  }));
  if (!modelOptions.some((option) => option.value === preferences.summaryModel)) {
    const value = preferences.summaryModel;
    modelOptions.unshift({
      value,
      label: value.slice(value.indexOf("/") + 1),
      icon: <ModelIcon provider={value.includes("/") ? value.split("/")[0] : undefined} />,
    });
  }
  const active = useRef(true);
  const requestRef = useRef<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const composer = useRef<HTMLFormElement>(null);
  const canChat = Boolean(videoReady && videoId && transcript.trim()) || preview;
  const working = isGenerating || pending;
  const canSummarize = videoReady && !working && !preview;
  const hasSummary = !!summary || isGenerating || !!summaryError;
  const hasMessages = messages.some((message) => message.role !== "summary");
  const hasSummaryTurn = messages.some((message) => message.role === "summary");
  const turns: Turn[] =
    hasSummary && !hasSummaryTurn ? [{ role: "summary" }, ...messages] : messages;

  function commit(turns: Turn[]) {
    setMessages(turns);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(turns));
    } catch {
      setError("This conversation is available only until you leave this video.");
    }
  }

  function summarize() {
    if (!canSummarize || requestRef.current) return;
    setError(null);
    if (!summary && !hasSummaryTurn) commit([...messages, { role: "summary" }]);
    onGenerate({
      summaryModel: preferences.summaryModel,
      targetLanguage: preferences.targetLanguage,
      forceRegenerate: !!summary,
    });
  }

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (requestRef.current) {
        void sendChromeMessage({
          action: MESSAGE_ACTIONS.CANCEL_VIDEO_REQUEST,
          kind: "chat",
          videoId,
          requestId: requestRef.current,
        }).catch(() => {});
      }
    };
  }, [videoId]);
  useEffect(() => {
    if (isOpen && (pending || messages[messages.length - 1]?.role === "assistant"))
      bottom.current?.scrollIntoView({ block: "nearest" });
  }, [isOpen, messages, pending]);
  useEffect(() => {
    if (!textarea.current) return;
    // Placeholder wrapping must not determine the height of an empty or hidden composer.
    textarea.current.style.height = "";
    if (draft) {
      textarea.current.style.height = "auto";
      textarea.current.style.height = `${Math.min(textarea.current.scrollHeight, 160)}px`;
    }
  }, [draft]);

  async function send(prompt: string) {
    if (!prompt.trim() || isGenerating || contextLoading || requestRef.current) return;
    if (!canChat) return;
    onOpen();
    if (preview) {
      setError("This is a preview. Open the extension on a YouTube video to chat.");
      return;
    }
    requestRef.current = createRequestId("chat");
    setPending(true);
    setError(null);
    setDraft("");
    const previous = messages;
    const next: Turn[] = [...previous, { role: "user", content: prompt }];
    setMessages(next);
    try {
      const response = await sendChromeMessage<ChatResponse>(
        {
          action: CHAT_ACTION,
          videoId,
          requestId: requestRef.current,
          transcript,
          model: preferences.summaryModel,
          prompt,
          messages: previous
            .filter((message) => message.role !== "summary")
            .slice(-CHAT_CONTEXT_MESSAGES),
        },
        TIMING.PROCESSING_TIMEOUT_MS,
      );
      if (!response) throw new Error("The video assistant is unavailable.");
      if (response.success === false) throw new Error(response.error);
      if (!active.current) return;
      if (response.summaryChanged && (!summary || response.reply === response.summary)) {
        const updated: Turn[] = [
          ...next.filter((turn) => turn.role !== "summary"),
          { role: "summary" },
        ];
        if (response.reply !== response.summary)
          updated.push({ role: "assistant", content: response.reply });
        commit(updated);
      } else {
        commit([...next, { role: "assistant", content: response.reply }]);
      }
    } catch (cause) {
      if (!active.current) return;
      setMessages(previous);
      setDraft(prompt);
      setError(cause instanceof Error ? cause.message : "Could not answer. Please retry.");
    } finally {
      requestRef.current = null;
      if (active.current) setPending(false);
    }
  }

  function startNewChat() {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* In-memory clearing is still available. */
    }
    setMessages([]);
    setError(null);
    textarea.current?.focus();
  }

  return (
    <>
      <main
        hidden={!isOpen}
        className="sidepanel-container min-h-0 flex-1 overflow-y-auto overscroll-contain"
        aria-label="Chat"
      >
        <div className="space-y-5 pb-4">
          {hasMessages && (
            <div className="flex justify-end pt-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={working}
                onClick={startNewChat}
                className="text-xs text-muted-foreground"
              >
                <SquarePen />
                New chat
              </Button>
            </div>
          )}
          <div className="space-y-5" role="log" aria-label="Video conversation" aria-live="polite">
            {turns.map((message, index) =>
              message.role === "summary" ? (
                hasSummary && (
                  <SummaryReply
                    key="summary"
                    summary={summary}
                    videoInfo={videoInfo}
                    isGenerating={isGenerating}
                    error={summaryError}
                    canRun={canSummarize}
                    onGenerate={preview ? undefined : summarize}
                    onLoadExample={onLoadExample}
                  />
                )
              ) : (
                <div
                  key={index}
                  className={
                    message.role === "user" ? "chat-question" : "summary-text min-w-0 py-1"
                  }
                >
                  <span className="sr-only">
                    {message.role === "user" ? "You" : "Video assistant"}
                  </span>
                  {message.role === "assistant" ? (
                    <Markdown>{message.content}</Markdown>
                  ) : (
                    <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">
                      {message.content}
                    </div>
                  )}
                </div>
              ),
            )}
            {pending && (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Thinking…
              </p>
            )}
            {!hasSummary && !pending && (
              <div className="space-y-4">
                {!hasMessages && (
                  <h2 className="pt-4 text-xl font-semibold tracking-tight">
                    {canChat ? "Ask about this video" : "Video summary"}
                  </h2>
                )}
                <Button
                  variant="default"
                  className="rounded-full font-semibold"
                  disabled={!canSummarize}
                  onClick={summarize}
                >
                  <TextQuote />
                  Summarize this video
                </Button>
                {!hasMessages && canChat && !draft && (
                  <div className="divide-y divide-border/60">
                    {starters.map(({ icon: Icon, label, prompt }) => (
                      <button
                        key={label}
                        className="group flex w-full items-center gap-3 py-3.5 text-left text-sm font-medium text-secondary-foreground hover:text-foreground"
                        onClick={() => {
                          setDraft(prompt);
                          textarea.current?.focus();
                        }}
                      >
                        <Icon className="text-muted-foreground" />
                        {label}
                        <ArrowUpLeft className="ml-auto text-muted-foreground group-hover:text-foreground" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div ref={bottom} />
          </div>
        </div>
      </main>
      <footer className="shrink-0 bg-background pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
        <div className="sidepanel-container">
          {error && (
            <p role="alert" className="mb-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <form
            ref={composer}
            className="rounded-[1.375rem] border border-border bg-card py-2.5 pl-4 pr-2.5 transition-colors focus-within:border-muted-foreground"
            onSubmit={(event) => {
              event.preventDefault();
              void send(draft);
            }}
          >
            <textarea
              ref={textarea}
              aria-label="Message the video assistant"
              placeholder={
                contextLoading
                  ? "Loading video context…"
                  : canChat
                    ? "Ask about this video…"
                    : videoReady
                      ? "No transcript available for this video"
                      : "Open a YouTube video to start chatting…"
              }
              rows={1}
              title="Enter to send, Shift+Enter for a new line"
              maxLength={CHAT_PROMPT_LIMIT}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              disabled={working || contextLoading || !canChat}
              className="block h-8 min-h-8 w-full resize-none bg-transparent py-1 text-[15px] leading-6 outline-none placeholder:text-muted-foreground disabled:opacity-60"
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send(draft);
                }
              }}
            />
            <div className="mt-1 flex items-center justify-between gap-3">
              <div className="-ml-1 min-w-0">
                <EditableCombobox
                  value={preferences.summaryModel}
                  onChange={(model) => updatePreferences({ summaryModel: model })}
                  options={modelOptions}
                  placeholder="Choose model"
                  compact={{ label: "Summary and chat model", anchor: composer }}
                  inputClassName="h-10 rounded-xl border-0 bg-muted text-sm shadow-none focus-visible:ring-1 focus-visible:ring-muted-foreground focus-visible:ring-offset-0"
                  contentClassName="panel-popover overflow-y-auto rounded-2xl"
                />
              </div>
              <Button
                type="submit"
                size="icon"
                className="h-9 w-9 shrink-0 rounded-full disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
                aria-label="Send message"
                disabled={!draft.trim() || working || contextLoading || !canChat}
              >
                {working ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowUp className="h-4 w-4" />
                )}
              </Button>
            </div>
          </form>
          {preview && (
            <p className="mt-2 text-center text-xs text-muted-foreground">Example preview</p>
          )}
        </div>
      </footer>
    </>
  );
}

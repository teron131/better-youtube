/** Keeps the current video identifiable in both reading layouts, with full details on demand. */

import * as Popover from "@radix-ui/react-popover";
import { ChevronsDown, ChevronsUp, Eye, Play, ThumbsUp } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import type { VideoInfoResponse } from "@/core/types";
import { formatDate, trimLeadingZeros } from "@/core/utils/date";
import { s2tw } from "@/core/utils/text";
import { extractVideoId, getThumbnailUrl } from "@/core/utils/url";

import { Button } from "./ui/button";

// The tooltip and video details keep the exact value when the header rounds the count.
const compactCount = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const BLACK_BAR_THRESHOLD = 20;
const CONTENT_ROW_RATIO = 0.08;
const CONTENT_COL_RATIO = 0.08;

function getFallbackThumbnailUrl(url?: string | null): string | null {
  if (!url) return null;
  const videoId = extractVideoId(url);
  return videoId ? getThumbnailUrl(videoId) : null;
}

function isContentPixel(data: Uint8ClampedArray, index: number): boolean {
  const alpha = data[index + 3] ?? 0;
  if (alpha < 16) return false;

  const red = data[index] ?? 0;
  const green = data[index + 1] ?? 0;
  const blue = data[index + 2] ?? 0;
  return red > BLACK_BAR_THRESHOLD || green > BLACK_BAR_THRESHOLD || blue > BLACK_BAR_THRESHOLD;
}

function findCropBounds(
  imageData: ImageData,
): { top: number; bottom: number; left: number; right: number } | null {
  const { data, width, height } = imageData;
  const minContentPixelsPerRow = Math.max(1, Math.floor(width * CONTENT_ROW_RATIO));
  const minContentPixelsPerCol = Math.max(1, Math.floor(height * CONTENT_COL_RATIO));

  let top = 0;
  while (top < height) {
    let contentPixels = 0;
    for (let x = 0; x < width; x += 1) {
      if (isContentPixel(data, (top * width + x) * 4)) contentPixels += 1;
    }
    if (contentPixels >= minContentPixelsPerRow) break;
    top += 1;
  }

  let bottom = height - 1;
  while (bottom >= top) {
    let contentPixels = 0;
    for (let x = 0; x < width; x += 1) {
      if (isContentPixel(data, (bottom * width + x) * 4)) contentPixels += 1;
    }
    if (contentPixels >= minContentPixelsPerRow) break;
    bottom -= 1;
  }

  let left = 0;
  while (left < width) {
    let contentPixels = 0;
    for (let y = top; y <= bottom; y += 1) {
      if (isContentPixel(data, (y * width + left) * 4)) contentPixels += 1;
    }
    if (contentPixels >= minContentPixelsPerCol) break;
    left += 1;
  }

  let right = width - 1;
  while (right >= left) {
    let contentPixels = 0;
    for (let y = top; y <= bottom; y += 1) {
      if (isContentPixel(data, (y * width + right) * 4)) contentPixels += 1;
    }
    if (contentPixels >= minContentPixelsPerCol) break;
    right -= 1;
  }

  if (top === 0 && bottom === height - 1 && left === 0 && right === width - 1) {
    return null;
  }

  if (top >= bottom || left >= right) {
    return null;
  }

  return { top, bottom, left, right };
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Failed to load thumbnail"));
    image.src = src;
  });
}

async function cropThumbnailBars(src: string): Promise<string> {
  const image = await loadImage(src);
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = image.naturalWidth;
  sourceCanvas.height = image.naturalHeight;
  const sourceContext = sourceCanvas.getContext("2d");
  if (!sourceContext) return src;

  sourceContext.drawImage(image, 0, 0);
  const cropBounds = findCropBounds(
    sourceContext.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height),
  );
  if (!cropBounds) return src;

  const cropWidth = cropBounds.right - cropBounds.left + 1;
  const cropHeight = cropBounds.bottom - cropBounds.top + 1;
  const croppedCanvas = document.createElement("canvas");
  croppedCanvas.width = cropWidth;
  croppedCanvas.height = cropHeight;
  const croppedContext = croppedCanvas.getContext("2d");
  if (!croppedContext) return src;

  croppedContext.drawImage(
    sourceCanvas,
    cropBounds.left,
    cropBounds.top,
    cropWidth,
    cropHeight,
    0,
    0,
    cropWidth,
    cropHeight,
  );

  return croppedCanvas.toDataURL("image/jpeg", 0.92);
}

function useCroppedThumbnail(thumbnail?: string | null, url?: string | null): string | null {
  const baseThumbnail = thumbnail || getFallbackThumbnailUrl(url);
  const [displayThumbnail, setDisplayThumbnail] = useState<string | null>(baseThumbnail);

  useEffect(() => {
    let isCancelled = false;

    if (!baseThumbnail) {
      setDisplayThumbnail(null);
      return;
    }

    setDisplayThumbnail(baseThumbnail);
    void cropThumbnailBars(baseThumbnail)
      .then((croppedThumbnail) => {
        if (!isCancelled) setDisplayThumbnail(croppedThumbnail);
      })
      .catch(() => {
        if (!isCancelled) setDisplayThumbnail(baseThumbnail);
      });

    return () => {
      isCancelled = true;
    };
  }, [baseThumbnail]);

  return displayThumbnail;
}

interface VideoInfoProps {
  video?: VideoInfoResponse | null;
  loading: boolean;
  captionToggle: ReactNode;
  children: ReactNode;
}

export function VideoInfo({ video, loading, captionToggle, children }: VideoInfoProps) {
  const image = useCroppedThumbnail(video?.thumbnail, video?.url);
  const [failedImage, setFailedImage] = useState<string>();
  const [collapsed, setCollapsed] = useState(false);
  const compact = collapsed && !!video?.title;
  const toggleLabel = compact ? "Expand video header" : "Collapse video header";
  const thumbnail = image !== failedImage ? image : null;
  const title = video?.title ? s2tw(video.title) : loading ? "Loading video…" : "Open a video";
  const author = video?.author ? s2tw(video.author) : "Better YouTube";
  const duration = trimLeadingZeros(video?.duration);
  const date = formatDate(video?.uploadDate);
  const stats = [
    { icon: Eye, count: video?.viewCount, label: "views" },
    { icon: ThumbsUp, count: video?.likeCount, label: "likes" },
  ].flatMap(({ icon, count, label }) => (count == null ? [] : [{ icon, count, label }]));

  return (
    <header className="video-poster" data-compact={compact}>
      <div className="flex shrink-0 items-center justify-between gap-2 text-secondary-foreground">
        {!compact && (
          <div className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold">
            <Play className="size-3.5 shrink-0 fill-current" aria-hidden="true" />
            <span className="truncate">{author}</span>
          </div>
        )}
        <div className="flex items-center">
          {captionToggle}
          {!compact && children}
          {video?.title && (
            <Button
              variant="ghost"
              size="icon"
              className="size-8 rounded-full"
              aria-label={toggleLabel}
              title={toggleLabel}
              aria-expanded={!compact}
              onClick={() => setCollapsed(!compact)}
            >
              {compact ? <ChevronsDown /> : <ChevronsUp />}
            </Button>
          )}
        </div>
      </div>
      {video?.title ? (
        <Popover.Root>
          <div className="poster-details relative flex min-w-0 items-center justify-between gap-3">
            <h1 className="min-w-0">
              <Popover.Trigger asChild>
                <button
                  type="button"
                  aria-label={`Video details: ${title}`}
                  title={title}
                  className="poster-title rounded-sm text-left after:absolute after:inset-0 focus-visible:outline-ring"
                >
                  {title}
                </button>
              </Popover.Trigger>
            </h1>

            {(thumbnail || (!compact && (duration || stats.length > 0))) && (
              <div className="poster-meta">
                {(thumbnail || duration) && (
                  <span className={thumbnail ? "poster-thumbnail" : undefined}>
                    {thumbnail && (
                      <img src={thumbnail} alt="" onError={() => setFailedImage(thumbnail)} />
                    )}
                    {duration && !compact && (
                      <span className="rounded bg-black/85 px-1 py-0.5 text-xs font-semibold leading-none tabular-nums text-white">
                        {duration}
                      </span>
                    )}
                  </span>
                )}
                {!compact && stats.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-sm font-bold tabular-nums max-[359px]:gap-x-1.5 max-[359px]:text-[13px]">
                    {stats.map(({ icon: Icon, count, label }) => (
                      <span
                        key={label}
                        className="relative inline-flex items-center gap-1"
                        title={count.toLocaleString() + " " + label}
                      >
                        <Icon className="size-[17px] max-[359px]:size-[15px]" aria-hidden="true" />
                        {compactCount.format(count)}
                        <span className="sr-only"> {label}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <Popover.Portal>
            <Popover.Content
              align="start"
              collisionPadding={12}
              sideOffset={8}
              className="panel-popover z-50 w-80 max-w-[calc(100vw-2rem)] space-y-3 overflow-y-auto rounded-2xl border bg-popover p-4 text-popover-foreground shadow-xl"
            >
              {thumbnail && (
                <img
                  src={thumbnail}
                  alt=""
                  className="aspect-video w-full rounded-lg object-cover"
                />
              )}
              <p className="break-words font-semibold">{title}</p>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                {video.author && <span className="break-all">{author}</span>}
                {duration && <span>{duration}</span>}
                {date && <span>{date}</span>}
                {stats.map(({ count, label }) => (
                  <span key={label}>
                    {count.toLocaleString()} {label}
                  </span>
                ))}
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      ) : (
        <h1 className="poster-title">{title}</h1>
      )}
    </header>
  );
}

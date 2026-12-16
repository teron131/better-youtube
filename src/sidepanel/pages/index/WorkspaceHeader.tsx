/** Keeps video and feed actions available above both the transcript and conversation. */

import { Button } from "@ui/components/ui/button";
import { VideoInfo } from "@ui/components/VideoInfo";
import { ListFilter, RefreshCw, Settings } from "lucide-react";

import type { VideoInfoResponse } from "@/core/types";

import { SIDEPANEL_ROUTE_HREFS } from "../../lib/routes";

interface WorkspaceHeaderProps {
  video?: VideoInfoResponse | null;
  loading: boolean;
  showCaptions: boolean;
  onToggleCaptions: () => void;
  recommendationFiltersEnabled: boolean;
  onToggleRecommendationFilters: () => void;
  isRefreshingVideo: boolean;
  onRefreshVideo: () => void;
}

const action = "size-8 rounded-full";
const toggleAction = `${action} aria-pressed:bg-primary aria-pressed:text-primary-foreground`;

export function WorkspaceHeader({
  video,
  loading,
  showCaptions,
  onToggleCaptions,
  recommendationFiltersEnabled,
  onToggleRecommendationFilters,
  isRefreshingVideo,
  onRefreshVideo,
}: WorkspaceHeaderProps) {
  return (
    <VideoInfo
      video={video}
      loading={loading}
      captionToggle={
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleCaptions}
          aria-pressed={showCaptions}
          aria-label="Show captions on video"
          title={showCaptions ? "Hide captions on video" : "Show captions on video"}
          className={`${toggleAction} mr-1 [&_svg]:size-5`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <rect x="1" y="2.5" width="18" height="15" rx="2" />
            <path
              d="M8.5 8.1a2.5 2.5 0 1 0 0 3.8m6.3-3.8a2.5 2.5 0 1 0 0 3.8"
              strokeLinecap="round"
            />
          </svg>
        </Button>
      }
    >
      <Button
        variant="ghost"
        size="icon"
        onClick={onToggleRecommendationFilters}
        aria-pressed={recommendationFiltersEnabled}
        aria-label="Filters"
        title="Toggle recommendation filters"
        className={toggleAction}
      >
        <ListFilter />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={onRefreshVideo}
        disabled={isRefreshingVideo}
        aria-label="Refresh active video"
        title="Refresh active video"
        className={action}
      >
        <RefreshCw className={isRefreshingVideo ? "animate-spin" : undefined} />
      </Button>
      <Button asChild variant="ghost" size="icon" className={action}>
        <a aria-label="Open settings" title="Settings" href={SIDEPANEL_ROUTE_HREFS.settings}>
          <Settings />
        </a>
      </Button>
    </VideoInfo>
  );
}

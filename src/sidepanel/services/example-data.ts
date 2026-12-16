/**
 * Example video summary data for demonstration and fallback purposes.
 */

import type { StreamingProcessingResult } from "@/core/types";

import { exampleSummaryGemini } from "./example-data-gemini";

export const exampleData = {
  success: true,
  videoInfo: {
    url: "https://youtu.be/MiUHjLxm3V0",
    title: "ASML and EUV Lithography",
    thumbnail: "https://img.youtube.com/vi/MiUHjLxm3V0/maxresdefault.jpg",
    author: "",
    duration: "",
    uploadDate: "",
  },
  transcript: null,
  summary: exampleSummaryGemini,
} satisfies StreamingProcessingResult;

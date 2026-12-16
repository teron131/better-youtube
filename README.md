# Better YouTube

<h3 align="center">Fix, translate, and summarize the YouTube video you're watching.</h3>

Better YouTube is a Chrome side panel for YouTube. Click **CC** in the header to show or hide captions on the video. A white circle means captions are on. The button stays visible in both tabs, even with the header collapsed.

**Transcript** groups captions into paragraphs and highlights the phrase being spoken. Click a phrase or timestamp to jump to that moment in the video. Search and Copy sit beside the tabs. Click **Refine** (the wand) to clean up the captions. The arrow beside it opens track selection and translation.

In **Chat**, select **Summarize this video** for a Markdown summary or ask a question about the video. Question starters fill the message box so you can edit before sending. The model picker below your message controls both summaries and replies.

On recommendation feeds, **Filters** hides videos by views, length, age, keywords, and more, and keeps your subscriptions.

![A Terence Tao interview with the spoken phrase highlighted in Transcript beside the video](static/hero.jpg)

<p align="center">
  <img src="static/captions.jpg" width="49%" alt="Caption tools open over Transcript, ready to translate the English auto-generated track into Japanese">
  <img src="static/summary.jpg" width="49%" alt="Chat showing the built-in example summary of ASML’s EUV lithography machines and the model picker below">
</p>
<p align="center">
  <img src="static/settings.jpg" width="49%" alt="Settings: Connection with the provider and keys, Language with Target language, and Captions with the caption model, Auto-generate captions, and Text size on video">
  <img src="static/filters.jpg" width="49%" alt="Recommendation filters for views, live viewers, duration, keywords, age, language, Mixes, members-only videos with up to 3 kept per channel you are a member of, podcasts, and courses, all switched on">
</p>

## How It Works

![The Terence Tao interview's 2,666 caption lines, read from the open watch page into one red transcript band. The band feeds the caption model, which takes 134 batches of 20 numbered lines, 8 at a time, each request headed by the title, description, and names said more than once, and sends the first five minutes back onto the video first. It also feeds the summary and chat model, which gets every line in every request and returns a Markdown summary, answers, or summary edits to the side panel](static/how-it-works.svg)

Red is the transcript and white is what the models send back.
Reading the captions from your own browser session means no separate fetcher for YouTube's bot checks to block; the video only has to be open and have captions.
Choosing a track loads it for the overlay, the transcript, and copying without calling any model.
Dragging the progress line under the tabs browses the transcript without moving the video. **Sync to video** follows playback again.
Click the video title to see the full title and video details. The double chevron collapses the header for more reading space or expands it to show Settings and Filters.
For summaries with several headings, open the **sections** menu to jump within the text without seeking the video. **Copy summary** keeps the original Markdown.

- Each caption request carries four lines of context on each side of its 20, and timestamps never leave the extension: a reply line takes the times of the ID it comes back under.
- A missing ID is read as the model merging that line into its neighbour, so the merged caption spans both; a cleanup too unlike its source keeps the original line.
- A translation batch that returns nothing after three attempts fails the run instead of showing untranslated text.
- Refine keeps the track’s language. The translation field starts with your **Target language** if it differs from the track’s language.
- For a non-English video the track list also offers **English · Translation**, YouTube's own translation; when YouTube can't provide it, **Translate** fills it in with the caption model.
- **Auto-generate captions** is off by default; when on, it starts a caption run on the saved track as a video opens.
- Transcripts, captions, and summaries are cached per video in Chrome storage, so a reopened video shows them again without another model call.

## What It Costs

The extension is free, and captions and the transcript need no key.
**Refine** and **Translate** run the caption model over every line of the video, and each summary or answer runs the summary and chat model, billed by your provider.
In Settings, the **≤** box beside each model picker hides models priced above it, and the sort buttons rank the rest by intelligence, speed, or price.

## What Leaves Your Browser

- When you press **Refine**, **Translate**, or **Summarize this video**, or send a question, the captions, video title and description, your question, and recent chat go to the provider you set: the **LLM base URL** or Gemini.
- A Gemini summary of a video whose transcript hasn't loaded sends the video's YouTube URL instead.
- Model prices and scores for the pickers are read from OpenRouter, Artificial Analysis, Vals, Epoch AI, and Surge AI; those requests carry no video data or keys.
- Keys, settings, your subscription list from `youtube.com/feed/channels`, and cached results stay in Chrome's local extension storage.

## Install

You need Google Chrome with **Developer mode** on in `chrome://extensions`.

1. Download `better-youtube-<version>.zip` from [Releases](https://github.com/teron131/better-youtube/releases), under **Assets** rather than GitHub's source archives, and extract it into a folder you'll keep.
2. In `chrome://extensions`, click **Load unpacked** and pick the folder that contains `manifest.json`.
3. Open a YouTube video and click the extension's icon. **Transcript** opens automatically when captions are available.
4. In **Settings**, add an **LLM API key** and **LLM base URL** for any OpenAI-compatible provider, or a **Gemini API key**. Both models start as GPT-6 Luna. **Refine**, **Translate**, and chat need the OpenAI-compatible key; a Gemini key alone covers summaries once **Summary and chat model** is a Gemini model.

To update, extract the new ZIP over the same folder and click **Reload** on the extension's card.

## Development

You need pnpm.

```bash
pnpm install
pnpm run dev     # serves the panel; /sidepanel.html?example=1 previews the example summary
pnpm run build   # writes the unpacked extension to dist/
```

```bash
pnpm exec tsc --noEmit -p . && pnpm run lint && pnpm run format:check
node --experimental-strip-types --test tests/*.test.ts   # 142 tests
```

| Folder | Holds |
| --- | --- |
| `src/background/` | The service worker: caption runs, summaries, chat, and the subscription import |
| `src/content/` | The YouTube page: the caption overlay, video data, and recommendation filtering |
| `src/core/` | What both share: transcripts, caption rewriting (`refiner/`), the summary agent (`agent/`), model clients, and storage |
| `src/sidepanel/` | The React side panel: the video workspace, Settings, and the model catalog |

`pnpm run package` builds a release ZIP and its SHA-256 checksum into `.cache/releases/`.
Pushing a new version to `main`, with `package.json` and `public/manifest.json` agreeing, checks the code, tags `v<version>`, and publishes the ZIP and checksum as a GitHub Release.
Pushing an amended version tag reruns the checks and replaces the ZIP and checksum on the existing release page.

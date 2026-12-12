# YouTube → MP3

A Chrome extension that turns a YouTube video into an MP3 file. Paste a link, or open a video and click the extension icon. Click **Get MP3**, then **Download MP3**.

The conversion runs on your own computer through a small local helper. No third-party conversion website is involved.

> **Personal use only.** Only download content you have the right to, such as your own uploads or Creative Commons and royalty-free music. Downloading from YouTube may break YouTube's Terms of Service. You're responsible for how you use this tool.

---

## How it works

A Chrome extension can't download or convert video on its own, so the project has two parts:

```
┌──────────────────┐   HTTP (localhost only)   ┌─────────────────────┐    ┌────────────────┐
│ Chrome extension │ ────────────────────────▶ │ Local helper (Node) │ ─▶ │ yt-dlp + ffmpeg │
│   (the popup)    │ ◀──────────────────────── │  127.0.0.1:8765     │ ◀─ │                │
└──────────────────┘   job status, MP3 file    └─────────────────────┘    └────────────────┘
```

| Part | Folder | What it does |
|---|---|---|
| Extension | `extension/` | The popup UI. Sends the URL to the helper, shows progress, and saves the MP3 to your Downloads folder. |
| Helper | `server/server.js` | A small Node.js server with no dependencies. It runs **yt-dlp** to fetch the audio and **ffmpeg** to encode the MP3. It listens only on `127.0.0.1`, so other devices can't reach it. |

## Features

- **One-click start:** the URL is pre-filled from the YouTube tab you have open.
- **Supported links:** `watch?v=`, `youtu.be/`, `shorts/`, `embed/`, `live/` and `music.youtube.com`.
- **Best-quality audio:** a VBR MP3 with the title and other metadata embedded.
- **Background conversion:** you can close the popup while it converts. Reopen it and it picks up where it left off.
- **No duplicate work:** converting the same video again reuses the existing result.
- **Automatic cleanup:** temporary files are deleted 30 minutes after a conversion finishes.

---

## Requirements

| Requirement | Notes |
|---|---|
| **Google Chrome** or another Chromium browser (Edge, Brave) | The extension is loaded unpacked; it isn't on the Chrome Web Store. |
| **Node.js 20 or newer** | Check with `node --version`. Download it from [nodejs.org](https://nodejs.org/). |
| **yt-dlp** and **ffmpeg** | `setup.ps1` downloads them on Windows, or you can install them yourself. See below. |
| **Git** (optional) | Only needed to clone the repo. You can download the ZIP instead. |

---

## Setup (one time)

### 1. Get the code

```bash
git clone https://github.com/lakshayshekhawat/youtube-to-mp3.git
cd youtube-to-mp3
```

Or, on GitHub, click **Code → Download ZIP** and extract it.

### 2. Install yt-dlp and ffmpeg

**Windows, using the setup script (recommended):** this downloads `yt-dlp.exe`, `ffmpeg.exe` and `ffprobe.exe` into a local `bin\` folder. It installs nothing system-wide. ffmpeg is about 90 MB.

```powershell
powershell -ExecutionPolicy Bypass -File setup.ps1
```

**Windows, using winget instead:**

```powershell
winget install yt-dlp.yt-dlp Gyan.FFmpeg
```

**macOS:**

```bash
brew install yt-dlp ffmpeg
```

**Linux (Debian/Ubuntu):**

```bash
sudo apt install ffmpeg
python3 -m pip install -U yt-dlp      # the apt version of yt-dlp is usually too old
```

The helper looks in `./bin` first and then on your `PATH`, so any of these methods works.

### 3. Start the helper and check it

**Windows:** double-click `start-server.bat`.
**macOS / Linux:** run `node server/server.js`.

You should see:

```
YouTube → MP3 helper running at http://127.0.0.1:8765
  yt-dlp: C:\...\bin\yt-dlp.exe
  ffmpeg: C:\...\bin\ffmpeg.exe
Leave this window open while using the extension. Ctrl+C to stop.
```

If either line says `NOT FOUND`, go back to step 2. You can also open <http://127.0.0.1:8765/health> in your browser. It should show `{"ok":true,"ytdlp":true,"ffmpeg":true}`.

### 4. Load the extension in Chrome

1. Go to `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the **`extension`** folder inside this project.
4. Click the puzzle-piece icon in the toolbar and **pin** "YouTube to MP3".

---

## Usage

1. Start the helper (`start-server.bat`, or `node server/server.js`) and leave its window open.
2. Open a YouTube video and click the extension icon. The URL is filled in for you. You can also paste any YouTube link.
3. Click **Get MP3**. Conversion usually takes 10–60 seconds, depending on the video's length.
4. When the popup says **Ready**, click **Download MP3**. The file is saved to your Downloads folder, named after the video's title.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "Helper server isn't running" | Start `start-server.bat` (or `node server/server.js`) and keep the window open. |
| The helper says `yt-dlp: NOT FOUND` or `ffmpeg: NOT FOUND` | Run `setup.ps1`, or install the tools as in setup step 2. |
| Conversions that used to work start failing | YouTube changes often. Update yt-dlp with `bin\yt-dlp.exe -U`, re-run `setup.ps1`, or `pip install -U yt-dlp`. |
| "Port 8765 is already in use" | Another copy of the helper is already running. Close it first. |
| "That conversion expired" | The file was cleaned up, or the helper was restarted. Click **Get MP3** again. |
| `setup.ps1` "cannot be loaded because running scripts is disabled" | Run it exactly as shown, with `-ExecutionPolicy Bypass`. |
| The extension doesn't show up after editing its files | Click the reload icon on its card in `chrome://extensions`. |

---

## Configuration

| Setting | Where | Default |
|---|---|---|
| Port | `PORT` environment variable for the helper. You also have to change `API` in `extension/popup.js` and `host_permissions` in `extension/manifest.json`. | `8765` |
| Conversions running at once | `MAX_CONCURRENT` in `server/server.js` | `2` |
| How long converted files are kept | `JOB_TTL_MS` in `server/server.js` | 30 minutes |
| Temp folder | Set automatically | `yt-mp3-helper` inside your system temp folder (`%TEMP%` on Windows) |

---

## Helper API

The extension uses these endpoints. They're also handy for testing with `curl`.

| Method & path | Description |
|---|---|
| `GET /health` | Reports whether the helper found yt-dlp and ffmpeg: `{"ok":true,"ytdlp":true,"ffmpeg":true}` |
| `POST /convert` with body `{"url": "..."}` | Starts a conversion, or reuses an existing one, and returns `{jobId, status, ...}` |
| `GET /status/:jobId` | Returns the job's status: `queued`, `working`, `done` or `error` |
| `GET /file/:jobId` | Downloads the finished MP3 |

Example:

```bash
curl -X POST http://127.0.0.1:8765/convert -H "Content-Type: application/json" \
     -d '{"url":"https://www.youtube.com/watch?v=aqz-KE-bpKQ"}'
```

## Security

- The helper binds to `127.0.0.1` only, so nothing on your network can reach it.
- It rejects requests from web pages. Only the extension (`chrome-extension://` origin) and local tools with no `Origin` header, such as `curl`, are accepted.
- The helper takes only the 11-character video ID from the URL you give it. It rebuilds the YouTube URL itself and runs yt-dlp without a shell, so user input never reaches a command line.
- Download filenames are cleaned of characters that aren't allowed in file names.

## Project structure

```
youtube-to-mp3/
├── extension/
│   ├── manifest.json      # Chrome MV3 manifest
│   ├── popup.html         # Popup markup
│   ├── popup.css          # Popup styles (light and dark)
│   └── popup.js           # Talks to the helper, polls status, starts the download
├── server/
│   └── server.js          # Local helper (Node standard library only)
├── setup.ps1              # Windows: downloads yt-dlp and ffmpeg into ./bin
├── start-server.bat       # Windows: starts the helper
└── bin/                   # Created by setup.ps1 (not committed)
```

## Why isn't this on the Chrome Web Store?

The Chrome Web Store doesn't allow extensions that download from YouTube, so this one is loaded unpacked in Developer mode.

## Credits

- [yt-dlp](https://github.com/yt-dlp/yt-dlp) does the downloading.
- [FFmpeg](https://ffmpeg.org/) does the audio encoding. The Windows build comes from [yt-dlp/FFmpeg-Builds](https://github.com/yt-dlp/FFmpeg-Builds).

## License

[MIT](LICENSE). This covers the code in this repository only. yt-dlp and FFmpeg have their own licenses (Unlicense and GPL/LGPL respectively).

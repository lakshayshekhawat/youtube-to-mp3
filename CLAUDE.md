# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A personal-use YouTube → MP3 tool with two parts: an unpacked Chrome MV3 extension (`extension/`) and a local Node helper (`server/server.js`) that runs yt-dlp + ffmpeg. The extension can't transcode on its own, so every conversion goes through the helper on `http://127.0.0.1:8765`. It is never published to the Chrome Web Store.

## Commands

There is no package.json, build step, linter, or test suite. The server uses only Node's standard library and needs Node 20+ (it uses `String.prototype.toWellFormed`).

- Fetch or update yt-dlp/ffmpeg into `./bin`: `powershell -ExecutionPolicy Bypass -File setup.ps1`
- Run the helper: `node server/server.js` (or `start-server.bat`). Set `PORT` to override 8765, but the extension hard-codes 8765 in `popup.js` (`API`) and in `manifest.json` (`host_permissions`), so change all three together.
- Health check: `curl http://127.0.0.1:8765/health` reports whether yt-dlp and ffmpeg were found.
- Quick-check the pure helpers without starting the server (the `listen` call is guarded by `require.main === module`):
  `node -e "const s=require('./server/server.js'); console.log(s.extractVideoId('https://youtu.be/dQw4w9WgXcQ'), s.safeFilename('a/b:c'))"`
- Extension changes: reload it in `chrome://extensions` (Load unpacked → `extension/`). There's nothing to build.

## Architecture

**Job flow:** the popup sends `POST /convert {url}` and gets back `{jobId, status}`. It polls `GET /status/:id` every 1.5 s until the status is `done` or `error`. When the user clicks Download, the popup re-checks `/status/:id` and only then calls `chrome.downloads.download` on `GET /file/:id`. It reports the result from `chrome.downloads.onChanged`. Statuses are `queued → working → done | error`.

**Server (`server/server.js`):**
- Jobs live only in memory (a `Map` plus a FIFO queue, `MAX_CONCURRENT = 2`). Restarting the server drops every job. The popup then gets a 404 and tells the user the conversion expired.
- `POST /convert` reuses an existing non-error job for the same video ID instead of starting a new one. Reusing a job, or serving its file, resets its `finishedAt`, so the 30-minute clock restarts.
- Output goes to `os.tmpdir()/yt-mp3-helper/<jobId>.*`. `removeJobFiles(id)` deletes every file with that ID prefix, so partial downloads go too. It runs as soon as a job fails, and again when a job expires 30 min after it finishes (`JOB_TTL_MS`). `cleanup()` runs at startup and then every 60 s. It also deletes any file older than the TTL that no in-memory job owns, which covers leftovers from before a restart.
- Popup responses are tied to `currentJob.jobId`. A late response for an earlier job is ignored (`isCurrent` in `popup.js`). Keep this check wherever a new request is added.
- yt-dlp reports the title and final path on stdout as `TITLE\t…` and `FILE\t…` lines (`--print after_move:`). Parsing depends on that format.
- Binary lookup checks `./bin` first, then `PATH`. It runs on every job, so tools installed later are picked up without a restart.

**Security invariants (keep these when editing):**
- Binds to `127.0.0.1` only.
- Rejects any request with an `Origin` header that isn't `chrome-extension://…`. Requests with no Origin (curl) are allowed.
- Only the validated 11-character video ID reaches yt-dlp. The server rebuilds the URL itself and spawns with `shell: false`. Never pass user input through as a URL or argument.
- The download filename is sanitized by `safeFilename` and sent as both an ASCII `filename=` and an RFC 5987 `filename*=`.

**Extension (`extension/popup.js`):**
- The popup can close mid-conversion, so the last job is saved in `chrome.storage.local.lastJob` (with `sourceUrl`). On open, the popup pre-fills the URL from the active tab (`activeTab`). If the saved job matches that URL, or there's no YouTube tab, it resumes and re-polls the job.
- `isYouTubeUrl` in the popup is only a quick client-side check. `extractVideoId` on the server is the authoritative validation.

## Maintenance note

When downloads start failing it's usually because YouTube changed something. Update yt-dlp first with `bin\yt-dlp.exe -U` or by re-running `setup.ps1` before you debug the code.

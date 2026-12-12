# YouTube → MP3 (Chrome extension + local helper)

Paste a YouTube URL in the extension popup, click **Get MP3**, then **Download MP3**.

A Chrome extension can't convert audio on its own, so there are two parts:

| Part | What it does |
|---|---|
| `extension/` | The popup. You give it a URL and it shows the download button. |
| `server/server.js` | A tiny local helper on `http://127.0.0.1:8765`. It runs **yt-dlp** and **ffmpeg** to make the MP3. It only listens on your own machine. |

## One-time setup

1. **Node.js 20 or newer** is required. Check with `node --version`.
2. **Fetch yt-dlp and ffmpeg** into `./bin`:
   ```powershell
   powershell -ExecutionPolicy Bypass -File setup.ps1
   ```
   If yt-dlp and ffmpeg are already on your PATH, you can skip this step, for example after `winget install yt-dlp.yt-dlp Gyan.FFmpeg`.
3. **Load the extension:**
   - Open `chrome://extensions`.
   - Turn on **Developer mode** (top right).
   - Click **Load unpacked** and select the `extension` folder.
   - Pin it from the puzzle-piece menu.

## Every time

1. Double-click `start-server.bat` and leave that window open.
2. Open a YouTube video and click the extension. The URL is pre-filled. You can also paste any YouTube link yourself.
3. Click **Get MP3**. When it says *Ready*, click **Download MP3**.

You can close the popup while it converts. Reopen it and it picks up where it left off. Converted files are deleted from the temp folder 30 minutes after they finish.

## Troubleshooting

- **"Helper server isn't running"**: start `start-server.bat`.
- **Downloads start failing** (YouTube changes often): update yt-dlp with `bin\yt-dlp.exe -U`, or re-run `setup.ps1`.
- **Port 8765 in use**: another copy of the helper is already running.

## Notes

- This is for personal use only and is loaded unpacked. The Chrome Web Store doesn't allow YouTube downloaders.
- Only download content you have the right to, such as your own uploads or Creative Commons and royalty-free music.

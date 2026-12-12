// Local helper for the YouTube → MP3 Chrome extension.
// Uses only Node's standard library. Spawns yt-dlp (+ ffmpeg) to do the work.
//
//   node server/server.js            (listens on http://127.0.0.1:8765)

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");

const HOST = "127.0.0.1"; // never expose this on the network
const PORT = Number(process.env.PORT) || 8765;
const ROOT = path.resolve(__dirname, "..");
const BIN_DIR = path.join(ROOT, "bin");
const WORK_DIR = path.join(os.tmpdir(), "yt-mp3-helper");
const JOB_TTL_MS = 30 * 60 * 1000; // files are deleted 30 min after finishing
const MAX_CONCURRENT = 2;

fs.mkdirSync(WORK_DIR, { recursive: true });

// ---------- binary lookup: ./bin first, then PATH ----------
function findBinary(name) {
  const exts = process.platform === "win32" ? [".exe", ""] : [""];
  const dirs = [BIN_DIR, ...(process.env.PATH || "").split(path.delimiter)];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir.replace(/^"|"$/g, ""), name + ext);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {}
    }
  }
  return null;
}

function tools() {
  return { ytdlp: findBinary("yt-dlp"), ffmpeg: findBinary("ffmpeg") };
}

// ---------- URL validation ----------
const YT_HOSTS = new Set([
  "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be",
]);
const ID_RE = /^[A-Za-z0-9_-]{11}$/;

// Returns the 11-char video id, or null. Only the id is ever passed to yt-dlp.
function extractVideoId(raw) {
  let u;
  try {
    u = new URL(String(raw).trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  if (!YT_HOSTS.has(host)) return null;

  let id = null;
  if (host.endsWith("youtu.be")) {
    id = u.pathname.split("/")[1];
  } else if (u.pathname === "/watch") {
    id = u.searchParams.get("v");
  } else {
    const m = u.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/);
    if (m) id = m[2];
  }
  return id && ID_RE.test(id) ? id : null;
}

// ---------- jobs ----------
/** @type {Map<string, {id:string, videoId:string, status:string, title?:string, file?:string, filename?:string, error?:string, finishedAt?:number}>} */
const jobs = new Map();
const queue = [];
let running = 0;

function safeFilename(title) {
  const cleaned = String(title || "audio")
    .toWellFormed() // lone surrogates would make encodeURIComponent throw
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // Cut by code point, not UTF-16 unit, so an emoji at the limit isn't split in half.
  const short = Array.from(cleaned).slice(0, 150).join("").replace(/[. ]+$/, "");
  return (short || "audio") + ".mp3";
}

// Removes every file this job produced, including partial downloads (<id>.webm, <id>.part, ...).
function removeJobFiles(id) {
  fs.readdir(WORK_DIR, (err, names) => {
    if (err) return;
    for (const n of names) if (n.startsWith(id + ".")) fs.rm(path.join(WORK_DIR, n), { force: true }, () => {});
  });
}

function startNext() {
  while (running < MAX_CONCURRENT && queue.length) {
    const job = queue.shift();
    running++;
    runJob(job).finally(() => {
      running--;
      startNext();
    });
  }
}

function runJob(job) {
  return new Promise((resolve) => {
    const { ytdlp, ffmpeg } = tools();
    if (!ytdlp || !ffmpeg) {
      job.status = "error";
      job.error = `Missing ${!ytdlp ? "yt-dlp" : "ffmpeg"}. See README: run setup.ps1 or install it.`;
      job.finishedAt = Date.now();
      return resolve();
    }
    job.status = "working";

    const outTemplate = path.join(WORK_DIR, `${job.id}.%(ext)s`);
    const args = [
      "--no-playlist",
      "--extract-audio",
      "--audio-format", "mp3",
      "--audio-quality", "0",
      "--embed-metadata",
      "--ffmpeg-location", path.dirname(ffmpeg),
      "--no-progress",
      "--encoding", "utf-8",
      "--print", "after_move:TITLE\t%(title)s",
      "--print", "after_move:FILE\t%(filepath)s",
      "-o", outTemplate,
      `https://www.youtube.com/watch?v=${job.videoId}`,
    ];

    const child = spawn(ytdlp, args, {
      shell: false,
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });

    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));

    child.on("error", (err) => {
      job.status = "error";
      job.error = `Could not start yt-dlp: ${err.message}`;
      job.finishedAt = Date.now();
      resolve();
    });

    child.on("close", (code) => {
      job.finishedAt = Date.now();
      const title = (stdout.match(/^TITLE\t(.*)$/m) || [])[1];
      let file = (stdout.match(/^FILE\t(.*)$/m) || [])[1];
      if (!file || !fs.existsSync(file)) file = path.join(WORK_DIR, `${job.id}.mp3`);

      if (code === 0 && fs.existsSync(file)) {
        job.status = "done";
        job.title = title || job.videoId;
        job.file = file;
        job.filename = safeFilename(job.title);
      } else {
        const lastErr = stderr.split(/\r?\n/).filter((l) => /ERROR/i.test(l)).pop();
        job.status = "error";
        job.error = (lastErr || stderr.trim().split(/\r?\n/).pop() || `yt-dlp exited with code ${code}`)
          .replace(/^ERROR:\s*/, "")
          .slice(0, 400);
        removeJobFiles(job.id);
      }
      console.log(`[${job.status}] ${job.videoId} ${job.title || job.error || ""}`);
      resolve();
    });
  });
}

function cleanup() {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (job.finishedAt && now - job.finishedAt > JOB_TTL_MS) {
      jobs.delete(id);
      removeJobFiles(id);
    }
  }
  // Sweep files no job owns: leftovers from before a server restart, or anything missed above.
  fs.readdir(WORK_DIR, (err, names) => {
    if (err) return;
    for (const n of names) {
      if (jobs.has(n.split(".")[0])) continue;
      const p = path.join(WORK_DIR, n);
      fs.stat(p, (e, st) => {
        if (!e && now - st.mtimeMs > JOB_TTL_MS) fs.rm(p, { recursive: true, force: true }, () => {});
      });
    }
  });
}
setInterval(cleanup, 60 * 1000).unref();
cleanup();

function publicJob(job) {
  return {
    jobId: job.id,
    videoId: job.videoId,
    status: job.status,
    title: job.title || null,
    filename: job.filename || null,
    error: job.error || null,
  };
}

// ---------- HTTP ----------
function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
  });
  res.end(data);
}

function readJson(req, limit = 10 * 1024) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > limit) {
        reject(new Error("Body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  // Only the extension (or local tools without an Origin, like curl) may call us.
  // This stops ordinary web pages from driving the helper.
  const origin = req.headers.origin;
  if (origin && !origin.startsWith("chrome-extension://")) {
    return send(res, 403, { error: "Forbidden origin" });
  }

  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const parts = url.pathname.split("/").filter(Boolean);

  try {
    if (req.method === "GET" && url.pathname === "/health") {
      const t = tools();
      return send(res, 200, { ok: true, ytdlp: !!t.ytdlp, ffmpeg: !!t.ffmpeg });
    }

    if (req.method === "POST" && url.pathname === "/convert") {
      const body = await readJson(req);
      const videoId = extractVideoId(body.url);
      if (!videoId) return send(res, 400, { error: "That doesn't look like a YouTube video URL." });

      // Reuse an existing job for the same video if it's in progress or done.
      for (const job of jobs.values()) {
        if (job.videoId === videoId && job.status !== "error") {
          if (job.status !== "done" || (job.file && fs.existsSync(job.file))) {
            if (job.status === "done") job.finishedAt = Date.now(); // reused: restart its 30-min clock
            return send(res, 200, publicJob(job));
          }
        }
      }

      const job = { id: crypto.randomBytes(8).toString("hex"), videoId, status: "queued" };
      jobs.set(job.id, job);
      queue.push(job);
      startNext();
      return send(res, 202, publicJob(job));
    }

    if (req.method === "GET" && parts[0] === "status" && parts[1]) {
      const job = jobs.get(parts[1]);
      if (!job) return send(res, 404, { error: "Unknown job (it may have expired)." });
      return send(res, 200, publicJob(job));
    }

    if (req.method === "GET" && parts[0] === "file" && parts[1]) {
      const job = jobs.get(parts[1]);
      if (!job || job.status !== "done" || !job.file || !fs.existsSync(job.file)) {
        return send(res, 404, { error: "File not ready or expired." });
      }
      job.finishedAt = Date.now(); // don't let cleanup delete it mid-download
      const stat = fs.statSync(job.file);
      const ascii = job.filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
      res.writeHead(200, {
        "Content-Type": "audio/mpeg",
        "Content-Length": stat.size,
        "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(job.filename)}`,
      });
      return fs.createReadStream(job.file).pipe(res);
    }

    send(res, 404, { error: "Not found" });
  } catch (err) {
    send(res, 400, { error: err.message });
  }
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Is the helper already running?`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

if (require.main === module) server.listen(PORT, HOST, () => {
  const t = tools();
  console.log(`YouTube → MP3 helper running at http://${HOST}:${PORT}`);
  console.log(`  yt-dlp: ${t.ytdlp || "NOT FOUND"}`);
  console.log(`  ffmpeg: ${t.ffmpeg || "NOT FOUND"}`);
  if (!t.ytdlp || !t.ffmpeg) console.log("  → Run setup.ps1 (see README) to fetch the missing tools into ./bin");
  console.log("Leave this window open while using the extension. Ctrl+C to stop.");
});

module.exports = { extractVideoId, safeFilename };

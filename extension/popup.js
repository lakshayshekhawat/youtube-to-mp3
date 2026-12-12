const API = "http://127.0.0.1:8765";
const POLL_MS = 1500;

const $ = (id) => document.getElementById(id);
const form = $("form");
const urlInput = $("url");
const convertBtn = $("convert");
const statusEl = $("status");
const resultEl = $("result");
const titleEl = $("title");
const downloadBtn = $("download");

let currentJob = null;
let pollTimer = null;

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("error", isError);
}

function isYouTubeUrl(s) {
  try {
    const h = new URL(s).hostname.replace(/^(www|m|music)\./, "");
    return h === "youtube.com" || h === "youtu.be";
  } catch {
    return false;
  }
}

async function api(path, options) {
  let res;
  try {
    res = await fetch(API + path, options);
  } catch {
    throw new Error("Helper server isn't running. Start it with start-server.bat.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server error (${res.status})`);
  return data;
}

function render(job) {
  if (!job.sourceUrl && currentJob && currentJob.jobId === job.jobId) job.sourceUrl = currentJob.sourceUrl;
  currentJob = job;
  chrome.storage.local.set({ lastJob: job });

  const busy = job.status === "queued" || job.status === "working";
  convertBtn.disabled = busy;
  resultEl.hidden = job.status !== "done";

  if (job.status === "queued") setStatus("Queued…");
  else if (job.status === "working") setStatus("Extracting audio… this can take up to a minute.");
  else if (job.status === "done") {
    setStatus("Ready.");
    titleEl.textContent = job.title;
  } else if (job.status === "error") setStatus(job.error || "Conversion failed.", true);

  clearTimeout(pollTimer);
  if (busy) pollTimer = setTimeout(() => poll(job.jobId), POLL_MS);
}

// A response for a job that is no longer current (e.g. the user started a new
// conversion while this request was in flight) is dropped, so it can't take over the UI.
const isCurrent = (jobId) => currentJob && currentJob.jobId === jobId;

function showExpired() {
  chrome.storage.local.remove("lastJob");
  currentJob = null;
  convertBtn.disabled = false;
  resultEl.hidden = true;
  setStatus("That conversion expired. Click Get MP3 to convert it again.");
}

async function poll(jobId) {
  try {
    const job = await api(`/status/${jobId}`);
    if (isCurrent(jobId)) render(job);
  } catch (err) {
    if (!isCurrent(jobId)) return;
    if (/expired/i.test(err.message)) return showExpired();
    convertBtn.disabled = false;
    setStatus(err.message, true);
  }
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const url = urlInput.value.trim();
  if (!isYouTubeUrl(url)) return setStatus("Please enter a YouTube video URL.", true);

  clearTimeout(pollTimer);
  currentJob = null; // drop any in-flight poll for the previous job
  convertBtn.disabled = true;
  resultEl.hidden = true;
  setStatus("Starting…");
  try {
    const job = await api("/convert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    render({ ...job, sourceUrl: url });
  } catch (err) {
    convertBtn.disabled = false;
    setStatus(err.message, true);
  }
});

downloadBtn.addEventListener("click", async () => {
  if (!currentJob || currentJob.status !== "done") return;
  const { jobId, filename } = currentJob;

  // Confirm the file still exists first; otherwise Chrome would just record a failed download.
  try {
    const job = await api(`/status/${jobId}`);
    if (!isCurrent(jobId)) return;
    if (job.status !== "done") return render(job);
  } catch (err) {
    if (!isCurrent(jobId)) return;
    if (/expired/i.test(err.message)) return showExpired();
    return setStatus(err.message, true);
  }

  chrome.downloads.download({ url: `${API}/file/${jobId}`, filename, saveAs: false }, (downloadId) => {
    if (chrome.runtime.lastError) return setStatus(chrome.runtime.lastError.message, true);
    setStatus("Downloading…");
    const onChanged = (delta) => {
      if (delta.id !== downloadId || !delta.state) return;
      if (delta.state.current === "complete") setStatus("Saved to your Downloads folder.");
      else if (delta.state.current === "interrupted") {
        setStatus(`Download failed${delta.error ? ` (${delta.error.current})` : ""}.`, true);
      } else return;
      chrome.downloads.onChanged.removeListener(onChanged);
    };
    chrome.downloads.onChanged.addListener(onChanged);
  });
});

// On open: prefill from the current tab, and resume the last job if there is one.
(async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab && tab.url && isYouTubeUrl(tab.url) ? tab.url : "";

  const { lastJob } = await chrome.storage.local.get("lastJob");
  if (lastJob && (!tabUrl || lastJob.sourceUrl === tabUrl)) {
    urlInput.value = lastJob.sourceUrl || tabUrl;
    currentJob = lastJob;
    if (lastJob.status === "done" || lastJob.status === "error") render(lastJob);
    poll(lastJob.jobId); // refresh from server (handles expiry / in-progress jobs)
  } else {
    urlInput.value = tabUrl;
  }
  urlInput.focus();
  urlInput.select();
})();

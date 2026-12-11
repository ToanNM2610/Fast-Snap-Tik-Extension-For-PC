/**
 * Fast Snap Tik — MV3 Offscreen Document for memory-safe Blob URL downloads.
 *
 * Fetches HTTP Range chunks (default 2 threads x 2 MB) directly into Blob parts
 * and hands a short blob: URL to the Service Worker for chrome.downloads.download,
 * eliminating the ~300 MB Base64 data-URL memory spike and IPC crash on 2K videos.
 */
(function () {
  "use strict";

  const activeJobs = new Map();
  const activeBlobUrls = new Set();

  function cancelJob(jobId) {
    const job = activeJobs.get(jobId);
    if (!job) return;
    job.cancelled = true;
    for (const ctrl of job.controllers) {
      try {
        ctrl.abort(new Error("USER_CANCELED"));
      } catch (_) {}
    }
    job.controllers.clear();
  }

  async function fetchChunkWithTimeout(job, url, start, end, timeoutMs) {
    const controller = new AbortController();
    job.controllers.add(controller);
    const timer = setTimeout(() => controller.abort(new Error("CHUNK_TIMEOUT")), timeoutMs);
    try {
      return await fetch(url, {
        method: "GET",
        headers: { Range: `bytes=${start}-${end}` },
        credentials: "include",
        redirect: "follow",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
      job.controllers.delete(controller);
    }
  }

  async function runRangeDownload(msg) {
    const {
      jobId,
      workingUrls,
      totalBytes,
      mime,
      chunkSize,
      concurrency,
      chunkTimeoutMs,
      retries,
      progressThrottleMs = 300,
    } = msg;

    if (!jobId || !Array.isArray(workingUrls) || workingUrls.length === 0 || !(totalBytes > 0)) {
      return { ok: false, error: "Invalid offscreen range download parameters" };
    }

    const chunks = [];
    for (let start = 0; start < totalBytes; start += chunkSize) {
      chunks.push({ start, end: Math.min(totalBytes - 1, start + chunkSize - 1) });
    }

    const job = { cancelled: false, controllers: new Set() };
    activeJobs.set(jobId, job);

    const parts = new Array(chunks.length);
    let nextIdx = 0;
    let receivedBytes = 0;
    let failedErr = null;
    let lastProgressAt = 0;

    const emitProgress = (force = false) => {
      const now = Date.now();
      if (!force && now - lastProgressAt < progressThrottleMs) return;
      lastProgressAt = now;
      try {
        chrome.runtime.sendMessage({
          type: "OFFSCREEN_RANGE_PROGRESS",
          jobId,
          receivedBytes,
          totalBytes,
        });
      } catch (_) {}
    };

    try {
      emitProgress(true);

      const worker = async () => {
        while (!failedErr && !job.cancelled) {
          const idx = nextIdx++;
          if (idx >= chunks.length) return;
          const { start, end } = chunks[idx];
          const expectedLen = end - start + 1;
          let chunkDone = false;
          let lastErr = null;

          for (let attempt = 0; attempt < retries; attempt++) {
            if (job.cancelled) throw new Error("USER_CANCELED");
            const mirrorUrl = workingUrls[(idx + attempt) % workingUrls.length];
            try {
              const resp = await fetchChunkWithTimeout(job, mirrorUrl, start, end, chunkTimeoutMs);
              if (resp.status === 200 && chunks.length > 1) {
                throw new Error("Server ignored Range header");
              }
              if (resp.status !== 206 && resp.status !== 200) {
                throw new Error(`HTTP ${resp.status}`);
              }
              const chunkBlob = await resp.blob();
              if (chunkBlob.size !== expectedLen) {
                throw new Error(`Chunk length mismatch (${chunkBlob.size} != ${expectedLen})`);
              }
              parts[idx] = chunkBlob;
              receivedBytes += expectedLen;
              emitProgress(false);
              chunkDone = true;
              break;
            } catch (err) {
              if (job.cancelled) throw new Error("USER_CANCELED");
              lastErr = err;
            }
          }

          if (!chunkDone) {
            failedErr = lastErr || new Error("Chunk download failed");
            return;
          }
        }
      };

      const workerCount = Math.min(Math.max(1, concurrency), chunks.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));

      if (job.cancelled) {
        return { ok: false, cancelled: true, error: "USER_CANCELED" };
      }
      if (failedErr) {
        return { ok: false, error: failedErr.message || String(failedErr) };
      }

      emitProgress(true);
      const finalBlob = new Blob(parts, { type: mime || "video/mp4" });
      parts.length = 0;
      const blobUrl = URL.createObjectURL(finalBlob);
      activeBlobUrls.add(blobUrl);
      return { ok: true, blobUrl, totalBytes };
    } catch (err) {
      parts.length = 0;
      const cancelled = job.cancelled || err?.message === "USER_CANCELED";
      return { ok: false, cancelled, error: err?.message || String(err) };
    } finally {
      activeJobs.delete(jobId);
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object" || msg.target !== "offscreen") {
      return false;
    }

    if (msg.type === "OFFSCREEN_RANGE_DOWNLOAD") {
      runRangeDownload(msg)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
      return true;
    }

    if (msg.type === "OFFSCREEN_RANGE_CANCEL") {
      cancelJob(msg.jobId);
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === "OFFSCREEN_REVOKE_BLOB") {
      if (msg.blobUrl && activeBlobUrls.has(msg.blobUrl)) {
        try {
          URL.revokeObjectURL(msg.blobUrl);
        } catch (_) {}
        activeBlobUrls.delete(msg.blobUrl);
      }
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();

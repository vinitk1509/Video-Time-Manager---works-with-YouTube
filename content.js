// content.js — YouTube Time Manager (robust version)

// ===== Helper: find video element reliably =====
function waitForVideo(callback) {
  // If already available, return immediately
  let video = document.querySelector("video");
  if (video) {
    callback(video);
    return;
  }

  // Otherwise keep checking until found
  const observer = new MutationObserver(() => {
    const v = document.querySelector("video");
    if (v) {
      observer.disconnect();
      callback(v);
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
}

// ===== Extract video ID safely =====
function getVideoId() {
  try {
    const url = new URL(window.location.href);
    if (url.hostname === "youtu.be") {
      return url.pathname.slice(1).split("/")[0] || null;
    }
    let id = url.searchParams.get("v");
    if (id) return id;

    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "shorts" && parts[1]) return parts[1];
    if (parts[0] === "embed" && parts[1]) return parts[1];
    return null;
  } catch {
    return null;
  }
}

// ===== Build state object =====
function getVideoState(video) {
  if (!video) return { ok: false };

  return {
    ok: true,
    videoId: getVideoId(),
    title: document.title || "",
    currentTime: video.currentTime,
    duration: video.duration
  };
}

// ===== Message handler =====
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  try {
    if (msg.type === "getState") {
      waitForVideo(video => {
        sendResponse(getVideoState(video));
      });
      return true; // async
    }

    if (msg.type === "jumpTo") {
      waitForVideo(video => {
        const secs = Number(msg.seconds);
        if (!Number.isFinite(secs) || secs < 0) {
          sendResponse({ ok: false, error: "Invalid seconds" });
          return;
        }
        video.currentTime = Math.max(0, secs);
        video.play?.();
        sendResponse({ ok: true, jumpedTo: secs });
      });
      return true; // async
    }
  } catch (e) {
    sendResponse({ ok: false, error: e.message });
    return true;
  }

  sendResponse({ ok: false, error: "Unknown message type" });
  return true;
});

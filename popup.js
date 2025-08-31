document.addEventListener("DOMContentLoaded", () => {
  // ---------- Utilities ----------
  function showErrorUI() {
    document.getElementById("videoMeta").innerText = "";
    const errSec = document.getElementById("errorSection");
    if (errSec) errSec.style.display = "block";
  }

  // Retry button
  const retryBtn = document.getElementById("retryConnect");
  if (retryBtn) {
    retryBtn.addEventListener("click", () => {
      getActiveTab((tab) => {
        if (!tab) return;
        chrome.scripting.executeScript(
          {
            target: { tabId: tab.id },
            files: ["content.js"]
          },
          () => {
            if (chrome.runtime.lastError) {
              console.error("Retry failed:", chrome.runtime.lastError.message);
              alert("Retry failed: " + chrome.runtime.lastError.message);
            } else {
              // Re-run init
              initPopup();
            }
          }
        );
      });
    });
  }

  function formatTime(totalSeconds) {
    totalSeconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const days = Math.floor(totalSeconds / 86400);
    let rest = totalSeconds % 86400;
    const h = Math.floor(rest / 3600);
    rest %= 3600;
    const m = Math.floor(rest / 60);
    const s = rest % 60;

    if (days > 0) return `${days}d ${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
    if (h > 0)   return `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
    return `${m}:${String(s).padStart(2,"0")}`;
  }

  // Parse input
  function parseTimeInput(input) {
    if (!input || typeof input !== "string") return null;
    input = input.trim();

    let days = 0, hours = 0, minutes = 0, seconds = 0;

    const dm = input.match(/^\s*(\d+)\s*d\b\s*/i);
    const hasDays = !!dm;
    if (dm) {
      days = parseInt(dm[1], 10);
      input = input.slice(dm[0].length).trim();
    }

    if (input.length === 0) {
      // allow only days
    } else {
      const parts = input.split(":").map(v => {
        const n = Number(v.trim());
        return Number.isFinite(n) && n >= 0 ? n : NaN;
      });

      if (parts.some(n => Number.isNaN(n))) return null;

      if (hasDays) {
        if (parts.length === 3) [hours, minutes, seconds] = parts;
        else if (parts.length === 2) [hours, minutes] = parts;
        else if (parts.length === 1) [hours] = parts;
        else return null;
      } else {
        if (parts.length === 3) [hours, minutes, seconds] = parts;
        else if (parts.length === 2) [minutes, seconds] = parts;
        else if (parts.length === 1) [seconds] = parts;
        else return null;
      }
    }

    const total = ((days * 24 + hours) * 3600) + (minutes * 60) + seconds;
    return Number.isFinite(total) && total >= 0 ? total : null;
  }

  function getVideoIdFromUrl(url) {
    try {
      const u = new URL(url);
      if (u.hostname === "youtu.be") {
        const id = u.pathname.slice(1).split("/")[0];
        return id || null;
      }
      const v = u.searchParams.get("v");
      if (v) return v;
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts[0] === "shorts" && parts[1]) return parts[1];
      if (parts[0] === "embed" && parts[1]) return parts[1];
      return null;
    } catch {
      return null;
    }
  }

  function getActiveTab(cb) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => cb(tabs?.[0] || null));
  }

  function setMetaText(txt) {
    const el = document.getElementById("videoMeta");
    el.textContent = txt;
  }

  // ---------- Storage ----------
  function loadForVideo(videoId, cb) {
    chrome.storage.local.get(["savedTimes"], (data) => {
      const map = data.savedTimes || {};
      cb(map[videoId] || []);
    });
  }

  function saveForVideo(videoId, entries, cb) {
    chrome.storage.local.get(["savedTimes"], (data) => {
      const map = data.savedTimes || {};
      map[videoId] = entries;
      chrome.storage.local.set({ savedTimes: map }, cb);
    });
  }

  // ---------- Render ----------
  function renderList(videoId) {
    const ul = document.getElementById("savedList");
    ul.innerHTML = "";
    loadForVideo(videoId, (arr) => {
      arr
        .slice()
        .sort((a, b) => a.time - b.time)
        .forEach((entry, idx) => {
          const li = document.createElement("li");

          const text = document.createElement("span");
          text.className = "text";
          text.textContent = formatTime(entry.time) + (entry.label ? " — " + entry.label : "");
          li.appendChild(text);

          const goBtn = document.createElement("button");
          goBtn.textContent = "Go";
          goBtn.addEventListener("click", () => {
            getActiveTab((tab) => {
              if (!tab) return;
              chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: (secs) => {
                  const v = document.querySelector("video");
                  if (!v) return;
                  v.currentTime = Math.max(0, Number(secs) || 0);
                  v.play?.();
                },
                args: [entry.time]
              }, () => {
                if (chrome.runtime.lastError) {
                  alert("Error: Could not jump in this video.");
                }
              });
            });
          });
          li.appendChild(goBtn);

          const delBtn = document.createElement("button");
          delBtn.textContent = "✕";
          delBtn.addEventListener("click", () => {
            loadForVideo(videoId, (cur) => {
              const next = cur.filter((_, i) => i !== idx);
              saveForVideo(videoId, next, () => renderList(videoId));
            });
          });
          li.appendChild(delBtn);

          ul.appendChild(li);
        });
    });
  }

  // ---------- Handlers ----------
  document.getElementById("saveTime").addEventListener("click", () => {
    const label = document.getElementById("labelInput").value.trim();

    getActiveTab((tab) => {
      if (!tab || !tab.url) { alert("No active tab or URL."); return; }

      const videoId = getVideoIdFromUrl(tab.url);
      if (!videoId) { alert("This page does not look like a YouTube video."); return; }

      chrome.tabs.sendMessage(tab.id, { type: "getState" }, (state) => {
        if (chrome.runtime.lastError) {
          showErrorUI();
          return;
        }
        if (!state?.ok) {
          alert("No video detected on this page.");
          return;
        }

        const currentTime = Math.max(0, Math.floor(state.currentTime || 0));
        loadForVideo(videoId, (arr) => {
          arr.push({ time: currentTime, label });
          saveForVideo(videoId, arr, () => renderList(videoId));
        });
      });
    });
  });

  document.getElementById("jumpTime").addEventListener("click", () => {
    const raw = document.getElementById("jumpInput").value.trim();
    if (!raw) return;

    const secs = parseTimeInput(raw);
    if (secs === null) {
      alert("Invalid time format.\nExamples:\n- 1d 2:30\n- 1d 0:2:30\n- 12:34\n- 1:02:30");
      return;
    }

    getActiveTab((tab) => {
      if (!tab) return;
      chrome.tabs.sendMessage(tab.id, { type: "jumpTo", seconds: secs }, (resp) => {
        if (chrome.runtime.lastError) {
          showErrorUI();
          return;
        }
        if (!resp?.ok) alert("Couldn't seek in this video.");
      });
    });
  });

  document.getElementById("clearAll").addEventListener("click", () => {
    getActiveTab((tab) => {
      if (!tab || !tab.url) return;
      const videoId = getVideoIdFromUrl(tab.url);
      if (!videoId) return;
      if (!confirm("Clear all saved times for this video?")) return;
      saveForVideo(videoId, [], () => renderList(videoId));
    });
  });

  // ---------- Init ----------
  function initPopup() {
    getActiveTab((tab) => {
      if (!tab || !tab.url) {
        setMetaText("No active tab.");
        return;
      }
      const videoId = getVideoIdFromUrl(tab.url);
      if (!videoId) {
        setMetaText("Not on a YouTube video page.");
        return;
      }

      chrome.tabs.sendMessage(tab.id, { type: "getState" }, (state) => {
        if (chrome.runtime.lastError) {
          showErrorUI();
          return;
        }
        if (state?.ok) {
          const title = state.title ? `“${state.title}”` : "(unknown title)";
          setMetaText(`Video ID: ${videoId} — ${title}`);
          const errSec = document.getElementById("errorSection");
          if (errSec) errSec.style.display = "none"; // hide retry on success
        } else {
          setMetaText(`Video ID: ${videoId}`);
        }
      });

      renderList(videoId);
    });
  }

  initPopup();
});

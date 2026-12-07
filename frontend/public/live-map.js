(() => {
  const panel = document.getElementById("worldPanel");
  if (!panel) return;
  const apiBase = window.PSYCHOMODS_API_BASE || "https://backend-pi-dun-74.vercel.app";
  const telemetry = document.getElementById("worldTelemetry");
  const status = document.getElementById("worldStatus");
  const feed = document.getElementById("worldActivityFeed");
  const syncLabel = document.getElementById("worldLastSync");
  const pauseButton = document.getElementById("worldPause");
  const resetButton = document.getElementById("worldReset");
  let paused = false;
  let timer = 0;
  let previousLatest = "";
  let hasRenderedFeed = false;
  let lastActivity = [];
  const formatTime = value => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "TIME UNAVAILABLE";
    return date.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"});
  };
  const safeText = value => String(value ?? "").replace(/[<>]/g, "");
  function renderFeed(items) {
    if (!feed) return;
    if (!items.length) {
      feed.innerHTML = '<p class="world-empty">No verified captures in the last hour. The map will update when a real challenge is solved.</p>';
      return;
    }
    feed.replaceChildren(...items.map(item => {
      const row = document.createElement("div");
      row.className = "world-activity-item";
      const dot = document.createElement("i");
      const content = document.createElement("div");
      content.append(document.createTextNode(safeText(item.challenge)));
      const meta = document.createElement("small");
      meta.textContent = safeText(item.category) + " / " + formatTime(item.captured_at);
      content.append(meta);
      row.append(dot, content);
      return row;
    }));
  }
  async function sync() {
    if (paused || document.hidden) return;
    try {
      const response = await fetch(apiBase + "/api/world/activity", {credentials:"omit",cache:"no-store"});
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = await response.json();
      const sectors = new Map((data.sectors || []).map(item => [String(item.category).toLowerCase(), Number(item.captures) || 0]));
      panel.querySelectorAll(".world-nodes button[data-category]").forEach(button => {
        const count = sectors.get(button.dataset.category.toLowerCase()) || 0;
        const countLabel = button.querySelector("[data-count]");
        if (countLabel) countLabel.textContent = count + " CAPTURES / 1H";
        button.classList.toggle("has-activity", count > 0);
        button.setAttribute("aria-label", button.dataset.category + ": " + count + " verified captures in the last hour. Select to filter missions.");
      });
      const captures = Number(data.recent_captures) || 0;
      if (telemetry) telemetry.textContent = "1H / " + captures + " VERIFIED CAPTURES";

      const heroCaptures = document.getElementById("heroCaptureCount");
      const heroSectors = document.getElementById("heroSectorCount");
      const heroState = document.getElementById("heroSystemState");
      if (heroCaptures) heroCaptures.textContent = String(captures);
      if (heroSectors) heroSectors.textContent = String((data.sectors || []).filter(item => Number(item.captures) > 0).length);
      if (heroState) heroState.textContent = "CONNECTED";

      if (status) status.textContent = "LIVE · SYNCED " + formatTime(data.generated_at);
      if (syncLabel) syncLabel.textContent = "UPDATED " + formatTime(data.generated_at);
      const latest = data.recent_activity || [];
      const signature = latest.map(x => x.captured_at + x.challenge).join("|");
      if (!hasRenderedFeed || signature !== previousLatest) {
        previousLatest = signature;
        hasRenderedFeed = true;
        lastActivity = latest;
        renderFeed(lastActivity);
      }
      panel.dataset.lastSync = data.generated_at || "";
    } catch (error) {
      if (status) status.textContent = "TELEMETRY OFFLINE";
      if (telemetry) telemetry.textContent = "LIVE FEED UNAVAILABLE";
      if (syncLabel) syncLabel.textContent = "RETRYING CONNECTION";
    }
  }
  pauseButton?.addEventListener("click", () => {
    paused = !paused;
    pauseButton.textContent = paused ? "RESUME FEED" : "PAUSE FEED";
    pauseButton.setAttribute("aria-pressed", String(paused));
    if (!paused) sync();
    else if (status) status.textContent = "FEED PAUSED BY OPERATOR";
  });
  resetButton?.addEventListener("click", () => {
    panel.focus({preventScroll:true});
    panel.scrollIntoView({behavior:"smooth",block:"center"});
    panel.dispatchEvent(new KeyboardEvent("keydown",{key:"Home",bubbles:true}));
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !paused) sync(); });

  const dockLinks = [...document.querySelectorAll("[data-dock]")];
  const dockTargets = dockLinks.map(link => document.querySelector(link.getAttribute("href"))).filter(Boolean);
  if ("IntersectionObserver" in window) {
    const navObserver = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting).sort((a,b) => b.intersectionRatio-a.intersectionRatio)[0];
      if (!visible) return;
      dockLinks.forEach(link => link.classList.toggle("is-active", link.getAttribute("href") === "#" + visible.target.id));
    }, {rootMargin:"-25% 0px -55% 0px",threshold:[0,.15,.35,.6]});
    dockTargets.forEach(target => navObserver.observe(target));
  }
  sync();
  timer = window.setInterval(sync, 15000);
  window.addEventListener("pagehide", () => window.clearInterval(timer), {once:true});
})();

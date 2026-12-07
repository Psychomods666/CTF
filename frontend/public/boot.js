(() => {
  "use strict";
  const screen = document.getElementById("bootScreen");
  if (!screen) return;

  const progress = document.getElementById("bootProgress");
  const percent = document.getElementById("bootPercent");
  const status = document.getElementById("bootStatus");
  const logo = document.getElementById("bootLogo");
  const fallback = document.getElementById("bootFallback");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const startedAt = performance.now();
  const minimumDuration = reducedMotion ? 450 : 2600;
  const labels = [
    [0, "ESTABLISHING SECURE CONNECTION"],
    [24, "MAPPING THE DIGITAL FRONTIER"],
    [49, "LOADING MISSION INTERFACE"],
    [74, "SYNCHRONIZING ARENA SYSTEMS"],
    [93, "ACCESS GRANTED"]
  ];

  if (logo) {
    logo.addEventListener("error", () => {
      logo.style.display = "none";
      if (fallback) fallback.style.display = "grid";
    }, { once: true });
  }

  let ready = document.readyState === "complete";
  let assetsReady = !logo || logo.complete;
  let finished = false;
  let frame = 0;

  window.addEventListener("load", () => { ready = true; tryFinish(); }, { once: true });
  if (logo && !logo.complete) {
    logo.addEventListener("load", () => { assetsReady = true; tryFinish(); }, { once: true });
    logo.addEventListener("error", () => { assetsReady = true; tryFinish(); }, { once: true });
  }

  function update(now) {
    if (finished) return;
    const elapsed = now - startedAt;
    const timeProgress = Math.min(93, (elapsed / minimumDuration) * 93);
    const value = Math.floor(timeProgress);
    if (progress) progress.style.width = value + "%";
    if (percent) percent.textContent = String(value).padStart(2, "0") + "%";
    let current = labels[0][1];
    for (const [threshold, label] of labels) {
      if (value >= threshold) current = label;
    }
    if (status) status.textContent = current;
    frame = requestAnimationFrame(update);
    tryFinish();
  }

  function tryFinish() {
    if (finished || !ready || !assetsReady || performance.now() - startedAt < minimumDuration) return;
    finished = true;
    cancelAnimationFrame(frame);
    if (progress) progress.style.width = "100%";
    if (percent) percent.textContent = "100%";
    if (status) status.textContent = "ACCESS GRANTED";
    window.setTimeout(() => {
      screen.classList.add("is-leaving");
      document.body.classList.remove("is-booting");
      document.body.classList.add("site-revealed");
      window.setTimeout(() => screen.remove(), reducedMotion ? 30 : 1100);
    }, reducedMotion ? 80 : 360);
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { assetsReady = !logo || logo.complete; tryFinish(); }).catch(() => {});
  }
  frame = requestAnimationFrame(update);
  window.setTimeout(() => {
    // A failed external resource must never trap the player on the intro screen.
    ready = true;
    assetsReady = true;
    tryFinish();
  }, 7000);
})(); 

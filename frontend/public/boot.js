(() => {
  const screen = document.getElementById("bootScreen");
  if (!screen) return;
  const progress = document.getElementById("bootProgress");
  const percent = document.getElementById("bootPercent");
  const status = document.getElementById("bootStatus");
  const state = document.getElementById("bootState");
  const skip = document.getElementById("skipBoot");
  const logo = screen.querySelector(".boot-logo");
  const logoWrap = screen.querySelector(".boot-logo-wrap");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let finished = false, raf = 0, start = 0;
  const stages = [
    [0.12, "loading interface assets"],
    [0.32, "connecting to platform API"],
    [0.52, "checking operator session"],
    [0.72, "synchronizing mission catalogue"],
    [0.9, "preparing frontier environment"]
  ];
  function finish() {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(raf);
    progress.style.width = "100%"; percent.textContent = "100%";
    state.textContent = "READY"; status.textContent = "frontier ready — welcome operator";
    screen.classList.add("boot-exit");
    document.body.classList.add("boot-reveal");
    document.body.classList.remove("is-booting");
    window.setTimeout(() => screen.remove(), reduced ? 280 : 1450);
  }
  function tick(now) {
    if (finished) return;
    const elapsed = now - start;
    const duration = reduced ? 300 : 2300;
    const t = Math.min(1, elapsed / duration);
    const v = Math.min(92, Math.floor((1 - Math.pow(1 - t, 2.4)) * 92));
    progress.style.width = v + "%"; percent.textContent = String(v).padStart(2, "0") + "%";
    const stage = [...stages].reverse().find(s => t >= s[0]) || stages[0];
    status.textContent = stage[1]; state.textContent = t < .4 ? "INITIALIZING" : t < .82 ? "SYNCHRONIZING" : "FINALIZING";
    if (window.PSYCHOMODS_APP_READY) {
      Promise.resolve(window.PSYCHOMODS_APP_READY).then(finish, finish);
    }
    if (t >= 1) { status.textContent = "waiting for platform response"; raf = requestAnimationFrame(tick); }
    else raf = requestAnimationFrame(tick);
  }
  if (logo) {
    logo.addEventListener("error", () => logoWrap.classList.add("logo-missing"), {once:true});
    if (logo.complete && logo.naturalWidth === 0) logoWrap.classList.add("logo-missing");
  }
  const brand = document.querySelector(".brand"), brandLogo = document.querySelector(".brand-logo");
  if (brandLogo && brand) {
    brandLogo.addEventListener("error", () => brand.classList.add("logo-missing"), {once:true});
    if (brandLogo.complete && brandLogo.naturalWidth === 0) brand.classList.add("logo-missing");
  }
  skip?.addEventListener("click", finish);
  const timeout = window.setTimeout(finish, reduced ? 1800 : 9000);
  const originalFinish = finish;
  // Keep the intro bounded even if the API is unavailable; errors remain visible in the site.
  window.addEventListener("psychomods:app-ready", () => { clearTimeout(timeout); originalFinish(); }, {once:true});
  start = performance.now();
  raf = requestAnimationFrame(tick);
})();

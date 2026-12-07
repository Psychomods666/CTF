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

  const lines = [
    "initializing arena kernel",
    "loading challenge database",
    "synchronizing operator network",
    "calibrating frontier environment",
    "establishing secure session",
    "arena systems online"
  ];

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let finished = false;
  let value = 0;
  let raf = 0;
  let last = 0;
  const duration = reduced ? 650 : 3600;

  function finish() {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(raf);
    progress.style.width = "100%";
    percent.textContent = "100%";
    state.textContent = "ONLINE";
    status.textContent = "arena ready — welcome operator";
    document.body.classList.add("boot-reveal");
    document.body.classList.remove("is-booting");
    window.setTimeout(() => screen.remove(), 1250);
  }

  function tick(now) {
    if (finished) return;
    if (!last) last = now;
    const elapsed = now - start;
    const t = Math.min(1, elapsed / duration);
    // Ease out while preserving a deliberate cinematic hold near completion.
    value = Math.min(99, Math.floor((1 - Math.pow(1 - t, 2.2)) * 100));
    progress.style.width = value + "%";
    percent.textContent = String(value).padStart(2, "0") + "%";
    const index = Math.min(lines.length - 1, Math.floor((value / 100) * lines.length));
    status.textContent = lines[index];
    state.textContent = value < 35 ? "BOOTING" : value < 78 ? "SYNCING" : "FINALIZING";
    if (t >= 1) finish();
    else raf = requestAnimationFrame(tick);
  }

  if (logo) {
    logo.addEventListener("error", () => logoWrap.classList.add("logo-missing"), { once: true });
    if (logo.complete && logo.naturalWidth === 0) logoWrap.classList.add("logo-missing");
  }

  const brand = document.querySelector(".brand");
  const brandLogo = document.querySelector(".brand-logo");
  if (brandLogo && brand) {
    brandLogo.addEventListener("error", () => brand.classList.add("logo-missing"), { once: true });
    if (brandLogo.complete && brandLogo.naturalWidth === 0) brand.classList.add("logo-missing");
  }

  skip?.addEventListener("click", finish);
  const start = performance.now();
  raf = requestAnimationFrame(tick);
})();

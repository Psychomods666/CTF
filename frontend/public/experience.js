/* PSYCHOMODS CTF — subtle interaction director.
   No application state, API calls, or existing event handlers are replaced. */
(() => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  const progress = document.createElement("div");
  progress.id = "experienceProgress";
  progress.setAttribute("aria-hidden", "true");
  document.body.appendChild(progress);

  let scrollFrame = 0;
  const updateScroll = () => {
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      progress.style.transform = "scaleX(" + (max > 0 ? window.scrollY / max : 0) + ")";
      const header = document.querySelector(".topbar");
      if (header) header.classList.toggle("is-scrolled", window.scrollY > 18);
    });
  };
  window.addEventListener("scroll", updateScroll, {passive:true});
  window.addEventListener("resize", updateScroll, {passive:true});
  updateScroll();

  const links = [...document.querySelectorAll('.topbar nav a[href^="#"]')];
  const sections = links.map(link => document.querySelector(link.getAttribute("href"))).filter(Boolean);
  if ("IntersectionObserver" in window && sections.length) {
    const active = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        links.forEach(link => link.classList.toggle("is-current", link.getAttribute("href") === "#" + entry.target.id));
      });
    }, {rootMargin:"-25% 0px -62% 0px",threshold:0});
    sections.forEach(section => active.observe(section));
  }

  if (finePointer.matches && !reduce.matches) {
    document.querySelectorAll(".challenge-card").forEach(card => {
      card.addEventListener("pointermove", event => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--card-x", (event.clientX - rect.left) + "px");
        card.style.setProperty("--card-y", (event.clientY - rect.top) + "px");
      }, {passive:true});
      card.addEventListener("pointerleave", () => {
        card.style.setProperty("--card-x", "50%");
        card.style.setProperty("--card-y", "50%");
      }, {passive:true});
    });
  }
  document.documentElement.dataset.experience = "ready";
})();

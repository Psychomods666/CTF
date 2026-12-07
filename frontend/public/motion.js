/* PSYCHOMODS motion director — lightweight, accessible progressive enhancement */
(() => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const motionOff = () => reduce.matches || document.body.classList.contains("motion-off");
  const revealSelector = ".section-head,.hero,.world-panel,.challenge-card,.panel,.rankings .rank-row,.stat,.footer-cta";
  let observer;
  const reveal = root => {
    if (motionOff()) return;
    const nodes = root.matches?.(revealSelector) ? [root] : [...(root.querySelectorAll?.(revealSelector) || [])];
    nodes.forEach((node,index) => {
      if (node.dataset.motionReady) return;
      node.dataset.motionReady = "1";
      node.classList.add("motion-reveal");
      if (node.matches(".challenge-card,.stat,.rank-row")) node.style.setProperty("--reveal-delay", Math.min(index%6,5)*65+"ms");
      observer?.observe(node);
    });
  };
  if ("IntersectionObserver" in window && !motionOff()) {
    observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add("is-visible"); observer.unobserve(entry.target); }
    }), {threshold:.08,rootMargin:"0px 0px -35px 0px"});
  }
  reveal(document);
  const mutation = new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
    if (node.nodeType === 1) reveal(node);
  })));
  mutation.observe(document.body,{childList:true,subtree:true});
  const world = document.getElementById("worldPanel");
  if (world && window.matchMedia("(pointer:fine)").matches) {
    let frame=0;
    world.addEventListener("pointermove",event => {
      if (motionOff()) return;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(() => {
        const rect=world.getBoundingClientRect();
        world.style.setProperty("--pointer-x",(event.clientX-rect.left)+"px");
        world.style.setProperty("--pointer-y",(event.clientY-rect.top)+"px");
      });
    },{passive:true});
    world.addEventListener("pointerleave",() => {
      world.style.setProperty("--pointer-x","50%");
      world.style.setProperty("--pointer-y","50%");
    });
  }
  document.addEventListener("click",event => {
    const target=event.target.closest(".btn,.filter,.world-nodes button");
    if (!target || motionOff() || target.disabled) return;
    const rect=target.getBoundingClientRect();
    const ripple=document.createElement("span");
    ripple.className="motion-ripple";
    ripple.style.left=(event.clientX ? event.clientX-rect.left : rect.width/2)+"px";
    ripple.style.top=(event.clientY ? event.clientY-rect.top : rect.height/2)+"px";
    target.appendChild(ripple);
    ripple.addEventListener("animationend",()=>ripple.remove(),{once:true});
  });
  const syncMotion=()=>{if(motionOff())document.body.classList.add("motion-off");else document.body.classList.remove("motion-off");};
  reduce.addEventListener?.("change",syncMotion);
  syncMotion();
  window.addEventListener("pagehide",()=>{observer?.disconnect();mutation.disconnect();});
})();

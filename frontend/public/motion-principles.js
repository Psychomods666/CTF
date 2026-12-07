/* PSYCHOMODS CTF — interaction motion director
   Implements origin-aware transitions, stagger, interruptible feedback and accessible timing.
   No app state, API contracts, or existing application handlers are replaced. */
(() => {
  const reduce=window.matchMedia("(prefers-reduced-motion: reduce)");
  const fine=window.matchMedia("(hover: hover) and (pointer: fine)");
  const disabled=()=>reduce.matches||document.body.classList.contains("motion-off");
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  let revealObserver=null;
  const stagger=(root=document)=>{
    if(disabled())return;
    const groups=[
      [".challenge-grid",".challenge-card"],
      [".leaderboard",".rank-row"],
      [".stats",".stat"]
    ];
    groups.forEach(([parentSelector,childSelector])=>{
      const parents=root.matches?.(parentSelector)?[root]:[...(root.querySelectorAll?.(parentSelector)||[])];
      parents.forEach(parent=>{
        if(parent.dataset.pmStagger==="1")return;
        const children=[...parent.querySelectorAll(childSelector)];
        if(!children.length)return;
        parent.dataset.pmStagger="1";parent.classList.add("pm-stagger");
        children.forEach((child,index)=>child.style.setProperty("--pm-stagger",Math.min(index,7)*48+"ms"));
      });
    });
  };
  const origin=(trigger,target)=>{
    if(!trigger||!target)return;
    const a=trigger.getBoundingClientRect(),b=target.getBoundingClientRect();
    const x=clamp((a.left+a.width/2-b.left)/Math.max(1,b.width)*100,0,100);
    const y=clamp((a.top+a.height/2-b.top)/Math.max(1,b.height)*100,0,100);
    target.style.setProperty("--pm-origin-x",x+"%");
    target.style.setProperty("--pm-origin-y",y+"%");
    target.style.setProperty("--pm-origin-dx",clamp(a.left+a.width/2-(b.left+b.width/2),-120,120)+"px");
    target.style.setProperty("--pm-origin-dy",clamp(a.top+a.height/2-(b.top+b.height/2),-120,120)+"px");
  };
  const bindOrigin=()=>{
    const modal=document.querySelector("#modal");
    const card=modal?.querySelector(".modal-card");
    if(!modal||!card)return;
    document.addEventListener("click",event=>{
      const trigger=event.target.closest("#loginOpen,#registerOpen,#footerJoin,[data-open-modal],#modalClose");
      if(trigger)origin(trigger,card);
    },true);
  };
  const tiltCards=()=>{
    if(!fine.matches||disabled())return;
    document.querySelectorAll(".challenge-card").forEach(card=>{
      if(card.dataset.pmTilt==="1")return;
      card.dataset.pmTilt="1";card.classList.add("pm-tilt");
      let frame=0;
      card.addEventListener("pointermove",event=>{
        if(disabled())return;
        cancelAnimationFrame(frame);
        frame=requestAnimationFrame(()=>{
          const r=card.getBoundingClientRect(),x=(event.clientX-r.left)/r.width,y=(event.clientY-r.top)/r.height;
          card.style.setProperty("--pm-tilt-x",((.5-y)*2.2).toFixed(2)+"deg");
          card.style.setProperty("--pm-tilt-y",((x-.5)*2.8).toFixed(2)+"deg");
        });
      },{passive:true});
      card.addEventListener("pointerleave",()=>{
        cancelAnimationFrame(frame);
        card.style.setProperty("--pm-tilt-x","0deg");
        card.style.setProperty("--pm-tilt-y","0deg");
      },{passive:true});
    });
  };
  const observeDynamic=()=>{
    if(!("MutationObserver"in window))return;
    const observer=new MutationObserver(records=>{
      let changed=false;
      records.forEach(record=>record.addedNodes.forEach(node=>{
        if(node.nodeType!==1)return;
        stagger(node);tiltCards();changed=true;
      }));
      if(changed)requestAnimationFrame(stagger);
    });
    observer.observe(document.body,{childList:true,subtree:true});
    window.addEventListener("pagehide",()=>observer.disconnect(),{once:true});
  };
  const bootPeakEnd=()=>{
    const boot=document.querySelector("#bootScreen");
    if(!boot||disabled())return;
    const finish=()=>{
      if(boot.classList.contains("is-exiting"))return;
      boot.classList.add("is-exiting");
    };
    boot.addEventListener("animationend",event=>{
      if(event.animationName==="bootExit"||event.animationName==="pmBootExit")boot.classList.add("is-finished");
    });
    document.querySelector("#skipBoot")?.addEventListener("click",()=>{finish();},{once:true});
  };
  const init=()=>{
    stagger();tiltCards();bindOrigin();observeDynamic();bootPeakEnd();
    // Origin-aware modal entrance also works when the app opens a modal programmatically.
    const modal=document.querySelector("#modal");
    if(modal&&"MutationObserver"in window){
      const observer=new MutationObserver(()=>{if(!modal.classList.contains("hidden")&&!modal.dataset.pmOriginSet){const trigger=document.activeElement;origin(trigger,modal.querySelector(".modal-card"));}});
      observer.observe(modal,{attributes:true,attributeFilter:["class"]});
    }
    reduce.addEventListener?.("change",()=>{if(disabled())document.querySelectorAll(".pm-tilt").forEach(card=>{card.style.removeProperty("--pm-tilt-x");card.style.removeProperty("--pm-tilt-y");});});
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
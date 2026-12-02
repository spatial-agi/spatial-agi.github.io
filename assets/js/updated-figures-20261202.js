(() => {
  'use strict';
  document.querySelectorAll('.uf-stage').forEach(stage => {
  if (stage.dataset.mounted) return;
  stage.dataset.mounted = 'true';
  const svg = stage.querySelector('.uf-art');
  const zones = [...svg.querySelectorAll('.uf-zone')];
  const clip = svg.querySelector('mask[id$="-review-focus-clip"]');
  const outline = svg.querySelector('.uf-outline-layer');
  const card = stage.querySelector('.uf-card');
  const ns = 'http://www.w3.org/2000/svg';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let active = null, pinned = null, leaveTimer = 0;
  // Functional groups retain the logical arrow-key reading order.
  zones.slice().sort((a,b) => {
    const area = n => { const r=n.getBBox(); return r.width*r.height; };
    return Number(b.classList.contains('uf-line-zone'))-Number(a.classList.contains('uf-line-zone')) || area(b)-area(a);
  }).forEach(z => z.parentNode.append(z));

  function positionCard() {
    if (!active || card.hidden) return;
    const bounds = stage.getBoundingClientRect();
    const r = active.getBoundingClientRect();
    const width = card.offsetWidth, height = card.offsetHeight;
    const gap = 12, padding = 6;
    const clamp = (value,min,max) => Math.max(min,Math.min(value,max));
    const alignedY = clamp((r.top+r.bottom)/2-bounds.top-height/2,padding,bounds.height-height-padding);
    const alignedX = clamp((r.left+r.right)/2-bounds.left-width/2,padding,bounds.width-width-padding);
    const candidates = bounds.width<520 ? [] : [
      [r.right-bounds.left+gap, alignedY],
      [r.left-bounds.left-width-gap, alignedY],
      [alignedX, r.bottom-bounds.top+gap],
      [alignedX, r.top-bounds.top-height-gap]
    ];
    // Keep clear of the selected region where space permits. On small figures,
    // place the card below the artwork rather than covering the selected item.
    const candidate = candidates.find(([x,y]) => x>=padding && x+width<=bounds.width-padding
      && y>=padding && y+height<=bounds.height-padding);
    let [x,y] = candidate || [Math.max(padding,Math.min(r.left-bounds.left,bounds.width-width-padding)),bounds.height+8];
    card.style.left = `${x}px`;
    card.style.top = `${y}px`;
    stage.style.marginBottom = candidate ? '' : `${height+12}px`;
  }

  function geometry(zone) {
    const shape = document.createElementNS(ns,zone.tagName);
    for (const name of ['x','y','width','height','rx','cx','cy','r','ry','d']) {
      if (zone.hasAttribute(name)) shape.setAttribute(name,zone.getAttribute(name));
    }
    return shape;
  }

  function choose(zone) {
    clearTimeout(leaveTimer);
    active = zone;
    stage.classList.toggle('uf-inspecting',!!zone);
    stage.classList.toggle('uf-pinned',!!pinned);
    zones.forEach(z => {
      z.setAttribute('aria-pressed',String(z===pinned));
      z.setAttribute('aria-expanded',String(z===zone));
    });
    clip.replaceChildren(); outline.replaceChildren();
    if (!zone) { card.hidden=true; stage.style.marginBottom=''; return; }
    const clear = geometry(zone);
    if (zone.classList.contains('uf-line-zone')) {
      clear.setAttribute('fill','none'); clear.setAttribute('stroke','white');
      clear.setAttribute('stroke-width','20'); clear.setAttribute('stroke-linecap','round');
    } else { clear.setAttribute('fill','white'); }
    clip.append(clear);
    const edge = geometry(zone);
    edge.setAttribute('class','uf-focus-outline'+(zone.classList.contains('uf-line-zone')?' uf-line-zone':''));
    outline.append(edge);
    card.querySelector('strong').textContent=zone.dataset.title;
    card.querySelector('p').textContent=zone.dataset.body;
    card.hidden=false;
    positionCard();
  }

  function release() { pinned=null; choose(null); }
  function leave() {
    clearTimeout(leaveTimer);
    leaveTimer=setTimeout(() => {
      if (!pinned && active && !active.matches(':hover') && !card.matches(':hover')
          && document.activeElement!==active && !card.contains(document.activeElement)) choose(null);
    },120);
  }
  function toggle(zone) {
    pinned = pinned===zone ? null : zone;
    choose(pinned);
  }
  zones.forEach((zone,index) => {
    zone.addEventListener('pointerenter',() => { clearTimeout(leaveTimer); if(!pinned) choose(zone); });
    zone.addEventListener('pointerleave',leave);
    zone.addEventListener('focus',() => { if(!pinned) choose(zone); });
    zone.addEventListener('blur',leave);
    zone.addEventListener('click',e => { e.stopPropagation(); toggle(zone); });
    zone.addEventListener('keydown',e => {
      if(e.key==='Enter'||e.key===' ') { e.preventDefault(); toggle(zone); }
      if(['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'].includes(e.key)) {
        e.preventDefault(); const next=(index+(['ArrowRight','ArrowDown'].includes(e.key)?1:-1)+zones.length)%zones.length;
        if(pinned) release(); zones[next].focus();
      }
    });
  });
  card.addEventListener('pointerenter',() => clearTimeout(leaveTimer));
  card.addEventListener('pointerleave',leave);
  card.addEventListener('focusout',leave);
  card.querySelector('.uf-dismiss').addEventListener('click',release);
  document.addEventListener('click',e => {
    if(!stage.contains(e.target) || (!e.target.closest('.uf-zone') && !card.contains(e.target))) release();
  },true);
  document.addEventListener('keydown',e => { if(e.key==='Escape') release(); });
  new ResizeObserver(positionCard).observe(stage);
  window.addEventListener('scroll',positionCard,{passive:true});

  const lights = svg.querySelector('.uf-lights');
  const routes = [...svg.querySelectorAll('.uf-route')].map((path,index) => {
    const length=path.getTotalLength();
    const group=document.createElementNS(ns,'g'); group.setAttribute('class','uf-pulse');
    // A brighter blue aura follows Figure 1.1; the white core stays compact.
    const radius=Math.min(2.9,Math.max(1.65,length*.07));
    const halo=document.createElementNS(ns,'circle'); halo.setAttribute('class','uf-pulse-halo'); halo.setAttribute('r',String(radius+2.1));
    const aura=document.createElementNS(ns,'circle'); aura.setAttribute('class','uf-pulse-aura'); aura.setAttribute('r',String(radius+.65));
    const core=document.createElementNS(ns,'circle'); core.setAttribute('class','uf-pulse-core'); core.setAttribute('r',String(radius));
    group.append(halo,aura,core); lights.append(group);
    const duration=Math.max(750,Math.min(9500,length/135*1000));
    return {path,group,length,duration,offset:index*337,period:duration+950};
  });
  let visible=true, frame=0, previous=0, elapsed=0;
  function tick(now) {
    frame=0;
    const dt=previous?Math.min(64,now-previous):0; previous=now;
    // Match Figure 1.1: inspecting a region holds and hides the light animation.
    if(!active) elapsed+=dt;
    for(const r of routes) {
      const t=((elapsed-r.offset)%r.period+r.period)%r.period;
      const moving=t<r.duration;
      r.group.style.opacity = moving && !active ? String(Math.min(1,t/90,(r.duration-t)/110)) : '0';
      if(moving) {
        const p=r.path.getPointAtLength(r.length*t/r.duration);
        r.group.setAttribute('transform',`translate(${p.x} ${p.y})`);
      }
    }
    if(visible && !reduced.matches && !document.hidden) frame=requestAnimationFrame(tick);
  }
  function schedule() {
    stage.classList.toggle('uf-motion-off',reduced.matches);
    if(frame) cancelAnimationFrame(frame);
    frame=0; previous=0;
    if(visible && !reduced.matches && !document.hidden) frame=requestAnimationFrame(tick);
  }
  new IntersectionObserver(entries => { visible=entries[0].isIntersecting; schedule(); },{rootMargin:'60px'}).observe(stage);
  reduced.addEventListener('change',schedule);
  document.addEventListener('visibilitychange',schedule);
  schedule();
  });
})();

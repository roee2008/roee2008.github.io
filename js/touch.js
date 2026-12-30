// Touch paths for what is hover-only with a mouse.
//  - bindTimelinePointer: the timelines. Mouse: hover shows the tip, click or drag seeks, click in the left gutter
//    selects that robot. Touch / pen: tap seeks and shows the tip for a few seconds, a horizontal drag scrubs, a vertical
//    swipe scrolls the page (canvas has touch-action: pan-y), tap in the gutter selects the robot of that lane.
//  - installTapTips: on touch screens a tap on anything with a hover tooltip (title attribute or SVG <title>) shows it.

export function bindTimelinePointer(canvas, tip, { layout, rowAt, onGutter, seek, tipHtml }) {
  let drag = null, tipTimer = 0;
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const hide = () => { clearTimeout(tipTimer); tip.classList.add("hidden"); };
  const show = (x, y, linger = 0) => {
    const html = tipHtml(x, y, rowAt(y));
    if (!html) { hide(); return; }
    tip.innerHTML = html; tip.classList.remove("hidden");
    const tw = tip.offsetWidth, cw = canvas.clientWidth;
    tip.style.left = Math.min(cw - tw - 4, Math.max(4, x + 12)) + "px";
    tip.style.top = Math.max(0, y - tip.offsetHeight - 10) + "px";
    clearTimeout(tipTimer);
    if (linger) tipTimer = setTimeout(hide, linger);
  };
  const inPlot = (L, x) => x >= L.G && x <= canvas.clientWidth - L.R;
  canvas.addEventListener("pointerdown", (e) => {
    const L = layout(); if (!L || e.button > 0) return;
    const [x, y] = pos(e), touch = e.pointerType !== "mouse";
    drag = { id: e.pointerId, x0: x, y0: y, touch, gutter: x < L.G, active: false };
    if (!touch) {
      if (drag.gutter) { onGutter(rowAt(y)); drag = null; return; }
      drag.active = true; canvas.setPointerCapture(e.pointerId); seek(L.f(x), true);
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    const L = layout(); if (!L) return;
    const [x, y] = pos(e);
    if (drag && drag.id === e.pointerId) {
      if (!drag.active && drag.touch && !drag.gutter && Math.abs(x - drag.x0) > 8 && Math.abs(x - drag.x0) > Math.abs(y - drag.y0)) {
        drag.active = true; try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      if (drag.active) { seek(L.f(Math.max(L.G, x)), true); if (inPlot(L, x)) show(x, y); }
      return;
    }
    if (e.pointerType === "mouse") { if (inPlot(L, x)) show(x, y); else hide(); }
  });
  const end = (e, cancelled) => {
    if (!drag || drag.id !== e.pointerId) return;
    const L = layout(), [x, y] = pos(e), d = drag;
    drag = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (cancelled || !L) { if (d.touch) hide(); return; }
    const moved = Math.hypot(x - d.x0, y - d.y0);
    if (d.gutter) { if (moved < 12) onGutter(rowAt(d.y0)); return; }
    if (d.active) { seek(L.f(Math.max(L.G, x)), false); if (d.touch) show(x, y, 2500); return; }
    if (d.touch && moved < 12) { seek(L.f(x), false); show(x, y, 3500); }
  };
  canvas.addEventListener("pointerup", (e) => end(e, false));
  canvas.addEventListener("pointercancel", (e) => end(e, true)); // the browser took the gesture (page scroll)
  canvas.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !drag) hide(); });
}

export function installTapTips() {
  let lastPointer = "mouse";
  document.addEventListener("pointerdown", (e) => { lastPointer = e.pointerType; }, true);
  const pop = document.createElement("div");
  pop.className = "tip tap-tip hidden"; pop.setAttribute("role", "tooltip");
  document.body.appendChild(pop);
  const hide = () => pop.classList.add("hidden");
  const titled = (t) => {
    for (let el = t; el && el.nodeType === 1 && el !== document.body; el = el.parentNode) {
      const a = el.getAttribute("title");
      if (a) return [el, a];
      const tt = [...el.children].find((c) => c.tagName.toLowerCase() === "title");
      if (tt && tt.textContent.trim()) return [el, tt.textContent.trim()];
    }
    return null;
  };
  document.addEventListener("click", (e) => {
    if (lastPointer === "mouse") return;
    if (e.target.closest && e.target.closest("a, button, input, select, textarea, summary, canvas, label, dialog")) { hide(); return; }
    const hit = titled(e.target);
    if (!hit) { hide(); return; }
    const [el, text] = hit, r = el.getBoundingClientRect();
    pop.textContent = text; pop.classList.remove("hidden");
    const w = pop.offsetWidth, h = pop.offsetHeight, vw = document.documentElement.clientWidth;
    pop.style.left = Math.max(8, Math.min(vw - w - 8, r.left + r.width / 2 - w / 2)) + "px";
    pop.style.top = (r.bottom + 6 + h > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + "px";
    clearTimeout(pop._t); pop._t = setTimeout(hide, 5000);
  });
  window.addEventListener("scroll", hide, { passive: true });
}

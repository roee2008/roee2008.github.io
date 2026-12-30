// Rows wider than the window that scroll sideways: the edge that has more is faded (style.css .cue-l, .cue-r). Used for the rows of
// choices (.ec-seg) and the playoff bracket. Rows of four choices or fewer wrap instead, by style.css alone.

// which edges of a scroller have more behind them; a pixel or two of rounding is not "more"
export const edges = ({ scrollLeft, scrollWidth, clientWidth }) => ({ left: scrollLeft > 2, right: scrollWidth - clientWidth - scrollLeft > 2 });
// where to scroll so that a choice from x to x + w is in view, clear of the fade; as little as possible, so a row opens unmoved where it can
export function scrollFor({ scrollLeft, scrollWidth, clientWidth }, x, w, pad = 40) {
  const max = Math.max(0, scrollWidth - clientWidth), to = x - pad < scrollLeft ? x - pad : x + w + pad > scrollLeft + clientWidth ? x + w + pad - clientWidth : scrollLeft;
  return Math.min(max, Math.max(0, to));
}

const known = new WeakMap(); // scroller -> its update function
const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((list) => { for (const e of list) known.get(e.target)?.(); });
// fades the edges of one scroller, now and whenever it scrolls or changes size. change(fits) is told whether all of it is in view.
// Called again for the same element it only looks again
export function cueEdges(el, change = null) {
  if (!known.has(el)) {
    const update = () => {
      const e = edges(el);
      el.classList.toggle("cue-l", e.left); el.classList.toggle("cue-r", e.right);
      if (change) change(!e.left && !e.right);
    };
    known.set(el, update);
    el.addEventListener("scroll", update, { passive: true });
    if (sizes) sizes.observe(el);
  }
  known.get(el)();
}
// every row of choices inside root: call it after drawing them, and again after a redraw. The pressed choice is brought into view
export function cueRows(root = document) {
  for (const el of root.querySelectorAll(".ec-seg")) {
    const on = known.has(el) ? null : el.querySelector(".on");
    if (on) el.scrollLeft = scrollFor(el, on.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft, on.offsetWidth);
    cueEdges(el);
  }
}

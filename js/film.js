// The video on the homepage: a picture that links to YouTube. A plain press puts YouTube's player in its place and starts it; until then
// nothing is asked of YouTube. Without this script, or opened in a new tab, the link goes to YouTube itself.
export const filmUrl = (id) => `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&playsinline=1&rel=0`;

export function film(doc) {
  const link = doc.querySelector("[data-film]");
  if (!link) return;
  link.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const f = doc.createElement("iframe");
    f.src = filmUrl(link.dataset.film);
    f.title = "FRC Vision Scout: match video to data";
    f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    f.allowFullscreen = true;
    f.referrerPolicy = "strict-origin-when-cross-origin"; // YouTube refuses to play without knowing the page's site
    link.replaceWith(f);
    f.focus();
  });
}

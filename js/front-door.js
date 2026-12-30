// Front door (index.html, the landing page). Loaded in the head as a plain script, before the page paints.
// Links shared before 14 Dec 2026 are "/#/<route>" (the app lived at "/" then). An address that carries such a route goes
// to the app, which turns it into today's address (js/route.js); no history entry is added, so Back still works.
// "/" and "/#" (and in-page anchors such as "#main") stay on the landing page. The same check runs when only the
// part after "#" changes while the landing page is open (an old link opened in a tab that already shows it).
(function () {
  function toApp() { if (location.hash.startsWith("#/")) location.replace("/events" + location.hash); }
  toApp();
  window.addEventListener("hashchange", toApp);
})();

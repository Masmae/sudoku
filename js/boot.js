// Runs before the first paint (a classic script in <head>, not a module): applies the saved theme
// and light/dark so the page never flashes the wrong one, and preloads that theme's fonts.
// Mirrors js/app/theme.js (tests/theme.test.mjs keeps the two in step).
(function () {
  var LOOKS = {
    baize: { light: "#e6ece7", dark: "#0e1b16", fonts: ["besley", "hanken-grotesk"] },
    elements: { light: "#f4efe3", dark: "#15130f", fonts: ["libre-caslon-text-400", "libre-caslon-text-400i", "libre-caslon-text-700", "libre-caslon-display"] },
    graphite: { light: "#e2ecd9", dark: "#151a16", fonts: ["overpass"] },
  };
  var s = {};
  try { s = JSON.parse(localStorage.getItem("sudoku-trainer.settings") || "{}") || {}; } catch (e) { s = {}; }
  var id = LOOKS[s.look] ? s.look : "baize";
  var dark = s.theme === "dark" || (s.theme !== "light" && !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches));
  var mode = dark ? "dark" : "light";
  var html = document.documentElement;
  html.setAttribute("data-look", id);
  html.setAttribute("data-mode", mode);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", LOOKS[id][mode]);
  var fonts = LOOKS[id].fonts;
  for (var i = 0; i < fonts.length; i++) {
    var l = document.createElement("link");
    l.rel = "preload"; l.as = "font"; l.type = "font/woff2"; l.crossOrigin = "anonymous";
    l.href = "fonts/" + fonts[i] + ".woff2";
    document.head.appendChild(l);
  }
})();

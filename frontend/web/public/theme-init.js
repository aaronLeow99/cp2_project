// Runs before React (index.html, a blocking same-origin script, allowed by the CSP in
// web_architecture section 14): applies the cached theme and language so the first frame already
// matches the user's settings (T-W1.07). Keep in step with src/lib/display.ts.
(function () {
  var root = document.documentElement;
  try {
    var saved = JSON.parse(localStorage.getItem("gatherx.display") || "null");
    var theme = saved && saved.theme;
    var dark =
      theme === "dark" ||
      (theme !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    root.classList.toggle("dark", dark);
    if (saved && saved.locale) root.lang = saved.locale;
  } catch {
    // No storage (private mode) or a bad entry: React applies the defaults.
  }
})();

// Both crawlers and browsers get the same HTML. Only the browser runs this handoff.
const slug = /^\/share\/activity\/([0-9A-Za-z]{10})\/?$/.exec(location.pathname)?.[1];
if (slug) {
  if (document.body.dataset.shareVisible === "true") {
    const ref = new URLSearchParams(location.search).get("ref");
    void fetch("/api/v1/share/activity/" + slug + "/click", {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref }),
      keepalive: true,
    }).catch(() => {});
  }
  const invitation = /^#invite=[A-Za-z0-9_-]{1,128}$/.test(location.hash) ? location.hash : "";
  location.replace("/a/" + slug + "?preview=share" + invitation);
} else {
  location.replace("/");
}

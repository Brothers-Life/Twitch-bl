// Connexion des overlays au BL Hub (ws://127.0.0.1:3939/ws), avec reconnexion automatique.
// Usage : blHub(msg => { ... })  — msg.kind : hello | event | alert | game | status | stats | roulette
window.blHub = function (onMessage) {
  const connect = () => {
    const key = window.__BL_KEY ? `?k=${encodeURIComponent(window.__BL_KEY)}` : "";
    const ws = new WebSocket("ws://127.0.0.1:3939/ws" + key);
    ws.onmessage = e => { try { onMessage(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = () => setTimeout(start, 3000);
  };
  // overlay ouvert depuis le disque (source OBS en file://) : le Hub exige la clé qu'il écrit dans hub-key.js
  // (relue à chaque tentative tant qu'elle manque : le Hub la crée à son premier démarrage)
  const start = () => {
    if (location.protocol !== "file:" || window.__BL_KEY) return connect();
    const s = document.createElement("script");
    s.src = `hub-key.js?t=${Date.now()}`;
    s.onload = s.onerror = () => { s.remove(); connect(); };
    document.head.appendChild(s);
  };
  start();
};

// Applique le style visuel demandé dans l'URL (&style=…) au <body>.
window.blStyle = function (q) {
  const s = q.get("style") || "carte";
  document.body.classList.add(`style-${s}`);
  return s;
};

// Libellés et couleurs des plateformes
window.BL_PLATFORMS = {
  twitch: { label: "Twitch", color: "#9146ff", short: "TW" },
  tiktok: { label: "TikTok", color: "#fe2c55", short: "TT" },
  youtube: { label: "YouTube", color: "#ff0000", short: "YT" },
  streamelements: { label: "Don", color: "#1ec98b", short: "€" },
  bot: { label: "Bot", color: "#de9425", short: "BOT" },
};

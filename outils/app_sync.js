// Réglages partagés entre le dock d'OBS et la fenêtre de l'appli. Ce sont deux navigateurs, donc deux mémoires
// (localStorage) : sans ce partage, les automatisations, formules, DA et bureaux réglés dans le dock n'existeraient
// pas dans l'appli. Le Hub garde la copie commune (hub/data/studio-local.json).
// Ce script s'exécute avant tout le reste : au chargement, la fenêtre reprend la copie commune si elle est plus
// récente ; ensuite elle n'envoie que les réglages qu'elle modifie. Les clés TikTok (bl_tt_…) ne partent jamais.
(() => {
  const api = (window.blSync = { ctx: "", rev: 0, adopted: false, on: false });
  const mine = k => /^bl_(?!tt_|sync$|ctx$)[\w.:-]{1,80}$/.test(k);
  const snap = () => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (mine(k)) o[k] = localStorage.getItem(k); } return o; };
  try {
    if (location.protocol === "file:" || new URLSearchParams(location.search).has("solo")) return;
    let ctx = localStorage.getItem("bl_ctx") || "";
    if (!/^[a-z0-9]{4,20}$/.test(ctx)) { ctx = (Math.random().toString(36) + "00000000").slice(2, 10); localStorage.setItem("bl_ctx", ctx); }
    api.ctx = ctx;
    const ask = (method, url, body) => {
      const x = new XMLHttpRequest(); x.open(method, url, false); x.setRequestHeader("X-BL", "1");
      if (body) x.setRequestHeader("Content-Type", "application/json");
      x.send(body ? JSON.stringify(body) : null);
      return x.status === 200 ? JSON.parse(x.responseText) : null;
    };
    const inObs = !!window.obsstudio || /\bOBS\//i.test(navigator.userAgent);
    const r = ask("GET", "/api/studio/local");
    if (!r || typeof r.rev !== "number" || !r.keys || typeof r.keys !== "object") return;
    let st = null; try { st = JSON.parse(localStorage.getItem("bl_sync")); } catch {}
    const known = !!st && typeof st.rev === "number";
    let base = snap();
    const has = Object.keys(base).length > 0, remote = Object.keys(r.keys).length > 0;
    const mark = rev => { st = { rev }; api.rev = rev; localStorage.setItem("bl_sync", JSON.stringify(st)); };
    const adopt = () => {
      try {
        for (const k of Object.keys(base)) if (!Object.prototype.hasOwnProperty.call(r.keys, k)) localStorage.removeItem(k);
        for (const [k, v] of Object.entries(r.keys)) if (mine(k) && typeof v === "string" && base[k] !== v) localStorage.setItem(k, v);
      } catch (e) {
        // mémoire du navigateur pleine : on remet ce qu'il y avait, et on réessaiera au prochain chargement
        try { for (const [k, v] of Object.entries(base)) localStorage.setItem(k, v); } catch {}
        return;
      }
      base = snap(); mark(r.rev); api.adopted = true;
    };
    const pushAll = keepOld => { const a = ask("POST", "/api/studio/local", { ctx, all: true, set: base, keepOld }); if (a && a.ok) mark(a.rev); };
    // une fenêtre partie de rien : si une autre fenêtre apporte ses réglages juste après, elle se recharge pour les prendre
    let fresh = false;
    if (!known) {
      if (!remote) { if (has) pushAll(false); else { mark(r.rev); fresh = true; } }
      else if (!has) adopt();
      else if (inObs) pushAll(true);                       // première mise en commun : le dock d'OBS, là où tout a été réglé, fait foi
      else { ask("POST", "/api/studio/local/keep", { ctx, keys: base }); adopt(); }   // ce qu'avait cette fenêtre est gardé dans un fichier
    } else if (r.rev > st.rev && remote) adopt();
    else if (r.rev < st.rev) { if (has) pushAll(false); else mark(r.rev); }   // copie commune perdue (dossier réinstallé)
    else api.rev = st.rev;
    api.on = true;

    const head = { "X-BL": "1", "Content-Type": "application/json" };
    let busy = false, stopped = false;
    const born = Date.now();
    async function tick(bye) {
      if (busy || stopped) return;
      busy = true;
      try {
        if (fresh && !bye) {
          if (Date.now() - born > 180000) fresh = false;
          else {
            const h = await (await fetch("/api/studio/local?rev=1", { headers: { "X-BL": "1" } })).json();
            if (h && h.rev > st.rev && h.ctx && h.ctx !== ctx) {
              fresh = false;
              if (!sessionStorage.getItem("bl_sync_reload")) { sessionStorage.setItem("bl_sync_reload", "1"); location.reload(); return; }
            }
          }
        }
        const cur = snap(), set = {}, del = [];
        for (const k of Object.keys(cur)) if (base[k] !== cur[k]) set[k] = cur[k];
        for (const k of Object.keys(base)) if (!Object.prototype.hasOwnProperty.call(cur, k)) del.push(k);
        if (!Object.keys(set).length && !del.length) return;
        const body = JSON.stringify({ ctx, set, del });
        const a = await (await fetch("/api/studio/local", { method: "POST", headers: head, body, keepalive: !!bye && body.length < 60000 })).json();
        if (a && a.ok) { base = cur; if (a.prev === st.rev) mark(a.rev); }   // sinon une autre fenêtre a écrit entre-temps : reprise au prochain chargement
        else if (a && a.error === "taille") stopped = true;
      } catch {} finally { busy = false; }
    }
    setTimeout(() => tick(), 4000);
    setInterval(() => tick(), 10000);
    addEventListener("pagehide", () => tick(true));
    api.flush = () => tick();
  } catch {}
})();

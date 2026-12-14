// TikTok en direct depuis OBS, par l'accès « TikTok LIVE » de Streamlabs.
// La personne se connecte elle-même sur la page de Streamlabs (BL Studio ne voit jamais son mot de passe) ;
// le Hub reçoit un jeton, puis demande à Streamlabs de créer le live TikTok (titre, catégorie) et récupère
// le serveur et la clé du live, que la page range dans OBS. Chaque live a sa propre clé.
// Ce n'est pas une voie officielle pour un outil tiers : il faut que TikTok ait accordé au compte l'accès
// LIVE de Streamlabs, et Streamlabs peut changer ou fermer ces adresses sans prévenir.
const http = require("http");
const crypto = require("crypto");

const API = "https://streamlabs.com/api/v5/slobs";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) StreamlabsDesktop/1.20.4 Chrome/122.0.6261.156 Electron/29.3.1 Safari/537.36";
const LOGIN_WAIT = 5 * 60 * 1000;
const text = (v, max) => String(v == null ? "" : v).slice(0, max);

class TtLive {
  constructor(hub) {
    this.hub = hub;
    this.pending = null;      // connexion en cours : { server, timer }
    this.user = "";
    this.canLive = null;      // null = pas encore lu
    this.infoAt = 0;
    this.error = "";
  }

  get cfg() {
    const d = this.hub.config.data;
    if (!d.tiktokLive || typeof d.tiktokLive !== "object") d.tiktokLive = {};
    return d.tiktokLive;
  }

  status() {
    const c = this.cfg;
    return { linked: !!c.token, on: !!c.on, title: c.title || "", category: c.category || "", categoryId: c.categoryId || "", mature: !!c.mature,
      user: this.user, canLive: this.canLive, live: !!c.liveId, pending: !!this.pending, error: this.error };
  }

  changed() { try { this.hub.broadcast({ kind: "ttlive", ttlive: this.status() }); } catch {} }

  async call(path, opts = {}) {
    const r = await fetch(API + path, { ...opts, headers: { "user-agent": UA, authorization: "Bearer " + this.cfg.token, ...(opts.headers || {}) }, signal: AbortSignal.timeout(20000) });
    let body = null;
    try { body = await r.json(); } catch {}
    if (r.status === 401 || r.status === 403) { const e = new Error("jeton"); e.code = "jeton"; throw e; }
    if (!r.ok && !body) { const e = new Error("HTTP " + r.status); e.code = "streamlabs"; throw e; }
    return body || {};
  }

  // ----- connexion : la page ouvre l'adresse renvoyée, Streamlabs rappelle ce petit serveur local avec un code -----
  login() {
    this.cancel();
    const verifier = crypto.randomBytes(64).toString("hex");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    return new Promise(resolve => {
      const server = http.createServer((req, res) => {
        const q = new URL(req.url, "http://127.0.0.1").searchParams, code = q.get("code");
        const ok = q.get("success") === "true" && !!code;
        res.writeHead(ok ? 200 : 400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<!doctype html><meta charset="utf-8"><title>BL Studio</title><body style="font-family:system-ui;background:#0f1722;color:#e8eef6;display:grid;place-items:center;height:100vh;margin:0"><h2>${ok ? "Connexion réussie : tu peux fermer cet onglet et revenir dans BL Studio." : "La connexion n'a pas abouti. Recommence depuis BL Studio."}</h2>`);
        if (!ok && !q.has("success")) return;   // favicon ou autre demande du navigateur : on attend toujours le vrai retour
        this.cancel();
        if (ok) this.exchange(code, verifier); else { this.error = "connexion"; this.changed(); }
      });
      server.on("error", () => { this.pending = null; resolve({ error: "port" }); });
      server.listen(0, "127.0.0.1", () => {
        const port = server.address().port;
        this.pending = { server, timer: setTimeout(() => { this.cancel(); this.changed(); }, LOGIN_WAIT) };
        this.error = "";
        resolve({ ok: true, url: `https://streamlabs.com/slobs/login?skip_splash=true&external=electron&tiktok&force_verify&origin=slobs&port=${port}&code_challenge=${challenge}&code_flow=true` });
      });
    });
  }

  cancel() {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    clearTimeout(p.timer);
    try { p.server.close(); } catch {}
  }

  async exchange(code, verifier) {
    try {
      const u = `${API}/auth/data?code_verifier=${encodeURIComponent(verifier)}&code=${encodeURIComponent(code)}`;
      const r = await fetch(u, { headers: { "user-agent": UA, accept: "*/*" }, signal: AbortSignal.timeout(30000) });
      const d = await r.json();
      const token = d && d.success && d.data && d.data.oauth_token;
      if (!token) throw new Error("pas de jeton");
      const c = this.cfg;
      c.token = String(token); c.on = true; c.liveId = "";
      this.hub.config.flush();
      this.error = "";
      console.log("TikTok (connexion directe) : compte relié");
      await this.info(true);
    } catch (e) {
      this.error = "connexion";
      console.log("TikTok (connexion directe) : connexion refusée (" + String(e.message).slice(0, 120) + ")");
    }
    this.changed();
  }

  logout() {
    this.cancel();
    const c = this.cfg;
    c.token = ""; c.on = false; c.liveId = "";
    this.user = ""; this.canLive = null; this.error = "";
    this.hub.config.flush();
    this.changed();
    return this.status();
  }

  // ----- compte : nom et droit de diffuser par Streamlabs -----
  async info(force) {
    if (!this.cfg.token) return this.status();
    if (!force && Date.now() - this.infoAt < 60000) return this.status();
    try {
      const d = await this.call("/tiktok/info");
      this.user = text(d.user && (d.user.username || d.user.display_name), 80);
      this.canLive = !!d.can_be_live;
      this.error = "";
    } catch (e) { this.error = e.code === "jeton" ? "jeton" : "streamlabs"; }
    this.infoAt = Date.now();
    return this.status();
  }

  async search(q) {
    q = text(q, 25).trim();   // au-delà de 25 caractères, Streamlabs répond par une erreur
    if (!q || !this.cfg.token) return { list: [] };
    try {
      const d = await this.call("/tiktok/info?category=" + encodeURIComponent(q));
      const list = (Array.isArray(d.categories) ? d.categories : []).map(c => ({ name: text(c.full_name, 80), id: text(c.game_mask_id, 80) })).filter(c => c.name).slice(0, 30);
      return { list };
    } catch (e) { return { list: [], error: e.code === "jeton" ? "jeton" : "streamlabs" }; }
  }

  // titre, catégorie, public : gardés pour le prochain live (TikTok ne les prend qu'à la création du live)
  async config(body = {}) {
    const c = this.cfg;
    if (typeof body.title === "string") c.title = text(body.title, 140).trim();
    if (typeof body.mature === "boolean") c.mature = body.mature;
    if (typeof body.on === "boolean") c.on = body.on && !!c.token;
    if (typeof body.category === "string") { c.category = text(body.category, 80).trim(); c.categoryId = c.category ? text(body.categoryId, 80) : ""; }
    // catégorie donnée par son nom seulement (formule de live) : gardée si Streamlabs connaît exactement ce nom
    if (typeof body.game === "string" && body.game.trim() && c.token) {
      const name = body.game.trim().toLowerCase(), hit = (await this.search(body.game)).list.find(x => x.name.toLowerCase() === name);
      if (hit) { c.category = hit.name; c.categoryId = hit.id; }
    }
    this.hub.config.save();
    this.changed();
    return this.status();
  }

  // ----- live : création (renvoie serveur et clé à la page, qui les range dans OBS) puis clôture -----
  async start() {
    const c = this.cfg;
    if (!c.token) return { error: "compte" };
    if (!c.title) return { error: "titre" };
    try {
      if (c.liveId) await this.end();
      const f = new FormData();
      f.set("title", c.title); f.set("device_platform", "win32"); f.set("category", c.categoryId || ""); f.set("audience_type", c.mature ? "1" : "0");
      const d = await this.call("/tiktok/stream/start", { method: "POST", body: f });
      if (!d.rtmp || !d.key) return { error: "refus", detail: text(d.message || d.error || (d.data && d.data.message) || "", 200) };
      c.liveId = text(d.id, 80);
      this.hub.config.flush();
      this.changed();
      console.log("TikTok (connexion directe) : live créé");
      return { ok: true, rtmp: String(d.rtmp), key: String(d.key) };
    } catch (e) { return { error: e.code === "jeton" ? "jeton" : "streamlabs", detail: text(e.message, 120) }; }
  }

  async end() {
    const c = this.cfg, id = c.liveId;
    if (!id || !c.token) return { ok: true };
    c.liveId = "";
    this.hub.config.flush();
    this.changed();
    try { const d = await this.call(`/tiktok/stream/${encodeURIComponent(id)}/end`, { method: "POST" }); return { ok: d.success !== false }; }
    catch (e) { return { error: e.code === "jeton" ? "jeton" : "streamlabs" }; }
  }
}

module.exports = TtLive;

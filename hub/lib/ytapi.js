// YouTube en écriture : titre, description et miniature du live, par l'API officielle (YouTube Data API v3).
// Google n'autorise pas d'identifiant partagé pour une appli libre : la personne crée le sien une fois
// (console Google Cloud, « ID client OAuth » de type « Application de bureau ») et le colle dans BL Studio.
// Connexion par code d'autorisation + PKCE, retour sur http://127.0.0.1:<port>/google/callback.
// Seul le jeton de renouvellement est gardé (data/config.json) ; il ne sort jamais du Hub.
const crypto = require("crypto");

const SCOPE = "https://www.googleapis.com/auth/youtube";
const API = "https://www.googleapis.com/youtube/v3/";
const b64 = b => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

class YtApi {
  constructor(hub, redirect) {
    this.hub = hub;
    this.redirect = redirect;
    this.pending = null;       // { state, verifier, at } : connexion en cours
    this.access = null;        // { token, until }
    this.channel = "";
    this.gen = 0;              // change à chaque déconnexion ou changement d'identifiants : un renouvellement de jeton plus ancien est ignoré
    this.credKey = undefined;
  }

  // détecte un changement d'identifiants (ID client, secret, jeton de renouvellement) : le jeton d'accès en cache n'est plus valable
  sync() {
    const c = this.cfg, k = `${c.clientId}|${c.clientSecret}|${c.refresh}`;
    if (k !== this.credKey) { if (this.credKey !== undefined) { this.gen++; this.access = null; } this.credKey = k; }
  }

  get cfg() { return this.hub.config.data.google; }

  status() {
    const c = this.cfg;
    return { configured: !!(c.clientId && c.clientSecret), linked: !!c.refresh, channel: this.channel, redirect: this.redirect };
  }

  authUrl() {
    const c = this.cfg;
    if (!c.clientId || !c.clientSecret) return null;
    const verifier = b64(crypto.randomBytes(48)), state = b64(crypto.randomBytes(18));
    this.pending = { state, verifier, at: Date.now() };
    const p = new URLSearchParams({ client_id: c.clientId, redirect_uri: this.redirect, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent",
      state, code_challenge: b64(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256" });
    return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
  }

  async tokenCall(params) {
    const c = this.cfg;
    const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...params }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Google ${res.status} ${j.error || ""} ${j.error_description || ""}`.trim());
    return j;
  }

  // retour de Google après l'accord de la personne
  async finish(code, state) {
    const p = this.pending;
    if (!p || !code || state !== p.state) return { error: "state" };   // appel étranger : on ne touche pas à la connexion en cours
    this.pending = null;
    if (Date.now() - p.at > 15 * 60000) return { error: "state" };
    try {
      const j = await this.tokenCall({ code, code_verifier: p.verifier, grant_type: "authorization_code", redirect_uri: this.redirect });
      if (!j.refresh_token) return { error: "refresh" };
      this.cfg.refresh = j.refresh_token; this.hub.config.flush();
      this.sync();
      this.access = { token: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
      await this.who();
      this.hub.log("youtube", "info", "Compte YouTube relié pour changer le titre et la description du live.");
      return { ok: true, channel: this.channel };
    } catch (e) { this.hub.log("youtube", "erreur", String(e.message).slice(0, 160)); return { error: "google", detail: String(e.message).slice(0, 160) }; }
  }

  logout() { this.cfg.refresh = ""; this.gen++; this.access = null; this.channel = ""; this.sync(); this.hub.config.flush(); return this.status(); }

  async token() {
    this.sync();
    if (this.access && Date.now() < this.access.until) return this.access.token;
    if (!this.cfg.refresh) throw new Error("login");
    let j;
    const gen = this.gen;
    try { j = await this.tokenCall({ refresh_token: this.cfg.refresh, grant_type: "refresh_token" }); }
    catch (e) { if (gen !== this.gen) throw new Error("login"); if (/invalid_grant/.test(e.message)) { this.cfg.refresh = ""; this.hub.config.flush(); throw new Error("login"); } throw e; }
    if (gen !== this.gen) throw new Error("login");   // déconnexion ou changement d'identifiants pendant le renouvellement : résultat ignoré
    this.access = { token: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
    return this.access.token;
  }

  async call(method, path, body) {
    const res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${await this.token()}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`YouTube ${res.status} ${j.error?.errors?.[0]?.reason || ""} ${j.error?.message || ""}`.trim());
    return j;
  }

  async who() {
    try { this.channel = (await this.call("GET", "channels?part=snippet&mine=true")).items?.[0]?.snippet?.title || ""; } catch { this.channel = ""; }
    return this.channel;
  }

  fail(e) {
    const m = String(e.message);
    return { error: m === "login" ? "login" : /quota/i.test(m) ? "quota" : / 40[13] /.test(m) ? "droits" : "youtube", detail: m.slice(0, 200) };
  }

  // le live en cours, sinon le prochain live programmé
  async broadcast() {
    for (const st of ["active", "upcoming"]) {
      const items = (await this.call("GET", `liveBroadcasts?part=snippet,status&broadcastStatus=${st}&maxResults=10`)).items || [];
      if (items.length) {
        // parmi les lives à venir, le plus proche
        items.sort((a, b) => new Date(a.snippet.scheduledStartTime || 0) - new Date(b.snippet.scheduledStartTime || 0));
        return { item: items[0], state: st };
      }
    }
    return null;
  }

  async info() {
    if (!this.cfg.clientId || !this.cfg.clientSecret) return { error: "config" };
    if (!this.cfg.refresh) return { error: "login" };
    try {
      const b = await this.broadcast();
      return b ? { ok: true, state: b.state, id: b.item.id, title: b.item.snippet.title || "", description: b.item.snippet.description || "" } : { error: "nolive" };
    } catch (e) { return this.fail(e); }
  }

  // change le titre et/ou la description du live en cours (ou du prochain live programmé)
  async update({ title, description } = {}) {
    if (!this.cfg.clientId || !this.cfg.clientSecret) return { error: "config" };
    if (!this.cfg.refresh) return { error: "login" };
    title = typeof title === "string" ? title.replace(/[<>]/g, "").trim().slice(0, 100) : "";
    description = typeof description === "string" ? description.replace(/[<>]/g, "").trim().slice(0, 5000) : "";
    if (!title && !description) return { error: "empty" };
    try {
      const b = await this.broadcast();
      if (!b) return { error: "nolive" };
      const s = b.item.snippet;
      await this.call("PUT", "liveBroadcasts?part=snippet", { id: b.item.id, snippet: { title: title || s.title, description: description || s.description || "",
        scheduledStartTime: s.scheduledStartTime, ...(s.scheduledEndTime ? { scheduledEndTime: s.scheduledEndTime } : {}) } });
      return { ok: true, state: b.state, id: b.item.id, title: title || null, description: !!description };
    } catch (e) { return this.fail(e); }
  }

  // miniature du live : image PNG ou JPEG (2 Mo au plus), envoyée telle quelle
  async thumbnail(dataUrl) {
    if (!this.cfg.refresh) return { error: "login" };
    const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
    if (!m) return { error: "image" };
    const buf = Buffer.from(m[2], "base64");
    if (!buf.length || buf.length > 2 * 1024 * 1024) return { error: "image" };
    try {
      const b = await this.broadcast();
      if (!b) return { error: "nolive" };
      const res = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(b.item.id)}&uploadType=media`,
        { method: "POST", headers: { Authorization: `Bearer ${await this.token()}`, "Content-Type": `image/${m[1]}` }, body: buf });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(`YouTube ${res.status} ${j.error?.errors?.[0]?.reason || ""} ${j.error?.message || ""}`.trim()); }
      return { ok: true };
    } catch (e) { return this.fail(e); }
  }
}

module.exports = YtApi;

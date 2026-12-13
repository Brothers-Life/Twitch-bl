// Twitch : chat (IRC WebSocket) + événements (EventSub WebSocket : follows, subs, bits, raids).
// Sans jeton : lecture du chat en anonyme. Avec jeton (bouton « Se connecter à Twitch ») :
// le bot peut écrire dans le chat et les alertes follow/sub/bits/raid s'activent.
const WebSocket = require("ws");

const SCOPES = ["chat:read", "chat:edit", "moderator:read:followers", "channel:read:subscriptions", "bits:read", "channel:read:stream_key", "channel:manage:broadcast",
  // récompenses de points de chaîne (automatisations), sondages et prédictions
  "channel:read:redemptions", "channel:manage:polls", "channel:manage:predictions",
  // modération automatique (supprimer un message, exclure un moment) et clips
  "moderator:manage:chat_messages", "moderator:manage:banned_users", "clips:edit",
  // pendant le live : mise en avant d'une chaîne, raid de fin, mode du chat, annonces
  "moderator:manage:shoutouts", "channel:manage:raids", "moderator:manage:chat_settings", "moderator:manage:announcements", "user:edit",
  // planning de la chaîne (lives programmés)
  "channel:manage:schedule"];

class Twitch {
  constructor(hub) {
    this.hub = hub;
    this.irc = null;
    this.es = null;
    this.user = null;          // { id, login } du compte connecté
    this.status = { chat: "off", events: "off", detail: "" };
    this.viewers = 0;
  }

  get cfg() { return this.hub.config.data.twitch; }

  authUrl(redirect) {
    const p = new URLSearchParams({ client_id: this.cfg.clientId, redirect_uri: redirect, response_type: "token", scope: SCOPES.join(" "), force_verify: "true" });
    return `https://id.twitch.tv/oauth2/authorize?${p}`;
  }

  async helix(method, path, body) {
    const res = await fetch(`https://api.twitch.tv/helix/${path}`, {
      method,
      headers: { "Client-Id": this.cfg.clientId, Authorization: `Bearer ${this.cfg.token}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`Twitch ${path} : ${res.status} ${await res.text()}`);
    return res.status === 204 ? {} : res.json();
  }

  async start() {
    this.stop();
    // deux démarrages rapprochés (enregistrer puis reconnecter) : seul le dernier ouvre des connexions
    const run = this.run;
    this.user = null;
    if (!this.cfg.channel) { this.setStatus("chat", "off", "Pseudo Twitch non renseigné"); return; }
    if (this.cfg.token && this.cfg.clientId) {
      let res = null;
      try {
        res = await fetch("https://id.twitch.tv/oauth2/validate", { headers: { Authorization: `OAuth ${this.cfg.token}` } });
        if (res.status >= 500) res = null;
      } catch {}
      if (run !== this.run) return;
      if (!res) {
        // réseau pas prêt (OBS lancé avant le Wi-Fi) ou Twitch en panne : le jeton n'est pas en cause, on réessaie
        this.setStatus("events", "error", "Twitch injoignable, nouvel essai dans 15 s");
        this.retryTimer = setTimeout(() => this.start(), 15000);
      } else {
        const v = await res.json().catch(() => ({}));
        if (run !== this.run) return;
        if (v.user_id) this.user = { id: v.user_id, login: v.login };
        else this.setStatus("events", "error", "Reconnecte-toi à Twitch (jeton expiré)");
      }
    }
    this.connectChat();
    if (this.user) this.connectEvents();
    this.viewerTimer = setInterval(() => this.pollViewers(), 60000);
    this.pollViewers();
  }

  stop() {
    this.run = (this.run || 0) + 1;
    clearTimeout(this.retryTimer);
    clearInterval(this.viewerTimer);
    this.live = false;
    this.hub.stats.setViewers("twitch", 0);
    for (const s of [this.irc, this.es]) if (s) { s.removeAllListeners(); s.terminate(); }
    this.irc = this.es = null;
    this.setStatus("chat", "off"); this.setStatus("events", "off");
  }

  setStatus(part, state, detail = "") {
    this.status[part] = state;
    if (detail) this.status.detail = detail;
    this.hub.broadcastStatus();
  }

  // ---------- Chat ----------
  connectChat() {
    const channel = this.cfg.channel.toLowerCase().replace(/^#/, "");
    const ws = this.irc = new WebSocket("wss://irc-ws.chat.twitch.tv:443");
    ws.on("open", () => {
      ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      if (this.user) { ws.send(`PASS oauth:${this.cfg.token}`); ws.send(`NICK ${this.user.login}`); }
      else ws.send(`NICK justinfan${Math.floor(Math.random() * 1e5)}`);
      ws.send(`JOIN #${channel}`);
      this.setStatus("chat", "on", this.user ? `Connecté en tant que ${this.user.login}` : "Chat en lecture seule (connecte-toi pour activer le bot)");
    });
    ws.on("message", buf => {
      for (const line of buf.toString().split("\r\n")) {
        if (!line) continue;
        if (line.startsWith("PING")) { ws.send("PONG :tmi.twitch.tv"); continue; }
        const m = line.match(/^(?:@(\S+) )?:(\w+)!\S+ PRIVMSG #\S+ :(.*)$/);
        if (!m) continue;
        const tags = Object.fromEntries((m[1] || "").split(";").map(t => t.split("=")));
        const badges = tags.badges || "";
        this.hub.emit({
          type: "chat", platform: "twitch", user: tags["display-name"] || m[2], login: m[2], message: m[3],
          color: tags.color || "", mod: badges.includes("moderator") || badges.includes("broadcaster"),
          sub: badges.includes("subscriber"), vip: badges.includes("vip"), msgId: tags.id || "", userId: tags["user-id"] || "",
        });
        // sans EventSub (pas connecté), les bits sont détectés dans le chat ; sinon EventSub s'en charge
        if (tags.bits && !this.user) this.hub.emit({ type: "bits", platform: "twitch", user: tags["display-name"] || m[2], amount: +tags.bits, message: m[3] });
      }
    });
    ws.on("close", () => { this.setStatus("chat", "off"); if (this.irc === ws) setTimeout(() => this.irc === ws && this.connectChat(), 5000); });
    ws.on("error", () => {});
  }

  say(text) {
    if (!this.irc || this.irc.readyState !== 1 || !this.user) return false;
    this.irc.send(`PRIVMSG #${this.cfg.channel.toLowerCase()} :${text.replace(/[\r\n]+/g, " ")}`);
    return true;
  }

  // ---------- EventSub ----------
  connectEvents(url = "wss://eventsub.wss.twitch.tv/ws") {
    const ws = this.es = new WebSocket(url);
    ws.on("message", async buf => {
      const msg = JSON.parse(buf);
      const type = msg.metadata?.message_type;
      if (type === "session_welcome") {
        if (url !== "wss://eventsub.wss.twitch.tv/ws") return;  // reconnexion : abonnements conservés
        try { await this.subscribe(msg.payload.session.id); this.setStatus("events", "on", "Alertes Twitch actives"); }
        catch (e) { this.setStatus("events", "error", e.message); }
      } else if (type === "session_reconnect") {
        const old = ws;
        this.connectEvents(msg.payload.session.reconnect_url);
        setTimeout(() => old.terminate(), 2000);
      } else if (type === "notification") {
        this.onEvent(msg.payload.subscription.type, msg.payload.event);
      }
    });
    ws.on("close", () => { if (this.es === ws) { this.setStatus("events", "off"); setTimeout(() => this.es === ws && this.connectEvents(), 10000); } });
    ws.on("error", () => {});
  }

  async subscribe(session_id) {
    const id = this.user.id;
    const subs = [
      ["channel.follow", "2", { broadcaster_user_id: id, moderator_user_id: id }],
      ["channel.subscribe", "1", { broadcaster_user_id: id }],
      ["channel.subscription.gift", "1", { broadcaster_user_id: id }],
      ["channel.subscription.message", "1", { broadcaster_user_id: id }],
      ["channel.cheer", "1", { broadcaster_user_id: id }],
      ["channel.raid", "1", { to_broadcaster_user_id: id }],
      ["channel.channel_points_custom_reward_redemption.add", "1", { broadcaster_user_id: id }],
    ];
    const errors = [];
    for (const [type, version, condition] of subs) {
      try { await this.helix("POST", "eventsub/subscriptions", { type, version, condition, transport: { method: "websocket", session_id } }); }
      catch (e) { errors.push(type); }
    }
    // sans la nouvelle autorisation (connexion faite avant cette version), seul cet abonnement échoue
    this.redeemOk = !errors.includes("channel.channel_points_custom_reward_redemption.add");
    if (errors.length === subs.length) throw new Error("Aucun abonnement EventSub (le compte connecté doit être celui de la chaîne)");
  }

  onEvent(type, e) {
    const E = (o) => this.hub.emit({ platform: "twitch", ...o });
    switch (type) {
      case "channel.follow": return E({ type: "follow", user: e.user_name });
      case "channel.subscribe": if (!e.is_gift) E({ type: "sub", user: e.user_name, tier: e.tier }); return;
      case "channel.subscription.message": return E({ type: "sub", user: e.user_name, tier: e.tier, months: e.cumulative_months, message: e.message?.text });
      case "channel.subscription.gift": return E({ type: "giftsub", user: e.is_anonymous ? "Anonyme" : e.user_name, amount: e.total });
      case "channel.cheer": return E({ type: "bits", user: e.is_anonymous ? "Anonyme" : e.user_name, amount: e.bits, message: e.message });
      case "channel.raid": return E({ type: "raid", user: e.from_broadcaster_user_name, amount: e.viewers });
      case "channel.channel_points_custom_reward_redemption.add":
        return E({ type: "redeem", user: e.user_name, reward: e.reward?.title || "", amount: e.reward?.cost || 0, input: e.user_input || "", message: [e.reward?.title, e.user_input].filter(Boolean).join(" : ") });
    }
  }

  // clé de stream du compte connecté (autorisation channel:read:stream_key, demandée à la connexion)
  // ----- points de chaîne, sondages, prédictions (chaîne affiliée ou partenaire) -----
  fail(e) { return { error: / 401 /.test(e.message) ? "scope" : / 403 /.test(e.message) ? "droits" : "twitch", detail: String(e.message).slice(0, 200) }; }

  // ----- modération : jamais de bannissement définitif automatique, seulement suppression ou exclusion temporaire -----
  async deleteMessage(id) {
    if (!this.user) throw new Error("compte Twitch non connecté");
    await this.helix("DELETE", `moderation/chat?broadcaster_id=${this.user.id}&moderator_id=${this.user.id}&message_id=${encodeURIComponent(id)}`);
  }

  async timeout(userId, seconds, reason) {
    if (!this.user) throw new Error("compte Twitch non connecté");
    const duration = Math.max(1, Math.min(1209600, Math.round(+seconds) || 60));
    await this.helix("POST", `moderation/bans?broadcaster_id=${this.user.id}&moderator_id=${this.user.id}`, { data: { user_id: String(userId), duration, reason: String(reason || "").slice(0, 200) } });
  }

  async clip() {
    if (!this.user) return { error: "login" };
    try {
      const c = (await this.helix("POST", `clips?broadcaster_id=${this.user.id}`)).data?.[0];
      if (c) this.hub.history?.mark?.("Clip Twitch", "clip", `https://clips.twitch.tv/${c.id}`);
      return c ? { ok: true, url: `https://clips.twitch.tv/${c.id}`, edit: c.edit_url } : { error: "twitch" };
    } catch (e) { return / 404 /.test(e.message) ? { error: "horsligne" } : this.fail(e); }
  }

  // pseudo du compte auquel appartient un jeton ("" si le jeton est refusé ou Twitch injoignable)
  async loginOf(token) {
    try { const r = await fetch("https://id.twitch.tv/oauth2/validate", { headers: { Authorization: `OAuth ${token}` } }); return r.ok ? String((await r.json()).login || "").toLowerCase() : ""; }
    catch { return ""; }
  }

  // ----- pendant le live -----
  async idOf(login) {
    const l = String(login || "").trim().replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9_]{2,25}$/.test(l)) return "";
    return (await this.helix("GET", `users?login=${l}`)).data?.[0]?.id || "";
  }
  modeOf(c = {}) { return { slow: !!c.slow_mode, followers: !!c.follower_mode, subs: !!c.subscriber_mode, emotes: !!c.emote_mode }; }

  async chatMode() {
    if (!this.user) return { error: "login" };
    try { return { ok: true, mode: this.modeOf((await this.helix("GET", `chat/settings?broadcaster_id=${this.user.id}&moderator_id=${this.user.id}`)).data?.[0]) }; }
    catch (e) { return this.fail(e); }
  }

  async act(b = {}) {
    if (!this.user) return { error: "login" };
    const me = this.user.id, both = `broadcaster_id=${me}&moderator_id=${me}`;
    try {
      switch (b.do) {
        case "shoutout": { const to = await this.idOf(b.login); if (!to) return { error: "pseudo" }; await this.helix("POST", `chat/shoutouts?from_broadcaster_id=${me}&to_broadcaster_id=${to}&moderator_id=${me}`); return { ok: true }; }
        case "raid": { const to = await this.idOf(b.login); if (!to) return { error: "pseudo" }; await this.helix("POST", `raids?from_broadcaster_id=${me}&to_broadcaster_id=${to}`); return { ok: true }; }
        case "unraid": await this.helix("DELETE", `raids?broadcaster_id=${me}`); return { ok: true };
        case "marker": await this.helix("POST", "streams/markers", { user_id: me, description: String(b.text || "").slice(0, 140) }); return { ok: true };
        case "announce": { const t = String(b.text || "").trim().slice(0, 500); if (!t) return { error: "champs" }; await this.helix("POST", `chat/announcements?${both}`, { message: t, color: "primary" }); return { ok: true }; }
        case "clear": await this.helix("DELETE", `moderation/chat?${both}`); return { ok: true };
        case "mode": {
          const on = b.on === true, body = { slow: { slow_mode: on, ...(on ? { slow_mode_wait_time: 30 } : {}) }, followers: { follower_mode: on, ...(on ? { follower_mode_duration: 0 } : {}) }, subs: { subscriber_mode: on }, emotes: { emote_mode: on } }[b.mode];
          if (!body) return { error: "champs" };
          return { ok: true, mode: this.modeOf((await this.helix("PATCH", `chat/settings?${both}`, body)).data?.[0]) };
        }
      }
      return { error: "champs" };
    } catch (e) { return / 404 /.test(e.message) && (b.do === "marker" || b.do === "unraid") ? { error: "horsligne" } : this.fail(e); }
  }

  async rewards() {
    if (!this.user) return { error: "login" };
    try { return { ok: true, listening: !!this.redeemOk, rewards: ((await this.helix("GET", `channel_points/custom_rewards?broadcaster_id=${this.user.id}`)).data || []).map(r => ({ title: r.title, cost: r.cost, enabled: r.is_enabled })) }; }
    catch (e) { return this.fail(e); }
  }

  async poll() {
    if (!this.user) return { error: "login" };
    try {
      const p = (await this.helix("GET", `polls?broadcaster_id=${this.user.id}&first=1`)).data?.[0];
      return { ok: true, poll: p ? { id: p.id, title: p.title, status: p.status, duration: p.duration, startedAt: p.started_at, choices: p.choices.map(c => ({ title: c.title, votes: c.votes || 0 })) } : null };
    } catch (e) { return this.fail(e); }
  }

  async createPoll({ title, choices, duration } = {}) {
    if (!this.user) return { error: "login" };
    const t = String(title || "").trim().slice(0, 60), list = (Array.isArray(choices) ? choices : []).map(c => String(c || "").trim().slice(0, 25)).filter(Boolean).slice(0, 5);
    if (!t || list.length < 2) return { error: "champs" };
    try { await this.helix("POST", "polls", { broadcaster_id: this.user.id, title: t, choices: list.map(c => ({ title: c })), duration: Math.max(15, Math.min(1800, Math.round(+duration) || 60)) }); return { ok: true }; }
    catch (e) { return this.fail(e); }
  }

  async endPoll({ id, archive } = {}) {
    if (!this.user) return { error: "login" };
    try { await this.helix("PATCH", "polls", { broadcaster_id: this.user.id, id: String(id || ""), status: archive ? "ARCHIVED" : "TERMINATED" }); return { ok: true }; }
    catch (e) { return this.fail(e); }
  }

  async prediction() {
    if (!this.user) return { error: "login" };
    try {
      const p = (await this.helix("GET", `predictions?broadcaster_id=${this.user.id}&first=1`)).data?.[0];
      return { ok: true, prediction: p ? { id: p.id, title: p.title, status: p.status, window: p.prediction_window, createdAt: p.created_at, winner: p.winning_outcome_id || "",
        outcomes: p.outcomes.map(o => ({ id: o.id, title: o.title, users: o.users || 0, points: o.channel_points || 0 })) } : null };
    } catch (e) { return this.fail(e); }
  }

  async createPrediction({ title, outcomes, window } = {}) {
    if (!this.user) return { error: "login" };
    const t = String(title || "").trim().slice(0, 45), list = (Array.isArray(outcomes) ? outcomes : []).map(c => String(c || "").trim().slice(0, 25)).filter(Boolean).slice(0, 10);
    if (!t || list.length < 2) return { error: "champs" };
    try { await this.helix("POST", "predictions", { broadcaster_id: this.user.id, title: t, outcomes: list.map(c => ({ title: c })), prediction_window: Math.max(30, Math.min(1800, Math.round(+window) || 120)) }); return { ok: true }; }
    catch (e) { return this.fail(e); }
  }

  async endPrediction({ id, status, winner } = {}) {
    if (!this.user) return { error: "login" };
    if (!["RESOLVED", "CANCELED", "LOCKED"].includes(status)) return { error: "champs" };
    const body = { broadcaster_id: this.user.id, id: String(id || ""), status };
    if (status === "RESOLVED") { if (!winner) return { error: "champs" }; body.winning_outcome_id = String(winner); }
    try { await this.helix("PATCH", "predictions", body); return { ok: true }; }
    catch (e) { return this.fail(e); }
  }

  async streamKey() {
    if (!this.user) return { error: "login" };
    try {
      const r = await this.helix("GET", `streams/key?broadcaster_id=${this.user.id}`);
      const key = r.data?.[0]?.stream_key;
      return key ? { key, login: this.user.login } : { error: "twitch" };
    } catch (e) {
      // jeton obtenu avant l'ajout de l'autorisation : il faut se reconnecter une fois
      return { error: / 40[13] /.test(e.message) ? "scope" : "twitch" };
    }
  }

  // titre et catégorie de la chaîne, tels que Twitch les affiche
  async channelInfo() {
    if (!this.user) return { error: "login" };
    try {
      const c = (await this.helix("GET", `channels?broadcaster_id=${this.user.id}`)).data?.[0];
      return c ? { title: c.title || "", game: c.game_name || "", tags: c.tags || [], login: this.user.login } : { error: "twitch" };
    } catch (e) { return { error: / 40[13] /.test(e.message) ? "scope" : "twitch" }; }
  }

  // change le titre et/ou la catégorie ; la catégorie est cherchée par son nom (exact, sinon le plus proche)
  async setChannel({ title, game, tags, description } = {}) {
    if (!this.user) return { error: "login" };
    const body = {};
    title = typeof title === "string" ? title.trim().slice(0, 140) : "";
    game = typeof game === "string" ? game.trim().slice(0, 100) : "";
    if (title) body.title = title;
    let found = "";
    try {
      if (game) {
        let g = (await this.helix("GET", `games?name=${encodeURIComponent(game)}`)).data?.[0];
        if (!g) g = (await this.helix("GET", `search/categories?first=1&query=${encodeURIComponent(game)}`)).data?.[0];
        if (!g) return { error: "game" };
        body.game_id = g.id; found = g.name;
      }
      // tags : 10 au plus, 25 caractères, lettres et chiffres seulement (règle de Twitch)
      if (Array.isArray(tags)) { const t = [...new Set(tags.map(x => String(x).replace(/[^\p{L}\p{N}]/gu, "").slice(0, 25)).filter(Boolean))].slice(0, 10); if (t.length) body.tags = t; }
      description = typeof description === "string" ? description.trim().slice(0, 300) : "";
      if (!Object.keys(body).length && !description) return { error: "empty" };
      if (Object.keys(body).length) await this.helix("PATCH", `channels?broadcaster_id=${this.user.id}`, body);
      let warn = "", bio = false;
      if (description) { try { await this.helix("PUT", `users?description=${encodeURIComponent(description)}`); bio = true; } catch (e) { warn = / 40[13] /.test(e.message) ? "description de chaîne non changée : reconnecte-toi une fois à Twitch" : "description de chaîne non changée"; } }
      return { ok: true, title: body.title || null, game: found || null, tags: body.tags || null, description: bio, warn };
    } catch (e) {
      // jeton obtenu avant l'ajout de l'autorisation : il faut se reconnecter une fois
      return { error: / 40[13] /.test(e.message) ? "scope" : "twitch" };
    }
  }

  // ----- planning Twitch : lives programmés, visibles sur la page de la chaîne -----
  async schedule() {
    if (!this.user) return { error: "login" };
    try {
      const r = await this.helix("GET", `schedule?broadcaster_id=${this.user.id}&first=25`);
      return { ok: true, segments: (r.data?.segments || []).map(s => ({ id: s.id, start: s.start_time, end: s.end_time, title: s.title || "", game: s.category?.name || "", recurring: !!s.is_recurring, canceled: !!s.canceled_until })) };
    } catch (e) { return / 404 /.test(e.message) ? { ok: true, segments: [] } : this.fail(e); }
  }

  // un live programmé ; hors affiliés et partenaires, Twitch n'accepte que les créneaux qui reviennent chaque semaine
  async addSegment({ start, minutes, title, game, recurring, timezone } = {}) {
    if (!this.user) return { error: "login" };
    const at = new Date(start);
    if (isNaN(at) || at < Date.now()) return { error: "date" };
    const body = { start_time: at.toISOString().replace(/\.\d{3}Z$/, "Z"), timezone: String(timezone || "Europe/Paris").slice(0, 60), duration: String(Math.max(30, Math.min(1380, Math.round(+minutes) || 120))), is_recurring: !!recurring };
    if (typeof title === "string" && title.trim()) body.title = title.trim().slice(0, 140);
    try {
      if (typeof game === "string" && game.trim()) {
        let g = (await this.helix("GET", `games?name=${encodeURIComponent(game.trim())}`)).data?.[0];
        if (!g) g = (await this.helix("GET", `search/categories?first=1&query=${encodeURIComponent(game.trim())}`)).data?.[0];
        if (g) body.category_id = g.id;
      }
      const seg = (await this.helix("POST", `schedule/segment?broadcaster_id=${this.user.id}`, body)).data?.segments?.[0];
      return seg ? { ok: true, id: seg.id } : { error: "twitch" };
    } catch (e) { return / 400 /.test(e.message) && !recurring ? { error: "affilie", detail: String(e.message).slice(0, 200) } : this.fail(e); }
  }

  async removeSegment({ id } = {}) {
    if (!this.user) return { error: "login" };
    if (!id) return { error: "id" };
    try { await this.helix("DELETE", `schedule/segment?broadcaster_id=${this.user.id}&id=${encodeURIComponent(String(id))}`); return { ok: true }; }
    catch (e) { return this.fail(e); }
  }

  async pollViewers() {
    if (!this.user) return;
    const run = this.run;
    try {
      const r = await this.helix("GET", `streams?user_login=${encodeURIComponent(this.cfg.channel.toLowerCase())}`);
      if (run !== this.run) return;
      this.live = !!r.data?.[0];
      this.viewers = r.data?.[0]?.viewer_count || 0;
      this.hub.stats.setViewers("twitch", this.viewers);
    } catch {}
  }
}

module.exports = Twitch;

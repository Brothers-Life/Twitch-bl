// Communauté : modération automatique du chat, journal du chat, tirages au sort, demandes de musique.
// Tout tourne dans le Hub : pas besoin qu'une fenêtre BL Studio soit ouverte (sauf pour jouer la musique demandée).
// La modération n'agit que sur Twitch (TikTok et YouTube sont en lecture seule) et jamais sur les modérateurs.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const LINK = /(?:https?:\/\/|www\.)[^\s]+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:(?:com|fr|net|org|tv|gg|io|xyz|ru|info|link|shop|live|app|dev|biz|site|online|store|top|club)\b(?:\/[^\s]*)?|(?:ly|me|co|be|uk|de|es|it|eu|cc|to)\/[^\s]+)/gi;
const YT_ID = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})/i;
const day = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const clamp = (v, lo, hi, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def; };
const hostOf = link => { try { return new URL(/^https?:\/\//i.test(link) ? link : "http://" + link).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };

class Community {
  constructor(hub, dataDir) {
    this.hub = hub;
    this.dir = path.join(dataDir, "chatlog");
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch {}
    this.buffer = [];
    this.db = null; this.openDb();
    this.offences = new Map();   // pseudo -> { n, at }
    this.recent = new Map();     // pseudo -> [{ t, text }]
    this.permits = new Map();    // pseudo -> échéance
    this.modLog = [];
    this.give = this.freshGiveaway();
    this.queue = []; this.current = null; this.nextId = 1; this.srCooldown = {};
    setInterval(() => this.flush(), 3000).unref?.();
    setInterval(() => this.prune(), 3600000).unref?.();
    this.prune();
  }

  get mod() { return this.hub.config.data.moderation; }
  get gcfg() { return this.hub.config.data.giveaway; }
  get rcfg() { return this.hub.config.data.requests; }
  get lcfg() { return this.hub.config.data.chatlog; }
  say(e, text) { this.hub.bot.reply(e, text); }

  // ---------- point d'entrée : chaque message du chat ; renvoie true si le message a été sanctionné ----------
  // pre : verdict déjà rendu par le Hub (modération faite avant la diffusion) ; absent, la modération se fait ici
  handle(e, pre) {
    if (e.type !== "chat" || e.platform === "bot") return false;
    let verdict = pre === undefined ? null : pre;
    if (pre === undefined) { try { verdict = this.moderate(e); } catch (err) { this.hub.log("modération", "erreur", err.message); } }
    this.record(e, verdict);
    if (verdict) return true;
    try { this.giveawayChat(e); this.requestChat(e); } catch (err) { this.hub.log("communauté", "erreur", err.message); }
    return false;
  }

  // ---------- modération ----------
  // raison du refus, ou "" si le message passe ; sans effet de bord (sert aussi au bouton « Tester un message »)
  check(text, user = "", now = Date.now()) {
    const m = this.mod, msg = String(text || ""), low = msg.toLowerCase();
    if (m.words.on) {
      const hit = (m.words.list || []).map(w => String(w).trim().toLowerCase()).filter(Boolean).find(w => new RegExp("(?<![\\p{L}\\p{N}])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\p{N}])", "u").test(low));
      if (hit) return "mot interdit";
    }
    if (m.links.on && !((this.permits.get(user.toLowerCase()) || 0) > now)) {
      const allow = (m.links.allow || []).map(a => String(a).trim().toLowerCase().replace(/^www\./, "")).filter(Boolean);
      for (const l of msg.match(LINK) || []) { const h = hostOf(l); if (h && !allow.some(a => h === a || h.endsWith("." + a))) return "les liens ne sont pas autorisés"; }
    }
    const letters = msg.replace(/[^\p{L}]/gu, "");
    if (m.caps.on && letters.length >= m.caps.min && letters.replace(/[^\p{Lu}]/gu, "").length / letters.length * 100 >= m.caps.percent) return "trop de majuscules";
    const compact = msg.replace(/\s/g, "");
    if (m.symbols.on && compact.length >= m.symbols.min && compact.replace(/[\p{L}\p{N}]/gu, "").length / compact.length * 100 >= m.symbols.percent) return "trop de symboles";
    if (m.length.on && msg.length > m.length.max) return "message trop long";
    const hist = (this.recent.get(user.toLowerCase()) || []).filter(h => now - h.t < 60000);
    if (m.repeat.on && hist.filter(h => now - h.t < m.repeat.window * 1000 && h.text === low).length >= m.repeat.max) return "message répété";
    if (m.flood.on && hist.filter(h => now - h.t < m.flood.window * 1000).length >= m.flood.max) return "trop de messages d'un coup";
    return "";
  }

  moderate(e) {
    const m = this.mod, now = Date.now(), key = String(e.user || "").toLowerCase();
    if (e.platform !== "twitch" || !m.enabled) return null;
    // !permit pseudo : un modérateur autorise un lien pendant une minute
    if (e.mod && /^!permit\s+@?(\w+)/i.test(e.message)) {
      const who = e.message.match(/^!permit\s+@?(\w+)/i)[1].toLowerCase();
      this.permits.set(who, now + clamp(m.links.permit, 10, 600, 60) * 1000);
      this.say(e, `@${who} tu peux poster un lien pendant ${clamp(m.links.permit, 10, 600, 60)} secondes`);
      return null;
    }
    if (e.mod || (m.exempt === "subs" && (e.sub || e.vip)) || (m.exempt === "vips" && e.vip)) return null;
    const reason = this.check(e.message, e.user, now);
    const hist = (this.recent.get(key) || []).filter(h => now - h.t < 60000);
    hist.push({ t: now, text: String(e.message || "").toLowerCase() }); this.recent.set(key, hist.slice(-20));
    if (this.recent.size > 3000) for (const k of this.recent.keys()) { this.recent.delete(k); if (this.recent.size <= 2500) break; }
    if (!reason) return null;
    const o = this.offences.get(key), fresh = !o || now - o.at > clamp(m.memory, 1, 1440, 30) * 60000;
    const n = fresh ? 1 : o.n + 1; this.offences.set(key, { n, at: now });
    if (this.offences.size > 3000) for (const k of this.offences.keys()) { this.offences.delete(k); if (this.offences.size <= 2500) break; }
    const steps = Array.isArray(m.steps) && m.steps.length ? m.steps : [0, 60, 600];
    const seconds = clamp(steps[Math.min(n, steps.length) - 1], 0, 1209600, 0);
    const action = seconds ? `exclu ${seconds} s` : "message supprimé";
    const entry = { t: now, user: e.user, reason, action, n, message: String(e.message || "").slice(0, 300), done: false };
    this.apply(e, seconds, reason).then(ok => { entry.done = ok; if (!ok) entry.action += " (Twitch a refusé : reconnecte-toi à Twitch)"; this.hub.broadcast({ kind: "mod", entry }); });
    this.modLog.unshift(entry); if (this.modLog.length > 200) this.modLog.pop();
    this.annTimes = (this.annTimes || []).filter(t => now - t < 60000); this.annUsers = this.annUsers || new Map();
    const quiet = this.annTimes.length >= 6 || now - (this.annUsers.get(key) || 0) < 60000;
    if (!quiet) { this.annTimes.push(now); this.annUsers.set(key, now); if (this.annUsers.size > 500) this.annUsers.clear(); }
    if (m.announce && m.message && !quiet) this.say(e, String(m.message).replace(/\{user\}/g, e.user).replace(/\{raison\}/g, reason).replace(/\{sanction\}/g, action).slice(0, 300));
    return entry;
  }

  async apply(e, seconds, reason) {
    const tw = this.hub.twitch;
    try {
      if (seconds && e.userId) await tw.timeout(e.userId, seconds, "BL Studio : " + reason);
      else if (e.msgId) await tw.deleteMessage(e.msgId);
      else return false;
      return true;
    } catch (err) { this.hub.log("modération", "erreur", String(err.message).slice(0, 160)); return false; }
  }

  // ---------- journal du chat ----------
  // base SQLite intégrée à Node (22.13 ou plus récent) : recherche indexée, écriture sûre si le PC plante.
  // Node plus ancien : on garde les fichiers jour par jour.
  openDb() {
    try {
      const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(path.join(this.dir, "chat.db"));
      db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; CREATE TABLE IF NOT EXISTS log (t INTEGER NOT NULL, p TEXT, u TEXT, m TEXT, x TEXT, ul TEXT, ml TEXT); CREATE INDEX IF NOT EXISTS log_t ON log (t); CREATE INDEX IF NOT EXISTS log_ul ON log (ul, t);");
      this.ins = db.prepare("INSERT INTO log (t, p, u, m, x, ul, ml) VALUES (?, ?, ?, ?, ?, ?, ?)");
      this.db = db;
      // anciens fichiers jour par jour : repris une fois dans la base, puis retirés
      for (const f of this.files()) {
        let rows = []; try { rows = fs.readFileSync(path.join(this.dir, f), "utf8").split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { continue; }
        this.write(rows); try { fs.unlinkSync(path.join(this.dir, f)); } catch {}
      }
    } catch (e) { this.db = null; }
  }
  write(rows) {
    if (!rows.length) return;
    this.db.exec("BEGIN");
    try { for (const r of rows) this.ins.run(+r.t || Date.now(), String(r.p || ""), String(r.u || ""), String(r.m || ""), r.x ? String(r.x) : null, String(r.u || "").toLowerCase(), String(r.m || "").toLowerCase()); this.db.exec("COMMIT"); }
    catch (e) { try { this.db.exec("ROLLBACK"); } catch {} throw e; }
  }
  record(e, verdict) {
    if (!this.lcfg.enabled || e.test) return;
    const d = day(); if (this.logDay !== d) { this.logDay = d; try { this.logBytes = this.db ? 0 : fs.statSync(path.join(this.dir, d + ".jsonl")).size; } catch { this.logBytes = 0; } }
    if (this.logBytes > 20e6) return;   // un raid de spam ne remplit pas le disque
    this.logBytes += 120 + String(e.message || "").length * 2;
    this.buffer.push(JSON.stringify({ t: e.ts || Date.now(), p: e.platform, u: e.user, m: String(e.message || "").slice(0, 500), ...(verdict ? { x: verdict.reason + " : " + verdict.action } : {}) }));
  }
  flush() {
    if (!this.buffer.length) return;
    if (this.db) { const rows = this.buffer.map(l => JSON.parse(l)); this.buffer = []; try { this.write(rows); } catch (e) { this.hub.log("journal", "erreur", String(e.message).slice(0, 120)); } return; }
    const lines = this.buffer.join("\n") + "\n"; this.buffer = [];
    fs.appendFile(path.join(this.dir, day() + ".jsonl"), lines, () => {});
  }
  files() { try { return fs.readdirSync(this.dir).filter(f => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort(); } catch { return []; } }
  prune() {
    const keep = clamp(this.lcfg.days, 1, 365, 30), limit = day(Date.now() - keep * 86400000) + ".jsonl";
    if (this.db) { try { this.db.prepare("DELETE FROM log WHERE t < ?").run(Date.now() - keep * 86400000); } catch {} }
    for (const f of this.files()) if (f < limit) { try { fs.unlinkSync(path.join(this.dir, f)); } catch {} }
  }
  clearLog() { this.buffer = []; if (this.db) { try { this.db.exec("DELETE FROM log"); } catch {} } for (const f of this.files()) { try { fs.unlinkSync(path.join(this.dir, f)); } catch {} } }
  search({ q = "", user = "", days = 7, only = "" } = {}) {
    this.flush();
    const text = String(q).toLowerCase().slice(0, 100), who = String(user).toLowerCase().replace(/^@/, "").slice(0, 60), out = [];
    if (this.db) {
      const n = clamp(days, 1, 365, 7), since = new Date(Date.now() - (n - 1) * 86400000); since.setHours(0, 0, 0, 0);
      const cond = ["t >= ?"], args = [since.getTime()];
      if (who) { cond.push("ul = ?"); args.push(who); }
      if (text) { cond.push("instr(ml, ?) > 0"); args.push(text); }
      if (only === "mod") cond.push("x IS NOT NULL");
      let rows = []; try { rows = this.db.prepare(`SELECT t, p, u, m, x FROM log WHERE ${cond.join(" AND ")} ORDER BY t DESC, rowid DESC LIMIT 300`).all(...args); } catch (e) { this.hub.log("journal", "erreur", String(e.message).slice(0, 120)); }
      return { results: rows.map(r => ({ t: r.t, p: r.p, u: r.u, m: r.m, ...(r.x ? { x: r.x } : {}) })), days: n, enabled: !!this.lcfg.enabled };
    }
    const list = this.files().slice(-clamp(days, 1, 365, 7)).reverse();
    for (const f of list) {
      let lines; try { lines = fs.readFileSync(path.join(this.dir, f), "utf8").split("\n"); } catch { continue; }
      for (let i = lines.length - 1; i >= 0 && out.length < 300; i--) {
        if (!lines[i]) continue;
        let r; try { r = JSON.parse(lines[i]); } catch { continue; }
        if (who && String(r.u || "").toLowerCase() !== who) continue;
        if (text && !String(r.m || "").toLowerCase().includes(text)) continue;
        if (only === "mod" && !r.x) continue;
        out.push(r);
      }
      if (out.length >= 300) break;
    }
    return { results: out, days: list.length, enabled: !!this.lcfg.enabled };
  }

  // ---------- tirages au sort ----------
  freshGiveaway() { return { open: false, title: "", entries: new Map(), winners: [], startedAt: 0 }; }
  giveawayView() {
    const g = this.give, list = [...g.entries.values()];
    return { open: g.open, title: g.title, startedAt: g.startedAt, count: list.length, tickets: list.reduce((a, x) => a + x.tickets, 0),
      entries: list.slice(-300).reverse().map(x => ({ user: x.user, platform: x.platform, tickets: x.tickets, sub: !!x.sub })), winners: g.winners };
  }
  giveawayChat(e) {
    const g = this.give, c = this.gcfg, msg = String(e.message || "").trim(), word = String(c.keyword || "!participer").toLowerCase();
    if (!g.open || !(msg.toLowerCase() === word || msg.toLowerCase().startsWith(word + " "))) return;
    if (c.subsOnly && !e.sub && !e.mod) return;
    const key = `${e.platform}:${String(e.user).toLowerCase()}`, cur = g.entries.get(key), max = clamp(c.maxTickets, 1, 100, 1), cost = clamp(c.cost, 0, 1e9, 0);
    const want = clamp(parseInt(msg.slice(word.length), 10) || 1, 1, max, 1), have = cur?.tickets || 0, add = Math.min(want, max - have);
    if (add <= 0) return;
    if (cost) {
      if (this.hub.bot.getPoints(e.platform, e.user) < cost * add) return this.say(e, `@${e.user} il te faut ${cost * add} ${this.hub.config.data.bot.pointsName}`);
      this.hub.bot.addPoints(e.platform, e.user, -cost * add);
    }
    g.entries.set(key, { user: e.user, platform: e.platform, tickets: have + add, sub: !!e.sub });
  }
  giveawayAction(b = {}) {
    const g = this.give, c = this.gcfg, fake = { platform: "twitch", user: "" };
    if (b.action === "open") {
      if (b.fresh !== false) this.give = this.freshGiveaway();
      const n = this.give; n.open = true; n.title = String(b.title || "").trim().slice(0, 80); n.startedAt = n.startedAt || Date.now();
      if (c.announce) this.say(fake, `Tirage au sort${n.title ? " : " + n.title : ""} ! Tape ${c.keyword} pour participer${c.cost ? ` (${c.cost} ${this.hub.config.data.bot.pointsName})` : ""}.`);
    } else if (b.action === "close") { g.open = false; if (c.announce) this.say(fake, `Les inscriptions au tirage sont closes : ${g.entries.size} participant(s).`); }
    else if (b.action === "draw" || b.action === "reroll") {
      const out = b.action === "reroll" && g.winners.length ? g.winners[g.winners.length - 1] : null; g.excluded = g.excluded || [];
      const n = b.action === "reroll" ? 1 : clamp(c.winners, 1, 20, 1), luck = clamp(c.subLuck, 1, 10, 1), drawn = [];
      for (let i = 0; i < n; i++) {
        const pool = [...g.entries.entries()].filter(([, x]) => ![...g.winners, ...g.excluded].some(w => w.user === x.user && w.platform === x.platform));
        const total = pool.reduce((a, [, x]) => a + x.tickets * (x.sub ? luck : 1), 0);
        if (!pool.length || total < 1) break;
        let r = crypto.randomInt(0, Math.round(total)), pick = pool[pool.length - 1][1];
        for (const [, x] of pool) { r -= x.tickets * (x.sub ? luck : 1); if (r < 0) { pick = x; break; } }
        const w = { user: pick.user, platform: pick.platform, at: Date.now() }; g.winners.push(w); drawn.push(w);
      }
      if (!drawn.length) return { ...this.giveawayView(), error: "vide" };
      if (out) { g.winners.splice(g.winners.indexOf(out), 1); g.excluded.push(out); }
      g.open = false;
      if (c.announce) this.say(fake, String(c.winText || "Bravo {user}, tu gagnes {lot} !").replace(/\{user\}/g, drawn.map(w => "@" + w.user).join(", ")).replace(/\{lot\}/g, g.title || "le tirage").slice(0, 400));
    } else if (b.action === "remove") { g.entries.delete(`${b.platform}:${String(b.user || "").toLowerCase()}`); }
    else if (b.action === "reset") this.give = this.freshGiveaway();
    return this.giveawayView();
  }

  // ---------- demandes de musique (liens YouTube) ----------
  requestsView() { return { enabled: !!this.rcfg.enabled, current: this.current, queue: this.queue }; }
  changed() { this.hub.broadcast({ kind: "requests", requests: this.requestsView() }); }
  async addRequest(link, user, platform) {
    const id = (String(link).match(YT_ID) || [])[1] || (/^[\w-]{11}$/.test(String(link).trim()) ? String(link).trim() : "");
    if (!id) return { error: "lien" };
    const c = this.rcfg;
    if (this.queue.length >= clamp(c.max, 1, 200, 30)) return { error: "pleine" };
    if (this.queue.some(x => x.vid === id) || this.current?.vid === id) return { error: "doublon" };
    let title = "";
    try {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent("https://www.youtube.com/watch?v=" + id)}`, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return { error: "introuvable" };
      title = String((await r.json()).title || "").slice(0, 120);
    } catch { return { error: "introuvable" }; }
    // la file a pu changer pendant l'attente réseau : on revérifie
    if (this.queue.length >= clamp(c.max, 1, 200, 30)) return { error: "pleine" };
    if (this.queue.some(x => x.vid === id) || this.current?.vid === id) return { error: "doublon" };
    const item = { id: this.nextId++, vid: id, title, user: String(user || "").slice(0, 40), platform: platform || "twitch" };
    if (this.current) this.queue.push(item); else this.current = item;
    this.changed();
    return { ok: true, item, position: this.current === item ? 0 : this.queue.length };
  }
  nextRequest() { this.current = this.queue.shift() || null; this.changed(); return this.requestsView(); }
  requestChat(e) {
    const c = this.rcfg, msg = String(e.message || "").trim(), [word] = msg.split(/\s+/), cmd = word.toLowerCase();
    if (!c.enabled || !["!sr", "!skip", "!file", "!chanson"].includes(cmd)) return;
    if (cmd === "!chanson") return this.say(e, this.current ? `En cours : ${this.current.title} (demandé par ${this.current.user})` : "Aucune musique demandée en cours.");
    if (cmd === "!file") return this.say(e, this.queue.length ? `File (${this.queue.length}) : ${this.queue.slice(0, 3).map((x, i) => `${i + 1}. ${x.title}`).join(" · ")}` : "La file est vide : tape !sr suivi d'un lien YouTube.");
    if (cmd === "!skip") { if (e.mod && this.current) { this.nextRequest(); this.say(e, "Musique passée."); } return; }
    if (c.subsOnly && !e.sub && !e.mod) return this.say(e, `@${e.user} les demandes sont réservées aux abonnés.`);
    const now = Date.now(), key = `${e.platform}:${String(e.user).toLowerCase()}`;
    if (now - (this.srCooldown[key] || 0) < 5000) return;
    this.srCooldown[key] = now;
    const mine = this.queue.filter(x => x.user === e.user && x.platform === e.platform).length;
    if (mine >= clamp(c.perUser, 1, 50, 2)) return this.say(e, `@${e.user} tu as déjà ${mine} demande(s) dans la file.`);
    const cost = clamp(c.cost, 0, 1e9, 0);
    if (cost && this.hub.bot.getPoints(e.platform, e.user) < cost) return this.say(e, `@${e.user} il te faut ${cost} ${this.hub.config.data.bot.pointsName}`);
    this.addRequest(msg.slice(word.length).trim(), e.user, e.platform).then(r => {
      if (r.ok) { if (cost) this.hub.bot.addPoints(e.platform, e.user, -cost); if (c.announce) this.say(e, `@${e.user} ajouté : ${r.item.title}${r.position ? ` (position ${r.position})` : ""}`); }
      else this.say(e, `@${e.user} ${{ lien: "donne un lien YouTube après !sr", pleine: "la file est pleine", doublon: "cette musique est déjà dans la file", introuvable: "vidéo introuvable ou non lisible ailleurs que sur YouTube" }[r.error]}`);
    });
  }
  requestsAction(b = {}) {
    if (b.action === "next") return this.nextRequest();
    if (b.action === "played" || b.action === "toolong" || b.action === "broken") {
      // la page qui joue signale la fin (ou un refus) du morceau en cours ; un identifiant périmé est ignoré
      if (!this.current || this.current.id !== b.id) return this.requestsView();
      if (b.action !== "played") this.say({ platform: this.current.platform, user: this.current.user }, `@${this.current.user} ${b.action === "toolong" ? "musique trop longue, elle est passée" : "cette vidéo ne se lit pas ici, elle est passée"}.`);
      return this.nextRequest();
    }
    if (b.action === "remove") { this.queue = this.queue.filter(x => x.id !== b.id); this.changed(); }
    else if (b.action === "clear") { this.queue = []; this.current = null; this.changed(); }
    else if (b.action === "top") { const i = this.queue.findIndex(x => x.id === b.id); if (i > 0) this.queue.unshift(this.queue.splice(i, 1)[0]); this.changed(); }
    return this.requestsView();
  }
}

Community.DEFAULTS = {
  moderation: { enabled: false, exempt: "mods", announce: true, message: "@{user} {raison} ({sanction})", memory: 30, steps: [0, 60, 600],
    links: { on: true, allow: ["twitch.tv", "clips.twitch.tv", "youtube.com", "youtu.be"], permit: 60 }, caps: { on: true, min: 15, percent: 75 }, symbols: { on: false, min: 15, percent: 60 },
    length: { on: false, max: 400 }, repeat: { on: true, max: 3, window: 30 }, flood: { on: true, max: 6, window: 10 }, words: { on: true, list: [] } },
  chatlog: { enabled: true, days: 30 },
  giveaway: { keyword: "!participer", cost: 0, maxTickets: 1, subLuck: 1, winners: 1, subsOnly: false, announce: true, winText: "Bravo {user}, tu gagnes {lot} !" },
  requests: { enabled: false, cost: 0, perUser: 2, max: 30, maxMinutes: 8, subsOnly: false, announce: true, volume: 50 },
};

module.exports = Community;

// BL Hub : centralise Twitch, TikTok, YouTube et les dons, puis alimente les overlays OBS
// (alertes, chat unifié, mini-jeux, derniers soutiens) et le dashboard (http://localhost:3939).
const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn, execFile } = require("child_process");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");
const { load } = require("./lib/store");
const Twitch = require("./lib/twitch");
const TikTok = require("./lib/tiktok");
const YouTube = require("./lib/youtube");
const StreamElements = require("./lib/streamelements");
const Stats = require("./lib/stats");
const Bot = require("./lib/bot");
const Updater = require("./lib/updater");
const Media = require("./lib/media");
const Notify = require("./lib/notify");

// ---------- Journal : tout ce que le Hub affiche (et les erreurs) part dans BL Studio et dans hub/data/journal.txt ----------
const LOGS = [];
const LOG_FILE = path.join(__dirname, "data", "journal.txt");
function addLog(source, level, text) {
  const e = { t: Date.now(), source, level, text: String(text).slice(0, 4000) };
  LOGS.push(e);
  if (LOGS.length > 600) LOGS.shift();
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 2 * 1048576) fs.renameSync(LOG_FILE, LOG_FILE + ".ancien");
    fs.appendFileSync(LOG_FILE, `${new Date(e.t).toLocaleString("fr-FR")} [${source}] ${level === "info" ? "" : level.toUpperCase() + " "}${e.text}\n`);
  } catch {}
  if (globalThis.blHubInstance) globalThis.blHubInstance.broadcast({ kind: "log", log: e });
}
// la source est déduite du début du message (« TikTok … », « Mise à jour : … »)
const guessSource = t => /^tiktok/i.test(t) ? "tiktok" : /^twitch/i.test(t) ? "twitch" : /^youtube/i.test(t) ? "youtube" : /^streamelements|^dons?\b/i.test(t) ? "dons"
  : /^mise à jour/i.test(t) ? "maj" : /^plugin|^dock|^musique/i.test(t) ? "systeme" : "hub";
const rawConsole = { log: console.log.bind(console), warn: console.warn.bind(console), error: console.error.bind(console) };
for (const lvl of ["log", "warn", "error"]) {
  console[lvl] = (...args) => {
    rawConsole[lvl](...args);
    const text = args.map(a => a instanceof Error ? (a.stack || a.message) : typeof a === "object" ? JSON.stringify(a) : String(a)).join(" ");
    addLog(guessSource(text), lvl === "log" ? "info" : lvl === "warn" ? "avert" : "erreur", text);
  };
}
process.on("unhandledRejection", e => console.error("Erreur non gérée :", e));
process.on("uncaughtException", e => console.error("Erreur inattendue :", e));
const Games = require("./lib/games");

const PORT = 3939;
const ROOT = path.join(__dirname, "..");          // dossier BL Studio (overlays, logo, thèmes)
const PUBLIC = path.join(__dirname, "public");
const REDIRECT = `http://localhost:${PORT}/twitch/callback`;

const DEFAULT_CONFIG = {
  // identité de la chaîne : utilisée par l'onglet Identité de BL Studio pour personnaliser textes et widgets
  brand: { name: "Ma chaîne", tagline: "Lives & best-of", server: "", character: "", job: "", city: "",
           socials: { twitch: "", tiktok: "", youtube: "", discord: "", instagram: "", x: "" } },
  // appli Twitch de BL Studio (identifiant public, redirection http://localhost:3939/twitch/callback) : rien à créer
  twitch: { channel: "", clientId: "zzli7imha4fcvwbi0k9igiglbkeaw3", token: "" },
  // infos du live : titre TikTok à copier et préréglages { id, name, title, gameId, gameName, tags, language, ttTitle, ttDesc }
  liveInfo: { tiktok: { title: "", desc: "", tags: "" }, presets: [] },
  // annonce de début de live (webhooks Discord, un par ligne) ; {name} {platform} {title} {game} {url}
  notify: { enabled: true, urls: "", mention: "", platforms: { twitch: true, tiktok: true }, last: {},
    message: "🔴 {name} est en live sur {platform} ! {title}\n{url}" },
  // mises à jour : releases GitHub du dépôt, installées automatiquement hors live
  updates: { auto: true, repo: "Brothers-Life/Twitch-bl" },
  // musique en cours : source auto (applis de musique d'abord) ou une appli précise (spotify, deezer, youtube, apple, tidal, browser…)
  music: { source: "auto", showPaused: false },
  // compteurs affichés par le widget « compteur » (morts, victoires, défis…)
  counters: { morts: { label: "Morts", value: 0 } },
  // soundboard : pads (fichiers du dossier sons/), jouables depuis BL Studio, le Stream Deck et le chat (!son nom)
  soundboard: { pads: [], chat: false, cost: 100, volume: 0.8 },
  // clé des raccourcis Stream Deck (générée au premier démarrage)
  actionsKey: "",
  // si le dock BL Studio est fermé dans OBS, BL Studio se rouvre dans une fenêtre (les gens perdent le dock)
  ui: { reopen: true },
  tiktok: { username: "" },
  youtube: { channel: "" },
  streamelements: { jwt: "" },
  alerts: {
    enabled: true, duration: 6, sound: true, volume: 0.6, tts: false,
    types: {
      follow:    { on: true,  min: 0, text: "{user} suit la chaîne !" },
      sub:       { on: true,  min: 0, text: "{user} s'abonne !" },
      giftsub:   { on: true,  min: 0, text: "{user} offre {amount} abonnement(s) !" },
      bits:      { on: true,  min: 1, text: "{user} envoie {amount} bits !" },
      raid:      { on: true,  min: 1, text: "Raid de {user} avec {amount} spectateurs !" },
      gift:      { on: true,  min: 1, text: "{user} envoie {amount}× {gift} !" },
      share:     { on: false, min: 0, text: "{user} partage le live !" },
      superchat: { on: true,  min: 0, text: "{user} : Super Chat de {amountText} !" },
      member:    { on: true,  min: 0, text: "{user} devient membre !" },
      donation:  { on: true,  min: 1, text: "{user} fait un don de {amount} {currency} !" },
    },
  },
  bot: {
    enabled: true, name: "BL Bot", pointsName: "points",
    rewards: { chat: 5, follow: 50, share: 20, sub: 500, perBit: 1, perDiamond: 2, perEuro: 100 },
    commands: [
      { cmd: "!discord", response: "Rejoins le Discord : discord.gg/ton-serveur", enabled: false, cooldown: 15 },
      { cmd: "!serveur", response: "On joue sur notre serveur RP, viens nous rejoindre !", enabled: true, cooldown: 15 },
      { cmd: "!uptime", response: "Le live dure depuis {uptime}", enabled: true, cooldown: 10 },
      { cmd: "!musique", response: "En ce moment : {musique}", enabled: true, cooldown: 10 },
      { cmd: "!reseaux", response: "Twitch / TikTok / YouTube : ton_pseudo", enabled: true, cooldown: 15 },
      { cmd: "!perso", response: "Présente ton personnage dans l'onglet Identité de BL Studio", enabled: true, cooldown: 15 },
    ],
    timers: [
      { message: "Pense à follow pour ne rater aucun live !", minutes: 15, enabled: true },
      { message: "Gagne des points en discutant et tente ta chance avec !roulette <mise>", minutes: 25, enabled: true },
    ],
  },
  games: {
    name: "BL Bot", roulette: true, wheelGift: "",
    durations: { quiz: 30, course: 30, sondage: 60, devine: 120 },
    rewards: { quiz: 100, course: 200, devine: 150 },
    wheel: ["Accent marseillais 5 min", "Conduite sans GPS", "Je paye une tournée", "Pas de voiture 10 min", "Je danse en ville",
            "Je change de tenue", "Je parle en chuchotant", "Vente flash au concess", "Rien du tout 😅", "Je chante à la radio"],
    quiz: [
      { q: "Dans quelle ville fictive se passe GTA V ?", a: "los santos" },
      { q: "Cite un des 3 personnages principaux de GTA V", a: "michael|franklin|trevor" },
      { q: "Comment s'appelle le comté au nord de Los Santos ?", a: "blaine" },
      { q: "Quelle est la plus haute montagne de GTA V ?", a: "chiliad" },
      { q: "Que veut dire RP ?", a: "roleplay|role play|jeu de role" },
      { q: "Quel numéro on appelle pour la police aux USA ?", a: "911" },
      { q: "Quel studio a créé GTA ?", a: "rockstar" },
      { q: "En quelle année est sorti GTA V ?", a: "2013" },
      { q: "Comment s'appelle la police de Los Santos ?", a: "lspd" },
      { q: "Quel service soigne les blessés en RP ?", a: "ems|ambulance|hopital|medecin" },
      { q: "Combien de joueurs dans une équipe de foot ?", a: "11|onze" },
      { q: "Quelle ville de GTA est inspirée de Miami ?", a: "vice city" },
      { q: "Qui développe FiveM ?", a: "cfx" },
      { q: "Comment s'appelle l'aéroport de Los Santos ?", a: "lsia|los santos international" },
    ],
  },
};

class Hub {
  constructor() {
    this.config = load("config.json", DEFAULT_CONFIG);
    this.clients = new Set();
    this.stats = new Stats(this, load("stats.json", {}));
    this.bot = new Bot(this, load("points.json", {}));
    this.games = new Games(this);
    this.games.wheels();
    this.notify = new Notify(this);
    this.twitch = new Twitch(this);
    this.tiktok = new TikTok(this);
    this.youtube = new YouTube(this);
    this.se = new StreamElements(this);
    this.updater = new Updater(this, ROOT);
    this.media = new Media(this);
    this.recentChat = [];
    this.nextId = 1;
  }

  broadcast(msg) {
    const data = JSON.stringify(msg);
    for (const c of this.clients) if (c.readyState === 1) c.send(data);
  }

  status() {
    return { twitch: this.twitch.status, tiktok: this.tiktok.status, youtube: this.youtube.status, streamelements: this.se.status };
  }

  // chaque changement de statut (connexion, déconnexion, erreur) est noté dans le journal
  broadcastStatus() {
    const st = this.status();
    this.lastStatus = this.lastStatus || {};
    for (const [k, v] of Object.entries(st)) {
      const sig = JSON.stringify(v);
      if (this.lastStatus[k] !== sig) {
        this.lastStatus[k] = sig;
        const state = v.live || v.state || [v.chat && `chat ${v.chat}`, v.events && `alertes ${v.events}`].filter(Boolean).join(", ");
        const lvl = /error|erreur/i.test(sig) ? "erreur" : "info";
        addLog(k === "streamelements" ? "dons" : k, lvl, `${state}${v.detail ? " — " + v.detail : ""}`);
      }
    }
    this.broadcast({ kind: "status", status: st });
  }
  log(source, level, text) { addLog(source, level, text); }

  // point d'entrée de tous les événements, quelle que soit la plateforme
  // test : affiché (alerte, chat, soutiens) mais pas compté dans les stats ni les points, et ignoré par le bot
  emit(e, { silent = false, test = false } = {}) {
    e.id = this.nextId++;
    e.ts = Date.now();
    if (test) e.test = true;
    if (!silent && !test) {
      this.stats.record(e);
      this.bot.reward(e);
    }
    if (e.type === "chat") {
      this.recentChat.push(e);
      if (this.recentChat.length > 200) this.recentChat.shift();
    }
    this.broadcast({ kind: "event", event: e });
    if (!silent) this.alert(e);
    if (!silent && !test) {
      this.bot.handle(e);
      this.games.handle(e);
    }
  }

  alert(e) {
    const a = this.config.data.alerts;
    const t = a.types[e.type];
    if (!a.enabled || !t || !t.on) return;
    const value = e.type === "gift" ? e.value : e.amount;
    if (t.min && (value || 0) < t.min) return;
    const text = t.text.replace(/\{(\w+)\}/g, (_, k) => (e[k] ?? ""));
    // chaque type peut avoir son son, son image, son animation et sa durée
    this.broadcast({ kind: "alert", alert: { ...e, text, duration: t.duration || a.duration, sound: a.sound && t.sound !== "aucun", soundFile: t.sound && t.sound !== "aucun" ? t.sound : "",
      image: t.image || "", anim: t.anim || "", volume: a.volume, tts: a.tts } });
  }

  publicConfig() {
    const c = JSON.parse(JSON.stringify(this.config.data));
    c.twitch.hasToken = !!c.twitch.token; c.twitch.token = "";
    c.streamelements.hasJwt = !!c.streamelements.jwt; c.streamelements.jwt = "";
    c.notify.hasUrls = this.notify.urls().length; c.notify.urls = "";
    c.twitch.redirect = REDIRECT;
    c.twitch.login = this.twitch.user?.login || "";
    return c;
  }

  state() {
    return { config: this.publicConfig(), status: this.status(), stats: this.stats.snapshot(),
      leaderboard: this.bot.leaderboard(20), game: this.games.view(), chat: this.recentChat.slice(-100), update: this.updater.state,
      music: this.media.view(), musicSessions: this.media.sessions, musicAvailable: this.media.available };
  }

  restart(section) {
    const map = { twitch: this.twitch, tiktok: this.tiktok, youtube: this.youtube, streamelements: this.se };
    if (map[section]) map[section].start();
  }

  startAll() { for (const s of ["twitch", "tiktok", "youtube", "streamelements"]) this.restart(s); }
}

const hub = new Hub();
globalThis.blHubInstance = hub;

// ---------- HTTP ----------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".png": "image/png",
  ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webm": "video/webm", ".json": "application/json", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg",
  ".gif": "image/gif", ".webp": "image/webp", ".jpeg": "image/jpeg" };

function sendFile(res, file, range) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("Introuvable"); }
    const type = TYPES[path.extname(file)] || "application/octet-stream";
    // requêtes partielles : nécessaires pour que les vidéos (aperçus de stingers) puissent boucler et être parcourues
    const m = /^bytes=(\d*)-(\d*)$/.exec(range || "");
    if (m && (m[1] || m[2])) {
      const start = m[1] ? +m[1] : Math.max(0, buf.length - +m[2]);
      const end = m[1] && m[2] ? Math.min(+m[2], buf.length - 1) : buf.length - 1;
      if (start > end) { res.writeHead(416, { "Content-Range": `bytes */${buf.length}` }); return res.end(); }
      res.writeHead(206, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${buf.length}`, "Cache-Control": "no-cache" });
      return res.end(buf.subarray(start, end + 1));
    }
    res.writeHead(200, { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "no-cache" });
    res.end(buf);
  });
}

function safeJoin(base, rel) {
  const p = path.normalize(path.join(base, decodeURIComponent(rel)));
  if (!p.startsWith(base)) return null;
  // le dossier du Hub (jetons dans data/config.json) n'est jamais servi, sauf public/
  if ((p === __dirname || p.startsWith(__dirname + path.sep)) && !p.startsWith(PUBLIC + path.sep)) return null;
  return p;
}

function readBody(req) {
  return new Promise(resolve => {
    let s = "";
    req.on("data", c => (s += c));
    req.on("end", () => { try { resolve(JSON.parse(s || "{}")); } catch { resolve({}); } });
  });
}

const json = (res, obj, code = 200) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };

const TEST_EVENTS = {
  follow: { platform: "twitch", user: "Viewer_Test" },
  sub: { platform: "twitch", user: "Abonné_Test", tier: "1000", months: 3 },
  giftsub: { platform: "twitch", user: "Généreux_Test", amount: 5 },
  bits: { platform: "twitch", user: "Bits_Test", amount: 500, message: "Gros live !" },
  raid: { platform: "twitch", user: "Streamer_Test", amount: 42 },
  gift: { platform: "tiktok", user: "TikToker_Test", gift: "Rose", amount: 10, value: 10 },
  share: { platform: "tiktok", user: "Partage_Test" },
  superchat: { platform: "youtube", user: "YouTubeur_Test", amount: 5, amountText: "5,00 €", message: "Force à toi !" },
  member: { platform: "youtube", user: "Membre_Test" },
  donation: { platform: "streamelements", user: "Donateur_Test", amount: 10, currency: "EUR", message: "Merci pour le live !" },
  chat: { platform: "tiktok", user: "Test", message: "Salut le live !" },
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname;

  // raccourcis Stream Deck : http://127.0.0.1:3939/action/<nom>?k=<clé>&… (bouton « Site web », requête en arrière-plan)
  if (p.startsWith("/action/")) return runAction(p.slice(8), url.searchParams, res);

  // le configurateur (dock OBS en file://) peut seulement demander un stinger perso
  if (p === "/api/stinger" && (req.headers.origin === "null" || req.headers.origin?.startsWith("file://"))) {
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-BL");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  }

  if (req.method === "GET") {
    if (p === "/" || p === "/dashboard" || p === "/studio") return sendFile(res, path.join(PUBLIC, "app.html"));
    if (p === "/classic") return sendFile(res, path.join(PUBLIC, "dashboard.html"));
    if (p === "/api/obs/auth") {
      // mot de passe obs-websocket lu dans la config locale d'OBS ; en-tête maison exigé (illisible depuis un autre site)
      if (req.headers["x-bl"] !== "1") return json(res, { error: "refusé" }, 403);
      try {
        const c = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, "obs-studio", "plugin_config", "obs-websocket", "config.json"), "utf8"));
        return json(res, { enabled: !!c.server_enabled, port: c.server_port || 4455, password: c.auth_required ? c.server_password : "" });
      } catch { return json(res, { enabled: false }); }
    }
    if (p === "/twitch/callback") return sendFile(res, path.join(PUBLIC, "twitch-callback.html"));
    if (p === "/api/state") return json(res, hub.state());
    if (p === "/api/logs") return json(res, { logs: LOGS, file: LOG_FILE });
    // motifs des volets d'OBS (aperçus dans l'onglet Transitions)
    if (p === "/api/luma" || p.startsWith("/api/luma/")) {
      const dir = [path.join(process.env.ProgramFiles || "C:\\Program Files", "obs-studio", "core", "obs-transitions", "data", "luma_wipes"),
        path.join(process.env.ProgramFiles || "C:\\Program Files", "obs-studio", "data", "obs-plugins", "obs-transitions", "luma_wipes")].find(d => fs.existsSync(d));
      if (!dir) return json(res, { files: [] });
      if (p === "/api/luma") return json(res, { files: fs.readdirSync(dir).filter(f => f.endsWith(".png")) });
      const f = decodeURIComponent(p.slice(10));
      if (!/^[\w-]+\.png$/.test(f)) return json(res, {}, 400);
      return sendFile(res, path.join(dir, f));
    }
    if (p === "/api/library") return json(res, library());
    if (p === "/api/actions/key") {
      if (req.headers["x-bl"] !== "1") return json(res, {}, 403);
      return json(res, { key: hub.config.data.actionsKey });
    }
    if (p === "/api/music/cover") {
      const m = /^data:([\w/+.-]+);base64,(.+)$/.exec(hub.media.coverData(url.searchParams.get("id")) || "");
      if (!m) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": m[1], "Cache-Control": "max-age=86400" });
      return res.end(Buffer.from(m[2], "base64"));
    }
    // pilote automatique de BL Studio : le jeu (processus dont le nom contient « name ») est-il lancé ?
    if (p === "/api/process") {
      const name = String(url.searchParams.get("name") || "").toLowerCase();
      if (!/^[\w .-]{2,40}$/.test(name)) return json(res, { error: "nom invalide" }, 400);
      return execFile("tasklist", ["/FO", "CSV", "/NH"], { windowsHide: true, maxBuffer: 4 << 20 }, (err, out) => {
        const procs = err ? [] : out.split(/\r?\n/).map(l => (l.match(/^"([^"]+)"/) || [])[1]).filter(Boolean);
        const hit = procs.find(n => n.toLowerCase().includes(name));
        json(res, { running: !!hit, process: hit || "" });
      });
    }
    if (p === "/api/paths") {
      // dossier d'installation (les sources OBS pointent vers file:///<dossier>/widget.html…)
      const root = ROOT.split(path.sep).join("/");
      return json(res, { root, fileBase: "file:///" + root + "/" });
    }
    if (p === "/api/twitch/channel") {
      try { return json(res, { ok: true, info: await hub.twitch.channelInfo() }); }
      catch (e) { return json(res, { ok: false, error: e.message, connected: !!hub.twitch.user }); }
    }
    if (p === "/api/twitch/categories") {
      try { return json(res, { ok: true, games: await hub.twitch.searchCategories(String(url.searchParams.get("q") || "").slice(0, 80)) }); }
      catch (e) { return json(res, { ok: false, games: [], error: e.message }); }
    }
    if (p === "/api/twitch/auth") {
      if (!hub.config.data.twitch.clientId) return json(res, { error: "Client ID manquant" }, 400);
      res.writeHead(302, { Location: hub.twitch.authUrl(REDIRECT) }); return res.end();
    }
    if (p.startsWith("/public/")) { const f = safeJoin(PUBLIC, p.slice(8)); return f ? sendFile(res, f) : json(res, {}, 403); }
    const f = safeJoin(ROOT, p.slice(1));            // overlays et fichiers du dossier BL Studio
    return f ? sendFile(res, f, req.headers.range) : json(res, {}, 403);
  }

  if (req.method === "POST") {
    // en-tête maison obligatoire : une page web externe ne peut pas l'envoyer sans autorisation CORS
    if (req.headers["x-bl"] !== "1") return json(res, { error: "refusé" }, 403);
    const body = await readBody(req);
    if (p === "/api/config") {
      // { section: "tiktok", data: {...} } — les tableaux sont remplacés, les objets fusionnés
      const sec = body.section;
      if (!(sec in hub.config.data)) return json(res, { error: "section inconnue" }, 400);
      const data = { ...body.data };
      if (sec === "twitch" && !data.token) delete data.token;
      if (sec === "streamelements" && !data.jwt) delete data.jwt;
      if (sec === "notify") { if (data.clearUrls) data.urls = ""; else if (!String(data.urls || "").trim()) delete data.urls; delete data.clearUrls; delete data.last; }
      for (const k of ["hasToken", "hasJwt", "hasUrls", "redirect", "login"]) delete data[k];
      hub.config.data[sec] = { ...hub.config.data[sec], ...data };
      hub.config.flush();
      hub.restart(sec);
      return json(res, { ok: true, state: hub.state() });
    }
    if (p === "/api/twitch/token") {
      hub.config.data.twitch.token = body.token || "";
      hub.config.flush();
      await hub.twitch.start();
      return json(res, { ok: true, login: hub.twitch.user?.login || "" });
    }
    if (p === "/api/twitch/channel") return json(res, await applyChannel(body));
    if (p === "/api/notify/test") return json(res, await hub.notify.send(body.platform === "tiktok" ? "tiktok" : "twitch", { test: true }));
    if (p === "/api/twitch/logout") { hub.config.data.twitch.token = ""; hub.config.flush(); hub.twitch.start(); return json(res, { ok: true }); }
    if (p === "/api/reconnect") { hub.restart(body.section); return json(res, { ok: true }); }
    if (p === "/api/test") {
      if (body.type === "chat") {
        const platform = ["twitch", "tiktok", "youtube"].includes(body.platform) ? body.platform : "twitch";
        const users = { twitch: ["Lucas_RP", "NinaGaming", "Le_Flic_42"], tiktok: ["sarah.tkt", "momo_officiel"], youtube: ["Kevin Dupont", "Clara Live"] };
        const lines = ["Salut tout le monde !", "Trop bien ce live 🔥", "GG c'était propre", "On veut la suite !", "Premier ici 😎", "Message de test, tout fonctionne !"];
        const user = body.user || users[platform][Math.floor(Math.random() * users[platform].length)];
        hub.emit({ type: "chat", platform, user, message: body.message || lines[Math.floor(Math.random() * lines.length)] }, { test: true });
        return json(res, { ok: true });
      }
      const base = TEST_EVENTS[body.type];
      if (!base) return json(res, { error: "type inconnu" }, 400);
      hub.emit({ type: body.type, ...base, ...(body.data || {}) }, { test: true });
      return json(res, { ok: true });
    }
    if (p === "/api/say") {
      const sent = hub.twitch.say(body.text || "");
      hub.emit({ type: "chat", platform: "bot", user: hub.twitch.user?.login || "Toi", message: body.text, replyTo: "twitch", sent }, { silent: true });
      return json(res, { ok: true, sent });
    }
    if (p === "/api/game") {
      if (body.action === "stop") hub.games.stop(); else hub.games.start(body.action, body.options || {});
      return json(res, { ok: true });
    }
    if (p === "/api/points") {
      if (body.action === "reset") { hub.bot.points.data = {}; hub.bot.points.flush(); }
      if (body.action === "add") hub.bot.addPoints(body.platform, body.user, +body.amount || 0);
      return json(res, { ok: true, leaderboard: hub.bot.leaderboard(20) });
    }
    if (p === "/api/stats/reset") { hub.stats.reset(); return json(res, { ok: true }); }
    if (p === "/api/stinger") return makeStinger(body, res);
    if (p === "/api/update/check") return json(res, await hub.updater.check());
    if (p === "/api/music") return json(res, { ok: hub.media.command(body.cmd) });
    if (p === "/api/library/upload") return json(res, saveUpload(body));
    if (p === "/api/library/delete") {
      const dir = LIB[body.kind]?.dir, f = path.basename(String(body.file || ""));
      if (dir && f && fs.existsSync(path.join(dir, f))) fs.unlinkSync(path.join(dir, f));
      return json(res, library());
    }
    if (p === "/api/sound/play") return json(res, { ok: playSound(body.file, body.volume) });
    if (p === "/api/actions/regenerate") {
      hub.config.data.actionsKey = crypto.randomBytes(12).toString("hex"); hub.config.flush();
      return json(res, { key: hub.config.data.actionsKey });
    }
    if (p === "/api/counter") {
      const c = hub.config.data.counters;
      const id = String(body.id || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24);
      if (!id) return json(res, { error: "compteur invalide" }, 400);
      if (body.remove) delete c[id];
      else {
        c[id] = c[id] || { label: body.label || id, value: 0 };
        if (body.label) c[id].label = String(body.label).slice(0, 40);
        if (typeof body.set === "number") c[id].value = body.set;
        if (typeof body.delta === "number") c[id].value += body.delta;
      }
      hub.config.save();
      hub.broadcast({ kind: "counters", counters: c });
      return json(res, { ok: true, counters: c });
    }
    if (p === "/api/update/install") { hub.updater.install(); return json(res, { ok: true }); }
    if (p === "/api/logo") {
      // logo envoyé depuis BL Studio (data URL PNG/JPEG/WebP) → logo.png, utilisé par tous les widgets
      const m = String(body.dataUrl || "").match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!m) return json(res, { error: "image invalide" }, 400);
      const buf = Buffer.from(m[2], "base64");
      if (buf.length > 8 * 1024 * 1024) return json(res, { error: "image trop lourde (8 Mo max)" }, 400);
      const dest = path.join(ROOT, "logo.png"), backup = path.join(ROOT, "logo-original.png");
      if (!fs.existsSync(backup) && fs.existsSync(dest)) fs.copyFileSync(dest, backup);
      fs.writeFileSync(dest, buf);
      return json(res, { ok: true });
    }
    return json(res, { error: "route inconnue" }, 404);
  }
  res.writeHead(405); res.end();
});

// ---------- Bibliothèque : sons (sons/) et images (medias/) ajoutés depuis BL Studio ----------
const LIB = {
  son: { dir: path.join(ROOT, "sons"), types: { "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/wave": ".wav", "audio/ogg": ".ogg", "audio/webm": ".webm" } },
  image: { dir: path.join(ROOT, "medias"), types: { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp" } },
};
for (const l of Object.values(LIB)) fs.mkdirSync(l.dir, { recursive: true });
function library() {
  const list = dir => fs.readdirSync(dir).filter(f => !f.startsWith(".")).map(f => ({ file: f, name: f.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "), size: fs.statSync(path.join(dir, f)).size }));
  return { sounds: list(LIB.son.dir), images: list(LIB.image.dir), soundboard: hub.config.data.soundboard };
}
function saveUpload(body) {
  const lib = LIB[body.kind];
  const m = /^data:([\w/+.-]+);base64,(.+)$/s.exec(String(body.dataUrl || ""));
  if (!lib || !m || !lib.types[m[1]]) return { error: "format non pris en charge" };
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 15 * 1024 * 1024) return { error: "fichier trop lourd (15 Mo maximum)" };
  const base = String(body.name || "fichier").toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "fichier";
  let file = base + lib.types[m[1]], n = 2;
  while (fs.existsSync(path.join(lib.dir, file))) file = `${base}-${n++}${lib.types[m[1]]}`;
  fs.writeFileSync(path.join(lib.dir, file), buf);
  return { ok: true, file, ...library() };
}
// joue un son sur le stream : diffusé au lecteur « Hub · Sons » (sons.html) présent dans OBS
function playSound(file, volume) {
  const f = path.basename(String(file || ""));
  if (!f || !fs.existsSync(path.join(LIB.son.dir, f))) return false;
  const pad = hub.config.data.soundboard.pads.find(x => x.file === f);
  const v = Math.max(0, Math.min(1, volume ?? pad?.volume ?? hub.config.data.soundboard.volume ?? 0.8));
  hub.broadcast({ kind: "sound", file: f, volume: v });
  return true;
}
hub.playSound = playSound;

// ---------- Actions Stream Deck ----------
// actions du Hub exécutées ici ; actions OBS relayées à BL Studio (dock OBS) qui pilote OBS
// infos du live : envoi à Twitch (+ titre TikTok mémorisé si le préréglage en a un), noté dans le journal
async function applyChannel(p) {
  try {
    const info = await hub.twitch.setChannel(p);
    if (p.ttTitle !== undefined) { hub.config.data.liveInfo.tiktok = { title: p.ttTitle || "", desc: p.ttDesc || "", tags: p.ttTags || "" }; hub.config.save(); }
    hub.log("twitch", "info", `Infos du live mises à jour${p.name ? ` (préréglage « ${p.name} »)` : ""} : « ${info.title} » · ${info.gameName || "sans catégorie"}`);
    hub.broadcast({ kind: "liveinfo", info, tiktok: hub.config.data.liveInfo.tiktok });
    return { ok: true, info };
  } catch (e) {
    hub.log("twitch", "erreur", `Infos du live non appliquées : ${e.message}`);
    return { ok: false, error: e.message };
  }
}

const OBS_ACTIONS = new Set(["scene", "golive", "stoplive", "mute", "unmute", "togglemute", "transition", "source", "record", "replay"]);
function runAction(name, q, res) {
  const key = hub.config.data.actionsKey;
  const given = Buffer.from(String(q.get("k") || "")), want = Buffer.from(key);
  if (!key || given.length !== want.length || !crypto.timingSafeEqual(given, want)) return json(res, { error: "clé invalide" }, 403);
  const c = hub.config.data.counters;
  switch (name) {
    case "counter": {
      const id = String(q.get("id") || "").toLowerCase();
      if (!c[id]) return json(res, { error: "compteur inconnu" }, 404);
      if (q.has("set")) c[id].value = parseInt(q.get("set"), 10) || 0; else c[id].value += parseInt(q.get("d") || "1", 10);
      hub.config.save(); hub.broadcast({ kind: "counters", counters: c });
      return json(res, { ok: true, value: c[id].value });
    }
    case "sound": return json(res, { ok: playSound(q.get("file"), q.has("volume") ? parseFloat(q.get("volume")) : undefined) });
    case "music": return json(res, { ok: hub.media.command(q.get("cmd") || "toggle") });
    case "test": {
      const base = TEST_EVENTS[q.get("type") || "follow"];
      if (!base) return json(res, { error: "type inconnu" }, 400);
      hub.emit({ type: q.get("type") || "follow", ...base }, { test: true }); return json(res, { ok: true });
    }
    case "say": return json(res, { ok: hub.twitch.say(String(q.get("text") || "").slice(0, 400)) });
    case "wheel": hub.games.start("roue", { wheel: q.get("id") || "" }); return json(res, { ok: true });
    case "dice": hub.games.start("des", { count: +q.get("n") || 1, faces: +q.get("faces") || 6 }); return json(res, { ok: true });
    case "preset": {
      const pr = hub.config.data.liveInfo.presets.find(x => x.id === q.get("id"));
      if (!pr) return json(res, { error: "préréglage inconnu" }, 404);
      return applyChannel(pr).then(r => json(res, r));
    }
    default: {
      if (!OBS_ACTIONS.has(name)) return json(res, { error: "action inconnue" }, 404);
      // une seule appli exécute l'action : le dock OBS de préférence, sinon la dernière ouverte
      const studios = [...hub.clients].filter(ws => ws.readyState === 1 && ws.studio);
      const target = studios.sort((a, b) => (b.studio.obs - a.studio.obs) || (b.studio.at - a.studio.at))[0];
      if (!target) return json(res, { error: "BL Studio n'est pas ouvert dans OBS" }, 503);
      target.send(JSON.stringify({ kind: "action", action: name, params: Object.fromEntries([...q].filter(([k]) => k !== "k")) }));
      return json(res, { ok: true });
    }
  }
}

// génère une transition stinger (outils/stinger.py + ffmpeg) : style au choix, couleurs d'un thème ou d'une DA perso
const STINGER_STYLES = ["bandes", "volets", "iris", "glitch", "eclat", "pixels", "rideau", "losange", "chevrons", "bulles", "barres", "hexa"];
// Python : le lanceur « py » est toujours là quand Python vient de winget, « python » pas forcément dans le PATH
const onPath = exe => (process.env.PATH || "").split(";").some(d => d && fs.existsSync(path.join(d, exe)));
const PY = onPath("py.exe") ? ["py", ["-3"]] : ["python", []];
const stingerJobs = new Map();
function makeStinger(body, res) {
  const style = STINGER_STYLES.includes(body.style) ? body.style : "bandes";
  // créateur de transitions : texte libre et logo facultatif
  const text = typeof body.text === "string" ? body.text.slice(0, 40) : String(hub.config.data.brand?.name || "").slice(0, 40);
  const args = ["--style", style, "--text", text];
  if (body.nologo) args.push("--nologo");
  let name;
  if (body.creator) {
    const colors = ["c1", "c2", "c3", "bg1", "bg2"].map(k => String(body[k] || "").replace("#", ""));
    if (!colors.every(c => /^[0-9a-f]{6}$/i.test(c))) return json(res, { error: "couleurs invalides" }, 400);
    name = "perso_" + crypto.createHash("md5").update([colors.join(""), text, body.nologo ? 1 : 0].join("|")).digest("hex").slice(0, 10);
    args.push("--name", name, "--colors", colors.join(","));
  } else if (body.theme) {
    if (!/^[a-z0-9]{1,24}$/.test(body.theme)) return json(res, { error: "thème invalide" }, 400);
    name = body.theme; args.push(name);
  } else {
    const colors = ["c1", "c2", "c3", "bg1", "bg2"].map(k => String(body[k] || "").replace("#", ""));
    if (!colors.every(c => /^[0-9a-f]{6}$/i.test(c))) return json(res, { error: "couleurs invalides" }, 400);
    name = "custom_" + colors.join("").toLowerCase().slice(0, 18);
    args.push("--name", name, "--colors", colors.join(","));
  }
  const file = (style === "bandes" ? "" : style + "_") + name;
  const out = path.join(ROOT, "transitions", `stinger_${file}_9x16.webm`);
  if (fs.existsSync(out) && !body.force) return json(res, { ok: true, name: file });
  // une seule génération à la fois par fichier : les demandes suivantes attendent la même
  if (!stingerJobs.has(file)) {
    stingerJobs.set(file, new Promise(done => {
      const py = spawn(PY[0], [...PY[1], "-I", path.join(ROOT, "outils", "stinger.py"), ...args], { windowsHide: true });
      py.on("close", code => { stingerJobs.delete(file); done(code === 0); });
      py.on("error", () => { stingerJobs.delete(file); done(false); });
    }));
  }
  stingerJobs.get(file).then(ok => json(res, ok ? { ok: true, name: file } : { error: "échec de génération (Python, Pillow et ffmpeg requis)" }, ok ? 200 : 500));
}

// ---------- WebSocket (overlays + dashboard) ----------
// seuls les overlays locaux (file://), OBS et le dashboard peuvent se connecter
const allowedOrigin = o => !o || o === "null" || o.startsWith("file://") || /^https?:\/\/(localhost|127\.0\.0\.1):3939$/.test(o);
const wss = new WebSocketServer({ server, path: "/ws", verifyClient: ({ origin }) => allowedOrigin(origin) });
wss.on("connection", ws => {
  hub.clients.add(ws);
  ws.send(JSON.stringify({ kind: "hello", game: hub.games.view(), status: hub.status(), chat: hub.recentChat.slice(-30), recent: hub.stats.session.recent.slice(0, 10), update: hub.updater.state,
    music: hub.media.view(), counters: hub.config.data.counters, stats: hub.stats.snapshot(), leaderboard: hub.bot.leaderboard(10) }));
  ws.on("message", raw => {
    try { const m = JSON.parse(raw); if (m.kind === "studio") ws.studio = { obs: m.obs ? 1 : 0, at: Date.now() }; } catch {}
  });
  ws.on("close", () => { hub.clients.delete(ws); if (ws.studio) checkDock(8000); });
  ws.on("error", () => {});
});

// ---------- BL Studio toujours sous la main ----------
// OBS détruit la page d'un dock fermé : si plus aucune fenêtre BL Studio n'est connectée alors qu'OBS tourne, on en rouvre une
let dockTimer = null;
const obsRunning = cb => execFile("tasklist", ["/FI", "IMAGENAME eq obs64.exe", "/NH"], { windowsHide: true }, (err, out) => cb(!err && /obs64\.exe/i.test(out)));
function checkDock(delay) {
  clearTimeout(dockTimer);
  dockTimer = setTimeout(() => {
    if (!hub.config.data.ui?.reopen) return;
    if ([...hub.clients].some(c => c.readyState === 1 && c.studio)) return;
    // OBS en train de se fermer : on revérifie un peu plus tard avant d'ouvrir quoi que ce soit
    obsRunning(a => a && setTimeout(() => obsRunning(b => b && ![...hub.clients].some(c => c.readyState === 1 && c.studio) && openStudioWindow()), 3000));
  }, delay);
}
// l'installeur 1.0.0 mettait les plugins Aitum dans %APPDATA%\obs-studio\plugins, qu'OBS (Windows) ne lit pas :
// on les copie dans C:\ProgramData\obs-studio\plugins (pris en compte au prochain démarrage d'OBS)
function fixPluginFolder() {
  const from = path.join(process.env.APPDATA || "", "obs-studio", "plugins");
  const to = path.join(process.env.ProgramData || "C:\\ProgramData", "obs-studio", "plugins");
  for (const name of ["vertical-canvas", "aitum-multistream"]) {
    const src = path.join(from, name), dst = path.join(to, name);
    if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
    try { fs.cpSync(src, dst, { recursive: true }); console.log(`Plugin ${name} déplacé vers ${to} : redémarre OBS pour l'activer`); hub.pluginsFixed = true; }
    catch (e) { console.log(`Plugin ${name} : copie impossible (${e.message})`); }
  }
}
function openStudioWindow() {
  const url = `http://localhost:${PORT}/`;
  const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].filter(Boolean)
    .map(d => path.join(d, "Microsoft", "Edge", "Application", "msedge.exe")).find(f => fs.existsSync(f));
  console.log("Dock BL Studio fermé : ouverture dans une fenêtre");
  if (edge) spawn(edge, [`--app=${url}`, "--window-size=1280,820"], { detached: true, stdio: "ignore" }).unref();
  else spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true }).unref();
}
if (!hub.config.data.actionsKey) { hub.config.data.actionsKey = crypto.randomBytes(12).toString("hex"); hub.config.flush(); }

// après une mise à jour, le nouveau Hub attend que l'ancien libère le port
const RESTARTED = process.argv.includes("--restart");
let portTries = 0;
server.on("error", e => {
  if (e.code === "EADDRINUSE" && RESTARTED && portTries++ < 40) return setTimeout(() => server.listen(PORT, "127.0.0.1"), 500);
  if (e.code === "EADDRINUSE") { console.log(`BL Hub tourne déjà sur le port ${PORT}.`); process.exit(0); }
  throw e;
});
// relancé hors d'OBS (mise à jour) : on s'arrête quand OBS se ferme, comme le Hub lancé par le script OBS
if (RESTARTED) {
  let missing = 0;
  setInterval(() => execFile("tasklist", ["/FI", "IMAGENAME eq obs64.exe", "/NH"], { windowsHide: true }, (err, out) => {
    missing = !err && !/obs64\.exe/i.test(out) ? missing + 1 : 0;
    if (missing >= 2) { hub.config.flush(); hub.bot.points.flush(); process.exit(0); }
  }), 30000);
}

server.listen(PORT, "127.0.0.1", () => {
  console.log(`BL Hub prêt : http://localhost:${PORT}`);
  hub.startAll();
  hub.updater.start();
  hub.media.start();
  checkDock(25000);   // au démarrage d'OBS : le dock a 25 s pour se connecter
  fixPluginFolder();
  // classement des points pour le widget « leaderboard »
  setInterval(() => hub.broadcast({ kind: "leaderboard", leaderboard: hub.bot.leaderboard(10) }), 30000);
});

process.on("uncaughtException", e => console.error("Erreur :", e.message));
process.on("unhandledRejection", e => console.error("Erreur :", e?.message || e));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { hub.media.stop(); hub.config.flush(); hub.bot.points.flush(); process.exit(0); });

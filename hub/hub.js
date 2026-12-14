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
const History = require("./lib/history");
const Bot = require("./lib/bot");
const Updater = require("./lib/updater");
const Media = require("./lib/media");
const Community = require("./lib/community");
const LocalVoice = require("./lib/localvoice");
const YtApi = require("./lib/ytapi");
const AppInstall = require("./lib/appinstall");
const TtLive = require("./lib/ttlive");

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
// mode appli : le Hub est lancé par BLStudio.exe (--app --parent=<pid>) et vit avec lui, plus avec OBS
const APP = process.argv.includes("--app");
const PARENT = +(process.argv.find(a => a.startsWith("--parent=")) || "").slice(9) || 0;
const ROOT = path.join(__dirname, "..");          // dossier BL Studio (overlays, logo, thèmes)
const PUBLIC = path.join(__dirname, "public");
const REDIRECT = `http://localhost:${PORT}/twitch/callback`;

const DEFAULT_CONFIG = {
  // identité de la chaîne : utilisée par l'onglet Identité de BL Studio pour personnaliser textes et widgets
  brand: { name: "Ma chaîne", tagline: "Lives & best-of", server: "", character: "", job: "", city: "",
           socials: { twitch: "", tiktok: "", youtube: "", discord: "", instagram: "", x: "" } },
  // appli Twitch de BL Studio (identifiant public, redirection http://localhost:3939/twitch/callback) : rien à créer
  twitch: { channel: "", clientId: "zzli7imha4fcvwbi0k9igiglbkeaw3", token: "" },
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
  // clé des overlays locaux (file://) : écrite dans hub-key.js, exigée pour le WebSocket et les requêtes hors du Hub
  overlayKey: "",
  // si le dock BL Studio est fermé dans OBS, BL Studio se rouvre dans une fenêtre (les gens perdent le dock)
  ui: { reopen: true },
  // télécommande pour téléphone : éteinte par défaut ; appareils appairés (condensat du jeton seulement)
  remote: { enabled: false, devices: [] },
  // modération automatique, journal du chat, tirages au sort, demandes de musique (voir lib/community.js)
  ...JSON.parse(JSON.stringify(Community.DEFAULTS)),
  tiktok: { username: "" },
  youtube: { channel: "" },
  // YouTube en écriture (titre et description du live) : identifiant Google créé par la personne, jeton gardé ici
  google: { clientId: "", clientSecret: "", refresh: "" },
  // annonce du live sur Discord : adresse du webhook du salon (secrète) et modèle du message
  // auto : l'annonce part toute seule quand un live démarre (sauf si « Lancer le live » vient de l'envoyer)
  discord: { webhook: "", message: "🔴 {nom} est en live ! {titre}\n{lien}", auto: false },
  // TikTok en direct depuis OBS par l'accès LIVE de Streamlabs : jeton (secret), réglages du prochain live, live en cours
  tiktokLive: { token: "", on: false, title: "", category: "", categoryId: "", mature: false, liveId: "" },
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
    this.history = new History(this, load("history.json", { sessions: [], current: null }));
    this.bot = new Bot(this, load("points.json", {}));
    this.games = new Games(this);
    this.twitch = new Twitch(this);
    this.tiktok = new TikTok(this);
    this.youtube = new YouTube(this);
    this.se = new StreamElements(this);
    this.updater = new Updater(this, ROOT);
    this.media = new Media(this);
    this.community = new Community(this, path.join(__dirname, "data"));
    // voix locale (facultative) : moteur et modèle français sur le PC, aucun service en ligne
    this.localVoice = new LocalVoice(path.join(__dirname, "data", "voice")); this.voiceProgress = null;
    this.ytapi = new YtApi(this, `http://127.0.0.1:${PORT}/google/callback`);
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
    // la modération passe avant la diffusion : un message refusé n'atteint ni les overlays, ni la voix, ni les automatisations
    let verdict = null;
    if (!silent && !test && e.type === "chat" && e.platform !== "bot") { try { verdict = this.community.moderate(e); } catch (err) { this.log("modération", "erreur", err.message); } }
    if (verdict) { this.community.handle(e, verdict); return; }
    if (e.type === "chat") {
      this.recentChat.push(e);
      if (this.recentChat.length > 200) this.recentChat.shift();
    }
    this.broadcast({ kind: "event", event: e });
    if (!silent) this.alert(e);
    if (!silent && !test) {
      if (this.community.handle(e, null)) return;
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
    c.overlayKey = "";
    c.google = { clientId: c.google?.clientId || "", hasSecret: !!c.google?.clientSecret, linked: !!c.google?.refresh };
    c.discord = { message: c.discord?.message || "", hasWebhook: !!c.discord?.webhook, auto: !!c.discord?.auto };
    c.tiktokLive = { ...(c.tiktokLive || {}), token: "", liveId: "" };
    if (c.notify) c.notify = { ...c.notify, urls: "" };   // ancien réglage d'annonce (webhooks) : jamais renvoyé à la page
    c.remote = { enabled: !!c.remote?.enabled };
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

  // un live est-il en cours ? plateformes connectées, ou OBS qui diffuse (état envoyé par BL Studio)
  isLive() {
    return !!this.twitch.live || this.tiktok.status.live === "on" || this.youtube.status.live === "on"
      || [...this.clients].some(c => c.readyState === 1 && c.studio?.busy);
  }
}

const hub = new Hub();
// passage à l'appli (raccourcis, annonce dans le dock) et réglages de la page partagés entre le dock OBS et l'appli
hub.appInstall = new AppInstall(hub, ROOT, load("install.json", {}), APP);
hub.ttlive = new TtLive(hub);
const localStore = load("studio-local.json", { rev: 0, at: 0, ctx: "", keys: {} });
hub.games.wheels();   // roues enregistrées (la première reprend l'ancienne roue des gages)
hub.nextLive = null;  // prochain live du planning, donné par la page : le widget « compte à rebours » peut le viser
// réglage d'annonce d'une version de travail antérieure ({ notify: { urls, enabled, mention } }) : repris une fois dans Discord
function migrateNotify() {
  const c = hub.config.data, old = c.notify;
  if (old && typeof old === "object" && !old.migrated) {
    const first = String(old.urls || "").split(/\s+/).find(u => DISCORD_HOOK.test(u));
    if (first && !c.discord.webhook) {
      c.discord.webhook = first; c.discord.auto = old.enabled !== false;
      if (old.mention && !c.discord.message.includes(String(old.mention))) c.discord.message = String(old.mention).slice(0, 60) + " " + c.discord.message;
    }
    old.migrated = true; hub.config.save();
  }
}
// annonce automatique au début d'un live (appelée par l'historique, qui voit le live démarrer)
hub.lastAnnounce = 0;
hub.onLiveStart = async () => {
  const c = hub.config.data;
  if (!c.discord.auto || !c.discord.webhook || Date.now() - hub.lastAnnounce < 30 * 60000) return;
  hub.lastAnnounce = Date.now();
  let title = "", game = "";
  try { const i = await hub.twitch.channelInfo(); title = i.title || ""; game = i.game || i.gameName || ""; } catch {}
  const login = c.twitch?.login || c.twitch?.channel || "";
  const text = String(c.discord.message || "").replaceAll("{nom}", () => c.brand?.name || login || "Le live").replaceAll("{titre}", () => title).replaceAll("{jeu}", () => game)
    .replaceAll("{lien}", () => (login ? "https://twitch.tv/" + login : "")).replace(/[ \t]+\n/g, "\n").trim();
  if (text) await discordSend(text, true);
};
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

// p est-il dans le dossier base ? Windows ne distingue pas la casse : comparaison en minuscules
function inside(base, p) {
  const r = path.relative(base.toLowerCase(), p.toLowerCase());
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
}
function safeJoin(base, rel) {
  let dec;
  try { dec = decodeURIComponent(rel); } catch { return null; }
  // noms que Windows réinterprète (point ou espace final, flux « fichier:flux ») : refusés
  if (dec.split(/[\\/]/).some(s => /[. ]$/.test(s) && s !== "." && s !== ".." || s.includes(":"))) return null;
  const p = path.resolve(base, dec);
  if (!inside(base, p)) return null;
  // le dossier du Hub (jetons dans data/config.json) n'est jamais servi, sauf public/
  if (inside(__dirname, p) && !inside(PUBLIC, p)) return null;
  // la clé des overlays ne se lit que depuis le disque (file://), jamais en HTTP
  if (path.basename(p).toLowerCase() === "hub-key.js") return null;
  return p;
}

function readBody(req) {
  return new Promise(resolve => {
    const chunks = [];
    let size = 0;
    req.on("data", c => {
      size += c.length;
      if (size > 32 * 1048576) { req.destroy(); return resolve({}); }
      chunks.push(c);
    });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch { resolve({}); } });
    req.on("error", () => resolve({}));
  });
}

// le Hub ne répond qu'à son adresse locale : un site dont le nom pointe vers 127.0.0.1 (DNS rebinding) est refusé
// adresses que /api/open accepte : une page du Hub lui-même, ou un site https d'une plateforme connue
const OPEN_SITES = ["twitch.tv", "tiktok.com", "youtube.com", "google.com", "restream.io", "streamelements.com", "streamlabs.com", "github.com", "obsproject.com", "aitum.tv", "discord.com", "nodejs.org"];
function openTarget(url) {
  if (typeof url !== "string" || url.length > 2000) return null;
  if (/^\/[^\/\\]/.test(url) || url === "/") return `http://localhost:${PORT}${url}`;
  let u; try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  return OPEN_SITES.some(d => host === d || host.endsWith("." + d)) ? u.href : null;
}
const LOCAL_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]);
const localHost = req => LOCAL_HOSTS.has(String(req.headers.host || "").toLowerCase());
const HUB_ORIGIN = new RegExp(`^http://(localhost|127\\.0\\.0\\.1|\\[::1\\]):${PORT}$`);
const sameKey = (given, want) => {
  const a = Buffer.from(String(given || "")), b = Buffer.from(String(want || ""));
  return b.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
};
const RESERVED_IDS = new Set(["__proto__", "constructor", "prototype"]);

const json = (res, obj, code = 200) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };

// ---------- Discord : annonce du live par le webhook du salon (rien d'autre n'est envoyé) ----------
const DISCORD_HOOK = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
async function discordSend(text, mentions) {
  const hook = hub.config.data.discord?.webhook || "";
  if (!DISCORD_HOOK.test(hook)) return { error: "config" };
  text = String(text || "").trim().slice(0, 1900);
  if (!text) return { error: "empty" };
  if (mentions) hub.lastAnnounce = Date.now();
  try {
    const r = await fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: text,
      // les mentions (@everyone, rôles) ne partent que de l'annonce de live : jamais d'un texte recopié du chat par une règle
      allowed_mentions: { parse: mentions ? ["everyone", "roles", "users"] : [] } }) });
    if (!r.ok) { hub.log("discord", "erreur", `annonce refusée (${r.status})`); return { error: r.status === 404 || r.status === 401 ? "webhook" : "discord" }; }
    hub.log("discord", "info", "Annonce envoyée sur Discord.");
    return { ok: true };
  } catch (e) { return { error: "discord", detail: String(e.message).slice(0, 120) }; }
}

// ---------- Sauvegarde complète : réglages du Hub, points et historique, sans aucun jeton ni clé ----------
const BACKUP_SKIP = new Set(["overlayKey", "actionsKey", "remote"]);
const BACKUP_SECRETS = { twitch: ["token"], streamelements: ["jwt"], google: ["clientSecret", "refresh"], discord: ["webhook"], tiktokLive: ["token", "liveId"], updates: ["repo"], notify: ["urls"] };
function backupData() {
  const config = JSON.parse(JSON.stringify(hub.config.data));
  for (const k of BACKUP_SKIP) delete config[k];
  for (const [sec, keys] of Object.entries(BACKUP_SECRETS)) for (const k of keys) if (config[sec]) delete config[sec][k];
  return { hub: 1, date: new Date().toISOString(), config, points: hub.bot.points.data, history: hub.history.store.data.sessions, totals: hub.stats.store.data };
}
// fusion prudente d'une valeur restaurée : même forme que le réglage en place, sinon le réglage en place reste
function shaped(cur, val) {
  const plain = o => o && typeof o === "object" && !Array.isArray(o);
  if (plain(cur)) {
    if (!plain(val)) return cur;
    const out = { ...cur };
    for (const k of Object.keys(val)) { if (k === "__proto__" || k === "constructor" || k === "prototype") continue; out[k] = Object.hasOwn(cur, k) ? shaped(cur[k], val[k]) : val[k]; }
    return out;
  }
  if (Array.isArray(cur)) return Array.isArray(val) ? val : cur;
  if (cur === null || cur === undefined) return val;
  return typeof val === typeof cur ? val : cur;
}
function backupRestore(b) {
  const plain = o => o && typeof o === "object" && !Array.isArray(o);
  if (!plain(b) || b.hub !== 1 || !plain(b.config)) return { error: "format" };
  // copie de l'état actuel avant de le remplacer (jetons compris : le fichier reste dans le dossier du Hub)
  const keep = path.join(__dirname, "data", `avant-restauration-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  try { fs.writeFileSync(keep, JSON.stringify({ config: hub.config.data, points: hub.bot.points.data, history: hub.history.store.data.sessions }, null, 1)); } catch (e) { return { error: "copie", detail: e.message }; }
  let n = 0;
  for (const [sec, val] of Object.entries(b.config)) {
    if (BACKUP_SKIP.has(sec) || !Object.hasOwn(DEFAULT_CONFIG, sec)) continue;
    const cur = hub.config.data[sec];
    if (plain(cur) !== plain(val)) continue;                  // même forme que le réglage actuel, sinon ignoré
    if (plain(val)) {
      const v = { ...val }; for (const k of BACKUP_SECRETS[sec] || []) delete v[k];
      // un autre identifiant Google : la liaison YouTube en place ne vaut plus
      if (sec === "google" && typeof v.clientId === "string" && v.clientId !== cur.clientId) { v.clientSecret = ""; cur.refresh = ""; hub.ytapi.access = null; }
      hub.config.data[sec] = shaped(cur, v);
    } else if (typeof val === typeof cur) hub.config.data[sec] = val;
    n++;
  }
  hub.config.flush();
  if (plain(b.points)) {
    const pts = {};
    for (const [k, v] of Object.entries(b.points)) {
      if (!/^[a-z]{2,20}:.{1,80}$/.test(k) || !plain(v) || !Number.isFinite(v.points)) continue;
      pts[k] = { ...v, platform: String(v.platform || k.split(":")[0]), user: String(v.user || k.slice(k.indexOf(":") + 1)), points: v.points };
    }
    for (const k of Object.keys(hub.bot.points.data)) delete hub.bot.points.data[k];
    Object.assign(hub.bot.points.data, pts); hub.bot.points.save();
  }
  if (Array.isArray(b.history)) {
    const list = hub.history.store.data.sessions, have = new Set(list.map(s => s.start));
    for (const s of b.history) if (plain(s) && Number.isFinite(s.start) && s.start > 0 && (s.end === undefined || Number.isFinite(s.end)) && !have.has(s.start)) { have.add(s.start); list.push(s); }
    list.sort((x, y) => x.start - y.start);
    if (list.length > 300) list.splice(0, list.length - 300);
    hub.history.store.save();
  }
  hub.log("hub", "info", `Sauvegarde restaurée (${n} rubriques). Copie de l'état d'avant : ${path.basename(keep)}`);
  hub.startAll();
  return { ok: true, sections: n, keep: path.basename(keep) };
}

// ---------- Réglages de la page (clés bl_… du navigateur) partagés entre le dock OBS et la fenêtre de l'appli ----------
// Ce sont deux navigateurs différents : sans cela, les automatisations, formules et DA réglées dans le dock
// n'existeraient pas dans l'appli. Les clés TikTok (bl_tt_…) ne passent jamais par ici.
const LOCAL_KEY = /^bl_(?!tt_|sync$|ctx$)[\w.:-]{1,80}$/;
const LOCAL_MAX = 12e6;
function localFile(tag, keys) {
  const name = `reglages-${tag}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
  fs.writeFileSync(path.join(__dirname, "data", name), JSON.stringify({ app: "BL Studio", date: new Date().toISOString(), reglages: keys }, null, 1));
  return name;
}
function localClean(o) {
  const out = {};
  if (o && typeof o === "object" && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) if (LOCAL_KEY.test(k) && typeof v === "string") out[k] = v;
  return out;
}
function localPush(body) {
  const d = localStore.data, ctx = String(body.ctx || "").slice(0, 20);
  if (!/^[a-z0-9]{4,20}$/.test(ctx)) return { error: "ctx" };
  const set = localClean(body.set), del = Array.isArray(body.del) ? body.del.filter(k => typeof k === "string" && LOCAL_KEY.test(k)).slice(0, 2000) : [];
  const next = body.all === true ? {} : { ...d.keys };
  Object.assign(next, set);
  for (const k of del) delete next[k];
  let size = 0; for (const [k, v] of Object.entries(next)) size += k.length + v.length;
  if (size > LOCAL_MAX) return { error: "taille" };
  let kept = "";
  // première mise en commun : les réglages remplacés sont gardés dans un fichier restaurable (onglet Profils)
  if (body.keepOld === true && Object.keys(d.keys).length) { try { kept = localFile("avant-partage", d.keys); } catch {} }
  const prev = d.rev;
  d.keys = next; d.rev = prev + 1; d.at = Date.now(); d.ctx = ctx;
  localStore.save();
  hub.broadcast({ kind: "local", ctx, rev: d.rev });
  return { ok: true, rev: d.rev, prev, kept };
}

// ---------- Une seule fenêtre exécute les règles : le dock d'OBS et la fenêtre de l'appli sont deux navigateurs ----------
// Chaque navigateur désigne déjà sa fenêtre candidate ; le Hub tranche entre elles (la fenêtre de l'appli d'abord,
// puisque c'est elle qu'on a sous les yeux ; à défaut le dock), et le dit à chacune.
function electEngine() {
  const list = [...hub.clients].filter(c => c.readyState === 1 && c.engine).sort((x, y) => (x.engine.obs - y.engine.obs) || (x.engine.at - y.engine.at));
  list.forEach((c, i) => { const lead = i === 0; if (c.engine.lead !== lead) { c.engine.lead = lead; try { c.send(JSON.stringify({ kind: "lead", lead })); } catch {} } });
}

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

async function handle(req, res) {
  if (!localHost(req)) { res.writeHead(403); return res.end("Hôte refusé"); }
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname;
  const origin = req.headers.origin;
  // requête venue d'une page hors du Hub : dock file:// (origine « null »)… ou n'importe quel site web
  const foreign = origin !== undefined && !HUB_ORIGIN.test(origin);

  // raccourcis Stream Deck : http://127.0.0.1:3939/action/<nom>?k=<clé>&… (bouton « Site web », requête en arrière-plan)
  if (p.startsWith("/action/")) return runAction(p.slice(8), url.searchParams, res);

  // le configurateur (dock OBS en file://) peut seulement demander un stinger perso, avec la clé de hub-key.js
  if (p === "/api/stinger" && (origin === "null" || origin?.startsWith("file://"))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-BL, X-BL-Key");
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
    // ----- YouTube en écriture : connexion Google (la page s'ouvre dans le navigateur de la personne) -----
    if (p === "/api/youtube/auth") {
      const to = hub.ytapi.authUrl();
      if (!to) return json(res, { error: "Identifiant Google manquant" }, 400);
      res.writeHead(302, { Location: to }); return res.end();
    }
    if (p === "/google/callback") {
      const r = url.searchParams.get("error") ? { error: "refus" } : await hub.ytapi.finish(url.searchParams.get("code"), url.searchParams.get("state"));
      hub.broadcast({ kind: "ytapi", status: hub.ytapi.status() });
      const msg = r.ok ? `YouTube est relié${r.channel ? " (chaîne « " + r.channel.replace(/[<>&]/g, "") + " »)" : ""}. Tu peux fermer cette page et revenir dans BL Studio.`
        : r.error === "refus" ? "Connexion annulée. Tu peux fermer cette page." : r.error === "refresh" ? "Google n'a pas donné d'accès durable. Recommence la connexion depuis BL Studio." : "La connexion à YouTube n'a pas abouti. Recommence depuis BL Studio.";
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(`<!doctype html><meta charset="utf-8"><title>BL Studio</title><body style="font:16px system-ui;background:#111;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><p style="max-width:520px;text-align:center">${msg}</p>`);
    }
    if (["/api/youtube/api", "/api/twitch/schedule", "/api/backup", "/api/studio/local", "/api/app", "/api/ttlive", "/api/ttlive/search"].includes(p)) {
      if (req.headers["x-bl"] !== "1" || foreign) return json(res, { error: "refusé" }, 403);
      if (p === "/api/studio/local") return json(res, url.searchParams.get("rev") ? { rev: localStore.data.rev, at: localStore.data.at, ctx: localStore.data.ctx } : localStore.data);
      if (p === "/api/app") return json(res, hub.appInstall.state());
      if (p === "/api/ttlive") return json(res, await hub.ttlive.info(url.searchParams.get("fresh") === "1"));
      if (p === "/api/ttlive/search") return json(res, await hub.ttlive.search(url.searchParams.get("q") || ""));
      if (p === "/api/youtube/api") { const st = hub.ytapi.status(); if (st.linked && !st.channel) await hub.ytapi.who(); return json(res, { ...hub.ytapi.status(), live: url.searchParams.get("live") ? await hub.ytapi.info() : undefined }); }
      if (p === "/api/twitch/schedule") return json(res, await hub.twitch.schedule());
      return json(res, backupData());
    }
    if (p === "/api/state") return json(res, hub.state());
    if (p === "/api/logs") return json(res, { logs: LOGS, file: LOG_FILE });
    if (p === "/api/history") return json(res, hub.history.view());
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
    if (p === "/api/voice") {
      if (req.headers["x-bl"] !== "1" || foreign) return json(res, { error: "refusé" }, 403);
      return json(res, { ...hub.localVoice.status(), progress: hub.voiceProgress });
    }
    if (p === "/api/regie/assets") return json(res, { dir: path.join(PUBLIC, "masks").replace(/\\/g, "/") });   // images de formes pour les filtres de masque d'OBS
    if (p === "/api/system") {
      if (req.headers["x-bl"] !== "1" || foreign) return json(res, { error: "refusé" }, 403);
      return json(res, await systemLoad());
    }
    if (p === "/api/twitch/chatmode") {
      if (req.headers["x-bl"] !== "1" || foreign) return json(res, { error: "refusé" }, 403);
      return json(res, await hub.twitch.chatMode());
    }
    if (["/api/mod", "/api/chatlog", "/api/giveaway", "/api/requests"].includes(p)) {
      if (req.headers["x-bl"] !== "1" || foreign) return json(res, { error: "refusé" }, 403);
      const q = new URL(req.url, "http://x").searchParams;
      if (p === "/api/mod") return json(res, { log: hub.community.modLog.slice(0, 60) });
      if (p === "/api/chatlog") return json(res, hub.community.search({ q: q.get("q") || "", user: q.get("user") || "", days: q.get("days") || 7, only: q.get("only") || "" }));
      if (p === "/api/giveaway") return json(res, hub.community.giveawayView());
      return json(res, hub.community.requestsView());
    }
    if (["/api/twitch/poll", "/api/twitch/prediction", "/api/twitch/rewards", "/api/remote"].includes(p)) {
      if (req.headers["x-bl"] !== "1" || foreign) return json(res, { error: "refusé" }, 403);
      if (p === "/api/remote") return json(res, remoteInfo());
      return json(res, await (p.endsWith("poll") ? hub.twitch.poll() : p.endsWith("prediction") ? hub.twitch.prediction() : hub.twitch.rewards()));
    }
    if (p === "/api/twitch/channel") {
      if (req.headers["x-bl"] !== "1") return json(res, { error: "refusé" }, 403);
      return json(res, await hub.twitch.channelInfo());
    }
    if (p === "/api/twitch/streamkey") {
      // clé de stream du compte connecté : BL Studio la pose dans OBS, plus rien à copier-coller
      if (req.headers["x-bl"] !== "1") return json(res, { error: "refusé" }, 403);
      return json(res, await hub.twitch.streamKey());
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
    // hors du Hub, l'origine ne prouve rien (une iframe isolée d'un site web a aussi l'origine « null ») : clé exigée
    if (foreign && !sameKey(req.headers["x-bl-key"], hub.config.data.overlayKey)) return json(res, { error: "refusé" }, 403);
    const body = await readBody(req);
    if (p === "/api/config") {
      // { section: "tiktok", data: {...} } — les tableaux sont remplacés, les objets fusionnés
      const sec = body.section, cur = Object.hasOwn(hub.config.data, sec || "") ? hub.config.data[sec] : null;
      // seules les sections (objets) se modifient ici : pas les clés, ni les propriétés héritées
      if (!cur || typeof cur !== "object" || Array.isArray(cur) || sec === "remote") return json(res, { error: "section inconnue" }, 400);
      const data = { ...body.data };
      if (sec === "twitch" && !data.token) delete data.token;
      if (sec === "streamelements" && !data.jwt) delete data.jwt;
      // secrets : un champ laissé vide garde la valeur en place ; « forget » l'efface
      if (sec === "google") { if (data.clientId === "") data.clientSecret = ""; else if (!data.clientSecret) delete data.clientSecret; delete data.refresh; if (data.clientId !== undefined && data.clientId !== cur.clientId) { data.refresh = ""; hub.ytapi.access = null; } }
      if (sec === "updates" && data.repo !== undefined && !/^[\w.-]{1,60}\/[\w.-]{1,80}$/.test(String(data.repo))) delete data.repo;
      if (sec === "discord") { if (data.forget === true) data.webhook = ""; else if (!data.webhook) delete data.webhook; else if (!DISCORD_HOOK.test(data.webhook)) return json(res, { error: "webhook" }, 400); }
      for (const k of ["hasToken", "hasJwt", "redirect", "login", "hasSecret", "linked", "hasWebhook", "forget"]) delete data[k];
      hub.config.data[sec] = { ...hub.config.data[sec], ...data };
      hub.config.flush();
      hub.restart(sec);
      return json(res, { ok: true, state: hub.state() });
    }
    if (p === "/api/twitch/token") {
      hub.config.data.twitch.token = body.token || "";
      // pseudo de la chaîne pas encore réglé : on prend celui du compte qui vient de se connecter
      if (body.token && !hub.config.data.twitch.channel) { const login = await hub.twitch.loginOf(body.token); if (login) hub.config.data.twitch.channel = login; }
      hub.config.flush();
      await hub.twitch.start();
      return json(res, { ok: true, login: hub.twitch.user?.login || "" });
    }
    if (p === "/api/mod/test") return json(res, { reason: hub.community.check(String(body.text || "").slice(0, 500), "essai") });
    if (p === "/api/chatlog/clear") { hub.community.clearLog(); return json(res, { ok: true }); }
    if (p === "/api/giveaway") return json(res, hub.community.giveawayAction(body || {}));
    if (p === "/api/requests") {
      if (body.action === "add") return json(res, { ...(await hub.community.addRequest(String(body.link || "").slice(0, 300), "Toi", "bot")), ...hub.community.requestsView() });
      return json(res, hub.community.requestsAction(body || {}));
    }
    if (p === "/api/twitch/clip") return json(res, await hub.twitch.clip());
    if (p === "/api/voice/install") {
      if (foreign) return json(res, { error: "refusé" }, 403);
      hub.voiceProgress = { phase: "download", percent: 0 };
      hub.localVoice.install(pr => { hub.voiceProgress = pr; }).then(() => { hub.voiceProgress = null; }, e => { hub.voiceProgress = { phase: "error", error: String(e.message).slice(0, 160) }; hub.log("voix", "erreur", String(e.message).slice(0, 160)); });
      return json(res, { ...hub.localVoice.status(), progress: hub.voiceProgress });
    }
    if (p === "/api/voice/remove") { if (foreign) return json(res, { error: "refusé" }, 403); hub.voiceProgress = null; return json(res, await hub.localVoice.remove()); }
    if (p === "/api/voice/speak") {
      try { const wav = await hub.localVoice.speak(String(body.text || "").slice(0, 300), { speed: +body.speed || 1 });
        res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": wav.length, "Cache-Control": "no-store" }); return res.end(wav); }
      catch (e) { return json(res, { error: String(e.message).slice(0, 160) }, 503); }
    }
    // raid, vidage du chat, mode du chat : actions visibles de tous les spectateurs, réservées aux pages du Hub
    if (p === "/api/twitch/act") { if (foreign) return json(res, { error: "refusé" }, 403); return json(res, await hub.twitch.act(body || {})); }
    if (p === "/api/twitch/poll") return json(res, await hub.twitch.createPoll(body || {}));
    if (p === "/api/twitch/poll/end") return json(res, await hub.twitch.endPoll(body || {}));
    if (p === "/api/twitch/prediction") return json(res, await hub.twitch.createPrediction(body || {}));
    if (p === "/api/twitch/prediction/end") return json(res, await hub.twitch.endPrediction(body || {}));
    if (p === "/api/remote") {
      // allumer la télécommande ouvre un port sur le réseau local : seule une page du Hub peut le demander
      if (foreign) return json(res, { error: "refusé" }, 403);
      if (typeof body.enabled === "boolean") hub.config.data.remote.enabled = body.enabled;
      if (body.forget === true) hub.config.data.remote.devices = [];
      hub.config.flush(); applyRemote();
      return json(res, remoteInfo());
    }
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
    // ----- YouTube en écriture, Discord, planning Twitch, moments du live, sauvegarde : réservés aux pages du Hub -----
    if (["/api/youtube/update", "/api/youtube/thumbnail", "/api/youtube/logout", "/api/discord/send", "/api/twitch/schedule", "/api/twitch/schedule/remove", "/api/live/mark", "/api/backup/restore", "/api/studio/local", "/api/studio/local/keep", "/api/app/open", "/api/app/seen", "/api/next-live", "/api/ttlive/login", "/api/ttlive/logout", "/api/ttlive/config", "/api/ttlive/start", "/api/ttlive/end"].includes(p)) {
      if (foreign) return json(res, { error: "refusé" }, 403);
      if (p === "/api/studio/local") return json(res, localPush(body || {}));
      if (p === "/api/studio/local/keep") { const keys = localClean(body && body.keys); if (!Object.keys(keys).length) return json(res, { ok: true, file: "" }); try { return json(res, { ok: true, file: localFile("de-cette-fenetre", keys) }); } catch (e) { return json(res, { error: "copie" }); } }
      if (p === "/api/next-live") { const at = +body.at || 0; hub.nextLive = at > Date.now() ? { at, title: String(body.title || "").slice(0, 140) } : null; hub.broadcast({ kind: "schedule", next: hub.nextLive }); return json(res, { ok: true }); }
      if (p === "/api/ttlive/login") return json(res, await hub.ttlive.login());
      if (p === "/api/ttlive/logout") return json(res, hub.ttlive.logout());
      if (p === "/api/ttlive/config") return json(res, await hub.ttlive.config(body || {}));
      if (p === "/api/ttlive/start") return json(res, await hub.ttlive.start());
      if (p === "/api/ttlive/end") return json(res, await hub.ttlive.end());
      if (p === "/api/app/open") return json(res, hub.appInstall.open());
      if (p === "/api/app/seen") return json(res, hub.appInstall.seen());
      if (p === "/api/youtube/update") return json(res, await hub.ytapi.update(body || {}));
      if (p === "/api/youtube/thumbnail") return json(res, await hub.ytapi.thumbnail(body && body.image));
      if (p === "/api/youtube/logout") return json(res, hub.ytapi.logout());
      if (p === "/api/discord/send") return json(res, await discordSend(body && body.text, !!body && body.mentions === true));
      if (p === "/api/twitch/schedule") return json(res, await hub.twitch.addSegment(body || {}));
      if (p === "/api/twitch/schedule/remove") return json(res, await hub.twitch.removeSegment(body || {}));
      if (p === "/api/live/mark") return json(res, { ok: hub.history.mark(String(body.label || "").slice(0, 140), body.kind === "clip" ? "clip" : "mark", String(body.url || "").slice(0, 300)) });
      return json(res, backupRestore(body || {}));
    }
    if (p === "/api/twitch/channel") return json(res, await hub.twitch.setChannel(body || {}));
    if (p === "/api/open") {
      // ouvre une page dans le navigateur par défaut de la personne (connexion à un compte, page d'aide) plutôt que dans la fenêtre de l'appli
      const target = openTarget(body && body.url);
      if (!target) return json(res, { error: "adresse refusée" }, 400);
      try { spawn("rundll32.exe", ["url.dll,FileProtocolHandler", target], { detached: true, stdio: "ignore", windowsHide: true }).unref(); }
      catch (e) { return json(res, { error: e.message }, 500); }
      return json(res, { ok: true });
    }
    if (p === "/api/history/clear") { hub.history.clear(); return json(res, { ok: true }); }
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
      if (!id || RESERVED_IDS.has(id)) return json(res, { error: "compteur invalide" }, 400);
      if (body.remove) delete c[id];
      else {
        if (!Object.hasOwn(c, id)) c[id] = { label: String(body.label || id).slice(0, 40), value: 0 };
        if (body.label) c[id].label = String(body.label).slice(0, 40);
        if (Number.isFinite(body.set)) c[id].value = body.set;
        if (Number.isFinite(body.delta)) c[id].value += body.delta;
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
}
// une requête qui échoue reçoit toujours une réponse (au lieu de rester en attente)
const server = http.createServer((req, res) => handle(req, res).catch(e => {
  console.error("Requête", req.url, ":", e.message);
  if (!res.headersSent) res.writeHead(500);
  res.end();
}));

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
const OBS_ACTIONS = new Set(["scene", "golive", "stoplive", "mute", "unmute", "togglemute", "transition", "source", "record", "replay", "moment", "formula"]);
function runAction(name, q, res) {
  const key = hub.config.data.actionsKey;
  const given = Buffer.from(String(q.get("k") || "")), want = Buffer.from(key);
  if (!key || given.length !== want.length || !crypto.timingSafeEqual(given, want)) return json(res, { error: "clé invalide" }, 403);
  const c = hub.config.data.counters;
  switch (name) {
    case "counter": {
      const id = String(q.get("id") || "").toLowerCase();
      if (!Object.hasOwn(c, id)) return json(res, { error: "compteur inconnu" }, 404);
      const d = parseInt(q.get("d") || "1", 10);
      if (!q.has("set") && !Number.isFinite(d)) return json(res, { error: "valeur invalide" }, 400);
      if (q.has("set")) c[id].value = parseInt(q.get("set"), 10) || 0; else c[id].value += d;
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
    case "wheel": hub.games.start("roue", { wheel: q.get("id") || "", by: String(q.get("by") || "").slice(0, 40) }); return json(res, { ok: true });
    case "dice": hub.games.start("des", { count: +q.get("n") || 1, faces: +q.get("faces") || 6, by: String(q.get("by") || "").slice(0, 40) }); return json(res, { ok: true });
    case "say": return json(res, { ok: hub.twitch.say(String(q.get("text") || "").slice(0, 400)) });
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
  // une seule génération à la fois par fichier : les demandes suivantes attendent la même ; deux fichiers en parallèle au plus
  if (!stingerJobs.has(file) && stingerJobs.size >= 2) return json(res, { error: "une génération est déjà en cours, réessaie dans un instant" }, 429);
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
// seuls les pages du Hub (BL Studio, dashboard) et les overlays locaux qui présentent la clé de hub-key.js se connectent :
// l'origine « null » ou absente ne suffit pas, n'importe quel site peut l'obtenir
const wsAllowed = ({ origin, req }) => localHost(req) && ((!!origin && HUB_ORIGIN.test(origin))
  || sameKey(new URL(req.url, `http://localhost:${PORT}`).searchParams.get("k"), hub.config.data.overlayKey));
const wss = new WebSocketServer({ server, path: "/ws", verifyClient: wsAllowed });
// ws relaie les erreurs du serveur HTTP : sans écouteur ici, « port déjà pris » levait une exception avant
// d'atteindre le gestionnaire plus bas, et un second Hub (script OBS + appli) restait en vie au lieu de s'arrêter
wss.on("error", () => {});
wss.on("connection", ws => {
  hub.clients.add(ws);
  ws.send(JSON.stringify({ kind: "hello", game: hub.games.view(), status: hub.status(), chat: hub.recentChat.slice(-30), recent: hub.stats.session.recent.slice(0, 10), update: hub.updater.state,
    music: hub.media.view(), counters: hub.config.data.counters, stats: hub.stats.snapshot(), leaderboard: hub.bot.leaderboard(10), next: hub.nextLive && hub.nextLive.at > Date.now() ? hub.nextLive : null }));
  ws.on("message", raw => {
    try { const m = JSON.parse(raw); if (m.kind === "remoteState" && String(raw).length < 20000 && m.data && typeof m.data === "object") hub.remoteState = { at: Date.now(), data: m.data };
      if (m.kind === "engine") { ws.engine = { obs: m.obs ? 1 : 0, at: ws.engine?.at || Date.now(), lead: null }; electEngine(); }
      if (m.kind === "studio") ws.studio = { obs: m.obs ? 1 : 0, at: ws.studio?.at || Date.now(), busy: m.busy === true }; } catch {}
  });
  ws.on("close", () => { hub.clients.delete(ws); if (ws.engine) electEngine(); if (ws.studio) checkDock(8000); });
  ws.on("error", () => {});
});

// ---------- BL Studio toujours sous la main ----------
// OBS détruit la page d'un dock fermé : si plus aucune fenêtre BL Studio n'est connectée alors qu'OBS tourne, on en rouvre une
let dockTimer = null;
const obsRunning = cb => execFile("tasklist", ["/FI", "IMAGENAME eq obs64.exe", "/NH"], { windowsHide: true }, (err, out) => cb(!err && /obs64\.exe/i.test(out)));
function checkDock(delay) {
  if (APP) return;   // l'appli BL Studio gère sa propre fenêtre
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
  // vraie fenêtre d'appli (--app) : Edge, sinon Chrome ou Brave ; un onglet du navigateur par défaut seulement en dernier recours
  const dirs = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const edge = [["Microsoft", "Edge", "Application", "msedge.exe"], ["Google", "Chrome", "Application", "chrome.exe"], ["BraveSoftware", "Brave-Browser", "Application", "brave.exe"]]
    .flatMap(b => dirs.map(d => path.join(d, ...b))).find(f => fs.existsSync(f));
  console.log("Dock BL Studio fermé : ouverture dans une fenêtre");
  if (edge) spawn(edge, [`--app=${url}`, "--window-size=1280,820"], { detached: true, stdio: "ignore" }).unref();
  else spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true }).unref();
}
if (!hub.config.data.actionsKey) { hub.config.data.actionsKey = crypto.randomBytes(12).toString("hex"); hub.config.flush(); }
if (!hub.config.data.overlayKey) { hub.config.data.overlayKey = crypto.randomBytes(16).toString("hex"); hub.config.flush(); }
// les overlays (sources OBS en file://) lisent cette clé sur le disque ; un site web ne le peut pas
try { fs.writeFileSync(path.join(ROOT, "hub-key.js"), `window.__BL_KEY = ${JSON.stringify(hub.config.data.overlayKey)};\n`); }
catch (e) { console.error("Clé des overlays : écriture de hub-key.js impossible (" + e.message + ")"); }

// ---------- Télécommande : un téléphone du même réseau pilote BL Studio ----------
// Éteinte par défaut. Allumée, un second serveur écoute sur le réseau local (port 3940) et ne sert que la page
// télécommande et trois routes. Chaque appareil s'appaire avec le code à 6 chiffres affiché dans BL Studio,
// puis présente un jeton ; seul son condensat est enregistré. Les actions OBS sont relayées à BL Studio.
const os = require("os");
const REMOTE_PORT = 3940;
const REMOTE_ACTIONS = new Set(["scene", "togglemute", "record", "replay", "transition"]);
let remoteServer = null, remoteCode = "", remoteError = "", remoteFailTotal = 0;
const remoteFails = new Map();
const newRemoteCode = () => { remoteCode = String(crypto.randomInt(0, 1000000)).padStart(6, "0"); remoteFailTotal = 0; };
const hashToken = t => crypto.createHash("sha256").update(String(t)).digest("hex");
// les cartes virtuelles (machines virtuelles, WSL, Docker) ont une adresse que le téléphone ne peut pas joindre
const lanAddresses = () => [...new Set(Object.entries(os.networkInterfaces()).filter(([name]) => !/vethernet|vmware|virtualbox|vbox|wsl|hyper-v|docker|loopback/i.test(name))
  .flatMap(([, list]) => list || []).filter(i => i.family === "IPv4" && !i.internal && !i.address.startsWith("169.254.")).map(i => i.address))];
const remoteDevices = () => (Array.isArray(hub.config.data.remote.devices) ? hub.config.data.remote.devices : (hub.config.data.remote.devices = []));
// QR code d'une adresse, en SVG (paquet « qrcode », facultatif : sans lui, l'adresse reste à taper)
const qrCache = new Map();
function qrSvg(text) {
  if (qrCache.has(text)) return qrCache.get(text);
  let svg = "";
  try {
    const q = require("qrcode").create(text, { errorCorrectionLevel: "M" }), n = q.modules.size, d = q.modules.data;
    let path = ""; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (d[y * n + x]) path += `M${x + 2} ${y + 2}h1v1h-1z`;
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
  } catch {}
  if (qrCache.size > 20) qrCache.clear();
  qrCache.set(text, svg); return svg;
}
// charge de la machine (paquet « systeminformation », facultatif) ; lecture coûteuse sous Windows : gardée 5 s
let sysAt = 0, sysLast = null, sysBusy = null;
async function systemLoad() {
  if (Date.now() - sysAt < 5000 && sysLast) return sysLast;
  if (sysBusy) return sysBusy;
  sysBusy = (async () => {
    const os = require("os"), out = { ok: true, cpu: null, mem: Math.round((1 - os.freemem() / os.totalmem()) * 100), gpu: [], up: null, down: null, full: false };
    try {
      const si = require("systeminformation");
      const [load, gfx, net] = await Promise.all([si.currentLoad().catch(() => null), si.graphics().catch(() => null), si.networkStats().catch(() => null)]);
      out.full = true;
      if (load) out.cpu = Math.round(load.currentLoad);
      for (const g of gfx?.controllers || []) if (g.utilizationGpu != null || g.temperatureGpu != null) out.gpu.push({ name: String(g.model || "").slice(0, 60), load: g.utilizationGpu ?? null, temp: g.temperatureGpu ?? null });
      const n = (net || []).filter(x => x.tx_sec != null); if (n.length) { out.up = Math.round(n.reduce((a, x) => a + (x.tx_sec || 0), 0) * 8 / 1000); out.down = Math.round(n.reduce((a, x) => a + (x.rx_sec || 0), 0) * 8 / 1000); }
    } catch {}
    sysLast = out; sysAt = Date.now(); sysBusy = null; return out;
  })();
  return sysBusy;
}
function remoteInfo() {
  const on = !!remoteServer && !remoteError;
  return { enabled: !!hub.config.data.remote.enabled, running: on, error: remoteError, code: on ? remoteCode : "",
    urls: on ? lanAddresses().map(a => `http://${a}:${REMOTE_PORT}`) : [], qrs: on ? lanAddresses().map(a => qrSvg(`http://${a}:${REMOTE_PORT}`)) : [], devices: remoteDevices().map(d => ({ name: d.name, at: d.at })) };
}
function remoteAuth(req) {
  const m = /^Bearer ([a-f0-9]{64})$/.exec(String(req.headers.authorization || ""));
  if (!m) return false;
  const h = Buffer.from(hashToken(m[1]));
  return remoteDevices().some(d => typeof d.hash === "string" && d.hash.length === h.length && crypto.timingSafeEqual(Buffer.from(d.hash), h));
}
function remoteBody(req) {
  return new Promise(resolve => {
    let data = "", done = false;
    const end = v => { if (!done) { done = true; resolve(v); } };
    req.on("data", c => { data += c; if (data.length > 2048) { end(null); req.destroy(); } });
    req.on("end", () => { try { const o = JSON.parse(data || "{}"); end(o && typeof o === "object" ? o : null); } catch { end(null); } });
    req.on("error", () => end(null));
  });
}
async function remoteHandle(req, res) {
  const send = (obj, code = 200) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }); res.end(JSON.stringify(obj)); };
  const p = new URL(req.url, "http://x").pathname;
  if (req.method === "GET" && p === "/") {
    let html; try { html = fs.readFileSync(path.join(__dirname, "public", "remote.html")); } catch { return send({ error: "page absente" }, 500); }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'" });
    return res.end(html);
  }
  if (req.method === "POST" && p === "/pair") {
    const ip = req.socket.remoteAddress || "?", now = Date.now(), f = remoteFails.get(ip) || { n: 0, until: 0 };
    if (f.until > now) return send({ error: "attends", wait: Math.ceil((f.until - now) / 60000) }, 429);
    // l'essai est compté avant d'attendre le corps : des requêtes envoyées en rafale ne passent pas le verrou
    f.n++; if (f.n >= 5) { f.n = 0; f.until = now + 600000; }
    remoteFails.set(ip, f);
    if (remoteFails.size > 200) for (const [k, v] of remoteFails) { if (v.until <= now && k !== ip) remoteFails.delete(k); if (remoteFails.size <= 150) break; }
    const body = await remoteBody(req), given = Buffer.from(String(body?.code || "")), want = Buffer.from(remoteCode);
    if (!body || given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
      if (++remoteFailTotal >= 20) newRemoteCode();   // trop d'essais ratés : le code change
      return send({ error: "code" }, 403);
    }
    remoteFails.delete(ip);
    const token = crypto.randomBytes(32).toString("hex"), list = remoteDevices();
    list.push({ name: String(body.name || "Téléphone").replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 30) || "Téléphone", hash: hashToken(token), at: now });
    while (list.length > 8) list.shift();
    hub.config.flush(); newRemoteCode();   // un code ne sert qu'une fois
    hub.log("télécommande", "info", "Nouvel appareil appairé");
    return send({ ok: true, token });
  }
  if (!remoteAuth(req)) return send({ error: "appairage" }, 401);
  if (req.method === "GET" && p === "/state") {
    const st = hub.remoteState && Date.now() - hub.remoteState.at < 10000 ? hub.remoteState.data : null;
    return send({ ok: true, studio: st, live: !!hub.twitch.live, viewers: hub.twitch.viewers || 0, pads: hub.config.data.soundboard.pads.map(x => String(x.label || x.file).slice(0, 40)) });
  }
  if (req.method === "POST" && p === "/do") {
    const body = await remoteBody(req); if (!body) return send({ error: "requête" }, 400);
    const action = String(body.action || "");
    if (action === "sound") { const pad = hub.config.data.soundboard.pads[body.index | 0]; return send({ ok: !!pad && playSound(pad.file, pad.volume) }); }
    if (!REMOTE_ACTIONS.has(action)) return send({ error: "action inconnue" }, 404);
    const params = {};
    for (const k of ["name", "source"]) if (typeof body[k] === "string") params[k] = body[k].slice(0, 200);
    const target = [...hub.clients].filter(ws => ws.readyState === 1 && ws.studio).sort((a, b) => (b.studio.obs - a.studio.obs) || (b.studio.at - a.studio.at))[0];
    if (!target) return send({ error: "studio" }, 503);
    target.send(JSON.stringify({ kind: "action", action, params }));
    return send({ ok: true });
  }
  send({ error: "inconnu" }, 404);
}
function applyRemote() {
  const want = !!hub.config.data.remote.enabled;
  if (want && !remoteServer) {
    remoteError = ""; newRemoteCode();
    const srv = http.createServer((req, res) => remoteHandle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch {} }));
    srv.on("error", e => { remoteError = e.code === "EADDRINUSE" ? `Le port ${REMOTE_PORT} est déjà pris` : e.message; if (remoteServer === srv) remoteServer = null; });
    srv.listen(REMOTE_PORT, "0.0.0.0");
    remoteServer = srv;
  } else if (!want && remoteServer) { const srv = remoteServer; remoteServer = null; remoteError = ""; srv.close(); srv.closeAllConnections?.(); }
}

// après une mise à jour, le nouveau Hub attend que l'ancien libère le port
const RESTARTED = process.argv.includes("--restart");
let portTries = 0;
server.on("error", e => {
  if (e.code === "EADDRINUSE" && RESTARTED && portTries++ < 40) return setTimeout(() => server.listen(PORT, "127.0.0.1"), 500);
  if (e.code === "EADDRINUSE") { console.log(`BL Hub tourne déjà sur le port ${PORT}.`); process.exit(0); }
  throw e;
});
// relancé hors d'OBS (mise à jour) : on s'arrête quand OBS se ferme, comme le Hub lancé par le script OBS
if (RESTARTED && !APP) {
  let missing = 0;
  setInterval(() => execFile("tasklist", ["/FI", "IMAGENAME eq obs64.exe", "/NH"], { windowsHide: true }, (err, out) => {
    missing = !err && !/obs64\.exe/i.test(out) ? missing + 1 : 0;
    if (missing >= 2) { hub.config.flush(); hub.bot.points.flush(); process.exit(0); }
  }), 30000);
}

// lancé par l'appli : on s'arrête (réglages et points enregistrés) quand elle se ferme
if (PARENT) setInterval(() => {
  try { process.kill(PARENT, 0); }
  catch { hub.media.stop(); hub.config.flush(); hub.bot.points.flush(); process.exit(0); }
}, 3000);

server.listen(PORT, "127.0.0.1", () => {
  console.log(`BL Hub prêt : http://localhost:${PORT}`);
  hub.startAll();
  hub.updater.start();
  hub.media.start();
  applyRemote();
  checkDock(25000);   // au démarrage d'OBS : le dock a 25 s pour se connecter
  fixPluginFolder();
  hub.appInstall.run().then(() => hub.appInstall.panel());
  migrateNotify();
  // classement des points pour le widget « leaderboard »
  setInterval(() => hub.broadcast({ kind: "leaderboard", leaderboard: hub.bot.leaderboard(10) }), 30000);
});

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { hub.media.stop(); hub.config.flush(); hub.bot.points.flush(); process.exit(0); });

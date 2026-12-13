// Mises à jour automatiques depuis les releases GitHub : vérifie la dernière version, télécharge le zip,
// remplace les fichiers de BL Studio sans toucher aux données perso, puis redémarre le Hub.
const fs = require("fs");
const os = require("os");
const path = require("path");
const https = require("https");
const { spawn, execFile } = require("child_process");

// jamais écrasés par une mise à jour (réglages, jetons, points, logo, stingers générés…)
const KEEP = [/^sons\//, /^medias\//, /^hub\/data\//, /^logo\.png$/, /^logo-original\.png$/, /^nowplaying\.js$/, /^hub-key\.js$/,/^transitions\/stinger_custom_/];
const CHECK_EVERY = 6 * 3600 * 1000;

function get(url, { json = false, file = null, hops = 5, onProgress = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { "User-Agent": "BL-Studio-Updater", Accept: json ? "application/vnd.github+json" : "application/octet-stream" } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops > 0) {
        res.resume();
        return resolve(get(new URL(res.headers.location, url).toString(), { json, file, hops: hops - 1, onProgress }));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`GitHub a répondu ${res.statusCode}`)); }
      if (file) {
        const total = parseInt(res.headers["content-length"] || "0", 10);
        let done = 0;
        if (onProgress) res.on("data", c => { done += c.length; onProgress(done, total); });
        const out = fs.createWriteStream(file);
        res.pipe(out);
        out.on("finish", () => out.close(() => resolve(file)));
        out.on("error", reject);
        return;
      }
      let body = "";
      res.setEncoding("utf8");
      res.on("data", c => (body += c));
      res.on("end", () => { try { resolve(json ? JSON.parse(body) : body); } catch (e) { reject(e); } });
    });
    req.on("error", reject);
    req.setTimeout(30000, () => req.destroy(new Error("délai dépassé")));
  });
}

// « 1.10.0 » > « 1.9.3 »
function newer(a, b) {
  const pa = String(a).replace(/^v/, "").split(".").map(Number), pb = String(b).replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    e.isDirectory() ? walk(p, base, out) : out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out;
}

class Updater {
  constructor(hub, root) {
    this.hub = hub;
    this.root = root;
    this.state = { current: this.version(), latest: null, available: false, notes: "", checkedAt: 0, installing: false, error: "",
      progress: { pct: 0, step: "" }, log: [] };
    this.lastPublish = 0;
  }

  // journal visible dans BL Studio (40 dernières lignes)
  log(text) {
    const t = new Date().toLocaleTimeString("fr-FR");
    this.state.log = [...this.state.log, `${t}  ${text}`].slice(-40);
    console.log("Mise à jour :", text);
    this.publish(true);
  }
  step(pct, step) {
    this.state.progress = { pct: Math.max(0, Math.min(100, Math.round(pct))), step };
    this.publish();
  }

  version() {
    try { return JSON.parse(fs.readFileSync(path.join(this.root, "version.json"), "utf8")).version; } catch { return "0.0.0"; }
  }

  get cfg() { return this.hub.config.data.updates; }

  // au plus 4 envois par seconde pendant le téléchargement (les lignes du journal partent tout de suite)
  publish(force) {
    const now = Date.now();
    if (!force && now - this.lastPublish < 250) return;
    this.lastPublish = now;
    this.hub.broadcast({ kind: "update", update: this.state });
  }

  async check() {
    try {
      this.log("Recherche d'une nouvelle version sur GitHub…");
      const r = await get(`https://api.github.com/repos/${this.cfg.repo}/releases/latest`, { json: true });
      const asset = (r.assets || []).find(a => /^bl-studio.*\.zip$/i.test(a.name));
      this.state.latest = String(r.tag_name || "").replace(/^v/, "");
      this.state.notes = String(r.body || "").slice(0, 2000);
      this.state.asset = asset?.browser_download_url || "";
      this.state.available = !!asset && newer(this.state.latest, this.state.current);
      this.state.error = "";
      this.log(this.state.available ? `Version ${this.state.latest} disponible (installée : ${this.state.current})` : `À jour (version ${this.state.current})`);
    } catch (e) {
      this.state.error = `Vérification impossible : ${e.message}`;
      this.log(this.state.error);
    }
    this.state.checkedAt = Date.now();
    this.publish();
    return this.state;
  }

  async install() {
    if (this.state.installing) return this.state;
    if (!this.state.available) await this.check();
    if (!this.state.available) return this.state;
    this.state.installing = true; this.state.error = ""; this.state.log = [];
    this.log(`Installation de la version ${this.state.latest}`);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bl-studio-maj-"));
    try {
      this.step(0, "Téléchargement");
      let lastMb = -1;
      const zip = await get(this.state.asset, { file: path.join(tmp, "maj.zip"), onProgress: (done, total) => {
        const mb = Math.floor(done / 1048576);
        this.step(total ? done / total * 60 : 30, `Téléchargement : ${mb} / ${total ? Math.round(total / 1048576) : "?"} Mo`);
        if (mb !== lastMb && mb % 5 === 0) { lastMb = mb; this.log(`Téléchargé : ${mb} Mo${total ? ` sur ${Math.round(total / 1048576)}` : ""}`); }
      } });
      this.log("Téléchargement terminé");
      this.step(62, "Décompression");
      this.log("Décompression de l'archive…");
      const dir = path.join(tmp, "fichiers");
      await new Promise((resolve, reject) => execFile("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dir.replace(/'/g, "''")}' -Force`],
        { windowsHide: true, timeout: 180000 }, err => (err ? reject(new Error("décompression impossible")) : resolve())));
      const files = walk(dir).filter(f => !KEEP.some(k => k.test(f)));
      if (!files.includes("version.json") || !files.includes("hub/hub.js")) throw new Error("archive incomplète");
      this.log(`${files.length} fichiers à mettre en place (réglages, logo, sons et transitions perso conservés)`);
      // le lecteur de musique tourne : on l'arrête (sans relance automatique) pour pouvoir remplacer son .exe
      if (this.hub.media) { this.hub.media.hold = true; this.hub.media.stop(); }
      await new Promise(r => setTimeout(r, 800));
      // chaque fichier remplacé est d'abord sauvegardé : si la copie échoue en route, tout est remis comme avant
      const backup = path.join(tmp, "sauvegarde");
      const placed = [];
      let n = 0;
      try {
        for (const f of files) {
          n++;
          if (n % 200 === 0 || n === files.length) { this.step(65 + n / files.length * 30, `Copie des fichiers : ${n} / ${files.length}`); }
          if (n % 1000 === 0) this.log(`Copiés : ${n} / ${files.length}`);
          const dest = path.join(this.root, ...f.split("/"));
          // transitions déjà présentes (souvent régénérées avec le logo de la chaîne) : on n'ajoute que les nouvelles
          if (f.startsWith("transitions/") && fs.existsSync(dest)) continue;
          const had = fs.existsSync(dest);
          if (had) {
            const b = path.join(backup, ...f.split("/"));
            fs.mkdirSync(path.dirname(b), { recursive: true });
            fs.copyFileSync(dest, b);
          }
          placed.push({ f, dest, had });
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          try { fs.copyFileSync(path.join(dir, ...f.split("/")), dest); }
          catch (e) {
            // programme en cours d'exécution (BLStudio.exe) : Windows interdit de l'écraser mais permet de le renommer
            if (!/\.exe$/i.test(dest) || !["EBUSY", "EPERM", "EACCES"].includes(e.code)) throw e;
            fs.renameSync(dest, `${dest}.old${Date.now()}`);
            fs.copyFileSync(path.join(dir, ...f.split("/")), dest);
          }
        }
      } catch (e) {
        let lost = 0;
        for (const p of placed.reverse()) {
          try { p.had ? fs.copyFileSync(path.join(backup, ...p.f.split("/")), p.dest) : fs.rmSync(p.dest, { force: true }); } catch { lost++; }
        }
        throw Object.assign(e, { lost });
      }
      this.state.current = this.version();
      this.state.available = false;
      this.state.restarting = true;
      this.step(100, "Redémarrage du Hub");
      this.log(`Version ${this.state.current} installée : redémarrage du Hub, BL Studio se recharge tout seul`);
      console.log(`Mise à jour ${this.state.current} installée, redémarrage du Hub…`);
      setTimeout(() => this.restart(), 800);
    } catch (e) {
      this.state.installing = false;
      this.state.error = `Mise à jour échouée : ${e.message}`;
      this.step(0, "");
      this.log(this.state.error + (e.lost
        ? ` (${e.lost} fichier(s) n'ont pas pu être remis en place : relance l'installeur BL Studio pour réparer)`
        : " (rien n'a été cassé : la version actuelle reste en place)"));
      if (this.hub.media) { this.hub.media.hold = false; this.hub.media.start(); }
    } finally {
      setTimeout(() => fs.rm(tmp, { recursive: true, force: true }, () => {}), 5000);
    }
    return this.state;
  }

  // relance un Hub neuf (il attend que le port se libère) puis quitte celui-ci
  restart() {
    try { this.hub.config.flush(); this.hub.bot.points.flush(); } catch {}
    // les options de lancement (--app, --parent=…) sont transmises au nouveau Hub
    spawn(process.execPath, [path.join(__dirname, "..", "hub.js"), "--restart", ...process.argv.slice(2).filter(a => a !== "--restart")],
      { cwd: path.join(__dirname, ".."), detached: true, stdio: "ignore", windowsHide: true }).unref();
    process.exit(0);
  }

  async tick() {
    await this.check();
    // installation automatique seulement hors live, pour ne jamais couper un stream
    // (Twitch, TikTok, YouTube, ou OBS qui diffuse d'après BL Studio)
    if (this.state.available && this.cfg.auto && !this.hub.isLive()) await this.install();
  }

  start() {
    if (!this.cfg.repo) return;
    // 45 s : le temps que les plateformes et le dock BL Studio aient indiqué si un live est en cours
    setTimeout(() => this.tick(), 45000);
    setInterval(() => this.tick(), CHECK_EVERY);
  }
}

module.exports = Updater;

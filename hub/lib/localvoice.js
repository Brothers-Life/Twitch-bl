// Voix de synthèse locale en français (hors ligne, gratuite) : sherpa-onnx (addon natif) + modèle Piper « siwis ».
// Le paquet npm `sherpa-onnx-node` est optionnel : s'il manque, status() répond engine:false sans planter.
// Le modèle (~60 Mo) se télécharge à la demande depuis les releases officielles k2-fsa/sherpa-onnx sur GitHub.
const fs = require("fs");
const path = require("path");
const https = require("https");
const { execFile } = require("child_process");

const MODEL_NAME = "vits-piper-fr_FR-siwis-medium";
const MODEL_URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/" + MODEL_NAME + ".tar.bz2";
const MAX_BYTES = 200 * 1024 * 1024; // l'archive fait ~67 Mo
const MAX_CHARS = 300;
const MAX_REDIRECTS = 5;
// GitHub redirige vers release-assets.githubusercontent.com : on n'accepte que ces domaines, en HTTPS
const HOST_OK = (h) => h === "github.com" || h === "githubusercontent.com" || h.endsWith(".githubusercontent.com");

function tarExe() {
  const root = process.env.SystemRoot || "C:\\Windows";
  const win = path.join(root, "System32", "tar.exe"); // bsdtar de Windows 10+ (lit le bz2) ; pas le tar GNU de Git Bash
  return process.platform === "win32" && fs.existsSync(win) ? win : "tar";
}
function run(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 300000 }, (e, out) => (e ? reject(e) : resolve(String(out))));
  });
}
// vrai si le chemin d'une entrée d'archive reste dans le dossier cible
function entrySafe(name) {
  const n = String(name).replace(/\\/g, "/");
  if (!n || n.startsWith("/") || /^[a-zA-Z]:/.test(n) || n.includes("\0")) return false;
  return !n.split("/").includes("..");
}
function wavBuffer(samples, rate) {
  const n = samples.length, buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8); buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v < 0 ? v * 32768 : v * 32767), 44 + i * 2);
  }
  return buf;
}

class LocalVoice {
  constructor(dir) {
    this.dir = dir;
    this.modelDir = path.join(dir, MODEL_NAME);
    this._sherpa = undefined; // undefined = pas encore tenté, null = absent
    this._tts = null;
    this._ttsPromise = null;
    this._queue = Promise.resolve();
    this._installing = null;
  }

  _load() {
    if (this._sherpa === undefined) {
      try { this._sherpa = require("sherpa-onnx-node"); } catch (e) { this._sherpa = null; this.loadError = e.message; }
    }
    return this._sherpa;
  }
  _files() {
    const m = this.modelDir;
    return { model: path.join(m, "fr_FR-siwis-medium.onnx"), tokens: path.join(m, "tokens.txt"), dataDir: path.join(m, "espeak-ng-data") };
  }
  _hasModel() {
    const f = this._files();
    return fs.existsSync(f.model) && fs.existsSync(f.tokens) && fs.existsSync(f.dataDir);
  }

  // { engine: paquet chargeable, model: modèle présent, voices: [...], dir }
  status() {
    const engine = !!this._load();
    const model = this._hasModel();
    return {
      engine, model, dir: this.dir,
      voices: model ? [{ id: "fr_FR-siwis-medium", name: "Siwis (français)", lang: "fr-FR" }] : [],
      installing: !!this._installing,
    };
  }

  // Télécharge puis extrait le modèle. onProgress({ phase: "download"|"extract"|"done", received, total, percent })
  install(onProgress) {
    if (this._installing) return this._installing;
    const p = this._install(onProgress || (() => {})).finally(() => { this._installing = null; });
    this._installing = p;
    return p;
  }
  async _install(progress) {
    if (this._hasModel()) { progress({ phase: "done", percent: 100 }); return this.status(); }
    fs.mkdirSync(this.dir, { recursive: true });
    const part = path.join(this.dir, MODEL_NAME + ".tar.bz2.part");
    const archive = path.join(this.dir, MODEL_NAME + ".tar.bz2");
    await this._download(MODEL_URL, part, progress);
    fs.renameSync(part, archive);
    const tmp = path.join(this.dir, ".extract-" + process.pid + "-" + Date.now());
    try {
      progress({ phase: "extract", percent: 100 });
      // 1) contrôle de la liste : aucun chemin sortant, aucun lien (symbolique ou dur)
      const list = await run(tarExe(), ["-tvjf", path.basename(archive)], this.dir);
      for (const line of list.split(/\r?\n/).filter(Boolean)) {
        if (/^[lh]/.test(line)) throw new Error("archive refusée : lien dans l'archive");
      }
      const names = (await run(tarExe(), ["-tjf", path.basename(archive)], this.dir)).split(/\r?\n/).filter(Boolean);
      if (!names.length) throw new Error("archive vide");
      for (const n of names) if (!entrySafe(n)) throw new Error("archive refusée : chemin suspect " + n);
      // 2) extraction dans un dossier temporaire, puis renommage
      fs.mkdirSync(tmp, { recursive: true });
      await run(tarExe(), ["-xjf", path.join("..", path.basename(archive)), "-C", "."], tmp);
      const got = path.join(tmp, MODEL_NAME);
      if (!fs.existsSync(path.join(got, "tokens.txt"))) throw new Error("modèle incomplet après extraction");
      fs.rmSync(this.modelDir, { recursive: true, force: true });
      fs.renameSync(got, this.modelDir);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.rmSync(archive, { force: true });
    }
    progress({ phase: "done", percent: 100 });
    return this.status();
  }

  // Téléchargement HTTPS avec reprise (Range), redirections limitées aux domaines GitHub, taille plafonnée
  _download(url, dest, progress, redirects = 0) {
    return new Promise((resolve, reject) => {
      let u;
      try { u = new URL(url); } catch (e) { return reject(new Error("URL invalide")); }
      if (u.protocol !== "https:" || !HOST_OK(u.hostname)) return reject(new Error("hôte refusé : " + u.hostname));
      let have = 0;
      try { have = fs.statSync(dest).size; } catch (e) {}
      if (have > MAX_BYTES) { fs.rmSync(dest, { force: true }); have = 0; }
      const headers = { "User-Agent": "BL-Studio", Accept: "application/octet-stream" };
      if (have > 0) headers.Range = "bytes=" + have + "-";
      const req = https.get(u, { headers }, (res) => {
        const code = res.statusCode;
        if (code >= 300 && code < 400 && res.headers.location) {
          res.resume();
          if (redirects >= MAX_REDIRECTS) return reject(new Error("trop de redirections"));
          return this._download(new URL(res.headers.location, u).toString(), dest, progress, redirects + 1).then(resolve, reject);
        }
        if (code === 416) { res.resume(); return resolve(); } // déjà complet
        if (code !== 200 && code !== 206) { res.resume(); return reject(new Error("HTTP " + code)); }
        let start = 0;
        if (code === 206) start = have; else if (have) fs.rmSync(dest, { force: true });
        const len = parseInt(res.headers["content-length"] || "0", 10);
        const total = start + len;
        if (total > MAX_BYTES) { res.resume(); return reject(new Error("fichier trop gros")); }
        const out = fs.createWriteStream(dest, { flags: start ? "a" : "w" });
        let got = start, lastPct = -1;
        res.on("data", (c) => {
          got += c.length;
          if (got > MAX_BYTES) { req.destroy(new Error("fichier trop gros")); return; }
          const pct = total ? Math.floor((got / total) * 100) : 0;
          if (pct !== lastPct) { lastPct = pct; progress({ phase: "download", received: got, total, percent: pct }); }
        });
        res.on("error", (e) => { out.destroy(); reject(e); });
        res.on("aborted", () => { out.destroy(); reject(new Error("téléchargement interrompu")); });
        out.on("error", reject);
        out.on("close", () => {
          if (res.complete && (!len || got === total)) resolve();
          else reject(new Error("téléchargement incomplet (relancer pour reprendre)"));
        });
        res.pipe(out);
      });
      req.setTimeout(30000, () => req.destroy(new Error("délai dépassé")));
      req.on("error", reject);
    });
  }

  async _engine() {
    if (this._tts) return this._tts;
    if (!this._ttsPromise) {
      const sh = this._load();
      if (!sh) throw new Error("moteur indisponible (paquet sherpa-onnx-node absent)");
      if (!this._hasModel()) throw new Error("modèle non installé");
      const f = this._files();
      this._ttsPromise = sh.OfflineTts.createAsync({
        model: { vits: { model: f.model, tokens: f.tokens, dataDir: f.dataDir }, debug: false, numThreads: 2, provider: "cpu" },
        maxNumSentences: 1,
      }).then((t) => (this._tts = t), (e) => { this._ttsPromise = null; throw e; });
    }
    return this._ttsPromise;
  }

  // Rend un Buffer WAV (PCM 16 bits mono). Appels sérialisés. Le texte reste une simple chaîne.
  speak(text, opts) {
    const speed = Math.max(0.5, Math.min(2, Number(opts && opts.speed) || 1));
    const run1 = async () => {
      if (typeof text !== "string") throw new Error("texte invalide");
      const t = text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
      if (!t) throw new Error("texte vide");
      if (t.length > MAX_CHARS) throw new Error("texte trop long (max " + MAX_CHARS + " caractères)");
      const tts = await this._engine();
      const audio = await tts.generateAsync({ text: t, sid: 0, speed, enableExternalBuffer: true });
      return wavBuffer(audio.samples, audio.sampleRate);
    };
    const p = this._queue.then(run1, run1);
    this._queue = p.catch(() => {});
    return p;
  }

  // Supprime le modèle (et libère le moteur)
  async remove() {
    await this._queue.catch(() => {});
    this._tts = null; this._ttsPromise = null;
    fs.rmSync(this.modelDir, { recursive: true, force: true });
    fs.rmSync(path.join(this.dir, MODEL_NAME + ".tar.bz2.part"), { force: true });
    return this.status();
  }
}

module.exports = LocalVoice;

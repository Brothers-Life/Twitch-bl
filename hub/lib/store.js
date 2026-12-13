// Fichiers JSON du dossier data/ : lecture au démarrage, écriture différée (évite d'écrire à chaque message).
const fs = require("fs");
const path = require("path");

const DATA = path.join(__dirname, "..", "data");
fs.mkdirSync(DATA, { recursive: true });

function deepMerge(base, over) {
  if (Array.isArray(base) || typeof base !== "object" || base === null) return over === undefined ? base : over;
  const out = { ...base };
  for (const k of Object.keys(over || {})) out[k] = k in base ? deepMerge(base[k], over[k]) : over[k];
  return out;
}

// écriture atomique : fichier temporaire puis renommage (un arrêt en pleine écriture ne laisse pas un JSON tronqué)
function writeAtomic(file, obj) {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

function load(name, defaults) {
  const file = path.join(DATA, name);
  let data = defaults;
  let raw = null;
  try { raw = fs.readFileSync(file, "utf8"); } catch {}   // absent : on part des valeurs par défaut
  if (raw !== null) {
    try { data = deepMerge(defaults, JSON.parse(raw)); }
    catch { try { fs.copyFileSync(file, `${file}.illisible-${Date.now()}`); } catch {} }   // illisible : copie mise de côté avant de repartir des défauts
  }
  let timer = null;
  const write = () => { try { writeAtomic(file, store.data); } catch (e) { console.error(`[store] écriture de ${name} impossible : ${e.message}`); } };
  const store = {
    data,
    save() {
      clearTimeout(timer);
      timer = setTimeout(write, 500);
    },
    flush() {
      clearTimeout(timer);
      write();
    },
  };
  return store;
}

module.exports = { load, deepMerge };

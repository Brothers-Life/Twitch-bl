// Registre commun des thèmes (DA), polices, styles de widgets et animations de fond.
// Utilisé par tous les widgets, le fond animé et l'appli BL Studio.
// Choix via l'URL : ?theme=sunset&font=bebas  (+ c1/c2/c3/bg1/bg2/sub pour forcer une couleur, sans # : c'est ainsi qu'une DA perso s'applique)
window.BL_THEMES = {
  // --- originaux ---
  sunset:   { label: "Sunset",          c1: "#fae664", c2: "#de9425", c3: "#cc4308", bg1: "#1a0b06", bg2: "#070302", sub: "#f3e6d0" },
  neon:     { label: "Néon",            c1: "#7df9ff", c2: "#b44cff", c3: "#ff2bd6", bg1: "#0d0618", bg2: "#04020a", sub: "#e6e0ff" },
  lspd:     { label: "Police",          c1: "#ffffff", c2: "#2f6bff", c3: "#e8243c", bg1: "#070b18", bg2: "#020309", sub: "#dbe4ff" },
  ems:      { label: "Urgences",        c1: "#ffffff", c2: "#ff4d4d", c3: "#b3001b", bg1: "#140607", bg2: "#050202", sub: "#ffe3e3" },
  gold:     { label: "Luxe or",         c1: "#fff3c4", c2: "#d4af37", c3: "#8a6d1d", bg1: "#121008", bg2: "#050402", sub: "#f5ecd0" },
  gang:     { label: "Gang vert",       c1: "#d4ff4a", c2: "#39d353", c3: "#0f8a3c", bg1: "#06110a", bg2: "#020503", sub: "#e3ffe0" },
  minimal:  { label: "Minimal",         c1: "#ffffff", c2: "#bdbdbd", c3: "#5a5a5a", bg1: "#141414", bg2: "#050505", sub: "#e8e8e8" },
  // --- nouveaux ---
  cyber:    { label: "Cyberpunk",       c1: "#fcee0a", c2: "#00f0ff", c3: "#ff003c", bg1: "#0a0a14", bg2: "#000000", sub: "#e8f8ff" },
  miami:    { label: "Miami",           c1: "#ffd1f0", c2: "#ff4fa3", c3: "#18d8d0", bg1: "#1a0a24", bg2: "#06030c", sub: "#ffe8f6" },
  ocean:    { label: "Océan",           c1: "#c9f3ff", c2: "#2bb5e8", c3: "#0b5fa5", bg1: "#04121f", bg2: "#01060c", sub: "#dff6ff" },
  sakura:   { label: "Sakura",          c1: "#ffe3ec", c2: "#ff8fb3", c3: "#c2457a", bg1: "#1d0d14", bg2: "#090407", sub: "#fff0f5" },
  horreur:  { label: "Horreur",         c1: "#e8e1d0", c2: "#b30000", c3: "#4a0000", bg1: "#0d0505", bg2: "#000000", sub: "#d9cfc2" },
  arctique: { label: "Arctique",        c1: "#ffffff", c2: "#8fd3ff", c3: "#4a7bd6", bg1: "#0b1620", bg2: "#03070b", sub: "#eaf6ff" },
  militaire:{ label: "Militaire",       c1: "#e2d9b8", c2: "#8b9a46", c3: "#4b5320", bg1: "#11140b", bg2: "#050603", sub: "#ece6cf" },
  royal:    { label: "Royal",           c1: "#f5e2a8", c2: "#9b5de5", c3: "#5a189a", bg1: "#120a1e", bg2: "#05030a", sub: "#efe6ff" },
  arcade:   { label: "Rétro arcade",    c1: "#fff275", c2: "#ff6b35", c3: "#3a86ff", bg1: "#10002b", bg2: "#05000f", sub: "#f0f0ff" },
  pastel:   { label: "Pastel",          c1: "#fff6d6", c2: "#a0c4ff", c3: "#ffadad", bg1: "#1b1a24", bg2: "#0b0a10", sub: "#f5f3ff" },
  lave:     { label: "Lave",            c1: "#ffe08a", c2: "#ff7b00", c3: "#d00000", bg1: "#1a0500", bg2: "#060100", sub: "#ffe9d6" },
  matrix:   { label: "Matrix",          c1: "#d6ffd6", c2: "#00ff41", c3: "#008f11", bg1: "#020d02", bg2: "#000000", sub: "#c8ffc8" },
  synthwave:{ label: "Synthwave",       c1: "#f9f871", c2: "#ff2a6d", c3: "#05d9e8", bg1: "#1a0b2e", bg2: "#07020f", sub: "#ffe6f2" },
  mafia:    { label: "Mafia",           c1: "#f2efe9", c2: "#c8102e", c3: "#6b0f1a", bg1: "#121010", bg2: "#040303", sub: "#e9e4dc" },
  desert:   { label: "Désert",          c1: "#ffe8c2", c2: "#e0a458", c3: "#a0522d", bg1: "#1c120a", bg2: "#080503", sub: "#f7ead6" },
  toxique:  { label: "Toxique",         c1: "#f4ff61", c2: "#a8ff00", c3: "#7a00ff", bg1: "#0c0a14", bg2: "#030205", sub: "#efffd6" },
  bubblegum:{ label: "Bubblegum",       c1: "#ffffff", c2: "#ff77e9", c3: "#7c5cff", bg1: "#1a0f24", bg2: "#08040c", sub: "#ffe9fb" },
  tokyo:    { label: "Tokyo nuit",      c1: "#ffe4f2", c2: "#ff3d7f", c3: "#5b2bff", bg1: "#10081f", bg2: "#04020a", sub: "#f3e8ff" },
  foret:    { label: "Forêt",           c1: "#e9f5d0", c2: "#7fb069", c3: "#2d6a4f", bg1: "#0b140e", bg2: "#030604", sub: "#e6f2e0" },
  corail:   { label: "Corail",          c1: "#fff1e6", c2: "#ff7f6b", c3: "#e8505b", bg1: "#1c0d0d", bg2: "#080404", sub: "#ffe9e3" },
  bordeaux: { label: "Bordeaux",        c1: "#f5e6d3", c2: "#a4243b", c3: "#5c1a2b", bg1: "#160a0d", bg2: "#060304", sub: "#f0e1e4" },
  menthe:   { label: "Menthe",          c1: "#eafff7", c2: "#3ee6b0", c3: "#0f9d77", bg1: "#06140f", bg2: "#020705", sub: "#defff3" },
  acier:    { label: "Acier",           c1: "#e8edf2", c2: "#8fa3b8", c3: "#3f5468", bg1: "#0e1216", bg2: "#040608", sub: "#dfe6ee" },
  crepuscule:{ label: "Crépuscule",     c1: "#ffd8a8", c2: "#f76b8a", c3: "#6a4c93", bg1: "#150d1f", bg2: "#06030a", sub: "#ffe7d6" },
  vapor:    { label: "Vaporwave",       c1: "#fdfd96", c2: "#ff71ce", c3: "#01cdfe", bg1: "#1b0c2e", bg2: "#08030f", sub: "#fbe6ff" },
  // --- saisons, ambiances et genres ---
  esport:   { label: "Esport",          c1: "#ffffff", c2: "#ff2e43", c3: "#8f0f1f", bg1: "#12070a", bg2: "#040203", sub: "#ffe1e5" },
  cosmos:   { label: "Cosmos",          c1: "#e6dcff", c2: "#7c5cff", c3: "#22d3ee", bg1: "#080a1f", bg2: "#02030a", sub: "#e3e6ff" },
  citrouille:{ label: "Halloween",      c1: "#ffd9a0", c2: "#ff7a18", c3: "#7b2cbf", bg1: "#140a1c", bg2: "#050208", sub: "#ffe8cf" },
  noel:     { label: "Noël",            c1: "#fff4d6", c2: "#d62839", c3: "#1b7a43", bg1: "#0b1a12", bg2: "#030806", sub: "#f6efe0" },
  ete:      { label: "Été",             c1: "#fff7ae", c2: "#ffb703", c3: "#00b4d8", bg1: "#06202b", bg2: "#020a0e", sub: "#e9fbff" },
  cosy:     { label: "Cosy",            c1: "#ffe8cc", c2: "#d9a066", c3: "#8c5a3c", bg1: "#1c130d", bg2: "#090604", sub: "#f7e9da" },
  kawaii:   { label: "Kawaii",          c1: "#ffffff", c2: "#ff9ad5", c3: "#9ad0ff", bg1: "#1f1430", bg2: "#0a0612", sub: "#ffeefa" },
  rosegold: { label: "Rose gold",       c1: "#ffe9e4", c2: "#e8a598", c3: "#b76e79", bg1: "#1a1012", bg2: "#070405", sub: "#fbe9e6" },
  glacier:  { label: "Glacier",         c1: "#f2fdff", c2: "#5eead4", c3: "#3b82f6", bg1: "#061a22", bg2: "#02080b", sub: "#e0fbff" },
  pelouse:  { label: "Stade",           c1: "#ffffff", c2: "#3ddc84", c3: "#f5c518", bg1: "#07170d", bg2: "#020804", sub: "#e6ffe9" },
  encre:    { label: "Encre",           c1: "#ffffff", c2: "#f2f2f2", c3: "#ff3b3b", bg1: "#0c0c0f", bg2: "#000000", sub: "#dcdcdc" },
  saphir:   { label: "Saphir",          c1: "#dbe7ff", c2: "#3b6cff", c3: "#f0b429", bg1: "#070d24", bg2: "#02040c", sub: "#e3ebff" },
};

// Polices des titres (Google Fonts chargées à la demande ; « impact » = police système)
window.BL_FONTS = {
  impact:   { label: "Impact (défaut)",  title: 'Impact, "Arial Black", sans-serif' },
  bebas:    { label: "Bebas Neue",       title: '"Bebas Neue", Impact, sans-serif',       g: "Bebas+Neue" },
  anton:    { label: "Anton",            title: '"Anton", Impact, sans-serif',            g: "Anton" },
  russo:    { label: "Russo One",        title: '"Russo One", Impact, sans-serif',        g: "Russo+One" },
  orbitron: { label: "Orbitron (futur)", title: '"Orbitron", sans-serif',                 g: "Orbitron:wght@700;900" },
  bangers:  { label: "Bangers (BD)",     title: '"Bangers", Impact, sans-serif',          g: "Bangers" },
  marker:   { label: "Permanent Marker", title: '"Permanent Marker", cursive',            g: "Permanent+Marker" },
  pixel:    { label: "Press Start (pixel)", title: '"Press Start 2P", monospace',         g: "Press+Start+2P" },
  montserrat:{ label: "Montserrat",      title: '"Montserrat", sans-serif',               g: "Montserrat:wght@800;900" },
  oswald:   { label: "Oswald",           title: '"Oswald", Impact, sans-serif',           g: "Oswald:wght@600;700" },
  creepster:{ label: "Creepster (horreur)", title: '"Creepster", cursive',               g: "Creepster" },
  cinzel:   { label: "Cinzel (royal)",   title: '"Cinzel", serif',                        g: "Cinzel:wght@700;900" },
  teko:     { label: "Teko (sport)",     title: '"Teko", Impact, sans-serif',             g: "Teko:wght@600;700" },
  blackops: { label: "Black Ops (militaire)", title: '"Black Ops One", Impact, sans-serif', g: "Black+Ops+One" },
  righteous:{ label: "Righteous (rétro)", title: '"Righteous", sans-serif',               g: "Righteous" },
  audiowide:{ label: "Audiowide (néon)", title: '"Audiowide", sans-serif',                g: "Audiowide" },
};

// Styles visuels des widgets (définis dans styles.css)
window.BL_STYLES = {
  carte:   ["Carte", "Bloc sombre, liseré de couleur"],
  verre:   ["Verre", "Translucide flouté"],
  neon:    ["Néon", "Contour lumineux"],
  gta:     ["GTA", "Bloc noir, barre en haut"],
  minimal: ["Minimal", "Sans fond, texte détouré"],
  plein:   ["Plein", "Aplat de couleur"],
  pilule:  ["Pilule", "Très arrondi, ombre douce"],
  contour: ["Contour", "Fond vide, bordure fine"],
  retro:   ["Rétro", "Pixel, ombre dure décalée"],
  holo:    ["Holo", "Bordure dégradée animée"],
};

window.BL_ANIMS = {
  formes:  "Formes géométriques",
  bandes:  "Grandes bandes",
  braises: "Braises",
  vagues:  "Vagues de lignes",
  etoiles: "Étoiles (hyper-espace)",
  pluie:   "Pluie",
  hexa:    "Hexagones",
  aurore:  "Aurore boréale",
  synthwave: "Synthwave (soleil + grille)",
  reseau:  "Réseau / constellation",
  bokeh:   "Bokeh (bulles de lumière)",
  circuit: "Circuit électronique",
  tunnel:  "Tunnel hypnotique",
  minimal: "Minimal (lumière douce)",
};

// Styles de transition stinger (outils/stinger.py --style …), générés à la demande par le BL Hub
window.BL_STINGERS = {
  bandes: ["Bandes", "Bandes diagonales qui balaient l'écran"],
  volets: ["Volets", "Colonnes qui tombent en cascade"],
  iris:   ["Iris", "Cercle qui s'ouvre depuis le centre"],
  glitch: ["Glitch", "Tranches décalées, effet numérique"],
  eclat:  ["Éclat", "Deux lames qui se croisent en diagonale"],
  pixels: ["Pixels", "Carreaux qui se remplissent au hasard"],
  rideau:   ["Rideau", "Deux pans qui se ferment au centre"],
  losange:  ["Losange", "Losanges qui s'ouvrent depuis le centre"],
  chevrons: ["Chevrons", "Flèches qui traversent l'écran"],
  bulles:   ["Bulles", "Cercles qui éclosent partout"],
  barres:   ["Barres", "Barres horizontales en quinconce"],
  hexa:     ["Hexagones", "Ruche qui se remplit en vague"],
};

// Packs : une DA complète en un clic (thème + police + style + fond + transition)
window.BL_PACKS = {
  patrouille: { label: "Patrouille",     theme: "lspd",      font: "russo",      style: "gta",     anim: "bandes",    stinger: "volets" },
  urgences:   { label: "Urgences",       theme: "ems",       font: "oswald",     style: "carte",   anim: "vagues",    stinger: "eclat" },
  cartel:     { label: "Cartel",         theme: "gang",      font: "anton",      style: "gta",     anim: "braises",   stinger: "bandes" },
  vice:       { label: "Vice Nights",    theme: "synthwave", font: "bebas",      style: "neon",    anim: "synthwave", stinger: "glitch" },
  nightcity:  { label: "Night City",     theme: "cyber",     font: "orbitron",   style: "holo",    anim: "circuit",   stinger: "glitch" },
  mafia:      { label: "Famiglia",       theme: "mafia",     font: "cinzel",     style: "minimal", anim: "bokeh",     stinger: "iris" },
  arcade:     { label: "Arcade",         theme: "arcade",    font: "pixel",      style: "retro",   anim: "hexa",      stinger: "pixels" },
  cauchemar:  { label: "Cauchemar",      theme: "horreur",   font: "creepster",  style: "contour", anim: "pluie",     stinger: "eclat" },
  lagon:      { label: "Lagon",          theme: "ocean",     font: "montserrat", style: "verre",   anim: "bokeh",     stinger: "iris" },
  boreal:     { label: "Boréal",         theme: "arctique",  font: "montserrat", style: "verre",   anim: "aurore",    stinger: "iris" },
  matrix:     { label: "Matrice",        theme: "matrix",    font: "russo",      style: "contour", anim: "reseau",    stinger: "pixels" },
  desert:     { label: "Désert",         theme: "desert",    font: "anton",      style: "plein",   anim: "formes",    stinger: "volets" },
  sakura:     { label: "Hanami",         theme: "sakura",    font: "marker",     style: "pilule",  anim: "bokeh",     stinger: "iris" },
  toxique:    { label: "Toxique",        theme: "toxique",   font: "bangers",    style: "neon",    anim: "tunnel",    stinger: "pixels" },
  palace:     { label: "Palace",         theme: "gold",      font: "cinzel",     style: "carte",   anim: "braises",   stinger: "eclat" },
  sunset:     { label: "Golden hour",    theme: "sunset",    font: "impact",     style: "carte",   anim: "formes",    stinger: "bandes" },
  tokyo:      { label: "Tokyo Drift",    theme: "tokyo",     font: "audiowide",  style: "neon",    anim: "etoiles",   stinger: "glitch" },
  sauvage:    { label: "Sauvage",        theme: "foret",     font: "oswald",     style: "verre",   anim: "vagues",    stinger: "volets" },
  prestige:   { label: "Prestige",       theme: "bordeaux",  font: "cinzel",     style: "carte",   anim: "bokeh",     stinger: "iris" },
  tactique:   { label: "Tactique",       theme: "acier",     font: "blackops",   style: "gta",     anim: "hexa",      stinger: "volets" },
  vapor:      { label: "Vapor 95",       theme: "vapor",     font: "righteous",  style: "retro",   anim: "synthwave", stinger: "pixels" },
  crepuscule: { label: "Crépuscule",     theme: "crepuscule",font: "teko",       style: "pilule",  anim: "aurore",    stinger: "eclat" },
  esport:     { label: "Esport",         theme: "esport",    font: "teko",       style: "plein",   anim: "bandes",    stinger: "chevrons" },
  cosmos:     { label: "Cosmos",         theme: "cosmos",    font: "orbitron",   style: "holo",    anim: "etoiles",   stinger: "iris" },
  halloween:  { label: "Halloween",      theme: "citrouille",font: "creepster",  style: "contour", anim: "braises",   stinger: "eclat" },
  noel:       { label: "Noël",           theme: "noel",      font: "cinzel",     style: "carte",   anim: "bokeh",     stinger: "rideau" },
  plage:      { label: "Plage",          theme: "ete",       font: "righteous",  style: "pilule",  anim: "vagues",    stinger: "bulles" },
  cocon:      { label: "Cocon",          theme: "cosy",      font: "montserrat", style: "verre",   anim: "bokeh",     stinger: "iris" },
  kawaii:     { label: "Kawaii",         theme: "kawaii",    font: "bangers",    style: "pilule",  anim: "etoiles",   stinger: "bulles" },
  glamour:    { label: "Glamour",        theme: "rosegold",  font: "cinzel",     style: "minimal", anim: "bokeh",     stinger: "losange" },
  glacier:    { label: "Glacier",        theme: "glacier",   font: "audiowide",  style: "verre",   anim: "aurore",    stinger: "losange" },
  stade:      { label: "Jour de match",  theme: "pelouse",   font: "teko",       style: "plein",   anim: "bandes",    stinger: "barres" },
  manga:      { label: "Manga",          theme: "encre",     font: "bangers",    style: "contour", anim: "formes",   stinger: "chevrons" },
  quiz:       { label: "Plateau télé",   theme: "saphir",    font: "bebas",      style: "carte",   anim: "hexa",      stinger: "rideau" },
};

// Animations d'entrée des alertes (alertes.html?anim=…)
window.BL_ALERT_ANIMS = {
  glisse: "Glisse", pop: "Pop", gta: "Mission GTA", bandeau: "Bandeau",
  zoom: "Zoom choc", glitch: "Glitch", chute: "Chute rebond", flip: "Retournement 3D",
};

// Applique le thème + la police demandés dans l'URL aux variables CSS et renvoie le thème.
window.blTheme = function (q) {
  const base = window.BL_THEMES[q.get("theme")] || window.BL_THEMES.sunset;
  const t = { ...base };
  for (const k of ["c1", "c2", "c3", "bg1", "bg2", "sub"]) if (q.get(k)) t[k] = "#" + q.get(k).replace("#", "");
  const root = document.documentElement.style;
  for (const k of ["c1", "c2", "c3", "bg1", "bg2", "sub"]) root.setProperty(`--${k}`, t[k]);
  const f = window.BL_FONTS[q.get("font")] || window.BL_FONTS.impact;
  if (f.g && !document.querySelector(`link[data-font="${f.g}"]`)) {
    const l = document.createElement("link");
    l.rel = "stylesheet"; l.dataset.font = f.g;
    l.href = `https://fonts.googleapis.com/css2?family=${f.g}&display=swap`;
    document.head.appendChild(l);
  }
  root.setProperty("--font-title", f.title);
  root.setProperty("--font-body", '"Bahnschrift", "Segoe UI", sans-serif');
  t.font = f;
  // réglages fins : arrondi des coins (0 = carré, 1 = normal, 2 = très rond) et lueur (0 à 2)
  root.setProperty("--rad", q.get("arrondi") ?? 1);
  const glow = parseFloat(q.get("lueur") || 0);
  if (glow > 0) {
    root.setProperty("--glow", glow);
    const apply = () => document.body && document.body.classList.add("bl-glow");
    document.body ? apply() : addEventListener("DOMContentLoaded", apply);
  }
  return t;
};

window.blRgba = function (hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

# Assemble le dashboard du BL Hub et le configurateur OBS en une seule appli : hub/public/app.html
# À relancer après chaque modification de configurateur.html ou hub/public/dashboard.html :  python outils/build_app.py
import os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))).replace("\\", "/") + "/"
dash = open(ROOT + "hub/public/dashboard.html", encoding="utf-8").read()
conf = open(ROOT + "configurateur.html", encoding="utf-8").read()

# onglets propres à l'appli (Apparence, Outils, Statistiques) : un fichier, trois blocs
extras = open(ROOT + "outils/app_extras.html", encoding="utf-8").read()
sync_js = open(ROOT + "outils/app_sync.js", encoding="utf-8").read()
ex_css, ex_rest = extras.split("<!--css-->", 1)[1].split("<!--sections-->", 1)
ex_sections, ex_js = ex_rest.split("<!--js-->", 1)

def between(s, a, b, start=0):
    i = s.index(a, start) + len(a)
    return s[i:s.index(b, i)]

# ---------- CSS ----------
dash_css = between(dash, "<style>", "</style>")
conf_css = between(conf, "<style>", "</style>")
# du configurateur on ne garde que ses composants propres (le reste existe déjà côté dashboard)
# commentaires retirés (sinon ils collent au sélecteur suivant), animations @keyframes gardées telles quelles
conf_css = re.sub(r"/\*.*?\*/", "", conf_css, flags=re.S)
keep = re.findall(r"@keyframes [\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*\s*\}", conf_css)
conf_css = re.sub(r"@keyframes [\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*\s*\}", "", conf_css)
for rule in re.findall(r"[^{}]+\{[^{}]*\}", conf_css):
    sel = rule.split("{")[0].strip()
    if any(sel.startswith(k) for k in (".grid", ".scene", ".theme", ".sw", ".item", ".eye", ".toggles", "details summary", ".stylecard", ".preview", ".wstyle-row",
                                       ".packs", ".pack", ".bgprev", ".stingers", ".stingercard", ".dest", ".onair",
                                       ".np", ".ctrl", ".counters", ".counterbox", ".tpl", ".swrow",
                                       ".mixer", ".meter", ".chips", ".chip2", ".scenechecks", ".groups", ".luma", ".scenetiles", ".stile", ".pad", ".libgrid", ".libitem", ".sdgroup", ".sdrow", ".eqrow", ".ttmode", ".ttsteps")):
        keep.append(rule.strip())
extra_css = """
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 6px; }
  nav .sep { width: 1px; background: var(--line); margin: 8px 4px; flex: none; }
  nav .grp { font-size: 10px; color: var(--mute); text-transform: uppercase; letter-spacing: .1em; align-self: center; padding: 0 4px 0 8px; white-space: nowrap; }
  .obs-note { display: none; background: rgba(229,72,77,.1); border: 1px solid rgba(229,72,77,.4); color: #f3b5b7; border-radius: 8px; padding: 10px; margin-bottom: 10px; }
  body:not(.obs-on) .needs-obs .obs-note { display: block; }
  body:not(.obs-on) .needs-obs .obs-body { opacity: .35; pointer-events: none; }
  .row > label { flex: 0 0 150px; }

  /* ===== BL Studio v3 : régie de stream. Rail d'espaces à gauche, onglets en haut, barre d'état en bas.
     Les couleurs d'accent suivent la DA de la chaîne (variables posées par paintStudio). ===== */
  :root { --font-ui: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
    --font-display: "Bahnschrift", "DIN Alternate", "Segoe UI", sans-serif;
    --hi: #fae664; --acc: #de9425; --acc2: #cc4308; --tb1: #1a0b06; --tb2: #070302; --on-acc: #1a0f05;
    --bg: color-mix(in srgb, var(--tb2) 30%, #0f1115);
    --rail: color-mix(in srgb, var(--tb2) 45%, #090a0d);
    --panel: color-mix(in srgb, var(--tb1) 14%, #181b21);
    --panel2: color-mix(in srgb, var(--tb1) 12%, #21252d);
    --line: color-mix(in srgb, var(--acc) 7%, #2a2e37);
    --field: color-mix(in srgb, var(--tb2) 40%, #0c0d11);
    --txt: #e9ecf1; --mute: #8f97a4; --tally: #ff3b30; --rail-w: 88px; --top: 56px; --status: 30px; }
  html, body { font: 13.5px/1.5 var(--font-ui); background: var(--bg); color: var(--txt); }
  body { min-height: 100vh; }
  .shell { display: grid; grid-template-columns: var(--rail-w) minmax(0, 1fr); min-height: 100vh; }

  /* rail : les 4 espaces de travail */
  .rail { position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; gap: 4px; padding: 12px 8px 10px;
    background: var(--rail); border-right: 1px solid var(--line); min-width: 0; }
  .rail .brand { display: grid; place-items: center; padding: 0 0 12px; margin-bottom: 6px; border-bottom: 1px solid var(--line); }
  .rail .brand img { width: 44px; height: 44px; border-radius: 12px; object-fit: cover; display: block; outline: 2px solid transparent; outline-offset: 2px; }
  .rail button { position: relative; display: grid; justify-items: center; gap: 5px; width: 100%; padding: 10px 2px 8px; border: 0; border-radius: 12px;
    background: none; color: var(--mute); font: 600 11.5px/1.2 var(--font-display); font-stretch: 92%; cursor: pointer; }
  .rail button svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
  .rail button:hover { color: var(--txt); background: rgba(255,255,255,.05); }
  .rail button.on { color: var(--txt); background: color-mix(in srgb, var(--acc) 17%, transparent); }
  .rail button.on svg { color: var(--acc); }
  .rail .grow { flex: 1; }
  .badge { position: absolute; top: 5px; right: 12px; min-width: 17px; height: 17px; padding: 0 5px; border-radius: 9px; display: grid; place-items: center;
    background: var(--acc); color: var(--on-acc); font: 700 10.5px/1 var(--font-ui); font-variant-numeric: tabular-nums; }
  .badge.alert { background: var(--ko); color: #fff; }
  .badge[hidden] { display: none; }

  /* barre du haut : espace courant, ses onglets, recherche, état du direct */
  .mainwrap { min-width: 0; display: flex; flex-direction: column; min-height: 100vh; }
  .topbar { position: sticky; top: 0; z-index: 6; height: var(--top); display: flex; flex-wrap: nowrap; align-items: center; gap: 14px; padding: 0 18px 0 22px;
    background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); }
  .topbar h1 { margin: 0; font: 700 19px/1 var(--font-display); font-stretch: 87.5%; white-space: nowrap; }
  .topbar .grow { flex: 1 1 0; min-width: 0; }
  .topbar > :not(nav, .grow, .scenechip) { flex: none; }
  nav.tabs { display: none; align-self: stretch; gap: 0; padding: 0; margin: 0; border: 0; background: none; position: static; top: auto; height: auto;
    flex: 0 1 auto; min-width: 0; overflow: auto hidden; scrollbar-width: none; }
  nav.tabs::-webkit-scrollbar { display: none; }
  nav.tabs.on { display: flex; }
  nav.tabs button { position: relative; display: flex; align-items: center; gap: 7px; height: 100%; padding: 0 12px; border: 0; border-bottom: 2px solid transparent;
    background: none; color: var(--mute); font: 500 14px/1 var(--font-display); font-stretch: 92%; white-space: nowrap; cursor: pointer; width: auto; border-radius: 0; }
  nav.tabs button svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  nav.tabs button:hover { color: var(--txt); background: none; }
  nav.tabs button.on { color: var(--txt); font-weight: 600; border-bottom-color: var(--acc); background: none; }
  nav.tabs button.on svg { color: var(--acc); }
  nav.tabs button.on::before { content: none; }
  nav.tabs .badge { position: static; margin-left: 2px; }
  .searchbtn { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--line);
    background: var(--field); color: var(--mute); cursor: pointer; white-space: nowrap; }
  .searchbtn:hover { border-color: var(--acc); color: var(--txt); }
  .searchbtn svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
  kbd { font: 600 10.5px/1 var(--font-ui); padding: 3px 5px; border-radius: 4px; border: 1px solid var(--line); color: var(--mute); background: var(--panel); }
  .scenechip { color: var(--mute); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .scenechip b { color: var(--txt); font-weight: 600; }
  .livepill { display: inline-flex; align-items: center; gap: 8px; padding: 5px 12px; border-radius: 99px; white-space: nowrap;
    background: var(--panel); border: 1px solid var(--line); color: var(--mute); font: 600 12.5px/1.3 var(--font-display); font-variant-numeric: tabular-nums; }
  .livepill::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #5a5f69; }
  .livepill.on { color: #fff; background: color-mix(in srgb, var(--tally) 22%, var(--panel)); border-color: color-mix(in srgb, var(--tally) 60%, transparent); }
  .livepill.on::before { background: var(--tally); box-shadow: 0 0 8px var(--tally); animation: blpulse 1.4s ease-in-out infinite; }
  @keyframes blpulse { 50% { opacity: .3; } }
  #topGo.stop { background: var(--tally); border-color: var(--tally); color: #fff; }
  /* voyant « à l'antenne » : quand le live tourne, le filet du haut et le logo passent au rouge, comme le tally d'une régie */
  body.onair .topbar { border-bottom-color: var(--tally); box-shadow: 0 1px 0 var(--tally), 0 6px 22px -8px var(--tally); }
  body.onair .rail .brand img { outline-color: var(--tally); }

  /* sommaire de la page : un saut par section */
  .toc { position: sticky; top: var(--top); z-index: 5; display: flex; gap: 6px; padding: 9px 22px; overflow: auto hidden; scrollbar-width: none;
    background: color-mix(in srgb, var(--bg) 92%, transparent); backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); }
  .toc::-webkit-scrollbar { display: none; }
  .toc:empty { display: none; }
  .toc button { flex: none; padding: 4px 11px; border-radius: 99px; border: 1px solid var(--line); background: none; color: var(--mute); font-size: 12.5px; cursor: pointer; white-space: nowrap; }
  .toc button:hover { color: var(--txt); border-color: var(--acc); }
  .toc button.on { color: var(--on-acc); background: var(--acc); border-color: var(--acc); font-weight: 600; }
  main { flex: 1; padding: 20px 22px 40px; max-width: 1360px; width: 100%; margin: 0; }
  main :is(h3, p, summary) { scroll-margin-top: calc(var(--top) + 62px); }

  /* barre d'état : connexions, session, version */
  .statusbar { position: sticky; bottom: 0; z-index: 6; height: var(--status); display: flex; align-items: center; gap: 14px; padding: 0 12px 0 16px;
    background: var(--rail); border-top: 1px solid var(--line); color: var(--mute); font-size: 11.5px; white-space: nowrap; overflow: hidden; }
  .statusbar .lights { display: flex; flex-wrap: nowrap; gap: 14px; margin: 0; min-width: 0; overflow: hidden; }
  .statusbar b { color: var(--txt); font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
  .statusbar .grow { flex: 1; }
  .light { background: none; padding: 0; border-radius: 0; font-size: 11.5px; color: var(--mute); gap: 6px; white-space: nowrap; }
  .light i { width: 7px; height: 7px; flex: none; }
  .light:hover { color: var(--txt); }
  .iconbtn { width: 22px; height: 22px; border-radius: 6px; border: 1px solid var(--line); background: var(--panel); color: var(--txt); cursor: pointer; flex: none; font-size: 12px; line-height: 1; padding: 0; }
  .iconbtn:hover { border-color: var(--acc); }
  .toast { bottom: calc(var(--status) + 14px); }
  #updBanner { bottom: calc(var(--status) + 14px); }

  /* mode Simple : tout ce qui est marqué « avancé » disparaît (le mode Complet le remontre) */
  body.simple [data-adv] { display: none !important; }
  .level { display: inline-flex; border: 1px solid var(--line); border-radius: 7px; overflow: hidden; flex: none; }
  .level button { border: 0; background: none; color: var(--mute); font: 600 11.5px/1 var(--font-ui); padding: 5px 10px; cursor: pointer; }
  .level button.on { background: var(--acc); color: var(--on-acc); }
  /* accueil : les étapes avant le live */
  .home { max-width: 640px; margin: 4vh auto 0; }
  .home h2 { margin: 0 0 4px; font: 700 34px/1.1 var(--font-display); font-stretch: 87.5%; }
  .homelead { margin: 0 0 18px; color: var(--mute); font-size: 15px; }
  .steps { list-style: none; margin: 0 0 18px; padding: 0; display: grid; gap: 8px; counter-reset: step; }
  .steps li { counter-increment: step; display: flex; align-items: center; gap: 14px; padding: 14px 16px; border-radius: 12px; background: var(--panel); border: 1px solid var(--line); }
  .steps .dot { flex: none; width: 34px; height: 34px; margin: 0; border-radius: 50%; display: grid; place-items: center; background: var(--panel2); border: 1px solid var(--line);
    color: var(--mute); font: 700 15px/1 var(--font-display); font-style: normal; }
  .steps .dot::before { content: counter(step); }
  .steps li.ok { border-color: color-mix(in srgb, var(--ok) 45%, var(--line)); }
  .steps li.ok .dot { background: var(--ok); border-color: var(--ok); color: #06210f; }
  .steps li.ok .dot::before { content: "✓"; }
  .steps li div { flex: 1; min-width: 0; display: grid; gap: 1px; }
  .steps li b { font-size: 16px; }
  .steps li span { color: var(--mute); }
  .steps li.ok .btn { background: none; color: var(--mute); }
  .homego { width: 100%; padding: 16px; font: 700 20px/1 var(--font-display); border-radius: 12px; }
  .homego.stop { background: var(--tally); border-color: var(--tally); color: #fff; }
  .homego:disabled { opacity: .45; cursor: not-allowed; }
  #homeHint { text-align: center; margin: 8px 0 0; }
  @media (max-width: 760px) { .steps li { flex-wrap: wrap; } .home h2 { font-size: 26px; } .level button { padding: 5px 7px; } }

  /* recherche (Ctrl+K) : aller à une page ou à une section */
  .pal { position: fixed; inset: 0; z-index: 60; display: grid; justify-items: center; align-content: start; padding-top: 12vh; background: rgba(4,5,8,.6); backdrop-filter: blur(3px); }
  .pal[hidden] { display: none; }
  .palbox { width: min(580px, calc(100vw - 32px)); border-radius: 14px; background: var(--panel); border: 1px solid var(--line); box-shadow: 0 30px 80px rgba(0,0,0,.6); overflow: hidden; }
  .palbox input { width: 100%; padding: 14px 16px; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; background: none; font-size: 15px; outline: none; }
  .pallist { max-height: 46vh; overflow: auto; padding: 6px; margin: 0; list-style: none; }
  .pallist li { display: flex; align-items: baseline; gap: 10px; padding: 8px 10px; border-radius: 8px; cursor: pointer; }
  .pallist li small { margin-left: auto; color: var(--mute); white-space: nowrap; }
  .pallist li.on { background: color-mix(in srgb, var(--acc) 18%, transparent); }
  .pallist .none { color: var(--mute); cursor: default; }

  /* OBS non connecté : la page reste lisible, un bandeau propose de le connecter */
  .obs-note { align-items: center; gap: 12px; background: color-mix(in srgb, var(--warn) 9%, var(--panel)); border: 1px solid color-mix(in srgb, var(--warn) 40%, transparent);
    color: var(--txt); border-radius: 10px; padding: 10px 14px; margin-bottom: 14px; }
  body:not(.obs-on) .needs-obs .obs-note { display: flex; }
  .obs-note span { flex: 1; }
  body:not(.obs-on) .needs-obs .obs-body { opacity: .45; }

  /* composants */
  h3 { display: flex; align-items: center; gap: 9px; margin: 28px 0 10px; font: 600 16px/1.3 var(--font-display); font-stretch: 87.5%; text-transform: none; letter-spacing: 0; color: var(--txt); }
  main section > h3::before, main .obs-body > h3::before { content: ""; width: 3px; height: 15px; border-radius: 2px; background: var(--acc); flex: none; }
  h3:first-child, .card > h3:first-child { margin-top: 0; }
  .card > h3 { font-size: 14.5px; }
  .card { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; margin-bottom: 10px; }
  .hint { color: var(--mute); }
  .btn { background: var(--panel2); border: 1px solid var(--line); border-radius: 8px; padding: 7px 14px; transition: border-color .15s, background-color .15s; }
  .btn:hover { border-color: var(--acc); }
  .btn.primary { background: var(--acc); color: var(--on-acc); border: 1px solid var(--acc); font-weight: 700; }
  .btn.primary:hover { background: color-mix(in srgb, var(--acc) 84%, #fff); }
  .btn.small { padding: 4px 10px; border-radius: 7px; }
  input[type=text], input[type=password], input[type=number], select, textarea { background: var(--field); border: 1px solid var(--line); border-radius: 8px; padding: 7px 10px; }
  :is(input[type=text], input[type=password], input[type=number], select, textarea):hover { border-color: color-mix(in srgb, var(--acc) 35%, var(--line)); }
  input[type=checkbox], input[type=range] { accent-color: var(--acc); }
  :is(button, .btn, input, select, textarea, summary, .theme, .stylecard, .pack, .tplcard):focus-visible { outline: 2px solid var(--hi); outline-offset: 2px; }
  .theme { background: var(--panel); border-color: var(--line); }
  .theme.on, .stylecard.on, .stingercard.on, .tplcard.on { border-color: var(--acc); box-shadow: 0 0 0 1px var(--acc) inset; }
  .stylecard { background: var(--field); border-color: var(--line); }
  .eye.on { background: color-mix(in srgb, var(--acc) 22%, transparent); border-color: var(--acc); }
  .scene.live { border-color: var(--tally); box-shadow: inset 4px 0 0 var(--tally); }
  .stat .k, th { text-transform: none; letter-spacing: 0; font-size: 12px; }
  .stat .v, .kv b, .kpi b, .hero-main .big { font-family: var(--font-display); font-stretch: 87.5%; }
  .hero-main, .kv, .kpis { border-radius: 10px; }
  .list .val { color: var(--hi); }
  .cm.ev { background: color-mix(in srgb, var(--acc) 10%, transparent); border-left-color: var(--acc); }
  .toast { background: var(--panel2); color: var(--txt); border: 1px solid var(--acc); border-radius: 10px; padding: 10px 18px; box-shadow: 0 10px 30px rgba(0,0,0,.45); }
  .tag.bot { background: var(--acc); color: var(--on-acc); }
  #chat, .console { height: calc(100vh - var(--top) - var(--status) - 150px); }

  /* dock OBS étroit : rail d'icônes, onglets défilants */
  @media (max-width: 900px) { .scenechip, .searchbtn span, .searchbtn kbd { display: none; } .topbar h1 { display: none; } }
  @media (max-width: 760px) {
    :root { --rail-w: 52px; }
    .rail { padding: 8px 4px; }
    .rail .brand img { width: 34px; height: 34px; border-radius: 9px; }
    .rail button { padding: 10px 0; font-size: 0; gap: 0; }
    .badge { right: 2px; top: 2px; }
    .topbar { padding: 0 10px; gap: 8px; }
    .toc { padding: 8px 10px; }
    main { padding: 14px 12px 32px; }
    .row > label { flex-basis: 110px; }
    .statusbar #brandName, .statusbar #uptime, .statusbar #appVer { display: none; }
    #topGo { padding: 6px 10px; }
    .livepill { font-size: 0; gap: 0; padding: 8px; }
    .searchbtn { padding: 0 8px; }
  }
  @media (prefers-reduced-motion: reduce) { *, *::before { animation: none !important; transition: none !important; } }
"""
css = dash_css + "\n  /* --- configurateur OBS --- */\n  " + "\n  ".join(keep) + extra_css + ex_css

# ---------- Sections ----------
dash_main = between(dash, "<main>", "</main>")
conf_main = between(conf, "<main>", "  </main>")
conf_login = between(conf, '<div id="login" class="card" style="margin:10px">', "\n</div>\n\n<div id=\"app\"")

# chaque section OBS reçoit un bandeau « connecte OBS » et son contenu est enveloppé
def wrap_obs(m):
    sid, inner = m.group(1), m.group(2)
    on = ' class="on"' if False else ""
    return (f'<section id="{sid}" class="needs-obs">\n      <div class="obs-note"><span>OBS n\'est pas connecté : cette page affiche et pilote ce qui se trouve dans OBS.</span><button class="btn small primary" data-goto="conn">Connecter OBS</button></div>\n'
            f'      <div class="obs-body">{inner}</div>\n    </section>')
conf_main = re.sub(r'<section id="(tab-[\w]+)"(?: class="on")?>(.*?)</section>', wrap_obs, conf_main, flags=re.S)

# carte OBS dans l'onglet Connexions
obs_card = f'''      <div class="card"><h3><span class="tag" style="background:#302e31">OBS</span> OBS Studio</h3>
{conf_login.replace('<h3>Connexion à OBS</h3>', '').replace('style="margin:10px"', '')}
        <p class="hint" id="obsInfo"></p></div>'''
dash_main = dash_main.replace('''      <div class="card"><h3><span class="tag tw">TWITCH</span> Twitch</h3>''', obs_card + '''
      <div class="card"><h3><span class="tag tw">TWITCH</span> Twitch</h3>''', 1)

ICONS = {
  "scenes": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/>',
  "musique": '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  "audio": '<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  "sons": '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><path d="M15 14v5M17.5 15.5v2M13 16v1M20 16v1"/>',
  "logs": '<path d="M4 5h16v14H4z"/><path d="M7 9l3 3-3 3M12 15h5"/>',
  "streamdeck": '<rect x="3" y="5" width="18" height="14" rx="2.5"/><rect x="6" y="8" width="3" height="3" rx=".5"/><rect x="10.5" y="8" width="3" height="3" rx=".5"/><rect x="15" y="8" width="3" height="3" rx=".5"/><rect x="6" y="13" width="3" height="3" rx=".5"/><rect x="10.5" y="13" width="3" height="3" rx=".5"/><rect x="15" y="13" width="3" height="3" rx=".5"/>',
  "diffusion": '<circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
  "stats": '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  "chat": '<path d="M4 5h16v11H9l-5 4z"/>',
  "alerts": '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
  "bot": '<rect x="5" y="8" width="14" height="11" rx="2"/><path d="M12 4v4M9.5 13h.01M14.5 13h.01"/>',
  "games": '<path d="M7 8h10a5 5 0 0 1 5 5 3 3 0 0 1-5.4 1.8L15 13H9l-1.6 1.8A3 3 0 0 1 2 13a5 5 0 0 1 5-5zM7 10.5v3M5.5 12h3M16 11h.01M18 13h.01"/>',
  "board": '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8"/>',
  "identite": '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16a3 3 0 0 1 6 0M14 10h4M14 14h3"/>',
  "da": '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.2-1.6-.4-1 .3-2.4 1.6-2.4H17a4 4 0 0 0 4-4c0-5.5-4-10-9-10z"/><path d="M7.5 11h.01M10.5 7.5h.01M15 8h.01"/>',
  "widgets": '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  "textes": '<path d="M5 7V4h14v3M12 4v16M9 20h6"/>',
  "transitions": '<path d="M7 4h5L7 20H2zM17 4h5l-5 16h-5z"/>',
  "conn": '<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5"/>',
}
ICONS.update({
  "deroule": '<path d="M8 6h12M8 12h12M8 18h8"/><circle cx="4" cy="6" r="1.3"/><circle cx="4" cy="12" r="1.3"/><circle cx="4" cy="18" r="1.3"/>',
  "moderation": '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
  "tirages": '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M4 13h16M12 9v11M12 9c-2-4-6-3-5-1s5 1 5 1zm0 0c2-4 6-3 5-1s-5 1-5 1z"/>',
  "demandes": '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  "analyse": '<path d="M4 19h16M5 15l4-5 4 3 6-8"/>',
  "voix": '<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11"/>',
  "sondages": '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  "telecommande": '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18h2"/>',
  "check": '<path d="M4 7l2 2 3-3M4 14l2 2 3-3"/><path d="M12 8h8M12 15h8"/>',
  "auto": '<path d="M13 3L5 13h6l-1 8 8-10h-6z"/>',
  "acces": '<circle cx="12" cy="5" r="2"/><path d="M5 9h14M12 9v6M9 21l3-6 3 6"/>',
  "bureau": '<rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="4" rx="1.5"/><rect x="13" y="10" width="8" height="10" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/>',
  "filtres": '<path d="M4 6h16M7 12h10M10 18h4"/>',
  "capture": '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>',
  "video": '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10.5l6-3v9l-6-3z"/>',
  "raccourcis": '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7 14h10"/>',
  "profils": '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  "regie": '<rect x="3" y="4" width="13" height="9" rx="1.5"/><rect x="18" y="4" width="3.5" height="9" rx="1"/><path d="M5 17h6M5 20h10M15 17h5"/>',
  "infos": '<path d="M4 6h16M4 12h10M4 18h7"/><path d="M17 15l3 3-3 3"/>',
  "visuels": '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 9"/>',
  "histo": '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  "outils": '<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3L15 12l-3-3z"/>',
  "apparence": '<circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
  "accueil": '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/>',
  "sp-direct": '<rect x="3" y="6" width="18" height="12" rx="3"/><circle cx="12" cy="12" r="2.6"/>',
  "sp-public": '<circle cx="9" cy="9" r="3"/><path d="M3 19a6 6 0 0 1 12 0"/><path d="M16 6.5a3 3 0 0 1 0 5.6M18 19a6 6 0 0 0-2.5-4.9"/>',
  "sp-look": ICONS["da"],
  "sp-reglages": '<path d="M5 4v6M5 14v6M12 4v2M12 10v10M19 4v9M19 17v3"/><circle cx="5" cy="12" r="2"/><circle cx="12" cy="8" r="2"/><circle cx="19" cy="15" r="2"/>',
})
# 4 espaces, classés par moment d'usage ; chaque espace a ses onglets dans la barre du haut
SPACES = [
  ("direct", "En direct", [("accueil", "Accueil"), ("check", "Avant le live"), ("deroule", "Déroulé du live"), ("bureau", "Mon bureau"), ("regie", "Régie"), ("stats", "Tableau de bord"), ("analyse", "Analyse"), ("infos", "Infos du live"), ("histo", "Statistiques"), ("scenes", "Scènes"), ("chat", "Chat"), ("audio", "Audio"), ("sons", "Sons"), ("musique", "Musique"), ("filtres", "Filtres"), ("capture", "Enregistrement"), ("outils", "Outils")]),
  ("public", "Communauté", [("alerts", "Alertes"), ("bot", "Bot"), ("voix", "Voix"), ("sondages", "Sondages et prédictions"), ("moderation", "Modération"), ("tirages", "Tirages au sort"), ("demandes", "Demandes de musique"), ("games", "Mini-jeux"), ("board", "Classement")]),
  ("look", "Habillage", [("identite", "Identité"), ("da", "DA & animations"), ("widgets", "Widgets"), ("textes", "Textes"), ("transitions", "Transitions"), ("visuels", "Visuels")]),
  ("reglages", "Réglages", [("conn", "Connexions"), ("diffusion", "Diffusion"), ("video", "Vidéo et encodage"), ("profils", "Profils et sauvegarde"), ("auto", "Automatisations"), ("apparence", "Apparence"), ("acces", "Accessibilité"), ("telecommande", "Télécommande"), ("raccourcis", "Raccourcis"), ("streamdeck", "Stream Deck"), ("logs", "Journal")]),
]
# mode Simple : seuls ces onglets restent visibles ; le mode Complet montre tout
SIMPLE = {"accueil", "stats", "scenes", "chat", "alerts", "identite", "da", "conn", "diffusion", "apparence", "infos", "regie", "bureau", "check", "acces", "bot", "audio", "deroule"}
def svg(name):
    return f'<svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>'
rail = "\n".join(f'  <button data-space="{sid}" title="{label}">{svg("sp-" + sid)}<span>{label}</span><i class="badge" hidden></i></button>' for sid, label, _ in SPACES)
tabs = "\n".join(
    f'<nav class="tabs" data-space="{sid}" aria-label="{label}">\n' + "\n".join(
        f'  <button data-tab="{tab}" title="{tl}"{" class=\"on\"" if tab == "stats" else ""}{"" if tab in SIMPLE else " data-adv"}>{svg(tab)}<span>{tl}</span><i class="badge" hidden></i></button>' for tab, tl in pages)
    + "\n</nav>" for sid, label, pages in SPACES)
_all = [t for _, _, pages in SPACES for t, _ in pages]
assert sorted(_all) == sorted(k for k in ICONS if not k.startswith("sp-")), "un onglet n'est rangé dans aucun espace"

# ---------- Scripts ----------
dash_js = between(dash, "<script>", "</script>")
conf_js = between(conf, "<script>", "</script>")

# navigation commune : on retire celles des deux pages
dash_js = re.sub(r"// ---------- Navigation ----------\ndocument\.querySelectorAll\(\"nav button\"\).*?\}\);\n", "", dash_js, flags=re.S)
conf_js = re.sub(r"// ---------- Navigation ----------\ndocument\.querySelectorAll\(\"nav button\"\).*?\}\);\n", "", conf_js, flags=re.S)

# statut OBS : voyant dans l'en-tête + classe sur <body> au lieu de cacher/montrer l'appli
conf_js = conf_js.replace(
    'function setStatus(t, ok) { $("status").textContent = t; $("status").classList.toggle("ok", !!ok); }',
    'function setStatus(t, ok) { const l = $("obsLight"); l.className = "light " + (ok ? "on" : /Connexion/.test(t) ? "connecting" : "error"); $("obsInfo").textContent = t; document.body.classList.toggle("obs-on", !!ok); }')
conf_js = conf_js.replace('$("login").hidden = true; $("app").hidden = false;', '')
conf_js = conf_js.replace('$("login").hidden = false; $("app").hidden = true;', '')
# même origine que le Hub : plus besoin de l'adresse complète
conf_js = conf_js.replace('fetch("http://127.0.0.1:3939/api/stinger"', 'fetch("/api/stinger"')

# connexion automatique : le Hub lit le mot de passe dans la config locale d'obs-websocket
conf_js = conf_js.replace(
    '''try { $("pwd").value = localStorage.getItem(soft === "slobs" ? "bl_sl_token" : "bl_pwd") || ""; $("port").value = localStorage.getItem(soft === "slobs" ? "bl_sl_port" : "bl_port") || (soft === "slobs" ? 59650 : 4455); } catch {}
if ($("pwd").value) connect();''',
    '''try { $("pwd").value = localStorage.getItem(soft === "slobs" ? "bl_sl_token" : "bl_pwd") || ""; $("port").value = localStorage.getItem(soft === "slobs" ? "bl_sl_port" : "bl_port") || (soft === "slobs" ? 59650 : 4455); } catch {}
(async () => {
  if (soft === "slobs") { if ($("pwd").value) connect(); else setStatus("Streamlabs : colle le jeton du contrôle à distance (Connexions)"); return; }
  try {
    const a = await (await fetch("/api/obs/auth", { headers: { "X-BL": "1" } })).json();
    if (!a.enabled) { setStatus("Serveur WebSocket d'OBS désactivé (Outils > Paramètres du serveur WebSocket)"); return; }
    $("port").value = a.port; if (a.password) $("pwd").value = a.password;
  } catch {}
  connect();
})();''')
assert "/api/obs/auth" in conf_js
assert '$("status")' not in conf_js and "nav button" not in dash_js + conf_js

shared_nav_js = r'''
// ---------- liens vers l'extérieur : dans le navigateur par défaut de la personne, là où ses comptes sont déjà connectés ----------
(() => {
  const native = window.open.bind(window);
  window.blNativeOpen = native;   // pour les fenêtres de l'appli elle-même (fenêtres détachées du bureau)
  const outside = u => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) ? x : null; } catch { return null; } };
  async function openOut(u) {
    const x = outside(u); if (!x) return false;
    const url = x.host === location.host ? x.pathname + x.search + x.hash : x.href;
    try { const r = await fetch("/api/open", { method: "POST", headers: { "X-BL": "1", "Content-Type": "application/json" }, body: JSON.stringify({ url }) }); if (r.ok) return true; } catch {}
    native(u, "_blank", "noopener");   // le Hub a refusé ou ne répond pas : on ouvre quand même, ici
    return false;
  }
  window.open = (u, ...rest) => { if (u && outside(u)) { openOut(u); return null; } return native(u, ...rest); };
  document.addEventListener("click", e => {
    const a = e.target.closest("a[href]");
    if (!a || e.defaultPrevented || a.hasAttribute("download")) return;
    const x = outside(a.getAttribute("href"));
    if (!x || (x.host === location.host && a.target !== "_blank")) return;
    e.preventDefault(); openOut(a.href);
  });
})();
// ---------- Navigation : espaces (rail), onglets (barre du haut), sommaire de page, recherche ----------
(() => {
  const $ = id => document.getElementById(id);
  const tabBtn = t => document.querySelector(`nav.tabs button[data-tab="${t}"]`);
  const spaceOf = t => tabBtn(t)?.closest("nav").dataset.space;
  const lastTab = {};          // dernier onglet ouvert dans chaque espace
  let current = "stats";
  const tip = t => { const el = $("toast"); el.textContent = t; el.classList.add("on"); clearTimeout(tip.t); tip.t = setTimeout(() => el.classList.remove("on"), 2600); };

  // ---------- niveau de détail : Simple (l'essentiel) ou Complet (tout) ----------
  // sections avancées à l'intérieur des pages gardées en mode Simple : le titre et ce qui le suit jusqu'au titre suivant
  const ADV = { diffusion: ["Pilote automatique", "YouTube et autres"], scenes: ["Créer une scène", "Canevas vertical"], da: ["Look des widgets", "Animation des fonds"],
    conn: ["Overlays à ajouter", "Tester les alertes"], alerts: ["Par type d'alerte"] };
  for (const [tab, titles] of Object.entries(ADV)) document.querySelectorAll(`#tab-${tab} h3`).forEach(h => {
    if (h.closest(".card") || !titles.some(t => h.textContent.trim().startsWith(t))) return;
    for (let el = h; el && (el === h || el.tagName !== "H3"); el = el.nextElementSibling) el.setAttribute("data-adv", "");
  });
  function level() { try { return localStorage.getItem("bl_level") === "complet" ? "complet" : "simple"; } catch { return "simple"; } }
  function setLevel(l, quiet) {
    try { localStorage.setItem("bl_level", l); } catch {}
    document.body.classList.toggle("simple", l === "simple");
    document.querySelectorAll(".level button").forEach(b => { b.classList.toggle("on", b.dataset.level === l); b.setAttribute("aria-pressed", b.dataset.level === l); });
    if (l === "simple" && tabBtn(current)?.hasAttribute("data-adv")) go("accueil");
    buildToc();
    if (!quiet) tip(l === "simple" ? "Mode Simple : l'essentiel pour lancer un live" : "Mode Complet : tous les onglets et réglages");
  }
  document.querySelectorAll(".level button").forEach(b => (b.onclick = () => setLevel(b.dataset.level)));
  document.body.classList.toggle("simple", level() === "simple");

  // ---------- accueil : où en est la préparation du live ----------
  function paintHome() {
    const obs = document.body.classList.contains("obs-on");
    const accs = [...document.querySelectorAll("#lights .light.on")].map(l => l.textContent.trim().split(" ")[0]).filter((n, i, a) => n !== "Dons" && a.indexOf(n) === i);
    let tt = ""; try { tt = JSON.parse(localStorage.getItem("bl_tt_mode") || '""'); } catch {}
    const live = $("livePill").classList.contains("on");
    const set = (step, ok) => document.querySelector(`.steps [data-step="${step}"]`).classList.toggle("ok", ok);
    set("obs", obs); set("acc", accs.length > 0); set("tt", tt === "relay" || tt === "key");
    $("homeAcc").textContent = accs.length ? "Connecté : " + accs.join(", ") + "." : "Twitch, TikTok ou YouTube : une seule suffit.";
    $("homeTt").textContent = tt === "relay" ? "Réglé : TikTok part tout seul avec le live." : tt === "key" ? "Réglé. TikTok demande une nouvelle clé à chaque live."
      : "Pas obligatoire. Tu colles une clé, c'est tout.";
    const go = $("homeGo");
    go.disabled = !obs; go.classList.toggle("stop", live);
    go.textContent = live ? "Terminer le live" : "Lancer le live";
    $("homeHint").textContent = !obs ? "Allume d'abord OBS (étape 1)." : live ? "Tu es en direct." : accs.length ? "Tout est prêt." : "Tu peux lancer, mais aucune chaîne n'est connectée (étape 2).";
  }
  $("homeGo").onclick = () => $("topGo").click();
  setInterval(paintHome, 1500);
  // titres de section d'une page (hors titres de cartes)
  const heads = t => [...document.querySelectorAll(`#tab-${t} h3`)].filter(h => !h.closest(".card") && h.offsetParent !== null && h.textContent.trim());
  const label = h => { const c = h.cloneNode(true); c.querySelectorAll(".tag").forEach(t => t.remove());
    return c.textContent.replace(/\s+/g, " ").trim().replace(/\s*\(.*$/, "").slice(0, 42); };

  function buildToc() {
    const hs = heads(current), toc = $("toc");
    toc.innerHTML = "";
    if (hs.length < 3) return;
    hs.forEach(h => {
      const b = document.createElement("button");
      b.textContent = label(h);
      b.onclick = () => h.scrollIntoView({ behavior: "smooth", block: "start" });
      b._h = h; toc.appendChild(b);
    });
    spy();
  }
  // la pastille du sommaire suit la section à l'écran
  function spy() {
    const bs = [...$("toc").children];
    if (!bs.length) return;
    const line = 150;
    let on = bs[0];
    for (const b of bs) if (b._h.getBoundingClientRect().top <= line) on = b;
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) on = bs[bs.length - 1];
    bs.forEach(b => b.classList.toggle("on", b === on));
  }
  addEventListener("scroll", spy, { passive: true });

  function go(tab, { keepScroll = false } = {}) {
    const btn = tabBtn(tab), sec = $("tab-" + tab);
    if (!btn || !sec) return false;
    // une page avancée demandée (recherche, lien) pendant le mode Simple : on passe en Complet plutôt que de la cacher
    if (btn.hasAttribute("data-adv") && level() === "simple") { setLevel("complet", true); tip("Passage en mode Complet pour ouvrir cette page"); }
    const space = spaceOf(tab);
    document.querySelectorAll("nav.tabs button, main > section").forEach(x => x.classList.remove("on"));
    btn.classList.add("on"); sec.classList.add("on");
    document.querySelectorAll("nav.tabs").forEach(n => n.classList.toggle("on", n.dataset.space === space));
    document.querySelectorAll(".rail button[data-space]").forEach(b => {
      b.classList.toggle("on", b.dataset.space === space);
      b.setAttribute("aria-current", b.dataset.space === space ? "page" : "false");
    });
    $("pageTitle").textContent = document.querySelector(`.rail button[data-space="${space}"] span`).textContent;
    document.title = btn.querySelector("span").textContent + " · BL Studio";
    current = tab; lastTab[space] = tab;
    btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    dispatchEvent(new CustomEvent("bl-tab", { detail: tab }));
    if (!keepScroll) scrollTo(0, 0);
    try { localStorage.setItem("bl_tab", tab); } catch {}
    if (location.hash.slice(1) !== tab) history.pushState(null, "", "#" + tab);
    if (tab === "chat") { $("chat").scrollTop = 1e9; unread = 0; paintUnread(); }
    // le contenu de certaines pages arrive après coup (scènes, widgets) : le sommaire est refait une fois rendu
    buildToc(); setTimeout(buildToc, 600);
    return true;
  }
  document.querySelectorAll("nav.tabs button").forEach(b => (b.onclick = () => go(b.dataset.tab)));
  document.querySelectorAll(".rail button[data-space]").forEach(b => (b.onclick = () =>
    go(lastTab[b.dataset.space] || document.querySelector(`nav.tabs[data-space="${b.dataset.space}"] button:not([hidden])`).dataset.tab)));
  // boutons « aller à » posés dans les pages (bandeau OBS…)
  document.addEventListener("click", e => { const g = e.target.closest("[data-goto]"); if (g) go(g.dataset.goto); });
  // précédent / suivant du navigateur
  addEventListener("popstate", () => go(location.hash.slice(1) || "accueil"));
  let start = location.hash.slice(1);
  // page d'ouverture choisie dans Apparence ; sinon, la dernière ouverte
  try { start = start || JSON.parse(localStorage.getItem("bl_ui") || "{}").start || localStorage.getItem("bl_tab"); } catch {}
  if (!go(start || "accueil")) go("accueil");
  setLevel(level(), true); paintHome();

  // ---------- messages non lus sur l'onglet Chat ----------
  let unread = 0, watching = false;
  function paintUnread() {
    for (const el of [tabBtn("chat").querySelector(".badge"), document.querySelector('.rail button[data-space="direct"] .badge')]) {
      el.hidden = !unread || (el.closest(".rail") && spaceOf(current) === "direct");
      el.textContent = unread > 99 ? "99+" : unread;
    }
  }
  setTimeout(() => (watching = true), 4000);   // l'historique chargé à l'ouverture ne compte pas
  new MutationObserver(ms => {
    if (!watching || current === "chat") return;
    unread += ms.reduce((n, m) => n + m.addedNodes.length, 0); paintUnread();
  }).observe($("chat"), { childList: true });
  addEventListener("bl-tab", paintUnread);

  // ---------- pastille d'alerte sur Réglages quand une connexion est en erreur ----------
  const paintErrors = () => {
    const bad = document.querySelectorAll(".statusbar .light.error").length;
    for (const el of [tabBtn("conn").querySelector(".badge"), document.querySelector('.rail button[data-space="reglages"] .badge')]) {
      el.classList.add("alert"); el.hidden = !bad; el.textContent = bad;
    }
  };
  new MutationObserver(paintErrors).observe(document.querySelector(".statusbar .lights"), { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  paintErrors();
  // un voyant de la barre d'état mène aux connexions
  document.querySelector(".statusbar .lights").addEventListener("click", e => { if (e.target.closest(".light")) go("conn"); });

  // ---------- voyant « à l'antenne » ----------
  const pill = $("livePill");
  const tally = () => document.body.classList.toggle("onair", pill.classList.contains("on"));
  new MutationObserver(tally).observe(pill, { attributes: true, attributeFilter: ["class"] });
  tally();

  // ---------- recherche : pages et sections (Ctrl+K) ----------
  const pal = $("pal"), palIn = $("palIn"), palList = $("palList");
  const norm = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  let items = [], sel = 0, shown = [];
  function index() {
    items = [];
    document.querySelectorAll("nav.tabs button").forEach(b => {
      const tab = b.dataset.tab, page = b.querySelector("span").textContent;
      const space = document.querySelector(`.rail button[data-space="${spaceOf(tab)}"] span`).textContent;
      items.push({ tab, text: page, where: space });
      document.querySelectorAll(`#tab-${tab} h3`).forEach(h => {
        const t = label(h); if (t) items.push({ tab, text: t, where: page, h });
      });
      document.querySelectorAll(`#tab-${tab} p > b:first-child, #tab-${tab} summary`).forEach(h => {
        const t = label(h); if (t.length > 3 && h.parentElement.textContent.trim().startsWith(h.textContent.trim())) items.push({ tab, text: t, where: page, h });
      });
    });
    try { items.push(...(window.blActions ? window.blActions() : [])); } catch {}
  }
  function render() {
    const q = norm(palIn.value.trim());
    shown = items.filter(i => !q || norm(i.text + " " + i.where).includes(q)).slice(0, 40);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    palList.innerHTML = "";
    if (!shown.length) { const li = document.createElement("li"); li.className = "none"; li.textContent = "Aucune page ni section ne correspond."; palList.appendChild(li); return; }
    shown.forEach((i, n) => {
      const li = document.createElement("li"), s = document.createElement("small");
      li.textContent = i.text; s.textContent = i.where; li.appendChild(s);
      li.className = n === sel ? "on" : ""; li.setAttribute("role", "option");
      li.onmouseenter = () => { sel = n; [...palList.children].forEach((c, k) => c.classList.toggle("on", k === n)); };
      li.onclick = () => pick(i);
      palList.appendChild(li);
    });
    palList.children[sel]?.scrollIntoView({ block: "nearest" });
  }
  function pick(i) {
    close();
    if (i.run) return i.run();
    if (i.h?.closest("[data-adv]") && level() === "simple") { setLevel("complet", true); tip("Passage en mode Complet pour ouvrir ce réglage"); }
    go(i.tab, { keepScroll: !!i.h });
    if (i.h) setTimeout(() => i.h.scrollIntoView({ block: "start" }), 80);
  }
  function open() { index(); pal.hidden = false; palIn.value = ""; sel = 0; render(); palIn.focus(); }
  function close() { pal.hidden = true; }
  $("palBtn").onclick = open;
  pal.addEventListener("mousedown", e => { if (e.target === pal) close(); });
  palIn.addEventListener("input", () => { sel = 0; render(); });
  palIn.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { sel = Math.min(sel + 1, shown.length - 1); render(); e.preventDefault(); }
    if (e.key === "ArrowUp") { sel = Math.max(sel - 1, 0); render(); e.preventDefault(); }
    if (e.key === "Enter" && shown[sel]) pick(shown[sel]);
    if (e.key === "Escape") close();
  });
  addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); pal.hidden ? open() : close(); }
  });

  // nom de la chaîne et version dans la barre d'état
  fetch("/api/state").then(r => r.json()).then(st => {
    $("brandName").textContent = st.config.brand?.name || "Ma chaîne";
    $("appVer").textContent = "Version " + (st.update?.current || "?");
  }).catch(() => {});
})();
'''

side_top = '''<div class="brand"><img src="/logo.png" alt="" onerror="this.style.visibility='hidden'"></div>'''
statusbar = '''<footer class="statusbar">
  <b id="brandName">Ma chaîne</b>
  <div class="lights"><span class="light" id="obsLight"><i></i>OBS</span><span id="lights" style="display:contents"></span></div>
  <span class="grow"></span>
  <span class="level" role="group" aria-label="Niveau de détail"><button data-level="simple" title="L'essentiel pour lancer un live">Simple</button><button data-level="complet" title="Tous les onglets et tous les réglages">Complet</button></span>
  <span id="uptime" hidden></span><span id="appVer"></span>
  <button class="iconbtn" id="updBtn" title="Mise à jour disponible" hidden>⬆</button>
  <button class="iconbtn" title="Recharger BL Studio" onclick="location.reload()">↻</button>
</footer>'''
topbar = '''<header class="topbar"><h1 id="pageTitle">En direct</h1>
''' + tabs + '''
  <span class="grow"></span>
  <button class="searchbtn" id="palBtn" title="Aller à une page ou à une section"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg><span>Rechercher</span><kbd>Ctrl K</kbd></button>
  <span class="scenechip" id="sceneChip"></span><span class="livepill" id="livePill">Hors ligne</span>
  <button class="btn primary" id="topGo">Lancer le live</button></header>
<div class="toc" id="toc" aria-label="Sections de la page"></div>'''
home = '''<section id="tab-accueil">
  <div class="home">
    <h2>Prêt pour ton live ?</h2>
    <p class="homelead">Fais les étapes dans l'ordre. Quand c'est vert, c'est bon.</p>
    <ol class="steps">
      <li data-step="obs"><i class="dot"></i><div><b>Allume OBS</b><span>C'est lui qui filme. BL Studio le pilote pour toi.</span></div><button class="btn" data-goto="conn">Connecter OBS</button></li>
      <li data-step="acc"><i class="dot"></i><div><b>Connecte ta chaîne</b><span id="homeAcc">Twitch, TikTok ou YouTube : une seule suffit.</span></div><button class="btn" data-goto="conn">Connecter</button></li>
      <li data-step="tt"><i class="dot"></i><div><b>Ajoute TikTok</b><span id="homeTt">Pas obligatoire. Tu colles une clé, c'est tout.</span></div><button class="btn" data-goto="diffusion">Régler TikTok</button></li>
      <li data-step="look"><i class="dot"></i><div><b>Choisis ton style</b><span>Pas obligatoire. Couleurs, logo et animations de ton live.</span></div><button class="btn" data-goto="da">Choisir</button></li>
    </ol>
    <button class="btn primary homego" id="homeGo">Lancer le live</button>
    <p class="hint" id="homeHint"></p>
  </div>
</section>'''
palette = '''<div class="pal" id="pal" hidden role="dialog" aria-label="Rechercher une page ou une section">
  <div class="palbox"><input type="text" id="palIn" placeholder="Aller à… (page ou réglage)" autocomplete="off" spellcheck="false">
  <ul class="pallist" id="palList" role="listbox"></ul></div></div>'''

app = f'''<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>BL Studio</title>
<!-- Appli unique BL Studio : pilotage OBS (scènes, DA, widgets, textes, transitions) + Hub (stats, chat unifié,
     alertes, bot, mini-jeux, connexions). Servie par le BL Hub sur http://localhost:3939 (dock OBS « BL Studio »). -->
<script>
{sync_js}</script>
<script src="/theme.js"></script>
<style>{css}</style>
</head>
<body>
<div class="shell">
<aside class="rail" aria-label="Espaces de travail">
{side_top}
{rail}
</aside>
<div class="mainwrap">
{topbar}
<main>
{home}
{conf_main}
{dash_main}
{ex_sections}
</main>
{statusbar}
</div>
</div>
{palette}
<div id="updBanner" hidden title="Voir le détail"><b>Mise à jour de BL Studio</b><div class="updbar"><i id="updBanBar"></i></div><span class="hint" id="updBanStep"></span></div>
<div class="toast" id="toast"></div>
<script>
// ===== Hub : stats, chat, alertes, bot, mini-jeux, classement, connexions =====
(() => {{
{dash_js}
}})();
// ===== OBS : scènes, DA, widgets, textes, transitions (obs-websocket) =====
(() => {{
{conf_js}
}})();
{ex_js}
{shared_nav_js}
</script>
</body>
</html>
'''
# garde-fou : deux éléments avec le même id = un bouton qui ne répond plus (bug du pseudo TikTok en 1.0.5)
import collections
_ids = re.findall(r'id="([^"]+)"', app.split("<body>", 1)[1].split("<script>", 1)[0])
_dups = [k for k, v in collections.Counter(_ids).items() if v > 1]
assert not _dups, f"identifiants en double dans l'appli : {_dups}"
open(ROOT + "hub/public/app.html", "w", encoding="utf-8").write(app)
print("ok", len(app))

// Passage à l'appli : une installation faite avant BLStudio.exe (BL Studio vivait dans un dock d'OBS) reçoit
// l'appli par la mise à jour automatique. Au premier démarrage du Hub qui trouve BLStudio.exe, on pose les
// raccourcis (bureau et menu Démarrer) et on prévient dans le dock. Rien d'autre n'est touché : OBS, ses scènes,
// le dock et le script brotherslife.lua continuent de marcher comme avant.
const fs = require("fs");
const path = require("path");
const { spawn, execFile } = require("child_process");

// Le raccourci du bureau créé par l'ancien installeur ouvrait OBS : lui seul est redirigé vers l'appli.
// Un raccourci « BL Studio » qui pointe ailleurs (fait à la main) est laissé tel quel.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$exe = $env:BL_EXE; $root = $env:BL_ROOT
$desk = if ($env:BL_DESKTOP) { $env:BL_DESKTOP } else { [Environment]::GetFolderPath('Desktop') }
$prog = if ($env:BL_PROGRAMS) { $env:BL_PROGRAMS } else { [Environment]::GetFolderPath('Programs') }
$sh = New-Object -ComObject WScript.Shell
$done = @()
function Put($file) {
  $l = $sh.CreateShortcut($file)
  $l.TargetPath = $exe; $l.Arguments = ''; $l.WorkingDirectory = $root; $l.IconLocation = "$exe,0"; $l.Description = 'BL Studio'
  $l.Save()
}
if ($desk -and (Test-Path -LiteralPath $desk)) {
  $d = Join-Path $desk 'BL Studio.lnk'
  if (Test-Path -LiteralPath $d) {
    $t = $sh.CreateShortcut($d).TargetPath
    if ($t -like '*obs64.exe') { Put $d; $done += 'bureau-redirige' }
    elseif ($t -eq $exe) { $done += 'bureau-ok' }
    else { $done += 'bureau-garde' }
  } else { Put $d; $done += 'bureau-cree' }
}
if ($prog -and (Test-Path -LiteralPath $prog)) {
  $p = Join-Path $prog 'BL Studio.lnk'
  if (Test-Path -LiteralPath $p) { $done += 'menu-ok' } else { Put $p; $done += 'menu-cree' }
}
Write-Output ('BL:' + ($done -join ','))
`;

const PANEL = `
$ErrorActionPreference = 'Stop'
$desk = if ($env:BL_DESKTOP) { $env:BL_DESKTOP } else { [Environment]::GetFolderPath('Desktop') }
$r = 'absent'
if ($desk -and (Test-Path -LiteralPath $desk)) {
  $u = Join-Path $desk 'BL Studio (panneau).url'
  if (Test-Path -LiteralPath $u) {
    if ((Get-Content -LiteralPath $u -Raw) -match 'URL=http://(localhost|127\\.0\\.0\\.1):3939/?\\s') {
      $main = Join-Path $desk 'BL Studio.lnk'
      if (-not (Test-Path -LiteralPath $main)) {
        $l = (New-Object -ComObject WScript.Shell).CreateShortcut($main)
        $l.TargetPath = $env:BL_EXE; $l.Arguments = ''; $l.WorkingDirectory = $env:BL_ROOT; $l.IconLocation = "$($env:BL_EXE),0"; $l.Description = 'BL Studio'
        $l.Save()
      }
      Remove-Item -LiteralPath $u -Force
      $r = 'remplace'
    } else { $r = 'garde' }
  }
}
Write-Output ('BL:' + $r)
`;

class AppInstall {
  constructor(hub, root, store, appMode) {
    this.hub = hub;
    this.root = root;
    this.store = store;          // hub/data/install.json : { shortcuts, notice, seen, at }
    this.appMode = appMode;      // true quand le Hub est lancé par BLStudio.exe
    this.exe = path.join(root, "BLStudio.exe");
    this.busy = false;
  }

  get available() { try { return fs.statSync(this.exe).isFile(); } catch { return false; } }

  // ce que la page affiche : l'appli existe-t-elle, le Hub tourne-t-il sous elle, faut-il l'annoncer dans le dock
  state() {
    const d = this.store.data;
    return { available: this.available, mode: this.appMode ? "app" : "dock", shortcuts: !!d.shortcuts, notice: !!d.notice && !d.seen };
  }

  // une seule fois par installation : les raccourcis ne sont jamais recréés si la personne les a retirés ensuite
  run() {
    const d = this.store.data;
    if (process.platform !== "win32" || d.shortcuts || this.busy || !this.available) return Promise.resolve(this.state());
    this.busy = true;
    return new Promise(resolve => {
      execFile("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT],
        { windowsHide: true, timeout: 60000, env: { ...process.env, BL_EXE: this.exe, BL_ROOT: this.root } }, (err, out) => {
          this.busy = false;
          const m = /BL:([\w,-]*)/.exec(String(out || ""));
          if (err || !m) {
            // pas grave : l'appli reste lançable depuis le dossier, et on réessaiera au prochain démarrage (3 fois au plus)
            d.tries = (d.tries || 0) + 1;
            if (d.tries >= 3) d.shortcuts = "echec";
            console.log("Appli BL Studio : raccourcis non créés (" + String((err && err.message) || "réponse inattendue").split("\n")[0].slice(0, 160) + ")");
          } else {
            const done = m[1].split(",").filter(Boolean);
            d.shortcuts = done.join(",") || "rien";
            d.at = Date.now();
            // annonce seulement là où l'appli vient d'arriver par une mise à jour (Hub lancé par OBS, pas par l'appli)
            if (!this.appMode && done.some(x => /cree|redirige/.test(x))) d.notice = true;
            console.log("Appli BL Studio installée : " + (done.join(", ") || "raccourcis déjà en place"));
          }
          try { this.store.flush(); } catch {}
          this.hub.broadcast({ kind: "app", app: this.state() });
          resolve(this.state());
        });
    });
  }

  // l'ancien raccourci « BL Studio (panneau) » ouvrait BL Studio dans un onglet du navigateur : il devient un raccourci vers l'appli.
  // Une seule fois, et seulement si c'est bien le nôtre (il pointe sur l'adresse du Hub).
  panel() {
    const d = this.store.data;
    if (process.platform !== "win32" || d.panel || !this.available) return;
    execFile("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", PANEL],
      { windowsHide: true, timeout: 60000, env: { ...process.env, BL_EXE: this.exe, BL_ROOT: this.root } }, (err, out) => {
        const m = /BL:([\w-]*)/.exec(String(out || ""));
        if (err || !m) return;
        d.panel = m[1] || "rien";
        if (m[1] === "remplace") console.log("Raccourci « BL Studio (panneau) » : il ouvre maintenant la fenêtre de l'appli");
        try { this.store.flush(); } catch {}
      });
  }

  seen() { this.store.data.seen = true; this.store.save(); return this.state(); }

  // ouvre l'appli : elle voit que le Hub tourne déjà, laisse OBS tranquille et ouvre sa fenêtre
  open() {
    if (!this.available) return { error: "absente" };
    try { spawn(this.exe, [], { cwd: this.root, detached: true, stdio: "ignore" }).unref(); }
    catch (e) { return { error: "lancement", detail: String(e.message).slice(0, 160) }; }
    return { ok: true };
  }
}

module.exports = AppInstall;

# Installeur BL Studio : installe ce qui manque (OBS, plugins Aitum, Node.js, Python + ffmpeg),
# télécharge la dernière version de BL Studio depuis GitHub et configure OBS (scènes, dock, multistream).
# Relançable sans risque : il met à jour BL Studio et ne touche ni aux réglages ni aux scènes déjà créées.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Repo = "Brothers-Life/Twitch-bl"
$Dest = Join-Path $env:USERPROFILE "BLStudio"
$ObsExe = Join-Path $env:ProgramFiles "obs-studio\bin\64bit\obs64.exe"
$Tmp = Join-Path $env:TEMP ("bl-studio-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force $Tmp | Out-Null

function Step($t) { Write-Host ""; Write-Host "==> $t" -ForegroundColor Yellow }
function Ok($t) { Write-Host "    $t" -ForegroundColor Green }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User") }
function Has($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Winget-Install($id, $label) {
  Write-Host "    Installation de $label (une fenêtre Windows peut demander l'autorisation)…"
  winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements --disable-interactivity | Out-Null
  Refresh-Path
}
function Latest-Asset($repo, $pattern) {
  $rel = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers @{ "User-Agent" = "BL-Studio-Installer" }
  $asset = $rel.assets | Where-Object { $_.name -like $pattern } | Select-Object -First 1
  if (-not $asset) { throw "Fichier $pattern introuvable dans la dernière version de $repo" }
  return @{ url = $asset.browser_download_url; name = $asset.name; tag = $rel.tag_name }
}

Write-Host ""
Write-Host "  BL Studio : installation" -ForegroundColor Cyan
Write-Host "  Overlays, alertes, bot, chat unifié, mini-jeux, multistream Twitch / TikTok / YouTube"
Write-Host ""

if (-not (Has "winget")) {
  Write-Host "winget est introuvable. Installe « Programme d'installation d'application » depuis le Microsoft Store, puis relance." -ForegroundColor Red
  exit 1
}

# ---------- 1. Logiciels nécessaires ----------
Step "Logiciels nécessaires"
if (Test-Path $ObsExe) { Ok "OBS Studio déjà installé" } else { Winget-Install "OBSProject.OBSStudio" "OBS Studio" }
if ((Has "node") -or (Test-Path "$env:ProgramFiles\nodejs\node.exe")) { Ok "Node.js déjà installé" } else { Winget-Install "OpenJS.NodeJS.LTS" "Node.js" }
function Find-Python { if (Has "py") { return @("py", "-3") }; $p = Get-Command python -ErrorAction SilentlyContinue | Where-Object { $_.Source -notlike "*WindowsApps*" } | Select-Object -First 1; if ($p) { return @($p.Source) }; return $null }
# @( ) obligatoire : PowerShell transforme un tableau d'un seul élément en simple chaîne, et $Py[0] vaudrait alors « C »
$Py = @(Find-Python)
if ($Py) { Ok "Python déjà installé" } else { Winget-Install "Python.Python.3.12" "Python"; $Py = @(Find-Python) }
if (Has "ffmpeg") { Ok "ffmpeg déjà installé" } else { Winget-Install "Gyan.FFmpeg" "ffmpeg" }
if (-not (Test-Path $ObsExe)) { throw "OBS Studio n'a pas pu être installé." }
if (-not $Py) { throw "Python n'a pas pu être installé." }
Write-Host "    Module Pillow pour Python (génération des transitions)…"
& $Py[0] @($Py | Select-Object -Skip 1) -m pip install --user --quiet --disable-pip-version-check pillow 2>$null | Out-Null
Ok "Logiciels prêts"

# ---------- 2. OBS doit être fermé ----------
$obs = Get-Process obs64 -ErrorAction SilentlyContinue
if ($obs) {
  Step "Fermeture d'OBS"
  Read-Host "    OBS est ouvert : il va être fermé pour être configuré. Appuie sur Entrée pour continuer"
  $obs | ForEach-Object { $null = $_.CloseMainWindow() }
  Start-Sleep 5
  Get-Process obs64 -ErrorAction SilentlyContinue | Stop-Process -Force
  Ok "OBS fermé"
}

# ---------- 3. Plugins Aitum (canevas vertical TikTok + multistream) ----------
Step "Plugins OBS Aitum Vertical et Aitum Multistream"
# Emplacement : C:\ProgramData\obs-studio\plugins (toujours le même dossier, mais OBS 33 a changé la structure :
# nouvelle = plugins\<nom>\<nom>.dll + data\ ; ancienne = plugins\<nom>\bin\64bit\<nom>.dll + data\).
# D'après les notes d'OBS 33 et la page « Legacy Plugin Developer Info » d'obsproject.com, l'ancienne structure
# n'est plus chargée à partir d'OBS 34.0 : on installe alors le zip « OBS33 » (nouvelle structure).
$obsMajor = 0
try { $obsMajor = (Get-Item $ObsExe).VersionInfo.FileMajorPart } catch { }
$newLayout = ($obsMajor -ge 34)
$layoutName = if ($newLayout) { "obs33" } else { "legacy" }
$assetPattern = if ($newLayout) { "*windows-OBS33.zip" } else { "*windows-programdata.zip" }
$obsRoot = Join-Path $env:ProgramData "obs-studio"
$userPlugins = Join-Path $obsRoot "plugins"
New-Item -ItemType Directory -Force $userPlugins | Out-Null
function Read-PluginMarker($dir) {
  # bl-version.txt : ligne 1 = tag de la release installée, ligne 2 = structure (legacy / obs33)
  $f = Join-Path $dir "bl-version.txt"
  if (-not (Test-Path $f)) { return $null }
  $l = @(Get-Content -LiteralPath $f -ErrorAction SilentlyContinue)
  if ($l.Count -eq 0 -or -not "$($l[0])".Trim()) { return $null }
  return @{ tag = "$($l[0])".Trim(); layout = $(if ($l.Count -gt 1) { "$($l[1])".Trim() } else { "legacy" }) }
}
function Is-Older($installed, $latest) {
  $a = $installed.TrimStart("vV"); $b = $latest.TrimStart("vV")
  try { return ([version]$a) -lt ([version]$b) } catch { return ($a -ne $b) }
}
foreach ($p in @(@{ repo = "Aitum/obs-vertical-canvas"; dir = "vertical-canvas" }, @{ repo = "Aitum/obs-aitum-multistream"; dir = "aitum-multistream" })) {
  $target = Join-Path $userPlugins $p.dir
  $present = Test-Path $target
  try {
    $rel = Invoke-RestMethod "https://api.github.com/repos/$($p.repo)/releases/latest" -Headers @{ "User-Agent" = "BL-Studio-Installer" }
    $tag = "$($rel.tag_name)"
    $m = if ($present) { Read-PluginMarker $target } else { $null }
    if ($present -and $m -and $m.layout -eq $layoutName -and -not (Is-Older $m.tag $tag)) { Ok "$($p.dir) $($m.tag) à jour"; continue }
    $asset = $rel.assets | Where-Object { $_.name -like $assetPattern } | Select-Object -First 1
    if (-not $asset) {
      if ($newLayout) { throw "la release $tag de $($p.repo) ne contient pas de fichier $assetPattern : impossible d'installer ce plugin pour OBS $obsMajor (l'ancienne structure n'est plus chargée)" }
      throw "fichier $assetPattern introuvable dans la release $tag de $($p.repo)"
    }
    $zip = Join-Path $Tmp $asset.name
    Invoke-WebRequest $asset.browser_download_url -OutFile $zip -UseBasicParsing
    # extraction dans un dossier de travail : le plugin existant n'est remplacé que si tout s'est bien passé
    $stage = Join-Path $Tmp ("stage-" + $p.dir)
    Expand-Archive -LiteralPath $zip -DestinationPath $stage -Force
    $src = if ($newLayout) { Join-Path $stage ("plugins\" + $p.dir) } else { Join-Path $stage $p.dir }
    $dll = if ($newLayout) { Join-Path $src ($p.dir + ".dll") } else { Join-Path $src ("bin\64bit\" + $p.dir + ".dll") }
    if (-not (Test-Path $dll)) { throw "arborescence inattendue dans $($asset.name) ($dll absent)" }
    if ($present) { Remove-Item -LiteralPath $target -Recurse -Force }
    Move-Item -LiteralPath $src -Destination $target
    Set-Content -LiteralPath (Join-Path $target "bl-version.txt") -Value @($tag, $layoutName) -Encoding ASCII
    Ok "$($p.dir) $tag $(if ($present) { 'mis à jour' } else { 'installé' })"
  } catch {
    if ($present) { Write-Host "    Avertissement : $($p.dir) n'a pas pu être mis à jour ($($_.Exception.Message)), la version déjà installée est conservée." -ForegroundColor DarkYellow }
    else { Write-Host "    Avertissement : $($p.dir) n'a pas pu être installé ($($_.Exception.Message)). Relance l'installeur ou installe-le depuis github.com/$($p.repo)/releases" -ForegroundColor DarkYellow }
  }
}

# ---------- 4. BL Studio ----------
Step "Téléchargement de BL Studio"
$a = Latest-Asset $Repo "bl-studio*.zip"
$zip = Join-Path $Tmp $a.name
Invoke-WebRequest $a.url -OutFile $zip -UseBasicParsing
$unz = Join-Path $Tmp "bl"
Expand-Archive -LiteralPath $zip -DestinationPath $unz -Force
New-Item -ItemType Directory -Force $Dest | Out-Null
# réglages, jetons, points et logo perso déjà présents : conservés
$xf = @("nowplaying.js", "hub-key.js")
if (Test-Path (Join-Path $Dest "logo.png")) { $xf += "logo.png" }
robocopy $unz $Dest /E /NFL /NDL /NJH /NJS /NP /XD (Join-Path $unz "hub\data") (Join-Path $unz "transitions") /XF $xf | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copie de BL Studio impossible (code $LASTEXITCODE)" }
# transitions : on ajoute seulement celles qui manquent (celles régénérées avec ton logo restent)
robocopy (Join-Path $unz "transitions") (Join-Path $Dest "transitions") /E /XC /XN /XO /NFL /NDL /NJH /NJS /NP | Out-Null
Ok "BL Studio $($a.tag) installé dans $Dest"

# ---------- 5. Configuration d'OBS ----------
Step "Configuration d'OBS (scènes, dock BL Studio, WebSocket, sorties TikTok et YouTube)"
& $Py[0] @($Py | Select-Object -Skip 1) -I (Join-Path $Dest "setup\obs_setup.py") --root $Dest
if ($LASTEXITCODE -ne 0) { throw "La configuration d'OBS a échoué." }

# ---------- 6. Raccourcis ----------
Step "Raccourcis sur le bureau"
$desk = [Environment]::GetFolderPath("Desktop")
$sh = New-Object -ComObject WScript.Shell
$lnk = $sh.CreateShortcut((Join-Path $desk "BL Studio.lnk"))
# le raccourci ouvre l'appli BL Studio (qui démarre le Hub et OBS en arrière-plan)
$AppExe = Join-Path $Dest "BLStudio.exe"
if (Test-Path $AppExe) {
  $lnk.TargetPath = $AppExe
  $lnk.WorkingDirectory = $Dest
  $lnk.IconLocation = "$AppExe,0"
  $lnk.Description = "BL Studio"
} else {
  $lnk.TargetPath = $ObsExe
  $lnk.WorkingDirectory = Split-Path $ObsExe
  $lnk.Arguments = '--collection "BL Studio" --profile "BL Studio"'
  $lnk.IconLocation = "$ObsExe,0"
  $lnk.Description = "OBS avec BL Studio"
}
$lnk.Save()
# l'ancien raccourci « BL Studio (panneau) » ouvrait un onglet de navigateur : retiré, « BL Studio » ouvre la vraie fenêtre
$old = Join-Path $desk "BL Studio (panneau).url"
if ((Test-Path $AppExe) -and (Test-Path -LiteralPath $old)) { Remove-Item -LiteralPath $old -Force -ErrorAction SilentlyContinue }
if (-not (Test-Path $AppExe)) { Set-Content -Path $old -Value "[InternetShortcut]`r`nURL=http://localhost:3939/" -Encoding ASCII }
Ok "« BL Studio » ajouté au bureau"

Remove-Item $Tmp -Recurse -Force -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "  Installation terminée !" -ForegroundColor Green
Write-Host "  1. BL Studio s'ouvre dans sa fenêtre ; OBS tourne en arrière-plan (icône près de l'horloge)."
Write-Host "  2. Onglet Identité (logo, nom, réseaux) puis Connexions (Twitch, TikTok, YouTube)."
Write-Host "  3. « Se connecter à Twitch » suffit : la clé de stream Twitch se règle toute seule."
Write-Host "  4. Onglet Diffusion : colle ta clé TikTok ; la clé YouTube va dans le dock Aitum Multistream d'OBS."
Write-Host "  Les mises à jour de BL Studio s'installent ensuite toutes seules (jamais pendant un live)."
Write-Host ""
if (Test-Path $AppExe) { Start-Process -FilePath $AppExe -WorkingDirectory $Dest }
else { Start-Process -FilePath $ObsExe -WorkingDirectory (Split-Path $ObsExe) -ArgumentList '--collection "BL Studio" --profile "BL Studio"' }

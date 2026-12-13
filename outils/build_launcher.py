# Compile BLStudio.exe (l'appli : démarre le Hub, OBS en arrière-plan et ouvre la fenêtre BL Studio)
# avec le csc.exe fourni avec Windows.
#   python outils/build_launcher.py
import os, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FW = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Microsoft.NET", "Framework64", "v4.0.30319")
src = os.path.join(ROOT, "app", "BLStudio.cs")
out = os.path.join(ROOT, "BLStudio.exe")
# déjà à jour : rien à recompiler
if os.path.exists(out) and os.path.getmtime(out) >= os.path.getmtime(src):
    sys.exit(0)
new = out + ".new"
code = subprocess.run([os.path.join(FW, "csc.exe"), "-nologo", "-target:winexe", "-platform:x64", "-codepage:65001", "-optimize",
                       "-win32icon:" + os.path.join(ROOT, "assets", "bl-studio.ico"),
                       "-r:System.Windows.Forms.dll", "-r:System.Drawing.dll", "-out:" + new, src]).returncode
if code:
    sys.exit(code)
# l'appli peut être ouverte : Windows interdit d'écraser son exe mais permet de le renommer (nettoyé au prochain lancement)
if os.path.exists(out):
    try:
        os.remove(out)
    except OSError:
        os.replace(out, f"{out}.old{int(time.time())}")
os.replace(new, out)
print("appli prête :", out)

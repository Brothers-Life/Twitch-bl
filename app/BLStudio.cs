// BL Studio, l'appli : un double-clic ouvre BL Studio dans sa propre fenêtre.
// Elle démarre le BL Hub (hub/hub.js), lance OBS réduit dans la zone de notification (il sert de moteur vidéo),
// puis ouvre le panneau BL Studio. Une icône près de l'horloge permet de rouvrir la fenêtre ou de tout quitter.
// Compilé par outils/build_launcher.py avec le csc.exe fourni avec Windows (C# 5, aucun outil à installer).
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Program
{
    const int Port = 3939;
    const string Url = "http://localhost:3939/";
    static string root;
    static NotifyIcon tray;
    static bool obsStartedHere;
    static bool quiet;                       // --minimized : démarrage discret (avec Windows), sans ouvrir la fenêtre
    static ToolStripMenuItem autoItem;
    static System.Windows.Forms.Timer watch;
    static int hubDown;
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string ObsName = "BL Studio";      // profil et collection créés par l'installeur

    [STAThread]
    static void Main(string[] args)
    {
        root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        bool first;
        using (var one = new Mutex(true, "BLStudio.App", out first))
        {
            // déjà lancée : on rouvre simplement la fenêtre
            if (!first) { if (PortOpen()) OpenWindow(""); return; }
            quiet = Array.IndexOf(args, "--minimized") >= 0;
            Application.EnableVisualStyles();
            CleanOld();

            var menu = new ContextMenuStrip();
            menu.Items.Add("Ouvrir BL Studio", null, delegate { OpenWindow(""); });
            menu.Items.Add("Ouvrir la Régie", null, delegate { OpenWindow("#regie"); });
            menu.Items.Add("Ouvrir le chat", null, delegate { OpenWindow("#chat"); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Afficher la fenêtre d'OBS", null, delegate { ShowObs(); });
            menu.Items.Add("Redémarrer OBS", null, delegate { RestartObs(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Ouvrir le dossier BL Studio", null, delegate { Open(root); });
            menu.Items.Add("Ouvrir le journal", null, delegate { Open(Path.Combine(root, "hub", "data", "journal.txt")); });
            autoItem = new ToolStripMenuItem("Démarrer avec Windows") { CheckOnClick = true, Checked = AutoStart() };
            autoItem.Click += delegate { SetAutoStart(autoItem.Checked); };
            menu.Items.Add(autoItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Quitter BL Studio", null, delegate { Quit(); });
            tray = new NotifyIcon { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath), Text = "BL Studio", ContextMenuStrip = menu, Visible = true };
            tray.DoubleClick += delegate { OpenWindow(""); };

            // surveillance : le Hub est relancé s'il tombe, et l'info-bulle dit ce qui tourne
            watch = new System.Windows.Forms.Timer { Interval = 5000 };
            watch.Tick += delegate { Watch(); };
            watch.Start();

            var worker = new Thread(Start) { IsBackground = true };
            worker.Start();
            Application.Run();
            tray.Visible = false;
            GC.KeepAlive(one);
        }
    }

    // ---------- démarrage : Hub, puis OBS, puis la fenêtre ----------
    static void Start()
    {
        try
        {
            if (!PortOpen() && !StartHub()) return;
            // le Hub d'abord : celui que le script d'OBS tenterait de lancer voit le port pris et s'arrête tout seul
            for (int i = 0; i < 80 && !PortOpen(); i++) Thread.Sleep(250);
            if (!PortOpen()) { Fail("Le BL Hub n'a pas démarré. Regarde hub\\data\\journal.txt, ou relance l'installeur BL Studio."); return; }
            StartObs();
            if (!quiet) OpenWindow("");
            else tray.ShowBalloonTip(5000, "BL Studio", "BL Studio est prêt. Double-clique sur l'icône pour l'ouvrir.", ToolTipIcon.Info);
        }
        catch (Exception e) { Fail(e.Message); }
    }

    static void Watch()
    {
        bool hub = PortOpen(), obs = Process.GetProcessesByName("obs64").Length > 0;
        tray.Text = "BL Studio : Hub " + (hub ? "en marche" : "arrêté") + ", OBS " + (obs ? "ouvert" : "fermé");
        if (hub) { hubDown = 0; return; }
        // 3 contrôles de suite sans réponse (15 s) : ce n'est pas un simple redémarrage après mise à jour
        if (++hubDown < 3) return;
        hubDown = 0;
        try { if (StartHub()) tray.ShowBalloonTip(5000, "BL Studio", "Le BL Hub s'était arrêté : il a été relancé.", ToolTipIcon.Info); }
        catch { }
    }

    static void Open(string path)
    {
        try
        {
            if (File.Exists(path) || Directory.Exists(path)) Process.Start(path);
            else tray.ShowBalloonTip(5000, "BL Studio", "Introuvable pour l'instant : " + path, ToolTipIcon.Info);
        }
        catch (Exception e) { tray.ShowBalloonTip(5000, "BL Studio", e.Message, ToolTipIcon.Warning); }
    }

    // ---------- démarrage avec Windows (clé « Run » du compte, aucun droit administrateur) ----------
    static bool AutoStart()
    {
        try { using (var k = Registry.CurrentUser.OpenSubKey(RunKey)) return k != null && k.GetValue("BL Studio") != null; }
        catch { return false; }
    }

    static void SetAutoStart(bool on)
    {
        try
        {
            using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
            {
                if (on) k.SetValue("BL Studio", "\"" + Application.ExecutablePath + "\" --minimized");
                else k.DeleteValue("BL Studio", false);
            }
            tray.ShowBalloonTip(4000, "BL Studio", on ? "BL Studio démarrera avec Windows, discrètement près de l'horloge." : "BL Studio ne démarrera plus avec Windows.", ToolTipIcon.Info);
        }
        catch (Exception e) { autoItem.Checked = AutoStart(); tray.ShowBalloonTip(5000, "BL Studio", "Réglage impossible : " + e.Message, ToolTipIcon.Warning); }
    }

    static bool PortOpen()
    {
        try
        {
            using (var c = new TcpClient())
            {
                var r = c.BeginConnect("127.0.0.1", Port, null, null);
                bool ok = r.AsyncWaitHandle.WaitOne(400) && c.Connected;
                if (ok) c.EndConnect(r);
                return ok;
            }
        }
        catch { return false; }
    }

    static string FindOnPath(string exe)
    {
        foreach (string dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            try { if (dir.Trim().Length > 0 && File.Exists(Path.Combine(dir.Trim(), exe))) return Path.Combine(dir.Trim(), exe); }
            catch { }
        }
        return null;
    }

    static bool StartHub()
    {
        string node = Path.Combine(Environment.GetEnvironmentVariable("ProgramFiles") ?? @"C:\Program Files", "nodejs", "node.exe");
        if (!File.Exists(node)) node = FindOnPath("node.exe");
        string script = Path.Combine(root, "hub", "hub.js");
        if (node == null) { Fail("Node.js est introuvable. Relance l'installeur BL Studio : il l'installe tout seul."); return false; }
        if (!File.Exists(script)) { Fail("Fichier manquant : " + script + "\nBLStudio.exe doit rester dans le dossier BL Studio."); return false; }
        // --parent : le Hub s'arrête de lui-même (réglages enregistrés) quand l'appli se ferme
        var psi = new ProcessStartInfo(node, "\"" + script + "\" --app --parent=" + Process.GetCurrentProcess().Id)
        {
            WorkingDirectory = Path.Combine(root, "hub"), UseShellExecute = false, CreateNoWindow = true
        };
        Process.Start(psi);
        return true;
    }

    static string ObsExe()
    {
        return Path.Combine(Environment.GetEnvironmentVariable("ProgramFiles") ?? @"C:\Program Files", "obs-studio", "bin", "64bit", "obs64.exe");
    }

    static string ObsData()
    {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "obs-studio");
    }

    // un profil d'OBS porte-t-il ce nom ? (dossier basic\profiles\*, nom affiché dans basic.ini)
    static bool HasProfile(string name)
    {
        try
        {
            foreach (string dir in Directory.GetDirectories(Path.Combine(ObsData(), "basic", "profiles")))
            {
                string ini = Path.Combine(dir, "basic.ini");
                if (!File.Exists(ini)) continue;
                foreach (string line in File.ReadAllLines(ini))
                    if (line.Trim().Equals("Name=" + name, StringComparison.OrdinalIgnoreCase)) return true;
            }
        }
        catch { }
        return false;
    }

    // une collection de scènes porte-t-elle ce nom ? (fichier basic\scenes\*.json, champ "name")
    static bool HasCollection(string name)
    {
        try
        {
            string want = "\"name\":\"" + name.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
            foreach (string f in Directory.GetFiles(Path.Combine(ObsData(), "basic", "scenes"), "*.json"))
            {
                // le champ "name" de la collection est au premier niveau : on cherche hors espaces, sans lire tout le JSON
                string txt = File.ReadAllText(f);
                if (txt.Replace("\": \"", "\":\"").IndexOf(want, StringComparison.OrdinalIgnoreCase) >= 0
                    && Path.GetFileNameWithoutExtension(f).Replace('_', ' ').Equals(name, StringComparison.OrdinalIgnoreCase)) return true;
            }
        }
        catch { }
        return false;
    }

    // OBS mal fermé la fois d'avant (plantage, PC éteint) : il repartirait en « mode sans échec », où il refuse d'être piloté.
    // Ses marqueurs d'arrêt sont retirés avant de le lancer ; rien d'autre n'est touché dans ses réglages.
    static void ClearObsSentinel()
    {
        try
        {
            string dir = Path.Combine(ObsData(), ".sentinel");
            if (!Directory.Exists(dir)) return;
            foreach (string f in Directory.GetFiles(dir)) try { File.Delete(f); } catch { }
        }
        catch { }
    }

    static void StartObs()
    {
        if (Process.GetProcessesByName("obs64").Length > 0) return;   // déjà ouvert par la personne : on ne touche à rien
        string exe = ObsExe();
        if (!File.Exists(exe))
        {
            tray.ShowBalloonTip(8000, "BL Studio", "OBS Studio est introuvable : les scènes et le live ne seront pas disponibles. Relance l'installeur BL Studio.", ToolTipIcon.Warning);
            return;
        }
        // OBS reste dans la zone de notification : BL Studio le pilote, pas besoin de voir sa fenêtre
        // le profil et la collection « BL Studio » ne sont demandés que s'ils existent : sinon OBS garde ceux utilisés la dernière fois
        string cmd = "--minimize-to-tray --disable-shutdown-check";
        if (HasCollection(ObsName)) cmd += " --collection \"" + ObsName + "\"";
        if (HasProfile(ObsName)) cmd += " --profile \"" + ObsName + "\"";
        ClearObsSentinel();
        Process.Start(new ProcessStartInfo(exe, cmd)
        {
            WorkingDirectory = Path.GetDirectoryName(exe), UseShellExecute = false
        });
        obsStartedHere = true;
    }

    // navigateur capable d'ouvrir une vraie fenêtre d'appli (--app) : Edge, sinon Chrome ou Brave, là où Windows les a installés
    static string FindBrowser()
    {
        string[][] known = {
            new[] { "msedge.exe", @"Microsoft\Edge\Application\msedge.exe" },
            new[] { "chrome.exe", @"Google\Chrome\Application\chrome.exe" },
            new[] { "brave.exe", @"BraveSoftware\Brave-Browser\Application\brave.exe" },
        };
        foreach (string[] b in known)
        {
            foreach (string hive in new[] { "HKEY_LOCAL_MACHINE", "HKEY_CURRENT_USER" })
            {
                try
                {
                    string p = Registry.GetValue(hive + @"\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + b[0], "", null) as string;
                    if (!string.IsNullOrEmpty(p)) { p = p.Trim('"'); if (File.Exists(p)) return p; }
                }
                catch { }
            }
            foreach (string v in new[] { "ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA" })
            {
                string dir = Environment.GetEnvironmentVariable(v);
                if (string.IsNullOrEmpty(dir)) continue;
                string p = Path.Combine(dir, b[1]);
                if (File.Exists(p)) return p;
            }
        }
        return null;
    }

    // fenêtre de l'appli : navigateur en mode application (sans barre d'adresse ni onglets), sinon le navigateur par défaut
    static void OpenWindow(string page)
    {
        try
        {
            string browser = FindBrowser();
            if (browser != null)
            {
                Process.Start(new ProcessStartInfo(browser, "--app=" + Url + page + " --window-size=1280,820") { UseShellExecute = false });
                return;
            }
            Process.Start(Url + page);
        }
        catch (Exception e) { Fail("Impossible d'ouvrir la fenêtre BL Studio : " + e.Message + "\nOuvre " + Url + " dans ton navigateur."); }
    }

    static void Fail(string message)
    {
        MessageBox.Show(message, "BL Studio", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        if (!PortOpen()) Application.Exit();
    }

    // ---------- quitter ----------
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    delegate bool EnumProc(IntPtr h, IntPtr l);
    const uint WM_CLOSE = 0x0010;

    // fenêtres principales d'OBS (titre « OBS … »), même cachées dans la zone de notification
    static void EachObsWindow(Action<IntPtr> act)
    {
        foreach (Process p in Process.GetProcessesByName("obs64"))
        {
            uint pid = (uint)p.Id;
            EnumWindows(delegate (IntPtr h, IntPtr l)
            {
                uint owner;
                GetWindowThreadProcessId(h, out owner);
                if (owner != pid) return true;
                var title = new StringBuilder(128);
                GetWindowText(h, title, title.Capacity);
                if (title.ToString().StartsWith("OBS ")) act(h);
                return true;
            }, IntPtr.Zero);
        }
    }

    static void ShowObs()
    {
        if (Process.GetProcessesByName("obs64").Length == 0) { StartObs(); return; }
        EachObsWindow(delegate (IntPtr h) { ShowWindow(h, 9); SetForegroundWindow(h); });   // 9 = restaurer
    }

    // ferme OBS proprement, attend qu'il soit parti, puis le relance (utile s'il ne répond plus à BL Studio)
    static void RestartObs()
    {
        if (Process.GetProcessesByName("obs64").Length > 0)
        {
            var r = MessageBox.Show("Redémarrer OBS ?\n\nUn live ou un enregistrement en cours serait coupé.", "BL Studio", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
            if (r != DialogResult.Yes) return;
            CloseObs();
        }
        var t = new Thread(delegate ()
        {
            for (int i = 0; i < 80 && Process.GetProcessesByName("obs64").Length > 0; i++) Thread.Sleep(250);
            if (Process.GetProcessesByName("obs64").Length > 0)
            {
                tray.ShowBalloonTip(6000, "BL Studio", "OBS ne s'est pas fermé (il attend peut-être ta réponse). Ferme-le à la main, puis relance-le depuis ce menu.", ToolTipIcon.Warning);
                return;
            }
            try { StartObs(); } catch { }
        }) { IsBackground = true };
        t.Start();
    }

    static void Quit()
    {
        // OBS lancé par l'appli : on propose de le fermer aussi (OBS demande lui-même confirmation si un live est en cours)
        if (obsStartedHere && Process.GetProcessesByName("obs64").Length > 0)
        {
            var r = MessageBox.Show("Fermer aussi OBS ?\n\nRéponds Non si tu es en live ou en enregistrement.", "Quitter BL Studio",
                MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
            if (r == DialogResult.Cancel) return;
            if (r == DialogResult.Yes) CloseObs();
        }
        // le Hub s'arrête tout seul dans les secondes qui suivent (il surveille l'appli)
        Application.Exit();
    }

    // demande à OBS de se fermer proprement (sa fenêtre principale est cachée dans la zone de notification)
    static void CloseObs()
    {
        EachObsWindow(delegate (IntPtr h) { PostMessage(h, WM_CLOSE, IntPtr.Zero, IntPtr.Zero); });
    }

    // anciennes copies de l'exe laissées par une mise à jour faite pendant que l'appli tournait
    static void CleanOld()
    {
        try
        {
            foreach (string f in Directory.GetFiles(root, "*.exe.old*"))
                try { File.Delete(f); } catch { }
        }
        catch { }
    }
}

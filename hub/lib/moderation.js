// Modération des 3 chats : mots interdits, liens, majuscules, spam.
// Twitch : le message est supprimé (ou l'auteur exclu un moment) ; TikTok et YouTube ne laissent rien modérer de l'extérieur,
// le message est donc seulement masqué des overlays de BL Studio. Tout est noté dans le journal de modération.
const norm = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

class Moderation {
  constructor(hub) {
    this.hub = hub;
    this.log = [];           // 100 dernières sanctions
    this.recent = new Map(); // auteur → derniers messages (anti-spam)
  }

  get cfg() { return this.hub.config.data.moderation; }

  words() { return String(this.cfg.words || "").split(/[\n,]+/).map(w => norm(w.trim())).filter(Boolean); }

  // raison de la sanction, ou "" si le message passe
  reason(e) {
    const c = this.cfg, msg = String(e.message || "");
    if (!c.enabled || e.mod || e.platform === "bot" || (c.exemptSubs && e.sub)) return "";
    const low = norm(msg);
    const word = this.words().find(w => low.includes(w));
    if (word) return `mot interdit « ${word} »`;
    if (c.links) {
      const allow = String(c.allowLinks || "").split(/[\s,]+/).filter(Boolean).map(d => d.toLowerCase());
      const links = msg.match(/\b(?:https?:\/\/)?(?:[\w-]+\.)+(?:com|net|org|fr|gg|io|tv|be|me|ly|co|xyz|ru|info|link|shop|app)\b(?:\/\S*)?/gi) || [];
      const bad = links.find(l => !allow.some(d => l.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").startsWith(d)));
      if (bad) return "lien non autorisé";
    }
    if (c.caps) {
      const letters = msg.replace(/[^A-Za-zÀ-ÿ]/g, "");
      if (letters.length >= (c.capsMin || 15) && letters.replace(/[^A-ZÀ-Þ]/g, "").length / letters.length >= (c.capsRatio || 0.7)) return "trop de majuscules";
    }
    if (c.spam) {
      if (/(.)\1{14,}/u.test(msg)) return "spam (caractère répété)";
      const k = `${e.platform}:${e.user}`, now = Date.now();
      const list = (this.recent.get(k) || []).filter(m => now - m.t < 30000);
      list.push({ t: now, m: low.trim() });
      this.recent.set(k, list.slice(-6));
      if (this.recent.size > 2000) this.recent.clear();
      if (list.filter(m => m.m === low.trim()).length >= 3) return "spam (même message répété)";
      if (list.length >= 6) return "spam (trop de messages)";
    }
    return "";
  }

  // renvoie true si le message doit être masqué
  check(e) {
    const why = this.reason(e);
    if (!why) return false;
    const c = this.cfg;
    const action = e.platform === "twitch" ? c.action : "hide";
    const entry = { t: Date.now(), platform: e.platform, user: e.user, message: String(e.message).slice(0, 300), reason: why, action, duration: c.timeout };
    this.log.unshift(entry);
    this.log.length = Math.min(this.log.length, 100);
    if (e.platform === "twitch" && action !== "hide") {
      this.hub.twitch.moderate(e, action, c.timeout, why)
        .catch(err => this.hub.log("twitch", "erreur", `Modération impossible sur Twitch : ${err.message}`));
    }
    if (c.warn && e.platform === "twitch") this.hub.twitch.say(`@${e.user} ${why} : message supprimé.`);
    const what = action === "timeout" ? `exclu ${c.timeout} s` : action === "delete" ? "message supprimé" : "masqué des overlays";
    this.hub.log(e.platform, "avert", `Modération : ${e.user} (${why}) → ${what}`);
    this.hub.broadcast({ kind: "modlog", entry });
    return true;
  }
}

module.exports = Moderation;

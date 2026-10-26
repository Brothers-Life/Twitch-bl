// Annonces par webhooks (Discord ou tout service qui accepte du JSON) : début de live, récap de fin, rappels du planning, clips.
// Début de live : une seule annonce par live, l'identifiant du stream (Twitch) ou du salon (TikTok) est mémorisé, même si le Hub redémarre.
const PLATFORMS = { twitch: { label: "Twitch", color: 0x9146ff }, tiktok: { label: "TikTok", color: 0xfe2c55 } };

class Notify {
  constructor(hub) { this.hub = hub; }

  get cfg() { return this.hub.config.data.notify; }

  get brand() { return this.hub.config.data.brand?.name || "Ma chaîne"; }

  urls() { return String(this.cfg.urls || "").split(/\s+/).filter(u => /^https:\/\/\S+$/i.test(u)); }

  async live(platform, streamId) {
    if (!this.cfg.enabled || !this.cfg.platforms?.[platform] || !this.urls().length) return;
    const key = String(streamId || "");
    if (key && this.cfg.last?.[platform] === key) return;
    this.cfg.last = { ...(this.cfg.last || {}), [platform]: key };
    this.hub.config.save();
    return this.send(platform);
  }

  async details(platform) {
    if (platform === "twitch") {
      const login = (this.hub.twitch.user?.login || this.hub.config.data.twitch.channel || "").toLowerCase();
      let info = {};
      try { info = await this.hub.twitch.channelInfo(); } catch {}
      return { title: info.title || "", game: info.gameName || "", url: `https://www.twitch.tv/${login}`,
        image: login ? `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-1280x720.jpg?t=${Date.now()}` : "" };
    }
    const user = String(this.hub.config.data.tiktok.username || "").replace(/^@/, "");
    return { title: this.hub.config.data.liveInfo?.tiktok?.title || "", game: "", url: `https://www.tiktok.com/@${user}/live`, image: "" };
  }

  async send(platform, { test = false } = {}) {
    const P = PLATFORMS[platform] || PLATFORMS.twitch, d = await this.details(platform);
    const vars = { name: this.brand, platform: P.label, title: d.title, game: d.game, url: d.url };
    const text = String(this.cfg.message || "").replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)).trim();
    const mention = !test && ["everyone", "here"].includes(this.cfg.mention) ? `@${this.cfg.mention} ` : "";
    return this.post(test ? "Annonce de test" : `Annonce du live ${P.label}`, {
      content: (test ? "[Test] " : "") + mention + text, mention: !!mention,
      embed: { title: d.title || `${this.brand} est en live`, url: d.url, color: P.color, description: d.game ? `Joue à **${d.game}**` : undefined,
        image: d.image ? { url: d.image } : undefined, footer: { text: `BL Studio · ${P.label}` } },
      json: { event: "live", test, ...vars, platformName: P.label, platform, text },
    });
  }

  // envoi commun : embed Discord, ou JSON brut pour les autres services
  async post(what, { content = "", mention = false, embed = null, json = {} }) {
    const urls = this.urls();
    if (!urls.length) return { ok: false, error: "aucun webhook enregistré" };
    let sent = 0;
    const errors = [];
    for (const url of urls) {
      const discord = /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(url);
      const body = discord ? { username: this.brand, content, allowed_mentions: { parse: mention ? ["everyone"] : [] },
        embeds: embed ? [{ ...embed, timestamp: new Date().toISOString() }] : undefined } : json;
      try {
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (!res.ok) throw new Error(`réponse ${res.status}`);
        sent++;
      } catch (e) { errors.push(`${url.replace(/\/[\w-]{20,}$/, "/…")} : ${e.message}`); }
    }
    if (sent) this.hub.log("hub", "info", `${what} : envoyé (${sent} webhook${sent > 1 ? "s" : ""})`);
    if (errors.length) this.hub.log("hub", "erreur", `${what} : échec\n   • ${errors.join("\n   • ")}`);
    return { ok: sent > 0, sent, error: errors.join(" ; ") };
  }
}

module.exports = Notify;

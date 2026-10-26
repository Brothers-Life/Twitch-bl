// Annonce « je suis en live » : webhooks Discord (ou tout autre service qui accepte du JSON) au début de chaque live Twitch / TikTok.
// Un live = une seule annonce : l'identifiant du stream (Twitch) ou du salon (TikTok) est mémorisé, même si le Hub redémarre en plein live.
const PLATFORMS = { twitch: { label: "Twitch", color: 0x9146ff }, tiktok: { label: "TikTok", color: 0xfe2c55 } };

class Notify {
  constructor(hub) { this.hub = hub; }

  get cfg() { return this.hub.config.data.notify; }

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
    const brand = this.hub.config.data.brand?.name || "Ma chaîne";
    if (platform === "twitch") {
      const login = (this.hub.twitch.user?.login || this.hub.config.data.twitch.channel || "").toLowerCase();
      let info = {};
      try { info = await this.hub.twitch.channelInfo(); } catch {}
      return { brand, title: info.title || "", game: info.gameName || "", url: `https://www.twitch.tv/${login}`,
        image: login ? `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-1280x720.jpg?t=${Date.now()}` : "" };
    }
    const user = String(this.hub.config.data.tiktok.username || "").replace(/^@/, "");
    return { brand, title: this.hub.config.data.liveInfo?.tiktok?.title || "", game: "", url: `https://www.tiktok.com/@${user}/live`, image: "" };
  }

  async send(platform, { test = false } = {}) {
    const urls = this.urls();
    if (!urls.length) return { ok: false, error: "aucun webhook enregistré" };
    const P = PLATFORMS[platform] || PLATFORMS.twitch, d = await this.details(platform);
    const vars = { name: d.brand, platform: P.label, title: d.title, game: d.game, url: d.url };
    const text = String(this.cfg.message || "").replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)).trim();
    const mention = !test && ["everyone", "here"].includes(this.cfg.mention) ? `@${this.cfg.mention} ` : "";
    let sent = 0;
    const errors = [];
    for (const url of urls) {
      const discord = /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(url);
      const body = discord ? {
        username: d.brand, content: (test ? "[Test] " : "") + mention + text, allowed_mentions: { parse: mention ? ["everyone"] : [] },
        embeds: [{ title: d.title || `${d.brand} est en live`, url: d.url, color: P.color, description: d.game ? `Joue à **${d.game}**` : undefined,
          image: d.image ? { url: d.image } : undefined, footer: { text: `BL Studio · ${P.label}` }, timestamp: new Date().toISOString() }],
      } : { event: "live", test, ...vars, platformName: P.label, platform, text };
      try {
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (!res.ok) throw new Error(`réponse ${res.status}`);
        sent++;
      } catch (e) { errors.push(`${url.replace(/\/[\w-]{20,}$/, "/…")} : ${e.message}`); }
    }
    const what = test ? "Annonce de test" : `Annonce du live ${P.label}`;
    if (sent) this.hub.log("hub", "info", `${what} envoyée (${sent} webhook${sent > 1 ? "s" : ""})`);
    if (errors.length) this.hub.log("hub", "erreur", `${what} : échec\n   • ${errors.join("\n   • ")}`);
    return { ok: sent > 0, sent, error: errors.join(" ; ") };
  }
}

module.exports = Notify;

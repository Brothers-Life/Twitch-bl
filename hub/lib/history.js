// Historique des lives : début / fin signalés par OBS (via BL Studio), récap de chaque live enregistré dans data/historique.json
// et envoyé sur Discord. Les statistiques de session repartent de zéro au début de chaque live.
const { load } = require("./store");

class History {
  constructor(hub) {
    this.hub = hub;
    this.store = load("historique.json", { lives: [], current: null });
  }

  get lives() { return this.store.data.lives; }

  start() {
    if (this.store.data.current) return;          // déjà en cours (Hub redémarré en plein live)
    this.hub.stats.reset();
    this.store.data.current = { start: Date.now(), peak: 0 };
    this.store.save();
    this.hub.log("hub", "info", "Live démarré : statistiques remises à zéro pour ce live");
  }

  // pic de spectateurs (toutes plateformes) pendant le live
  viewers(total) {
    const c = this.store.data.current;
    if (c && total > c.peak) { c.peak = total; this.store.save(); }
  }

  async end() {
    const c = this.store.data.current;
    if (!c) return null;
    this.store.data.current = null;
    const duration = Math.round((Date.now() - c.start) / 60000);
    if (duration < 3) { this.store.save(); return null; }   // live coupé tout de suite : pas de récap
    const s = this.hub.stats.snapshot(), sum = o => (o.twitch || 0) + (o.tiktok || 0) + (o.youtube || 0);
    const tl = s.timeline.filter(p => p.t >= c.start);
    let info = {};
    try { info = await this.hub.twitch.channelInfo(); } catch {}
    const live = {
      start: c.start, end: Date.now(), duration, title: info.title || "", game: info.gameName || "",
      peak: Math.max(c.peak, sum(s.peak)), avg: tl.length ? Math.round(tl.reduce((a, p) => a + (p.viewers || 0), 0) / tl.length) : 0,
      messages: sum(s.messages), chatters: sum(s.chatters), follows: s.events.follow || 0,
      subs: (s.events.sub || 0) + (s.events.giftsub || 0) + (s.events.member || 0), bits: s.bits, diamonds: s.diamonds, likes: s.likes,
      donations: s.donations, raids: s.events.raid || 0,
      topChatters: s.topChatters.slice(0, 3), topSupporters: s.topSupporters.slice(0, 3),
    };
    this.lives.unshift(live);
    this.lives.length = Math.min(this.lives.length, 200);
    this.store.flush();
    this.hub.broadcast({ kind: "history", lives: this.lives.slice(0, 60) });
    this.hub.log("hub", "info", `Live terminé (${fmtDuration(duration)}) : récap enregistré dans l'Historique`);
    if (this.hub.config.data.notify.recap) this.send(live);
    return live;
  }

  send(live = this.lives[0]) {
    if (!live) return { ok: false, error: "aucun live dans l'historique" };
    const n = this.hub.notify, f = (name, value) => ({ name, value: String(value), inline: true });
    const fields = [f("Durée", fmtDuration(live.duration)), f("Pic de spectateurs", live.peak), f("Moyenne", live.avg),
      f("Messages", live.messages), f("Chatteurs", live.chatters), f("Nouveaux follows", live.follows)];
    if (live.subs) fields.push(f("Abonnements", live.subs));
    if (live.bits) fields.push(f("Bits", live.bits));
    if (live.diamonds) fields.push(f("Diamants TikTok", live.diamonds));
    if (live.donations) fields.push(f("Dons", `${live.donations} €`));
    if (live.topChatters.length) fields.push({ name: "Plus actifs dans le chat", value: live.topChatters.map(p => `${p.user} (${p.value})`).join(", ") });
    if (live.topSupporters.length) fields.push({ name: "Merci aux soutiens", value: live.topSupporters.map(p => p.user).join(", ") });
    return n.post("Récap du live", {
      content: `📊 Fin du live ! Merci à tous 🙏`,
      embed: { title: live.title || `Récap du live de ${n.brand}`, description: live.game ? `**${live.game}**` : undefined, color: 0xde9425, fields,
        footer: { text: "BL Studio · Récap" } },
      json: { event: "recap", ...live },
    });
  }
}

const fmtDuration = m => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;

module.exports = History;

// Planning des lives : créneaux enregistrés dans BL Studio, copiés dans le planning Twitch (si la chaîne y a accès),
// rappel sur Discord avant chaque live et prochain live envoyé aux widgets (compte à rebours « prochain live »).
class Schedule {
  constructor(hub) {
    this.hub = hub;
    setInterval(() => this.tick(), 60000);
    setTimeout(() => this.tick(), 15000);
  }

  get cfg() { return this.hub.config.data.schedule; }

  // prochaine date d'un créneau (les créneaux hebdomadaires avancent de 7 jours tant qu'ils sont passés)
  next(item, now = Date.now()) {
    let t = new Date(item.start).getTime();
    if (!t) return 0;
    const end = t + (item.duration || 120) * 60000;
    if (item.weekly) while (t + (item.duration || 120) * 60000 < now) t += 7 * 86400000;
    else if (end < now) return 0;
    return t;
  }

  upcoming() {
    return this.cfg.items.map(i => ({ ...i, at: this.next(i) })).filter(i => i.at).sort((a, b) => a.at - b.at);
  }

  nextLive() {
    const n = this.upcoming().find(i => i.at > Date.now());
    return n ? { at: n.at, title: n.title, game: n.game } : null;
  }

  async add(item) {
    const it = { id: Math.random().toString(36).slice(2, 10), start: item.start, duration: Math.max(15, +item.duration || 120),
      title: String(item.title || "").slice(0, 140), game: String(item.game || ""), weekly: !!item.weekly, remind: Math.max(0, +item.remind || 0), twitchId: "" };
    if (!new Date(it.start).getTime()) throw new Error("date invalide");
    let twitch = "";
    try { it.twitchId = await this.hub.twitch.addSegment(it); twitch = "ajouté au planning Twitch"; }
    catch (e) { twitch = `pas ajouté sur Twitch : ${e.message}`; }
    this.cfg.items.push(it);
    this.hub.config.save();
    this.push();
    return { ok: true, item: it, twitch };
  }

  async remove(id) {
    const it = this.cfg.items.find(i => i.id === id);
    if (!it) return { ok: false, error: "créneau inconnu" };
    if (it.twitchId) await this.hub.twitch.deleteSegment(it.twitchId).catch(e => this.hub.log("twitch", "avert", `Planning Twitch : ${e.message}`));
    this.cfg.items = this.cfg.items.filter(i => i !== it);
    this.hub.config.save();
    this.push();
    return { ok: true };
  }

  push() { this.hub.broadcast({ kind: "schedule", next: this.nextLive(), items: this.upcoming() }); }

  tick() {
    const now = Date.now();
    let changed = false;
    // créneaux uniques passés depuis plus d'un jour : retirés
    const keep = this.cfg.items.filter(i => i.weekly || new Date(i.start).getTime() + (i.duration || 120) * 60000 > now - 86400000);
    if (keep.length !== this.cfg.items.length) { this.cfg.items = keep; changed = true; }
    for (const i of this.upcoming()) {
      if (!i.remind || now < i.at - i.remind * 60000 || now >= i.at) continue;
      const key = `${i.id}@${i.at}`;
      if (this.cfg.sent?.[key]) continue;
      this.cfg.sent = { ...Object.fromEntries(Object.entries(this.cfg.sent || {}).filter(([, t]) => now - t < 8 * 86400000)), [key]: now };
      changed = true;
      this.remind(i);
    }
    if (changed) { this.hub.config.save(); this.push(); }
  }

  remind(i) {
    const n = this.hub.notify, min = Math.max(1, Math.round((i.at - Date.now()) / 60000));
    const when = min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? String(min % 60).padStart(2, "0") : ""}` : `${min} min`;
    const channel = (this.hub.config.data.twitch.channel || "").toLowerCase();
    return n.post("Rappel de live", {
      content: `⏰ Live dans ${when} !`,
      embed: { title: i.title || `${n.brand} en live bientôt`, url: channel ? `https://www.twitch.tv/${channel}` : undefined, color: 0xfae664,
        description: `${i.game ? `**${i.game}**\n` : ""}<t:${Math.floor(i.at / 1000)}:F>`, footer: { text: "BL Studio · Planning" } },
      json: { event: "reminder", title: i.title, game: i.game, at: new Date(i.at).toISOString(), minutes: min },
    });
  }
}

module.exports = Schedule;

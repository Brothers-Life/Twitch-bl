// Historique des lives : un résumé par live terminé, enregistré dans data/history.json.
// Un live commence quand le Hub se voit en direct (Hub.isLive) et se termine après 2 minutes hors ligne.
// Les compteurs de la session du Hub ne repartent pas à zéro entre deux lives : on travaille donc par différence
// avec les totaux relevés au début du live.
const PLATFORMS = ["twitch", "tiktok", "youtube"];
const MIN_MINUTES = 5;     // en dessous, c'est un essai, pas un live
const KEEP = 300;
const sum = o => PLATFORMS.reduce((a, p) => a + (o?.[p] || 0), 0);

class History {
  constructor(hub, store, { tickMs = 60000 } = {}) {
    this.hub = hub;
    this.store = store;
    if (!Array.isArray(store.data.sessions)) store.data.sessions = [];
    // un live était en cours quand le Hub s'est arrêté : il est clos avec ce qu'on en savait
    if (store.data.current) { this.close(store.data.current); store.data.current = null; store.save(); }
    this.cur = null;
    this.off = 0;
    this.chat0 = null;            // références des classements au début du live : en mémoire seulement (pas dans data/history.json)
    this.sup0 = null;
    this.early = [];           // moments marqués avant que le live soit repéré (première minute)
    if (tickMs) setInterval(() => this.tick(), tickMs).unref?.();
  }

  totals() {
    const s = this.hub.stats.snapshot();
    return { messages: sum(s.messages), chatters: sum(s.chatters), follows: s.events.follow || 0,
      subs: (s.events.sub || 0) + (s.events.giftsub || 0) + (s.events.member || 0), raids: s.events.raid || 0,
      bits: s.bits || 0, diamonds: s.diamonds || 0, money: (s.donations || 0) + (s.superchats || 0), viewers: s.viewers };
  }

  tick(now = Date.now()) {
    const live = this.hub.isLive();
    if (!live && !this.cur) return;
    const t = this.totals();
    if (live && !this.cur) { const ss = this.hub.stats.session || {};
      this.cur = { start: now, end: now, base: t, last: t, peak: 0, viewerSum: 0, samples: 0, peakBy: Object.fromEntries(PLATFORMS.map(p => [p, 0])),
        marks: [...this.early.filter(m => now - m.t < 180000)] }; this.early = []; this.chat0 = { ...(ss.topChatters || {}) }; this.sup0 = { ...(ss.topSupporters || {}) };
      try { Promise.resolve(this.hub.onLiveStart?.()).catch(() => {}); } catch {} }
    // titre et catégorie Twitch du live, pour savoir plus tard ce qui marche (page Analyse)
    if (live && this.cur && this.cur.title === undefined) { const c0 = this.cur; c0.title = ""; c0.game = "";
      Promise.resolve(this.hub.twitch?.channelInfo?.()).then(i => { if (i && !i.error) { c0.title = String(i.title || "").slice(0, 140); c0.game = String(i.game || "").slice(0, 80); } }).catch(() => {}); }
    const c = this.cur;
    if (live) {
      this.off = 0;
      const v = sum(t.viewers);
      c.end = now; c.last = t; c.peak = Math.max(c.peak, v); c.viewerSum += v; c.samples++;
      for (const p of PLATFORMS) c.peakBy[p] = Math.max(c.peakBy[p], t.viewers[p] || 0);
      this.store.data.current = c; this.store.save();
      return;
    }
    if (++this.off < 2) return;
    this.close(c);
    this.cur = null; this.off = 0; this.chat0 = this.sup0 = null;
    this.store.data.current = null; this.store.save();
  }

  // la session du Hub a été remise à zéro pendant un live : les références repartent des totaux actuels (sinon différences négatives)
  rebase() {
    if (!this.cur) return;
    const t = this.totals(), ss = this.hub.stats.session || {};
    this.cur.base = t; this.cur.last = t;
    this.chat0 = { ...(ss.topChatters || {}) }; this.sup0 = { ...(ss.topSupporters || {}) };
  }

  // moment marqué pendant le live (marqueur, clip, replay gardé) : il apparaît dans le bilan
  mark(label, kind = "mark", url = "", now = Date.now()) {
    this.early = this.early.filter(x => now - x.t < 180000);   // marques hors ligne trop anciennes : écartées
    const m = { t: now, kind, label: String(label || "").slice(0, 140), ...(url ? { url: String(url).slice(0, 300) } : {}) };
    const list = this.cur ? (this.cur.marks = this.cur.marks || []) : this.early;
    if (list.length >= 200) return false;
    list.push(m);
    return true;
  }

  // détail du live pour le bilan : par différence avec ce qui était compté à son début
  recap(c) {
    const ss = this.hub.stats.session || {};
    const top = (now, was, n) => Object.entries(now || {}).map(([k, v]) => [k, v - ((was || {})[k] || 0)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, n)
      .map(([k, v]) => ({ platform: k.split(":")[0], user: k.slice(k.indexOf(":") + 1), value: Math.round(v * 100) / 100 }));
    const line = (ss.timeline || []).filter(p => p.t >= c.start - 60000 && p.t <= c.end + 60000).map(p => ({ t: p.t, v: p.viewers || 0, m: PLATFORMS.reduce((a, k) => a + (p[k] || 0), 0) }));
    const best = line.reduce((a, p) => (p.m > (a?.m || 0) ? p : a), null);
    return { chatters: top(ss.topChatters, this.chat0, 5), supporters: top(ss.topSupporters, this.sup0, 5), best: best && best.m >= 5 ? { t: best.t, messages: best.m } : null,
      marks: (c.marks || []).slice(0, 200), line: line.map(p => [Math.round((p.t - c.start) / 60000), p.v, p.m]) };
  }

  close(c) {
    if (!c || !c.base || !c.last) return;
    const minutes = Math.round((c.end - c.start) / 60000);
    if (minutes < MIN_MINUTES) return;
    let recap = null; try { recap = this.recap(c); } catch {}
    const d = k => Math.max(0, Math.round(((c.last[k] || 0) - (c.base[k] || 0)) * 100) / 100);
    this.store.data.sessions.push({ start: c.start, end: c.end, minutes, title: c.title || "", game: c.game || "", peak: c.peak, avg: c.samples ? Math.round(c.viewerSum / c.samples) : 0, peakBy: c.peakBy,
      messages: d("messages"), chatters: d("chatters"), follows: d("follows"), subs: d("subs"), raids: d("raids"), bits: d("bits"), diamonds: d("diamonds"), money: d("money"), ...(recap ? { recap } : {}) });
    try { this.hub.broadcast?.({ kind: "recap", session: this.store.data.sessions[this.store.data.sessions.length - 1] }); } catch {}
    if (this.store.data.sessions.length > KEEP) this.store.data.sessions.splice(0, this.store.data.sessions.length - KEEP);
    this.hub.log?.("hub", "info", `Live enregistré dans l'historique : ${minutes} min, pic ${c.peak} spectateurs.`);
  }

  clear() { this.store.data.sessions = []; this.store.save(); }

  view() {
    const c = this.cur;
    return { sessions: this.store.data.sessions,
      current: c ? { start: c.start, minutes: Math.round((c.end - c.start) / 60000), peak: c.peak, avg: c.samples ? Math.round(c.viewerSum / c.samples) : 0 } : null };
  }
}

module.exports = History;

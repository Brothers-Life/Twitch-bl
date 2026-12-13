// YouTube Live : lecture du chat, Super Chats, nouveaux membres et spectateurs,
// via le paquet npm youtubei.js (chargé de façon tolérante) ; à défaut, lecture directe de l'API interne
// du lecteur YouTube (aucune clé ni compte nécessaire). Lecture seule.
const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36", "Accept-Language": "fr-FR,fr;q=0.9" };

// youtubei.js est un module ESM : require() le charge sous Node >= 22 ; sinon import() dynamique.
// Toute erreur (paquet absent, incompatible…) donne null et le code de repli prend le relais.
// montant d'un Super Chat : le séparateur décimal est le dernier « , » ou « . » suivi d'1-2 chiffres en fin de nombre ; les autres sont des milliers
function parseAmount(txt) {
  const n = String(txt || "").replace(/[^\d,.]/g, "");
  const m = /^(.*\d)[,.](\d{1,2})$/.exec(n);
  return parseFloat(m ? m[1].replace(/[,.]/g, "") + "." + m[2] : n.replace(/[,.]/g, "")) || 0;
}

let libPromise = null;
function loadLib() {
  if (!libPromise) libPromise = (async () => {
    let mod = null;
    try { mod = require("youtubei.js"); } catch {}
    if (!mod?.Innertube) { try { mod = await import("youtubei.js"); } catch { mod = null; } }
    const Innertube = mod?.Innertube || mod?.default?.Innertube;
    if (!Innertube) return null;
    try { mod.Log?.setLevel(mod.Log.Level.NONE); } catch {}              // la lib journalise sur la console chaque nœud inconnu : bruit inutile
    const yt = await Innertube.create({ retrieve_player: false });   // pas de lecteur : inutile pour le chat, démarrage plus rapide
    return yt;
  })().catch(() => null);
  return libPromise;
}

const runs = r => (r?.runs || []).map(x => x.text ?? x.emoji?.shortcuts?.[0] ?? "").join("") || r?.simpleText || "";

class YouTube {
  constructor(hub) {
    this.hub = hub;
    this.status = { live: "off", detail: "" };
    this.timer = null;
    this.run = 0;
  }

  get cfg() { return this.hub.config.data.youtube; }

  setStatus(state, detail = "") { this.status = { live: state, detail }; this.hub.broadcastStatus(); }

  stop() {
    this.run++; clearTimeout(this.timer); clearInterval(this.viewTimer); this.videoId = null;
    this.stopChat();
    this.hub.stats.setViewers("youtube", 0);
  }

  stopChat() {
    const chat = this.chat; this.chat = null;
    if (!chat) return;
    try { chat.removeAllListeners?.(); } catch {}
    try { chat.stop(); } catch {}
  }

  async start() {
    this.stop();
    const run = this.run;
    const target = (this.cfg.channel || "").trim();
    if (!target) { this.setStatus("off", "Chaîne YouTube non renseignée"); return; }
    try {
      this.setStatus("connecting", "Recherche du live…");
      const videoId = await this.findLive(target);
      if (run !== this.run) return;
      if (!videoId) throw Object.assign(new Error("Pas de live en cours"), { offline: true });
      if (await this.startLib(target, videoId, run)) return;     // youtubei.js ; sinon repli ci-dessous
      if (run !== this.run) return;
      const html = await (await fetch(`https://www.youtube.com/live_chat?is_popout=1&v=${videoId}`, { headers: UA })).text();
      this.key = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1];
      this.client = html.match(/"INNERTUBE_CONTEXT_CLIENT_VERSION":"([^"]+)"/)?.[1] || "2.20260101.00.00";
      let cont = html.match(/"continuation":"([^"]+)"/)?.[1];
      if (!this.key || !cont) throw new Error("Chat introuvable (live privé ou chat désactivé ?)");
      this.videoId = videoId;
      this.setStatus("on", `Connecté au live ${videoId}`);
      this.viewTimer = setInterval(() => this.pollViewers(), 30000);
      this.pollViewers();
      this.poll(cont, run, true);
    } catch (e) {
      if (run !== this.run) return;
      this.setStatus("off", e.offline ? "Pas de live YouTube en cours (nouvel essai dans 1 min)" : `Erreur : ${e.message}`);
      this.timer = setTimeout(() => this.start(), 60000);
    }
  }

  async findLive(target) {
    if (/^[\w-]{11}$/.test(target)) return target;                     // identifiant de vidéo direct
    const m = target.match(/(?:v=|youtu\.be\/|\/live\/)([\w-]{11})/);
    if (m) return m[1];
    const yt = await loadLib();
    if (yt) {
      try {
        const id = await this.findLiveLib(yt, target);
        return id;                                                      // identifiant, ou null : pas de live
      } catch (e) {
        if (e.offline || e.notFound) throw e;
        this.hub.log?.("youtube", "avertissement", `youtubei.js : recherche du live impossible, lecture de page à la place (${String(e.message).slice(0, 120)})`);
      }
    }
    return this.findLivePage(target);
  }

  // Résolution via youtubei.js : /live d'une chaîne donne la page de la vidéo en direct, ou la page de la chaîne s'il n'y a pas de live.
  async findLiveLib(yt, target) {
    const handle = target.startsWith("@") || target.startsWith("UC") ? target : `@${target}`;
    const base = handle.startsWith("UC") ? `https://www.youtube.com/channel/${handle}` : `https://www.youtube.com/${handle}`;
    let ep;
    try { ep = await yt.resolveURL(`${base}/live`); }
    catch (e) {
      if (e?.info?.status_code === 404 || /\b404\b/.test(String(e?.message))) throw Object.assign(new Error("chaîne introuvable"), { notFound: true });
      throw e;
    }
    const videoId = ep?.payload?.videoId;
    if (videoId) {
      const info = await yt.getInfo(videoId);
      return info.basic_info?.is_live ? videoId : null;
    }
    if (ep?.payload?.browseId) {                                          // page de chaîne : existe-t-elle vraiment ? (un UC… inventé est résolu sans erreur)
      try { await yt.getChannel(ep.payload.browseId); }
      catch (e) { if (/does not exist|not found|404/i.test(String(e?.message))) throw Object.assign(new Error("chaîne introuvable"), { notFound: true }); throw e; }
      return null;
    }
    throw new Error("réponse inattendue");
  }

  async findLivePage(target) {
    const handle = target.startsWith("@") || target.startsWith("UC") ? target : `@${target}`;
    const base = handle.startsWith("UC") ? `https://www.youtube.com/channel/${handle}` : `https://www.youtube.com/${handle}`;
    const res = await fetch(`${base}/live`, { headers: UA });
    if (res.status === 404) throw new Error("chaîne introuvable");   // identifiant mal écrit : on le dit au lieu d'attendre un live
    const html = await res.text();
    if (!/"isLive(?:Now|Content)":true/.test(html)) return null;
    return html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/)?.[1]
        || html.match(/"videoId":"([\w-]{11})"/)?.[1];
  }

  // Lecture du chat via youtubei.js. Renvoie true si le chat est lancé, false pour laisser le repli (lecture de page) prendre le relais.
  async startLib(target, videoId, run) {
    const yt = await loadLib();
    if (!yt || run !== this.run) return false;
    let chat, info;
    try {
      info = await yt.getInfo(videoId);
      if (run !== this.run) return true;
      if (!info.livechat) throw Object.assign(new Error("Chat introuvable (live privé ou chat désactivé ?)"), { final: true });
      chat = info.getLiveChat();
      if (!chat) throw Object.assign(new Error("Chat introuvable (live privé ou chat désactivé ?)"), { final: true });
    } catch (e) {
      if (e.final) throw e;
      this.hub.log?.("youtube", "avertissement", `youtubei.js : chat indisponible, lecture de page à la place (${String(e.message).slice(0, 120)})`);
      return false;
    }
    if (run !== this.run) { try { chat.stop(); } catch {} return true; }
    this.chat = chat;
    this.videoId = videoId;
    chat.on("chat-update", a => { if (run === this.run) { try { this.handleLib(a); } catch {} } });
    chat.on("metadata-update", m => {
      if (run !== this.run) return;
      const v = m?.views?.view_count_node;
      const n = v?.original_view_count ?? parseInt(String(v?.view_count?.toString?.() || "").replace(/\D/g, ""));
      if (Number.isFinite(n)) this.hub.stats.setViewers("youtube", n);
    });
    chat.on("error", e => { if (run === this.run) this.hub.log?.("youtube", "avertissement", `youtubei.js : ${String(e?.message || e).slice(0, 160)}`); });
    chat.on("end", () => {
      if (run !== this.run || this.chat !== chat) return;
      this.stopChat(); this.videoId = null;
      this.setStatus("off", "Live YouTube terminé ou chat indisponible (nouvel essai dans 1 min)");
      this.timer = setTimeout(() => this.start(), 60000);
    });
    this.setStatus("on", `Connecté au live ${videoId}`);
    this.setViewersFromInfo(info);
    // YouTube n'envoie plus le nombre de spectateurs dans updated_metadata : on relit la page de la vidéo toutes les 30 s.
    this.viewTimer = setInterval(async () => {
      try { const i = await yt.getInfo(videoId); if (run === this.run) this.setViewersFromInfo(i); } catch {}
    }, 30000);
    chat.start();                                                           // le 1er lot (historique) n'est pas émis par la lib : seulement les nouveaux messages
    return true;
  }

  setViewersFromInfo(info) {
    const v = info?.primary_info?.view_count;
    const n = v?.original_view_count ?? parseInt(String(v?.view_count?.toString?.() || "").replace(/\D/g, ""));
    if (Number.isFinite(n)) this.hub.stats.setViewers("youtube", n);
  }

  handleLib(action) {
    if (action?.type !== "AddChatItemAction") return;
    const item = action.item;
    if (!item) return;
    const txt = x => (x?.toString?.() ?? "");
    switch (item.type) {
      case "LiveChatTextMessage":
        return this.hub.emit({ type: "chat", platform: "youtube", user: item.author?.name || "Spectateur", message: txt(item.message),
          mod: !!(item.author?.is_moderator || item.author?.is_creator) });
      case "LiveChatPaidMessage":
      case "LiveChatPaidSticker": {
        const amountText = item.purchase_amount || "";
        return this.hub.emit({ type: "superchat", platform: "youtube", user: item.author?.name || "", message: item.type === "LiveChatPaidMessage" ? txt(item.message) : "", amountText,
          amount: parseAmount(amountText) });
      }
      case "LiveChatMembershipItem":
        return this.hub.emit({ type: "member", platform: "youtube", user: item.author?.name || "", message: txt(item.header_subtext) });
      case "LiveChatSponsorshipsGiftPurchaseAnnouncement":
        return this.hub.emit({ type: "giftsub", platform: "youtube", user: txt(item.header?.author_name),
          amount: parseInt(txt(item.header?.primary_text).replace(/\D/g, "")) || 1 });
    }
  }

  async poll(cont, run, first) {
    if (run !== this.run) return;
    let next = cont, wait = 3000;
    try {
      const res = await fetch(`https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${this.key}&prettyPrint=false`, {
        method: "POST", headers: { ...UA, "Content-Type": "application/json" },
        body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: this.client } }, continuation: cont }),
      });
      const data = await res.json();
      if (run !== this.run) return;
      const lc = data.continuationContents?.liveChatContinuation;
      if (!lc) throw new Error("fin du chat");
      const c = lc.continuations?.[0];
      const cd = c?.invalidationContinuationData || c?.timedContinuationData || c?.reloadContinuationData;
      next = cd?.continuation || cont;
      wait = Math.min(Math.max(cd?.timeoutMs || 3000, 1500), 8000);
      // le 1er lot = historique, ignoré ; une erreur sur un message ne doit pas passer pour la fin du chat
      if (!first) for (const a of lc.actions || []) { try { this.handle(a.addChatItemAction?.item); } catch (e) { this.hub.log?.("youtube", "avertissement", `Message YouTube ignoré : ${String(e?.message || e).slice(0, 120)}`); } }
    } catch (e) {
      if (run !== this.run) return;
      this.setStatus("off", "Live YouTube terminé ou chat indisponible (nouvel essai dans 1 min)");
      this.timer = setTimeout(() => this.start(), 60000);
      return;
    }
    if (run !== this.run) return;
    this.timer = setTimeout(() => this.poll(next, run, false), wait);
  }

  handle(item) {
    if (!item) return;
    const t = item.liveChatTextMessageRenderer;
    if (t) return this.hub.emit({ type: "chat", platform: "youtube", user: runs(t.authorName) || "Spectateur", message: runs(t.message),
      mod: (t.authorBadges || []).some(b => /MODERATOR|OWNER/.test(b.liveChatAuthorBadgeRenderer?.icon?.iconType || "")) });
    const p = item.liveChatPaidMessageRenderer;
    if (p) {
      const txt = runs(p.purchaseAmountText);
      return this.hub.emit({ type: "superchat", platform: "youtube", user: runs(p.authorName), message: runs(p.message), amountText: txt,
        amount: parseAmount(txt) });
    }
    const mb = item.liveChatMembershipItemRenderer;
    if (mb) return this.hub.emit({ type: "member", platform: "youtube", user: runs(mb.authorName), message: runs(mb.headerSubtext) });
    const g = item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer;
    if (g) return this.hub.emit({ type: "giftsub", platform: "youtube", user: runs(g.header?.liveChatSponsorshipsHeaderRenderer?.authorName),
      amount: parseInt(runs(g.header?.liveChatSponsorshipsHeaderRenderer?.primaryText).replace(/\D/g, "")) || 1 });
  }

  async pollViewers() {
    if (!this.videoId) return;
    try {
      const res = await fetch(`https://www.youtube.com/youtubei/v1/updated_metadata?key=${this.key}&prettyPrint=false`, {
        method: "POST", headers: { ...UA, "Content-Type": "application/json" },
        body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: this.client } }, videoId: this.videoId }),
      });
      const data = await res.json();
      for (const a of data.actions || []) {
        const v = a.updateViewershipAction?.viewCount?.videoViewCountRenderer;
        if (v) this.hub.stats.setViewers("youtube", parseInt(v.originalViewCount || runs(v.viewCount).replace(/\D/g, "")) || 0);
      }
    } catch {}
  }
}

module.exports = YouTube;

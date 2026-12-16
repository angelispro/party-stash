// Party Stash: sharing out a fight (the owner's pick: A's ledger grid, with C's claims). The GM selects the fallen or the
// loot piles and opens Share the Loot: every thing they carry is a row, each hero and the stash a column. "Ask the players"
// puts a claim page on each player's screen, where they mark need or want and may add a line in their own hand; their
// marks ring the grid's boxes and settle what they can by themselves (one who needs it gets it; a tie gets a roll).
// Whatever is left unticked, and the odd coin, goes to the stash.
(() => {
  const S = globalThis.PartyStash;
  const { esc, t } = S;
  const ID = S.ID;

  const split = () => { const s = S.setting("split"); return s && s.id ? S.splitNow(s) : null; };
  /** The lead GM writes the split; everyone redraws from the setting. */
  // One save at a time (0.3.1): two players' claims arriving together each read the split before the other's was written,
  // and the second save wiped the first (found with two live players). Every change now waits for the one before it.
  let saving = Promise.resolve();
  S.saveSplit = (mut) => {
    if (!S.isLeadGM()) return Promise.resolve();
    saving = saving.then(async () => {
      const s = foundry.utils.deepClone(split() ?? {});
      mut(s);
      await S.putSplit(s);
    }).catch((e) => console.error(`${ID} | saving the share-out failed`, e));
    return saving;
  };
  /** 0.15.0: vault.js moves the share-out in its turn; a failure reaches the caller. */
  S.splitTurn = (job) => { const run = saving.then(job); saving = run.catch(() => {}); return run; };
  /** Rows the GM has not ticked by hand follow the players' claims. */
  const settle = (s) => {
    for (const r of s.rows ?? []) {
      if (r.touched) continue;
      const sug = S.suggest(r.qty, s.claims?.[r.key] ?? {});
      r.picks = sug.picks; r.tie = sug.tie;
    }
  };
  S.takeClaims = (msg) => S.saveSplit((s) => {
    if (!s.id || msg.splitId !== s.id) return;
    // 0.12.0: a claim is for a hero the sender owns (msg.userId is Foundry's sender id, main.js onSocket).
    const user = game.users.get(msg.userId), hero = game.actors.get(msg.actorId);
    if (!user || !hero || (!user.isGM && !hero.testUserPermission(user, "OWNER"))) return;
    msg = { ...msg, name: hero.name };
    // 0.13.5: only this split's rows and the three marks count; any other key or kind in a forged message is dropped, so
    // it can't grow the split setting (or write "__proto__" onto the GM client's objects).
    s.claims ??= {}; s.sent ??= {};
    for (const [key, m] of S.cleanMarks(msg.marks, s.rows)) {
      if (!Object.hasOwn(s.claims, key)) s.claims[key] = {};
      if (m.kind === "pass") delete s.claims[key][msg.userId];
      else s.claims[key][msg.userId] = { kind: m.kind, note: m.note, actorId: msg.actorId, name: msg.name };
    }
    s.sent[msg.userId] = true;
    settle(s);
  });

  /** What the selected tokens carry: one row a thing, and their coin. */
  function gather(tokens) {
    const stashId = S.stash()?.id, heroIds = new Set(S.heroes().map((h) => h.id));
    const rows = [], coin = {}, sources = [];
    for (const tok of tokens) {
      const doc = tok.document ?? tok, actor = doc?.actor;
      if (!actor || actor.id === stashId || heroIds.has(actor.id)) continue;
      sources.push(doc.uuid);
      Object.assign(coin, S.addCoin(coin, actor.system?.currency ?? {}));
      for (const it of actor.items) {
        if (!S.isLoot(it)) continue;
        const sub = [it.system?.rarity ? t(`Rarity.${it.system.rarity}`) : "", it.system?.attunement ? t("Attune") : ""].filter((x) => x && !x.startsWith("PARTYSTASH.")).join(", ");
        const unid = S.isUnidentified(it) ? S.shownName(it, { fallback: t("UnknownThing") }) : null;
        rows.push({ key: `${doc.uuid}|${it.id}`, src: doc.uuid, itemId: it.id, name: S.trueName(it), unid, img: it.img, qty: S.qtyOf(it), sub, from: doc.name, picks: {}, touched: false, tie: [] });
      }
    }
    return { rows, coin, sources };
  }

  /** Open the share-out: a new one from the selected tokens, or the one under way. */
  S.openShare = async (tokens = canvas?.tokens?.controlled ?? []) => {
    if (!game.user.isGM) return;
    // 0.13.1: the share-out is kept by the active GM (only that GM's ticks are saved), so a second GM is told who runs it.
    if (!S.isLeadGM()) return ui.notifications.info(t("Share.LeadOnly", { name: game.users.activeGM?.name ?? "" }));
    const cur = split();
    const g = tokens.length ? gather(tokens) : null;
    if (g && (g.rows.length || S.toCp(g.coin))) {
      if (cur && Object.keys(cur.sent ?? {}).length) {
        const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("ShareButton") }, content: `<p>${esc(t("StartOver", { title: cur.title }))}</p>`, rejectClose: false });
        if (!ok) return S.showShare();
      }
      const title = canvas?.scene?.navName || canvas?.scene?.name || t("TheFight");
      await S.putSplit({ id: foundry.utils.randomID(), title, at: Date.now(), ...g, asked: false, claims: {}, sent: {}, away: S.awayNow() });
      return S.showShare();
    }
    if (cur) return S.showShare();
    ui.notifications.info(t("SelectFirst"));
  };
  /** When a fight ends (main.js): offer its share-out, the fallen already gathered. */
  S.offerShare = async (fallen) => {
    const g = gather(fallen);
    if (!g.rows.length && !S.toCp(g.coin)) return;
    // The owner's pick (0.4.0): share it out with Party Stash, or let the players loot the fallen themselves in Item
    // Piles (each fallen token becomes a loot pile), or not now. table-dock-popup: Table Dock holds it during Roleplay.
    const pick = await foundry.applications.api.DialogV2.wait({ window: { title: t("AfterFight.Title") }, position: { width: 460 }, classes: ["party-stash-dialog", "table-dock-popup"], rejectClose: false,
      content: `<p>${esc(t("AfterFight.Question", { n: fallen.length, things: ((k) => (k === 1 ? t("AfterFight.ThingOne") : t("AfterFight.Things", { n: k })))(g.rows.reduce((n, r) => n + r.qty, 0)), coin: S.coinText(g.coin, t("Coin.none")) }))}</p>`,
      buttons: [{ action: "share", label: t("AfterFight.Share"), default: true }, { action: "loot", label: t("AfterFight.Loot") }, { action: "later", label: t("AfterFight.Later") }] });
    if (pick === "share") return S.openShare(fallen);
    if (pick === "loot") {
      try { await S.api()?.turnTokensIntoItemPiles(fallen); ui.notifications.info(t("AfterFight.Looted", { n: fallen.length })); }
      catch (e) { console.warn(e); ui.notifications.warn(t("AfterFight.LootFailed")); }
    }
  };
  /** 0.8.1: rows on Marshal's card waiting on the share-out, each told the outcome once (null when closed unshared). */
  S.sharedWaiters = [];
  S.sharedNow = (said) => { const ws = S.sharedWaiters.splice(0); for (const w of ws) { try { w(said); } catch { /* a row that stopped waiting */ } } };
  /** 0.8.0 (the owner's pick A): the spoils as a row on Marshal's card when a fight ends, in place of the question. */
  S.spoilsPart = (ask) => {
    const combat = ask?.combat;
    if (!S.isLeadGM() || !S.setting("afterFight") || !S.marshalHosts(combat)) return;
    const fallen = S.fallenOf(combat);
    if (!fallen.length) return;
    const g = gather(fallen);
    if (!g.rows.length && !S.toCp(g.coin)) return;
    const k = g.rows.reduce((n, r) => n + r.qty, 0);
    const things = k === 1 ? t("AfterFight.ThingOne") : t("AfterFight.Things", { n: k });
    ask.parts.push({ id: "spoils", module: game.modules.get("party-stash")?.title ?? "Party Stash", title: t("Part.Title"), line: t("Part.Line", { things, coin: S.coinText(g.coin, t("Coin.none")) }),
      buttons: [{ key: "share", label: t("AfterFight.Share"), main: true }, { key: "ask", label: t("Part.Ask") }, { key: "loot", label: t("AfterFight.Loot") }],
      data: { tokens: fallen.map((td) => td.uuid) } });
  };
  /** A press on that row: the share-out opens with the fallen gathered, or the fallen become loot piles for the players. */
  S.spoilsPress = (press) => {
    if (press?.part !== "spoils") return;
    press.result = (async () => {
      const fallen = (await Promise.all((press.data?.tokens ?? []).map((u) => fromUuid(u)))).filter(Boolean);
      if (!fallen.length) { ui.notifications.warn(t("Part.Gone")); return null; }
      if (press.key === "share" || press.key === "ask") {
        // 0.8.1: the row waits for the share-out: it says who got a share, or stays as it was if the window is closed unshared.
        const shared = new Promise((resolve) => { S.sharedWaiters.push(resolve); });
        await S.openShare(fallen);
        // 0.9.0: Ask the players opens each player's claim page at once (held in Table Dock's tray during Roleplay).
        if (press.key === "ask") await S.saveSplit((s) => { s.asked = true; });
        return shared;
      }
      if (press.key === "loot") {
        try { await S.api()?.turnTokensIntoItemPiles(fallen); return t("Part.Looted", { n: fallen.length }); }
        catch (e) { console.warn(e); ui.notifications.warn(t("AfterFight.LootFailed")); return null; }
      }
      return null;
    })();
  };
  S.showShare = () => { S.shareApp ??= new S.ShareApp(); S.shareApp.render({ force: true }); };

  /** Every client: redraw; a player is shown the claim page when the GM asks, and it goes when the loot is shared. */
  S.onSplitChange = () => {
    const s = split();
    if (S.shareApp?.rendered) s ? S.shareApp.render() : S.shareApp.close();
    if (game.user?.isGM) return;
    if (!s || !s.asked) { if (S.claimApp?.rendered) S.claimApp.close({ quiet: true }); return; }
    S.claimApp ??= new S.ClaimApp();
    if (S.claimApp.rendered) S.claimApp.render();
    else if (S.claimApp.dismissed !== s.id && S.myHero()) S.claimApp.render({ force: true });
  };

  const markOf = (claims = {}, actorId) => Object.values(claims).find((c) => c.actorId === actorId)?.kind ?? "";

  /* ================= the GM's window ================= */
  S.ShareApp = class extends S.BookApp {
    static DEFAULT_OPTIONS = {
      id: "party-stash-share", classes: ["party-stash"], tag: "section",
      window: { title: "PARTYSTASH.ShareButton", icon: "fa-solid fa-coins", resizable: true },
      position: { width: 1000, height: 720 },
      actions: {
        pick: function (_e, el) { return this.pick(el.dataset.key, el.dataset.to); },
        roll: function (_e, el) { return S.press(`roll ${el.dataset.key}`, () => this.rollOff(el.dataset.key)); },
        ask: function () { return S.saveSplit((s) => { s.asked = true; }); },
        // 0.13.0: one press. Two quick presses used to share the coin out twice.
        share: function () { return S.press("shareOut", () => this.shareOut()); },
        away: function (_e, el) { return S.saveSplit((s) => { const a = new Set(s.away ?? []); a.has(el.dataset.id) ? a.delete(el.dataset.id) : a.add(el.dataset.id); s.away = [...a]; for (const r of s.rows ?? []) if (r.picks?.[el.dataset.id] && a.has(el.dataset.id)) delete r.picks[el.dataset.id]; }); }
      }
    };

    async _prepareContext() {
      const s = split();
      const heroes = S.heroes(), away = new Set(s?.away ?? []);
      const here = heroes.filter((h) => !away.has(h.id)), gone = heroes.filter((h) => away.has(h.id));
      const total = s ? S.toCp(s.coin) : 0, keep = S.setting("away") === "keep";
      const cut = S.splitWithAway(total, here.length, gone.length, S.setting("takes"), S.setting("round"), keep);
      const players = (game.users ?? []).filter((u) => !u.isGM && here.some((h) => S.playersOf(h).some((p) => p.id === u.id)));
      return { s, heroes, here, gone, away, keep, total, cut, players, short: S.shortNames(heroes), answered: players.filter((u) => s?.sent?.[u.id]).length };
    }

    draw(c) {
      if (!c.s) return S.book({ leaves: [S.leaf({ body: `<p class="ps-empty">${esc(t("SelectFirst"))}</p>`, rune: "share the loot" })] });
      const { s, heroes } = c;
      // Away heroes get no column (0.3.1: six away squeezed the grid); they sit on one line above it, a press brings one back.
      const cols = [...c.here.map((h) => ({ id: h.id, name: c.short[h.id] ?? h.name, full: h.name, away: false })), { id: "stash", name: t("Stash"), stash: true }];
      const awayLine = c.gone.length ? `<div class="ps-awayline"><span>${esc(t("Away.Title"))}</span>${c.gone.map((h) => `<button type="button" class="ps-colname ps-back" data-action="away" data-id="${h.id}" title="${esc(t("Away.Back", { who: h.name }))}">${esc(c.short[h.id] ?? h.name)}</button>`).join("")}</div>` : "";
      const head = `<tr><th>${esc(t("Thing"))}</th>${cols.map((col) => col.stash
        ? `<th class="ps-st">${S.knot("ps-thknot")}${esc(col.name)}</th>`
        : `<th class="${col.away ? "ps-awaycol" : ""}"><button type="button" class="ps-colname" data-action="away" data-id="${col.id}" title="${esc(t(col.away ? "Away.Back" : "Away.Mark", { who: col.full }))}">${esc(col.name)}${col.away ? `<small>${esc(t("Away.Word"))}</small>` : ""}</button></th>`).join("")}</tr>`;
      const body = (s.rows ?? []).map((r) => {
        const claims = s.claims?.[r.key] ?? {};
        const said = Object.values(claims).map((cl) => `<span class="ps-hand">${esc(t(cl.kind === "need" ? "Claim.needs" : "Claim.wants", { who: cl.name }))}${cl.note ? `: ${esc(cl.note)}` : ""}</span>`).join("");
        const tie = (r.tie ?? []).length && !Object.keys(r.picks ?? {}).length
          ? `<button type="button" class="ps-roll" data-action="roll" data-key="${esc(r.key)}">${esc(t("RollForIt"))}</button>` : "";
        const cells = cols.map((col) => {
          if (col.away) return `<td class="ps-awaycol"></td>`;
          const n = r.picks?.[col.id] ?? 0, mark = col.stash ? "" : markOf(claims, col.id);
          const label = t("Cell", { what: r.name, who: col.full ?? col.name });
          return `<td class="${col.stash ? "ps-stc" : ""}"><button type="button" class="ps-tick ${n ? "ps-on" : ""} ${r.qty > 1 && n ? "ps-n" : ""} ${mark ? `ps-claim-${mark}` : ""}" data-action="pick" data-key="${esc(r.key)}" data-to="${col.id}" aria-label="${esc(label)}" aria-pressed="${n ? "true" : "false"}">${r.qty > 1 && n ? n : ""}</button></td>`;
        }).join("");
        return `<tr><td class="ps-thing"><b>${esc(r.qty > 1 ? `${r.name} ×${r.qty}` : r.name)}</b><i>${esc([r.unid ? t("Share.UnidAs", { name: r.unid }) : "", r.sub, r.from].filter(Boolean).join(" · "))}</i>${said ? `<span class="ps-said">${said}</span>` : ""}${tie}</td>${cells}</tr>`;
      }).join("");
      const left = S.leaf({
        corners: "tl bl", rune: s.title, folio: "1",
        body: `<h3 class="ps-ttl">${esc(s.title)}</h3><div class="ps-under">${esc(t("Share.Under"))}</div>
          ${awayLine}${(s.rows ?? []).length ? `<table class="ps-take"><thead>${head}</thead><tbody>${body}</tbody></table>` : `<p class="ps-empty">${esc(t("Share.NoThings"))}</p>`}`
      });
      const coinLine = S.coinText(S.fromCp(c.total), t("Coin.none"));
      const shares = c.here.map((h) => `<div class="ps-ln ps-share"><span></span><span class="ps-nm">${esc(h.name)}</span><span class="ps-lead"></span><span class="ps-v">${esc(S.coinText(S.fromCp(c.cut.each), "-"))}</span></div>`).join("")
        + `<div class="ps-ln ps-share ps-stline"><span></span><span class="ps-nm">${esc(t("TheStash"))}</span><span class="ps-lead"></span><span class="ps-v">${esc(S.coinText(S.fromCp(c.cut.stash), "-"))}</span></div>`
        + (c.gone.length ? `<div class="ps-under ps-awaynote">${esc(t(c.keep ? "Away.KeptLine" : "Away.SkipLine", { who: c.gone.map((h) => h.name).join(", "), coin: S.coinText(S.fromCp(c.cut.owed), "-") }))}</div>` : "");
      const takes = ["share", "tenth", "nothing"].map((k) => `<option value="${k}" ${S.setting("takes") === k ? "selected" : ""}>${esc(t(`Takes.${k}`))}</option>`).join("");
      const asked = s.asked ? `<div class="ps-under">${esc(t(c.players.length === 1 ? "Share.AnsweredOne" : "Share.Answered", { n: c.answered, of: c.players.length }))}</div>` : "";
      const right = S.leaf({
        corners: "tr br", rune: s.title, folio: "2",
        body: `<h4 class="ps-hd ps-first">${esc(t("Share.Coin"))}</h4><div class="ps-coinbig">${esc(coinLine)}</div>
          <label class="ps-cut"><span>${esc(t("Share.StashTakes"))}</span><select class="ps-sel" name="takes">${takes}</select></label>
          <div class="ps-lines">${shares}</div>
          <h4 class="ps-hd">${esc(t("Share.Unticked"))}</h4><div class="ps-under">${esc(t("Share.UntickedLine"))}</div>
          ${s.asked ? `<h4 class="ps-hd">${esc(t("Share.Claims"))}</h4>${asked}` : ""}`
      });
      const bar = `<button type="button" class="ps-bb" data-action="ask" ${s.asked ? "disabled" : ""}>${esc(t(s.asked ? "Share.Asked" : "Share.Ask"))}</button><span class="ps-space"></span>`
        + `<button type="button" class="ps-bb ps-main" data-action="share">${esc(t("Share.Go"))}</button>`;
      return S.book({ leaves: [left, right], bar, cls: "ps-wideleft" });
    }

    _onRender(ctx, opts) {
      super._onRender?.(ctx, opts);
      this.element.querySelector("select[name=takes]")?.addEventListener("change", (e) => game.settings.set(ID, "takes", e.target.value));
    }

    pick(key, to) {
      return S.saveSplit((s) => {
        const r = s.rows?.find((x) => x.key === key);
        if (!r) return;
        r.picks = S.togglePick(r.picks, to, r.qty); r.touched = true; r.tie = [];
      });
    }

    /** A tie: each who claimed it rolls a d20 in chat; the highest takes it (a shared top rolls again). */
    async rollOff(key) {
      const s = split(), r = s?.rows?.find((x) => x.key === key);
      if (!r?.tie?.length) return;
      const rolls = [];
      for (const a of r.tie) { const roll = await new Roll("1d20").evaluate(); rolls.push({ actorId: a, total: roll.total, roll, name: game.actors.get(a)?.name ?? "?" }); }
      const w = S.rollWinner(rolls);
      const lines = rolls.map((x) => `${esc(x.name)} <b>${x.total}</b>`).join(", ");
      await ChatMessage.create({ speaker: { alias: t("StashName") }, rolls: rolls.map((x) => x.roll),
        content: `<div class="party-stash-chat"><b>${esc(t("RollFor", { what: r.unid ?? r.name }))}</b><p>${lines}</p><p>${esc(w.winner ? t("RollWon", { who: game.actors.get(w.winner)?.name ?? "" }) : t("RollTie"))}</p></div>` });
      await S.saveSplit((s2) => { const r2 = s2.rows?.find((x) => x.key === key); if (!r2) return; if (w.winner) { r2.picks = { [w.winner]: 1 }; r2.tie = []; r2.touched = true; } else r2.tie = w.tie; });
    }

    /**
     * Every thing to its place through Item Piles, the coin shared, a line in chat, the share-out closed. 0.13.1: all or
     * nothing. If a thing or the coin fails, every thing already moved is moved back and every purse is put back, so the
     * fight is as it was and the GM can press again. A thing that cannot be moved back (its pile was emptied away) is
     * named to the GM and remembered in the share-out, so the next press never gives it twice.
     */
    async shareOut() {
      const s = split(), api = S.api();
      if (!s || !api) return;
      const stash = await S.ensureStash();
      if (!stash) return;
      const heroes = S.heroes(), away = new Set(s.away ?? []), here = heroes.filter((h) => !away.has(h.id)), gone = heroes.filter((h) => away.has(h.id));
      const got = new Map([[ "stash", [] ], ...heroes.map((h) => [h.id, []])]);
      const pub = (r, n) => { const nm = r.unid ?? r.name; return n > 1 ? `${nm} ×${n}` : nm; };
      const rowOf = (key) => (s.rows ?? []).find((x) => x.key === key);
      // Read every thing again: what is still where it was is shared; what has gone since (looted, deleted) is named.
      const plan = [], missing = [], left = new Map(), from = new Set();
      for (const m of S.planLeft(s.rows, s.done)) {
        const r = rowOf(m.key);
        if (!r) continue;
        const src = await fromUuid(r.src), srcActor = src?.actor ?? src, item = srcActor?.items?.get(r.itemId);
        const target = m.to === "stash" ? stash : game.actors.get(m.to);
        if (!left.has(r.key)) left.set(r.key, item ? S.qtyOf(item) : 0);
        const qty = target ? Math.min(m.qty, left.get(r.key)) : 0;
        if (qty < m.qty) missing.push(pub(r, m.qty - qty));
        if (qty <= 0) continue;
        left.set(r.key, left.get(r.key) - qty);
        plan.push({ key: m.key, to: m.to, qty, r, src, target });
        // 0.13.2: the exact token or actor (its uuids), not the base actor id, so another token of the same creature
        // looted meanwhile is still logged
        for (const k of S.docKeys(src)) from.add(k);
      }
      const move = async (p) => {
        return S.moveThings(p.src, p.target, [{ _id: p.r.itemId, quantity: p.qty }]);
      };
      // Item Piles hands back what landed on the target (its own ids, stacked or new): that is what goes back.
      const moveBack = async (p, res) => {
        const back = res.map((d) => ({ _id: d?.item?._id, quantity: Math.abs(Number(d?.quantity) || 0) })).filter((d) => d._id && d.quantity);
        if (!back.length) throw new Error(`nothing to move back for ${p.r.name}`);
        await S.moveThings(p.target, p.src, back);
      };
      const failed = async (error, kept, key) => {
        console.error(`${ID} | the share-out failed; what moved was moved back`, error);
        if (kept.length) {
          // Remembered, so the next press does not give these again; and written in the stash's log, since they went.
          const done = [...(s.done ?? []), ...kept.map((p) => ({ key: p.key, to: p.to, qty: p.qty }))];
          await S.putSplit({ ...foundry.utils.deepClone(split() ?? s), done });
          S.writeLog(kept.filter((p) => p.to === "stash").map((p) => ({ at: Date.now(), verb: "shared", who: s.title, what: p.r.name, qty: p.qty, unid: p.r.unid ?? undefined })));
          ui.notifications.error(t("Share.Kept", { what: kept.map((p) => `${pub(p.r, p.qty)} → ${p.to === "stash" ? t("TheStashLower") : p.target.name}`).join(", ") }), { permanent: true });
        } else ui.notifications.error(t(key));
      };
      S.sharing = from;
      let res;
      try { res = await S.allOrUndo(plan, move, moveBack); } finally { S.sharing = null; }
      if (!res.ok) return failed(res.error, res.kept, "Share.Failed");
      // The coin: what the sources hold now, every hero the same, the rest to the stash.
      const srcs = (await Promise.all((s.sources ?? []).map((u) => fromUuid(u)))).map((d) => d?.actor ?? d).filter(Boolean);
      const total = srcs.reduce((n, a) => n + S.toCp(a.system?.currency), 0);
      // 0.13.0: the coin is all or nothing. Every purse it touches (the fallen, the heroes here, the stash) and the shares
      // kept for the away are written as steps; if any step fails, the ones already made are put back, so each purse is
      // as it was before the press. 0.13.1: and the things are moved back too.
      const coinGot = [];
      let coinStash = 0;
      if (total) {
        try {
          await S.coinQueue(async () => {
            const keep = S.setting("away") === "keep", now = srcs.reduce((n, a) => n + S.toCp(a.system?.currency), 0); // read again inside the queue
            const cut = S.splitWithAway(now, here.length, gone.length, S.setting("takes"), S.setting("round"), keep);
            // 0.14.1: each step is a change, put on the purse as it is when the step runs (and taken off again to undo it).
            const purse = (a, next) => { const before = foundry.utils.deepClone(a.system.currency), change = S.coinDelta(before, next(before));
              return { run: () => S.writeDelta(a, change), undo: () => S.writeDelta(a, change, -1) }; };
            const steps = srcs.map((a) => purse(a, () => ({ pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 })));
            if (cut.each) for (const h of here) steps.push(purse(h, (b) => S.addCoin(b, S.fromCp(cut.each))));
            if (cut.stash) steps.push(purse(stash, (b) => S.addCoin(b, S.fromCp(cut.stash))));
            if (cut.owed && gone.length) {
              const before = { ...(S.setting("owed") ?? {}) }, owed = { ...before };
              for (const h of gone) owed[h.id] = (Number(owed[h.id]) || 0) + cut.owed;
              steps.push({ run: () => game.settings.set(ID, "owed", owed), undo: () => game.settings.set(ID, "owed", before) });
            }
            await S.allOrNothing(steps);
            if (cut.owed && gone.length) for (const h of gone) coinGot.push([h.id, t("Away.KeptFor", { coin: S.coinText(S.fromCp(cut.owed)) })]);
            for (const h of here) if (cut.each) coinGot.push([h.id, S.coinText(S.fromCp(cut.each))]);
            if (cut.stash) { coinGot.push(["stash", S.coinText(S.fromCp(cut.stash))]); coinStash = cut.stash; }
          });
        } catch (e) {
          S.sharing = from;
          let kept;
          try { kept = await S.undoAll(res.done, moveBack); } finally { S.sharing = null; }
          return failed(e, kept, "Share.CoinFailed");
        }
      }
      // It all went: the stash's log, then the chat line (things moved by an earlier stopped press are counted in).
      for (const d of s.done ?? []) { const r = rowOf(d.key); if (r) got.get(d.to)?.push(pub(r, d.qty)); }
      for (const { entry: p } of res.done) got.get(p.to)?.push(pub(p.r, p.qty));
      for (const [id, line] of coinGot) got.get(id)?.push(line);
      S.writeLog(res.done.filter(({ entry: p }) => p.to === "stash").map(({ entry: p }) => ({ at: Date.now(), verb: "shared", who: s.title, what: p.r.name, qty: p.qty, unid: p.r.unid ?? undefined })));
      if (coinStash) S.log({ verb: "shared", who: s.title, what: S.coinText(S.fromCp(coinStash)) });
      if (missing.length) ui.notifications.warn(t("Share.Missing", { what: missing.join(", ") }));
      const who = (id) => (id === "stash" ? t("TheStash") : game.actors.get(id)?.name ?? "");
      const lines = [...got.entries()].filter(([, list]) => list.length).map(([id, list]) => `<li><b>${esc(who(id))}</b>: ${esc(list.join(", "))}</li>`).join("");
      await ChatMessage.create({ speaker: { alias: t("StashName") }, content: `<div class="party-stash-chat"><b>${esc(t("SharedOut", { title: s.title }))}</b><ul>${lines || `<li>${esc(t("Coin.none"))}</li>`}</ul></div>` });
      await game.settings.set(ID, "split", {});
      // 0.8.1: the spoils' row on Marshal's card says who got a share, once it is shared.
      const named = [...got.entries()].filter(([, list]) => list.length).map(([id]) => (id === "stash" ? t("TheStashLower") : who(id)));
      S.sharedNow(named.length ? t("Part.SharedTo", { who: named.join(", ") }) : t("Part.SharedNone"));
      this.close();
    }
    _onClose(options) { super._onClose?.(options); S.sharedNow(null); }
  };

  /* ================= the player's claim page ================= */
  S.ClaimApp = class extends S.BookApp {
    static DEFAULT_OPTIONS = {
      id: "party-stash-claim", classes: ["party-stash", "table-dock-popup"], tag: "section",
      window: { title: "PARTYSTASH.Claim.Window", icon: "fa-solid fa-hand", resizable: true },
      position: { width: 600, height: 700 },
      actions: {
        mark: function (_e, el) { this.marks[el.dataset.key] = { ...(this.marks[el.dataset.key] ?? {}), kind: el.dataset.kind }; this.sentNow = false; this.render(); },
        send: function () { return this.send(); }
      }
    };
    marks = {};
    splitId = null;

    async _prepareContext() {
      const s = split();
      if (s && s.id !== this.splitId) {
        this.splitId = s.id; this.sentNow = false;
        this.marks = Object.fromEntries(Object.entries(s.claims ?? {}).map(([k, by]) => [k, by[game.user.id]]).filter(([, v]) => v));
      }
      return { s, me: S.myHero(), sent: !!s?.sent?.[game.user.id] };
    }

    draw(c) {
      const { s } = c;
      if (!s) return S.book({ leaves: [S.leaf({ body: `<p class="ps-empty">${esc(t("Claim.Over"))}</p>` })] });
      const rows = (s.rows ?? []).map((r) => {
        const m = this.marks[r.key] ?? {}, k = m.kind ?? "pass";
        const btn = (kind) => `<button type="button" class="ps-mark ${k === kind ? "ps-on" : ""}" data-action="mark" data-key="${esc(r.key)}" data-kind="${kind}" aria-pressed="${k === kind}">${esc(t(`Claim.${kind}`))}</button>`;
        return `<div class="ps-claimrow">
          <img class="ps-ic" src="${esc(S.imgOf(r.img))}" alt="">
          <div class="ps-cname"><b>${esc(r.qty > 1 ? `${r.unid ?? r.name} ×${r.qty}` : (r.unid ?? r.name))}</b><i>${esc(r.sub || "")}</i></div>
          <div class="ps-marks">${btn("need")}${btn("want")}${btn("pass")}</div>
          ${k !== "pass" ? `<input class="ps-note" type="text" maxlength="140" data-key="${esc(r.key)}" value="${esc(m.note ?? "")}" placeholder="${esc(t("Claim.Note"))}" aria-label="${esc(t("Claim.NoteLabel", { what: r.name }))}">` : ""}
        </div>`;
      }).join("");
      const body = `<h3 class="ps-ttl">${esc(s.title)}</h3><div class="ps-under">${esc(t("Claim.Under", { who: c.me?.name ?? "" }))}</div>
        ${this.sentNow || (c.sent && !Object.keys(this.dirty ?? {}).length) ? `<div class="ps-fresh">${esc(t("Claim.Sent"))}</div>` : ""}
        <div class="ps-claims">${rows}</div>`;
      const bar = `<span class="ps-barnote">${esc(t("Claim.Settles"))}</span><span class="ps-space"></span><button type="button" class="ps-bb ps-main" data-action="send">${esc(t("Claim.Send"))}</button>`;
      return S.book({ leaves: [S.leaf({ body, rune: s.title, folio: "1", over: esc(t("Claim.AsSeen", { who: c.me?.name ?? "" })) })], bar });
    }

    _onRender(ctx, opts) {
      super._onRender?.(ctx, opts);
      for (const el of this.element.querySelectorAll("input.ps-note")) el.addEventListener("input", (e) => { const k = e.target.dataset.key; this.marks[k] = { ...(this.marks[k] ?? {}), note: e.target.value }; });
    }

    async send() {
      const s = split(), me = S.myHero();
      if (!s || !me) return;
      for (const el of this.element.querySelectorAll("input.ps-note")) { const k = el.dataset.key; this.marks[k] = { ...(this.marks[k] ?? {}), note: el.value }; }
      const marks = Object.fromEntries((s.rows ?? []).map((r) => [r.key, { kind: this.marks[r.key]?.kind ?? "pass", note: this.marks[r.key]?.note ?? "" }]));
      S.send({ type: "claims", splitId: s.id, userId: game.user.id, actorId: me.id, name: me.name, marks });
      this.sentNow = true;
      this.render();
    }

    async close(opts = {}) { if (!opts.quiet) this.dismissed = this.splitId; return super.close(opts); }
  };
})();

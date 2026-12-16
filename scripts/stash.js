// Party Stash: the stash window (the owner's look A, the Ledger). One page of the party's book: the purse on wood tags,
// then every thing grouped like the Bestiary's contents, with a second page for who moved what. Players take things to
// their own character and drop things in from their sheet; the GM can also give a thing to a hero or keep it for one.
(() => {
  const S = globalThis.PartyStash;
  const { esc, t } = S;
  const { DialogV2 } = foundry.applications.api;

  const qtyName = (name, qty) => (qty > 1 ? `${name} ×${qty}` : name);

  /** The Angel's Emporium shops on this scene (none when Angel's Emporium is off). */
  // Angel's Emporium has no api for its sell counter, so these two of its globals are read (the owner's call, 0.5.0). If
  // Emporium is on but they are gone (a renamed function), the console says so once and the shop buttons stay hidden.
  let saidNoShops = false;
  S.shopsHere = () => {
    if (typeof globalThis.gbOpenSellCounter !== "function" || typeof globalThis.gbShopRefusal !== "function") {
      if (!saidNoShops && game.modules?.get?.("grand-bazaar")?.active) { saidNoShops = true; console.warn(`${S.ID} | Angel's Emporium is on, but its sell counter (gbOpenSellCounter, gbShopRefusal) was not found, so the stash has no Sell or Buy buttons. Update Angel's Emporium or Party Stash.`); }
      return [];
    }
    if (!canvas?.tokens) return [];
    const seen = new Map();
    for (const tok of canvas.tokens.placeables) { const a = tok.actor; if (a && !seen.has(a.id) && globalThis.gbShopRefusal(a) !== "notShop") seen.set(a.id, a); }
    return [...seen.values()];
  };
  S.openCounter = (shop) => { const stash = S.stash(); if (shop && stash) globalThis.gbOpenSellCounter(shop, stash); };
  /** Buy for the stash (0.5.0, the owner's "pay from the stash"): the shop's own window, with the stash as the buyer. Its
   *  coin pays, the goods go into the stash, and the shop's prices and purse apply as for any buyer. */
  S.openBuy = (shop) => { const stash = S.stash(); if (shop && stash) S.api()?.renderItemPileInterface(shop, { inspectingTarget: stash }); };

  const busy = S.busyGuard();
  /** One press at a time; a failure is told in plain words, not only in the console. */
  const press = async (key, job) => { try { return await busy(key, job); } catch (e) { console.warn(`${S.ID} | ${key}`, e); ui.notifications.warn(t("Failed")); } };
  S.press = press;

  S.StashApp = class extends S.BookApp {
    static DEFAULT_OPTIONS = {
      id: "party-stash-stash", classes: ["party-stash"], tag: "section",
      window: { title: "PARTYSTASH.StashName", icon: "fa-solid fa-sack", resizable: true },
      position: { width: 640, height: 780 },
      actions: {
        page: function (_e, el) { this.tab = el.dataset.tab; this.render(); }, // not "tab": Foundry keeps a button action of that name for itself, so it never reached here
        // 0.13.0: buttons that move or write go one press at a time (press), and say so when they fail
        take: function (_e, el) { return press(`take ${el.dataset.id}`, () => this.take(el.dataset.id)); },
        give: function (_e, el) { return press(`give ${el.dataset.id}`, () => this.give(el.dataset.id)); },
        hold: function (_e, el) { return press(`hold ${el.dataset.id}`, () => this.hold(el.dataset.id)); },
        way: function (_e, el) { this.countWay = el.dataset.way; this.render(); },
        quick: function (_e, el) { this.countQuick(el.dataset.q); },
        countGo: function () { return press("countGo", () => this.countGo()); },
        who: function () {},
        step: function (_e, el) { this.stepQty(el.dataset.id, Number(el.dataset.d) || 0); },
        pick: function (_e, el) { this.pickSide(el.dataset.id); },
        swap: function () { this.pair = { from: this.pair?.to, to: this.pair?.from }; this.moveTicks = new Map(); this.render(); },
        mtick: function (_e, el) { this.moveTick(el.dataset.id); },
        mstep: function (_e, el) { this.moveStep(el.dataset.id, Number(el.dataset.d) || 0); },
        mquick: function (_e, el) { this.moveQuick(el.dataset.q); },
        moveGo: function () { return press("moveGo", () => this.moveGo()); },
        share: function () { return press("share", () => S.openShare()); },
        payOwed: function (_e, el) { return press(`payOwed ${el.dataset.id}`, () => this.payOwed(el.dataset.id)); },
        sell: function () { return press("sell", () => this.sell()); },
        shop: function () { return press("shop", () => this.shop()); },
        token: function () { return press("token", () => S.placeToken()); }
      }
    };
    tab = "hold";
    // 0.10.0: the counting table (A) and Move between (B) keep what is being set between draws.
    countWay = "in"; countAmt = {}; countWho = null; qty = {};
    pair = null; moveTicks = new Map(); moveAmt = {};

    async _prepareContext() {
      const stash = S.stash();
      this.seenAt ??= S.setting("seenAt") || 0;
      const names = Object.fromEntries(S.heroes().map((h) => [h.id, h.name]));
      const items = (stash?.items ?? []).map((i) => ({ id: i.id, name: S.trueName(i), _source: { name: S.trueName(i) }, img: i.img, type: i.type, system: i.system, flags: i.flags }));
      const isGM = game.user.isGM, current = S.sessionNow();
      const groups = S.ledger(items, { log: S.logNow(), seenAt: this.seenAt, names, isGM, current, unidName: t("UnknownThing") });
      const owed = Object.entries(S.setting("owed") ?? {}).filter(([, cp]) => cp > 0).map(([id, cp]) => ({ id, name: names[id] ?? game.actors.get(id)?.name ?? "?", cp }));
      const onScene = !!(stash && canvas?.scene?.tokens?.some((t) => t.actorId === stash.id));
      return { stash, groups, owed, current, onScene, shops: S.shopsHere(), coin: stash?.system?.currency ?? {}, me: S.myHero(), isGM, ask: S.setting("taking") === "ask" && !isGM, heroes: S.heroes() };
    }

    draw(c) {
      const leaf = this.tab === "log" ? this.logPage() : this.tab === "move" ? this.movePage(c) : this.holdPage(c);
      const tab = (k, label) => `<button type="button" class="ps-bb ${this.tab === k ? "ps-on" : ""}" data-action="page" data-tab="${k}">${esc(t(label))}</button>`;
      // Move between's button sits on the bar, always in sight under the columns and the receipt.
      let go = "";
      if (this.tab === "move") {
        const plan = this.movePlan(c), to = plan?.to, ask = c.ask && plan?.from?.id === c.stash?.id;
        const can = plan && !plan.short && (plan.items.length || (!S.isNothing(plan.amount) && plan.move));
        go = `<button type="button" class="ps-bb ps-main" data-action="moveGo" data-ps-mgo ${can ? "" : "disabled"}>${esc(t(ask ? "Move.AskGo" : "Move.Go", { to: to ? (to.id === c.stash?.id ? t("TheStashLower") : to.name) : "" }))}</button>`;
      }
      const bar = tab("hold", "Tab.Hold") + tab("move", "Tab.Move") + tab("log", "Tab.Log")
        + `<span class="ps-space"></span>` + go
        + (c.shops.length ? `<button type="button" class="ps-bb" data-action="shop">${esc(t("Shop.Button"))}</button>` : "")
        + (c.isGM && !c.shops.length ? `<button type="button" class="ps-bb ps-main" data-action="share">${esc(t("ShareButton"))}</button>` : "");
      return S.book({ leaves: [leaf], bar });
    }

    holdPage(c) {
      const count = c.groups.reduce((n, g) => n + g.rows.length, 0);
      const fresh = c.groups.reduce((n, g) => n + g.rows.filter((r) => r.isNew).length, 0);
      const purse = S.DENOMS.filter((d) => (Number(c.coin[d]) || 0) > 0)
        .map((d) => `<span class="ps-tag ps-coin-${d}">${Math.floor(c.coin[d])} <small>${esc(t(`Coin.${d}`))}</small></span>`).join("");
      const rows = c.groups.map((g) => `<h4 class="ps-hd">${esc(t(`Group.${g.key}`))}</h4><div class="ps-lines">${g.rows.map((r) => this.row(r, c, g.key)).join("")}</div>`).join("");
      const body = `<h3 class="ps-ttl">${esc(t("Hold.Title"))}</h3>
        <div class="ps-under">${esc(t(count === 1 ? "Hold.CountOne" : "Hold.Count", { n: count, coin: S.coinText(c.coin, t("Coin.none")) }))}</div>
        ${fresh ? `<div class="ps-fresh">${esc(t("Hold.Fresh", { n: fresh }))}</div>` : ""}
        ${this.countingHtml(c) || `<div class="ps-purse">${purse || `<span class="ps-under">${esc(t("Coin.empty"))}</span>`}</div>`}
        ${c.owed.length ? `<h4 class="ps-hd">${esc(t("Owed.Title"))}</h4><div class="ps-owed">${c.owed.map((o) => `<div class="ps-ln ps-owedln"><span class="ps-nm">${esc(o.name)}</span><span class="ps-lead"></span><span class="ps-v">${esc(S.coinText(S.fromCp(o.cp)))}</span>${c.isGM ? `<span class="ps-acts"><button type="button" class="ps-act" data-action="payOwed" data-id="${o.id}">${esc(t("Owed.Pay"))}</button></span>` : "<span></span>"}</div>`).join("")}</div>` : ""}
        ${c.ask ? `<div class="ps-under ps-askline">${esc(t("Taking.AskLine"))}</div>` : ""}
        ${c.isGM && canvas?.scene ? `<div class="ps-tokenline"><button type="button" class="ps-act" data-action="token">${esc(t(c.onScene ? "Token.Find" : "Token.Place"))}</button></div>` : ""}
        ${rows || `<p class="ps-empty">${esc(t("Hold.Empty"))}</p>`}
        <p class="ps-drop">${esc(t("Hold.Drop"))}</p>`;
      return S.leaf({ body, rune: "the party stash", folio: "1", over: `${esc(t("Tab.Log"))} ›` });
    }

    row(r, c, group = "") {
      const sub = [r.unid && c.isGM ? esc(t("Row.Unid")) : "", r.by ? esc(t(r.how === "shared" ? "Row.From" : "Row.By", { who: r.by, when: r.when })) : "",
        r.held ? `<span class="ps-held">${esc(t("Row.Held", { who: r.held }))}</span>` : ""].filter(Boolean).join(" · ");
      const mine = c.me && r.heldFor && r.heldFor !== c.me.id;
      // 0.10.0: a stack has a stepper, and Take or Give says how many of how many.
      const n = r.qty > 1 ? Math.min(r.qty, Math.max(1, this.qty[r.id] ?? 1)) : 1;
      const step = r.qty > 1 ? `<span class="ps-step"><button type="button" data-action="step" data-id="${r.id}" data-d="-1" aria-label="${esc(t("Step.Less"))}" ${n <= 1 ? "disabled" : ""}>&minus;</button><b>${n}</b><button type="button" data-action="step" data-id="${r.id}" data-d="1" aria-label="${esc(t("Step.More"))}" ${n >= r.qty ? "disabled" : ""}>+</button></span>` : "";
      const of = (key) => (r.qty > 1 ? t(`${key}Of`, { n, of: r.qty }) : t(key));
      const acts = step + (c.isGM
        ? `<button type="button" class="ps-act" data-action="give" data-id="${r.id}">${esc(of("Give"))}</button><button type="button" class="ps-act" data-action="hold" data-id="${r.id}">${esc(t(r.held ? "Unhold" : "KeepFor"))}</button>`
        : `<button type="button" class="ps-act" data-action="take" data-id="${r.id}" ${mine || !c.me ? "disabled" : ""}>${esc(of(c.ask ? "AskFor" : "Take"))}</button>`);
      const sell = group === "sell" && c.shops.length ? `<button type="button" class="ps-act" data-action="sell">${esc(t("Sell.Short"))}</button>` : "";
      return `<div class="ps-ln">
        <img class="ps-ic" src="${esc(S.imgOf(r.img))}" alt="">
        <span class="ps-nm">${esc(qtyName(r.name, r.qty))}${r.isNew ? ` <span class="ps-new">${esc(t("New"))}</span>` : ""}</span>
        <span class="ps-lead"></span><span class="ps-v">${esc(r.value || (r.held ? t("HeldShort") : ""))}</span>
        <span class="ps-acts">${sell}${acts}</span>
        ${sub ? `<span class="ps-sub">${sub}</span>` : ""}
      </div>`;
    }

    logPage() {
      const log = [...(S.logNow() ?? [])].reverse().slice(0, 60), isGM = game.user.isGM, current = S.sessionNow();
      const line = (e) => {
        const w = S.logWhat(e, { isGM }), what = e.qty > 1 ? `${w} ×${e.qty}` : w;
        const by = e.by && e.by !== e.who ? ` ${t("Log.By", { who: e.by })}` : "";
        return `<div class="ps-logline"><span>${esc(S.whenText(e.at, Date.now(), { session: e.session, current }))}</span><span>${esc(`${t(`Log.${S.logKey(e, t("TheFight"))}`, { who: e.who || t("Someone"), what, price: e.price ?? "" })}${by}`)}</span></div>`;
      };
      const body = `<h3 class="ps-ttl">${esc(t("Log.Title"))}</h3><div class="ps-under">${esc(t("Log.Under"))}</div>
        <div class="ps-log">${log.map(line).join("") || `<p class="ps-empty">${esc(t("Log.Empty"))}</p>`}</div>`;
      return S.leaf({ body, rune: "who moved what", folio: "2", over: "" });
    }

    _onFirstRender(ctx, opts) {
      super._onFirstRender?.(ctx, opts);
      this.element.addEventListener("dragover", (e) => e.preventDefault());
      this.element.addEventListener("drop", (e) => this.onDrop(e));
    }
    async close(opts) { await game.settings.set(S.ID, "seenAt", Date.now()); this.seenAt = null; return super.close(opts); }

    /** A thing dragged from a sheet goes into the stash (all of a stack); the GM may also drop one from the sidebar. */
    async onDrop(event) {
      event.preventDefault();
      const TE = foundry.applications?.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
      const data = TE.getDragEventData(event);
      if (data?.type !== "Item") return;
      const item = await fromUuid(data.uuid);
      if (!item || !S.isLoot(item)) return ui.notifications.warn(t("NotLoot"));
      const api = S.api(), stash = S.stash();
      if (!api || !stash) return;
      if (item.parent) {
        if (item.parent.id === stash.id) return;
        if (!item.parent.isOwner) return ui.notifications.warn(t("NotYours"));
        // 0.13.1: a drop that does not go through says so
        try { await S.moveThings(item.parent, stash, [{ _id: item.id, quantity: S.qtyOf(item) }]); } catch (e) { console.warn(`${S.ID} | drop`, e); ui.notifications.warn(t("Failed")); }
      } else if (game.user.isGM) await api.addItems(stash, [item.toObject()]);
    }

    async take(id) {
      const me = S.myHero(), stash = S.stash(), item = stash?.items.get(id);
      if (!me) return ui.notifications.warn(t("NoHero"));
      const held = item?.getFlag(S.ID, "heldFor");
      if (!item || (held && held !== me.id)) return;
      if (S.setting("taking") === "ask" && !game.user.isGM) {
        S.send({ type: "ask", kind: "item", userId: game.user.id, actorId: me.id, itemId: id, qty: this.countOf(item) });
        return ui.notifications.info(t("Taking.Asked", { what: S.shownName(item, { fallback: t("UnknownThing") }) }));
      }
      // 0.13.2: a free Take is a move like any other: the GM makes it after checking it (their own hero, nothing kept for
      // someone else, never more than the stash holds), instead of this screen calling Item Piles itself.
      S.send({ type: "move", userId: game.user.id, from: stash.id, to: me.id, items: [{ id, qty: this.countOf(item) }], amount: {} });
      delete this.qty[id];
    }

    /** Sell at a shop on this scene: Angel's Emporium's own counter, with the stash as the seller (its prices, haggling and
     *  purse; the coin comes back to the stash). Players ask the GM, who owns the stash, and the counter opens for the GM. */
    async sell() {
      const shops = S.shopsHere();
      if (!shops.length) return;
      if (!game.user.isGM) {
        S.send({ type: "ask", kind: "sell", userId: game.user.id, actorId: S.myHero()?.id ?? "", shopId: shops.length === 1 ? shops[0].id : "" });
        return ui.notifications.info(t("Sell.Asked"));
      }
      return S.openCounter(shops.length === 1 ? shops[0] : await this.pickShop(shops));
    }
    /** At the shop: sell from the stash, or buy for it with its coin. Players ask the GM, who opens the shop's window. */
    async shop() {
      const shops = S.shopsHere();
      if (!shops.length) return;
      const way = await DialogV2.wait({ window: { title: t("Shop.Button") }, classes: ["party-stash-dialog"], rejectClose: false, position: { width: 420 },
        content: `<p>${esc(t("Shop.Which", { coin: S.coinText(S.stash()?.system?.currency ?? {}, t("Coin.none")) }))}</p>`,
        buttons: [{ action: "buy", label: t("Buy.Button"), default: true }, { action: "sell", label: t("Sell.Button") }] });
      if (way !== "buy" && way !== "sell") return;
      if (!game.user.isGM) {
        S.send({ type: "ask", kind: way, userId: game.user.id, actorId: S.myHero()?.id ?? "", shopId: shops.length === 1 ? shops[0].id : "" });
        return ui.notifications.info(t(way === "buy" ? "Buy.Asked" : "Sell.Asked"));
      }
      const shop = shops.length === 1 ? shops[0] : await this.pickShop(shops);
      return way === "buy" ? S.openBuy(shop) : S.openCounter(shop);
    }
    async pickShop(shops) {
      const id = await DialogV2.wait({ window: { title: t("Sell.Button") }, classes: ["party-stash-dialog"], rejectClose: false,
        content: `<p>${esc(t("Sell.Which"))}</p>`, buttons: shops.map((s) => ({ action: s.id, label: s.name })) });
      return shops.find((s) => s.id === id) ?? null;
    }

    /** The GM pays an away hero what the stash kept for them. */
    async payOwed(id) { await S.payOwedTo(id); }

    async pickHero(title, { nobody = false } = {}) {
      const buttons = S.heroes().map((h) => ({ action: h.id, label: h.name }));
      if (nobody) buttons.push({ action: "-", label: t("Nobody") });
      if (!buttons.length) { ui.notifications.warn(t("NoHeroes")); return null; }
      return DialogV2.wait({ window: { title }, classes: ["party-stash-dialog"], content: `<p>${esc(title)}</p>`, buttons, rejectClose: false });
    }
    async give(id) {
      const stash = S.stash(), item = stash?.items.get(id);
      if (!item) return;
      const to = await this.pickHero(t("GiveTo", { what: S.trueName(item) }));
      const hero = to && game.actors.get(to);
      if (hero) { await S.moveThings(stash, hero, [{ _id: id, quantity: this.countOf(item) }]); delete this.qty[id]; }
    }
    async hold(id) {
      const item = S.stash()?.items.get(id);
      if (!item) return;
      if (item.getFlag(S.ID, "heldFor")) return item.unsetFlag(S.ID, "heldFor");
      const to = await this.pickHero(t("HoldFor", { what: S.trueName(item) }));
      if (to && to !== "-") await item.setFlag(S.ID, "heldFor", to);
    }

    /** How many of a stack the stepper says (1 for a single thing). */
    countOf(item) { return Math.min(S.qtyOf(item), Math.max(1, Math.floor(Number(this.qty[item.id]) || 1))); }
    stepQty(id, d) {
      const item = S.stash()?.items.get(id);
      if (!item) return;
      this.qty[id] = Math.min(S.qtyOf(item), Math.max(1, (this.qty[id] ?? 1) + d));
      this.render();
    }

    /* ---------- A: the counting table ---------- */
    /** Whose purse sits beside the stash's: the reader's hero, or the hero the GM picked. */
    countHero(c) {
      if (!c.isGM) return c.me ?? null;
      const id = this.countWho && c.heroes.some((h) => h.id === this.countWho) ? this.countWho : c.heroes[0]?.id;
      return id ? game.actors.get(id) : null;
    }
    /** The plan the boxes describe now: who pays, who gets, and both purses after (null when it cannot be paid). */
    countPlan(c) {
      const hero = this.countHero(c), stash = c.stash;
      if (!hero || !stash) return null;
      const amount = S.cleanAmount(this.countAmt);
      const [from, to] = this.countWay === "out" ? [stash, hero] : [hero, stash];
      const move = S.isNothing(amount) ? { from: S.cleanAmount(from.system.currency), to: S.cleanAmount(to.system.currency) } : S.coinMove(from.system.currency, to.system.currency, amount);
      return { hero, stash, from, to, amount, move };
    }
    countingHtml(c) {
      const hero = this.countHero(c);
      if (!hero || !c.stash) return c.isGM && !c.heroes.length ? "" : (!hero ? `<p class="ps-under">${esc(t("Count.NoHero"))}</p>` : "");
      const p = this.countPlan(c), out = this.countWay === "out";
      const heroAfter = p.move ? (out ? p.move.to : p.move.from) : null, stashAfter = p.move ? (out ? p.move.from : p.move.to) : null;
      const kinds = S.DENOMS.filter((d) => d !== "ep" || [hero.system.currency, c.stash.system.currency].some((x) => Number(x?.[d]) > 0));
      const shown = kinds.filter((d) => ["gp", "sp", "cp"].includes(d) || [hero.system.currency, c.stash.system.currency, this.countAmt].some((x) => Number(x?.[d]) > 0));
      // 0.13.4: the two columns are labelled, now and after
      const purse = (actor, after, title) => `<div class="ps-cpurse"><h4>${title}</h4><div class="ps-crow ps-chead" aria-hidden="true"><span></span><span class="ps-cn">${esc(t("Count.Now"))}</span><span class="ps-ca">${esc(t("Count.After"))}</span></div>${shown.map((d) => {
        const now = Math.floor(Number(actor.system.currency?.[d]) || 0), then = after ? after[d] : null;
        return `<div class="ps-crow"><span class="ps-cd">${esc(t(`Coin.${d}`))}</span><span class="ps-cn">${now}</span><span class="ps-ca ${then === null ? "ps-cbad" : then < now ? "ps-cdown" : then > now ? "ps-cup" : ""}" data-ps-after="${actor.id}-${d}">${then === null ? "?" : then}</span></div>`;
      }).join("")}</div>`;
      const who = c.isGM
        ? `<select class="ps-cwho" data-ps-who aria-label="${esc(t("Count.Who"))}">${c.heroes.map((h) => `<option value="${h.id}" ${h.id === hero.id ? "selected" : ""}>${esc(h.name)}</option>`).join("")}</select>`
        : esc(t("Count.Purse", { name: hero.name }));
      const boxes = kinds.map((d) => `<label class="ps-cbox">${esc(t(`Coin.${d}`))}<input type="number" min="0" step="1" inputmode="numeric" data-ps-amt="${d}" value="${Math.floor(Number(this.countAmt[d]) || 0) || ""}" placeholder="0"></label>`).join("");
      return `<div class="ps-count" data-ps-count>
        <div class="ps-cpurses">${purse(hero, heroAfter, who)}<div class="ps-carrow" aria-hidden="true">${out ? "&larr;" : "&rarr;"}<small>${esc(t(out ? "Count.TakingOut" : "Count.PuttingIn"))}</small></div>${purse(c.stash, stashAfter, esc(t("TheStash")))}</div>
        <div class="ps-cboxes">${boxes}</div>
        <div class="ps-cquick">
          <span class="ps-dir" role="group"><button type="button" data-action="way" data-way="in" class="${out ? "" : "ps-on"}">${esc(t("Count.In"))}</button><button type="button" data-action="way" data-way="out" class="${out ? "ps-on" : ""}">${esc(t("Count.Out"))}</button></span>
          <button type="button" class="ps-act" data-action="quick" data-q="all">${esc(t("Count.All"))}</button>
          <button type="button" class="ps-act" data-action="quick" data-q="half">${esc(t("Count.Half"))}</button>
          ${out ? `<button type="button" class="ps-act" data-action="quick" data-q="share">${esc(t("Count.Share"))}</button>` : ""}
          <button type="button" class="ps-act" data-action="quick" data-q="clear">${esc(t("Count.Clear"))}</button>
          <span class="ps-space"></span>
          <button type="button" class="ps-act ps-go" data-action="countGo" data-ps-go ${this.goDisabled(p) ? "disabled" : ""}>${esc(this.goLabel(p, c))}</button>
        </div>
        <div class="ps-cnote" data-ps-note>${esc(this.countNote(p))}</div>
      </div>`;
    }
    goDisabled(p) { return !p || S.isNothing(p.amount) || !p.move; }
    goLabel(p, c) {
      if (!p || S.isNothing(p.amount)) return t(this.countWay === "out" ? (c.ask ? "Count.AskOutNone" : "Count.OutNone") : "Count.InNone");
      const coin = S.coinText(p.amount);
      return t(this.countWay === "out" ? (c.ask ? "Count.AskOutGo" : "Count.OutGo") : "Count.InGo", { coin });
    }
    countNote(p) {
      if (!p || S.isNothing(p.amount)) return "";
      if (!p.move) return t("NotEnough", { who: p.from.id === p.stash.id ? t("TheStash") : p.from.name });
      const paid = S.payFrom(p.from.system.currency, p.amount);
      return paid?.broke ? t("Count.Change", { coin: t(`Coin.${paid.broke}`) }) : "";
    }
    /** Typing in a box changes the after numbers, the button and the note at once, without a redraw (the box keeps focus). */
    updateCounting() {
      const c = { stash: S.stash(), isGM: game.user.isGM, me: S.myHero(), heroes: S.heroes(), ask: S.setting("taking") === "ask" && !game.user.isGM };
      const p = this.countPlan(c), root = this.element;
      if (!p || !root) return;
      const out = this.countWay === "out";
      const after = { [p.hero.id]: p.move ? (out ? p.move.to : p.move.from) : null, [p.stash.id]: p.move ? (out ? p.move.from : p.move.to) : null };
      for (const el of root.querySelectorAll("[data-ps-after]")) {
        const [id, d] = el.dataset.psAfter.split("-");
        const now = Math.floor(Number(game.actors.get(id)?.system.currency?.[d]) || 0), then = after[id] ? after[id][d] : null;
        el.textContent = then === null ? "?" : String(then);
        el.className = `ps-ca ${then === null ? "ps-cbad" : then < now ? "ps-cdown" : then > now ? "ps-cup" : ""}`;
      }
      const go = root.querySelector("[data-ps-go]");
      if (go) { go.textContent = this.goLabel(p, c); go.disabled = this.goDisabled(p); }
      const note = root.querySelector("[data-ps-note]");
      if (note) note.textContent = this.countNote(p);
    }
    countQuick(q) {
      const c = { stash: S.stash(), isGM: game.user.isGM, me: S.myHero(), heroes: S.heroes() };
      const p = this.countPlan(c);
      if (!p) return;
      const from = p.from.system.currency;
      this.countAmt = q === "all" ? S.amountAll(from) : q === "half" ? S.amountHalf(from) : q === "share" ? S.amountShare(p.stash.system.currency, Math.max(1, c.heroes.length)) : {};
      this.render();
    }
    async countGo() {
      const c = { stash: S.stash(), isGM: game.user.isGM, me: S.myHero(), heroes: S.heroes() };
      const p = this.countPlan(c);
      if (!p || this.goDisabled(p)) return;
      S.send({ type: "move", userId: game.user.id, from: p.from.id, to: p.to.id, items: [], amount: p.amount });
      if (!game.user.isGM && this.countWay === "out" && S.setting("taking") === "ask") ui.notifications.info(t("Taking.Asked", { what: S.coinText(p.amount) }));
      this.countAmt = {};
      setTimeout(() => this.rendered && this.render(), 600);
    }

    /* ---------- B: Move between ---------- */
    /** Who may be moved between: the stash and every hero for the GM; the stash and the reader's own heroes for a player. */
    moveParty(c) {
      const heroes = c.isGM ? c.heroes : c.heroes.filter((h) => h.isOwner);
      return [c.stash, ...heroes].filter(Boolean);
    }
    movePair(c) {
      const party = this.moveParty(c), ids = party.map((a) => a.id);
      let { from, to } = this.pair ?? {};
      if (!ids.includes(from)) from = c.stash?.id;
      if (!ids.includes(to) || to === from) to = ids.find((id) => id !== from) ?? null;
      this.pair = { from, to };
      return { from: game.actors.get(from), to: to ? game.actors.get(to) : null, party };
    }
    pickSide(id) {
      const { from, to } = this.pair ?? {};
      if (id === to) return;
      this.pair = id === from ? { from: to, to: from } : { from, to: id };
      this.moveTicks = new Map();
      this.render();
    }
    moveTick(id) {
      if (this.moveTicks.has(id)) this.moveTicks.delete(id);
      else this.moveTicks.set(id, 1);
      this.render();
    }
    moveStep(id, d) {
      const item = game.actors.get(this.pair?.from)?.items.get(id);
      if (!item) return;
      this.moveTicks.set(id, Math.min(S.qtyOf(item), Math.max(1, (this.moveTicks.get(id) ?? 1) + d)));
      this.render();
    }
    moveQuick(q) {
      const from = game.actors.get(this.pair?.from), stash = S.stash();
      if (!from) return;
      this.moveAmt = q === "all" ? S.amountAll(from.system.currency) : q === "half" ? S.amountHalf(from.system.currency) : q === "share" ? S.amountShare(stash?.system?.currency, Math.max(1, S.heroes().length)) : {};
      this.render();
    }
    movePlan(c) {
      const { from, to } = this.movePair(c);
      if (!from || !to) return null;
      const items = [...this.moveTicks].map(([id, n]) => ({ item: from.items.get(id), qty: n })).filter((r) => r.item);
      const amount = S.cleanAmount(this.moveAmt);
      const move = S.isNothing(amount) ? null : S.coinMove(from.system.currency, to.system.currency, amount);
      const name = (a) => (a.id === c.stash?.id ? t("TheStash") : a.name);
      const inLine = (a) => (a.id === c.stash?.id ? t("TheStashLower") : a.name);
      const things = items.map((r) => S.countedName(r.qty, S.shownName(r.item, { isGM: c.isGM, fallback: t("UnknownThing") })));
      const receipt = S.receipt({ toName: inLine(to), fromName: inLine(from), things, amount, after: move ? { from: move.from, to: move.to } : null, none: t("Coin.none") });
      return { from, to, items, amount, move, receipt, short: !S.isNothing(amount) && !move, name };
    }
    movePage(c) {
      const { from, to, party } = this.movePair(c);
      const plan = this.movePlan(c);
      const name = (a) => (a.id === c.stash?.id ? t("TheStash") : a.name);
      const list = party.map((a) => `<button type="button" class="ps-who ${a.id === from?.id ? "ps-from" : ""} ${a.id === to?.id ? "ps-to" : ""}" data-action="pick" data-id="${a.id}">
          <span class="ps-whonm">${esc(name(a))}</span><small>${esc(S.coinText(a.system?.currency ?? {}, t("Coin.none")))}</small>
          ${a.id === from?.id ? `<em>${esc(t("Move.From"))}</em>` : a.id === to?.id ? `<em>${esc(t("Move.To"))}</em>` : ""}</button>`).join("");
      const col = (actor, giving) => {
        if (!actor) return "";
        const things = [...actor.items].filter((i) => S.isLoot(i)).sort((a, b) => S.trueName(a).localeCompare(S.trueName(b)));
        const rows = things.map((i) => {
          const held = i.getFlag(S.ID, "heldFor"), lockd = giving && !c.isGM && actor.id === c.stash?.id && held && held !== to?.id;
          const on = giving && this.moveTicks.has(i.id), n = this.moveTicks.get(i.id) ?? 1, q = S.qtyOf(i);
          const step = on && q > 1 ? `<span class="ps-step"><button type="button" data-action="mstep" data-id="${i.id}" data-d="-1" ${n <= 1 ? "disabled" : ""}>&minus;</button><b>${n}</b><button type="button" data-action="mstep" data-id="${i.id}" data-d="1" ${n >= q ? "disabled" : ""}>+</button></span>` : "";
          const nm = S.shownName(i, { isGM: c.isGM, fallback: t("UnknownThing") });
          return `<div class="ps-mit ${on ? "ps-ticked" : ""}">${giving ? `<button type="button" class="ps-tick ${on ? "ps-on" : ""}" data-action="mtick" data-id="${i.id}" ${lockd ? "disabled" : ""} aria-pressed="${on}" aria-label="${esc(nm)}"></button>` : "<span></span>"}<span class="ps-nm">${esc(q > 1 ? `${nm} ×${q}` : nm)}${held ? ` <span class="ps-held">${esc(t("Row.Held", { who: game.actors.get(held)?.name ?? "" }))}</span>` : ""}</span>${step}</div>`;
        }).join("");
        return `<div class="ps-mcol ${giving ? "ps-giving" : ""}"><h4>${esc(name(actor))}<small>${esc(S.coinText(actor.system?.currency ?? {}, t("Coin.none")))}</small></h4>${rows || `<p class="ps-empty">${esc(t("Move.Nothing"))}</p>`}</div>`;
      };
      const kinds = S.DENOMS.filter((d) => d !== "ep" || Number(from?.system?.currency?.ep) > 0);
      const boxes = kinds.map((d) => `<label class="ps-cbox">${esc(t(`Coin.${d}`))}<input type="number" min="0" step="1" inputmode="numeric" data-ps-mamt="${d}" value="${Math.floor(Number(this.moveAmt[d]) || 0) || ""}" placeholder="0"></label>`).join("");
      const body = `<h3 class="ps-ttl">${esc(t("Move.Title"))}</h3>
        <div class="ps-under">${esc(t(c.isGM ? "Move.UnderGM" : "Move.Under"))}</div>
        <div class="ps-move">
          <div class="ps-party">${list}<button type="button" class="ps-act ps-swap" data-action="swap" title="${esc(t("Move.FromTo", { from: from ? name(from) : "", to: to ? name(to) : "" }))}">${esc(t("Move.Swap"))}</button></div>
          <div class="ps-mwork">
            <div class="ps-mcols">${col(from, true)}${col(to, false)}</div>
            <div class="ps-cboxes">${boxes}</div>
            <div class="ps-cquick"><button type="button" class="ps-act" data-action="mquick" data-q="all">${esc(t("Count.All"))}</button><button type="button" class="ps-act" data-action="mquick" data-q="half">${esc(t("Count.Half"))}</button>${from?.id === c.stash?.id ? `<button type="button" class="ps-act" data-action="mquick" data-q="share">${esc(t("Count.Share"))}</button>` : ""}<button type="button" class="ps-act" data-action="mquick" data-q="clear">${esc(t("Count.Clear"))}</button></div>
            <div class="ps-receipt" data-ps-receipt>${esc(plan?.short ? t("NotEnough", { who: from ? name(from) : "" }) : plan?.receipt || t("Move.Pick"))}</div>
          </div>
        </div>`;
      return S.leaf({ body, rune: "move between", folio: "2", over: "" });
    }
    updateMove() {
      const c = { stash: S.stash(), isGM: game.user.isGM, me: S.myHero(), heroes: S.heroes(), ask: S.setting("taking") === "ask" && !game.user.isGM };
      const plan = this.movePlan(c), root = this.element;
      if (!plan || !root) return;
      const r = root.querySelector("[data-ps-receipt]");
      if (r) r.textContent = plan.short ? t("NotEnough", { who: plan.name(plan.from) }) : plan.receipt || t("Move.Pick");
      const go = root.querySelector("[data-ps-mgo]");
      if (go) go.disabled = plan.short || !(plan.items.length || (!S.isNothing(plan.amount) && plan.move));
    }
    async moveGo() {
      const c = { stash: S.stash(), isGM: game.user.isGM, me: S.myHero(), heroes: S.heroes() };
      const plan = this.movePlan(c);
      if (!plan || plan.short || !(plan.items.length || plan.move)) return;
      S.send({ type: "move", userId: game.user.id, from: plan.from.id, to: plan.to.id, items: plan.items.map((r) => ({ id: r.item.id, qty: r.qty })), amount: plan.amount });
      if (!game.user.isGM && plan.from.id === c.stash?.id && S.setting("taking") === "ask") ui.notifications.info(t("Taking.Asked", { what: plan.receipt }));
      this.moveTicks = new Map(); this.moveAmt = {};
      setTimeout(() => this.rendered && this.render(), 700);
    }

    /** Boxes update live; the GM's purse choice redraws. */
    _onRender(ctx, opts) {
      super._onRender?.(ctx, opts);
      const root = this.element;
      for (const el of root.querySelectorAll("[data-ps-amt]")) el.addEventListener("input", () => { this.countAmt[el.dataset.psAmt] = Math.max(0, Math.floor(Number(el.value) || 0)); this.updateCounting(); });
      for (const el of root.querySelectorAll("[data-ps-mamt]")) el.addEventListener("input", () => { this.moveAmt[el.dataset.psMamt] = Math.max(0, Math.floor(Number(el.value) || 0)); this.updateMove(); });
      root.querySelector("[data-ps-who]")?.addEventListener("change", (e) => { this.countWho = e.target.value; this.render(); });
    }
  };
})();

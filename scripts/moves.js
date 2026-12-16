// Party Stash: the moves (0.13.1, split out of stash.js so the window and the rules are apart). Every move a player asks
// for reaches the lead GM here: the rules are run again with Foundry's sender, the GM is asked when the table asks first,
// coin and things go together or not at all, and shares kept for the away are paid. Nothing here draws a window.
(() => {
  const S = globalThis.PartyStash;
  const { esc, t } = S;
  const { DialogV2 } = foundry.applications.api;

  /**
   * Things from one actor to another through Item Piles. 0.13.1: Item Piles answers false, not an error, when it does not
   * move them (a module said no, or the GM's client did not answer), so false is turned into an error here and every
   * caller's failure path runs. Returns what landed on the target ([{ item, quantity }]).
   */
  S.moveThings = async (from, to, rows) => {
    const api = S.api();
    if (!api) throw new Error("Item Piles is off");
    // 0.13.3: marked as Party Stash's own, so the ask-first guard on Item Piles' moves (main.js) lets it through.
    // 0.13.4: the mark is remembered by the GM's client that issued it; a mark a player writes is not trusted.
    const res = await api.transferItems(from, to, rows, { interactionId: S.markOwnMove() });
    if (!Array.isArray(res)) throw new Error("Item Piles did not move them");
    return res;
  };

  /** 0.13.0: moves, payouts and the share-out's coin run one at a time on the GM's client, so two never read the same purse. */
  S.coinQueue ??= S.oneAtATime();
  /** 0.13.0: the players with a question open on the GM's screen. One at a time each, so a player cannot stack them up. */
  S.asking ??= new Set();
  /**
   * Ask the GM with one dialog per player at a time. Returns true or false for the GM's answer, or null when there is no
   * answer: that player already has a question open (they are told to wait), or the GM closed it with X (0.13.1: the
   * player is told it went unanswered, instead of hearing nothing).
   */
  const askOnce = async (userId, options) => {
    if (S.asking.has(userId)) { S.tell(userId, "Taking.Waiting"); return null; }
    S.asking.add(userId);
    try {
      const yes = await DialogV2.confirm({ classes: ["party-stash-dialog"], rejectClose: false, ...options });
      if (yes !== true && yes !== false) { S.tell(userId, "Taking.NoAnswer"); return null; }
      return yes;
    } finally { S.asking.delete(userId); }
  };

  S.askOnce = askOnce; // 0.16.0: paying from the stash asks the same way (pay.js)

  /**
   * Ask the GM first (the owner's item 6): a player's Take or Take coin waits for the GM's yes. 0.13.0: a Take goes
   * through the very same checks as any move (S.doMove: their own hero, nothing kept for someone else, never more than
   * is there), and only a player of the party may ask to sell or buy at a shop.
   */
  S.answerAsk = async (msg) => {
    const stash = S.stash(), hero = game.actors.get(msg.actorId), user = game.users.get(msg.userId);
    if (!stash || !user) return;
    if (msg.kind === "sell" || msg.kind === "buy") {
      const shops = S.shopsHere(), buy = msg.kind === "buy";
      if (!shops.length) return;
      const plays = user.isGM || S.heroes().some((h) => h.testUserPermission(user, "OWNER"));
      if (!plays) return S.tell(user.id, "Move.NotYours");
      const who = hero && hero.testUserPermission(user, "OWNER") ? hero.name : user.name;
      const ok = await askOnce(user.id, { window: { title: t(buy ? "Buy.Button" : "Sell.Button") }, content: `<p>${esc(t(buy ? "Buy.Question" : "Sell.Question", { who }))}</p>` });
      if (ok === null) return;
      if (!ok) return S.tell(msg.userId, buy ? "Buy.No" : "Sell.No");
      S.tell(msg.userId, buy ? "Buy.Yes" : "Sell.Yes");
      const shop = shops.find((s) => s.id === msg.shopId) ?? (shops.length === 1 ? shops[0] : await S.stashApp?.pickShop?.(shops) ?? shops[0]);
      return buy ? S.openBuy(shop) : S.openCounter(shop);
    }
    if (!hero) return;
    if (msg.kind === "item") {
      if (!stash.items.get(msg.itemId)) return S.tell(msg.userId, "Taking.Gone");
      return S.doMove({ type: "move", userId: msg.userId, from: stash.id, to: hero.id, items: [{ id: msg.itemId, qty: msg.qty }], amount: {} }, { ask: true });
    }
    const d = S.DENOMS.includes(msg.d) ? msg.d : null, n = Math.floor(Number(msg.n) || 0);
    if (!d || n <= 0) return;
    return S.doMove({ type: "move", userId: msg.userId, from: stash.id, to: hero.id, items: [], amount: { [d]: n } }, { ask: true });
  };

  /** A move as the rules allow it now (null, after a word to the player, when it cannot happen). */
  const prepMove = (msg) => {
    const user = game.users.get(msg.userId), stash = S.stash(); // msg.userId is the socket's sender (main.js onSocket)
    if (!user) return null;
    const from = game.actors.get(msg.from), to = game.actors.get(msg.to);
    if (!from || !to || from.id === to.id) return null;
    const isStash = (a) => a?.id === stash?.id;
    const hero = isStash(from) ? to : isStash(to) ? from : null;
    const rows = (Array.isArray(msg.items) ? msg.items : []).slice(0, 200).map((r) => {
      const item = from.items.get(r?.id);
      return { ref: item, qty: r?.qty, have: item ? S.qtyOf(item) : null, heldFor: item?.getFlag(S.ID, "heldFor") ?? "" };
    });
    const rules = S.moveRules({ isGM: user.isGM, fromStash: isStash(from), toStash: isStash(to), ownsHero: !!hero?.testUserPermission(user, "OWNER"),
      toId: to.id, taking: S.setting("taking"), rows });
    if (rules.refused) { S.tell(user.id, "Move.NotYours"); return null; }
    if (rows.length && !rules.items.length && S.isNothing(S.cleanAmount(msg.amount))) { S.tell(user.id, rows.some((r) => r.have == null) ? "Taking.Gone" : "Taking.Held"); return null; }
    const items = rules.items.map((r) => ({ item: r.ref, qty: r.qty }));
    const amount = S.cleanAmount(msg.amount);
    const plan = S.isNothing(amount) ? null : S.coinMove(from.system?.currency, to.system?.currency, amount);
    if (!S.isNothing(amount) && !plan) { S.tell(user.id, "NotEnough", { who: from.name }); return null; }
    if (!items.length && !plan) return null;
    if (items.length && !S.api()) { S.tell(user.id, "Move.NoPiles"); return null; }
    const name = (a) => (isStash(a) ? t("TheStashLower") : a.name);
    const things = items.map((r) => S.countedName(r.qty, S.shownName(r.item, { fallback: t("UnknownThing") })));
    const said = S.receipt({ toName: name(to), fromName: name(from), things, amount, after: plan ? { from: plan.from, to: plan.to } : null, none: t("Coin.none") });
    return { user, stash, from, to, isStash, rules, items, amount, plan, name, things, said };
  };

  /**
   * 0.10.0 (the owner's picks A and B): one move, made on the lead GM's client with the GM's rights. Things (each with
   * how many) and coin go from one actor to another. A player may move only between the stash and a hero they own, never
   * a thing kept for someone else; taking from the stash asks the GM first when the table asks first (or always, for a
   * Take asked from the stash's page). The coin is the exact coins named, with change made from the payer's purse
   * (S.coinMove). 0.13.0: the coin goes first and the things after; if the things fail, the coin goes back, so the
   * player is never told nothing changed while half of it did. Moves run one at a time, each read fresh after the GM's yes.
   */
  S.doMove = async (msg, { ask = false, via = null } = {}) => {
    const p = prepMove(msg);
    if (!p) return;
    if (p.rules.ask || (ask && !p.user.isGM)) {
      const trueThings = p.items.map((r) => S.countedName(r.qty, S.trueName(r.item)));
      const yes = await askOnce(p.user.id, { window: { title: t("Taking.Title") },
        content: `<p>${esc(t("Move.Ask", { who: p.user.name }))}</p><p><i>${esc(S.receipt({ toName: p.name(p.to), fromName: p.name(p.from), things: trueThings, amount: p.amount, none: t("Coin.none") }))}</i></p>${via === "piles" ? `<p class="ps-ask-via">${esc(t("Move.ViaPiles"))}</p>` : ""}` });
      if (yes === null) return;
      // 0.13.3: the no names what was asked for, without the purses' "will hold" line (nothing changed)
      if (!yes) return S.tell(p.user.id, "Taking.No", { what: S.asked(p.things, p.amount) });
    }
    return S.coinQueue(() => moveNow(msg));
  };

  async function moveNow(msg) {
    const p = prepMove(msg); // read again: the purses or the stash may have changed while the GM answered
    if (!p) return;
    const { user, from, to, isStash, items, amount, plan, things, said } = p;
    // 0.14.1: the plan is written as a change to each purse, read again right before each write, so coin that came or went
    // in between (an Item Piles transfer, a sheet edit, a shop sale) is kept; putting it back takes off only that change.
    const change = plan ? { from: S.coinDelta(from.system.currency, plan.from), to: S.coinDelta(to.system.currency, plan.to) } : null;
    try {
      await S.coinThenThings({
        coin: plan ? () => S.bothOrNeither(() => S.writeDelta(from, change.from), () => S.writeDelta(to, change.to),
          () => S.writeDelta(from, change.from, -1)) : null,
        things: items.length ? () => S.moveThings(from, to, items.map((r) => ({ _id: r.item.id, quantity: r.qty }))) : null,
        undoCoin: async () => { await S.writeDelta(to, change.to, -1); await S.writeDelta(from, change.from, -1); }
      });
    } catch (e) { console.error(`${S.ID} | a move failed; nothing changed`, e); return S.tell(user.id, "Move.Failed"); }
    const by = user.isGM ? undefined : user.name;
    if (plan) {
      const coin = S.coinText(amount);
      if (isStash(to)) S.log({ verb: "coin-in", who: from.name, what: coin, by });
      else if (isStash(from)) S.log({ verb: "coin-out", who: to.name, what: coin, by });
      else S.log({ verb: "gave", who: from.name, what: `${coin} → ${to.name}`, by });
    }
    if (items.length && !isStash(from) && !isStash(to)) S.log({ verb: "gave", who: from.name, what: `${things.join(", ")} → ${to.name}`, by });
    if (!user.isGM) S.tell(user.id, "Move.Done", { what: said });
    S.rerender?.();
  }

  /** Pay a hero what the stash kept for them while they were away (all of it, as far as the stash's coin goes). Returns the copper paid. */
  S.payOwedTo = (id) => S.coinQueue(() => payOwedNow(id)); // 0.13.0: a double press pays once
  const payOwedNow = async (id) => {
    const hero = game.actors.get(id), stash = S.stash(), owed = { ...(S.setting("owed") ?? {}) };
    const cp = Math.min(Number(owed[id]) || 0, S.toCp(stash?.system?.currency));
    if (!hero || !stash || !cp) return 0;
    // 0.14.1: each purse read right before its write; putting the stash's coin back takes off only what this took.
    let change = null;
    try {
      await S.bothOrNeither(() => { const cur = stash.system.currency; change = S.coinDelta(cur, S.fromCp(S.toCp(cur) - cp)); return S.writeDelta(stash, change); },
        () => S.writeDelta(hero, S.fromCp(cp)), () => S.writeDelta(stash, change, -1));
    } catch (e) { console.error(`${S.ID} | paying ${hero.name} failed; the stash keeps the coin`, e); return 0; }
    owed[id] = (Number(owed[id]) || 0) - cp;
    if (owed[id] <= 0) delete owed[id];
    await game.settings.set(S.ID, "owed", owed);
    S.log({ verb: "coin-out", who: hero.name, what: S.coinText(S.fromCp(cp)) });
    return cp;
  };
  /**
   * 0.9.0: Lorekeeper's Begin tonight (its hook lorekeeper.beginTonight) lists each share the stash keeps for a hero who
   * was away: a ticked row to pay it when their player is here tonight, a note when they are not.
   */
  S.beginRows = (begin) => {
    const owed = S.setting("owed") ?? {};
    for (const [id, cp] of Object.entries(owed)) {
      const hero = game.actors.get(id);
      if (!hero || !(Number(cp) > 0)) continue;
      const coin = S.coinText(S.fromCp(Number(cp)));
      const here = game.users.some((u) => u.active && !u.isGM && hero.testUserPermission(u, "OWNER"));
      begin.add({ id: `party-stash-owed-${id}`, group: game.modules.get(S.ID)?.title ?? "Party Stash",
        label: t(here ? "Begin.Pay" : "Begin.Kept", { name: hero.name, coin }), hint: t(here ? "Begin.PayHint" : "Begin.KeptHint", { name: hero.name }),
        ...(here ? { ticked: true, run: async () => ((await S.payOwedTo(id)) ? "done" : "nothing") } : {}) });
    }
  };
})();

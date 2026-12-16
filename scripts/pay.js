// Party Stash: pay from the stash in a shop window (0.16.0, the owner's look A). A player of a party hero gets a
// "Pay from" switch in an Item Piles merchant window (Angel's Emporium's shops are those): their hero and its coin, or
// the party stash and its coin. It remembers the last choice on the player's user. With the stash chosen, Buy goes
// through at once on the lead GM's screen: the stash buys the thing from the shop at Item Piles' own price (so the
// hero's own purse never has to cover it) and the thing goes on to the hero. A card in chat for the whole party says so,
// with Undo: the thing back on the shop's shelf, the coin back in the stash. The card's flag is the undo record.
(() => {
  const S = globalThis.PartyStash;
  const { esc, t } = S;
  const ID = S.ID;

  /* ---------------- shared ---------------- */
  /** An Item Piles uuid (an actor, a token or a token's actor) as its actor, or null. */
  const actorOf = (uuid) => {
    try { const d = fromUuidSync(String(uuid ?? "")); return d?.actor ?? d ?? null; } catch { return null; }
  };
  /** How many of a thing a pile holds, as Item Piles counts it. */
  const qtyNow = (item) => {
    try { const n = Number(S.api()?.getItemQuantity?.(item)); if (Number.isFinite(n)) return n; } catch { /* its own count */ }
    return Math.max(0, Math.floor(Number(item?.system?.quantity) || 0));
  };
  const spentOf = (item) => Math.max(0, Number(item?.system?.uses?.spent) || 0);
  const inParty = (actor) => !!actor && S.heroes().some((h) => h.id === actor.id);
  /** The party hero a user plays (their assigned one first), or null. */
  const heroOfUser = (user) => {
    const party = S.heroes().filter((h) => h.testUserPermission(user, "OWNER"));
    return party.find((h) => h.id === user?.character?.id) ?? party[0] ?? null;
  };

  /* ---------------- the card ---------------- */
  /** The chat card of a stash purchase, from its record (as made, or once undone). */
  S.payCard = (rec) => {
    const paid = S.gpText(S.paidCp(rec.stashDelta));
    const head = `<p class="ps-pay-head">${esc(t("Pay.Card.Head", { hero: rec.heroName, item: rec.itemName }))}</p>`;
    const coin = `<p class="ps-pay-coin">${esc(t("Pay.Card.Coin", { paid, before: S.gpText(rec.before), after: S.gpText(rec.after) }))}</p>`;
    const kept = rec.kept ? `<p class="ps-pay-note">${esc(t("Pay.Card.Kept", { hero: rec.heroName }))}</p>` : "";
    const tail = rec.undone
      ? `<p class="ps-pay-undone">${esc(t("Pay.Card.Undone", { who: rec.undone.by, item: rec.itemName, shop: rec.shopName, coin: rec.undone.coin }))}</p>`
      : `<div class="ps-pay-acts"><button type="button" class="ps-pay-undo" data-ps-undo>${esc(t("Pay.Card.UndoButton"))}</button></div>`
        + `<p class="ps-pay-hint">${esc(t("Pay.Card.Hint", { item: rec.itemName, shop: rec.shopName, paid }))}</p>`;
    return `<div class="party-stash-chat ps-paycard${rec.undone ? " ps-pay-isundone" : ""}" data-ps-pay>${head}${coin}${kept}${tail}</div>`;
  };

  /* ---------------- the lead GM: buying ---------------- */
  const gmSeen = new Map();
  /** The purchase as the rules allow it now, or null after a word to the player. */
  const check = (msg, user) => {
    const stash = S.stash(), hero = game.actors.get(String(msg.heroId ?? "")) ?? null;
    const block = S.payBlock({ on: !!S.setting("payFrom"), stash: !!stash, isGM: !!user.isGM, inParty: inParty(hero), ownsHero: !!hero?.testUserPermission(user, "OWNER") });
    if (block) { S.tell(user.id, block); return null; }
    const shop = actorOf(msg.shopUuid);
    let merchant = false;
    try { merchant = !!S.api()?.isItemPileMerchant?.(shop); } catch { merchant = false; }
    if (!shop?.items || !merchant || shop.id === stash.id) { S.tell(user.id, "Pay.NoShop"); return null; }
    const item = shop.items.get(String(msg.itemId ?? "")) ?? null;
    if (!item || qtyNow(item) < 1) { S.tell(user.id, "Pay.Gone"); return null; }
    const name = S.shownName(item, { fallback: t("UnknownThing") });
    if (item.flags?.["item-piles"]?.item?.notForSale) { S.tell(user.id, "Pay.NotForSale", { item: name }); return null; }
    return { stash, hero, shop, item, name };
  };

  /**
   * A player pressed Buy with the stash chosen (their sender is Foundry's, main.js). A second press of the same thing
   * within a moment is the same press. With "Players ask the GM first" the GM is asked; then it is made in the coin queue,
   * one move at a time with every other coin move of Party Stash, read again inside its turn.
   */
  S.payBuy = async (msg) => {
    const user = game.users.get(msg?.userId);
    if (!user || S.isRepeat(gmSeen, `buy|${user.id}|${msg.shopUuid}|${msg.itemId}`)) return;
    const p = check(msg, user);
    if (!p) return;
    if (S.setting("payAsk") && !user.isGM) {
      const yes = await S.askOnce(user.id, { window: { title: t("Pay.AskTitle") },
        content: `<p>${esc(t("Pay.AskLine", { hero: p.hero.name, item: p.name, shop: p.shop.name, coin: S.purseText(p.stash.system?.currency) }))}</p>` });
      if (yes === null) return;
      if (!yes) return S.tell(user.id, "Pay.No", { item: p.name });
    }
    return S.coinQueue(() => payNow(msg, user));
  };

  async function payNow(msg, user) {
    const p = check(msg, user);
    if (!p) return null;
    const { stash, hero, shop, item, name } = p, api = S.api();
    let prices = [];
    try { prices = api.getPricesForItem?.(item, { seller: shop, buyer: stash, quantity: 1 }) ?? []; } catch { prices = []; }
    if (prices.length && !(Number(prices[0]?.maxQuantity) >= 1)) { S.tell(user.id, "Pay.Short", { item: name, coin: S.purseText(stash.system?.currency) }); return null; }
    // Item Piles' price in its main coin (gold in dnd5e), as copper, for a buyer: the hero's is the one their window shows.
    const costOf = (buyer) => {
      try { const c = Number(api.getPricesForItem?.(item, { seller: shop, buyer, quantity: 1 })?.[0]?.totalCost); return Number.isFinite(c) ? Math.round(c * 100) : null; }
      catch { return null; }
    };
    const fix = S.priceFix(costOf(stash), costOf(hero));
    const stashBefore = { ...(stash.system?.currency ?? {}) }, shopBefore = { ...(shop.system?.currency ?? {}) }, shelfBefore = qtyNow(item), itemId = item.id;
    // The shelf's own marks (Item Piles' price and stock settings, Emporium's), which the bought copy loses: kept only when
    // the last one leaves the shelf, so Undo can put the thing back as the shop had it.
    const shelfFlags = { "item-piles": foundry.utils.deepClone(item.flags?.["item-piles"] ?? null), "grand-bazaar": foundry.utils.deepClone(item.flags?.["grand-bazaar"] ?? null) };
    let res = null;
    try { res = await api.tradeItems(shop, stash, [{ item: itemId, quantity: 1 }], { interactionId: S.markFor({ by: hero.name, quiet: true }) }); }
    catch (e) { console.error(`${ID} | paying from the stash: the purchase did not go through`, e); res = null; }
    if (!res) { S.tell(user.id, "Pay.Failed", { item: name }); return null; }
    // The hero's own price: the difference goes back to the stash from the shop (or, for a hero the shop charges more,
    // from the stash to the shop while the stash can cover it). A shop short of coin to give back keeps it.
    if (fix) {
      try {
        if (fix > 0) {
          await S.writeDelta(stash, S.fromCp(fix));
          try { await S.writeDelta(shop, S.fromCp(fix), -1); } catch { /* the shop is short: the stash still pays the hero's price */ }
        } else if (S.toCp(stash.system?.currency) >= -fix) {
          await S.writeDelta(stash, S.fromCp(-fix), -1);
          await S.writeDelta(shop, S.fromCp(-fix));
        }
      } catch (e) { console.warn(`${ID} | paying from the stash: the hero's own price`, e); }
    }
    const stashDelta = S.coinDelta(stashBefore, stash.system?.currency), shopDelta = S.coinDelta(shopBefore, shop.system?.currency ?? {});
    const shelfItem = shop.items.get(itemId), shelfTook = Math.max(0, shelfBefore - (shelfItem ? qtyNow(shelfItem) : 0));
    // On to the hero: a move out of the stash Party Stash knows as its own (the ask-first guard lets it by, the log is ours).
    const got = (res.itemDeltas ?? []).map((d) => ({ _id: d?.item?._id ?? d?.item?.id, quantity: Math.abs(Number(d?.quantity) || 0) })).filter((r) => r._id && r.quantity);
    let holder = stash, holderItemId = got[0]?._id ?? null, kept = true;
    if (got.length) {
      try {
        const moved = await api.transferItems(stash, hero, got, { interactionId: S.markFor({ by: hero.name, quiet: true }) });
        const landed = Array.isArray(moved) ? moved.find((d) => d?.item) : null;
        if (landed) { holder = hero; holderItemId = landed.item._id ?? landed.item.id; kept = false; }
      } catch (e) { console.error(`${ID} | paying from the stash: the thing stayed in the stash`, e); }
    }
    if (kept) S.tell(user.id, "Pay.Card.Kept", { hero: hero.name });
    const rec = {
      v: 1, at: Date.now(), heroId: hero.id, heroName: hero.name, userId: user.id, shopUuid: shop.uuid, shopName: shop.name,
      shopItemId: itemId, itemName: name, qty: 1, holderId: holder.id, holderItemId, kept,
      spentThen: spentOf(holder.items.get(holderItemId)), stashDelta, shopDelta, shelfTook,
      ...(shelfItem ? {} : { shelfFlags: Object.fromEntries(Object.entries(shelfFlags).filter(([, v]) => v)) }),
      before: S.toCp(stashBefore), after: S.toCp(stash.system?.currency), undone: null
    };
    const paid = S.gpText(S.paidCp(stashDelta));
    S.log({ verb: "boughtWith", who: hero.name, what: name, price: paid, ...(user.isGM ? {} : { by: user.name }) });
    try { await ChatMessage.create({ speaker: { alias: t("StashName") }, content: S.payCard(rec), flags: { [ID]: { pay: rec } } }); }
    catch (e) { console.error(`${ID} | paying from the stash: the card`, e); }
    return rec;
  }

  /* ---------------- the lead GM: undoing ---------------- */
  /** Undo pressed on a card: the GM, or a player of any party hero. Made in the coin queue, the record read inside its turn. */
  S.payUndo = async (msg) => {
    const user = game.users.get(msg?.userId);
    if (!user) return;
    if (!S.mayUndo({ isGM: !!user.isGM, playsPartyHero: S.heroes().some((h) => h.testUserPermission(user, "OWNER")) })) return S.tell(user.id, "Pay.Undo.NotParty");
    return S.coinQueue(() => undoNow(msg, user));
  };

  async function undoNow(msg, user) {
    const message = game.messages.get(String(msg.messageId ?? ""));
    const rec = message?.getFlag?.(ID, "pay");
    if (!rec) return null;
    const stash = S.stash(), shop = actorOf(rec.shopUuid), holder = game.actors.get(rec.holderId), it = holder?.items.get(rec.holderItemId) ?? null;
    const block = stash ? S.undoBlock({ undone: !!rec.undone, shopFound: !!shop?.items, holderFound: !!it, have: it ? qtyNow(it) : 0, qty: rec.qty,
      spentNow: spentOf(it), spentThen: rec.spentThen }) : "Pay.NoStash";
    if (block) { S.tell(user.id, block, { item: rec.itemName, hero: holder?.name ?? rec.heroName, shop: rec.shopName }); return null; }
    const have = qtyNow(it), data = it.toObject(), shelf = shop.items.get(rec.shopItemId), shelfHad = shelf ? qtyNow(shelf) : 0;
    let made = null;
    try {
      await S.allOrNothing([
        // The thing out of the hero's pack (or the stash, when it stayed there).
        { run: () => (have > rec.qty ? it.update({ "system.quantity": have - rec.qty }) : it.delete()),
          undo: () => (have > rec.qty ? holder.items.get(rec.holderItemId)?.update({ "system.quantity": have }) : holder.createEmbeddedDocuments("Item", [data], { keepId: true })) },
        // Back on the shelf, as many as left it (a shop that never runs out lost none).
        { run: async () => {
          if (!(rec.shelfTook > 0)) return;
          if (shelf && shop.items.get(shelf.id)) return shelf.update({ "system.quantity": shelfHad + rec.shelfTook });
          const copy = foundry.utils.deepClone(data);
          delete copy._id;
          foundry.utils.setProperty(copy, "system.quantity", rec.shelfTook);
          for (const [k, v] of Object.entries(rec.shelfFlags ?? {})) foundry.utils.setProperty(copy, `flags.${k}`, v);
          if (copy.system && "equipped" in copy.system) copy.system.equipped = false;
          made = (await shop.createEmbeddedDocuments("Item", [copy]))?.[0] ?? null;
        },
        undo: () => (made ? made.delete() : shelf?.update({ "system.quantity": shelfHad })) },
        // The stash's coin back, as a change on its purse now.
        { run: () => S.writeDelta(stash, rec.stashDelta, -1), undo: () => S.writeDelta(stash, rec.stashDelta) }
      ]);
    } catch (e) {
      console.error(`${ID} | undoing a stash purchase failed; nothing changed`, e);
      S.tell(user.id, "Pay.Undo.Failed", { item: rec.itemName });
      return null;
    }
    // The shop gives back what it was paid, when it still has it (a shop that spent it keeps the difference).
    try { if (!S.isNothing(S.cleanAmount(rec.shopDelta))) await S.writeDelta(shop, rec.shopDelta, -1); }
    catch (e) { console.warn(`${ID} | the shop could not give back the stash's coin`, e); }
    const who = user.isGM ? t("Pay.TheGM") : (heroOfUser(user)?.name ?? user.name);
    const done = { ...rec, undone: { by: who, userId: user.id, at: Date.now(), coin: S.purseText(stash.system?.currency) } };
    await message.update({ content: S.payCard(done), [`flags.${ID}.pay`]: done });
    S.log({ verb: "boughtUndone", who, what: rec.itemName, price: S.gpText(S.paidCp(rec.stashDelta)) });
    return done;
  }

  /* ---------------- the switch in the shop window ---------------- */
  /** The party hero at this shop window whose user may pay from the stash for them, or null. */
  S.payHeroAt = (merchant, app) => {
    let who = app?.recipient ?? null;
    if (typeof who === "string") who = actorOf(who);
    if (who && !(who instanceof Actor) && who.actor instanceof Actor) who = who.actor;
    if (!(who instanceof Actor) || who.id === merchant?.id || who.id === S.stash()?.id) who = game.user?.isGM ? null : S.myHero();
    if (!who || !inParty(who)) return null;
    return game.user.isGM || who.testUserPermission(game.user, "OWNER") ? who : null;
  };
  /** This player's choice, kept on their user (so it follows them to another browser). */
  S.myPayPick = () => S.payPick(S.localPick ?? game.user?.getFlag?.(ID, "payPick"));
  const pick = async (value) => {
    S.localPick = S.payPick(value);
    S.redressShops();
    try { await game.user.setFlag(ID, "payPick", S.localPick); } catch (e) { console.warn(`${ID} | the Pay from choice could not be kept`, e); }
  };

  /**
   * The switch in a merchant window's purse line (the row Angel's Emporium put its own Pay from in, 0.180.0, which this
   * takes the place of). Drawn for a user who may pay for the hero at the window; taken away for anyone else. Item Piles
   * redraws its purse line now and then, so this runs on every dressing of the window.
   */
  S.dressPayFrom = (root, merchant, app) => {
    if (!root?.querySelectorAll || !merchant) return;
    // Emporium's own switch stays while ours is off.
    if (S.setting("payFrom")) root.querySelectorAll(".gb-payfrom").forEach((el) => el.remove());
    const stash = S.stash();
    const hero = S.setting("payFrom") && stash ? S.payHeroAt(merchant, app) : null;
    const rows = [...root.querySelectorAll(".merchant-bottom-row")];
    const row = rows.find((r) => !r.querySelector("a")) ?? rows[0] ?? null;
    root.querySelectorAll(".ps-payfrom").forEach((el) => { if (!hero || el.parentElement !== row) el.remove(); });
    const choice = hero ? S.myPayPick() : "hero";
    root.classList.toggle("ps-paying-stash", !!hero && choice === "stash");
    if (!hero || !row) return;
    let box = row.querySelector(":scope > .ps-payfrom");
    if (!box) {
      box = document.createElement("span");
      box.className = "ps-payfrom";
      box.setAttribute("role", "group");
      box.innerHTML = `<span class="ps-payfrom-k"></span><span class="ps-seg"><button type="button" data-ps-from="hero"></button><button type="button" data-ps-from="stash"><i class="fa-solid fa-sack" aria-hidden="true"></i> <span></span></button></span>`;
      box.addEventListener("click", (event) => {
        const b = event.target.closest?.("[data-ps-from]");
        if (!b) return;
        event.preventDefault();
        event.stopPropagation();
        pick(b.dataset.psFrom);
      });
      row.append(box);
    }
    box.className = `ps-payfrom ps-look-${S.look()}`;
    box.setAttribute("aria-label", t("Pay.From"));
    box.querySelector(".ps-payfrom-k").textContent = t("Pay.From");
    const [mine, party] = box.querySelectorAll("[data-ps-from]");
    mine.textContent = t("Pay.Hero", { hero: hero.name, coin: S.purseText(hero.system?.currency) });
    party.querySelector("span").textContent = t("Pay.Stash", { coin: S.purseText(stash.system?.currency) });
    party.title = t("Pay.StashTitle");
    for (const b of [mine, party]) {
      const on = b.dataset.psFrom === choice;
      b.classList.toggle("ps-on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    }
    if (!root.dataset.psPay) {
      root.dataset.psPay = "1";
      root.addEventListener("click", (event) => S.payPress(event, root, app), true);
    }
  };

  const pressed = new Map();
  /** Buy pressed on a shelf row while the stash is chosen: Item Piles' own purchase (and its how-many slip) is stopped. */
  S.payPress = (event, root, app) => {
    if (!root.classList.contains("ps-paying-stash")) return;
    const side = event.target?.closest?.(".sidebar-buttons");
    if (!side) return;
    const cart = event.target.closest?.(".fa-shopping-cart") ?? [...side.children].find((el) => el.contains(event.target) && el.querySelector?.(".fa-shopping-cart"));
    if (!cart) return;
    const merchant = app?.merchant;
    const itemId = side.dataset.psItemId ?? side.closest("[data-ps-item-id]")?.dataset?.psItemId ?? side.parentElement?.dataset?.psItemId
      ?? side.dataset.gbItemId ?? side.closest("[data-gb-item-id]")?.dataset?.gbItemId;
    const hero = merchant ? S.payHeroAt(merchant, app) : null;
    if (!merchant || !itemId || !hero) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (S.isRepeat(pressed, `${merchant.uuid}|${itemId}`)) return;
    if (S.setting("payAsk") && !game.user.isGM) ui.notifications.info(t("Pay.Asked", { item: merchant.items.get(itemId)?.name ?? "" }));
    S.send({ type: "pay", shopUuid: merchant.uuid, heroId: hero.id, itemId });
  };

  /** Every open merchant window. */
  const shopWindows = () => Object.values(ui.windows ?? {}).filter((w) => w?.merchant);
  const rootOf = (app) => app?.element?.[0] ?? (app?.element instanceof HTMLElement ? app.element : null);
  const dressApp = (app) => { try { S.dressPayFrom(rootOf(app), app?.merchant, app); } catch (e) { console.warn(`${ID} | the Pay from switch`, e); } };
  S.redressShops = () => shopWindows().forEach(dressApp);
  let redressTimer = null;
  const redressSoon = () => { clearTimeout(redressTimer); redressTimer = setTimeout(S.redressShops, 120); };

  /** Undo on the card: shown to those who may press it, the card dressed in the campaign's look. */
  const undoPressed = new Map();
  const dressCard = (message, html) => {
    const root = html instanceof HTMLElement ? html : html?.[0];
    const card = root?.querySelector?.(".ps-paycard");
    if (!card) return;
    card.classList.add(`ps-look-${S.look()}`);
    const button = card.querySelector("[data-ps-undo]");
    if (!button) return;
    const may = S.mayUndo({ isGM: game.user.isGM, playsPartyHero: S.heroes().some((h) => h.testUserPermission(game.user, "OWNER")) });
    if (!may) { button.closest(".ps-pay-acts")?.remove(); card.querySelector(".ps-pay-hint")?.remove(); return; }
    button.addEventListener("click", (event) => {
      event.preventDefault();
      if (S.isRepeat(undoPressed, message.id, Date.now(), 3000)) return;
      button.disabled = true;
      setTimeout(() => { if (button.isConnected) button.disabled = false; }, 3000);
      S.send({ type: "payUndo", messageId: message.id });
    });
  };

  Hooks.once("ready", () => {
    // Angel's Emporium (0.180.0) dresses its shop windows with its own Pay from on every draw, through this global: ours
    // takes its place there, so there is one switch, drawn at the moment Emporium dresses the window.
    if (typeof globalThis.gbDressPayFrom === "function") {
      // With "Pay from the stash in shops" off, Emporium's own switch draws as before (0.16.0 review).
      const emporium = globalThis.gbDressPayFrom;
      try {
        globalThis.gbDressPayFrom = (root, merchant, app) => {
          if (S.setting("payFrom")) return S.dressPayFrom(root, merchant, app);
          root?.querySelectorAll?.(".ps-payfrom").forEach((el) => el.remove());
          return emporium(root, merchant, app);
        };
      }
      catch (e) { console.warn(`${ID} | Angel's Emporium's Pay from could not be replaced`, e); }
    }
    // Any Item Piles merchant: its window drawn or opened, a row drawn (each row says which thing it is).
    Hooks.on("renderMerchantApp", (app) => setTimeout(() => dressApp(app), 60));
    Hooks.on("item-piles-openInterface", (app) => setTimeout(() => dressApp(app), 300));
    Hooks.on("item-piles-renderMerchantItem", (row, item) => {
      try {
        if (!row?.dataset || !item?.id) return;
        row.dataset.psItemId = item.id;
        const side = row.querySelector?.(":scope > .sidebar-buttons");
        if (side) side.dataset.psItemId = item.id;
      } catch { /* the row is gone */ }
    });
    // The coin on the switch follows the purses; the choice follows the player's user.
    Hooks.on("updateActor", (actor, changes) => {
      if (!foundry.utils.hasProperty(changes ?? {}, "system.currency") || !shopWindows().length) return;
      if (actor.id === S.stash()?.id || inParty(actor)) redressSoon();
    });
    Hooks.on("updateUser", (user) => { if (user.id === game.user.id) { S.localPick = null; redressSoon(); } });
  });
  // Cards already in the chat log are drawn before "ready", on every load: dressed from the start, so Undo works after a reload.
  Hooks.on("renderChatMessageHTML", (message, html) => { try { dressCard(message, html); } catch (e) { console.warn(`${ID} | a stash purchase card`, e); } });
})();

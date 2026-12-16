// Party Stash: the world half. Settings, the stash actor (an Item Piles pile), the log, the socket that carries players'
// moves and claims to the GM, and the two buttons on Foundry's left bar.
(() => {
  const S = globalThis.PartyStash;
  const ID = S.ID, SOCKET = `module.${ID}`;
  const t = (k, d) => (d ? game.i18n.format(`PARTYSTASH.${k}`, d) : game.i18n.localize(`PARTYSTASH.${k}`));
  S.t = t;
  S.esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  S.setting = (k) => game.settings.get(ID, k);
  S.api = () => game.itempiles?.API ?? null;
  /** The one GM who writes world settings (the active GM); a lone GM is always it. */
  S.isLeadGM = () => !!game.users?.activeGM?.isSelf;

  Hooks.once("init", () => {
    const reg = (k, o) => game.settings.register(ID, k, o);
    reg("stashId", { scope: "world", config: false, type: String, default: "" });
    reg("takes", { name: "PARTYSTASH.Set.Takes", hint: "PARTYSTASH.Set.TakesHint", scope: "world", config: true, type: String, default: "share",
      choices: { share: "PARTYSTASH.Takes.share", tenth: "PARTYSTASH.Takes.tenth", nothing: "PARTYSTASH.Takes.nothing" }, onChange: () => S.rerender() });
    reg("look", { name: "PARTYSTASH.Set.Look", hint: "PARTYSTASH.Set.LookHint", scope: "world", config: true, type: String, default: "auto",
      choices: { auto: "PARTYSTASH.Look.auto", norse: "PARTYSTASH.Look.norse", gothic: "PARTYSTASH.Look.gothic", plain: "PARTYSTASH.Look.plain" }, onChange: () => { S.rerender(); S.fixArt?.(); } });
    reg("round", { name: "PARTYSTASH.Set.Round", hint: "PARTYSTASH.Set.RoundHint", scope: "world", config: true, type: String, default: "sp",
      choices: { cp: "PARTYSTASH.Round.cp", sp: "PARTYSTASH.Round.sp", gp: "PARTYSTASH.Round.gp" }, onChange: () => S.rerender() });
    reg("away", { name: "PARTYSTASH.Set.Away", hint: "PARTYSTASH.Set.AwayHint", scope: "world", config: true, type: String, default: "skip",
      choices: { skip: "PARTYSTASH.Away.skip", keep: "PARTYSTASH.Away.keep" }, onChange: () => S.rerender() });
    reg("afterFight", { name: "PARTYSTASH.Set.AfterFight", hint: "PARTYSTASH.Set.AfterFightHint", scope: "world", config: true, type: Boolean, default: true });
    reg("taking", { name: "PARTYSTASH.Set.Taking", hint: "PARTYSTASH.Set.TakingHint", scope: "world", config: true, type: String, default: "free",
      choices: { free: "PARTYSTASH.Taking.free", ask: "PARTYSTASH.Taking.ask" }, onChange: () => S.rerender() });
    // 0.13.6: an Item Piles line the GM has checked the ask-first guard on themselves ("3.3"); empty: only 3.2 is trusted
    reg("pilesLine", { name: "PARTYSTASH.Set.PilesLine", hint: "PARTYSTASH.Set.PilesLineHint", scope: "world", config: true, type: String, default: "" });
    reg("harvestTo", { name: "PARTYSTASH.Set.HarvestTo", hint: "PARTYSTASH.Set.HarvestToHint", scope: "world", config: true, type: String, default: "hero",
      choices: { hero: "PARTYSTASH.To.hero", stash: "PARTYSTASH.To.stash" } });
    reg("bountyTo", { name: "PARTYSTASH.Set.BountyTo", hint: "PARTYSTASH.Set.BountyToHint", scope: "world", config: true, type: String, default: "hero",
      choices: { hero: "PARTYSTASH.To.hero", stash: "PARTYSTASH.To.stash" } });
    // 0.16.0: pay from the stash in a shop window (pay.js), and whether players ask the GM first
    reg("payFrom", { name: "PARTYSTASH.Set.PayFrom", hint: "PARTYSTASH.Set.PayFromHint", scope: "world", config: true, type: Boolean, default: true, onChange: () => S.redressShops?.() });
    reg("payAsk", { name: "PARTYSTASH.Set.PayAsk", hint: "PARTYSTASH.Set.PayAskHint", scope: "world", config: true, type: Boolean, default: false });
    reg("owed", { scope: "world", config: false, type: Object, default: {}, onChange: () => S.stashApp?.rendered && S.stashApp.render() });
    reg("log", { scope: "world", config: false, type: Array, default: [], onChange: () => S.stashApp?.rendered && S.stashApp.render() });
    reg("split", { scope: "world", config: false, type: Object, default: {}, onChange: () => S.onSplitChange?.() });
    reg("seenAt", { scope: "client", config: false, type: Number, default: 0 });
  });

  /* ---------------- who is in the party ---------------- */
  /** The players who play a hero: its assigned player, and any player given the hero as its own (not by everyone's default). */
  S.playersOf = (actor) => (game.users ?? []).filter((u) => !u.isGM && (u.character?.id === actor?.id || (Number(actor?.ownership?.[u.id]) || 0) >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER));
  /** The party: the Actor folder named "Party", plus each player's assigned character; failing both, player-owned characters. */
  S.heroes = () => {
    const stashId = S.setting("stashId");
    const actors = (game.actors ?? []).map((a) => ({ id: a.id, type: a.type, inParty: S.inFolderNamed(a.folder, "Party"), owners: S.playersOf(a).map((u) => u.id), stash: a.id === stashId || !!a.getFlag?.(ID, "stash") }));
    const users = (game.users ?? []).map((u) => ({ id: u.id, isGM: u.isGM, characterId: u.character?.id ?? null }));
    return S.partyFrom({ actors, users }).map((id) => game.actors.get(id)).filter(Boolean);
  };
  /** The reader's hero: their assigned character when it is in the party, else the party member they play. */
  S.myHero = () => {
    if (game.user?.isGM) return null;
    const party = S.heroes(), mine = game.user?.character;
    if (mine && party.some((h) => h.id === mine.id)) return mine;
    return party.find((h) => S.playersOf(h).some((u) => u.id === game.user.id)) ?? mine ?? null;
  };
  /** Lorekeeper's session number now, when Lorekeeper is on (else null). */
  S.sessionNow = () => { try { return game.modules.get("the-lorekeeper")?.active ? (globalThis.Lorekeeper?.sessionNumberNow?.() ?? null) : null; } catch { return null; } };
  /** The heroes away tonight: those whose player is not logged in. */
  S.awayNow = () => S.heroes().filter((h) => S.isAway(S.playersOf(h))).map((h) => h.id);
  S.look = () => {
    let lkTheme = null;
    try { if (game.modules.get("the-lorekeeper")?.active) lkTheme = game.modules.get("the-lorekeeper")?.api?.theme?.() ?? null; } catch { lkTheme = null; }
    return S.campaignLook({ setting: S.setting("look"), modules: [...game.modules].filter((m) => m.active).map((m) => m.id), world: `${game.world?.id ?? ""} ${game.world?.title ?? ""}`, lkTheme });
  };

  /* ---------------- the stash actor ---------------- */
  S.stash = () => game.actors?.get(S.setting("stashId")) ?? null;
  const isStash = (doc) => { const a = doc?.actor ?? doc; return !!a && !!S.stash() && (a.id === S.stash().id); };
  /**
   * The GM makes the stash on first open: an actor every player can see, turned into an Item Piles pile that never empties
   * itself away. 0.13.1: once, even on a double click (two quick presses on a fresh world used to make two stashes).
   */
  S.ensureStash = S.single(async () => {
    let a = S.stash();
    if (a) return a;
    if (!game.user.isGM) { ui.notifications.info(t("NoStashYet")); return null; }
    const api = S.api();
    a = await Actor.create({
      // An NPC, never a character: the stash is no hero, and other modules' party lists stay clean.
      name: t("StashName"), type: "npc", img: S.tokenArt(S.look()),
      ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { [ID]: { stash: true } },
      prototypeToken: { name: t("StashName"), actorLink: true, texture: { src: S.tokenArt(S.look()) }, disposition: CONST.TOKEN_DISPOSITIONS.NEUTRAL }
    });
    await game.settings.set(ID, "stashId", a.id);
    if (api) {
      try { await api.updateItemPile(a, S.PILE); }
      catch (e) { console.warn(`${ID} | could not make the stash an item pile`, e); }
    }
    await S.syncOwnership(true);
    return a;
  });

  /** The stash's Item Piles settings: a plain pile that never empties itself away and reaches the whole scene. */
  // 0.13.6: displayOne off. With Item Piles' "display one item" on (a world default some tables set), a stash holding one
  // thing wore that thing's picture (a sack) instead of the chest; the chest stays whatever is inside.
  S.PILE = { enabled: true, type: "pile", deleteWhenEmpty: false, shareCurrenciesEnabled: false, splitAllEnabled: false, takeAllEnabled: false, canInspectItems: true, distance: 10000, displayOne: false, showItemName: false, overrideSingleItemScale: false };
  /** Older stashes get the settings above once (0.4.0 added the reach). */
  S.fixPile = async () => {
    const stash = S.stash(), api = S.api();
    if (!S.isLeadGM() || !stash || !api) return;
    const now = stash.getFlag("item-piles", "data") ?? {};
    if (Number(now.distance) !== S.PILE.distance || now.deleteWhenEmpty !== false || now.displayOne === true || now.showItemName === true) { try { await api.updateItemPile(stash, S.PILE); } catch (e) { console.warn(e); } }
    // 0.13.6: a placed token still wearing one thing's picture (from "display one item") gets the stash's own picture back
    const own = stash.prototypeToken?.texture?.src, imgs = new Set(stash.items.map((i) => i.img).filter(Boolean));
    if (!own) return;
    for (const scene of game.scenes ?? []) {
      const ups = scene.tokens.filter((t) => t.actorId === stash.id && t.texture?.src !== own && imgs.has(t.texture?.src)).map((t) => ({ _id: t.id, "texture.src": own }));
      if (ups.length) { try { await scene.updateEmbeddedDocuments("Token", ups); } catch (e) { console.warn(e); } }
    }
  };

  /**
   * The stash wears the campaign's painted chest (0.6.0): its picture, its token's, and every placed token of it, when they
   * still show this module's art (a picture the GM chose is left alone). Run once after load and when the look changes.
   */
  S.fixArt = async () => {
    const stash = S.stash();
    if (!S.isLeadGM() || !stash) return;
    const want = S.tokenArt(S.look());
    if (S.isOurArt(stash.img) && stash.img !== want) await stash.update({ img: want });
    const proto = stash.prototypeToken?.texture?.src ?? "";
    if (S.isOurArt(proto) && proto !== want) await stash.update({ "prototypeToken.texture.src": want });
    for (const scene of game.scenes ?? []) {
      const ups = scene.tokens.filter((t) => t.actorId === stash.id && S.isOurArt(t.texture?.src) && t.texture?.src !== want).map((t) => ({ _id: t.id, "texture.src": want }));
      if (ups.length) await scene.updateEmbeddedDocuments("Token", ups);
    }
  };

  /* ---------------- who may see the stash ---------------- */
  /** Observer for every player of a party hero, nobody else (the owner's pick, 0.4.0). Kept in step by the lead GM. */
  let syncTimer = null;
  S.syncOwnership = async (now = false) => {
    if (!S.isLeadGM()) return;
    if (!now) { clearTimeout(syncTimer); syncTimer = setTimeout(() => S.syncOwnership(true), 600); return; }
    const stash = S.stash();
    if (!stash) return;
    const players = [...new Set(S.heroes().flatMap((h) => S.playersOf(h).map((u) => u.id)))];
    const gms = (game.users ?? []).filter((u) => u.isGM).map((u) => u.id);
    const want = S.ownershipFor({ current: stash.ownership, players, gms, none: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, observer: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER });
    if (S.sameOwnership(stash.ownership, want)) return;
    await stash.update({ ownership: want }, { diff: false, recursive: false });
  };

  /** The stash on the map (0.4.0): its linked token at the middle of the GM's view, or the view moved to it if it is here. */
  S.placeToken = async () => {
    const stash = S.stash(), scene = canvas?.scene;
    if (!game.user.isGM || !stash || !scene) return;
    const there = scene.tokens.find((t) => t.actorId === stash.id);
    if (there) return canvas.animatePan({ x: there.x, y: there.y, scale: Math.max(canvas.stage.scale.x, 1) });
    const p = canvas.stage.pivot, size = canvas.grid?.size ?? 100;
    const at = canvas.grid?.getSnappedPoint?.({ x: p.x - size / 2, y: p.y - size / 2 }, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_VERTEX }) ?? { x: p.x, y: p.y };
    const doc = await stash.getTokenDocument({ x: at.x, y: at.y, actorLink: true });
    await scene.createEmbeddedDocuments("Token", [doc.toObject()]);
    S.stashApp?.rendered && S.stashApp.render();
  };

  /* ---------------- the log ---------------- */
  // 0.15.0: the log and the share-out are read and written through these; vault.js (the GM vault) puts true names of
  // unidentified things in the kit vault and back. Without it they are the settings as they are.
  S.logNow = () => S.setting("log") ?? [];
  S.splitNow = (s) => s;
  S.putLog = (log) => game.settings.set(ID, "log", log);
  S.putSplit = (s) => game.settings.set(ID, "split", s);
  /** One line in the stash's log; players' lines go to the GM, who writes them. */
  S.log = (entry) => {
    const e = { at: Date.now(), session: S.sessionNow(), ...entry };
    if (S.isLeadGM()) return writeLog([e]);
    game.socket.emit(SOCKET, { type: "log", entries: [e] });
  };
  let logQueue = [], logTimer = null;
  /**
   * 0.13.2: the saves run one after another and each reads the log inside its turn, so a batch that flushes while the
   * last save is still on its way to the server adds to it instead of writing over it.
   */
  const logSaves = S.oneAtATime();
  /** 0.15.0: vault.js moves the log in its turn, so no save is written over. */
  S.logTurn = (job) => logSaves(job);
  S.flushLog = () => {
    clearTimeout(logTimer); logTimer = null;
    if (!logQueue.length) return logSaves(async () => {});
    const batch = logQueue; logQueue = [];
    return logSaves(async () => {
      const n = S.sessionNow();
      await S.putLog(S.trimLog([...(S.setting("log") ?? []), ...batch.map((e) => ({ session: n, ...e }))]));
    }).catch((e) => console.error(`${ID} | the stash's log could not be saved`, e));
  };
  function writeLog(entries) {
    logQueue.push(...entries);
    clearTimeout(logTimer);
    logTimer = setTimeout(S.flushLog, 150);
  }
  S.writeLog = (entries) => (S.isLeadGM() ? writeLog(entries) : game.socket.emit(SOCKET, { type: "log", entries }));
  const nameOf = (doc, userId) => (doc?.actor ?? doc)?.name ?? game.users.get(userId)?.character?.name ?? game.users.get(userId)?.name ?? "";
  const deltaLines = (deltas) => (deltas ?? []).map((d) => ({
    what: d?.item?.name ?? "", qty: Math.abs(Number(d?.quantity) || 0),
    unid: d?.item?.system?.identified === false ? (String(d.item.system?.unidentified?.name ?? "").trim() || t("UnknownThing")) : undefined
  })).filter((d) => d.what && d.qty);
  const isMerchant = (doc) => { try { return !!S.api()?.isItemPileMerchant?.(doc?.actor ?? doc); } catch { return false; } };
  const coinOf = (attr) => {
    const o = attr instanceof Map ? Object.fromEntries(attr) : (attr ?? {});
    const cur = {};
    for (const [k, v] of Object.entries(o)) { const m = /currency\.(\w+)/.exec(k); if (m && S.CP[m[1]]) cur[m[1]] = Math.abs(Number(v) || 0); }
    return S.coinText(cur, "");
  };
  /** 0.13.2: the places a take-back is moving things from right now (their moves are not logged). */
  S.returning = new Set();
  /** Things kept for someone else go back to the stash; the player is told. */
  S.takeBack = async (from, rows, userId) => {
    const keys = S.docKeys(from);
    keys.forEach((k) => S.returning.add(k));
    try { await S.moveThings(from, S.stash(), rows.map((r) => ({ _id: r._id, quantity: r.quantity }))); S.tell(userId, "Taking.Held"); }
    catch (e) { console.error(`${ID} | a thing kept for someone else could not be taken back to the stash`, e); ui.notifications.warn(t("Held.Stuck", { what: rows.map((r) => r.name).join(", ") }), { permanent: true }); }
    finally { keys.forEach((k) => S.returning.delete(k)); }
  };
  /** Item Piles says when anything moves; the GM writes the moves that touch the stash (made here or in Item Piles' own windows). */
  function watchPiles() {
    const lines = (verb, who, deltas) => deltaLines(deltas).map((d) => ({ verb, who, ...d }));
    // 0.13.2: Item Piles' "take everything" (transferAllItems) is watched the same way: logged, and kept things go back.
    const onTransfer = (source, target, deltas, userId, interaction) => {
      if (!S.isLeadGM()) return;
      // 0.14.0: a move another module made for a hero says who asked; a quiet one is written by that module.
      const mark = S.markedBy(interaction);
      if (mark?.quiet) return;
      const by = mark?.by ? { by: mark.by } : {};
      // 0.13.1: a share-out's own moves are written by the share-out once it has gone through (share.js), not here,
      // so a share-out that is taken back leaves no lines behind.
      // 0.13.2: keyed on the exact token or actor, so a move from another token of the same creature is still logged.
      const keys = [...S.docKeys(source), ...S.docKeys(target)];
      if (keys.some((k) => S.sharing?.has(k) || S.returning.has(k))) return;
      // 0.13.2: a player who moved a thing kept for someone else straight through Item Piles (not through the stash's
      // window, whose moves the GM makes after checking) gets it taken back to the stash.
      if (isStash(source) && userId && !game.users.get(userId)?.isGM) {
        const hero = target?.actor ?? target, back = S.heldBreach(deltas, hero?.id);
        if (back.length) S.takeBack(target, back, userId);
        const out = new Set(back.map((b) => b._id));
        deltas = (deltas ?? []).filter((d) => !out.has(d?.item?._id));
      }
      if (isStash(target)) writeLog(lines("put", nameOf(source, userId), deltas).map((e) => ({ at: Date.now(), ...e, ...by })));
      else if (isStash(source)) writeLog(lines(isMerchant(target) ? "sold" : "took", nameOf(target, userId), deltas).map((e) => ({ at: Date.now(), ...e, ...by })));
    };
    Hooks.on("item-piles-transferItems", onTransfer);
    Hooks.on("item-piles-transferAllItems", onTransfer);
    // A purchase through a shop's window: the stash buying (0.5.0) or selling there.
    Hooks.on("item-piles-tradeItems", (seller, buyer, prices, _userId, interaction) => {
      if (!S.isLeadGM()) return;
      const mark = S.markedBy(interaction);
      if (mark?.quiet) return;
      const by = mark?.by ? { by: mark.by } : {};
      const got = (prices?.buyerReceive ?? []).filter((e) => e?.name && !e.isCurrency);
      if (isStash(buyer)) writeLog(got.map((e) => ({ at: Date.now(), verb: "bought", who: nameOf(seller), what: e.name, qty: Math.abs(Number(e.quantity) || 1), ...by })));
      else if (isStash(seller)) writeLog(got.map((e) => ({ at: Date.now(), verb: "sold", who: nameOf(buyer), what: e.name, qty: Math.abs(Number(e.quantity) || 1), ...by })));
    });
    Hooks.on("item-piles-addItems", (target, deltas, userId) => { if (S.isLeadGM() && isStash(target)) writeLog(lines("put", nameOf(null, userId), deltas).map((e) => ({ at: Date.now(), ...e }))); });
    Hooks.on("item-piles-removeItems", (target, deltas, userId) => { if (S.isLeadGM() && isStash(target)) writeLog(lines("took", nameOf(null, userId), deltas).map((e) => ({ at: Date.now(), ...e }))); });
    Hooks.on("item-piles-transferCurrencies", (source, target, _d, attr, userId) => {
      if (!S.isLeadGM()) return;
      const what = coinOf(attr);
      if (!what) return;
      if (isStash(target)) writeLog([{ at: Date.now(), verb: "coin-in", who: nameOf(source, userId), what }]);
      else if (isStash(source)) writeLog([{ at: Date.now(), verb: "coin-out", who: nameOf(target, userId), what }]);
    });
  }

  /* ---------------- 0.13.3: ask first, for moves made straight through Item Piles ---------------- */
  /**
   * Item Piles makes every move on the lead GM's client (its socket, through socketlib). The user id it hands its hooks is
   * written by the asking client, so a macro could name the GM's. Foundry's own sender id of each Item Piles request is
   * noted here as it arrives, before Item Piles reaches its "pre" hook, and the guard below reads it from there. A move
   * made on the GM's own screen has no request (it never crossed the socket): that is the GM's, and it goes through.
   */
  S.pileRequests = [];
  S.notePileRequest = (message, senderId) => {
    if (!senderId || !S.isLeadGM()) return;
    const req = S.pileRequestOf(message);
    if (!req) return;
    S.prunePileRequests(S.pileRequests); // 0.13.4: pruned on every push too, so busy Item Piles shops never grow the list
    S.pileRequests.push({ ...req, sender: String(senderId), at: Date.now() });
  };
  /** Does an Item Piles uuid stand for `doc` (the actor itself, its token, or the token's actor)? */
  const sameDoc = (uuid, doc) => {
    if (!uuid || !doc) return false;
    if (S.docKeys(doc).includes(uuid)) return true;
    try { const d = fromUuidSync(uuid); const a = d?.actor ?? d; return !!a && a.id === (doc.actor ?? doc).id; } catch { return false; }
  };
  /**
   * The player behind an Item Piles move on `src` (and `tgt`), by Foundry's sender id; null for a GM or the GM's own screen.
   * 0.13.5, fail safe: a request whose uuids do not match (another uuid form) but whose handler fits still counts, when it
   * came from a player. And when Party Stash can't vouch that it sees every request first (an Item Piles version it was
   * not checked with, or no catch-all socket listener), a move with no request at all is not taken for the GM's: it
   * returns UNKNOWN and the guard refuses it.
   */
  S.UNKNOWN = Object.freeze({ unknown: true });
  /** The stash's actor id and the ids of its tokens on every scene (read only when a request's uuids did not match). */
  const stashIds = (doc) => {
    const a = doc?.actor ?? doc; if (!a?.id) return [];
    const ids = new Set([a.id, doc?.id, doc?.token?.id].filter(Boolean));
    for (const sc of game.scenes ?? []) for (const tk of sc.tokens ?? []) if (tk.actorId === a.id) ids.add(tk.id);
    return [...ids];
  };
  const playerBehind = (src, tgt, kind) => {
    const fits = (r) => S.handlerFits(r, kind);
    // 0.13.6: the fallback still needs the request to name the stash (its actor's id or one of its tokens' ids, in any
    // uuid form), so a player's unrelated move (looting a corpse pile) is never blamed for a GM-side move out of the stash.
    const ids = stashIds(src);
    const req = S.takePileRequest(S.pileRequests, (r) => fits(r) && sameDoc(r.src, src) && (!tgt || !r.tgt || sameDoc(r.tgt, tgt)))
      ?? S.takePileRequest(S.pileRequests, (r) => fits(r) && !game.users.get(r.sender)?.isGM && S.namesAny(r, ids));
    if (!req) return S.pilesTrusted() ? null : S.UNKNOWN;
    const user = game.users.get(req.sender);
    if (!user) return S.UNKNOWN;
    return user.isGM ? null : user;
  };
  /**
   * 0.13.5: Party Stash vouches for the guard only on the Item Piles line it was checked with (S.PILES_TESTED) and when it
   * hears Item Piles' requests through the socket's catch-all listener, which runs before every module's own listener.
   */
  S.pileListen = null;
  S.pilesTrusted = () => S.pileListen === "any" && S.pilesTested(game.modules.get("item-piles")?.version, S.setting("pilesLine"));
  let toldUntested = false;
  /** A move the guard can't put a name to: refused, and the GM told once a session why. */
  const refuseUnknown = () => {
    if (!toldUntested) { toldUntested = true; ui.notifications?.warn?.(t("Taking.Untested", { v: game.modules.get("item-piles")?.version ?? "?" }), { permanent: true }); }
    return false;
  };
  // 0.13.4: an interaction id counts only if this GM client issued it (S.isOwnMove); a player can write any id they like.
  // S.sharing / S.returning are this client's own memory of a share-out or a put-back it is running.
  const ownMove = (src, tgt, interaction) => S.isOwnMove(interaction)
    || [...S.docKeys(src), ...S.docKeys(tgt)].some((k) => S.sharing?.has(k) || S.returning.has(k));
  /**
   * Refused before anything moves, then asked properly: the move goes to the same check and question a Take from the
   * stash's window gets (S.doMove: their own hero, nothing kept for someone else, the GM's yes when the table asks first).
   * Returns false for Item Piles (nothing moves), or undefined to let it go.
   */
  S.guardOut = (kind, source, sourceUpdates, target, targetUpdates, interaction) => {
    if (!S.isLeadGM() || !isStash(source) || ownMove(source, target, interaction)) return;
    const ask = S.setting("taking") === "ask";
    let items = [], amount = {};
    if (kind === "items") items = S.rowsFromDeltas(sourceUpdates?.itemDeltas);
    else if (kind === "coin") amount = S.coinFromPaths(targetUpdates?.attributeDeltas);
    else if (kind === "attrs") amount = S.coinFromPaths(targetUpdates, (target?.actor ?? target)?.system?.currency);
    // Taking freely, a player may move ordinary things and coin straight through Item Piles; only things kept for someone
    // else are stopped (0.13.2 moved those back after the fact).
    const hero = target?.actor ?? target, held = kind === "items" ? S.heldBreach(sourceUpdates?.itemDeltas, hero?.id).length : 0;
    if (!ask && !held) return;
    const user = playerBehind(source, target, kind);
    if (!user) return;
    if (user === S.UNKNOWN) return refuseUnknown();
    if (!hero || (!items.length && S.isNothing(S.cleanAmount(amount)))) { S.tell(user.id, "Taking.Direct"); return false; }
    // Taking freely, the move below says "kept for someone else" itself when nothing else is in it; with other things it
    // moves those and says Moved, so the kept one is named here.
    if (ask) S.tell(user.id, "Taking.Through");
    else if (held < items.length) S.tell(user.id, "Taking.Held");
    setTimeout(() => S.doMove?.({ type: "move", userId: user.id, from: S.stash().id, to: hero.id, items, amount }, { ask, via: "piles" })
      .catch((e) => console.error(`${ID} | a move asked through Item Piles`, e)), 0);
    return false;
  };
  /** With Ask the GM first, things or coin taken out of the stash without moving anywhere (removed, set) are refused for players. */
  S.guardChange = (target, interaction) => {
    if (!S.isLeadGM() || S.setting("taking") !== "ask" || !isStash(target) || ownMove(target, null, interaction)) return;
    const user = playerBehind(target, null, "change");
    if (!user) return;
    if (user === S.UNKNOWN) return refuseUnknown();
    S.tell(user.id, "Taking.Direct");
    return false;
  };
  function guardPiles() {
    // 0.13.5: heard through the socket's catch-all listener (socket.io calls those before any event listener), so the
    // request is noted before socketlib starts Item Piles' handler, whichever module registered first. A socket with no
    // catch-all falls back to an event listener, and the guard stops vouching (S.pilesTrusted).
    if (typeof game.socket.prependAny === "function") {
      game.socket.prependAny((event, m, sender) => { if (event === "module.item-piles") S.notePileRequest(m, sender); });
      S.pileListen = "any";
    } else {
      game.socket.on("module.item-piles", (m, sender) => S.notePileRequest(m, sender));
      S.pileListen = "on";
    }
    Hooks.on("item-piles-preTransferItems", (s, su, tg, tu, i) => S.guardOut("items", s, su, tg, tu, i));
    Hooks.on("item-piles-preTransferAllItems", (s, su, tg, tu) => S.guardOut("items", s, su, tg, tu));
    Hooks.on("item-piles-preTransferCurrencies", (s, su, tg, tu, i) => S.guardOut("coin", s, su, tg, tu, i));
    Hooks.on("item-piles-preTransferAllCurrencies", (s, su, tg, tu, i) => S.guardOut("coin", s, su, tg, tu, i));
    Hooks.on("item-piles-preTransferAttributes", (s, su, tg, tu, i) => S.guardOut("attrs", s, su, tg, tu, i));
    Hooks.on("item-piles-preTransferAllAttributes", (s, su, tg, tu, i) => S.guardOut("attrs", s, su, tg, tu, i));
    Hooks.on("item-piles-preRemoveItems", (tg, _u, _d, i) => S.guardChange(tg, i));
    Hooks.on("item-piles-preRemoveCurrencies", (tg, _u, _d, i) => S.guardChange(tg, i));
    Hooks.on("item-piles-preUpdateCurrencies", (tg, _a, _c, _u, i) => S.guardChange(tg, i));
    Hooks.on("item-piles-preSetAttributes", (tg, _a, i) => S.guardChange(tg, i));
    Hooks.on("item-piles-preRemoveAttributes", (tg, _a, i) => S.guardChange(tg, i));
  }
  S.guardPiles = () => guardPiles(); // for the tests (tests/piles-ask-first.test.mjs)

  /**
   * Waits while another module is asking the GM something at the end of a fight (Angel's Emporium's "Let the party
   * harvest?"), so the share-out offer comes after it rather than on top of it. Gives up after two minutes.
   */
  S.afterOtherAsks = async () => {
    const busy = () => [...foundry.applications.instances.values()].some((a) => a.rendered && (a.options?.classes ?? []).some((c) => /^gb-harvest/.test(c)));
    for (let i = 0; i < 240 && busy(); i++) await new Promise((r) => setTimeout(r, 500));
  };

  /* ---------------- Angel's Emporium: harvests, bounties, buying ---------------- */
  /**
   * Angel's Emporium is not changed (0.5.0): Party Stash meets it where it can.
   * Harvested parts carry Emporium's own mark (flags.grand-bazaar.harvest); when the setting says so, the lead GM moves
   * them from the hero who cut them into the stash as they arrive. A bounty's coin goes where Emporium's hook
   * grand-bazaar.bountyPayee says (Emporium 0.175.0 or later); the parts and the claim stay the hero's.
   */
  /** A part a hero cut, moved into the stash. 0.13.1: a part that cannot move says so (it stays with the hero). */
  S.harvestToStash = async (hero, item) => {
    const stash = S.stash();
    if (!stash || !hero?.items?.get(item?.id)) return false;
    try {
      await S.moveThings(hero, stash, [{ _id: item.id, quantity: S.qtyOf(item) }]);
      return true;
    } catch (e) {
      console.warn(`${ID} | a harvested part could not go to the stash`, e);
      ui.notifications.warn(t("HarvestFailed", { what: item.name, who: hero.name }));
      return false;
    }
  };
  S.checkEmporium = () => {
    const emp = game.modules.get("grand-bazaar");
    if (emp?.active && S.isLeadGM() && S.setting("bountyTo") === "stash" && emp.version && S.cmpVersion(emp.version, "0.175.0") < 0) ui.notifications?.warn?.(t("Bounty.OldEmporium", { v: emp.version }));
  };
  function watchEmporium() {
    if (!game.modules.get("grand-bazaar")?.active) return;
    Hooks.on("createItem", (item) => {
      if (!S.isLeadGM() || S.setting("harvestTo") !== "stash" || !item?.flags?.["grand-bazaar"]?.harvest) return;
      const hero = item.parent, stash = S.stash();
      if (!hero || !stash || !S.heroes().some((h) => h.id === hero.id)) return;
      setTimeout(() => S.harvestToStash(hero, item), 800);
    });
    // Bounties (0.7.0): Angel's Emporium 0.175.0 asks where a bounty's coin goes. Older Emporiums pay the hero.
    // 0.13.6: with bounty coin set to the stash on an older Emporium, the GM is told once a session that it goes to the hero.
    S.checkEmporium();
    Hooks.on("grand-bazaar.bountyPayee", (ask) => {
      const stash = S.stash();
      if (S.setting("bountyTo") === "stash" && stash && ask?.hero && S.heroes().some((h) => h.id === ask.hero.id)) ask.payTo = stash;
    });
    Hooks.on("grand-bazaar.bountyPaid", (info) => {
      if (info?.payTo?.id !== S.stash()?.id) return;
      S.log({ verb: "bounty", who: info.by ?? "", what: `${Math.round(Number(info.gp) || 0)} gp`, hero: info.hero?.name ?? "" });
    });
  }

  /** The fallen of a fight who carried gear or coin: its foes' tokens, down or marked defeated. */
  S.fallenOf = (combat) => {
    const heroIds = new Set(S.heroes().map((h) => h.id)), stashId = S.stash()?.id;
    return (combat?.combatants ?? []).map((c) => c.token).filter((td) => {
      const a = td?.actor;
      if (!a || heroIds.has(a.id) || a.id === stashId || a.hasPlayerOwner) return false;
      const down = (combat.combatants.find((c) => c.tokenId === td.id)?.defeated) || (Number(a.system?.attributes?.hp?.value) <= 0);
      return down && (a.items.some((i) => S.isLoot(i)) || S.toCp(a.system?.currency) > 0);
    });
  };
  /** Marshal 0.15.0 puts this fight's questions on its own card (the owner's pick A): then the spoils are a row there. */
  S.marshalHosts = (combat) => {
    try {
      const mod = game.modules.get("the-marshal");
      return !!(mod?.active && typeof mod.api?.hostsAfterFight === "function" && mod.api.hostsAfterFight(combat));
    } catch { return false; }
  };

  /* ---------------- the socket ---------------- */
  /** Players' requests reach the lead GM: log lines and claims on the loot being shared out. */
  /**
   * 0.12.0: the sender is Foundry's sender id (the listener's second argument), never a userId written in the message,
   * which a player could set to the GM's. The lead GM's own calls pass its own id (S.send).
   */
  async function onSocket(raw, senderId) {
    if (raw?.type === "tell") { if (raw.userId === game.user.id && game.users.get(senderId)?.isGM) ui.notifications.info(t(raw.key, raw.data)); return; }
    if (!raw || !S.isLeadGM()) return;
    const msg = S.fromSender(raw, senderId);
    if (!msg || !game.users.get(msg.userId)) return;
    // 0.13.0: a player's log lines are checked (known verbs, short, the GM's clock) and carry the sender's name
    if (msg.type === "log") { const u = game.users.get(msg.userId); const lines = S.cleanLog(msg.entries, { isGM: u.isGM, by: u.name }); if (lines.length) writeLog(lines); }
    else if (msg.type === "claims") await S.takeClaims?.(msg);
    else if (msg.type === "ask") await S.answerAsk?.(msg);
    // 0.10.0: a move from the counting table or Move between, made here with the GM's rights.
    else if (msg.type === "move") await S.doMove?.(msg);
    // 0.16.0: Buy with the stash's coin in a shop window, and Undo on its card (pay.js).
    else if (msg.type === "pay") await S.payBuy?.(msg);
    else if (msg.type === "payUndo") await S.payUndo?.(msg);
  }
  /** A word back to one player (the GM's answer to an ask). */
  S.tell = (userId, key, data) => {
    if (userId === game.user.id) return ui.notifications.info(t(key, data));
    game.socket.emit(SOCKET, { type: "tell", userId, key, data });
  };
  /** 0.13.2: with no GM logged in, nobody would answer: the player is told instead of hearing nothing. */
  S.send = (msg) => {
    if (S.isLeadGM()) return onSocket(msg, game.user.id);
    if (!game.users.activeGM) return void ui.notifications.warn(t("NoGM"));
    game.socket.emit(SOCKET, msg);
  };
  S.onSocket = onSocket; // for the tests (tests/sender.test.mjs)
  S.watchPiles = () => watchPiles(); // for the tests (tests/free-take-and-log.test.mjs)

  /* ---------------- windows ---------------- */
  S.rerender = () => { for (const app of [S.stashApp, S.shareApp, S.claimApp]) if (app?.rendered) app.render(); };
  S.openStash = async () => {
    const a = await S.ensureStash();
    if (!a) return;
    S.stashApp ??= new S.StashApp();
    S.stashApp.render({ force: true });
  };

  /* ---------------- Foundry's Configure Settings ---------------- */
  /**
   * 0.11.0: a setting whose explanation runs long shows one short line (PARTYSTASH.Short.<name>, from its hint key
   * PARTYSTASH.Set.<name>Hint) and keeps the whole explanation behind a ? that opens under it, as Bestiary does.
   * A setting with no short line is left as it is; a second render changes nothing.
   */
  S.helpHtml = (short, full) => `${S.esc(short)} <details class="ps-help"><summary title="${S.esc(t("Short.Help"))}" aria-label="${S.esc(t("Short.Help"))}">?</summary><span class="ps-help-full">${S.esc(full)}</span></details>`;
  S.shortenHints = (root) => {
    for (const [id, cfg] of game.settings.settings) {
      if (cfg.namespace !== ID || !cfg.config || typeof cfg.hint !== "string") continue;
      const shortKey = `PARTYSTASH.Short.${cfg.hint.replace(/^PARTYSTASH\.Set\./, "").replace(/Hint$/, "")}`;
      if (!game.i18n.has(shortKey)) continue;
      const hint = root.querySelector(`[name="${id}"]`)?.closest(".form-group")?.querySelector(".hint");
      if (!hint || hint.dataset.psShort) continue;
      hint.dataset.psShort = "1";
      hint.innerHTML = S.helpHtml(game.i18n.localize(shortKey), game.i18n.localize(cfg.hint));
    }
  };
  Hooks.on("renderSettingsConfig", (_app, html) => {
    const root = typeof html?.querySelector === "function" ? html : html?.[0];
    if (root) S.shortenHints(root);
  });

  Hooks.on("getSceneControlButtons", (controls) => {
    const group = controls.tokens;
    if (!group) return;
    const n = Object.keys(group.tools).length;
    group.tools[ID] = { name: ID, title: "PARTYSTASH.Button", icon: "fa-solid fa-sack", order: n + 1, button: true, visible: true, onChange: () => S.openStash() };
    if (game.user?.isGM) group.tools[`${ID}-share`] = { name: `${ID}-share`, title: "PARTYSTASH.ShareButton", icon: "fa-solid fa-coins", order: n + 2, button: true, visible: true, onChange: () => S.openShare?.() };
  });

  /** Party Stash's api for other modules (game.modules.get("party-stash").api), made on ready. */
  S.publicApi = () => ({ open: S.openStash, share: (tokens) => S.openShare?.(tokens), stash: S.stash, moves: (since = 0) => (S.logNow() ?? []).filter((e) => (e.at ?? 0) >= since),
    // 0.9.0: another module writes a line in the stash's log (Raiders Suite: a complication paid from the stash).
    // 0.14.0: with who asked (by, kept on the GM's own lines only: a player's are by their sender), a count and a price.
    log: (entry) => S.log({ verb: String(entry?.verb ?? "coin-out"), who: String(entry?.who ?? ""), what: String(entry?.what ?? ""),
      ...(entry?.by ? { by: String(entry.by).slice(0, 60) } : {}), ...(Number(entry?.qty) > 0 ? { qty: Math.floor(Number(entry.qty)) } : {}),
      ...(entry?.price ? { price: String(entry.price).slice(0, 40) } : {}) }),
    // 0.14.0: the party (its heroes' actors), and an interaction id for a move the GM's screen makes for a hero: Party
    // Stash's ask-first guard lets it through as its own, and its log says who asked (or leaves the log to the caller).
    heroes: () => S.heroes(),
    mark: (opts = {}) => (game.user?.isGM ? S.markFor(opts) : null),
    version: 4 });

  Hooks.once("ready", () => {
    if (!S.api()) ui.notifications.warn(t("NeedPiles"), { permanent: true });
    game.socket.on(SOCKET, onSocket);
    watchPiles();
    guardPiles();
    watchEmporium();
    const mod = game.modules.get(ID);
    // moves(since): the stash's log lines from a time on (each { at, session, verb, who, what, qty, unid }), for another module
    // (Lorekeeper's recap could read the night's big moves from here).
    if (mod) mod.api = S.publicApi();
    const touch = (doc) => { if (isStash(doc)) S.stashApp?.rendered && S.stashApp.render(); };
    Hooks.on("updateActor", (a) => touch(a));
    for (const h of ["createItem", "updateItem", "deleteItem"]) Hooks.on(h, (item) => touch(item.parent));
    // A new thing in the stash keeps when it came, so each reader sees what is new since they last looked.
    Hooks.on("createItem", (item) => { if (S.isLeadGM() && isStash(item.parent) && !item.getFlag(ID, "at")) item.setFlag(ID, "at", Date.now()); });
    S.onSplitChange?.();
    // Ownership follows the party: the Party folder, its actors, who plays them, who is assigned.
    S.syncOwnership();
    setTimeout(() => { S.fixPile(); S.fixArt(); }, 3000); // after Item Piles has its socket (it sets up on ready too)
    for (const h of ["createActor", "deleteActor", "updateUser", "createFolder", "updateFolder", "deleteFolder"]) Hooks.on(h, () => S.syncOwnership());
    Hooks.on("updateActor", (a, ch) => { if (!isStash(a) && (ch.folder !== undefined || ch.ownership !== undefined)) S.syncOwnership(); });
    // Double-clicking the stash's token opens Party Stash, never Item Piles' own window. Item Piles first asks how near the
    // player's token stands, so the stash pile reaches the whole scene (S.PILE.distance) and any token of theirs counts.
    Hooks.on("item-piles-preClickItemPile", (doc) => { if (isStash(doc)) { S.openStash(); return false; } });
    // The stash in the Actors list (or anything else asking Item Piles for its window) opens Party Stash too.
    Hooks.on("item-piles-preRenderInterface", (target) => { if (isStash(target)) { S.openStash(); return false; } });
    // When a fight ends, the GM is offered its share-out with the fallen already gathered.
    Hooks.on("deleteCombat", (combat) => {
      if (!S.isLeadGM() || !S.setting("afterFight")) return;
      // 0.8.0: with Marshal's one card on, the spoils are a row on its card instead (share.js, S.spoilsPart).
      if (S.marshalHosts(combat)) return;
      const fallen = S.fallenOf(combat);
      if (fallen.length) setTimeout(() => S.afterOtherAsks().then(() => S.offerShare?.(fallen)), 1500);
    });
    Hooks.on("marshal.afterFight", (ask) => { try { S.spoilsPart?.(ask); } catch (e) { console.warn(`${ID} | the spoils' row on Marshal's card`, e); } });
    Hooks.on("marshal.afterFightPress", (press) => { try { S.spoilsPress?.(press); } catch (e) { console.warn(`${ID} | the spoils' row`, e); } });
    // 0.9.0: shares kept for the away, at Lorekeeper's Begin tonight (the GM who opens it).
    Hooks.on("lorekeeper.beginTonight", (begin) => { try { S.beginRows?.(begin); } catch (e) { console.warn(`${ID} | Begin tonight`, e); } });
  });
})();

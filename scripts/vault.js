// Party Stash 0.15.0: the GM vault. Foundry sends every world setting to every player's browser, so the stash's log and
// the share-out name an unidentified thing only as players see it; the true name (and the share-out's rarity line) lives
// in the kit vault (kit-vault.js), read and written only by a GM's screen. Without a usable vault, nothing changes.
(() => {
  const S = globalThis.PartyStash;
  const ID = S.ID, KEY = "party-stash.truths";
  let truths = {};      // tid -> { name, sub }, shared by every write so no write drops another's
  let state = "off";    // "on" once the vault was read on a GM's screen
  let warned = false;
  const vault = () => (globalThis.KitVault?.usable?.() ? globalThis.KitVault : null);
  S.vaultState = () => state;

  const tell = (err) => {
    console.warn(`${ID} | the GM vault`, err);
    if (warned || !game.user?.isGM) return;
    warned = true;
    ui.notifications?.warn?.(S.t("Vault.Failed"), { permanent: true });
  };

  S.logNow = () => { const log = S.setting("log") ?? []; return game.user?.isGM ? S.showLogTruths(log, truths) : log; };
  S.splitNow = (s) => (game.user?.isGM ? S.showSplitTruths(s, truths) : s);

  /** The true names to the vault first; only once they are there does the setting get the players' copy. */
  const save = async (key, value, hide) => {
    const v = vault();
    if (state === "on" && v) {
      try {
        const safe = hide(value, truths);
        await v.write(KEY, { names: truths });
        return await game.settings.set(ID, key, safe);
      } catch (err) { state = "off"; tell(err); }
    }
    // No vault: as before 0.15.0, true names and all.
    return game.settings.set(ID, key, value);
  };
  S.putLog = (log) => save("log", log, S.hideLogTruths);
  S.putSplit = (s) => save("split", s, (x, names) => (x?.id ? S.hideSplitTruths(x, names) : x));

  /** A GM's screen reads the vault; the active GM moves true names still in the settings into it: the vault first, checked. */
  S.vaultBoot = async () => {
    const v = vault();
    if (!v) { state = "off"; if (S.isLeadGM() && S.hasLooseTruths(S.setting("log") ?? [], S.setting("split"))) tell(new Error("no vault: needs a GM with upload and browse rights")); return; }
    try {
      truths = (await v.read(KEY))?.names ?? {};
      if (S.isLeadGM()) {
        // Names no line or row uses any more are let go now and then.
        const keep = S.truthIds(S.setting("log") ?? [], S.setting("split")), stale = Object.keys(truths).filter((k) => !keep.has(k));
        if (stale.length >= 50) { for (const k of stale) delete truths[k]; await v.write(KEY, { names: truths }); }
      }
      state = "on";
      if (!S.isLeadGM()) return;
      let moved = false;
      const move = (key, loose, hide) => async () => {
        const fresh = S.setting(key);
        if (!loose(fresh)) return;
        const safe = hide(fresh, truths);
        await v.write(KEY, { names: truths });
        v.forget();
        const check = (await v.read(KEY))?.names ?? {};
        const ids = key === "log" ? S.truthIds(safe, null) : S.truthIds([], safe);
        if ([...ids].some((k) => check[k]?.name !== truths[k]?.name)) throw new Error("the vault did not keep the true names");
        await game.settings.set(ID, key, safe);
        moved = true;
      };
      await (S.logTurn ?? ((j) => j()))(move("log", (x) => S.hasLooseTruths(x ?? [], null), (x, n) => S.hideLogTruths(x ?? [], n)));
      await (S.splitTurn ?? ((j) => j()))(move("split", (x) => !!x?.id && S.hasLooseTruths([], x), (x, n) => S.hideSplitTruths(x, n)));
      if (moved) ui.notifications?.info?.(S.t("Vault.Moved"));
    } catch (err) { state = "off"; tell(err); }
  };

  /** Another GM wrote a name this screen does not have yet: read the vault again. */
  const otherSaved = async (key) => {
    if (!game.user?.isGM || state !== "on") return;
    const ids = key === "log" ? S.truthIds(S.setting("log") ?? [], null) : S.truthIds([], S.setting("split"));
    if (![...ids].some((k) => !truths[k])) return;
    globalThis.KitVault?.forget?.();
    const got = (await vault()?.read(KEY))?.names;
    if (got) { truths = { ...truths, ...got }; S.rerender?.(); }
  };

  Hooks.once("ready", () => { if (game.user?.isGM) S.vaultBoot().then(() => S.rerender?.()).catch(tell); });
  Hooks.on("updateSetting", (setting) => {
    if (setting?.key === `${ID}.log`) otherSaved("log").catch(tell);
    else if (setting?.key === `${ID}.split`) otherSaved("split").catch(tell);
  });
})();

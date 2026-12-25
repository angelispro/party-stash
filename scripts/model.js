// Party Stash: the pure half. Coin sums, how the stash groups its things, runes for the page rules, and how players'
// claims turn into picks. Nothing here touches Foundry; every script publishes only on globalThis.PartyStash.
(() => {
  const S = (globalThis.PartyStash ??= {});
  S.ID = "party-stash";

  /* ---------------- coin ---------------- */
  S.DENOMS = ["pp", "gp", "ep", "sp", "cp"];
  S.CP = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };
  /** Coppers in a dnd5e currency object ({ pp, gp, ep, sp, cp }); junk counts as 0. */
  S.toCp = (cur = {}) => S.DENOMS.reduce((n, d) => n + Math.max(0, Math.floor(Number(cur?.[d]) || 0)) * S.CP[d], 0);
  /** Coppers back to coin as people pay it: gold, silver, copper (never platinum or electrum, which nobody asks for). */
  S.fromCp = (cp = 0) => {
    let n = Math.max(0, Math.floor(Number(cp) || 0));
    const gp = Math.floor(n / 100); n -= gp * 100;
    const sp = Math.floor(n / 10); n -= sp * 10;
    return { pp: 0, gp, ep: 0, sp, cp: n };
  };
  /** "69 gp 4 sp"; "nothing" for none. Only the coins there are, biggest first. */
  S.coinText = (cur = {}, none = "nothing") => {
    const parts = S.DENOMS.filter((d) => (Number(cur?.[d]) || 0) > 0).map((d) => `${Math.floor(cur[d])} ${d}`);
    return parts.length ? parts.join(" ") : none;
  };
  /** Two currency objects added (or b taken from a, never below 0 a coin). */
  S.addCoin = (a = {}, b = {}, sign = 1) => Object.fromEntries(S.DENOMS.map((d) => [d, Math.max(0, (Math.floor(Number(a?.[d]) || 0)) + sign * (Math.floor(Number(b?.[d]) || 0)))]));

  /** The coin a share is rounded to (the owner's 2026-11-29 fix: copper shares were fiddly). */
  S.ROUND = { cp: 1, sp: 10, gp: 100 };
  /**
   * How a fight's coin goes round. `takes` is what the stash takes: "share" (one share, as if it were one more hero),
   * "tenth" (a tenth off the top) or "nothing". Every hero gets the same, rounded down to `round` ("cp", "sp" or "gp");
   * whatever will not split evenly goes to the stash. With no heroes it all goes to the stash. Returns coppers: { each, stash }.
   */
  S.splitCoin = (totalCp = 0, heroes = 0, takes = "share", round = "cp") => {
    const total = Math.max(0, Math.floor(Number(totalCp) || 0)), n = Math.max(0, Math.floor(Number(heroes) || 0));
    if (!n) return { each: 0, stash: total };
    const unit = S.ROUND[round] ?? 1;
    let each;
    if (takes === "nothing") each = total / n;
    else if (takes === "tenth") each = (total - Math.floor(total / 10)) / n;
    else each = total / (n + 1);
    each = Math.floor(each / unit) * unit;
    return { each, stash: total - each * n };
  };
  /**
   * The coin with some heroes away tonight. `keep` true: the away still count, and their shares go into the stash kept
   * for them (`owed` coppers each); false: only those here share. Returns { each, stash, owed }, where `stash` is all the
   * coin the stash takes in, the kept shares included.
   */
  S.splitWithAway = (totalCp = 0, here = 0, away = 0, takes = "share", round = "cp", keep = false) => {
    const total = Math.max(0, Math.floor(Number(totalCp) || 0));
    const a = keep ? Math.max(0, Math.floor(Number(away) || 0)) : 0, h = Math.max(0, Math.floor(Number(here) || 0));
    const r = S.splitCoin(total, h + a, takes, round);
    return { each: r.each, stash: total - r.each * h, owed: a ? r.each : 0 };
  };
  /** Column names: each hero's first name, unless two share it (then both keep their full names). */
  S.shortNames = (heroes = []) => {
    const first = (n) => String(n ?? "").trim().split(/\s+/)[0] || String(n ?? "");
    const count = new Map();
    for (const h of heroes ?? []) count.set(first(h.name), (count.get(first(h.name)) ?? 0) + 1);
    return Object.fromEntries((heroes ?? []).map((h) => [h.id, count.get(first(h.name)) > 1 ? h.name : first(h.name)]));
  };

  /* ---------------- things ---------------- */
  const LOOT_TYPES = new Set(["weapon", "equipment", "consumable", "loot", "tool", "container"]);
  /** A thing a fight can leave behind: gear, not a creature's claws, hide, spells or features. */
  S.isLoot = (item) => {
    if (!item || !LOOT_TYPES.has(item.type)) return false;
    const sub = item.system?.type?.value;
    if ((item.type === "weapon" || item.type === "equipment") && sub === "natural") return false;
    return true;
  };
  /** dnd5e keeps a magic thing's true name from players until it is identified. */
  S.isUnidentified = (item) => item?.system?.identified === false;
  /** The name a reader sees: the true one for the GM or once identified; else the unidentified name, else `fallback`. */
  S.shownName = (item, { isGM = false, fallback = "" } = {}) => {
    // dnd5e shows the unidentified name as `name` to everyone, the GM too; the true name stays in the source data.
    const truth = item?._source?.name ?? item?.name ?? "";
    if (isGM || !S.isUnidentified(item)) return truth;
    return String(item?.system?.unidentified?.name ?? "").trim() || fallback || truth;
  };
  /** The true name, even for a thing dnd5e is showing by its unidentified name. */
  S.trueName = (item) => item?._source?.name ?? item?.name ?? "";
  S.qtyOf = (item) => Math.max(1, Math.floor(Number(item?.system?.quantity) || 1));
  const ARMOUR = new Set(["light", "medium", "heavy", "shield"]);
  /** The ledger's groups, in page order. */
  S.GROUPS = ["arms", "draughts", "gear", "sell"];
  S.groupOf = (item) => {
    const sub = item?.system?.type?.value;
    if (item?.type === "weapon") return "arms";
    if (item?.type === "equipment" && ARMOUR.has(sub)) return "arms";
    if (item?.type === "consumable" && ["potion", "scroll", "poison"].includes(sub)) return "draughts";
    if (item?.type === "loot") return "sell";
    return "gear";
  };
  /** What a stack is worth in coppers (the item's price times its quantity), 0 when unpriced. */
  S.valueCp = (item) => {
    const p = item?.system?.price ?? {};
    const v = Number(p.value) || 0, per = S.CP[p.denomination] ?? 100;
    return Math.round(v * per * S.qtyOf(item));
  };
  /** A rounded value for the ledger: "110 gp", "5 sp", "" when nothing. */
  S.valueText = (cp) => {
    const n = Math.floor(Number(cp) || 0);
    if (n <= 0) return "";
    if (n >= 100) return `${Math.round(n / 100)} gp`;
    if (n >= 10) return `${Math.round(n / 10)} sp`;
    return `${n} cp`;
  };

  /* ---------------- time and the log ---------------- */
  const ORD = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth",
    "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth"];
  const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  const TENTH = ["", "", "twentieth", "thirtieth", "fortieth", "fiftieth", "sixtieth", "seventieth", "eightieth", "ninetieth"];
  /** 10 -> "tenth", 23 -> "twenty-third", the way Lorekeeper writes its sessions; 100 and up as "100th". */
  S.ordinal = (n) => {
    const k = Math.floor(Number(n) || 0);
    if (k < 1) return "";
    if (k < 20) return ORD[k];
    if (k < 100) return k % 10 ? `${TENS[Math.floor(k / 10)]}-${ORD[k % 10]}` : TENTH[k / 10];
    return `${k}th`;
  };
  /**
   * When a move was. With Lorekeeper's session numbers (`session` on the line, `current` now): this session is
   * "tonight", another is "the ninth session". Without them: "tonight" within twelve hours, "yesterday" within a day
   * and a half, else "22 Nov".
   */
  S.whenText = (at, now = Date.now(), { session = null, current = null } = {}) => {
    if (Number(session) > 0 && Number(current) > 0) return Number(session) === Number(current) ? "tonight" : `the ${S.ordinal(session)} session`;
    const t = Number(at) || 0, age = now - t;
    if (age < 12 * 3600e3) return "tonight";
    if (age < 36 * 3600e3) return "yesterday";
    const d = new Date(t);
    return `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;
  };
  /** What a log line names, for this reader: players see an unidentified thing by its unidentified name. */
  S.logWhat = (e, { isGM = false } = {}) => (!isGM && e?.unid ? e.unid : e?.what) ?? "";
  /** The newest log line that brought a thing of this name into the stash. */
  S.lastIn = (log = [], name = "") => [...(log ?? [])].reverse().find((e) => e && (e.verb === "put" || e.verb === "shared") && e.what === name) ?? null;
  /** Keep the log to its newest `max` lines. */
  S.trimLog = (log = [], max = 200) => (log ?? []).slice(-max);

  /**
   * The ledger page: the stash's things in groups. `items` are plain { id, name, img, type, system, flags }. `log` names
   * who brought each in; `seenAt` is when this reader last opened the stash (newer things are marked new); `heldFor`
   * maps an item id to the hero it is kept for. Returns [{ key, rows: [{ id, name, img, qty, value, by, when, isNew, held }] }]
   * with empty groups left out and each group in name order.
   */
  S.ledger = (items = [], { log = [], seenAt = 0, now = Date.now(), names = {}, isGM = false, current = null, unidName = "" } = {}) => {
    const groups = new Map(S.GROUPS.map((g) => [g, []]));
    for (const it of items ?? []) {
      if (!it || !LOOT_TYPES.has(it.type)) continue;
      // 0.15.0: a player's log names an unidentified thing by what they see, so that is what they look for.
      const came = S.lastIn(log, S.trueName(it)) ?? (!isGM && S.isUnidentified(it) ? S.lastIn((log ?? []).filter((e) => e?.unid), S.shownName(it, { fallback: unidName })) : null);
      const added = Math.max(Number(it.flags?.[S.ID]?.at) || 0, Number(came?.at) || 0);
      const heldFor = it.flags?.[S.ID]?.heldFor ?? null;
      groups.get(S.groupOf(it)).push({
        id: it.id, name: S.shownName(it, { isGM, fallback: unidName }), img: it.img, qty: S.qtyOf(it), value: S.isUnidentified(it) && !isGM ? "" : S.valueText(S.valueCp(it)),
        unid: S.isUnidentified(it),
        by: came?.who ?? "", how: came?.verb ?? "", when: came ? S.whenText(came.at, now, { session: came.session, current }) : "", isNew: !!added && added > seenAt,
        held: heldFor ? (names[heldFor] ?? "") : "", heldFor
      });
    }
    return S.GROUPS.map((key) => ({ key, rows: groups.get(key).sort((a, b) => a.name.localeCompare(b.name)) })).filter((g) => g.rows.length);
  };

  /* ---------------- runes ---------------- */
  const RUNE = { a: "ᚨ", b: "ᛒ", c: "ᚲ", d: "ᛞ", e: "ᛖ", f: "ᚠ", g: "ᚷ", h: "ᚺ", i: "ᛁ", j: "ᛃ", k: "ᚲ", l: "ᛚ", m: "ᛗ", n: "ᚾ", o: "ᛟ", p: "ᛈ", q: "ᚲ", r: "ᚱ", s: "ᛋ", t: "ᛏ", u: "ᚢ", v: "ᚢ", w: "ᚹ", x: "ᚲᛋ", y: "ᛁ", z: "ᛉ" };
  /** Latin letters to elder futhark the way the Bestiary's Hunters' Log writes them ("th" is thorn, a space is a dot). */
  S.runify = (text = "") => String(text).toLowerCase().replace(/th/g, "þ").split("").map((c) => (c === "þ" ? "ᚦ" : c === " " ? "᛫" : RUNE[c] ?? "")).join("").replace(/᛫+/g, "᛫").replace(/^᛫|᛫$/g, "");
  /** A page rule: the words three times over, dot-parted. */
  S.runeBand = (text) => { const r = S.runify(text); return [r, r, r].join(" ᛫ "); };

  /* ---------------- sharing out ---------------- */
  /**
   * A tick in the grid. A single thing goes to one place: pressing a hero gives it to them (pressing them again takes it
   * back). A stack is counted out: each press gives that hero one more until the stack is gone, then clears them.
   * `to` is an actor id or "stash". Returns the new picks object (never changes the one given).
   */
  S.togglePick = (picks = {}, to, qty = 1) => {
    const p = { ...(picks ?? {}) };
    if (qty <= 1) { const had = (p[to] ?? 0) > 0; for (const k of Object.keys(p)) delete p[k]; if (!had) p[to] = 1; return p; }
    const used = Object.values(p).reduce((n, v) => n + (Number(v) || 0), 0);
    if (used < qty) p[to] = (p[to] ?? 0) + 1; else delete p[to];
    return p;
  };
  /** How many of a stack are not yet given (they go to the stash). */
  S.leftOf = (picks = {}, qty = 1) => Math.max(0, qty - Object.values(picks ?? {}).reduce((n, v) => n + (Number(v) || 0), 0));

  /**
   * Players' claims turned into a suggestion, the way a table would settle it. `claims` maps a user id to
   * { kind: "need" | "want", actorId }. A stack: one each to those who need it, then to those who want it, while it lasts.
   * A single thing: one who needs it gets it; two or more who need it are a tie; with no need, one who wants it gets it and
   * two or more who want it are a tie. Returns { picks, tie: [actorId...] } (picks empty on a tie).
   */
  /**
   * 0.13.5: a player's claim marks, kept only for keys that are rows of this split and kinds need, want or pass (a missing
   * kind is pass). Notes are text, 140 characters at most. Returns [[key, { kind, note }]].
   */
  S.CLAIM_KINDS = new Set(["need", "want", "pass"]);
  S.cleanMarks = (marks, rows) => {
    const keys = new Set((rows ?? []).map((r) => r?.key).filter((k) => typeof k === "string" && k));
    if (!marks || typeof marks !== "object") return [];
    return Object.entries(marks).filter(([key]) => keys.has(key) && key !== "__proto__").flatMap(([key, m]) => {
      const kind = m?.kind == null || m.kind === "" ? "pass" : m.kind;
      return S.CLAIM_KINDS.has(kind) ? [[key, { kind, note: String(m?.note ?? "").slice(0, 140) }]] : [];
    });
  };
  S.suggest = (qty = 1, claims = {}) => {
    const list = Object.values(claims ?? {}).filter((c) => c?.actorId && (c.kind === "need" || c.kind === "want"));
    const need = list.filter((c) => c.kind === "need").map((c) => c.actorId), want = list.filter((c) => c.kind === "want").map((c) => c.actorId);
    if (qty > 1) {
      const picks = {}; let left = qty;
      for (const a of [...need, ...want]) { if (!left) break; if (!picks[a]) { picks[a] = 1; left--; } }
      return { picks, tie: [] };
    }
    const pool = need.length ? need : want;
    if (pool.length === 1) return { picks: { [pool[0]]: 1 }, tie: [] };
    if (pool.length > 1) return { picks: {}, tie: [...new Set(pool)] };
    return { picks: {}, tie: [] };
  };
  /** A roll-off: the highest total wins; a shared top is still a tie (returns the tied ids). */
  S.rollWinner = (rolls = []) => {
    const top = Math.max(...rolls.map((r) => r.total));
    const best = rolls.filter((r) => r.total === top).map((r) => r.actorId);
    return best.length === 1 ? { winner: best[0], tie: [] } : { winner: null, tie: best };
  };

  /**
   * The moves that share a fight out. `rows` are [{ key, qty, picks }]; whatever a row leaves ungiven goes to the stash.
   * Returns [{ key, to, qty }] with `to` an actor id or "stash", no zero moves.
   */
  S.planShare = (rows = []) => {
    const moves = [];
    for (const r of rows ?? []) {
      const qty = Math.max(1, Math.floor(Number(r.qty) || 1));
      let given = 0;
      for (const [to, n0] of Object.entries(r.picks ?? {})) {
        const n = Math.min(Math.max(0, Math.floor(Number(n0) || 0)), qty - given);
        if (n > 0) { moves.push({ key: r.key, to, qty: n }); given += n; }
      }
      if (qty - given > 0) moves.push({ key: r.key, to: "stash", qty: qty - given });
    }
    return moves;
  };

  /**
   * Who the party is (0.3.1: the table's Erling and Halvard had no assigned character, so assigned-only left them out).
   * As Angel's Emporium and Ancestral Weapons read it: every actor in an Actor folder named "Party" (or below it), plus
   * each player's assigned character; failing both, every character a player owns. `actors` are
   * { id, type, inParty, owners: [userId], stash }; `users` are { id, isGM, characterId }. Returns actor ids in order.
   */
  S.partyFrom = ({ actors = [], users = [] } = {}) => {
    const ok = (a) => a && !a.stash && a.type !== "group";
    const ids = [];
    const add = (id) => { if (id && !ids.includes(id)) ids.push(id); };
    for (const a of actors) if (ok(a) && a.inParty) add(a.id);
    const byId = new Map(actors.map((a) => [a.id, a]));
    // A player who already plays someone in the folder keeps that one: an assigned copy elsewhere (found on the table:
    // a second "Corvin") is not a second hero.
    const playing = new Set(ids.flatMap((id) => byId.get(id)?.owners ?? []));
    for (const u of users) if (!u.isGM && !playing.has(u.id) && ok(byId.get(u.characterId))) add(u.characterId);
    if (ids.length) return ids;
    for (const a of actors) if (ok(a) && a.type === "character" && (a.owners ?? []).length) add(a.id);
    return ids;
  };
  /**
   * Who may see the stash (0.4.0, the owner's pick: Observer, kept in step with the party). Every player of a party hero
   * sees it; nobody else does by default; a GM's own entry is kept. Returns the whole ownership object.
   */
  S.ownershipFor = ({ current = {}, players = [], gms = [], none = 0, observer = 2 } = {}) => {
    const out = { default: none };
    for (const id of gms) if (current?.[id] !== undefined) out[id] = current[id];
    for (const id of players) out[id] = observer;
    return out;
  };
  /** Whether two ownership objects say the same thing (key order aside). */
  S.sameOwnership = (a = {}, b = {}) => {
    const ka = Object.keys(a ?? {}).sort(), kb = Object.keys(b ?? {}).sort();
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && Number(a[k]) === Number(b[k]));
  };
  /** Whether a folder (or one above it) has this name, as Ancestral Weapons reads it. `folder` has { name, folder }. */
  S.inFolderNamed = (folder, name = "Party") => {
    const want = String(name).trim().toLowerCase();
    for (let f = folder, d = 0; f && d < 10; f = f.folder, d++) if (String(f.name ?? "").trim().toLowerCase() === want) return true;
    return false;
  };
  /** Away tonight: a hero some player plays, none of whom is logged in. `owners` are { active } users. */
  S.isAway = (owners = []) => owners.length > 0 && !owners.some((u) => u.active);

  /** The stash's painted token (0.6.0, the owner's pick A, the sea chest): Strahd's in black wood and wax, else Raiders' oak. */
  S.tokenArt = (look = "plain") => `modules/${S.ID}/assets/tokens/chest-${look === "gothic" ? "strahd" : "raiders"}.webp`;
  /** Art this module put on the stash before (Foundry's chest, or a chest for another look): safe to replace. */
  S.isOurArt = (src = "") => !src || src === "icons/svg/chest.svg" || src.startsWith(`modules/${S.ID}/assets/tokens/`);

  /**
   * Which campaign book to wear, as Bestiary and Table Dock read it. The GM's pick wins; then Lorekeeper's own book
   * (`lkTheme`: norse, gothic, ...); then the Raiders modules (the Hunters' Log) or a Strahd world (the Ledger of the
   * Mists: Relics of Barovia on, or the Consecration Forge it took in, or a world named for Strahd, Barovia or Ravenloft); else the plain book.
   */
  S.campaignLook = ({ setting = "auto", modules = [], world = "", lkTheme = null } = {}) => {
    if (["norse", "gothic", "plain"].includes(setting)) return setting;
    if (lkTheme === "norse" || lkTheme === "gothic") return lkTheme;
    const on = new Set(modules);
    if (on.has("rotss-suite") || on.has("raiders-campaign-journals")) return "norse";
    if (on.has("relics-of-barovia") || on.has("consecration-forge") || /strahd|barovia|ravenloft/i.test(String(world))) return "gothic";
    return "plain";
  };

  // ---- 0.10.0: counting coin (the owner's picks A and B) ----
  /** An amount as whole coins of each kind, nothing negative or broken. Pure. */
  S.cleanAmount = (a = {}) => Object.fromEntries(S.DENOMS.map((d) => [d, Math.max(0, Math.floor(Number(a?.[d]) || 0))]));
  /**
   * Pay `amount` (coins of each kind) out of `purse`, making change from the payer's own coins (pure): the coins asked
   * for are taken where the purse has them; what is still owed comes from the smaller coins first, and then one bigger
   * coin is broken and its change (gold, silver, copper) put back. The payee gets exactly the coins asked for.
   * @returns {null | { purse, broke }} null when the purse cannot cover the amount; `broke` names a coin broken for change
   */
  S.payFrom = (purse = {}, amount = {}) => {
    const want = S.cleanAmount(amount), p = S.cleanAmount(purse);
    let owe = S.toCp(want);
    if (!owe) return { purse: p, broke: null };
    if (S.toCp(p) < owe) return null;
    for (const d of S.DENOMS) { const take = Math.min(p[d], want[d]); p[d] -= take; owe -= take * S.CP[d]; }
    for (const d of [...S.DENOMS].reverse()) {
      if (!owe) break;
      const n = Math.min(p[d], Math.floor(owe / S.CP[d]));
      p[d] -= n; owe -= n * S.CP[d];
    }
    let broke = null;
    if (owe > 0) {
      const d = [...S.DENOMS].reverse().find((x) => p[x] > 0 && S.CP[x] > owe);
      if (!d) return null;
      p[d] -= 1; broke = d;
      let change = S.CP[d] - owe; owe = 0;
      for (const c of ["gp", "sp", "cp"]) { if (S.CP[c] >= S.CP[d]) continue; const n = Math.floor(change / S.CP[c]); p[c] += n; change -= n * S.CP[c]; }
    }
    return { purse: p, broke };
  };
  /** Both purses after `amount` moves from `from` to `to` (pure); null when `from` cannot cover it. */
  S.coinMove = (from = {}, to = {}, amount = {}) => {
    const paid = S.payFrom(from, amount);
    return paid ? { from: paid.purse, to: S.addCoin(to, S.cleanAmount(amount)), broke: paid.broke } : null;
  };
  /** Quick amounts for the counting (pure): all of a purse, half of it (in gold, silver, copper), or one hero's even share. */
  S.amountAll = (purse = {}) => S.cleanAmount(purse);
  S.amountHalf = (purse = {}) => S.fromCp(Math.floor(S.toCp(purse) / 2));
  S.amountShare = (purse = {}, heroes = 1) => S.fromCp(Math.floor(S.toCp(purse) / Math.max(1, Math.floor(Number(heroes) || 1))));
  /** Whether an amount is nothing. Pure. */
  S.isNothing = (a = {}) => S.toCp(a) === 0;
  /**
   * The receipt line a move shows before it is made (pure): what goes to whom, and what each side will hold after.
   * "To Erling Luta: 2 Bloodstones and 20 gp. Erling Luta will hold 53 gp; the stash 123 gp 7 sp 5 cp."
   * `things` are names already counted ("2 Bloodstones"); `fromName`/`toName` as shown; `after` the purses after.
   */
  S.receipt = ({ toName = "", fromName = "", things = [], amount = {}, after = null, none = "nothing" } = {}) => {
    const parts = [...things];
    if (!S.isNothing(amount)) parts.push(S.coinText(S.cleanAmount(amount)));
    if (!parts.length) return "";
    const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
    const cap = (w) => String(w).charAt(0).toUpperCase() + String(w).slice(1);
    const hold = after ? ` ${cap(toName)} will hold ${S.coinText(after.to, none)}; ${fromName} ${S.coinText(after.from, none)}.` : "";
    return `To ${toName}: ${list}.${hold}`;
  };
  /** What a move asked for, short: "2 Hempen Ropes and 10 gp" (pure). */
  S.asked = (things = [], amount = {}) => {
    const parts = [...things];
    if (!S.isNothing(amount)) parts.push(S.coinText(S.cleanAmount(amount)));
    return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
  };
  /** "Bloodstones", "Potions of Healing", "Wolves": a thing's name for more than one (pure). */
  const PLURAL = { wolf: "wolves", knife: "knives", leaf: "leaves", tooth: "teeth", foot: "feet", man: "men", staff: "staves", thief: "thieves", fish: "fish", sheep: "sheep", ammunition: "ammunition", armor: "armor", armour: "armour" };
  S.pluralName = (name = "") => {
    const n = String(name).trim();
    const of = n.match(/^(\S+)( of .+)$/i);
    if (of) return `${S.pluralName(of[1])}${of[2]}`;
    const m = n.match(/^(.*?)(\S+)$/); if (!m) return n;
    const [, head, last] = m, low = last.toLowerCase();
    if (/s$/i.test(last) && !/ss$/i.test(last)) return n;
    const keep = (w) => (last[0] === last[0].toUpperCase() ? w[0].toUpperCase() + w.slice(1) : w);
    if (PLURAL[low]) return head + keep(PLURAL[low]);
    if (/(s|x|z|ch|sh)$/i.test(last)) return `${head}${last}es`;
    if (/[^aeiou]y$/i.test(last)) return `${head}${last.slice(0, -1)}ies`;
    return `${head}${last}s`;
  };
  S.countedName = (n, name) => (n > 1 ? `${n} ${S.pluralName(name)}` : name);

  /* ---------------- 0.12.0: who may do what ---------------- */
  /**
   * A socket message as the lead GM acts on it: its userId is Foundry's sender id (the listener's second argument),
   * whatever the message itself says. Null with no sender, so nothing falls back to the GM's own rights.
   */
  S.fromSender = (msg, senderId) => (msg && typeof msg === "object" && senderId ? { ...msg, userId: String(senderId) } : null);
  /**
   * The rules of one move (pure). A player may move only between the stash and a hero they own, never a thing kept for
   * someone else; each count is a whole number from 1 to what is there; taking from the stash asks the GM first when the
   * table asks first. `rows` are { ref, qty, have, heldFor } (have null: the thing is gone). Returns
   * { refused: true } or { items: [{ ref, qty }], ask }.
   */
  S.moveRules = ({ isGM = false, fromStash = false, toStash = false, ownsHero = false, toId = "", taking = "free", rows = [] } = {}) => {
    if (!isGM && (!(fromStash || toStash) || !ownsHero)) return { refused: true };
    const items = (rows ?? []).filter((r) => r && r.have != null)
      .filter((r) => isGM || !fromStash || !r.heldFor || r.heldFor === toId)
      .map((r) => ({ ref: r.ref, qty: Math.min(Math.max(1, Math.floor(Number(r.qty) || 1)), Math.max(1, Math.floor(Number(r.have) || 1))) }));
    return { items, ask: !isGM && fromStash && taking === "ask" };
  };
  /**
   * Two writes that must both happen (coin out of one purse, into another). When the second fails the first is undone,
   * so no coin goes missing; the error still reaches the caller.
   */
  S.bothOrNeither = async (first, second, undo) => {
    await first();
    try { await second(); } catch (e) {
      try { await undo(); } catch (e2) { console.error("party-stash | undoing a half-made coin move failed", e2); }
      throw e;
    }
  };

  /* ---------------- 0.14.1: coin written as a change, not as a whole purse ---------------- */
  /** What a purse gained or lost in each coin, from `before` to `after` (pure; a loss is negative). */
  S.coinDelta = (before = {}, after = {}) => Object.fromEntries(S.DENOMS.map((d) => [d, (Math.floor(Number(after?.[d]) || 0)) - (Math.floor(Number(before?.[d]) || 0))]));
  /**
   * A purse with a change put on it (pure; `sign` -1 takes the change back). When a coin would go below 0 (it was spent
   * in the meantime), the same worth is put on or taken off with change made, as a move does. Null when it cannot be paid.
   */
  S.applyDelta = (cur = {}, delta = {}, sign = 1) => {
    const next = Object.fromEntries(S.DENOMS.map((d) => [d, (Math.floor(Number(cur?.[d]) || 0)) + sign * (Math.floor(Number(delta?.[d]) || 0))]));
    if (S.DENOMS.every((d) => next[d] >= 0)) return next;
    const net = sign * S.DENOMS.reduce((n, d) => n + (Math.floor(Number(delta?.[d]) || 0)) * S.CP[d], 0);
    if (net >= 0) return S.addCoin(cur, S.fromCp(net));
    return S.payFrom(cur, S.fromCp(-net))?.purse ?? null;
  };
  /**
   * Put a change on an actor's purse, read right before the write, so coin that arrived or left in between (an Item Piles
   * transfer, a sheet edit, a shop sale) is kept. Throws when the purse cannot cover it.
   */
  S.writeDelta = async (actor, delta, sign = 1) => {
    const cur = actor?.system?.currency ?? {};
    const next = S.applyDelta(cur, delta, sign);
    if (!next) throw new Error("the purse no longer holds enough coin");
    return actor.update({ "system.currency": { ...cur, ...next } });
  };

  /* ---------------- 0.13.0: the A+ pass ---------------- */
  /**
   * A mixed move (things and coin) goes coin first, then the things. The coin is one both-or-neither step; when the
   * things then fail, the coin is put back, so a refused or failed move never leaves half of it made. `coin`, `things`
   * and `undoCoin` are async steps (coin or things may be null). The error still reaches the caller.
   */
  S.coinThenThings = async ({ coin = null, things = null, undoCoin = null } = {}) => {
    if (coin) await coin();
    if (!things) return;
    try { await things(); } catch (e) {
      if (coin && undoCoin) { try { await undoCoin(); } catch (e2) { console.error("party-stash | putting the coin back failed", e2); } }
      throw e;
    }
  };
  /**
   * 0.13.2: every uuid that names one place things move from or to: the document itself and, for a token, its actor (and
   * for a token's actor, its token). Two tokens of the same creature have different keys; their base actor id is the same.
   */
  /** The lang key for a log line: its verb, or "put" for an unknown one; a share-out with no place says "From a fight". */
  S.logKey = (e, theFight = "The fight") => {
    const verb = S.LOG_VERBS.includes(e?.verb) ? e.verb : "put";
    return verb === "shared" && (!e.who || e.who === theFight) ? "sharedAny" : verb;
  };
  /* ---------------- 0.13.3: moves made straight through Item Piles ---------------- */
  /**
   * Party Stash's own Item Piles moves carry an interaction id starting with this. 0.13.4: the prefix alone proves nothing
   * (Item Piles takes the interaction id from the asking client, so a player can write one). Only an id the GM's own client
   * issued, kept here in memory and never sent anywhere, lets a move by the ask-first guard, and only once.
   */
  S.OWN_MOVE = "party-stash-";
  S.ownMoves = new Map(); // id -> when issued (this client only)
  S.OWN_TTL = 120e3;
  /** A fresh interaction id for one of Party Stash's own moves; remembered only on a GM's client. */
  S.markOwnMove = (now = Date.now()) => {
    const id = `${S.OWN_MOVE}${now.toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    if (game.user?.isGM) S.ownMoves.set(id, now);
    return id;
  };
  /**
   * 0.14.0: another module's move made on this GM's screen for a hero (Angel's Emporium buying or selling for the party
   * at its counter): an own-move id, as above, that also says who asked for it and whether Party Stash should leave the
   * log to that module (quiet), which writes one line for the lot. Kept on the GM's client only, like the id itself.
   */
  S.byMarks = new Map(); // id -> { by, quiet, at }
  S.markFor = ({ by = "", quiet = false } = {}, now = Date.now()) => {
    const id = S.markOwnMove(now);
    if (game.user?.isGM) S.byMarks.set(id, { by: String(by ?? "").replace(/\s+/g, " ").trim().slice(0, 60), quiet: !!quiet, at: now });
    return id;
  };
  /** Who a marked move was for, and whether it is quiet; null for any other move. Reading it does not spend it. */
  S.markedBy = (interaction, now = Date.now()) => {
    for (const [id, m] of S.byMarks) if (now - m.at > S.OWN_TTL) S.byMarks.delete(id);
    return typeof interaction === "string" ? (S.byMarks.get(interaction) ?? null) : null;
  };
  /** Was this interaction id issued here, by this GM's client (and not used yet)? Using it spends it. */
  S.isOwnMove = (interaction, now = Date.now()) => {
    for (const [id, at] of S.ownMoves) if (now - at > S.OWN_TTL) S.ownMoves.delete(id);
    return typeof interaction === "string" && S.ownMoves.delete(interaction);
  };
  /**
   * An Item Piles request seen on Foundry's socket (socketlib's message: { handlerName, args, ... }), as { src, tgt }: the
   * uuids its first two arguments name (tgt is null for a request on one actor, like removing things). null otherwise.
   */
  S.pileRequestOf = (message) => {
    const a = message?.args;
    if (!Array.isArray(a) || typeof a[0] !== "string" || !a[0]) return null;
    return { src: a[0], tgt: typeof a[1] === "string" && a[1] ? a[1] : null, handler: String(message.handlerName ?? "") };
  };
  /**
   * The oldest request in `list` that `match` accepts, taken out of the list (null when none). Requests older than `ttl`
   * are dropped on the way, so a request that never reached its hook cannot be matched later.
   */
  S.PILE_TTL = 10e3; // 0.13.4: Item Piles reaches its pre hook milliseconds after the request; 10 s is room enough
  S.prunePileRequests = (list, { now = Date.now(), ttl = S.PILE_TTL } = {}) => {
    for (let i = list.length - 1; i >= 0; i--) if (now - (Number(list[i].at) || 0) > ttl) list.splice(i, 1);
    return list;
  };
  /** 0.13.4: the Item Piles socket handlers that can stand behind each guarded move (an empty name is not ruled out). */
  S.PILE_HANDLERS = {
    items: /^transfer(All)?Items$/, coin: /^transfer(All)?Currencies$/, attrs: /^transfer(All)?Attributes$/,
    change: /^(remove(Items|Currencies|Attributes)|updateCurrencies|setAttributes)$/
  };
  /**
   * 0.13.5: the Item Piles line Party Stash was checked with: its socket handler names (S.PILE_HANDLERS), the pre hooks it
   * guards, and that each handler awaits before its pre hook. Checked on 3.2.32. Another line still works, but the guard
   * no longer takes a move with no request for the GM's own (it refuses it, and the GM is told once a session).
   */
  S.PILES_TESTED = { from: "3.2.0", below: "3.3.0" };
  const verParts = (v) => String(v ?? "").split(/[.-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
  S.cmpVersion = (a, b) => { const x = verParts(a), y = verParts(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; };
  S.pilesTested = (v, trusted = "") => {
    if (!v || !/^\d/.test(String(v))) return false;
    if (S.cmpVersion(v, S.PILES_TESTED.from) >= 0 && S.cmpVersion(v, S.PILES_TESTED.below) < 0) return true;
    // 0.13.6: a line the GM checked themselves (the setting "Item Piles line you checked", e.g. 3.3) counts too
    const line = String(trusted ?? "").trim().match(/^(\d+)\.(\d+)$/);
    return !!line && verParts(v)[0] === Number(line[1]) && verParts(v)[1] === Number(line[2]);
  };
  S.handlerFits = (req, kind) => !req?.handler || !S.PILE_HANDLERS[kind] || S.PILE_HANDLERS[kind].test(req.handler);
  S.takePileRequest = (list, match, { now = Date.now(), ttl = S.PILE_TTL } = {}) => {
    S.prunePileRequests(list, { now, ttl });
    const i = list.findIndex((r) => { try { return !!match(r); } catch { return false; } });
    return i < 0 ? null : list.splice(i, 1)[0];
  };
  /** The coin in an Item Piles delta or update object ({ "system.currency.gp": 5 }), as { gp: 5 }; only positive whole coins. */
  S.coinFromPaths = (obj, base = null) => {
    const out = {};
    for (const [k, v] of Object.entries(obj ?? {})) {
      const m = /^system\.currency\.(\w+)$/.exec(k);
      if (!m || !S.CP?.[m[1]]) continue;
      const n = Math.floor((Number(v) || 0) - (base ? Number(base[m[1]]) || 0 : 0));
      if (n > 0) out[m[1]] = n;
    }
    return out;
  };
  /** The things in Item Piles' item deltas ([{ item, quantity }]), as move rows [{ id, qty }]. */
  S.rowsFromDeltas = (deltas) => (Array.isArray(deltas) ? deltas : []).map((d) => ({ id: d?.item?._id ?? d?.item?.id, qty: Math.abs(Number(d?.quantity) || 0) })).filter((r) => r.id && r.qty);
  /** 0.13.6: does an Item Piles request name one of these document ids anywhere in its source or target uuid? */
  S.namesAny = (req, ids) => {
    const said = [req?.src, req?.tgt].filter((u) => typeof u === "string").join(" ");
    return (ids ?? []).some((id) => typeof id === "string" && id && new RegExp(`(^|[.\\s])${id.replace(/[^\w-]/g, "")}($|[.\\s])`).test(said));
  };
  S.docKeys = (doc) => [doc?.uuid, doc?.actor?.uuid, doc?.token?.uuid].filter((k) => typeof k === "string" && k);
  /**
   * 0.13.2: things Item Piles moved out of the stash that are kept for someone other than the hero who got them. deltas:
   * Item Piles' list of what landed ([{ item: { _id, name, flags }, quantity }]); toId: the hero's actor id. Returns
   * [{ _id, quantity, name }] to move back.
   */
  S.heldBreach = (deltas, toId) => (Array.isArray(deltas) ? deltas : []).map((d) => {
    const held = d?.item?.flags?.["party-stash"]?.heldFor, qty = Math.abs(Number(d?.quantity) || 0);
    return held && held !== toId && d.item._id && qty ? { _id: d.item._id, quantity: qty, name: d.item.name ?? "" } : null;
  }).filter(Boolean);
  /** One at a time: each job waits for the one before it (moves, payouts and the share-out's coin never interleave). */
  S.oneAtATime = () => {
    let last = Promise.resolve();
    return (job) => { const run = last.then(job); last = run.catch(() => {}); return run; };
  };
  /** One press at a time: a second press with the same key while the first runs does nothing (returns undefined). */
  S.busyGuard = () => {
    const running = new Set();
    return async (key, job) => {
      if (running.has(key)) return undefined;
      running.add(key);
      try { return await job(); } finally { running.delete(key); }
    };
  };
  /**
   * Steps that must all happen ({ run, undo }, async): they run in order; if one fails, the ones already made are undone
   * newest first, and the error reaches the caller (the share-out's coin, 0.13.0).
   */
  S.allOrNothing = async (steps = []) => {
    const done = [];
    try { for (const st of steps) { await st.run(); done.push(st); } } catch (e) {
      for (const st of done.reverse()) { try { await st.undo(); } catch (e2) { console.error("party-stash | putting a purse back failed", e2); } }
      throw e;
    }
  };
  /* ---------------- 0.13.1: the A+ round 2 ---------------- */
  /**
   * The share-out's moves still to make: S.planShare(rows) less `done` ([{ key, to, qty }], the moves a stopped share-out
   * made and could not take back), so a second press never gives the same thing twice.
   */
  S.planLeft = (rows = [], done = []) => {
    const made = new Map();
    for (const d of done ?? []) { const k = `${d?.key}|${d?.to}`; made.set(k, (made.get(k) ?? 0) + Math.max(0, Math.floor(Number(d?.qty) || 0))); }
    const out = [];
    for (const m of S.planShare(rows)) {
      const k = `${m.key}|${m.to}`, already = Math.min(made.get(k) ?? 0, m.qty);
      if (already) made.set(k, made.get(k) - already);
      if (m.qty - already > 0) out.push({ ...m, qty: m.qty - already });
    }
    return out;
  };
  /**
   * Run `job(entry)` for each entry in order. If one fails, the ones already made are taken back newest first with
   * `undo(entry, result)`. Never throws: returns { ok, error, done: [{ entry, result }], kept: [entry] }, where `kept` are
   * the made ones that could not be taken back (still moved).
   */
  S.allOrUndo = async (list = [], job, undo) => {
    const done = [];
    try { for (const entry of list) done.push({ entry, result: await job(entry) }); } catch (error) {
      return { ok: false, error, done: [], kept: await S.undoAll(done, undo) };
    }
    return { ok: true, error: null, done, kept: [] };
  };
  /** Take back made steps ([{ entry, result }]) newest first; returns the entries that could not be taken back. */
  S.undoAll = async (done = [], undo) => {
    const kept = [];
    for (const d of [...done].reverse()) {
      try { await undo(d.entry, d.result); } catch (e) { console.error("party-stash | taking back a share-out move failed", e); kept.unshift(d.entry); }
    }
    return kept;
  };
  /** One promise for a job while it runs: a second call meanwhile gets the same promise (the stash is made once). */
  S.single = (job) => {
    let pending = null;
    return (...a) => (pending ??= Promise.resolve().then(() => job(...a)).finally(() => { pending = null; }));
  };

  /** The words a stash log line may say (lang PARTYSTASH.Log.<verb>). */
  // 0.14.0: boughtFor / boughtWith / soldFor, a hero buying or selling for the party at an Angel's Emporium counter.
  // 0.16.0: boughtUndone, a purchase paid from the stash and undone from its chat card.
  S.LOG_VERBS = ["put", "took", "shared", "coin-in", "coin-out", "sold", "bought", "bounty", "gave", "boughtFor", "boughtWith", "soldFor", "boughtUndone"];
  /**
   * Log lines a player's client sends (another module's api.log on a player's screen, a bounty paid there), as the GM
   * writes them: a known verb only, at most five lines, short text, a whole count, the GM's own clock, and `by`, the
   * sender's name, so a line can never pass for the GM's or for someone else's. The GM's own lines pass as they are.
   */
  S.cleanLog = (entries, { isGM = false, by = "", now = Date.now() } = {}) => {
    const list = Array.isArray(entries) ? entries : [];
    if (isGM) return list.filter((e) => e && S.LOG_VERBS.includes(e.verb));
    const cut = (v, n = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
    return list.filter((e) => e && typeof e === "object" && S.LOG_VERBS.includes(e.verb)).slice(0, 5).map((e) => {
      const out = { at: now, verb: e.verb, who: cut(e.who, 60), what: cut(e.what), by: cut(by, 60) };
      const qty = Math.floor(Number(e.qty) || 0);
      if (qty > 0) out.qty = Math.min(qty, 9999);
      if (e.unid) out.unid = cut(e.unid, 60);
      if (e.hero) out.hero = cut(e.hero, 60);
      if (e.price) out.price = cut(e.price, 40);
      return out;
    });
  };

  /* ---------------- 0.15.0, the GM vault: true names out of players' browsers ---------------- */
  // Foundry sends every world setting to every player, so the log and the share-out carry an unidentified thing by its
  // unidentified name only; its true name lives in the kit vault under a random id (`tid`), read by a GM's screen. Pure.
  /** Log lines with true names taken out: each unidentified line names what players see, and `truths` gets the true name. */
  S.hideLogTruths = (log = [], truths = {}, newId = () => Math.random().toString(36).slice(2, 12)) => (log ?? []).map((e) => {
    if (!e || !e.unid || e.what === e.unid) return e;
    const tid = e.tid ?? newId();
    truths[tid] = { name: e.what };
    return { ...e, what: e.unid, tid };
  });
  /** The share-out with true names taken out: an unidentified row is named and described as players see it. */
  S.hideSplitTruths = (split, truths = {}, newId = () => Math.random().toString(36).slice(2, 12)) => {
    if (!split || !Array.isArray(split.rows)) return split;
    return { ...split, rows: split.rows.map((r) => {
      if (!r || !r.unid || (r.name === r.unid && !r.sub)) return r;
      const tid = r.tid ?? newId();
      truths[tid] = { name: r.name, sub: r.sub ?? "" };
      return { ...r, name: r.unid, sub: "", tid };
    }) };
  };
  /** The log as a GM reads it: true names put back where the vault has them. */
  S.showLogTruths = (log = [], truths = {}) => (log ?? []).map((e) => (e?.tid && truths?.[e.tid] ? { ...e, what: truths[e.tid].name } : e));
  /** The share-out as a GM reads it. */
  S.showSplitTruths = (split, truths = {}) => (!split || !Array.isArray(split.rows) ? split
    : { ...split, rows: split.rows.map((r) => (r?.tid && truths?.[r.tid] ? { ...r, name: truths[r.tid].name, sub: truths[r.tid].sub ?? r.sub } : r)) });
  /** Ids the log and the share-out still use. */
  S.truthIds = (log = [], split = null) => new Set([...(log ?? []).map((e) => e?.tid), ...((split?.rows ?? []).map((r) => r?.tid))].filter(Boolean));
  /** Whether a log or share-out still carries a true name players could read. */
  S.hasLooseTruths = (log = [], split = null) => (log ?? []).some((e) => e?.unid && e.what !== e.unid) || (split?.rows ?? []).some((r) => r?.unid && (r.name !== r.unid || r.sub));
  /* ---------------- 0.16.0: pay from the stash in a shop window (the owner's look A) ---------------- */
  /** The switch's choice as kept on a player's user ("stash" or "hero"; anything else is the hero). Pure. */
  S.payPick = (v) => (v === "stash" ? "stash" : "hero");
  /**
   * Whether a user may pay from the stash for a hero (pure): "" when they may, else the lang key of why not. The feature
   * must be on; the hero must be one of the party's; a player must play that hero. The GM may always, for a party hero.
   */
  S.payBlock = ({ on = true, isGM = false, inParty = false, ownsHero = false, stash = true } = {}) => {
    if (!on) return "Pay.Off";
    if (!stash) return "Pay.NoStash";
    if (!inParty || (!isGM && !ownsHero)) return "Pay.NotParty";
    return "";
  };
  /** Whether a user may press Undo on a stash purchase (pure): the GM, or a player of any hero of the party. */
  S.mayUndo = ({ isGM = false, playsPartyHero = false } = {}) => !!(isGM || playsPartyHero);
  /**
   * Whether a stash purchase can still be undone (pure): "" when it can, else the lang key of why not. The thing must
   * still be where it went, as many of it as were bought, with no use spent since; the shop must still be there.
   */
  S.undoBlock = ({ undone = false, shopFound = true, holderFound = true, have = 0, qty = 1, spentNow = 0, spentThen = 0 } = {}) => {
    if (undone) return "Pay.Undo.Already";
    if (!shopFound) return "Pay.Undo.NoShop";
    const n = Math.max(1, Math.floor(Number(qty) || 1));
    if (!holderFound || (Math.floor(Number(have) || 0)) < n) return "Pay.Undo.Moved";
    if ((Number(spentNow) || 0) > (Number(spentThen) || 0)) return "Pay.Undo.Used";
    return "";
  };
  /** A purse's change in each coin from Item Piles' attribute deltas ({ "system.currency.gp": -25 } or a Map). Pure. */
  S.deltaFromPaths = (attr) => {
    const o = attr instanceof Map ? Object.fromEntries(attr) : (attr ?? {});
    const out = Object.fromEntries(S.DENOMS.map((d) => [d, 0]));
    for (const [k, v] of Object.entries(o)) { const m = /^system\.currency\.(\w+)$/.exec(k); if (m && m[1] in S.CP) out[m[1]] += Math.trunc(Number(v) || 0); }
    return out;
  };
  /**
   * The stash buys at Item Piles' price for the stash, but the hero at the window was shown their own price (a shop's
   * standing with them, Angel's Emporium's word travels). The copper to give back to the stash (or, negative, to take
   * from it) so it pays the hero's price; 0 when either price is unknown. Pure.
   */
  S.priceFix = (stashCp, heroCp) => (Number.isFinite(stashCp) && Number.isFinite(heroCp) && stashCp >= 0 && heroCp >= 0 ? Math.round(stashCp - heroCp) : 0);
  /** The worth a change took out of a purse, in copper (0 when it gained). Pure. */
  S.paidCp = (delta = {}) => Math.max(0, -S.DENOMS.reduce((n, d) => n + Math.trunc(Number(delta?.[d]) || 0) * S.CP[d], 0));
  /** Copper as people say it: "25 gp", "2 gp 5 sp", "0 gp" for none. Pure. */
  S.gpText = (cp = 0) => S.coinText(S.fromCp(cp), "0 gp");
  /** The worth of a purse as people say it ("340 gp 5 sp"). Pure. */
  S.purseText = (cur = {}) => S.gpText(S.toCp(cur));
  /**
   * A second press of the same thing within `ms` (a double click on Buy or Undo) is the same press. `seen` maps keys to
   * when they were last pressed; old keys are dropped. Pure apart from the map it is handed.
   */
  S.isRepeat = (seen, key, now = Date.now(), ms = 1500) => {
    for (const [k, at] of seen) if (now - at > ms) seen.delete(k);
    if (seen.has(key)) return true;
    seen.set(key, now);
    return false;
  };
})();

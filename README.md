# Party Stash

One stash for the whole party, and a fair way to share out a fight's loot into it.

Needs **Item Piles** (3.2 or later, with socketlib and libWrapper) and the **dnd5e** system 5.0 or later (Foundry 13). Checked with dnd5e 5.3 and Item Piles 3.2.

## Install and first use

1. On Foundry's setup screen, open **Add-on Modules**, press **Install Module**, and paste this into **Manifest URL**:
   `https://github.com/angelispro/party-stash/releases/latest/download/module.json`
2. Launch your world, open **Manage Modules**, turn on Party Stash (and Item Piles, which it needs), and save.
3. As GM, press the sack on the left bar (token controls) once. That makes the stash.
4. Press **Put the stash on this scene** in the stash window if you want its chest on the map.
5. Players press the same sack to see the stash, put things in from their sheet, and take things out.

## The stash

Press the sack on the left bar (token controls). The first time, the GM's press sets the stash up: an actor called *Party Stash*, made into an Item Piles pile every player can see.

**Who sees the stash:** every player of a party hero gets Observer on the stash, kept in step by itself as the Party folder changes. Nobody else sees it. Every move goes through Party Stash's or Item Piles' windows, so every move is logged.

**On the map:** the GM's *Put the stash on this scene* (on the stash's page) drops its token, an Item Piles pile linked to the stash, painted as a sea chest: weathered oak and rusted iron with a carved knot, or black wood and a red wax seal with the Gothic book (it follows the Book setting; a picture you choose yourself is kept). Double-clicking it opens Party Stash for anyone in the party, from anywhere on the scene. Players can also drop things on the token.

**The party** is every actor in your Actor folder named **Party** (or below it), the same folder Angel's Emporium reads, plus each player's assigned character. With neither, it is every character a player owns.

- The stash is one page of the party's book: the coin on top, then every thing grouped as Arms, Draughts and scrolls, Gear, and To sell. Each line says who put it in and when, and marks what's new since you last looked.
- **Put things in:** drag a thing from your character sheet onto the window. If the GM puts the stash's token on a map, you can also drop a thing from your sheet onto the token. (Double-clicking the token opens Party Stash, not Item Piles' own window.)
- **Take a thing:** press Take. For a stack, set how many with the − and + beside it first (Take 2 of 5); one comes if you don't. The GM's screen checks every Take (your own hero, nothing kept for someone else, no more than the stash holds) and makes the move, so a GM must be logged in. Things in To sell also carry Sell when a shop is on the scene.
- **Coin:** one window moves coin between your character and the stash, either way.
- **The GM** can give a thing to a hero, or keep a thing for one hero so nobody else takes it. Keep for is checked on the GM's screen; if a player moves a kept thing out some other way (Item Piles' own tools, a macro), it goes back to the stash and they are told.
- **Who moved what** lists every move, made here or in Item Piles' windows. With Lorekeeper on, each line says which session it was ("tonight", "the ninth session").
- **Ask the GM first** (a setting): a player's Take, or Take coin, waits for the GM's yes. That holds for every way out of the stash: a move made straight through Item Piles (its own tools, a macro or the browser console) is stopped before anything leaves, and the GM gets the same question. Taking things or coin out without moving them anywhere (removing them) is refused for players. The GM's question says when a move came straight through Item Piles. This guard is checked against Item Piles 3.2; on another Item Piles version, a move out of the stash made straight through Item Piles that Party Stash cannot put a name to is refused (the GM is told once a session), and moves from the stash's own window work as before. A GM who has checked a newer Item Piles line can name it in the setting *Item Piles line you checked* (for example 3.3).
- **At the shop** (with Angel's Emporium, when one of its shops is on the scene): **Buy for the stash** opens the shop's window with the stash as the buyer, paid from the stash's coin, the goods going into the stash; **Sell** opens the shop's own sell counter with the stash as the seller (its prices, haggling and purse), the coin coming back to the stash. A player's press asks the GM, who opens the window.
- **Pay from the stash in a shop window (0.16.0).** In any Item Piles shop window (every Angel's Emporium shop is one), a hero's player gets a **Pay from** switch under their purse: their hero and its coin, or the party stash and its coin. It remembers the last choice for that player, on any browser, and starts on the hero. With the stash chosen, Buy goes through at once for one of the thing, paid with the stash's coin, even when the hero alone could not afford it, and the thing goes into the hero's pack. The stash pays the price the hero's window shows: a haggled price, and the shop's standing with that hero (Angel's Emporium's word travels). A card in chat tells the whole party ("Erling bought Climbing Kit with the stash's coin", "25 gp from the stash (340 gp, now 315 gp)") with an **Undo** button. Undo puts the thing back on the shop's shelf (as the shop had it, when it was the last one) and the coin back in the stash, the shop giving back what it was paid; the card is struck through and says who undid it. If the thing was used since, used up or moved out of the hero's pack, Undo says so and changes nothing. Only the party's heroes (and the GM, for a party hero) can pay from the stash, and only a hero's player or the GM can press Undo; the GM's screen checks both. The record of each purchase lives on its chat card, so Undo still works after a reload. Two settings: **Pay from the stash in shops** (on by default) and **Paying from the stash: players ask first** (off). This switch takes the place of Angel's Emporium's own Pay from (0.180.0); with the setting off, Emporium's switch is back.
- **Harvested parts** and **bounty rewards** (Angel's Emporium; bounty rewards need Emporium 0.175.0 or later) can go straight to the stash: two settings, both off by default. A bounty that asks for a part as proof needs the part on a hero, so take it from the stash before turning it in.
- **Unidentified things** show by their unidentified name to players, in the stash, the claim page, the log and chat. The GM sees the true name.
- **Where the true names live (0.15.0, the GM vault).** Foundry sends every world setting to every player's browser, and the log and the share-out are world settings. So they name an unidentified thing only as players see it (and the share-out drops its rarity line); the true name lives in a JSON file with a random name in `worlds/<world>/kit-vault/` on the server, read and written only by a GM's screen (players cannot browse the server's files). The first time the active GM opens the world on 0.15.0, the true names already in the log and the share-out move there: the vault is written and checked first, then the settings are cut down. A second GM reads the vault again when a line or row names something it does not know yet. The vault needs a GM whose role may upload and browse files (Foundry's default); without that, Party Stash works as before and warns the GM once.
  - What it cannot hide: dnd5e keeps an unidentified thing's true name on the item itself, and Foundry sends every actor (the stash, the fallen, every hero) with its items to every player. A player who opens the browser console can still read the true name there. The vault only keeps Party Stash's own settings from adding another place to read it. The other settings (who is owed coin, the stash's id, the GM's choices) hold nothing secret.

## Sharing out a fight

1. When a fight ends, you're asked what to do with what the fallen carried: **Share it out** (the fallen are gathered into the grid for you), **Let them loot it** (each fallen token becomes an ordinary Item Piles loot pile players open themselves; nothing goes to the stash), or **Not now**. Or select the fallen (or the loot piles) on the map and press the coins on the left bar: **Share the Loot**.
2. Heroes whose players aren't logged in are marked away (press a name to change it). Away heroes get no column (they're listed on one line above the grid), and either no share or a share kept in the stash for them (a setting); the GM pays it out later with Pay out. Every piece of gear they carry is a row; each hero and the stash is a column.
3. Tick who gets each thing. A stack is counted out one press at a time.
4. Or press **Ask the players**. Each player gets a page where they mark Need, Want or Pass for each thing, and can add a line in their own hand. Their marks ring the boxes in your grid and settle what they can: one who needs a thing gets it, and two who need it get a Roll for it.
5. Press **Share it out**. Things move through Item Piles, the coin is split, and a line in chat says who got what.

Anything left unticked goes to the stash. So does any coin that won't split evenly. In the settings, choose what the stash takes from the coin: one share (as if it were one more hero), a tenth, or nothing.

## Settings

- **What the stash takes:** one share, a tenth, or nothing.
- **Round each share to:** the copper, the silver (default) or the gold. The rest goes to the stash.
- **Heroes away tonight:** get no share, or have their share kept in the stash.
- **Offer the share-out when a fight ends:** on by default.
- **Taking from the stash:** players take freely, or ask the GM first.
- **Pay from the stash in shops:** the Pay from switch in shop windows (on by default). Off, nobody pays from the stash in a shop window.
- **Paying from the stash: players ask first:** a player's purchase with the stash's coin waits for the GM's yes (off by default).
- **Book:** Norse (the Hunters' Log), Gothic (the Ledger of the Mists: grey ledger paper, a red margin, the purse in wax) or a plain book. Automatic follows the style picked in Lorekeeper, or is the plain book without it.

## For other modules

`game.modules.get("party-stash").api`: `open()`, `share(tokens)`, `stash()`, `moves(since)` (the log from a time on).

Fonts are under the SIL Open Font License; see `assets/fonts/OFL.txt`.

## Beta, help and license

Runs on Foundry 13, dnd5e 5.0 or later. On Foundry 14 it opens and its main windows work, but it has not been fully checked there.

This is a public beta: back up your world before you install it. Party Stash was built with a lot of help from an AI assistant, code and words both. Report a problem on the repository's Issues page with your Foundry and dnd5e versions and any red lines from the console (F12).

Code under the MIT license (see LICENSE); the bundled fonts are under the SIL Open Font License (assets/fonts/OFL.txt). Party Stash is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Not approved or endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.

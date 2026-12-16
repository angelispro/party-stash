// Party Stash: the book every window is drawn in (the campaign dress Bestiary and Lorekeeper wear): the board, one or two
// paper leaves with rules at head and foot and a knot in each corner, and the plate bar along the foot.
(() => {
  const S = globalThis.PartyStash;
  const KNOT = `<g transform="translate(23 23)" fill="none" stroke-linecap="round"><g style="stroke: var(--ps-knot-cord); stroke-width: 5"><ellipse rx="6.5" ry="13" transform="translate(0 -8)"/><ellipse rx="6.5" ry="13" transform="rotate(120) translate(0 -8)"/><ellipse rx="6.5" ry="13" transform="rotate(240) translate(0 -8)"/><circle r="12.5"/></g><g style="stroke: var(--ps-knot-core); stroke-width: 2"><ellipse rx="6.5" ry="13" transform="translate(0 -8)"/><ellipse rx="6.5" ry="13" transform="rotate(120) translate(0 -8)"/><ellipse rx="6.5" ry="13" transform="rotate(240) translate(0 -8)"/><circle r="12.5"/></g></g>`;
  S.knot = (cls = "") => `<svg class="ps-knot ${cls}" viewBox="0 0 46 46" aria-hidden="true">${KNOT}</svg>`;

  /**
   * One leaf. `corners` names which knots it carries ("tl tr bl br"); `rune` is the words for the rule (runes in the
   * Hunters' Log, a plain double rule in the plain book); `folio` is the page number and `over` the line at the foot.
   */
  S.leaf = ({ body = "", rune = "", corners = "tl tr bl br", folio = "", over = "", cls = "" } = {}) => {
    const band = S.look() === "norse" ? S.esc(S.runeBand(rune)) : "";
    return `<div class="ps-leaf ${cls}">
      <span class="ps-margin" aria-hidden="true"></span><div class="ps-rule top" aria-hidden="true">${band}</div><div class="ps-rule foot" aria-hidden="true">${band}</div>
      ${corners.split(/\s+/).filter(Boolean).map((c) => S.knot(c)).join("")}
      <div class="ps-page">${body}</div>
      <div class="ps-folio">${folio ? `<span class="ps-pg">${S.esc(folio)}</span>` : ""}${over ? `<span class="ps-over">${over}</span>` : ""}</div>
    </div>`;
  };
  /** The board with its leaves and the bar. */
  S.book = ({ leaves = [], bar = "", cls = "" } = {}) =>
    `<div class="ps-cover ps-look-${S.look()}"><div class="ps-book ${leaves.length > 1 ? "" : "solo"} ${cls}">${leaves.join("")}</div>${bar ? `<div class="ps-bar">${bar}</div>` : ""}</div>`;

  /** Plain inked pictures for things with no picture of their own (Foundry's bag and chest are kept when an item has one). */
  S.imgOf = (img) => (img && !/mystery-man|item-bag|svg\/item/i.test(img) ? img : "icons/svg/item-bag.svg");

  /** The windows share one base: HTML drawn by the app, Foundry's frame around it. */
  const { ApplicationV2 } = foundry.applications.api;
  S.BookApp = class extends ApplicationV2 {
    async _renderHTML(context) { return this.draw(context); }
    _replaceHTML(result, content) { content.innerHTML = result; }
    draw() { return ""; }
  };
})();

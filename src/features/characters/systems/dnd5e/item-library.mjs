/**
 * "Add from compendiums": a step of the Create item sheet (item-create.mjs) that lists the items the GM's sources allow
 * (D&D Beyond imports, homebrew, dnd5e's own), with search, type and rarity filters. Tapping one opens Mobile Deck's own
 * item details window with a quantity and an Add button. The list comes from commands.readCharacterItemLibrary; adding
 * runs ACTOR_COMMANDS.ADD_LIBRARY_ITEM, which checks the item again. The UI never touches Foundry documents.
 */
import { icon, node } from "../../../../ui/dom.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { characterErrorMessage, notifyCharacter } from "../../notifications.mjs";

const PAGE = 60; // rows drawn at a time: a phone shouldn't lay out thousands
const RARITIES = ["common", "uncommon", "rare", "veryRare", "legendary", "artifact"];

/** Items matching the search (every word, in any order) and the filters. */
export function filterLibrary(items, { query = "", type = "", rarity = "" } = {}) {
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  return items.filter(item => (!type || item.type === type) && (!rarity || item.rarity === rarity)
    && words.every(word => item.name.toLowerCase().includes(word)));
}

/**
 * @param {object} input
 * @param {Array<{ value: string, label: string }>} input.types  Item types, for the filter chips.
 * @param {HTMLElement} input.layer   The sheet's layer; the details window opens over it.
 * @param {HTMLElement} input.form    The sheet, inert while the details window is open.
 * @returns {{ element: HTMLElement, focus: () => void, closeDetails: () => boolean }}  closeDetails: false when none is open.
 */
export function libraryStep({ actor, sourceUuid, commands, types, text, scope, layer, form }) {
  const filter = { query: "", type: "", rarity: "" };
  let items = [];
  let shown = PAGE;
  let rowScope = null;
  let details = null;
  let opening = false;

  const search = node("input", { className: "ve-item-library-search", attrs: { type: "search", autocomplete: "off", enterkeyhint: "search",
    placeholder: text("Library.Search", "Search items"), "aria-label": text("Library.Search", "Search items") } });
  scope.listen(search, "input", () => { filter.query = search.value; redraw(); });
  const chips = [{ value: "", label: text("Library.All", "All") }, ...types].map(type => node("button", {
    className: "ve-item-create-chip", attrs: { type: "button", "aria-pressed": String(type.value === ""), "data-type": type.value },
    on: { click: () => { filter.type = type.value; for (const chip of chips) chip.setAttribute("aria-pressed", String(chip.dataset.type === type.value)); redraw(); } },
    text: type.label
  }, scope));
  const rarity = node("select", { attrs: { "aria-label": text("Library.Rarity", "Rarity") } });
  scope.listen(rarity, "change", () => { filter.rarity = rarity.value; redraw(); });
  const status = node("p", { className: "ve-item-library-status", attrs: { role: "status" } });
  const list = node("div", { className: "ve-item-library-list", attrs: { role: "list" } });
  const controls = node("div", { className: "ve-item-library-controls", attrs: { hidden: true }, children: [
    search, node("div", { className: "ve-item-create-chips ve-item-library-types", attrs: { role: "group", "aria-label": text("Library.Types", "Item type") }, children: chips }), rarity
  ] });
  const element = node("div", { className: "ve-item-library", children: [controls, status, list] });

  function redraw() { shown = PAGE; status.textContent = ""; draw(); }

  function draw() {
    rowScope?.dispose();
    rowScope = scope.child("item-library-rows");
    const found = filterLibrary(items, filter);
    const rows = found.slice(0, shown).map(item => node("div", { attrs: { role: "listitem" }, children: [node("button", {
      className: "ve-item-library-row", attrs: { type: "button", "data-uuid": item.uuid }, on: { click: () => openDetails(item) },
      children: [
        node("span", { className: "ve-item-library-art", children: [item.img ? node("img", { attrs: { src: item.img, alt: "", loading: "lazy", decoding: "async" } }) : icon("fa-box")] }),
        node("span", { className: "ve-item-library-copy", children: [
          node("strong", { text: item.name }),
          node("small", { text: [item.typeLabel, item.rarityLabel, item.source].filter(Boolean).join(" · ") })
        ] }),
        item.tier?.label ? node("span", { className: "ve-item-library-tier", text: item.tier.label }) : null,
        icon("fa-chevron-right")
      ]
    }, rowScope)] }));
    if (!found.length) rows.push(message(items.length ? text("Library.NoMatch", "No items match.") : text("Library.Empty", "Your GM's sources have no items to add.")));
    else if (found.length > shown) {
      rows.push(node("button", { className: "ve-item-library-more", attrs: { type: "button" }, on: { click: () => { shown += PAGE; draw(); } },
        text: text("Library.More", "Show more ({count} left)", { count: found.length - shown }) }, rowScope));
    }
    list.replaceChildren(...rows);
  }
  const message = value => node("p", { className: "ve-item-library-message", text: value });

  async function load() {
    list.replaceChildren(message(text("Library.Loading", "Looking through the compendiums…")));
    try {
      const result = await commands.readCharacterItemLibrary(sourceUuid);
      if (scope.disposed) return;
      items = result;
      const present = new Set(items.map(item => item.rarity).filter(Boolean));
      const order = value => { const index = RARITIES.indexOf(value); return index < 0 ? RARITIES.length : index; };
      rarity.replaceChildren(node("option", { attrs: { value: "" }, text: text("Library.AnyRarity", "Any rarity") }),
        ...[...present].sort((a, b) => order(a) - order(b)).map(value => node("option", { attrs: { value }, text: items.find(item => item.rarity === value).rarityLabel })));
      rarity.hidden = !present.size;
      controls.hidden = false;
      draw();
    } catch (error) {
      if (scope.disposed) return;
      list.replaceChildren(message(characterErrorMessage(commands, error, text("Library.LoadFailed", "The compendiums couldn't be read."))),
        node("button", { className: "ve-item-library-more", attrs: { type: "button" }, on: { click: load }, text: text("Library.Retry", "Try again") }, scope));
    }
  }

  async function openDetails(item) {
    if (opening || details) return;
    opening = true;
    let record = null;
    let itemDetailModal = null;
    try {
      // Loaded here, not at the top: the presenter imports the Create item sheet, which imports this file.
      [record, { itemDetailModal }] = await Promise.all([commands.readCharacterLibraryItem(sourceUuid, item.uuid), import("./presenter.mjs")]);
    } catch (error) {
      if (!scope.disposed) notifyCharacter(commands, sourceUuid, characterErrorMessage(commands, error, text("Library.LoadFailed", "The compendiums couldn't be read.")), "error");
      return;
    } finally { opening = false; }
    if (scope.disposed) return;
    showDetails(record, itemDetailModal);
  }

  function showDetails(record, itemDetailModal) {
    const detailScope = scope.child("item-library-details");
    let pending = false;
    const close = () => { if (!pending) detailScope.dispose(); };
    const modal = itemDetailModal(record, close, detailScope, commands);
    const quantity = node("input", { attrs: { type: "text", inputmode: "numeric", autocomplete: "off", maxlength: 4, value: String(record.startQuantity), "aria-label": text("Fields.Quantity", "Quantity") } });
    const read = () => Number(quantity.value.trim());
    const valid = () => /^\d+$/u.test(quantity.value.trim()) && read() >= 1 && read() <= 9999;
    const sync = () => { add.disabled = pending || !valid(); };
    const step = delta => { quantity.value = String(Math.max(1, Math.min(9999, (valid() ? read() : 1) + delta))); sync(); };
    const stepper = record.single ? null : node("span", { className: "ve-item-library-stepper", children: [
      node("button", { attrs: { type: "button", "aria-label": text("Decrease", "Decrease quantity") }, on: { click: () => step(-1) }, children: [icon("fa-minus")] }, detailScope),
      quantity,
      node("button", { attrs: { type: "button", "aria-label": text("Increase", "Increase quantity") }, on: { click: () => step(1) }, children: [icon("fa-plus")] }, detailScope)
    ] });
    detailScope.listen(quantity, "input", sync);
    const add = node("button", { className: "ve-item-library-add", attrs: { type: "button" },
      children: [icon("fa-plus"), node("span", { text: text("Library.Add", "Add to {actor}", { actor: actor.name }) })] });
    detailScope.listen(add, "click", async () => {
      if (pending || !valid()) return;
      pending = true;
      sync();
      try {
        const outcome = await commands.execute(ACTOR_COMMANDS.ADD_LIBRARY_ITEM, { actorSourceUuid: sourceUuid, uuid: record.uuid, quantity: record.single ? 1 : read() });
        pending = false;
        const added = text("Library.Added", "Added {quantity}× {item}.", { quantity: outcome?.quantity ?? 1, item: outcome?.itemName ?? record.name });
        notifyCharacter(commands, sourceUuid, added, "info");
        if (scope.disposed) return;
        // Stay in the list: loot rarely comes one item at a time.
        close();
        status.textContent = added;
      } catch (error) {
        pending = false;
        if (detailScope.disposed) return;
        sync();
        notifyCharacter(commands, sourceUuid, characterErrorMessage(commands, error, text("Library.Failed", "The item could not be added.")), "error");
      }
    });
    modal.querySelector(".ve-item-modal-screen")?.append(node("div", { className: "ve-item-library-bar", children: [stepper, add] }));
    modal.classList.add("ve-item-library-details");
    form.inert = true;
    layer.append(modal);
    details = { close };
    detailScope.own(() => { details = null; modal.remove(); form.inert = false; });
  }

  void load();
  return {
    element,
    focus: () => form.focus({ preventScroll: true }),
    closeDetails: () => { if (!details) return false; details.close(); return true; }
  };
}

/**
 * Spells step (Phase 3 spec §2): counters, the spells the class already has (ticked; untick one to
 * pick another), filter chips, the class's allowed spells and, for Wizards, preparing from the spellbook. Tapping a spell opens Mobile Deck's own
 * item detail window, with a Pick / Unpick button added at the bottom.
 */
import { icon, node } from "../../ui/dom.mjs";
import { extraChanges, spellProgress, spellTotals, spellWarnings, startsTicked } from "../../foundry/systems/dnd5e/builder/spell-rules.mjs";
import { itemDetailModal, spellSubtitleLine, spellTagBadges } from "../characters/systems/dnd5e/presenter.mjs";
import { emptyCard, rowArt, rowCopy, sheetCard, tierChip } from "./ve-parts.mjs";

/** A small disposable scope for listeners that live shorter than the screen (rebuilt rows, one details window). */
function childScope(parent) {
  const disposers = [];
  const child = {
    disposed: false,
    listen(element, type, listener) { element.addEventListener(type, listener); disposers.push(() => element.removeEventListener(type, listener)); },
    own(fn) { disposers.push(fn); },
    dispose() { child.disposed = true; while (disposers.length) { try { disposers.pop()(); } catch { /* keep disposing */ } } }
  };
  parent.own(() => child.dispose());
  return child;
}

/** "class:wizard" → "Wizard". */
const listName = key => {
  const id = String(key ?? "").split(":").pop();
  return globalThis.dnd5e?.registry?.spellLists?.forType?.(key)?.name ?? (id.charAt(0).toUpperCase() + id.slice(1));
};

const levelLabel = (t, level) => (level === 0 ? t("Spells.Cantrip", "Cantrip") : t("Spells.Level", "Level {level}", { level }));

export function spellScreen(model, ctx, scope) {
  const t = ctx.t;
  const owed = model.owed;
  const book = owed.spellbookClass;
  const known = new Map((model.known ?? []).map(k => [k.id, k]));
  const emptyAnswer = () => ({ data: { cantrips: [], spells: [], prepare: [], drop: [], swaps: [] }, meta: { kind: "spells", warnings: spellWarnings(owed, {}) } });

  if (model.loadError) {
    ctx.validChanged(true);
    const card = emptyCard(t("Spells.LoadError", "The spell list couldn't load: {message}", { message: model.loadError }),
      node("div", { className: "ve-builder-card-actions", children: [
        node("button", { className: "ve-builder-secondary", attrs: { type: "button" }, text: t("Retry", "Retry"), on: { click: () => ctx.retry() } }, scope)] }));
    card.querySelector(".ve-builder-empty")?.classList.add("ve-builder-warning");
    return { element: card, answer: emptyAnswer };
  }

  const prior = model.answer ?? {};
  const byUuid = new Map(model.options.map(o => [o.uuid, o]));
  // A swap saved before 1.15 is the same as unticking one spell and ticking another.
  const priorSwaps = (prior.swaps ?? []).filter(swap => startsTicked(known.get(swap?.out)) && byUuid.has(swap?.in));
  const swappedIn = cantrip => priorSwaps.filter(swap => (byUuid.get(swap.in).level === 0) === cantrip).map(swap => swap.in);
  const state = {
    cantrips: new Set([...(prior.cantrips ?? []), ...swappedIn(true)].filter(u => byUuid.get(u)?.level === 0)),
    spells: new Set([...(prior.spells ?? []), ...swappedIn(false)].filter(u => byUuid.get(u)?.level > 0)),
    prepare: new Set(prior.prepare ?? []),
    drop: new Set([...(prior.drop ?? []), ...priorSwaps.map(swap => swap.out)].filter(id => startsTicked(known.get(id))))
  };
  const data = () => ({
    cantrips: [...state.cantrips],
    spells: [...state.spells],
    prepare: [...state.prepare].filter(ref => (ref.startsWith("item:") ? known.get(ref.slice(5))?.prepared === 0 : book && state.spells.has(ref))),
    drop: [...state.drop],
    swaps: []
  });
  /** Whether one more cantrip, prepared spell or spellbook spell fits. */
  const room = kind => { const c = spellProgress(owed, data(), known)[kind]; return c.done < c.owed; };
  const flip = (set, value, kind) => { if (set.has(value)) set.delete(value); else if (room(kind)) set.add(value); };

  const filter = { level: "all", ritual: false, concentration: false, query: "" };
  const rows = [];          // every row to repaint; the search and filters apply only to the main list

  /** One spell: tap the row for details, the check button to pick. */
  function spellRow(option, picker, { register = true, filterable = false, owner = scope } = {}) {
    const check = node("button", { className: "ve-builder-spell-check", attrs: { type: "button", "aria-pressed": "false", "aria-label": t("Spells.PickName", "Pick {name}", option) },
      children: [icon("fa-check")], on: { click: () => { picker.toggle(); refresh(); } } }, owner);
    const open = node("button", { className: "ve-builder-spell-open ve-sheet-item-row", attrs: { type: "button" },
      on: { click: () => openDetails(option, picker) }, children: [
        rowArt(option.img, "fa-wand-sparkles"),
        rowCopy(option.name,
          spellRowSubtitle(node("small", { text: [levelLabel(t, option.level), option.schoolLabel].filter(Boolean).join(" · ") }), option),
          node("span", { className: "ve-builder-spell-tags", children: [
            option.book || option.source ? node("small", { text: option.book || option.source }) : null,
            tierChip(option.tier)
          ] })),
        icon("fa-chevron-right")
      ] }, owner);
    const el = node("div", { className: "ve-builder-spell-row", children: [open, check] });
    const row = { option, el, check, picker, filterable };
    if (register) rows.push(row);
    return row;
  }

  function paint(row) {
    const on = row.picker.isOn();
    row.el.classList.toggle("is-selected", on);
    row.check.setAttribute("aria-pressed", String(on));
    row.check.disabled = !on && !row.picker.canTurnOn();
  }

  /** Mobile Deck's own item detail window, with a Pick / Unpick bar. VE Back closes only the window. */
  let opening = false;
  let closeWindow = null;
  async function openDetails(option, picker) {
    if (!option.uuid || opening) return;
    opening = true;
    let record = null;
    try { record = await ctx.controller.spellDetails(option.uuid).catch(() => null); }
    finally { opening = false; }
    if (!record || scope.disposed) return;
    closeWindow?.();
    const windowScope = childScope(scope);
    let modal = null;
    const close = () => { windowScope.dispose(); modal = null; if (closeWindow === close) closeWindow = null; };
    closeWindow = close;
    modal = itemDetailModal(record, close, windowScope, {
      localize: (key, fallback) => (globalThis.game?.i18n?.has?.(key) ? globalThis.game.i18n.localize(key) : fallback),
      readLocale: () => globalThis.game?.i18n?.lang ?? "en"
    });
    if (!modal) { close(); return; }
    const on = picker.isOn();
    const pick = node("button", { className: "ve-builder-primary ve-builder-spell-pick", attrs: { type: "button" },
      children: [icon(on ? "fa-xmark" : "fa-check"), node("span", { text: on ? t("Spells.Unpick", "Unpick") : t("Spells.Pick", "Pick") })],
      on: { click: () => { picker.toggle(); refresh(); close(); } } }, windowScope);
    pick.disabled = !on && !picker.canTurnOn();
    modal.querySelector(".ve-item-modal-content")?.append(node("div", { className: "ve-builder-spell-pick-bar", children: [pick] }));
    modal.dataset.veBackDismissable = "true";
    windowScope.listen(modal, "ve-close", event => { event.stopPropagation(); close(); });
    ctx.overlay(modal, windowScope);
  }

  // Counters
  const counters = node("div", { className: "ve-builder-spell-counters" });
  const carried = owed.carriedOver ? node("p", { className: "ve-builder-hint", text: t("Spells.CarriedOver", "{count} of your open picks are from earlier levels.", { count: owed.carriedOver }) }) : null;
  function renderCounters() {
    const totals = spellTotals(owed, data(), known);
    const tiles = [];
    if (owed.limit.cantrips) tiles.push([t("Spells.Cantrips", "Cantrips"), totals.cantrips]);
    if (book && owed.spellbook) tiles.push([t("Spells.NewInBook", "New in spellbook"), totals.spellbook]);
    if (owed.limit.prepared) tiles.push([t("Spells.Prepared", "Prepared"), totals.prepared]);
    counters.replaceChildren(...tiles.map(([label, c]) => node("div", { className: `ve-builder-spell-counter${c.done > c.owed ? " is-over" : c.done === c.owed ? " is-done" : ""}`,
      children: [node("small", { text: label }), node("strong", { text: `${c.done} / ${c.owed}` })] })));
    counters.dataset.count = String(tiles.length);
    counters.hidden = !tiles.length;
  }

  // Filters: one level chip at a time, Ritual and Concentration as toggles, and search
  const mainOptions = model.options.filter(o => (o.level === 0 ? owed.limit.cantrips > 0 : book ? owed.spellbook > 0 : owed.limit.prepared > 0));
  const levels = [...new Set(mainOptions.map(o => o.level))].sort((a, b) => a - b);
  const levelChips = ["all", ...levels].map(level => node("button", { className: "ve-builder-chip", attrs: { type: "button", "aria-pressed": "false" },
    dataset: { level: String(level) }, text: level === "all" ? t("Spells.All", "All") : levelLabel(t, level),
    on: { click: () => { filter.level = String(level); applyFilter(); } } }, scope));
  const toggleChip = (key, label) => node("button", { className: "ve-builder-chip", attrs: { type: "button", "aria-pressed": "false" },
    dataset: { toggle: key }, text: label, on: { click: () => { filter[key] = !filter[key]; applyFilter(); } } }, scope);
  const toggles = [toggleChip("ritual", t("Spells.Ritual", "Ritual")), toggleChip("concentration", t("Spells.Concentration", "Concentration"))];
  const search = node("label", { className: "ve-builder-search-row", children: [icon("fa-magnifying-glass"), node("input", { className: "ve-builder-search", attrs: { type: "search", placeholder: t("Spells.Search", "Search spells"), "aria-label": t("Spells.Search", "Search spells") },
    on: { input: event => { filter.query = event.currentTarget.value.trim().toLowerCase(); applyFilter(); } } }, scope)] });
  function applyFilter() {
    for (const chip of levelChips) { const on = chip.dataset.level === filter.level; chip.classList.toggle("is-selected", on); chip.setAttribute("aria-pressed", String(on)); }
    for (const chip of toggles) { const on = filter[chip.dataset.toggle]; chip.classList.toggle("is-selected", on); chip.setAttribute("aria-pressed", String(on)); }
    for (const { option, el } of rows.filter(row => row.filterable)) {
      el.hidden = (filter.level !== "all" && String(option.level) !== filter.level) || (filter.ritual && !option.ritual)
        || (filter.concentration && !option.concentration) || (Boolean(filter.query) && !option.name.toLowerCase().includes(filter.query));
    }
  }

  const byLevel = (a, b) => a.level - b.level || a.name.localeCompare(b.name);
  /** A spell already on the sheet: ticked if it is known or prepared. Unticking it makes room for another. */
  const knownPicker = spell => {
    const kind = spell.level === 0 ? "cantrips" : "prepared";
    if (!startsTicked(spell)) {
      const ref = `item:${spell.id}`;
      return { isOn: () => state.prepare.has(ref), canTurnOn: () => room(kind), toggle: () => flip(state.prepare, ref, kind) };
    }
    return {
      isOn: () => !state.drop.has(spell.id),
      // Ticking it again takes its pick back, so it needs room like any other.
      canTurnOn: () => room(kind),
      toggle: () => { if (!state.drop.has(spell.id)) state.drop.add(spell.id); else if (room(kind)) state.drop.delete(spell.id); }
    };
  };

  // What the class has now. A Wizard's leveled spells are in the spellbook card after it.
  const current = [...known.values()].filter(k => !book || k.level === 0).sort(byLevel);
  const currentCard = current.length ? sheetCard({ title: book ? t("Spells.CurrentCantrips", "Your cantrips") : t("Spells.Current", "Your spells"), iconName: "fa-book-sparkles",
    className: "ve-builder-spell-section ve-builder-spell-current", children: [
      node("p", { className: "ve-builder-hint", text: t("Spells.CurrentHint", "Ticked spells are the ones you have. Untick any you want to change, then pick others below.") }),
      node("div", { className: "ve-builder-spell-list", children: current.map(spell => spellRow(spell, knownPicker(spell)).el) })
    ] }) : null;

  // Main list: new cantrips, and new spells (prepared, or added to a Wizard's spellbook)
  const mainList = node("div", { className: "ve-builder-spell-list", children: mainOptions.map(option => {
    const cantrip = option.level === 0;
    const set = cantrip ? state.cantrips : state.spells;
    const kind = cantrip ? "cantrips" : book ? "spellbook" : "prepared";
    return spellRow(option, {
      isOn: () => set.has(option.uuid),
      canTurnOn: () => room(kind),
      toggle: () => { flip(set, option.uuid, kind); if (!set.has(option.uuid)) state.prepare.delete(option.uuid); }
    }, { filterable: true }).el;
  }) });

  // Wizard: prepare from the spellbook (every spell in it, the prepared ones ticked, plus this level's additions)
  const prepareHost = node("div", { className: "ve-builder-spell-list" });
  const prepareSection = book && owed.limit.prepared ? sheetCard({ title: t("Spells.PrepareHeading", "Prepare from your spellbook"), iconName: "fa-book-open",
    className: "ve-builder-spell-section", children: [prepareHost] }) : null;
  let prepareScope = null;
  function renderPrepare() {
    if (!prepareSection) return;
    prepareScope?.dispose();
    prepareScope = childScope(scope);
    const added = [...state.spells].map(uuid => byUuid.get(uuid)).filter(Boolean).map(option => ({ option,
      picker: { isOn: () => state.prepare.has(option.uuid), canTurnOn: () => room("prepared"), toggle: () => flip(state.prepare, option.uuid, "prepared") } }));
    const inBook = [...known.values()].filter(k => k.level > 0).map(option => ({ option, picker: knownPicker(option) }));
    const prepareRows = [...added, ...inBook].sort((a, b) => byLevel(a.option, b.option))
      .map(({ option, picker }) => spellRow(option, picker, { register: false, owner: prepareScope }));
    prepareHost.replaceChildren(...prepareRows.map(r => r.el));
    prepareRows.forEach(paint);
    if (!prepareRows.length) prepareHost.append(node("p", { className: "ve-builder-empty ve-sheet-empty", text: t("Spells.EmptyBook", "Add spells to your spellbook below, then prepare them here.") }));
  }

  // The 2024 rules replace one cantrip (and for some classes one spell) on a level-up. Say so past that, without blocking:
  // the table may allow more, and the GM sees every change in Review.
  const changeHint = node("p", { className: "ve-builder-warning", attrs: { role: "status" } });
  function renderChangeHint() {
    const extra = extraChanges(owed, data(), known);
    changeHint.textContent = extra.prepared ? t("Spells.ExtraSpells", "The rules let a {className} replace one spell when gaining a level. Check with your GM before changing more.", { className: model.className })
      : extra.cantrips ? t("Spells.ExtraCantrips", "The rules let a {className} replace one cantrip when gaining a level. Check with your GM before changing more.", { className: model.className }) : "";
    changeHint.hidden = !changeHint.textContent;
  }

  function refresh() {
    for (const row of rows) paint(row);
    renderPrepare();
    renderCounters();
    renderChangeHint();
    ctx.validChanged(true); // Next always works; unfilled picks become warnings in Review
  }
  refresh();
  applyFilter();

  return {
    element: node("div", { className: "ve-builder-spells ve-builder-stack", children: [
      node("p", { className: "ve-builder-lead", text: (model.lists?.length ?? 0) > 1
        ? t("Spells.LeadSecrets", "{className} {level}: choose from the Bard, Cleric, Druid and Wizard spell lists (Magical Secrets).", { className: model.className, level: model.level })
        : model.lists?.[0] && model.lists[0] !== `class:${model.classIdentifier}`
          ? t("Spells.LeadOther", "{className} {level}: choose from the {list} spell list.", { className: model.className, level: model.level, list: listName(model.lists[0]) })
          : t("Spells.Lead", "{className} {level}: choose from the {className} spell list.", { className: model.className, level: model.level }) }),
      model.noList ? node("p", { className: "ve-builder-warning", text: t("Spells.NoList", "Your GM hasn't set a spell list for this class, so every allowed spell is shown.") }) : null,
      // L20 fixes: what the step does on its own, and what happens outside level-ups.
      ...(model.fixed ?? []).map(f => node("p", { className: "ve-builder-hint", text: t("Spells.Fixed", "{name} is one of your cantrips: it is added for you.", f) })),
      ...(model.freed ?? []).map(name => node("p", { className: "ve-builder-hint", text: t("Spells.Freed", "{name} is now always prepared, so your earlier pick of it is free for another spell.", { name }) })),
      model.restSwap ? node("p", { className: "ve-builder-hint", text: book
        ? t("Spells.RestSwapBook", "By the rules, a Wizard changes cantrips and prepared spells after a Long Rest. If you've just had one, change them here.")
        : t("Spells.RestSwap", "By the rules, a {className} changes prepared spells after a Long Rest. If you've just had one, change them here.", { className: model.className }) }) : null,
      model.always?.length ? node("p", { className: "ve-builder-hint", text: t("Spells.Always", "Always prepared, and free: {names}.", { names: model.always.join(", ") }) }) : null,
      counters, carried, changeHint,
      currentCard,
      prepareSection,
      mainOptions.length ? sheetCard({ className: "ve-builder-spell-card", children: [search,
        node("div", { className: "ve-builder-chips ve-builder-spell-filters", children: [...levelChips, ...toggles] }), mainList] }) : null,
    ] }),
    answer: () => {
      const answer = data();
      return { data: answer, meta: { kind: "spells", warnings: spellWarnings(owed, answer, known) } };
    }
  };
}

// A spell row's subtitle with the same V/S/M, concentration and ritual badges as the character sheet.
function spellRowSubtitle(subtitle, option) {
  const badges = spellTagBadges(option);
  return badges ? spellSubtitleLine(subtitle, badges) : subtitle;
}

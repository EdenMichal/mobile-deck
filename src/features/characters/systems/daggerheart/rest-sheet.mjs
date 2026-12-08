// The rest sheet: pick the rest moves with steppers (a move can be picked more than once), choose
// an action and a target where a move asks for one, see what the rest resets, then rest and read
// what happened. The same body serves the sheet's Short rest and Long rest buttons and the prompt a
// GM's party rest raises (prompts.mjs). The gateway runs the rest (src/foundry/systems/daggerheart/rest.mjs).
import { icon, node } from "../../../../ui/dom.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { characterErrorMessage } from "../../notifications.mjs";
import { mountLayer } from "./editors.mjs";
import { can, number, shared, t } from "./controls.mjs";

const CATEGORIES = Object.freeze(["shortRest", "longRest"]);
const RESOURCE_FALLBACKS = Object.freeze({ hitPoints: "Hit Points", stress: "Stress", hope: "Hope", armor: "Armor" });
let sequence = 0;

const plain = (html) => String(html ?? "").replace(/<[^>]*>/gu, " ").replace(/\s+/gu, " ").trim();
const moveId = (move) => `${move.category}.${move.key}`;

function resourceName(commands, key) {
  return Object.hasOwn(RESOURCE_FALLBACKS, key) ? t(commands, `Resources.${key}`, RESOURCE_FALLBACKS[key]) : key;
}

/** One line per move the rest ran, from the command output. */
export function restSummary(output, commands) {
  return (output?.moves ?? []).map((move) => {
    const name = move.action || move.name;
    const rolled = move.rolled ?? [];
    if (!move.action) return t(commands, "Rest.NoActions", "{move}: nothing to roll.", { move: move.name });
    if (!rolled.length) return t(commands, "Rest.SeeChat", "{move}: rolled. See the chat.", { move: name });
    const amounts = rolled.map((entry) => `${number(commands, entry.total)} ${resourceName(commands, entry.resource)}`).join(", ");
    if (move.target && move.target !== "self") return t(commands, "Rest.GmApplies", "{move} on {target}: rolled {amount}. The GM applies it.", { move: name, target: move.target, amount: amounts });
    if (!move.applied) return t(commands, "Rest.SeeChat", "{move}: rolled. See the chat.", { move: name });
    // What really changed, with the roll beside it when the marks or the maximum held it back.
    const changed = rolled.map((entry) => {
      const amount = Number.isFinite(entry.amount) ? entry.amount : entry.total;
      const text = `${number(commands, amount)} ${resourceName(commands, entry.resource)}`;
      return amount === entry.total ? text : t(commands, "Rest.OfRolled", "{amount} (rolled {rolled})", { amount: text, rolled: number(commands, entry.total) });
    }).join(", ");
    return rolled.every((entry) => entry.resource === "hope")
      ? t(commands, "Rest.Gained", "{move}: gained {amount}.", { move: name, amount: changed })
      : t(commands, "Rest.Cleared", "{move}: cleared {amount}.", { move: name, amount: changed });
  });
}

/**
 * The sheet's body. `rest` is the record's DaggerheartRest, `type` "short" or "long". `run(payload)`
 * takes the rest and resolves with the command output; `finish()` closes after the summary and
 * `cancel()` before anything ran. `state.pending` is set while the rest runs.
 */
export function restSheet({ rest, type, actorName = "", commands, scope, run, finish, cancel, state = { pending: false } }) {
  const id = ++sequence;
  const kind = rest?.[type] ?? { choices: { shortRest: 0, longRest: 0 }, moves: [], refreshes: [] };
  const allies = rest?.allies ?? [];
  const title = type === "short" ? t(commands, "Rest.ShortRest", "Short rest") : t(commands, "Rest.LongRest", "Long rest");
  // Each move's picks, in order: which action and whom it targets ("" is yourself).
  const picks = new Map(kind.moves.map((move) => [moveId(move), []]));
  const used = (category) => kind.moves.filter((move) => move.category === category).reduce((sum, move) => sum + picks.get(moveId(move)).length, 0);
  const complete = () => CATEGORIES.every((category) => used(category) === Number(kind.choices?.[category] ?? 0));
  const refreshers = [];
  const refresh = () => { for (const update of refreshers) update(); };
  const controls = [];
  const control = (element) => { controls.push(element); return element; };

  const pickRows = (move, holder) => {
    const list = picks.get(moveId(move));
    holder.replaceChildren(...list.map((pick, index) => {
      const action = move.actions[pick.actionIndex] ?? move.actions[0];
      const label = t(commands, "Rest.PickLabel", "{move}, pick {count}", { move: move.name, count: number(commands, index + 1) });
      const actionSelect = move.actions.length > 1 ? control(node("select", {
        attrs: { "aria-label": `${label}: ${t(commands, "Rest.Action", "Action")}` }, dataset: { restAction: moveId(move), pick: String(index) },
        on: { change: (event) => { pick.actionIndex = Number(event.currentTarget.value) || 0; pick.targetUuid = ""; pickRows(move, holder); refresh(); } },
        children: move.actions.map((entry) => node("option", { attrs: { value: String(entry.index), selected: entry.index === pick.actionIndex }, text: entry.name }))
      }, scope)) : null;
      const targetSelect = action?.target === "friendly" ? control(node("select", {
        attrs: { "aria-label": `${label}: ${t(commands, "Rest.Target", "Target")}` }, dataset: { restTarget: moveId(move), pick: String(index) },
        on: { change: (event) => { pick.targetUuid = String(event.currentTarget.value ?? ""); } },
        children: [
          node("option", { attrs: { value: "", selected: !pick.targetUuid }, text: t(commands, "Rest.Yourself", "Yourself") }),
          ...allies.map((ally) => node("option", { attrs: { value: ally.uuid, selected: ally.uuid === pick.targetUuid }, text: ally.name }))
        ]
      }, scope)) : null;
      if (!actionSelect && !targetSelect) return null;
      return node("div", { className: "ve-dh-rest-pick", children: [node("small", { text: label }), actionSelect, targetSelect].filter(Boolean) });
    }).filter(Boolean));
  };

  const moveRow = (move) => {
    const list = picks.get(moveId(move));
    const room = () => Number(kind.choices?.[move.category] ?? 0) - used(move.category);
    const holder = node("div", { className: "ve-dh-rest-picks" });
    const count = node("output", { attrs: { "aria-live": "polite" } });
    const step = (delta) => {
      if (state.pending) return;
      if (delta > 0 && room() > 0) list.push({ actionIndex: 0, targetUuid: "" });
      else if (delta < 0 && list.length) list.pop();
      else return;
      pickRows(move, holder);
      refresh();
    };
    const less = control(node("button", { attrs: { type: "button", "aria-label": t(commands, "Rest.Less", "Pick {move} one time less", { move: move.name }) },
      dataset: { restMove: moveId(move), step: "-1" }, on: { click: () => step(-1) }, children: [icon("fa-minus")] }, scope));
    const more = control(node("button", { attrs: { type: "button", "aria-label": t(commands, "Rest.More", "Pick {move} one more time", { move: move.name }) },
      dataset: { restMove: moveId(move), step: "1" }, on: { click: () => step(1) }, children: [icon("fa-plus")] }, scope));
    const about = plain(move.description);
    const section = node("section", { className: "ve-dh-rest-move", dataset: { restMove: moveId(move) }, children: [
      node("div", { className: "ve-currency-editor-row ve-dh-rest-move-row", children: [
        node("span", { className: "ve-dh-rest-move-copy", children: [
          move.img ? node("img", { attrs: { src: move.img, alt: "", loading: "lazy" } }) : icon("fa-campground"),
          node("span", { children: [node("strong", { text: move.name }), about ? node("small", { text: about }) : null].filter(Boolean) })
        ] }),
        less, count, more
      ] }),
      holder
    ] });
    refreshers.push(() => {
      count.textContent = number(commands, list.length);
      less.disabled = state.pending || list.length === 0;
      more.disabled = state.pending || room() <= 0;
      section.classList.toggle("is-picked", list.length > 0);
    });
    return section;
  };

  const groups = CATEGORIES.filter((category) => Number(kind.choices?.[category] ?? 0) > 0).map((category) => {
    const total = Number(kind.choices[category]);
    const counter = node("small", { className: "ve-dh-rest-count", attrs: { "aria-live": "polite" } });
    refreshers.push(() => { counter.textContent = t(commands, "Rest.Chosen", "{count} of {total} chosen", { count: number(commands, used(category)), total: number(commands, total) }); });
    const heading = category === "shortRest" ? t(commands, "Rest.ShortMoves", "Short rest moves") : t(commands, "Rest.LongMoves", "Long rest moves");
    return node("section", { className: "ve-dh-rest-group", dataset: { restCategory: category }, children: [
      node("header", { children: [node("h4", { text: heading }), counter] }),
      ...kind.moves.filter((move) => move.category === category).map(moveRow)
    ] });
  });

  const resets = kind.refreshes ?? [];
  const resetLine = node("p", { className: "ve-dh-rest-resets", text: resets.length
    ? `${t(commands, "Rest.Resets", "This rest resets")}: ${resets.map((entry) => entry.name ? `${entry.name} (${entry.item})` : entry.item).join(", ")}`
    : t(commands, "Rest.NothingResets", "This rest resets nothing.") });
  const errorLine = node("p", { className: "ve-dh-rest-error", attrs: { role: "status", hidden: true } });

  const body = node("div", { className: "ve-dh-rest-body", children: [...groups, resetLine, errorLine] });
  const payload = () => ({ type, moves: kind.moves.flatMap((move) => picks.get(moveId(move)).map((pick) => {
    const action = move.actions[pick.actionIndex];
    return {
      category: move.category, key: move.key,
      ...(move.actions.length ? { actionIndex: pick.actionIndex } : {}),
      ...(action?.target === "friendly" && pick.targetUuid ? { targetUuid: pick.targetUuid } : {})
    };
  })) });

  const showSummary = (output) => {
    const lines = restSummary(output, commands);
    // The rest is taken: no more choosing.
    instructions.remove?.();
    const done = node("button", { className: "ve-modal-button is-primary", attrs: { type: "button" }, dataset: { rest: "done" }, on: { click: finish },
      children: [node("span", { text: t(commands, "Rest.Done", "Done") })] }, scope);
    body.replaceChildren(node("section", { className: "ve-dh-rest-summary", attrs: { "aria-live": "polite" }, children: [
      node("h4", { text: t(commands, "Rest.Summary", "What happened") }),
      lines.length ? node("ul", { children: lines.map((line) => node("li", { text: line })) }) : node("p", { text: t(commands, "Rest.NothingRolled", "No move had anything to roll.") })
    ] }));
    actions.replaceChildren(done);
    queueMicrotask(() => { if (!scope.disposed) done.focus?.({ preventScroll: true }); });
  };

  const restButton = control(node("button", { className: "ve-modal-button is-primary", attrs: { type: "button" }, dataset: { rest: "take" },
    on: { click: async () => {
      if (state.pending || !complete()) return;
      state.pending = true;
      sheet.setAttribute("aria-busy", "true");
      errorLine.hidden = true;
      for (const element of controls) element.disabled = true;
      try {
        const output = await run(payload());
        if (scope.disposed) return;
        state.pending = false;
        sheet.removeAttribute("aria-busy");
        showSummary(output);
      } catch (error) {
        if (scope.disposed) return;
        state.pending = false;
        sheet.removeAttribute("aria-busy");
        errorLine.textContent = characterErrorMessage(commands, error, t(commands, "Rest.Failed", "The rest could not be taken."));
        errorLine.hidden = false;
        for (const element of controls) element.disabled = false;
        refresh();
      }
    } }, children: [icon(type === "short" ? "fa-utensils" : "fa-bed"), node("span", { text: t(commands, "Rest.Rest", "Rest") })] }, scope));
  const cancelButton = control(node("button", { className: "ve-modal-button is-secondary", attrs: { type: "button" }, dataset: { rest: "cancel" },
    on: { click: () => { if (!state.pending) cancel(); } }, children: [node("span", { text: shared(commands, "VEMOBILE.Scene.Template.Cancel", "Cancel") })] }, scope));
  refreshers.push(() => { restButton.disabled = state.pending || !complete(); });
  const actions = node("div", { className: "ve-modal-actions ve-dh-rest-actions", children: [restButton, cancelButton] });

  const instructions = node("p", { className: "ve-dh-rest-instructions", text: t(commands, "Rest.Choose", "Choose your rest moves.") });
  const sheet = node("div", {
    className: "ve-item-create-confirm ve-dh-rest-sheet", dataset: { restType: type },
    attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": `ve-dh-rest-title-${id}` },
    children: [
      node("header", { className: "ve-dh-rest-head", children: [
        actorName ? node("small", { text: actorName }) : null,
        node("h3", { attrs: { id: `ve-dh-rest-title-${id}` }, text: title }),
        instructions
      ].filter(Boolean) }),
      body,
      actions
    ]
  });
  refresh();
  return sheet;
}

/** The sheet over the character sheet, for the Short rest and Long rest buttons. */
export function openRestSheet(actor, type, commands, scope) {
  const rest = actor.daggerheart?.rest;
  if (!rest?.[type]) return null;
  return mountLayer(commands, scope, "rest", "ve-currency-editor-layer ve-item-delete-layer", ({ scope: sheetScope, state, close, dismiss }) => restSheet({
    rest, type, commands, scope: sheetScope, state, finish: close, cancel: dismiss,
    run: (payload) => commands.execute(ACTOR_COMMANDS.TAKE_DAGGERHEART_REST, { actorSourceUuid: actor.sourceUuid, ...payload })
  }));
}

/** Short rest and Long rest, under the trackers, when this character can rest from Mobile Deck. */
export function restButtons(actor, commands, scope) {
  if (!can(actor, "rest") || !actor.daggerheart?.rest) return null;
  const button = (type, iconName, text) => node("button", { className: "ve-dh-rest-open", attrs: { type: "button" }, dataset: { restOpen: type },
    on: { click: () => openRestSheet(actor, type, commands, scope) }, children: [icon(iconName), node("span", { text })] }, scope);
  return node("div", { className: "ve-dh-rest-buttons", children: [
    button("short", "fa-utensils", t(commands, "Rest.ShortRest", "Short rest")),
    button("long", "fa-bed", t(commands, "Rest.LongRest", "Long rest"))
  ] });
}

/** The prompt a GM's party rest raises: `request` is `{ type, actorName, rest, take(payload) }`.
 * It resolves true once the rest ran and null when the player leaves it for later. */
export function renderRestPrompt({ request, commands, scope, resolve, layer }) {
  layer?.classList?.add?.("ve-daggerheart-layer");
  let answered = false;
  const answer = (value) => { if (answered) return; answered = true; resolve(value); };
  const sheet = restSheet({
    rest: request.rest, type: request.type, actorName: request.actorName, commands, scope,
    run: (payload) => request.take(payload), finish: () => answer(true), cancel: () => answer(null)
  });
  sheet.classList.add("ve-dh-prompt");
  return sheet;
}

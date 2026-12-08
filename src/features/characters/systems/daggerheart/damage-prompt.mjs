// The armor prompt: Mobile Deck's answer to Daggerheart's Damage Reduction dialog. A bottom sheet
// in the roll sheet's style, raised over whatever tab is open when the GM applies damage to this
// player's character. The player marks Armor Slots and spends Stress the way the dialog allows,
// sees what the hit comes to, and confirms or takes the damage. The rules are the pure ones in
// kernel/daggerheart-damage-reduction.mjs; the gateway checks the choice again before answering.
import { icon, node } from "../../../../ui/dom.mjs";
import { reductionOutcome } from "../../../../kernel/daggerheart-damage-reduction.mjs";
import { number, shared } from "./controls.mjs";

const PROMPTS_KEY = "VEMOBILE.DAGGERHEART.Prompts";
let sequence = 0;

/** A prompt string: `key` is relative to VEMOBILE.DAGGERHEART.Prompts. */
export function promptText(commands, key, fallback, data) {
  return shared(commands, `${PROMPTS_KEY}.${key}`, fallback, data);
}

/** Seconds left before `deadline`, never below 0. */
export function secondsLeft(deadline, now = Date.now()) {
  return Math.max(0, Math.ceil((Number(deadline) - now) / 1000));
}

/** A thin bar and a "{seconds} s left" line that run down to the deadline. */
export function countdown(commands, scope, deadline, { now = () => Date.now() } = {}) {
  const opened = now();
  const span = Math.max(1, Number(deadline) - opened);
  const fill = node("span", { className: "ve-dh-prompt-timer-fill" });
  const label = node("small", { className: "ve-dh-prompt-timer-text" });
  const element = node("div", { className: "ve-dh-prompt-timer", children: [node("span", { className: "ve-dh-prompt-timer-track", attrs: { "aria-hidden": "true" }, children: [fill] }), label] });
  const update = () => {
    const left = Math.max(0, Number(deadline) - now());
    fill.style?.setProperty?.("--ve-dh-prompt-left", String(Math.round((left / span) * 1000) / 1000));
    const seconds = secondsLeft(deadline, now());
    const text = promptText(commands, "Armor.TimeLeft", "{seconds} s left", { seconds: number(commands, seconds) });
    if (label.textContent !== text) label.textContent = text;
    element.classList.toggle("is-urgent", seconds <= 5);
  };
  update();
  if (Number.isFinite(Number(deadline)) && typeof globalThis.setInterval === "function") {
    const handle = globalThis.setInterval(update, 250);
    scope.own(() => globalThis.clearInterval(handle));
  }
  return element;
}

/**
 * Draw the armor prompt for a DaggerheartArmorPrompt request. Resolves with a
 * DaggerheartArmorChoice on Confirm and null on "Take the damage".
 */
export function renderArmorPrompt({ request, commands, scope, resolve, layer }) {
  const id = ++sequence;
  layer?.classList?.add?.("ve-daggerheart-layer");
  const sources = request.armorSources ?? [];
  const labels = request.damageLabels ?? [];
  const choice = { marks: new Map(sources.map((source) => [source.uuid, 0])), extra: 0, reductions: [], limitOn: request.limitOn !== false };
  const refreshers = [];
  let hint = "";

  const asChoice = (state = choice) => ({
    armor: sources.map((source) => ({ uuid: source.uuid, amount: state.marks.get(source.uuid) ?? 0 })),
    extraArmorStress: state.extra,
    stressReductions: [...state.reductions],
    limitOn: state.limitOn
  });
  const outcomeOf = (state = choice) => reductionOutcome(request, asChoice(state));
  const copy = () => ({ marks: new Map(choice.marks), extra: choice.extra, reductions: [...choice.reductions], limitOn: choice.limitOn });
  const dropLastMark = (state) => {
    for (const source of [...sources].reverse()) {
      const count = state.marks.get(source.uuid) ?? 0;
      if (count > 0) { state.marks.set(source.uuid, count - 1); return true; }
    }
    return false;
  };
  // After taking something away, drop whatever no longer fits, as the dialog does.
  const settle = (state) => {
    for (let guard = 0; guard < 64; guard += 1) {
      const result = outcomeOf(state);
      if (result.valid) return state;
      if (result.reason === "limit" && dropLastMark(state)) continue;
      if (result.reason === "notApplicable" && state.reductions.length) { state.reductions.pop(); continue; }
      if (result.reason === "notApplicable" && dropLastMark(state)) continue;
      return null;
    }
    return null;
  };
  const reasonText = (reason) => {
    if (reason === "notApplicable" && outcomeOf().damage === 0) return promptText(commands, "Armor.AlreadyNone", "The damage is already none.");
    if (reason === "limit") return promptText(commands, "Armor.LimitReached", "No more Armor Slots can be marked.");
    if (reason === "notEnoughStress") return promptText(commands, "Armor.NotEnoughStress", "Not enough Stress left for that.");
    return promptText(commands, "Armor.DoesNotApply", "That does not apply to the damage now.");
  };
  // Apply a change: one that adds must be valid as it is; one that takes away settles first.
  const change = (mutate, { adds }) => {
    const next = copy();
    mutate(next);
    const result = outcomeOf(next);
    const accepted = result.valid ? next : adds ? null : settle(next);
    if (!accepted) { hint = reasonText(result.reason); refresh(); return; }
    Object.assign(choice, accepted);
    hint = "";
    refresh();
  };

  // Armor Slots: one row of pips per source. Marked slots are locked; tapping a free one marks up to it.
  const sourceRow = (source) => {
    const pips = [];
    for (let slot = 0; slot < source.max; slot += 1) {
      const locked = slot < source.marked;
      const pip = node("button", {
        className: `ve-dh-prompt-pip${locked ? " is-spent" : ""}`,
        attrs: {
          type: "button",
          "aria-label": promptText(commands, "Armor.SlotOf", "{source}: slot {slot} of {max}", { source: source.label, slot: number(commands, slot + 1), max: number(commands, source.max) }),
          disabled: locked
        },
        dataset: { armorSource: source.uuid, slot: String(slot) },
        on: locked ? undefined : { click: () => {
          const current = choice.marks.get(source.uuid) ?? 0;
          const wanted = slot < source.marked + current ? slot - source.marked : slot - source.marked + 1;
          change((state) => state.marks.set(source.uuid, wanted), { adds: wanted > current });
        } },
        children: [icon("fa-shield-halved")]
      }, scope);
      if (!locked) refreshers.push(() => {
        const on = slot < source.marked + (choice.marks.get(source.uuid) ?? 0);
        pip.classList.toggle("is-selected", on);
        pip.setAttribute("aria-pressed", String(on));
      });
      else pip.setAttribute("aria-pressed", "true");
      pips.push(pip);
    }
    return node("div", { className: "ve-dh-prompt-source", dataset: { armorSource: source.uuid }, children: [
      node("div", { className: "ve-dh-prompt-source-head", children: [
        node("strong", { text: source.label }),
        node("small", { text: `${number(commands, source.marked)} / ${number(commands, source.max)}` })
      ] }),
      node("div", { className: "ve-dh-prompt-pips", children: pips })
    ] });
  };
  const slotsSection = sources.length ? node("section", { className: "ve-dh-roll-section ve-dh-prompt-slots", children: [
    node("h4", { text: promptText(commands, "Armor.Slots", "Armor Slots") }),
    ...sources.map(sourceRow)
  ] }) : null;

  // The world's armor-mark limit, when the player may switch it.
  const limitSwitch = request.limitToggleable ? node("button", {
    className: "ve-dh-roll-reaction ve-dh-prompt-limit", attrs: { type: "button", role: "switch" }, dataset: { promptLimit: "toggle" },
    // Switching the limit off only allows more; switching it on drops the marks it no longer allows.
    on: { click: () => change((state) => { state.limitOn = !state.limitOn; }, { adds: false }) },
    children: [node("span", { children: [node("strong", { text: promptText(commands, "Armor.LimitSwitch", "Limit Armor Slots marked") }),
      node("small", { text: promptText(commands, "Armor.LimitHint", "Up to {count} per hit.", { count: number(commands, request.armorMarksAllowed) }) })] }),
    node("i", { attrs: { "aria-hidden": "true" } })]
  }, scope) : null;
  if (limitSwitch) refreshers.push(() => { limitSwitch.classList.toggle("is-selected", choice.limitOn); limitSwitch.setAttribute("aria-checked", String(choice.limitOn)); });

  // One switch per extra slot that Stress can buy.
  const extraSwitches = Array.from({ length: Math.max(0, request.stressForExtraArmor ?? 0) }, (_, index) => {
    const button = node("button", {
      className: "ve-dh-roll-reaction ve-dh-prompt-extra", attrs: { type: "button", role: "switch" }, dataset: { extraSlot: String(index) },
      on: { click: () => {
        const on = index < choice.extra;
        change((state) => { state.extra = on ? index : index + 1; }, { adds: !on });
      } },
      children: [node("span", { children: [node("strong", { text: promptText(commands, "Armor.ExtraSlotStress", "Mark 1 Stress to use another slot") })] }), node("i", { attrs: { "aria-hidden": "true" } })]
    }, scope);
    refreshers.push(() => {
      const on = index < choice.extra;
      button.classList.toggle("is-selected", on);
      button.setAttribute("aria-checked", String(on));
      button.hidden = !choice.limitOn;
    });
    return button;
  });

  // Stress reductions: "Mark {cost} Stress: {from} becomes {to}".
  const reductionButton = (rule) => {
    const button = node("button", {
      className: "ve-dh-roll-experience ve-dh-prompt-reduction", attrs: { type: "button" }, dataset: { reduction: String(rule.from) },
      on: { click: () => {
        const on = choice.reductions.includes(rule.from);
        change((state) => { state.reductions = on ? state.reductions.filter((from) => from !== rule.from) : [...state.reductions, rule.from]; }, { adds: !on });
      } },
      children: [node("span", { text: promptText(commands, rule.any ? "Armor.StressReductionAny" : "Armor.StressReduction",
        rule.any ? "Mark {cost} Stress: lower the damage by one" : "Mark {cost} Stress: {from} becomes {to}",
        { cost: number(commands, rule.cost), from: rule.fromLabel ?? labels[rule.from] ?? "", to: rule.toLabel ?? labels[rule.from - 1] ?? "" }) })]
    }, scope);
    refreshers.push(() => {
      const on = choice.reductions.includes(rule.from);
      button.classList.toggle("is-selected", on);
      button.setAttribute("aria-pressed", String(on));
      if (on) { button.disabled = false; return; }
      const next = copy();
      next.reductions.push(rule.from);
      button.disabled = !outcomeOf(next).valid;
    });
    return button;
  };
  const reductions = request.stressReductions ?? [];
  const stressSection = extraSwitches.length || reductions.length ? node("section", { className: "ve-dh-roll-section ve-dh-prompt-stress", children: [
    node("h4", { text: promptText(commands, "Armor.Stress", "Stress") }),
    ...extraSwitches,
    reductions.length ? node("div", { className: "ve-dh-roll-experience-list", children: reductions.map(reductionButton) }) : null
  ] }) : null;

  // What the hit comes to now.
  const severity = node("strong", { className: "ve-dh-prompt-severity" });
  const outcomeLine = node("p", { className: "ve-dh-prompt-outcome", attrs: { "aria-live": "polite" } });
  const hintLine = node("p", { className: "ve-dh-roll-hope is-short ve-dh-prompt-hint", attrs: { role: "status" } });
  refreshers.push(() => {
    const result = outcomeOf();
    severity.textContent = labels[result.damage] ?? String(result.damage);
    severity.classList.toggle("is-reduced", result.damage < request.damage);
    const values = { hp: number(commands, result.damage), armor: number(commands, result.armorMarks), stress: number(commands, result.stressSpent) };
    outcomeLine.textContent = result.damage === 0
      ? promptText(commands, "Armor.OutcomeNone", "You will mark no Hit Points, {armor} Armor Slots and {stress} Stress.", values)
      : promptText(commands, "Armor.Outcome", "You will mark {hp} Hit Points, {armor} Armor Slots and {stress} Stress.", values);
    hintLine.textContent = hint;
    hintLine.hidden = !hint;
  });

  let answered = false;
  const answer = (value) => { if (answered) return; answered = true; resolve(value); };
  const confirm = node("button", { className: "ve-modal-button is-primary ve-dh-roll-confirm", attrs: { type: "button" }, dataset: { prompt: "confirm" },
    on: { click: () => answer(asChoice()) }, children: [icon("fa-shield-halved"), node("span", { text: promptText(commands, "Armor.Confirm", "Confirm") })] }, scope);
  const take = node("button", { className: "ve-modal-button is-secondary", attrs: { type: "button" }, dataset: { prompt: "take" },
    on: { click: () => answer(null) }, children: [node("span", { text: promptText(commands, "Armor.TakeDamage", "Take the damage") })] }, scope);

  const types = (request.damageTypes ?? []).join(", ");
  const sheet = node("div", {
    className: "ve-item-create-confirm ve-item-delete-confirm ve-dh-roll-sheet ve-dh-prompt ve-dh-armor-prompt",
    attrs: { role: "alertdialog", "aria-modal": "true", "aria-labelledby": `ve-dh-armor-title-${id}`, "aria-describedby": `ve-dh-armor-incoming-${id}` },
    children: [
      node("header", { className: "ve-dh-prompt-head", children: [
        node("small", { text: request.actorName }),
        node("h3", { attrs: { id: `ve-dh-armor-title-${id}` }, text: promptText(commands, "Armor.Title", "Incoming damage") }),
        node("p", { attrs: { id: `ve-dh-armor-incoming-${id}` }, text: promptText(commands, "Armor.Incoming", "{label}: mark {count} Hit Points", { label: request.damageLabel, count: number(commands, request.damage) })
          + (types ? ` · ${types}` : "") }),
        severity
      ] }),
      countdown(commands, scope, request.deadline),
      slotsSection, limitSwitch, stressSection, outcomeLine, hintLine,
      node("div", { className: "ve-modal-actions ve-dh-roll-actions", children: [confirm, take] })
    ]
  });
  function refresh() { for (const update of refreshers) update(); }
  refresh();
  queueMicrotask(() => { if (!scope.disposed) confirm.focus?.({ preventScroll: true }); });
  return sheet;
}

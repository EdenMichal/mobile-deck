// Mobile Deck's own roll sheet for Daggerheart: a bottom sheet that collects what the system's
// roll dialog would (advantage, experiences, a reaction roll) plus the target, shows what the
// roll or action costs, and hands the choices to its caller. Nothing is remembered between rolls.
import { icon, node } from "../../../../ui/dom.mjs";
import { characterErrorMessage, notifyCharacter } from "../../notifications.mjs";
import { signed } from "./sheet-model.mjs";
import { number, shared, t } from "./controls.mjs";
import { mountLayer } from "./editors.mjs";

let sequence = 0;

// Preselect only when there is no choice to make: one candidate, an adversary in the fight.
function preselectedTarget(targets) {
  return targets.length === 1 && targets[0].inCombat && targets[0].kind === "adversary" ? targets[0].uuid : "";
}

function costText(costs, commands) {
  return costs.map((cost) => t(commands, "RollSheet.CostPart", "{count} {label}", { count: number(commands, cost.value), label: cost.label })).join(", ");
}

/**
 * Open the roll sheet.
 * @param {object} options
 * @param {string} options.title                 The trait or action name.
 * @param {"roll" | "use"} options.mode          "roll" rolls dice; "use" confirms an action that does not.
 * @param {boolean} [options.duality]            Show advantage and experiences.
 * @param {boolean} [options.reaction]           Offer the reaction switch (trait rolls).
 * @param {-1 | 0 | 1} [options.advantage]       The starting advantage.
 * @param {object[] | null} [options.targets]    Target candidates; null when the action takes none.
 * @param {{ label: string, value: number, key: string, item: boolean }[]} [options.costs]
 * @param {{ value: number, max: number } | null} [options.uses]
 * @param {(choices: { advantage: number, experiences: string[], reaction: boolean, targetUuid: string }) => Promise<void>} options.submit
 *   Runs the roll. The sheet closes when it resolves and stays open, with the error notified, when it rejects.
 * @param {(actor: object) => boolean} [options.stillValid]   Asked with each new record: the sheet closes when it says no.
 * @param {Element} [options.host]               Mount over this element instead of the sheet (the Scene's quickbar).
 */
export function openRollSheet({ title, mode, duality = false, reaction = false, advantage = 0, targets = null, costs = [], uses = null, submit, failure = "", stillValid = null, host = null }, actor, commands, scope) {
  const experiences = duality ? actor.daggerheart?.experiences ?? [] : [];
  const hope = Math.max(0, Math.trunc(Number(actor.daggerheart?.resources?.hope?.value) || 0));
  const hopeCost = costs.filter((cost) => cost.key === "hope" && !cost.item).reduce((sum, cost) => sum + cost.value, 0);
  const usesLeft = uses ? Math.max(0, uses.max - uses.value) : null;
  const id = ++sequence;
  return mountLayer(commands, scope, "roll", "ve-currency-editor-layer ve-item-delete-layer", ({ scope: sheetScope, state, close, dismiss }) => {
    const choice = { advantage, experiences: new Set(), reaction: false, target: targets ? preselectedTarget(targets) : "" };
    const controls = [];
    const refreshers = [];
    const hopeLeft = () => hope - hopeCost - choice.experiences.size;
    const refresh = () => { for (const update of refreshers) update(); };
    const control = (element) => { controls.push(element); return element; };
    const pick = (change) => () => { if (state.pending) return; change(); refresh(); };

    const targetButton = (uuid, name, img, mark) => {
      const button = control(node("button", { className: "ve-dh-roll-target", attrs: { type: "button", role: "radio" }, dataset: { targetUuid: uuid },
        on: { click: pick(() => { choice.target = uuid; }) },
        children: [
          node("span", { className: "ve-sheet-item-art", children: [img ? node("img", { attrs: { src: img, alt: "", loading: "lazy" } }) : icon(uuid ? "fa-user" : "fa-ban")] }),
          node("strong", { text: name }),
          mark ? node("small", { text: mark }) : null
        ] }, sheetScope));
      refreshers.push(() => { const on = choice.target === uuid; button.classList.toggle("is-selected", on); button.setAttribute("aria-checked", String(on)); });
      return button;
    };
    const targetSection = targets ? node("section", { className: "ve-dh-roll-section ve-dh-roll-targets", children: [
      node("h4", { attrs: { id: `ve-dh-roll-targets-${id}` }, text: t(commands, "RollSheet.Target", "Target") }),
      node("div", { className: "ve-dh-roll-target-list", attrs: { role: "radiogroup", "aria-labelledby": `ve-dh-roll-targets-${id}` }, children: [
        ...targets.map((target) => targetButton(target.uuid, target.kind === "self" ? t(commands, "RollSheet.Yourself", "Yourself") : target.name, target.img,
          target.inCombat ? t(commands, "RollSheet.InCombat", "In combat") : "")),
        targetButton("", t(commands, "RollSheet.NoTarget", "No target"), "", "")
      ] })
    ] }) : null;

    const advantageButton = (value, text) => {
      const button = control(node("button", { attrs: { type: "button", role: "radio" }, dataset: { advantage: String(value) },
        on: { click: pick(() => { choice.advantage = value; }) }, children: [node("span", { text })] }, sheetScope));
      refreshers.push(() => { const on = choice.advantage === value; button.classList.toggle("is-selected", on); button.setAttribute("aria-checked", String(on)); });
      return button;
    };
    const advantageSection = duality ? node("div", { className: "ve-dh-roll-advantage", attrs: { role: "radiogroup", "aria-label": t(commands, "RollSheet.AdvantageLabel", "Advantage or disadvantage") }, children: [
      advantageButton(1, t(commands, "RollSheet.Advantage", "Advantage")),
      advantageButton(0, t(commands, "RollSheet.Normal", "Normal")),
      advantageButton(-1, t(commands, "RollSheet.Disadvantage", "Disadvantage"))
    ] }) : null;

    const experienceChip = (experience) => {
      const hopeEach = t(commands, "RollSheet.HopeEach", "1 Hope");
      const button = control(node("button", { className: "ve-dh-roll-experience", attrs: { type: "button", "aria-label": `${experience.name} ${signed(experience.value)}, ${hopeEach}` }, dataset: { experience: experience.id },
        on: { click: pick(() => { if (!choice.experiences.delete(experience.id) && hopeLeft() > 0) choice.experiences.add(experience.id); }) },
        children: [node("span", { text: experience.name }), node("b", { text: signed(experience.value) }), node("small", { text: hopeEach })] }, sheetScope));
      refreshers.push(() => {
        const on = choice.experiences.has(experience.id);
        button.classList.toggle("is-selected", on);
        button.setAttribute("aria-pressed", String(on));
        // Hope has to cover one more before another experience can be added.
        button.disabled = state.pending || (!on && hopeLeft() < 1);
      });
      return button;
    };
    const experienceSection = experiences.length ? node("section", { className: "ve-dh-roll-section ve-dh-roll-experiences", children: [
      node("h4", { text: t(commands, "RollSheet.Experiences", "Experiences") }),
      node("div", { className: "ve-dh-roll-experience-list", children: experiences.map(experienceChip) })
    ] }) : null;

    const hopeLine = duality || hopeCost ? node("p", { className: "ve-dh-roll-hope", attrs: { "aria-live": "polite" } }) : null;
    if (hopeLine) refreshers.push(() => {
      const left = hopeLeft();
      hopeLine.classList.toggle("is-short", left < 0);
      hopeLine.textContent = left < 0 ? t(commands, "RollSheet.HopeShort", "Not enough Hope.") : t(commands, "RollSheet.HopeLeft", "Hope left after this: {value}", { value: number(commands, left) });
    });

    const reactionSwitch = reaction ? control(node("button", { className: "ve-dh-roll-reaction", attrs: { type: "button", role: "switch" }, dataset: { reaction: "toggle" },
      on: { click: pick(() => { choice.reaction = !choice.reaction; }) },
      children: [node("span", { children: [node("strong", { text: t(commands, "RollSheet.Reaction", "Reaction roll") }), node("small", { text: t(commands, "RollSheet.ReactionHint", "Gains no Hope or Fear.") })] }), node("i", { attrs: { "aria-hidden": "true" } })] }, sheetScope)) : null;
    if (reactionSwitch) refreshers.push(() => { reactionSwitch.classList.toggle("is-selected", choice.reaction); reactionSwitch.setAttribute("aria-checked", String(choice.reaction)); });

    const costLine = costs.length ? node("p", { className: "ve-dh-roll-cost", text: t(commands, "RollSheet.Cost", "Cost: {cost}", { cost: costText(costs, commands) }) }) : null;
    const usesLine = usesLeft === null ? null : node("p", { className: `ve-dh-roll-cost${usesLeft ? "" : " is-short"}`, text: t(commands, "RollSheet.UsesLeft", "Uses left: {count}", { count: number(commands, usesLeft) }) });

    const run = async () => {
      if (state.pending || confirm.disabled) return;
      state.pending = true;
      sheet.setAttribute("aria-busy", "true");
      for (const element of controls) element.disabled = true;
      try {
        await submit({ advantage: choice.advantage, experiences: [...choice.experiences], reaction: choice.reaction, targetUuid: choice.target });
        close();
      } catch (error) {
        notifyCharacter(commands, actor.sourceUuid, characterErrorMessage(commands, error, failure || shared(commands, "VEMOBILE.Character.Presenter.FoundryCouldNotCompleteThatRoll", "Foundry could not complete that roll.")), "error");
        if (sheetScope.disposed) return;
        state.pending = false;
        sheet.removeAttribute("aria-busy");
        for (const element of controls) element.disabled = false;
        refresh();
      }
    };
    const confirm = control(node("button", { className: "ve-modal-button is-primary ve-dh-roll-confirm", attrs: { type: "button" }, dataset: { roll: "confirm" }, on: { click: run },
      children: [icon(mode === "roll" ? "fa-dice-d12" : "fa-play"), node("span", { text: mode === "roll" ? t(commands, "RollSheet.Roll", "Roll") : t(commands, "RollSheet.Use", "Use") })] }, sheetScope));
    refreshers.push(() => { confirm.disabled = state.pending || hopeLeft() < 0 || usesLeft === 0; });
    const cancel = control(node("button", { className: "ve-modal-button is-secondary", attrs: { type: "button" }, dataset: { roll: "cancel" }, on: { click: dismiss },
      children: [node("span", { text: shared(commands, "VEMOBILE.Scene.Template.Cancel", "Cancel") })] }, sheetScope));

    const sheet = node("div", {
      className: "ve-item-create-confirm ve-item-delete-confirm ve-dh-roll-sheet",
      attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": `ve-dh-roll-title-${id}` },
      dataset: { mode },
      children: [
        node("h3", { attrs: { id: `ve-dh-roll-title-${id}` }, text: title }),
        targetSection, advantageSection, experienceSection, reactionSwitch, hopeLine, costLine, usesLine,
        node("div", { className: "ve-modal-actions ve-dh-roll-actions", children: [confirm, cancel] })
      ]
    });
    refresh();
    queueMicrotask(() => { if (!sheetScope.disposed) confirm.focus?.({ preventScroll: true }); });
    return sheet;
  }, { stillValid, host });
}

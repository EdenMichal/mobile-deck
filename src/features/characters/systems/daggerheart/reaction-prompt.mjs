// The reaction prompt: Mobile Deck's answer to the system's reaction roll dialog, raised over
// whatever tab is open when the GM rolls the saves on an action card. The player picks advantage
// and experiences as on the roll sheet, rolls or declines, and sees the result in place.
import { icon, node } from "../../../../ui/dom.mjs";
import { characterErrorMessage } from "../../notifications.mjs";
import { signed } from "./sheet-model.mjs";
import { number, shared, t } from "./controls.mjs";
import { promptText } from "./damage-prompt.mjs";

let sequence = 0;

/**
 * Draw the reaction prompt for a DaggerheartReactionPrompt request. `request.roll(choice)` rolls
 * and returns `{ total, success, label }` (null when nothing was rolled). The prompt resolves with
 * that summary on Close, and with null on "Not now".
 */
export function renderReactionPrompt({ request, commands, scope, resolve, layer }) {
  const id = ++sequence;
  layer?.classList?.add?.("ve-daggerheart-layer");
  const choice = { advantage: 0, experiences: new Set() };
  const controls = [];
  const refreshers = [];
  let pending = false;
  let answered = false;
  const answer = (value) => { if (answered) return; answered = true; resolve(value); };
  const hopeLeft = () => Math.max(0, Number(request.hope) || 0) - choice.experiences.size;
  const refresh = () => { for (const update of refreshers) update(); };
  const control = (element) => { controls.push(element); return element; };
  const pick = (change) => () => { if (pending) return; change(); refresh(); };

  const advantageButton = (value, text) => {
    const button = control(node("button", { attrs: { type: "button", role: "radio" }, dataset: { advantage: String(value) },
      on: { click: pick(() => { choice.advantage = value; }) }, children: [node("span", { text })] }, scope));
    refreshers.push(() => { const on = choice.advantage === value; button.classList.toggle("is-selected", on); button.setAttribute("aria-checked", String(on)); });
    return button;
  };
  const experienceChip = (experience) => {
    const hopeEach = t(commands, "RollSheet.HopeEach", "1 Hope");
    const button = control(node("button", { className: "ve-dh-roll-experience", attrs: { type: "button", "aria-label": `${experience.name} ${signed(experience.value)}, ${hopeEach}` }, dataset: { experience: experience.id },
      on: { click: pick(() => { if (!choice.experiences.delete(experience.id) && hopeLeft() > 0) choice.experiences.add(experience.id); }) },
      children: [node("span", { text: experience.name }), node("b", { text: signed(experience.value) }), node("small", { text: hopeEach })] }, scope));
    refreshers.push(() => {
      const on = choice.experiences.has(experience.id);
      button.classList.toggle("is-selected", on);
      button.setAttribute("aria-pressed", String(on));
      button.disabled = pending || (!on && hopeLeft() < 1);
    });
    return button;
  };
  const experiences = request.experiences ?? [];
  const hopeLine = node("p", { className: "ve-dh-roll-hope", attrs: { "aria-live": "polite" } });
  refreshers.push(() => { hopeLine.textContent = t(commands, "RollSheet.HopeLeft", "Hope left after this: {value}", { value: number(commands, hopeLeft()) }); });
  const errorLine = node("p", { className: "ve-dh-roll-hope is-short ve-dh-prompt-hint", attrs: { role: "status", hidden: true } });

  const choose = node("div", { className: "ve-dh-prompt-body", children: [
    node("div", { className: "ve-dh-roll-advantage", attrs: { role: "radiogroup", "aria-label": t(commands, "RollSheet.AdvantageLabel", "Advantage or disadvantage") }, children: [
      advantageButton(1, t(commands, "RollSheet.Advantage", "Advantage")),
      advantageButton(0, t(commands, "RollSheet.Normal", "Normal")),
      advantageButton(-1, t(commands, "RollSheet.Disadvantage", "Disadvantage"))
    ] }),
    experiences.length ? node("section", { className: "ve-dh-roll-section ve-dh-roll-experiences", children: [
      node("h4", { text: t(commands, "RollSheet.Experiences", "Experiences") }),
      node("div", { className: "ve-dh-roll-experience-list", children: experiences.map(experienceChip) })
    ] }) : null,
    experiences.length ? hopeLine : null,
    errorLine
  ] });

  // The result in place of the choices, with one Close button.
  const showResult = (summary) => {
    const lines = [
      node("p", { className: "ve-dh-prompt-result-total", children: [
        node("strong", { text: number(commands, summary.total ?? 0) }),
        summary.label ? node("span", { text: summary.label }) : null
      ] })
    ];
    if (typeof summary.success === "boolean") lines.push(node("p", { className: `ve-dh-prompt-result-outcome ${summary.success ? "is-success" : "is-failure"}`,
      text: summary.success ? promptText(commands, "Reaction.Success", "Success.") : promptText(commands, "Reaction.Failure", "Failure.") }));
    const close = node("button", { className: "ve-modal-button is-primary", attrs: { type: "button" }, dataset: { prompt: "close" },
      on: { click: () => answer(summary) }, children: [node("span", { text: promptText(commands, "Reaction.Close", "Close") })] }, scope);
    const result = node("section", { className: "ve-dh-prompt-result", attrs: { "aria-live": "polite",
      "aria-label": promptText(commands, "Reaction.Result", "{total} {label}", { total: number(commands, summary.total ?? 0), label: summary.label }) }, children: lines });
    choose.replaceWith(result);
    actions.replaceChildren(close);
    queueMicrotask(() => { if (!scope.disposed) close.focus?.({ preventScroll: true }); });
  };

  const run = async () => {
    if (pending) return;
    pending = true;
    sheet.setAttribute("aria-busy", "true");
    for (const element of controls) element.disabled = true;
    errorLine.hidden = true;
    try {
      const summary = await request.roll({ advantage: choice.advantage, experiences: [...choice.experiences] });
      if (scope.disposed) return;
      if (!summary) { answer(null); return; }
      sheet.removeAttribute("aria-busy");
      showResult(summary);
    } catch (error) {
      if (scope.disposed) return;
      errorLine.textContent = characterErrorMessage(commands, error, shared(commands, "VEMOBILE.Character.Presenter.FoundryCouldNotCompleteThatRoll", "Foundry could not complete that roll."));
      errorLine.hidden = false;
      pending = false;
      sheet.removeAttribute("aria-busy");
      for (const element of controls) element.disabled = false;
      refresh();
    }
  };
  const rollButton = control(node("button", { className: "ve-modal-button is-primary ve-dh-roll-confirm", attrs: { type: "button" }, dataset: { prompt: "roll" },
    on: { click: run }, children: [icon("fa-dice-d12"), node("span", { text: promptText(commands, "Reaction.Roll", "Roll") })] }, scope));
  const notNow = control(node("button", { className: "ve-modal-button is-secondary", attrs: { type: "button" }, dataset: { prompt: "decline" },
    on: { click: () => { if (!pending) answer(null); } }, children: [node("span", { text: promptText(commands, "Reaction.NotNow", "Not now") })] }, scope));
  const actions = node("div", { className: "ve-modal-actions ve-dh-roll-actions", children: [rollButton, notNow] });

  const against = request.difficulty === null || request.difficulty === undefined
    ? promptText(commands, "Reaction.NoDifficulty", "{trait} roll, with no difficulty set", { trait: request.traitLabel })
    : promptText(commands, "Reaction.Against", "{trait} against {difficulty}", { trait: request.traitLabel, difficulty: number(commands, request.difficulty) });
  const sheet = node("div", {
    className: "ve-item-create-confirm ve-item-delete-confirm ve-dh-roll-sheet ve-dh-prompt ve-dh-reaction-prompt",
    attrs: { role: "alertdialog", "aria-modal": "true", "aria-labelledby": `ve-dh-reaction-title-${id}`, "aria-describedby": `ve-dh-reaction-against-${id}` },
    children: [
      node("header", { className: "ve-dh-prompt-head", children: [
        node("small", { text: [request.actorName, request.sourceName].filter(Boolean).join(" · ") }),
        node("h3", { attrs: { id: `ve-dh-reaction-title-${id}` }, text: promptText(commands, "Reaction.Title", "Reaction roll") }),
        node("p", { attrs: { id: `ve-dh-reaction-against-${id}` }, text: against })
      ] }),
      choose,
      actions
    ]
  });
  refresh();
  queueMicrotask(() => { if (!scope.disposed) rollButton.focus?.({ preventScroll: true }); });
  return sheet;
}

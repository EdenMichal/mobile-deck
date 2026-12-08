// The death move sheet: pick one of the three moves, confirm it, then read the outcome. When a Risk
// It All leaves a Hope die to split, two steppers divide it between Hit Points and Stress.
// The gateway does the rolling and the writes (src/foundry/systems/daggerheart/death-move.mjs).
import { icon, node } from "../../../../ui/dom.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { characterErrorMessage, notifyCharacter } from "../../notifications.mjs";
import { mountLayer } from "./editors.mjs";
import { can, number, shared, t } from "./controls.mjs";

let sequence = 0;
// Longer than about three lines on a phone: clamped, with a More toggle.
const LONG_DESCRIPTION = 140;

function failed(commands, actor, error, fallback) {
  notifyCharacter(commands, actor.sourceUuid, characterErrorMessage(commands, error, fallback), "error");
}

const plain = (html) => String(html ?? "").replace(/<[^>]*>/gu, " ").replace(/\s+/gu, " ").trim();

/** The banner's button: make the move, or clear the marks a Risk It All left to split. */
export function deathMoveButton(actor, commands, scope) {
  const death = actor.daggerheart?.death;
  if (!death || !can(actor, "deathMove")) return null;
  const clear = Math.max(0, Math.trunc(Number(death.riskToClear) || 0));
  if (!clear && !death.moveAvailable) return null;
  const text = clear ? t(commands, "DeathMove.ClearOpen", "Clear your marks") : t(commands, "DeathMove.Open", "Make your death move");
  return node("button", {
    className: "ve-modal-button is-primary ve-dh-death-move-open", attrs: { type: "button" }, dataset: { deathMove: clear ? "clear" : "open" },
    on: { click: () => openDeathMoveSheet(actor, commands, scope, { clear }) },
    children: [icon(clear ? "fa-eraser" : "fa-skull-crossbones"), node("span", { text })]
  }, scope);
}

/** The sheet. `clear` opens it straight on the split, for a Risk It All already rolled. */
export function openDeathMoveSheet(actor, commands, scope, { clear = 0 } = {}) {
  const moves = actor.daggerheart?.death?.moves ?? [];
  if (!moves.length && !clear) return null;
  const id = ++sequence;
  const titleId = `ve-dh-death-title-${id}`;
  // Once a move is taken the character changes under the sheet: keep it open to show the outcome.
  const flow = { taken: clear > 0 };
  const stillValid = (next) => flow.taken || next.daggerheart?.death?.moveAvailable === true;
  return mountLayer(commands, scope, "death-move", "ve-currency-editor-layer ve-item-delete-layer", ({ scope: sheetScope, state, close, dismiss }) => {
    const sheet = node("div", { className: "ve-item-create-confirm ve-dh-death-sheet", attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": titleId } });
    let stepScope = null;
    const show = (step, children) => {
      stepScope?.dispose();
      stepScope = sheetScope.child(`death-${step}`);
      sheet.dataset.step = step;
      sheet.replaceChildren(...children(stepScope).filter(Boolean));
      queueMicrotask(() => { if (!sheetScope.disposed) sheet.querySelector?.("button:not([disabled])")?.focus?.({ preventScroll: true }); });
    };
    const title = (text) => node("h3", { attrs: { id: titleId }, text });
    const button = (stepScope, label, { primary = false, iconName = "", dataset = {}, disabled = false, click }) => node("button", {
      className: `ve-modal-button ${primary ? "is-primary" : "is-secondary"}`, attrs: { type: "button", disabled }, dataset, on: { click },
      children: [iconName ? icon(iconName) : null, node("span", { text: label })].filter(Boolean)
    }, stepScope);
    const cancel = (stepScope) => button(stepScope, shared(commands, "VEMOBILE.Scene.Template.Cancel", "Cancel"), { dataset: { deathStep: "cancel" }, click: dismiss });
    const closeButton = (stepScope) => button(stepScope, t(commands, "DeathMove.Close", "Close"), { dataset: { deathStep: "close" }, click: close });
    let selected = moves[0]?.id ?? "";
    // Moves whose full description the player opened; kept while the choice is redrawn.
    const expanded = new Set();

    const choose = () => show("choose", (stepScope) => {
      const rows = moves.map((move) => {
        const about = plain(move.description);
        const aboutId = `ve-dh-death-about-${id}-${move.id}`;
        const long = about.length > LONG_DESCRIPTION;
        const open = long && expanded.has(move.id);
        const option = node("button", {
          className: `ve-dh-death-option${move.id === selected ? " is-selected" : ""}`,
          attrs: { type: "button", role: "radio", "aria-checked": String(move.id === selected) }, dataset: { move: move.id },
          on: { click: () => { selected = move.id; choose(); } },
          children: [
            move.img ? node("img", { attrs: { src: move.img, alt: "" } }) : icon("fa-skull"),
            node("span", { children: [
              node("strong", { text: move.name }),
              about ? node("small", { className: "ve-dh-death-about", attrs: { id: aboutId }, text: about }) : null,
              move.automated === false ? node("small", { className: "ve-dh-death-manual", text: t(commands, "DeathMove.NotAutomated", "This world resolves it by hand. Only the roll is made.") }) : null
            ].filter(Boolean) })
          ]
        }, stepScope);
        // The rulebook text runs long: three lines, and the rest a tap away.
        const more = long ? node("button", {
          className: "ve-dh-death-more", attrs: { type: "button", "aria-expanded": String(open), "aria-controls": aboutId,
            "aria-label": t(commands, "DeathMove.MoreLabel", "Full text of {move}", { move: move.name }) },
          dataset: { more: move.id },
          on: { click: (event) => {
            const now = !expanded.has(move.id);
            if (now) expanded.add(move.id); else expanded.delete(move.id);
            const button = event.currentTarget;
            button.setAttribute("aria-expanded", String(now));
            button.textContent = now ? t(commands, "DeathMove.Less", "Less") : t(commands, "DeathMove.More", "More");
            button.closest?.(".ve-dh-death-choice")?.classList.toggle("is-expanded", now);
          } },
          text: open ? t(commands, "DeathMove.Less", "Less") : t(commands, "DeathMove.More", "More")
        }, stepScope) : null;
        return node("div", { className: `ve-dh-death-choice${open ? " is-expanded" : ""}`, dataset: { move: move.id }, children: [option, more].filter(Boolean) });
      });
      return [
        title(t(commands, "DeathMove.Title", "Choose your death move")),
        node("div", { className: "ve-dh-death-options", attrs: { role: "radiogroup", "aria-labelledby": titleId }, children: rows }),
        node("div", { className: "ve-modal-actions", children: [
          button(stepScope, t(commands, "DeathMove.Next", "Next"), { primary: true, dataset: { deathStep: "next" }, disabled: !selected, click: () => { if (selected) confirm(); } }),
          cancel(stepScope)
        ] })
      ];
    });

    const confirm = () => show("confirm", (stepScope) => {
      const move = moves.find((entry) => entry.id === selected);
      const take = button(stepScope, t(commands, "DeathMove.Confirm", "Take {move}", { move: move.name }), { primary: true, iconName: "fa-skull-crossbones", dataset: { deathStep: "take" }, click: async () => {
        if (state.pending) return;
        state.pending = true;
        sheet.setAttribute("aria-busy", "true");
        for (const control of sheet.querySelectorAll("button")) control.disabled = true;
        let output = null;
        // The outcome (Unconscious, Dead) reaches the sheet before the command resolves: keep it open meanwhile.
        flow.taken = true;
        try {
          output = await commands.execute(ACTOR_COMMANDS.TAKE_DAGGERHEART_DEATH_MOVE, { actorSourceUuid: actor.sourceUuid, move: move.id });
        } catch (error) {
          failed(commands, actor, error, t(commands, "DeathMove.Failed", "The death move could not be made."));
        }
        if (!output?.outcome) flow.taken = false;
        if (sheetScope.disposed) return;
        state.pending = false;
        sheet.removeAttribute("aria-busy");
        // A closed roll dialog takes no move: back to the choice.
        if (!output?.outcome) return confirm();
        result(move, output);
      } });
      return [
        title(move.name),
        node("p", { className: "ve-dh-death-warning", text: t(commands, "DeathMove.ConfirmHint", "Take this move. It cannot be undone.") }),
        move.automated === false ? node("p", { className: "ve-dh-death-manual", text: t(commands, "DeathMove.NotAutomated", "This world resolves it by hand. Only the roll is made.") }) : null,
        node("div", { className: "ve-modal-actions", children: [
          take,
          button(stepScope, t(commands, "DeathMove.Back", "Back"), { dataset: { deathStep: "back" }, click: choose })
        ] })
      ];
    });

    const dice = (output) => {
      if (output.move === "riskItAll" && output.fear !== null && output.fear !== undefined) {
        return output.critical ? t(commands, "DeathMove.Critical", "Critical: Hope {hope}, Fear {fear}", { hope: number(commands, output.die), fear: number(commands, output.fear) })
          : t(commands, "DeathMove.HopeFear", "Hope {hope}, Fear {fear}", { hope: number(commands, output.die), fear: number(commands, output.fear) });
      }
      return output.move === "avoidDeath" ? t(commands, "DeathMove.HopeDie", "Hope die {value}", { value: number(commands, output.die) }) : "";
    };

    const result = (move, output) => {
      if (output.outcome === "choose" && output.clear > 0) return split(Math.trunc(output.clear), [dice(output), output.result]);
      show("result", (stepScope) => [
        title(move.name),
        dice(output) ? node("p", { className: "ve-dh-death-dice", text: dice(output) }) : null,
        node("p", { className: "ve-dh-death-outcome", dataset: { outcome: output.outcome },
          text: output.result || t(commands, "DeathMove.Rolled", "Settle the rest of the move with your GM.") }),
        node("div", { className: "ve-modal-actions", children: [closeButton(stepScope)] })
      ]);
    };

    // Up to `amount` marks off Hit Points and Stress, each no more than is marked.
    const split = (amount, lines = []) => show("clear", (stepScope) => {
      const resources = actor.daggerheart?.resources ?? {};
      const marked = (key) => Math.max(0, Math.trunc(Number(resources[key]?.value) || 0));
      const picked = { hitPoints: 0, stress: 0 };
      const left = node("p", { className: "ve-dh-death-left" });
      const steppers = [];
      const submit = button(stepScope, t(commands, "DeathMove.Clear", "Clear marks"), { primary: true, iconName: "fa-eraser", dataset: { deathStep: "clear" }, disabled: true, click: async () => {
        if (state.pending || picked.hitPoints + picked.stress === 0) return;
        state.pending = true;
        sheet.setAttribute("aria-busy", "true");
        for (const control of sheet.querySelectorAll("button")) control.disabled = true;
        try {
          await commands.execute(ACTOR_COMMANDS.SETTLE_DAGGERHEART_RISK, { actorSourceUuid: actor.sourceUuid, ...picked });
          close();
        } catch (error) {
          failed(commands, actor, error, t(commands, "DeathMove.ClearFailed", "The marks could not be cleared."));
          if (sheetScope.disposed) return;
          state.pending = false;
          sheet.removeAttribute("aria-busy");
          refresh();
        }
      } });
      const refresh = () => {
        const total = picked.hitPoints + picked.stress;
        left.textContent = t(commands, "DeathMove.ClearLeft", "{count} left to clear", { count: number(commands, amount - total) });
        for (const { key, less, more, value } of steppers) {
          value.textContent = number(commands, picked[key]);
          less.disabled = picked[key] === 0;
          more.disabled = total >= amount || picked[key] >= marked(key);
        }
        submit.disabled = total === 0;
      };
      const rows = ["hitPoints", "stress"].map((key) => {
        const label = resources[key]?.label || t(commands, `Resources.${key}`, key === "hitPoints" ? "Hit Points" : "Stress");
        const step = (delta) => {
          const room = amount - picked.hitPoints - picked.stress;
          picked[key] = Math.max(0, Math.min(picked[key] + delta, marked(key), picked[key] + room));
          refresh();
        };
        const less = node("button", { attrs: { type: "button", "aria-label": shared(commands, "VEMOBILE.Character.Presenter.Decrease", "Decrease {denomination}", { denomination: label }) }, dataset: { clear: key, step: "-1" }, on: { click: () => step(-1) }, children: [icon("fa-minus")] }, stepScope);
        const more = node("button", { attrs: { type: "button", "aria-label": shared(commands, "VEMOBILE.Character.Presenter.Increase", "Increase {denomination}", { denomination: label }) }, dataset: { clear: key, step: "1" }, on: { click: () => step(1) }, children: [icon("fa-plus")] }, stepScope);
        const value = node("output", { attrs: { "aria-live": "polite" } });
        steppers.push({ key, less, more, value });
        return node("div", { className: "ve-currency-editor-row ve-dh-death-clear-row", dataset: { clear: key }, children: [
          node("span", { children: [node("strong", { text: label }), node("small", { text: t(commands, "DeathMove.Marked", "{count} marked", { count: number(commands, marked(key)) }) })] }),
          less, value, more
        ] });
      });
      refresh();
      return [
        title(t(commands, "DeathMove.ChooseClear", "Clear up to {count} marks", { count: number(commands, amount) })),
        ...lines.filter(Boolean).map((line) => node("p", { className: "ve-dh-death-outcome", text: line })),
        node("div", { className: "ve-currency-editor-rows", children: rows }),
        left,
        node("div", { className: "ve-modal-actions", children: [submit, closeButton(stepScope)] })
      ];
    });

    if (clear > 0) split(clear);
    else choose();
    return sheet;
  }, { stillValid });
}

// What follows an action in the action card: who was hit, and Mobile Deck's own buttons to roll
// the damage or healing and to apply it. The gateway reads the state from the action's chat
// message and hands it over each time the card is drawn; the system's own card buttons and
// target rows are switched off there, because they need the canvas.
import { icon, node } from "../../../../ui/dom.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { characterErrorMessage, notifyCharacter } from "../../notifications.mjs";
import { t } from "./controls.mjs";

function targetRows(state, commands) {
  if (!state.hasRoll || !state.targets.length) return null;
  return node("ul", { className: "ve-dh-follow-up-targets", attrs: { "aria-label": t(commands, "FollowUp.Targets", "Targets") }, children: state.targets.map((target) => node("li", {
    dataset: { hit: String(target.hit === true) },
    children: [
      node("span", { className: "ve-sheet-item-art", children: [target.img ? node("img", { attrs: { src: target.img, alt: "" } }) : icon("fa-user")] }),
      node("strong", { text: target.name }),
      node("b", { text: target.hit === true ? t(commands, "FollowUp.Hit", "Hit") : t(commands, "FollowUp.Miss", "Miss") })
    ]
  })) });
}

/** Add the follow-up bar to an action session modal. It fills in once the gateway has drawn the card. */
export function attachDamageFollowUp(modal, actor, commands, scope) {
  const section = modal?.querySelector?.(".ve-action-session");
  const host = modal?.querySelector?.(".ve-action-session-messages");
  if (!section || !host || !actor) return;
  const bar = node("div", { className: "ve-dh-follow-up", attrs: { hidden: true } });
  const footer = Array.from(section.children).find((child) => child.tagName === "FOOTER");
  if (footer) section.insertBefore(bar, footer); else section.append(bar);
  // Applying twice would double the damage, so the button goes once it has worked.
  const applied = new Set();
  let barScope = null;

  const draw = (state) => {
    barScope?.dispose();
    barScope = null;
    if (scope.disposed || !state) { bar.replaceChildren(); bar.hidden = true; return; }
    const drawScope = barScope = scope.child("daggerheart-follow-up");
    const healing = state.kind === "healing";
    const send = (command, failure, done = () => {}) => async (event) => {
      const button = event.currentTarget;
      if (drawScope.disposed || button.disabled) return;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      try {
        await commands.execute(command, { actorSourceUuid: actor.sourceUuid, messageId: state.messageId });
        done();
      } catch (error) {
        if (!scope.disposed) notifyCharacter(commands, actor.sourceUuid, characterErrorMessage(commands, error, failure), "error");
      } finally {
        if (!drawScope.disposed) { button.disabled = false; button.removeAttribute("aria-busy"); }
      }
    };
    const action = (name, iconName, text, handler) => node("button", { className: "ve-modal-button is-primary ve-dh-follow-up-button", attrs: { type: "button" }, dataset: { followUp: name },
      on: { click: handler }, children: [icon(iconName), node("span", { text })] }, drawScope);
    const note = (text) => node("p", { className: "ve-dh-follow-up-note", text });
    let control = null;
    if (state.canRollDamage) {
      control = action("roll", "fa-dice", healing ? t(commands, "FollowUp.RollHealing", "Roll healing") : t(commands, "FollowUp.RollDamage", "Roll damage"),
        send(ACTOR_COMMANDS.ROLL_DAGGERHEART_DAMAGE, t(commands, "FollowUp.RollFailed", "That could not be rolled.")));
    } else if (state.rolled && applied.has(state.messageId)) {
      control = note(healing ? t(commands, "FollowUp.HealingApplied", "Healing applied.") : t(commands, "FollowUp.DamageApplied", "Damage applied."));
    } else if (state.rolled && state.canApplyDamage) {
      control = action("apply", healing ? "fa-heart" : "fa-burst", healing ? t(commands, "FollowUp.ApplyHealing", "Apply healing") : t(commands, "FollowUp.ApplyDamage", "Apply damage"),
        send(ACTOR_COMMANDS.APPLY_DAGGERHEART_DAMAGE, t(commands, "FollowUp.ApplyFailed", "That could not be applied."), () => { applied.add(state.messageId); draw(state); }));
    } else if (state.rolled && state.kind) {
      control = note(healing ? t(commands, "FollowUp.GmAppliesHealing", "The GM applies the healing from the chat.") : t(commands, "FollowUp.GmAppliesDamage", "The GM applies the damage from the chat."));
    }
    const children = [targetRows(state, commands), control].filter(Boolean);
    bar.replaceChildren(...children);
    bar.hidden = children.length === 0;
    bar.dataset.kind = state.kind;
  };

  host.__veDaggerheartFollowUp = draw;
  scope.own(() => { barScope?.dispose(); delete host.__veDaggerheartFollowUp; bar.remove(); });
}

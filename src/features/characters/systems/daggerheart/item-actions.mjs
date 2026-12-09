// Using an item's action from the sheet: the buttons on the Actions, Cards and Features tabs.
// A tap reads the action fresh (does it roll, what does it cost, who can it target), then
// opens the roll sheet, or runs the action straight away when there is nothing to choose or pay.
import { icon, node } from "../../../../ui/dom.mjs";
import { ACTOR_COMMANDS } from "../../../../kernel/command-names.mjs";
import { characterErrorMessage, notifyCharacter } from "../../notifications.mjs";
import { can, current, number, shared, t } from "./controls.mjs";
import { openRollSheet } from "./roll-sheet.mjs";
import { actionShortcut } from "./shortcut-hold.mjs";
import { actionGroups } from "./sheet-model.mjs";

/** The item is still in play (an equipped weapon, a loadout card, a feature, a consumable) and still has this action. */
export function actionInPlay(actor, itemId, actionId) {
  return actionGroups(actor?.daggerheart).some((group) => group.items.some((item) => item.itemId === itemId && item.actions.some((entry) => entry.id === actionId)));
}

const useFailed = (commands) => shared(commands, "VEMOBILE.Character.Errors.ItemUseFailed", "The item could not be used.");

/** Send USE_ITEM and open the action's card, or show the roll when no card opens. Rejects when the gateway refuses.
 * `origin` is where the card opens: "character" from the sheet, "scene" from the quickbar. */
export async function runAction({ owner, action, facts, choices, actor, commands, scope, origin = "character" }) {
  let opened = "";
  // The card can arrive before the command resolves; open each one once, for the Actor still in view.
  const onActionSession = (session) => {
    const id = String(session?.rootMessageId ?? "");
    if (!id || id === opened || !current(commands, actor, scope)) return;
    opened = id;
    commands.openActionSession?.(session, origin);
  };
  const output = await commands.execute(ACTOR_COMMANDS.USE_ITEM, {
    actorSourceUuid: actor.sourceUuid, itemId: owner.itemId, actionId: action.id,
    ...(choices.targetUuid ? { targetUuid: choices.targetUuid } : {}),
    ...(facts.roll === "duality" ? { advantage: choices.advantage, experiences: choices.experiences } : {}),
    ...(!facts.roll && (facts.costs.length || facts.uses) ? { confirmedCost: true } : {})
  }, { onActionSession }) ?? {};
  if (!current(commands, actor, scope)) return;
  if (output.actionSession) onActionSession(output.actionSession);
  // The card shows the roll, and the sheet behind it stands still while it is open: a result
  // sent now would only pop up after the card is closed. So the overlay is for a roll with no card.
  const cardShown = Boolean(opened) && commands.readActionSummaryPreferences?.().showActionSummaries !== false;
  if (facts.roll && output.rollResult && !cardShown) commands.showRollResult?.({ label: action.type === "attack" ? owner.name : action.name, ...output.rollResult });
}

/** The action asks something before it runs: a roll, a target, a cost or a use to confirm. */
export function actionNeedsSheet(facts) {
  return Boolean(facts.roll || facts.targeted || facts.costs.length || facts.uses);
}

/** The roll sheet for one action, from its freshly read item menu. Returns the mounted layer, or null. */
export function openActionSheet({ owner, action, facts, menu, actor, commands, scope, origin = "character" }) {
  const title = owner.name && owner.name !== action.name ? `${owner.name}: ${action.name}` : action.name;
  return openRollSheet({
    title, mode: facts.roll ? "roll" : "use", duality: facts.roll === "duality", advantage: facts.advantage ?? 0,
    targets: facts.targeted ? menu.targets ?? [] : null, costs: facts.costs, uses: facts.uses, failure: useFailed(commands),
    stillValid: (next) => actionInPlay(next, owner.itemId, action.id),
    submit: (choices) => runAction({ owner, action, facts, choices, actor, commands, scope, origin })
  }, actor, commands, scope);
}

/** Use an action with nothing to choose: no advantage, no experiences, no target. */
export const NO_CHOICES = Object.freeze({ advantage: 0, experiences: Object.freeze([]), reaction: false, targetUuid: "" });

/** One tap on an action button. */
async function useAction(owner, action, actor, commands, scope, button) {
  if (scope.disposed || button.disabled) return;
  const fail = (error) => { if (current(commands, actor, scope)) notifyCharacter(commands, actor.sourceUuid, characterErrorMessage(commands, error, useFailed(commands)), "error"); };
  let menu;
  try { menu = commands.readCharacterItemMenu({ actorSourceUuid: actor.sourceUuid, itemId: owner.itemId, actionId: action.id }); }
  catch (error) { fail(error); return; }
  const facts = menu?.action;
  if (!facts || facts.unavailable) { fail(null); return; }
  const base = { owner, action, facts, actor, commands, scope };
  if (actionNeedsSheet(facts)) {
    openActionSheet({ ...base, menu });
    return;
  }
  // Nothing to choose and nothing to pay.
  button.disabled = true;
  button.classList.add("is-pending");
  button.setAttribute("aria-busy", "true");
  try { await runAction({ ...base, choices: NO_CHOICES }); }
  catch (error) { fail(error); }
  finally {
    if (!scope.disposed && button.isConnected !== false) { button.disabled = false; button.classList.remove("is-pending"); button.removeAttribute("aria-busy"); }
  }
}

// Why a spent or unaffordable action is disabled, by the record's `blocked` reason.
function blockedText(commands, reason) {
  switch (reason) {
    case "uses": return t(commands, "Blocked.uses", "No uses left");
    case "hope": return t(commands, "Blocked.hope", "Not enough Hope");
    case "stress": return t(commands, "Blocked.stress", "Not enough Stress");
    case "hitPoints": return t(commands, "Blocked.hitPoints", "Not enough Hit Points");
    case "armor": return t(commands, "Blocked.armor", "No Armor Slots left");
    case "quantity": return t(commands, "Blocked.quantity", "None left");
    default: return "";
  }
}

/** One button per action. An action that needs the scene is drawn disabled and says so, and so is
 * one that is spent or cannot be paid now. An action with limited uses shows how many are left. */
export function actionButtons(owner, actor, commands, scope) {
  const allowed = can(actor, "useItem", owner.itemId);
  return (owner.actions ?? []).map((action) => {
    const unavailable = action.unavailable === true;
    const reason = unavailable ? "" : blockedText(commands, action.blocked);
    const left = action.uses ? Math.max(0, Number(action.uses.max) - Number(action.uses.value)) : null;
    const note = unavailable ? t(commands, "FoundrySheetOnly", "Foundry sheet only")
      : reason || (left === null ? "" : t(commands, "UsesLeft", "{count} left", { count: number(commands, left) }));
    const label = unavailable
      ? t(commands, "ActionNeedsScene", "{action} needs the scene. Use it from the Foundry sheet.", { action: action.name })
      : t(commands, "UseAction", "Use {action} ({item})", { action: action.name, item: owner.name });
    return node("button", {
      className: `ve-dh-action-button${unavailable ? " is-unavailable" : ""}${reason ? " is-blocked" : ""}`,
      attrs: { type: "button", disabled: !allowed || unavailable || Boolean(reason), "aria-label": reason ? `${label}. ${reason}` : label },
      dataset: { itemId: owner.itemId, actionId: action.id, actionType: action.type ?? "", unavailable: String(unavailable), blocked: reason ? action.blocked : "",
        // Hold to add it to the quickbar (shortcut-hold.mjs); an action that needs the scene cannot go there.
        ...(unavailable ? {} : { dhShortcut: actionShortcut(owner, action) }) },
      on: { click: (event) => useAction(owner, action, actor, commands, scope, event.currentTarget) },
      children: [
        icon(unavailable || reason ? "fa-ban" : action.type === "attack" ? "fa-burst" : "fa-play"),
        node("span", { text: action.name }),
        note ? node("small", { text: note }) : null
      ]
    }, scope);
  });
}

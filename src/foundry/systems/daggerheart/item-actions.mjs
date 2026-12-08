/** Using an item's action from Mobile Deck: a weapon attack, a domain card or feature action, a
 * consumable. The roll sheet's choices arrive in the payload and go to the system through a
 * dialog class of our own, so its roll dialog never opens. Costs are the system's to apply:
 * action.use settles `config.resourceUpdates` itself (data/action/baseAction.mjs:241). */
import { actionFacts, resolveAction } from "./action-facts.mjs";
import { applyOwnResources, assertHope, queuedResources, rollChoices } from "./roll-support.mjs";
import { embeddedItem, fail, gmConnected, isCharacter, number, resourceState, rollAutomation, text, unavailable } from "./system-data.mjs";
import { resolveTarget } from "./target-candidates.mjs";

const NO_CHOICES = Object.freeze({ advantage: null, experiences: Object.freeze([]) });
const cannotPay = () => fail("INVALID_STATE", "VEMOBILE.DAGGERHEART.NotEnoughResources", "You cannot pay this action's cost.");

/** ACTOR_COMMANDS.USE_ITEM: `{ itemId, actionId, targetUuid?, advantage?, experiences?, confirmedCost? }`.
 * `targetUuid` is one of the action's current target candidates. `advantage` and `experiences`
 * apply to a duality roll and are ignored otherwise. An action with no roll and a cost or
 * limited uses runs only with `confirmedCost: true`, after the sheet has shown the cost. */
export async function useItemAction(actor, payload, context) {
  if (!isCharacter(actor)) unavailable();
  const item = embeddedItem(actor, payload?.itemId);
  const action = resolveAction(item, payload?.actionId);
  const facts = actionFacts(action, item, actor);
  if (facts.unavailable) {
    fail("CAPABILITY_UNAVAILABLE", "VEMOBILE.DAGGERHEART.ActionNeedsScene", "This action needs the scene. Use it from the Foundry sheet.");
  }
  // A vault card is out of play.
  if (typeof action.use !== "function" || (item.type === "domainCard" && item.system?.inVault === true)) unavailable();
  const game = globalThis.game;
  // A countdown is the GM's to change, and the system only warns when none is connected.
  if (facts.type === "countdown" && !gmConnected(game)) fail("CAPABILITY_UNAVAILABLE", "VEMOBILE.DAGGERHEART.NeedsGm", "This action needs a GM online.");
  const targetUuid = resolveTarget(actor, facts, payload?.targetUuid, game);
  const choices = facts.roll === "duality" ? rollChoices(actor, payload) : NO_CHOICES;
  assertAffordable(actor, item, facts, choices.experiences.length);
  if (!facts.roll && (facts.costs.length || facts.uses) && payload?.confirmedCost !== true) {
    fail("INVALID_INPUT", "VEMOBILE.DAGGERHEART.ConfirmCost", "Confirm this action's cost before using it.");
  }
  context?.assertCurrent?.();
  const state = { applied: false, refused: false };
  // The system flips `dialog.configure` for an action roll while its roll automation is on, so
  // pass the value that ends up true: our dialog class then runs and nothing native opens.
  const dialog = facts.roll
    ? { class: prefilledRoll(actor, action, choices, state, game), configure: !rollAutomation(game) }
    : { configure: false };
  // Without a roll the system would ask for the cost in a dialog of its own; Shift skips it.
  const event = facts.roll ? {} : { shiftKey: true };
  const release = countUse(action);
  let config;
  try { config = await action.use(event, { ...(targetUuid ? { targetUuid } : {}), dialog }); }
  finally { release(); }
  if (state.refused) cannotPay();
  // The system refused (it has warned why) or a hook cancelled the action.
  if (!config) return null;
  // The system sent the resource changes to a GM; with none connected they were dropped, apart
  // from armor, which it writes directly. Write this actor's own share here.
  if (!gmConnected(game)) await applyOwnResources(actor, queuedResources(config.resourceUpdates), { armor: false, items: true });
  return Object.freeze({
    message: config.message ?? null,
    itemId: String(item.id),
    actionId: facts.id,
    targets: Object.freeze(targetResults(config))
  });
}

// The system spends a use only where its dialog has ticked the uses box: UsesField.execute reads
// `config.uses.enabled`, which the dialog's form sets. No dialog opens here, so tick it as the
// system builds the config. Returns the function that stops listening.
function countUse(action) {
  const hooks = globalThis.Hooks;
  if (typeof hooks?.on !== "function" || typeof hooks.off !== "function") return () => {};
  const name = `${text(globalThis.CONFIG?.DH?.id) || "daggerheart"}.preUseAction`;
  const id = hooks.on(name, (used, config) => { if (used === action && config?.uses) config.uses.enabled = true; });
  return () => hooks.off(name, id);
}

/** The dialog class handed to the system for one use. It stands in for the roll dialog: applies
 * the choices to the action roll, and lets a damage roll made in the same use through unchanged. */
function prefilledRoll(actor, action, choices, state, game) {
  return class MobileDeckPrefilledRoll {
    static async configure(roll, config) {
      // A damage roll carries its formulas as a list (fields/action/damageField.mjs:58-66).
      const actionRoll = config?.roll && !Array.isArray(config.roll);
      if (actionRoll && !state.applied) {
        state.applied = true;
        if (!config.roll.lite) applyChoices(actor, roll, config, choices);
        if (!systemSaysAffordable(action, config, game)) { state.refused = true; return false; }
      }
      // The dialog builds the formula when it is shown (dice/damageRoll.mjs:17, d20RollDialog.mjs).
      roll?.constructFormula?.(config);
      return config;
    }
  };
}

function applyChoices(actor, roll, config, choices) {
  if (choices.advantage !== null) config.roll.advantage = choices.advantage;
  // The native dialog picks the character's own advantage or disadvantage die (d20RollDialog.mjs:179-185).
  const rules = config.data?.rules?.roll ?? {};
  const faces = Number.parseInt(config.roll.advantage === 1 ? rules.defaultAdvantageDice : config.roll.advantage === -1 ? rules.defaultDisadvantageDice : "", 10);
  if (roll && Number.isFinite(faces)) roll.advantageFaces = faces;
  config.experiences = [...choices.experiences];
  // One Hope each, in the shape the cost workflow reads after calcCosts (fields/action/costField.mjs).
  config.costs = [...(config.costs ?? []), ...choices.experiences.map(id => ({
    extKey: id, key: "hope", value: 1, name: text(actor.system?.experiences?.[id]?.name), scale: 0, step: 1, total: 1, enabled: true
  }))];
}

// The system's own affordability checks, when its API is reachable. Our pre-check has already run.
function systemSaysAffordable(action, config, game) {
  try {
    const fields = game?.system?.api?.fields?.ActionFields;
    if (typeof fields?.CostField?.hasCost === "function" && !fields.CostField.hasCost.call(action, config.costs ?? [])) return false;
    if (typeof fields?.UsesField?.hasUses === "function" && !fields.UsesField.hasUses.call(action, config.uses ?? null)) return false;
  } catch { /* An unreadable check does not block the roll. */ }
  return true;
}

// Refuse with a reason of our own before the system is called: its warning may not show on a phone.
function assertAffordable(actor, item, facts, experienceCount) {
  if (facts.uses && facts.uses.value + 1 > facts.uses.max) fail("INVALID_STATE", "VEMOBILE.DAGGERHEART.NoUsesLeft", "This action has no uses left.");
  const own = key => facts.costs.filter(cost => cost.key === key && !cost.item).reduce((sum, cost) => sum + cost.value, 0);
  assertHope(actor, own("hope") + experienceCount);
  for (const key of ["stress", "hitPoints", "armor"]) {
    const cost = own(key);
    if (!cost) continue;
    const resource = resourceState(actor, key);
    if (!resource || resource.value + cost > resource.max) cannotPay();
  }
  const quantity = facts.costs.filter(cost => cost.key === "quantity" && cost.item).reduce((sum, cost) => sum + cost.value, 0);
  if (quantity && Math.trunc(number(item.system?.quantity)) < quantity) cannotPay();
}

// Who the action was aimed at, and whether a roll hit them.
function targetResults(config) {
  const rolled = config.hasRoll === true;
  return (Array.isArray(config.targets) ? config.targets : []).slice(0, 20).map(target => Object.freeze({
    name: text(target?.name).slice(0, 100), img: text(target?.img), ...(rolled && typeof target?.hit === "boolean" ? { hit: target.hit } : {})
  }));
}

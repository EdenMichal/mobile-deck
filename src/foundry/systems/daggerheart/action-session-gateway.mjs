import { resolveActorSource } from "../../character-source.mjs";
import { canOwn } from "../../command-support.mjs";
import { canRevealDaggerheartMessage, daggerheartMessageReferencesItem, messageFromActor } from "./action-messages.mjs";
import { damageFollowUp } from "./damage-follow-up.mjs";

// Parts of the system's card that reach for the canvas when touched (documents/chatMessage.mjs:128-160,
// 256-340): target rows, reaction-roll and target-selection buttons, area placement, and the
// inline roll buttons of enriched text. The damage buttons are here too, because Mobile Deck
// draws its own from the follow-up state.
const INERT_PARTS = [
  ".roll-target", ".token-target-container", ".target-save", ".roll-all-save-button", ".button-target-selection",
  ".action-areas", ".duality-action-damage", ".damage-button", ".duality-roll-button", ".enriched-damage-button"
].join(", ");

// A copy has none of the system's listeners. It stays in the card, marked for the styles to dim or hide.
function neutralise(card) {
  for (const part of Array.from(card.querySelectorAll?.(INERT_PARTS) ?? [])) {
    if (typeof part.cloneNode !== "function" || !part.parentNode) continue;
    const copy = part.cloneNode(true);
    copy.classList?.add("ve-dh-inert");
    copy.setAttribute?.("aria-disabled", "true");
    copy.setAttribute?.("tabindex", "-1");
    if ("disabled" in copy) copy.disabled = true;
    part.replaceWith(copy);
  }
}

/** Host Daggerheart's rendered cards. renderHTML runs the system's own renderChatMessageHTML
 * listeners and visibility filters; the parts that need the canvas are then switched off.
 * After every render the host's `__veDaggerheartFollowUp` callback, when the sheet has set one,
 * receives the damage follow-up state of the last card that deals damage or healing (or null). */
export function createDaggerheartActionSessionGateway({ getGame = () => globalThis.game } = {}) {
  return Object.freeze({ /* Render this Actor's Daggerheart action messages only while the captured owner context remains current. */ async mount(host, session, scope, { onCompactVisibility = () => {} } = {}) {
    const game = getGame();
    const world = game?.world?.id;
    const user = game?.user?.id;
    const source = session?.actorSourceUuid || `Actor.${session?.actorId}`;
    const actor = resolveActorSource(source, { game });
    const ids = new Set([session?.rootMessageId, ...(session?.messageIds ?? [])].filter(Boolean));
    let queue = Promise.resolve();
    // Confirm the original game, world, user and scope still own this render request.
    const current = () => !scope.disposed && getGame() === game && game.world?.id === world && game.user?.id === user
      && resolveActorSource(source, { game }) === actor && canOwn(actor, game.user);
    // A session opened without an item (a trait roll) takes the actor's own messages.
    const belongs = message => messageFromActor(message, actor)
      && (!session?.itemId || daggerheartMessageReferencesItem(message, session.itemId)) && canRevealDaggerheartMessage(message, game);
    const publish = followUp => {
      try { host.__veDaggerheartFollowUp?.(followUp); }
      catch (error) { console.warn("Mobile Deck | Daggerheart follow-up failed", error); }
    };
    const clear = () => { host.replaceChildren(); publish(null); };
    const render = async () => {
      if (!current()) { clear(); return; }
      const elements = [];
      let followUp = null;
      for (const message of Array.from(game.messages ?? [])) {
        if (!ids.has(message.id) || !belongs(message)) continue;
        const element = await message.renderHTML();
        if (!current()) { clear(); return; }
        if (!belongs(message)) continue;
        const card = element?.jquery ? element[0] : element;
        if (!card?.classList) continue;
        card.classList.add("ve-action-session-message");
        neutralise(card);
        elements.push(card);
        const state = damageFollowUp(message, actor, game);
        if (state.kind || state.targets.length) followUp = state;
      }
      if (!current()) return;
      host.replaceChildren(...elements);
      onCompactVisibility(elements.length > 0);
      publish(followUp);
    };
    // Serialize rerender requests so message updates cannot overlap or replace newer results.
    const schedule = () => { queue = queue.then(render).catch(error => console.warn("Mobile Deck | Daggerheart card rendering failed", error)); return queue; };
    // ve-native-cards opts the host out of the dnd5e card styling; the system scopes its
    // own chat styles under `.daggerheart .chat-message`, so the host carries that class.
    host.classList.add("chat-popout", "themed", "daggerheart", "ve-native-cards");
    scope.own(() => host.replaceChildren());
    scope.hook("createChatMessage", message => {
      if (session?.itemId && belongs(message)) { ids.add(message.id); void schedule(); }
    });
    for (const hook of ["updateChatMessage", "deleteChatMessage"]) scope.hook(hook, message => {
      if (ids.has(message.id)) void schedule();
    });
    // Who may apply damage changes with the GM's presence.
    scope.hook("userConnected", () => { void schedule(); });
    for (const hook of ["updateActor", "deleteActor", "updateToken", "deleteToken", "updateUser"]) scope.hook(hook, () => { if (!current()) clear(); });
    await schedule();
    return Object.freeze({ ok: current() });
  } });
}

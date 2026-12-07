import { resolveActorSource, speakerMatchesActor } from "../../character-source.mjs";
import { canOwn } from "../../command-support.mjs";
import { canRevealDaggerheartMessage, daggerheartMessageReferencesItem } from "./action-messages.mjs";

/** Host Daggerheart's rendered cards intact. renderHTML runs the system's own
 * renderChatMessageHTML listeners (damage, reaction and effect buttons) and visibility filters. */
export function createDaggerheartActionSessionGateway({ getGame = () => globalThis.game } = {}) {
  return Object.freeze({ /* Render this Actor's Daggerheart action messages only while the captured owner context remains current. */ async mount(host, session, scope) {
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
    const belongs = message => speakerMatchesActor(message, actor)
      && (!session?.itemId || daggerheartMessageReferencesItem(message, session.itemId)) && canRevealDaggerheartMessage(message, game);
    const render = async () => {
      if (!current()) { host.replaceChildren(); return; }
      const elements = [];
      for (const message of Array.from(game.messages ?? [])) {
        if (!ids.has(message.id) || !belongs(message)) continue;
        const element = await message.renderHTML();
        if (!current()) { host.replaceChildren(); return; }
        if (!belongs(message)) continue;
        const card = element?.jquery ? element[0] : element;
        if (card?.classList) { card.classList.add("ve-action-session-message"); elements.push(card); }
      }
      if (current()) host.replaceChildren(...elements);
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
    for (const hook of ["updateActor", "deleteActor", "updateToken", "deleteToken", "updateUser"]) scope.hook(hook, () => { if (!current()) host.replaceChildren(); });
    await schedule();
    return Object.freeze({ ok: current() });
  } });
}

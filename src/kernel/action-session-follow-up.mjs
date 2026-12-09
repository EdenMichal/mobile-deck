/**
 * The kernel's `attachActionSessionFollowUp`: what a system adds under the Scene's action card, as its
 * sheet does on the Characters tab (Daggerheart: Roll damage and Apply damage). The handler is the
 * system sheet entry's `actionSessionFollowUp(modal, actor, commands, scope)`; systems without one
 * (dnd5e, pf2e) leave the card as it was.
 *
 * The Actor is the session's, or else the one the Scene acts for. The handler's character notices
 * go to `notify`, because the sheet's own notice only shows on the Characters tab.
 * @returns {(modal: Element, session: object, scope: object) => void}
 */
export function createActionSessionFollowUp({ readState, resolveHandler, notify, getCommands }) {
  return (modal, session, scope) => {
    if (!modal || !session || scope?.disposed) return;
    const state = readState();
    const handler = resolveHandler(state?.snapshot?.world?.systemId);
    if (typeof handler !== "function") return;
    const sourceUuid = String(session.actorSourceUuid || state.snapshot?.scene?.quickbarActorSourceUuid || state.selectedActorSourceUuid || "");
    if (!sourceUuid) return;
    const commands = Object.create(getCommands(), {
      notifyCharacterStatus: { value: ({ message, type = "info" } = {}) => notify(String(message ?? ""), type) }
    });
    handler(modal, Object.freeze({ sourceUuid }), commands, scope);
  };
}

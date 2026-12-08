import { createFoundryHotbarGateway as createNativeHotbarGateway, HotbarError } from "../../native-hotbar-gateway.mjs";

export { HotbarError };

/** The user's native hotbar, read and run as it is. Foundryborne 2.2.1 has no item-macro
 * API (game.system.api.macros only spotlights a combatant) and no hotbarDrop handler, so
 * no item-macro adapter is supplied and adding an item to the hotbar is refused. */
export function createDaggerheartHotbarGateway(options = {}) {
  return createNativeHotbarGateway(options);
}

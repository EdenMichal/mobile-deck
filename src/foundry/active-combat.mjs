// Find the combat a player should see, even when Foundry's game.combat is empty.
//
// game.combat only returns a combat linked to the scene this client is viewing.
// Players on Mobile Deck usually run with the canvas off, so they view no scene
// and game.combat stays null while the GM runs a scene-linked combat. In that
// case fall back to the world's active combat, preferring one that has started.
export function resolveActiveCombat(game) {
  if (game?.combat) return game.combat;
  const active = Array.from(game?.combats ?? []).filter((combat) => combat?.active);
  return active.find((combat) => combat.started) ?? active[0] ?? null;
}

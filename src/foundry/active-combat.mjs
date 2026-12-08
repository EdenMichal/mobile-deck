// Find the combat a player should see, even when Foundry's game.combat is empty or stale.
//
// game.combat only returns a combat linked to the scene this client is viewing.
// Players on Mobile Deck usually run with the canvas off, so they view no scene
// and game.combat stays null while the GM runs a scene-linked combat. In that
// case fall back to the world's active combat, preferring one that has started.
//
// With no scene in view Foundry can also hand back an old combat that is no longer
// active: it lists only the combats without a scene and shows the first of them.
// An active combat wins over that one. A client that views a scene keeps whatever
// combat its own tracker shows.
export function resolveActiveCombat(game) {
  const viewed = game?.combat ?? null;
  if (viewed && (viewed.active || game?.scenes?.current)) return viewed;
  const active = Array.from(game?.combats ?? []).filter((combat) => combat?.active);
  return active.find((combat) => combat.started) ?? active[0] ?? viewed;
}

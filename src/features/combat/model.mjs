// Rotate the displayed order so the active combatant appears first.
export function currentFirstCombatants(combat) {
  const combatants = Array.from(combat?.combatants ?? []);
  if (!combatants.length) return Object.freeze([]);
  const currentIndex = combatants.findIndex((entry) => entry.id === combat?.currentCombatantId || entry.current);
  if (currentIndex <= 0) return Object.freeze(combatants);
  return Object.freeze([...combatants.slice(currentIndex), ...combatants.slice(0, currentIndex)]);
}

// Return only active combat relevant to this Scene, filtering unlinked combatants.
export function sceneCombat(combat, sceneId) {
  const currentSceneId = String(sceneId ?? "");
  if (!combat?.started || !combat.currentScene || !currentSceneId) return null;
  const linkedSceneId = String(combat.sceneId ?? "");
  if (linkedSceneId) return linkedSceneId === currentSceneId ? combat : null;
  const combatants = Array.from(combat.combatants ?? []).filter((entry) => String(entry.sceneId ?? "") === currentSceneId);
  if (!combatants.length) return null;
  return Object.freeze({ ...combat, combatants: Object.freeze(combatants) });
}

// Read how a combat or GM-controls record wants to be shown. A system without
// initiative or a turn order publishes the flags; an absent flag means Foundry's
// own turn order, which is what every record said before the flags existed.
export function combatPresentation(record) {
  return Object.freeze({
    usesInitiative: record?.usesInitiative !== false,
    turnOrderControls: record?.turnControls !== "spotlight",
    showsRound: record?.showsRound !== false
  });
}

// A spotlight system's display order: the holder first, then the requests in queue order when the
// world keeps a request queue, then everyone else as published.
export function spotlightOrder(combat) {
  const combatants = Array.from(combat?.combatants ?? []);
  const holder = combatants.filter((entry) => entry.current);
  const queued = combat?.spotlight?.requestQueue === true
    ? combatants.filter((entry) => !entry.current && entry.spotlightRequested && entry.spotlightRequestOrder > 0)
      .sort((left, right) => left.spotlightRequestOrder - right.spotlightRequestOrder)
    : [];
  const rest = combatants.filter((entry) => !holder.includes(entry) && !queued.includes(entry));
  return Object.freeze([...holder, ...queued, ...rest]);
}

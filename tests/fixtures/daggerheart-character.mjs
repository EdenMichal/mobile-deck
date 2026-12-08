// A hand-built level-2 Daggerheart character and the world around it, shaped like Foundryborne 2.2.1
// prepared data. Sources: module/data/actor/character.mjs (traits, resources, levelData, gold, biography,
// experiences, updateArmorValue), module/data/item/{weapon,armor,domainCard,feature,subclass,class,base}.mjs,
// module/data/settings/Homebrew.mjs (maxLoadout, currency) and module/dice/dualityRoll.mjs (roll getters).

// Foundry's Collection: a Map that iterates its values and offers `contents`.
export class FakeCollection extends Map {
  get contents() { return [...this.values()]; }
  [Symbol.iterator]() { return this.values(); }
  find(test) { return this.contents.find(test); }
}

function setPath(target, path, value) {
  const keys = path.split(".");
  let node = target;
  for (const key of keys.slice(0, -1)) node = (node[key] ??= {});
  node[keys.at(-1)] = value;
}

// A document whose update() writes dotted paths, as Foundry's does, and logs the call.
function makeDocument(data, log) {
  const document = {
    ...data,
    isOwner: true,
    async update(changes) {
      log.push({ id: document.id, changes });
      for (const [path, value] of Object.entries(changes)) setPath(document, path, value);
      return document;
    }
  };
  return document;
}

const action = (id, name, type) => ({ id, name, type });
const attack = (id, trait, range, damage) => ({
  id, name: "Attack", type: "attack", range, roll: { type: "attack", trait, advState: "neutral" }, target: { type: "any", amount: null },
  damage: { parts: { hitPoints: { applyTo: "hitPoints", type: new Set(damage.type), value: { multiplier: "prof", dice: damage.dice, bonus: damage.bonus } } } }
});

const ITEMS = [
  { id: "class1", name: "Ranger", type: "class", img: "ranger.webp", _stats: { compendiumSource: "Compendium.daggerheart.classes.Item.BTyfve69LKqoOi9S" },
    system: { isMulticlass: false, domains: ["bone", "sage"] } },
  { id: "sub1", name: "Wayfinder", type: "subclass", img: "wayfinder.webp",
    system: { isMulticlass: false, spellcastingTrait: "agility", featureState: 1 } },
  { id: "anc1", name: "Elf", type: "ancestry", img: "elf.webp", system: {} },
  { id: "com1", name: "Wildborne", type: "community", img: "wildborne.webp", system: {} },

  { id: "bow", name: "Longbow", type: "weapon", img: "bow.webp",
    system: { equipped: true, secondary: false, burden: "twoHanded", tier: 1, attack: attack("bowAtk", "agility", "veryFar", { dice: "d8", bonus: 3, type: ["physical"] }), actions: [] } },
  { id: "dagger", name: "Small Dagger", type: "weapon", img: "dagger.webp",
    system: { equipped: false, secondary: true, burden: "oneHanded", tier: 1, attack: attack("dagAtk", "finesse", "melee", { dice: "d8", bonus: 0, type: ["physical"] }),
      actions: [action("dagAct", "Paired", "effect")] } },
  { id: "axe", name: "Battleaxe", type: "weapon", img: "axe.webp",
    system: { equipped: false, secondary: false, burden: "oneHanded", tier: 1, attack: attack("axeAtk", "strength", "melee", { dice: "d10", bonus: 3, type: ["physical"] }), actions: [] } },

  { id: "leather", name: "Leather Armor", type: "armor", img: "leather.webp",
    system: { equipped: true, tier: 1, armor: { current: 1, max: 3 }, baseThresholds: { major: 6, severe: 13 }, actions: [] } },
  { id: "chain", name: "Chainmail Armor", type: "armor", img: "chain.webp",
    system: { equipped: false, tier: 1, armor: { current: 0, max: 4 }, baseThresholds: { major: 7, severe: 15 }, actions: [] } },

  { id: "card1", name: "Gifted Tracker", type: "domainCard", img: "tracker.webp",
    system: { domain: "sage", level: 1, type: "ability", recallCost: 0, inVault: false, loadoutIgnore: false, description: "<p>Track.</p>",
      actions: [action("trackAct", "Track", "effect")], resource: null } },
  { id: "card2", name: "Vicious Entangle", type: "domainCard", img: "entangle.webp",
    system: { domain: "sage", level: 1, type: "spell", recallCost: 1, inVault: false, loadoutIgnore: false, description: "",
      actions: [], resource: { type: "simple", value: 1, max: "@system.proficiency", icon: "fa-leaf", recovery: "longRest", progression: "decreasing", dieFaces: "d4", diceStates: {} } } },
  { id: "card3", name: "Brace", type: "domainCard", img: "brace.webp",
    system: { domain: "bone", level: 2, type: "ability", recallCost: 2, inVault: true, loadoutIgnore: false, description: "", actions: [], resource: null } },

  { id: "f-hope", name: "Hold Them Off", type: "feature", img: "hope.webp",
    system: { originItemType: "class", identifier: "hope", featureForm: "action", multiclassOrigin: false, description: "<p>Spend 3 Hope.</p>", actions: [action("holdAct", "Hold Them Off", "effect")], resource: null } },
  { id: "f-found", name: "Ruthless Predator", type: "feature", img: "found.webp",
    system: { originItemType: "subclass", identifier: "foundation", featureForm: "passive", multiclassOrigin: false, description: "", actions: [], resource: null } },
  // Present on the actor from the start, and not available until the subclass reaches specialization.
  { id: "f-spec", name: "Elusive Predator", type: "feature", img: "spec.webp",
    system: { originItemType: "subclass", identifier: "specialization", featureForm: "passive", multiclassOrigin: false, description: "", actions: [], resource: null } },
  { id: "f-anc", name: "Quick Reactions", type: "feature", img: "anc.webp",
    system: { originItemType: "ancestry", identifier: "primary", featureForm: "reaction", multiclassOrigin: false, description: "", actions: [], resource: null } },
  { id: "f-com", name: "Lightfoot", type: "feature", img: "com.webp",
    system: { originItemType: "community", identifier: "", featureForm: "passive", multiclassOrigin: false, description: "", actions: [], resource: null } },
  { id: "f-other", name: "Blessing of the Grove", type: "feature", img: "other.webp",
    system: { originItemType: null, identifier: "", featureForm: "passive", multiclassOrigin: false, description: "", actions: [],
      resource: { type: "diceValue", value: 0, max: "", icon: "", recovery: "session", progression: "increasing", dieFaces: "d6", diceStates: { 0: { value: 4, used: false }, 1: { value: 2, used: true } } } } },

  { id: "potion", name: "Minor Health Potion", type: "consumable", img: "potion.webp",
    system: { quantity: 3, description: "<p>Clear 1d4 HP.</p>", actions: [action("drinkAct", "Drink", "healing")] } },
  { id: "rope", name: "50ft of Rope", type: "loot", img: "rope.webp", system: { quantity: 1, description: "", actions: [] } }
];

/** The world's Homebrew setting: a five-card loadout and Coins switched off. */
export function fakeHomebrew(overrides = {}) {
  return {
    maxLoadout: 5,
    currency: {
      title: "Gold",
      coins: { enabled: false, label: "Coins", icon: "fa-solid fa-coin-front" },
      handfuls: { enabled: true, label: "Handfuls", icon: "fa-solid fa-coins" },
      bags: { enabled: true, label: "Purses", icon: "fa-solid fa-sack" },
      chests: { enabled: true, label: "Chests", icon: "fa-solid fa-treasure-chest" }
    },
    ...overrides
  };
}

/** A level-2 Ranger. `log` collects every document write in order. */
export function fakeCharacter({ log = [], system = {}, items = ITEMS } = {}) {
  const actor = makeDocument({
    id: "hero", uuid: "Actor.hero", documentName: "Actor", name: "Wren", img: "wren.webp", type: "character", sort: 100,
    folder: { id: "f-heroes", name: "Heroes", sort: 2, folder: { id: "f-party", name: "Party", sort: 1, folder: null } },
    statuses: new Set(["vulnerable"]),
    effects: new FakeCollection(),
    testUserPermission: () => true
  }, log);
  actor.system = {
    levelData: { level: { current: 2, changed: 2 } },
    tier: 2,
    traits: {
      agility: { value: 2, tierMarked: false }, strength: { value: -1, tierMarked: false }, finesse: { value: 1, tierMarked: true },
      instinct: { value: 1, tierMarked: false }, presence: { value: 0, tierMarked: false }, knowledge: { value: 0, tierMarked: false }
    },
    resources: {
      hitPoints: { value: 2, max: 6, isReversed: true },
      stress: { value: 1, max: 6, isReversed: true },
      hope: { value: 3, max: 5, isReversed: false },
      // Prepared from the equipped armor and armor effects (character.mjs:797-801).
      armor: { value: 1, max: 3, isReversed: true }
    },
    evasion: 12,
    proficiency: 1,
    spellcastModifier: 2,
    damageThresholds: { major: 8, severe: 15 },
    experiences: {
      exp1: { name: "Royal Forester", value: 2, description: "", core: true },
      exp2: { name: "Never Lost", value: 2, description: "In the wild.", core: true }
    },
    gold: { coins: 9, handfuls: 4, bags: 1, chests: 0 },
    scars: 1,
    biography: { background: "<p>Raised in the wood.</p>", connections: "", characteristics: { pronouns: "she/her", age: "27", faith: "" } },
    // The real method spreads a change over the armor sources; one equipped armor is enough here.
    async updateArmorValue({ value = 0 }) {
      log.push({ id: "hero", armorChange: value });
      const armor = actor.items.find(item => item.type === "armor" && item.system.equipped);
      if (armor) armor.system.armor.current += value;
      actor.system.resources.armor.value += value;
    },
    ...system
  };
  actor.items = new FakeCollection(structuredCloneItems(items).map(data => {
    const item = makeDocument(data, log);
    item.parent = actor;
    item.sheet = { rendered: [], render(options) { this.rendered.push(options); return this; } };
    item.delete = async () => { log.push({ id: item.id, deleted: true }); actor.items.delete(item.id); return item; };
    return [item.id, item];
  }));
  actor.allApplicableEffects = function* allApplicableEffects() { yield* actor.effects; };
  // Tests replace this with the roll they need; by default a system hook refuses the roll.
  actor.diceRoll = async () => null;
  return actor;
}

/** The system's ResourceUpdateMap (module/data/action/baseAction.mjs:435-475): a Map keyed by resource
 * that sums added changes. `updateResources` is the GM-proxied write, recorded here and not performed. */
export class FakeResourceUpdateMap extends Map {
  constructor(log) { super(); this.log = log; }
  addResources(resources) {
    if (!resources?.length || resources.some(resource => !resource.key)) return;
    for (const resource of resources) {
      const existing = this.get(resource.key);
      if (!existing || resource.clear) this.set(resource.key, resource);
      else this.set(resource.key, { ...existing, value: existing.value + (resource.value ?? 0), total: existing.total + (resource.total ?? 0) });
    }
  }
  async updateResources() { this.log.push({ proxied: Array.from(this.values()) }); }
}

// Sets do not survive JSON, so copy by hand.
function structuredCloneItems(items) {
  return items.map(item => ({ ...item, system: clone(item.system) }));
}
function clone(value) {
  if (value instanceof Set) return new Set(value);
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clone(entry)]));
  return value;
}

/** The world's Automation setting, as far as rolls go (module/data/settings/Automation.mjs:133-159): all off by default. */
export function fakeAutomation({ gm = false, players = false } = {}) {
  return { roll: { roll: { gm, players }, damage: { gm: "never", players: "never" } } };
}

/** A minimal game: the Homebrew and Automation settings, one user and no localizer, so English fallbacks show. */
export function fakeGame({ homebrew = fakeHomebrew(), isGM = false, activeGM = null, actors = [], automation = fakeAutomation() } = {}) {
  return {
    system: { id: "daggerheart" },
    release: { generation: 14 },
    world: { id: "world1" },
    user: { id: "user1", isGM },
    users: { activeGM },
    actors: new FakeCollection(actors.map(actor => [actor.id, actor])),
    messages: [],
    settings: { get: (scope, key) => scope !== "daggerheart" ? undefined : key === "Homebrew" ? homebrew : key === "Automation" ? automation : undefined }
  };
}

/** A duality roll with the getters of module/dice/dualityRoll.mjs:30-104. */
export function fakeDualityRoll({ hope, fear, advantage = 0, modifier = 0, reaction = false, success } = {}) {
  const die = (faces, result) => ({ faces, number: 1, total: result, results: [{ result, active: true }], formula: `1d${faces}` });
  const dHope = die(12, hope);
  const dFear = die(12, fear);
  const extra = advantage ? die(6, Math.abs(advantage)) : null;
  return {
    total: hope + fear + advantage + modifier,
    formula: `1d12 + 1d12${advantage ? (advantage > 0 ? " + 1d6" : " - 1d6") : ""}${modifier ? ` + ${modifier}` : ""}`,
    terms: [dHope, { operator: "+" }, dFear],
    // `roll.success` is set once the roll was made against a difficulty or a target (dice/d20Roll.mjs:190-195).
    options: { actionType: reaction ? "reaction" : "action", roll: typeof success === "boolean" ? { success } : {} },
    dHope, dFear,
    dAdvantage: advantage > 0 ? extra : null,
    dDisadvantage: advantage < 0 ? extra : null,
    get isCritical() { return hope === fear; },
    get withHope() { return hope > fear; },
    get withFear() { return hope < fear; }
  };
}

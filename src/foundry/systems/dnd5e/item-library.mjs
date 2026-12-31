/**
 * Add an existing item from the compendiums ("Add from compendiums" in the Create item sheet), Foundry side.
 *
 * The list is the Character Builder's own content lookup, so it follows the GM's allowed sources, rules edition and
 * house order: D&D Beyond imports, homebrew packs and dnd5e's own, each item once. Packs a player can't see stay out.
 * The command gateway has already re-resolved the Actor and checked OWNER; adding re-checks the item against the same
 * list, so a phone can only add what the list offers. The item is added directly and the GMs get a whisper, as with
 * Create item.
 */
import { localizeFoundry } from "../../localization.mjs";
import { CommandError } from "../../command-support.mjs";
import { findStackTarget, transferItemData } from "../../../kernel/party-stash-rules.mjs";
import { findCopies, findEntries } from "./builder/content-sources.mjs";
import { spellDetails as itemDetails } from "./builder/spell-details.mjs";
import { CREATABLE_ITEM_TYPES, escapeHtml } from "./item-create-rules.mjs";
import { canCreateItems, whisperGMs } from "./item-create-actions.mjs";
import { stackKey } from "./party-stash.mjs";

const TYPES = new Set(CREATABLE_ITEM_TYPES);
export const MAX_QUANTITY = 9999;

const label = value => {
  const key = typeof value === "string" ? value : value?.label;
  return key ? String(globalThis.game?.i18n?.localize?.(key) ?? key) : "";
};

// dnd5e writes its rarities in lower case ("uncommon").
const capitalized = text => text.charAt(0).toUpperCase() + text.slice(1);

function assertCanAdd(actor) {
  if (!canCreateItems(actor)) throw new CommandError("CAPABILITY_UNAVAILABLE", localizeFoundry("VEMOBILE.ItemCreate.Unavailable", "Items can't be created on this actor."));
}

/**
 * What a character could find or buy: not what's stored inside another item (a pack's own bedroll), nor a monster's
 * attacks, which dnd5e keeps as weapons.
 */
const isLoot = entry => TYPES.has(entry.type) && !entry.system?.container && entry.system?.type?.value !== "natural";
const MONSTER_PACKS = /^dnd5e\.monsterfeatures/u;

/**
 * Every item on offer. The content lookup already drops copies of the same type; importers also disagree on the type
 * (D&D Beyond's Crowbar is equipment, dnd5e's is loot), so here the name decides. The best source wins.
 */
async function libraryEntries(find) {
  const entries = (await find(isLoot)).filter(entry => !MONSTER_PACKS.test(entry.pack ?? ""));
  const byName = new Map();
  const key = entry => entry.name.trim().toLowerCase();
  for (const entry of entries) byName.set(key(entry), [...(byName.get(key(entry)) ?? []), entry]);
  return entries.filter(entry => !byName.get(key(entry)).some(other => (other.priority ?? 0) > (entry.priority ?? 0)
    && (!other.rules || !entry.rules || other.rules === entry.rules)));
}

/** Every item this user may add, as plain records sorted by name. */
export async function readItemLibrary(actor, { find = findEntries, config = globalThis.CONFIG } = {}) {
  assertCanAdd(actor);
  const typeLabels = config?.Item?.typeLabels ?? {};
  return Object.freeze((await libraryEntries(find)).map(entry => {
    const rarity = String(entry.system?.rarity ?? "");
    return Object.freeze({
      uuid: entry.uuid, name: entry.name, img: entry.img, type: entry.type, typeLabel: label(typeLabels[entry.type] ?? `TYPES.Item.${entry.type}`),
      rarity, rarityLabel: rarity ? capitalized(label(config?.DND5E?.itemRarity?.[rarity]) || rarity) : "",
      source: entry.book || entry.packLabel || "", tier: entry.tier ?? null
    });
  }));
}

async function offeredItem(uuid, find, copies) {
  const entry = typeof uuid === "string" ? (await libraryEntries(find)).find(candidate => candidate.uuid === uuid) : null;
  const doc = entry ? await globalThis.fromUuid(entry.uuid).catch(() => null) : null;
  if (!doc || !TYPES.has(doc.type)) throw new CommandError("TARGET_MISSING", localizeFoundry("VEMOBILE.ItemCreate.Library.Missing", "This item is no longer in your compendiums."));
  return copies ? filledContainer(doc, entry.rules, copies) : doc;
}

/** D&D Beyond's imported packs (Explorer's Pack) list their contents but hold none: take a filled copy, if there is one. */
async function filledContainer(doc, rules, copies) {
  if (doc.type !== "container" || (await doc.system?.contents)?.size) return doc;
  for (const copy of await copies({ type: doc.type, name: doc.name })) {
    if (copy.uuid === doc.uuid || copy.rules !== rules) continue;
    const other = await globalThis.fromUuid(copy.uuid).catch(() => null);
    if ((await other?.system?.contents)?.size) return other;
  }
  return doc;
}

/**
 * A description as Foundry shows it ("2d4 + 2" for a roll, an item's name for a link) in place of its codes. Reading
 * only: links and roll buttons become plain text, so a tap can't roll or open a sheet over the picker.
 */
async function readableDescription(html, doc) {
  const editor = globalThis.foundry?.applications?.ux?.TextEditor?.implementation;
  if (!html || typeof editor?.enrichHTML !== "function") return html;
  const enriched = await editor.enrichHTML(html, { secrets: false, relativeTo: doc }).catch(() => null);
  return typeof enriched === "string" ? enriched.replace(/<(?:a|span)\b[^>]*>/giu, "<span>").replace(/<\/a>/giu, "</span>") : html;
}

/** One item's details window, with the quantity a single entry stands for (a quiver's 20 arrows). */
export async function readLibraryItem(actor, uuid, { find = findEntries } = {}) {
  assertCanAdd(actor);
  const doc = await offeredItem(uuid, find);
  const quantity = Math.trunc(Number(doc.system?.quantity));
  const record = await itemDetails(doc.uuid);
  // Nobody carries it yet, so "Not Equipped" says nothing.
  const notEquipped = label("DND5E.Unequipped");
  return Object.freeze({ ...record, uuid: doc.uuid, descriptionHtml: await readableDescription(record.descriptionHtml, doc),
    details: record.details.filter(row => row.key !== "Equipped"),
    properties: record.properties.filter(property => property !== notEquipped),
    single: doc.type === "container",
    startQuantity: doc.type === "container" ? 1 : Math.min(MAX_QUANTITY, Math.max(1, quantity || 1)) });
}

/** ACTOR_COMMANDS.ADD_LIBRARY_ITEM: `{ uuid, quantity }`. Joins an identical loose stack of consumables or loot. */
export async function addLibraryItem(actor, payload, context = {}, { find = findEntries, copies = findCopies } = {}) {
  assertCanAdd(actor);
  const requested = payload?.quantity ?? 1;
  if (!Number.isSafeInteger(requested) || requested < 1 || requested > MAX_QUANTITY) {
    throw new CommandError("INVALID_INPUT", localizeFoundry("VEMOBILE.ItemCreate.Errors.Quantity", "Quantity is a whole number from 1 to 9999."));
  }
  const doc = await offeredItem(payload?.uuid, find, copies);
  // A container comes with what's inside it, one at a time.
  const quantity = doc.type === "container" ? 1 : requested;
  const first = item => transferItemData(globalThis.game.items.fromCompendium(item), quantity);
  const data = doc.type === "container"
    ? await globalThis.CONFIG.Item.documentClass.createWithContents([doc], { transformFirst: first })
    : [first(doc)];
  // Loading took time: the character, session or ownership may have changed meanwhile.
  context.assertCurrent?.();
  const stackId = doc.type === "container" ? null : findStackTarget(stackKey(data[0]), Array.from(actor.items ?? []).map(stackKey));
  const stack = stackId ? actor.items.get(stackId) : null;
  let item = stack;
  if (stack) await stack.update({ "system.quantity": Math.max(0, Math.trunc(Number(stack.system?.quantity) || 0)) + quantity });
  else [item] = await actor.createEmbeddedDocuments("Item", data, { keepId: doc.type === "container" }) ?? [];
  if (!item) throw new CommandError("COMMAND_FAILED", localizeFoundry("VEMOBILE.ItemCreate.Library.Failed", "The item could not be added."));
  await whisperGMs(actor, localizeFoundry("VEMOBILE.ItemCreate.Library.ChatNote", "{user} added {quantity}× {item} to {actor} from the compendiums.", {
    user: escapeHtml(globalThis.game?.user?.name ?? ""), quantity, item: escapeHtml(doc.name), actor: escapeHtml(actor.name ?? "")
  })).catch(error => console.warn("Mobile Deck | Item note failed", error));
  return Object.freeze({ itemId: String(item.id ?? ""), itemName: String(doc.name), quantity });
}

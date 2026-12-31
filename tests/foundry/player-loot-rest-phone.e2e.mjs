// Phone-size UI test in test-5e-world (Mobile Deck (DEV) enabled there), as Claude Test Player on a character they own:
//   A. Add from compendiums: "+" → the list → search, filters, details with a quantity → Add. Potions stack, a pack
//      brings its contents, the GM gets a whisper, Back steps out one level at a time.
//   B. A Warlock's Pact Magic slots in the Spells tab, spent and restored from there.
//   C. Short rest on a multiclass character whose first Hit Die size is used up: the dice that are left can be rolled.
// Claude Test GM (desktop) only sets up and cleans up: the actor, its chat messages, the player's assigned character.
// Screenshots go to tests/foundry/screens/player-*.png.
// Run: PLAYWRIGHT=/path/to/playwright/index.mjs node tests/foundry/player-loot-rest-phone.e2e.mjs
import fs from "fs";
import { fileURLToPath } from "url";
import { ensureTestPlayer, TEST_PLAYER } from "./test-player.mjs";
import { joinTestWorld } from "./join.mjs";

const shotsDir = fileURLToPath(new URL("./screens/", import.meta.url));
fs.mkdirSync(shotsDir, { recursive: true });
const mode = value => `try { localStorage.setItem("mobile-deck-dev.mode", JSON.stringify("${value}")); localStorage.setItem("music-deck.deckLink", "false"); } catch {}`;
const results = [];
const check = (label, ok, info) => { results.push(Boolean(ok)); console.log(ok ? "PASS" : "FAIL", label, ok ? "" : JSON.stringify(info ?? "").slice(0, 500)); };

const gm = await joinTestWorld("Claude Test GM", { context: { viewport: { width: 1280, height: 900 } }, initScript: mode("desktop") });
const playerId = await ensureTestPlayer(gm.page);
const setup = await gm.page.evaluate(async playerId => {
  const user = game.users.get(playerId);
  const previousCharacter = user.character?.id ?? null;
  const pick = async (packId, filter, change) => {
    const pack = game.packs.get(packId);
    const entry = (await pack.getIndex()).find(filter);
    const data = game.items.fromCompendium(await pack.getDocument(entry._id));
    foundry.utils.mergeObject(data, change);
    return data;
  };
  const cls = (name, spent) => pick("dnd5e.classes24", e => e.type === "class" && e.name === name, { "system.levels": 3, "system.hd.spent": spent });
  const spell = name => pick("dnd5e.spells24", e => e.name === name, { "system.method": "pact", "system.prepared": 1, "system.sourceItem": "class:warlock" });
  const actor = await Actor.implementation.create({ name: "Loot and Rest (test)", type: "character",
    ownership: { default: 0, [playerId]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
    system: { abilities: { con: { value: 14 }, cha: { value: 16 } }, attributes: { hp: { value: 5, max: 60 } } } });
  await actor.createEmbeddedDocuments("Item", [await cls("Warlock", 3), await cls("Fighter", 0), await spell("Eldritch Blast"), await spell("Charm Person"), await spell("Hold Person")]);
  await actor.update({ "system.spells.pact.value": actor.system.spells.pact.max });
  await user.update({ character: actor.id });
  return { actorId: actor.id, previousCharacter, messages: game.messages.map(m => m.id), hd: actor.system.attributes.hd.bySize, pact: { ...actor.system.spells.pact } };
}, playerId);
check("setup: no d8 left, three d10, two pact slots", setup.hd.d8 === 0 && setup.hd.d10 === 3 && setup.pact.max === 2, setup);

const { browser, page } = await joinTestWorld(TEST_PLAYER, { initScript: mode("phone"), context: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" } });
page.setDefaultTimeout(12000);
let n = 0;
const shot = async name => { await page.waitForTimeout(350); await page.screenshot({ path: `${shotsDir}player-${String(++n).padStart(2, "0")}-${name}.png` }); };
const own = fn => page.evaluate(fn, setup.actorId);
try {
  await page.addStyleTag({ content: "#notifications { display: none !important; }" });
  await page.waitForTimeout(2500);
  await page.evaluate(async () => {
    [...document.querySelectorAll(".ve-auto-mode-confirmation button")].find(b => /confirm/i.test(b.textContent))?.click();
    for (const app of [...foundry.applications.instances.values()]) if (app.rendered && app.hasFrame) await app.close().catch(() => {});
    for (const app of Object.values(ui.windows ?? {})) await app.close?.().catch?.(() => {});
  });
  const notNow = page.getByRole("button", { name: "Not now" });
  if (await notNow.count()) await notNow.first().click().catch(() => {});
  const characters = page.locator('.ve-nav-routes [data-route="characters"]');
  if (await characters.count()) await characters.first().click();

  // ---- A. Add from compendiums
  await page.locator('[data-character-tab="inventory"]').click();
  await page.locator(".ve-item-create-open").click();
  await page.locator(".ve-item-library-open").waitFor();
  await shot("types");
  const started = Date.now();
  await page.locator(".ve-item-library-open").click();
  await page.locator(".ve-item-library-row").first().waitFor({ timeout: 30000 });
  console.log("list loaded in", Date.now() - started, "ms");
  await shot("library");
  const search = page.locator(".ve-item-library-search");
  await search.fill("potion healing");
  const potion = page.locator(".ve-item-library-row").filter({ has: page.locator("strong", { hasText: /^Potion of Healing$/ }) });
  const names = await page.locator(".ve-item-library-row strong").allInnerTexts();
  check("search finds Potion of Healing, and only matches", (await potion.count()) >= 1 && names.every(name => /potion/i.test(name) && /healing/i.test(name)), names);
  await shot("search");
  await potion.first().click();
  const details = page.locator(".ve-item-library-details");
  await details.waitFor();
  check("details: name, description, quantity 1", /Potion of Healing/.test(await details.innerText()) && /hit points/i.test(await details.innerText()) && (await details.locator("input").inputValue()) === "1");
  check("the description is readable, with no codes in it", /2d4 \+ 2/.test(await details.innerText()) && !/\[\[|@UUID/.test(await details.innerText()));
  check("details open at the top", (await details.evaluate(el => el.scrollTop)) === 0, await details.evaluate(el => el.scrollTop));
  await shot("details");
  await details.getByRole("button", { name: "Increase quantity" }).click();
  const layer = page.locator(".ve-item-create-layer");
  await layer.evaluate(el => el.dispatchEvent(new Event("ve-close")));
  check("Back closes the details, not the list", (await details.count()) === 0 && (await page.locator(".ve-item-library").count()) === 1);
  const addPotions = async times => {
    await potion.first().click();
    await details.waitFor();
    for (let i = 1; i < times; i++) await details.getByRole("button", { name: "Increase quantity" }).click();
    await details.locator(".ve-item-library-add").click();
    await details.waitFor({ state: "detached", timeout: 15000 });
  };
  await addPotions(2);
  check("the list says what was added", /Added 2× Potion of Healing/.test(await page.locator(".ve-item-library-status").innerText()));
  await shot("added");
  await addPotions(1);
  const potions = await own(id => game.actors.get(id).items.filter(i => i.name === "Potion of Healing").map(i => ({ q: i.system.quantity, source: i._stats.compendiumSource, acts: i.system.activities.size })));
  check("three potions in one usable stack", potions.length === 1 && potions[0].q === 3 && potions[0].acts > 0 && Boolean(potions[0].source), potions);
  await search.fill("explorer's pack");
  await page.locator(".ve-item-library-row").first().click();
  await details.waitFor();
  check("a container has no quantity", (await details.locator("input").count()) === 0);
  await details.locator(".ve-item-library-add").click();
  await details.waitFor({ state: "detached", timeout: 15000 });
  const pack = await own(id => { const a = game.actors.get(id); const p = a.items.find(i => i.type === "container"); return { name: p?.name, inside: a.items.filter(i => i.system.container === p?.id).length }; });
  check("Explorer's Pack arrives with its contents", pack.inside > 3, pack);
  await search.fill("");
  await page.locator('.ve-item-library-types [data-type="weapon"]').click();
  await page.locator(".ve-item-library-controls select").selectOption("rare");
  const rare = await page.locator(".ve-item-library-row small").allInnerTexts();
  check("Weapon and Rare filters", rare.length > 0 && rare.every(line => /weapon/i.test(line) && /rare/i.test(line)), rare.slice(0, 5));
  await shot("filters");
  await layer.evaluate(el => el.dispatchEvent(new Event("ve-close")));
  check("Back again returns to the types", (await page.locator(".ve-item-create-type").count()) >= 5);
  await layer.evaluate(el => el.dispatchEvent(new Event("ve-close")));
  const notes = await gm.page.evaluate(before => game.messages.filter(m => !before.includes(m.id)).map(m => ({ text: m.content, whisper: m.whisper.length })), setup.messages);
  check("the GMs got a whisper for each add", notes.filter(note => /from the compendiums/.test(note.text) && note.whisper > 0).length === 3, notes);
  const refused = await page.evaluate(async id => {
    const { addLibraryItem } = await import("/modules/mobile-deck-dev/src/foundry/systems/dnd5e/item-library.mjs");
    const spell = (await game.packs.get("dnd5e.spells24").getIndex()).contents[0];
    return addLibraryItem(game.actors.get(id), { uuid: spell.uuid, quantity: 1 }).then(() => "added", error => error.code);
  }, setup.actorId);
  check("a spell can't be added as an item", refused === "TARGET_MISSING", refused);

  // ---- B. Pact Magic slots
  await page.locator('[data-character-tab="spells"]').click();
  const trigger = page.locator(".ve-spell-slot-trigger");
  await trigger.first().waitFor();
  await shot("pact-slots");
  const spellsText = await page.locator(".ve-character-screen").innerText();
  check("the Spells tab shows a Pact Magic section with its slots", /Pact Magic/i.test(spellsText) && (await trigger.count()) === 1, spellsText.slice(0, 600));
  await trigger.first().click();
  const editor = page.locator(".ve-spell-slot-editor");
  await editor.waitFor();
  await editor.locator(".ve-spell-slot-editor-controls button").first().click();
  await shot("pact-editor");
  await editor.locator(".ve-spell-slot-editor-confirm").click();
  await page.waitForFunction(id => game.actors.get(id).system.spells.pact.value === 1, setup.actorId, { timeout: 10000 }).catch(() => {});
  check("spending a pact slot from the sheet", (await own(id => game.actors.get(id).system.spells.pact.value)) === 1);

  // ---- C. Short rest
  await page.locator(".ve-character-header-vitals button").last().click();
  await page.locator(".ve-rest-editor-actions button").first().click();
  const roll = page.locator(".short-rest [data-action=rollHitDie]");
  await roll.waitFor();
  const state = () => own(id => ({ hp: game.actors.get(id).system.attributes.hp.value, d10: game.actors.get(id).system.attributes.hd.bySize.d10 }));
  check("the menu opens on the die that is left", (await page.locator(".short-rest select[name=denom]").inputValue()) === "d10");
  await shot("rest-open");
  let last = await state();
  for (let i = 1; i <= 3; i++) {
    await roll.click();
    await page.waitForFunction(({ id, left }) => game.actors.get(id).system.attributes.hd.bySize.d10 === left, { id: setup.actorId, left: 3 - i }, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(500);
    const now = await state();
    check(`roll ${i} spends a d10 and heals`, now.d10 === 3 - i && now.hp > last.hp, { last, now });
    last = now;
  }
  check("the dialog shows the new Hit Points", (await page.locator(".ve-short-rest-hp").innerText()).includes(String(last.hp)));
  await shot("rest-rolled");
  await page.locator(".short-rest footer button, .short-rest .form-footer button").first().click();
  await page.waitForFunction(id => game.actors.get(id).system.spells.pact.value === 2, setup.actorId, { timeout: 15000 }).catch(() => {});
  check("finishing the rest restores the pact slot", (await own(id => game.actors.get(id).system.spells.pact.value)) === 2);
  await shot("rest-done");
} catch (error) {
  console.log("ERROR", error.message);
  await shot("error").catch(() => {});
  results.push(false);
} finally {
  await browser.close();
  await gm.page.evaluate(async ({ playerId, actorId, previousCharacter, messages }) => {
    await game.users.get(playerId).update({ character: previousCharacter });
    await game.actors.get(actorId)?.delete();
    const made = game.messages.filter(m => !messages.includes(m.id) && (m.speaker?.actor === actorId || m.author?.id === playerId)).map(m => m.id);
    if (made.length) await ChatMessage.implementation.deleteDocuments(made);
  }, { ...setup, playerId }).catch(error => console.log("cleanup failed", error.message));
  await gm.browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  process.exitCode = results.every(Boolean) ? 0 : 1;
}

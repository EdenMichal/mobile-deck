// Phone-size UI test in test-5e-world (Mobile Deck (DEV) enabled there): the level-up Spells step shows what a caster
// already has, ticked, and lets the player untick one and tick another. Cleric, Warlock, Sorcerer and Wizard, 4 → 5,
// each through the real screens to Commit. Screenshots go to tests/foundry/screens/known-*.png.
// Cleans up the actors, chat cards, drafts and the GM's assigned character.
// Run: PLAYWRIGHT=/path/to/playwright/index.mjs node tests/foundry/known-spells-phone.e2e.mjs [Cleric Wizard …]
import fs from "fs";
import { fileURLToPath } from "url";
import { joinTestWorld } from "./join.mjs";

const shotsDir = fileURLToPath(new URL("./screens/", import.meta.url));
fs.mkdirSync(shotsDir, { recursive: true });
// [name, prepared]; `drop` is unticked, and the first free leveled spell in the list is ticked in its place.
const CASES = {
  Cleric: { method: "spell", drop: "Bless", spells: [["Guidance", 1], ["Sacred Flame", 1], ["Bless", 1], ["Cure Wounds", 1], ["Aid", 0]] },
  Warlock: { method: "pact", drop: "Charm Person", spells: [["Eldritch Blast", 1], ["Charm Person", 1], ["Hold Person", 1]] },
  Sorcerer: { method: "spell", drop: "Shield", spells: [["Fire Bolt", 1], ["Magic Missile", 1], ["Shield", 1]] },
  Wizard: { method: "spell", drop: "Shield", spells: [["Fire Bolt", 1], ["Magic Missile", 1], ["Shield", 1], ["Sleep", 0]] }
};
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CASES);
const results = [];
const check = (label, ok, info) => { results.push(Boolean(ok)); console.log(ok ? "PASS" : "FAIL", label, ok ? "" : JSON.stringify(info ?? "").slice(0, 600)); };

const { browser, page } = await joinTestWorld("Claude Test GM", {
  context: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  initScript: () => { try { localStorage.setItem("mobile-deck-dev.mode", JSON.stringify("phone")); localStorage.setItem("music-deck.deckLink", "false"); } catch {} }
});
const before = await page.evaluate(() => ({ character: game.user.character?.id ?? null, messages: game.messages.map(m => m.id) }));
page.setDefaultTimeout(12000);
const actors = [];
const layer = page.locator(".ve-builder-layer");
const idle = () => page.waitForFunction(() => document.querySelector(".ve-builder-layer")?.getAttribute("aria-busy") !== "true");
const next = () => layer.locator(".ve-builder-footer .ve-builder-primary").click();
const counters = async () => (await layer.locator(".ve-builder-spell-counter").allInnerTexts()).join("|").replace(/\s+/g, " ");
const prepared = async () => Number((await counters()).match(/Prepared (\d+) \//)?.[1]);

try {
  for (const name of wanted) {
    const spec = CASES[name];
    const actorId = await page.evaluate(async ({ name, spec }) => {
      const data = async (packId, filter, change) => {
        const pack = game.packs.get(packId);
        const copy = game.items.fromCompendium(await pack.getDocument((await pack.getIndex()).find(filter)._id));
        return foundry.utils.mergeObject(copy, change);
      };
      const actor = await Actor.implementation.create({ name: `Known Spells ${name} (test)`, type: "character",
        system: { abilities: { int: { value: 16 }, wis: { value: 16 }, cha: { value: 16 } }, details: { xp: { value: 6500 } } } });
      const items = [await data("dnd5e.classes24", e => e.type === "class" && e.name === name, { "system.levels": 4 })];
      for (const [spell, prepared] of spec.spells) items.push(await data("dnd5e.spells24", e => e.name === spell,
        { "system.method": spec.method, "system.prepared": prepared, "system.sourceItem": `class:${name.toLowerCase()}` }));
      await actor.createEmbeddedDocuments("Item", items);
      await game.user.update({ character: actor.id });
      return actor.id;
    }, { name, spec });
    actors.push(actorId);
    await page.reload();
    await page.waitForFunction(() => globalThis.game?.ready, null, { timeout: 60000 });
    await page.addStyleTag({ content: "#notifications { display: none !important; }" });
    await page.waitForTimeout(2000);
    await page.evaluate(async () => {
      for (const app of [...foundry.applications.instances.values()]) if (app.rendered && app.options?.window) await app.close().catch(() => {});
      for (const app of Object.values(ui.windows ?? {})) await app.close?.().catch?.(() => {});
    });
    const notNow = page.getByRole("button", { name: "Not now" });
    if (await notNow.count()) await notNow.first().click().catch(() => {});
    await page.locator(".ve-character-identity-controls .ve-character-level-up").click({ timeout: 30000 });
    await layer.locator(".ve-builder-card", { hasText: `${name} 4 → 5` }).click();
    for (let guard = 0; guard < 10; guard++) {
      await idle();
      const screen = await layer.getAttribute("data-screen");
      if (screen === "Spells" || screen === "review") break;
      if (screen === "HitPoints") await layer.locator(".ve-builder-big-choice").nth(1).click();
      // A Warlock's invocations: tick from the top until Next opens.
      const nextButton = layer.locator(".ve-builder-footer .ve-builder-primary");
      for (let i = 0; i < 6 && await nextButton.isDisabled(); i++) {
        await layer.getByRole("checkbox", { checked: false, disabled: false }).or(layer.locator('.ve-builder-body button[aria-pressed="false"]:not([disabled])')).first().click();
      }
      await next();
      await page.waitForFunction(prev => document.querySelector(".ve-builder-layer")?.dataset.screen !== prev, screen, { timeout: 15000 }).catch(() => {});
    }
    check(`${name}: the level has a Spells step`, (await layer.getAttribute("data-screen")) === "Spells");
    const mine = layer.locator(".ve-builder-spell-section .ve-builder-spell-row");
    const rows = await mine.evaluateAll(list => list.map(el => [el.querySelector("strong").textContent, el.classList.contains("is-selected")]));
    const expected = spec.spells.map(([spell, on]) => [spell, on === 1]);
    check(`${name}: known spells are listed, prepared ones ticked`, expected.every(([spell, on]) => rows.some(([n, ticked]) => n === spell && ticked === on)) && rows.length === expected.length, rows);
    const start = await prepared();
    check(`${name}: the counter starts at what is prepared`, start === spec.spells.filter(([spell, on]) => on && !["Guidance", "Sacred Flame", "Eldritch Blast", "Fire Bolt"].includes(spell)).length, await counters());
    await page.screenshot({ path: `${shotsDir}known-${name}-1-start.png` });
    const row = mine.filter({ has: page.locator("strong", { hasText: new RegExp(`^${spec.drop}$`) }) });
    await row.locator(".ve-builder-spell-check").click();
    check(`${name}: unticking ${spec.drop} frees a pick`, (await prepared()) === start - 1 && !(await row.first().getAttribute("class")).includes("is-selected"), await counters());
    let picked;
    if (name === "Wizard") {
      picked = "Sleep";
      await mine.filter({ has: page.locator("strong", { hasText: /^Sleep$/ }) }).locator(".ve-builder-spell-check").click();
    } else {
      await layer.locator(".ve-builder-spell-filters .ve-builder-chip", { hasText: "Level 2" }).click();
      const free = layer.locator(".ve-builder-spell-card .ve-builder-spell-row:not([hidden]):not(.is-selected)").first();
      picked = await free.locator("strong").innerText();
      await free.locator(".ve-builder-spell-check").click();
    }
    check(`${name}: ticking ${picked} uses it`, (await prepared()) === start, await counters());
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${shotsDir}known-${name}-2-changed.png` });
    for (let guard = 0; guard < 5 && (await layer.getAttribute("data-screen")) !== "review"; guard++) {
      const screen = await layer.getAttribute("data-screen");
      await next();
      await page.waitForFunction(prev => document.querySelector(".ve-builder-layer")?.dataset.screen !== prev, screen, { timeout: 15000 }).catch(() => {});
      await idle();
    }
    const review = await layer.locator(".ve-builder-body").innerText();
    check(`${name}: Review names both changes`, review.includes(spec.drop) && review.includes(picked), review);
    await page.screenshot({ path: `${shotsDir}known-${name}-3-review.png` });
    await next();
    await page.waitForSelector('.ve-builder-layer[data-screen="done"]', { timeout: 30000 });
    const after = await page.evaluate(id => ({ level: game.actors.get(id).system.details.level, spells: Object.fromEntries(game.actors.get(id).items.filter(i => i.type === "spell").map(i => [i.name, i.system.prepared])) }), actorId);
    const dropped = name === "Wizard" ? after.spells[spec.drop] === 0 : !(spec.drop in after.spells);
    const kept = spec.spells.filter(([spell]) => spell !== spec.drop && spell !== picked).every(([spell, on]) => after.spells[spell] === on);
    check(`${name}: level 5 has the change and keeps the rest`, after.level === 5 && dropped && after.spells[picked] === 1 && kept, after);
  }
} catch (error) {
  console.log("ERROR", error.message);
  await page.screenshot({ path: `${shotsDir}known-error.png` }).catch(() => {});
  results.push(false);
} finally {
  await page.evaluate(async ({ actors, before }) => {
    await game.user.update({ character: before.character });
    for (const id of actors) await game.actors.get(id)?.delete();
    const made = game.messages.filter(m => !before.messages.includes(m.id) && (actors.includes(m.speaker?.actor) || m.content?.includes("ve-builder-chat-card"))).map(m => m.id);
    if (made.length) await ChatMessage.implementation.deleteDocuments(made);
    await game.user.unsetFlag("mobile-deck-dev", "builder");
  }, { actors, before }).catch(error => console.log("cleanup failed", error.message));
  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  process.exitCode = results.every(Boolean) ? 0 : 1;
}

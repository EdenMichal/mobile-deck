// The table flow's strings (VEMOBILE.DAGGERHEART.Combat, .Prompts and .Table): every key the code
// uses is in English with the code's fallback as its text, and the other locales carry the same
// keys with the same placeholders. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const locale = (name) => JSON.parse(read(`../locales/${name}.json`)).VEMOBILE.DAGGERHEART;
const placeholders = (value) => [...String(value).matchAll(/\{(\w+)\}/gu)].map((match) => match[1]).sort();

function leaves(object, prefix = "") {
  return Object.entries(object).flatMap(([key, value]) => value && typeof value === "object"
    ? leaves(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value]]);
}

function used() {
  const keys = new Map();
  const add = (group, key, fallback) => keys.set(`${group}.${key}`, fallback);
  const combat = read("../src/features/combat/presenter.mjs");
  for (const [, key, fallback] of combat.matchAll(/\btext\("(\w+)", "([^"]*)"/gu)) add("Combat", key, fallback);
  for (const [, key, fallback] of combat.matchAll(/"VEMOBILE\.DAGGERHEART\.Combat\.(\w+)", "([^"]*)"/gu)) add("Combat", key, fallback);
  for (const file of ["damage-prompt.mjs", "reaction-prompt.mjs"]) {
    const source = read(`../src/features/characters/systems/daggerheart/${file}`);
    for (const [, key, fallback] of source.matchAll(/promptText\(commands, "([\w.]+)", "([^"]*)"/gu)) add("Prompts", key, fallback);
    // A key chosen by a condition: promptText(commands, rule.any ? "A" : "B", rule.any ? "a" : "b", ...)
    for (const [, first, second, firstText, secondText] of source.matchAll(/promptText\(commands, [\w.]+ \? "([\w.]+)" : "([\w.]+)",\s*[\w.]+ \? "([^"]*)" : "([^"]*)"/gu)) {
      add("Prompts", first, firstText);
      add("Prompts", second, secondText);
    }
  }
  const queries = read("../src/foundry/systems/daggerheart/user-queries.mjs");
  for (const [, key, fallback] of queries.matchAll(/"VEMOBILE\.DAGGERHEART\.Prompts\.([\w.]+)", "([^"]*)"/gu)) add("Prompts", key, fallback);
  const strip = read("../src/features/characters/systems/daggerheart/table-strip.mjs");
  for (const [, key, fallback] of strip.matchAll(/tableText\(commands, "(\w+)", "([^"]*)"/gu)) add("Table", key, fallback);
  return keys;
}

test("every Combat, Prompts and Table key the code uses is in English, with its fallback as the text", () => {
  const english = new Map(["Combat", "Prompts", "Table"].flatMap((group) => leaves(locale("en")[group], `${group}.`)));
  const keys = used();
  assert.ok(keys.size >= 45, `found ${keys.size} keys`);
  for (const [key, fallback] of keys) assert.equal(english.get(key), fallback, key);
  assert.deepEqual([...english.keys()].filter((key) => !keys.has(key)), [], "no unused strings");
});

test("en-AU and ru carry the same keys with the same placeholders", () => {
  const english = new Map(["Combat", "Prompts", "Table"].flatMap((group) => leaves(locale("en")[group], `${group}.`)));
  for (const name of ["en-AU", "ru"]) {
    const other = new Map(["Combat", "Prompts", "Table"].flatMap((group) => leaves(locale(name)[group] ?? {}, `${group}.`)));
    assert.deepEqual([...other.keys()].sort(), [...english.keys()].sort(), name);
    for (const [key, value] of english) {
      assert.ok(typeof other.get(key) === "string" && other.get(key).trim(), `${name} ${key}`);
      assert.deepEqual(placeholders(other.get(key)), placeholders(value), `${name} ${key}`);
    }
  }
  assert.deepEqual(locale("en-AU").Prompts, locale("en").Prompts);
});

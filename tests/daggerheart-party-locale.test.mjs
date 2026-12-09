// The party strings (VEMOBILE.DAGGERHEART.Party): every key the code uses is in English with the
// code's fallback as its text, nothing is left unused, and the other locales carry the same keys
// with the same placeholders. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const party = (name) => JSON.parse(read(`../locales/${name}.json`)).VEMOBILE.DAGGERHEART.Party ?? {};
const placeholders = (value) => [...String(value).matchAll(/\{(\w+)\}/gu)].map((match) => match[1]).sort();

function leaves(object, prefix = "") {
  return Object.entries(object).flatMap(([key, value]) => value && typeof value === "object"
    ? leaves(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value]]);
}

function used() {
  const keys = new Map();
  const add = (key, fallback) => {
    if (keys.has(key)) assert.equal(fallback, keys.get(key), `${key} has one fallback everywhere`);
    keys.set(key, fallback);
  };
  const service = read("../src/foundry/systems/daggerheart/party.mjs");
  for (const [, key, fallback] of service.matchAll(/partyError\("\w+", "([\w.]+)", "([^"]*)"/gu)) add(key, fallback);
  for (const [, key, fallback] of service.matchAll(/\bt\("([\w.]+)", "([^"]*)"/gu)) add(key, fallback);
  // A key chosen by a condition: t(take ? "A" : "B", take ? "a" : "b", ...)
  for (const [, first, second, firstText, secondText] of service.matchAll(/\bt\([\w.]+ \? "([\w.]+)" : "([\w.]+)", [\w.]+ \? "([^"]*)" : "([^"]*)"/gu)) {
    add(first, firstText);
    add(second, secondText);
  }
  for (const [, key, fallback] of service.matchAll(/\$\{PREFIX\}\.([\w.]+)`, fallback: "([^"]*)"/gu)) add(key, fallback);
  const panel = read("../src/features/characters/systems/daggerheart/party-panel.mjs");
  for (const [, key, fallback] of panel.matchAll(/\bp\(commands, "([\w.]+)", "([^"]*)"/gu)) add(key, fallback);
  for (const [, key, one, other] of panel.matchAll(/`\$\{PARTY_KEY\}\.([\w.]+)`, \{ one: "([^"]*)", other: "([^"]*)" \}/gu)) {
    add(`${key}.One`, one);
    add(`${key}.Other`, other);
  }
  return keys;
}

test("every party key the code uses is in English, with its fallback as the text", () => {
  const english = new Map(leaves(party("en")));
  const keys = used();
  assert.ok(keys.size >= 80, `found ${keys.size} keys`);
  for (const [key, fallback] of keys) assert.equal(english.get(key), fallback, key);
  assert.deepEqual([...english.keys()].filter((key) => !keys.has(key)), [], "no unused strings");
});

test("party strings use plain punctuation: no em or en dashes", () => {
  for (const name of ["en", "en-AU", "ru"]) {
    for (const [key, value] of leaves(party(name))) assert.doesNotMatch(value, /[–—]/u, `${name} ${key}`);
  }
});

test("en-AU and ru carry the same party keys with the same placeholders", () => {
  const english = new Map(leaves(party("en")));
  for (const name of ["en-AU", "ru"]) {
    const other = new Map(leaves(party(name)));
    assert.deepEqual([...other.keys()].sort(), [...english.keys()].sort(), name);
    for (const [key, value] of english) {
      assert.ok(typeof other.get(key) === "string" && other.get(key).trim(), `${name} ${key}`);
      assert.deepEqual(placeholders(other.get(key)), placeholders(value), `${name} ${key}`);
    }
  }
  assert.equal(party("en-AU").Errors.NotInventory, "Only weapons, armour, consumables and loot go in the party.");
});

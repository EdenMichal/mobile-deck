// The item creation strings (VEMOBILE.DAGGERHEART.ItemCreate): every key the sheet and the rules use is
// in English with the code's fallback as its text, nothing is left unused, the other locales carry the
// same keys with the same placeholders, and no string uses an em or en dash. Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ERROR_KEYS, itemCreateErrorMessage } from "../src/kernel/daggerheart-item-create-rules.mjs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const block = (name) => JSON.parse(read(`../locales/${name}.json`)).VEMOBILE.DAGGERHEART.ItemCreate ?? {};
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
  const sheet = read("../src/features/characters/systems/daggerheart/item-create.mjs");
  for (const [, key, fallback] of sheet.matchAll(/\bc\(commands, "([\w.]+)", "([^"]*)"/gu)) add(key, fallback);
  // The rules' error messages, through the same lookup the sheet uses.
  const fields = ["name", "description", "img", "tier", "trait", "damageBonus", "armorScore", "major", "severe", "quantity", "range"];
  for (const field of fields) for (const code of ["required", "tooLong", "choice", "wholeNumber", "order"]) {
    const { key, fallback } = itemCreateErrorMessage(field, code);
    add(key.replace("VEMOBILE.DAGGERHEART.ItemCreate.", ""), fallback);
  }
  return keys;
}

test("every item creation key the code uses is in English, with its fallback as the text", () => {
  const english = new Map(leaves(block("en")));
  const keys = used();
  assert.ok(keys.size >= 60, `found ${keys.size} keys`);
  for (const key of ERROR_KEYS) assert.ok(keys.has(`Errors.${key}`), `Errors.${key} is reachable`);
  for (const [key, fallback] of keys) assert.equal(english.get(key), fallback, key);
  assert.deepEqual([...english.keys()].filter((key) => !keys.has(key)), [], "no unused strings");
});

test("item creation strings use plain punctuation: no em or en dashes", () => {
  for (const name of ["en", "en-AU", "ru"]) {
    for (const [key, value] of leaves(block(name))) assert.doesNotMatch(value, /[–—]/u, `${name} ${key}`);
  }
});

test("en-AU and ru carry the same item creation keys with the same placeholders", () => {
  const english = new Map(leaves(block("en")));
  for (const name of ["en-AU", "ru"]) {
    const other = new Map(leaves(block(name)));
    assert.deepEqual([...other.keys()].sort(), [...english.keys()].sort(), name);
    for (const [key, value] of english) {
      assert.ok(typeof other.get(key) === "string" && other.get(key).trim(), `${name} ${key}`);
      assert.deepEqual(placeholders(other.get(key)), placeholders(value), `${name} ${key}`);
    }
  }
});

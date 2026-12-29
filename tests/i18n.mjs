// Mirror the two Foundry localization methods used by Spell Watch. A missing
// key or substitution must fail a test instead of silently displaying the key.
import assert from "node:assert/strict";
import english from "../lang/en.json" with {type: "json"};

function localize(key) {
  const value = key.split(".").reduce((entry, part) => entry?.[part], english);
  assert.equal(typeof value, "string", "Missing English string " + key);
  return value;
}

function format(key, data) {
  return localize(key).replace(/\{(\w+)\}/g, (_, name) => {
    assert.ok(Object.hasOwn(data, name), "Missing " + name + " for " + key);
    return String(data[name]);
  });
}

globalThis.game = {i18n: {localize, format}};

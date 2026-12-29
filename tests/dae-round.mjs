// Exercise the version-pinned wrapper in isolation. Core event scheduling remains simulated.
import assert from "node:assert/strict";
import {stripTypeScriptTypes} from "node:module";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import vm from "node:vm";

const dir = join(process.env.REF_DIR ?? "../ref", "dae-14.6.14");
const read = file => readFileSync(join(dir, file), "utf8");
assert.equal(JSON.parse(read("package/module.json")).version, "14.6.14");
assert.match(read("src/dae.ts"), /registerActiveEffectPatches\(\);/);
const file = read("src/module/patching.ts")
  .replace(/^import .*;$/m, "")
  .replace("export function registerActiveEffectPatches", "function registerActiveEffectPatches");
const wrappers = new Map();
const combat = {id: "demo", round: 2};
const context = {
  MODULE_ID: "dae",
  CONFIG: {time: {roundTime: 6}},
  game: {time: {worldTime: 6}},
  libWrapper: {register: (_, name, fn) => wrappers.set(name, fn)}
};
vm.runInNewContext(stripTypeScriptTypes(file) + "\nregisterActiveEffectPatches();", context);
const check = wrappers.get("CONFIG.ActiveEffect.documentClass.prototype.isExpiryEvent");
assert.equal(typeof check, "function");
function testBoundary(value, ending, expected) {
  const effect = {
    start: {round: 1, time: 0, combat},
    _source: {duration: {units: "rounds", value}},
    duration: {expiry: "roundEnd"}
  };
  combat.round = ending + 1;
  context.game.time.worldTime = ending * 6;
  let forwarded = false;
  const core = () => { forwarded = true; return true; };
  assert.equal(check.call(effect, core, "roundEnd", {combat, round: ending}), expected);
  assert.equal(forwarded, expected);
}
testBoundary(0, 1, true);
testBoundary(1, 1, false);
testBoundary(1, 2, true);
console.log("PASS DAE 14.6.14 Round End wrapper forwards 0 in the current round and 1 in the next, given simulated core events");

// Optional integration probe for trusted upstream sources. Node >= 22, no npm dependencies.
// DND5E_DIR=/path/to/dnd5e-release-6.1.2 node --test dnd5e-lifecycle.test.mjs
// Foundry's private registry, persistence, clock, networking and UI are NOT under test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import vm from 'node:vm';
import './i18n.mjs';
import { snapshot } from '../state.mjs';

const dir = resolve(process.env.DND5E_DIR || '.');
const root = basename(dir) === 'module' ? resolve(dir, '..') : dir;
const read = file => readFileSync(join(root, file), 'utf8');
const probe = process.env.DND5E_DIR ? test : test.skip;

function fixture() {
  const { id, version } = JSON.parse(read('system.json'));
  assert.equal(id, 'dnd5e');
  assert.equal(version, '6.1.2');
  const source = file => read('module/' + file + '.mjs');
  // Locate full declarations by their original indentation in this release.
  const block = (src, prefix, spaces = 2) => {
    const indent = '\n' + ' '.repeat(spaces);
    const start = src.indexOf(indent + prefix);
    const end = src.indexOf(indent + '}', start);
    assert.ok(start >= 0 && end > start, 'Missing upstream declaration ' + prefix);
    return src.slice(start, end + indent.length + 1);
  };
  const methods = (src, names, n) => names.map(name => block(src, name + '(', n)).join('\n');
  const ae = source('documents/active-effect');
  const fields = ae.split('\n').filter(line => /^  static (PSEUDO_EXPIRIES|DURATIONLESS_EXPIRIES) = /.test(line));
  assert.equal(fields.length, 2);
  const registry = block(source('registry'), 'class DependentsRegistry {', 0);
  const mixin = block(source('documents/mixins/dependent'), 'export default function DependentDocumentMixin', 0)
    .replace('export default ', '');

  // Supply only Foundry primitives exercised by these fixtures, in a fresh JS realm per case.
  const world = new Map();
  const gm = { id: 'gm', isGM: true, isActiveGM: true };
  const game = { user: gm, users: { activeGM: gm } };
  const hooks = [];
  const Hooks = { call(name) { hooks.push(name); return true; }, callAll(name) { hooks.push(name); } };
  const CONFIG = { specialStatusEffects: { CONCENTRATING: 'focus' }, statusEffects: { focus: { id: 'focus' } } };
  class Document {
    prepareData() {}
    _onDelete() {}
    _onUpdate() {}
    _preDelete() {}
    _preCreate() {}
    static _onDeleteOperation() {}
    isExpiryEvent(event) { return 'forward:' + event; } // Sentinel, never assume core behaviour.
    updateSource(data) {
      for (const [path, value] of Object.entries(data)) {
        const [part, key] = path.split('.');
        this[part][key] = value;
      }
    }
    getFlag(scope, key) { return this.flags?.[scope]?.[key] ?? this['flags.' + scope]?.[key]; }
    getSourceActor() { return this.sourceActor; }
    get active() { return !this.duration.expired && !this.disabled; }
    async delete() {
      if (await this._preDelete({}, game.user) === false) return;
      this.actor.effects.delete(this.id);
      this.actor._lazy = {};
      world.delete(this.uuid);
      this._onDelete({}, game.user.id);
      await this.constructor._onDeleteOperation([this], {}, game.user);
    }
    static async create(data, {parent}) {
      const fx = new this();
      // Embedded effect IDs are local to an actor. Their full UUIDs remain distinct.
      const id = 'fx' + parent.nextEffectId++;
      Object.assign(fx, data, { id, uuid: parent.uuid + '.ActiveEffect.' + id,
        parent, actor: parent, documentName: 'ActiveEffect', statuses: new Set(data.statuses) });
      await fx._preCreate(data, {}, game.user);
      world.set(fx.uuid, fx);
      parent.effects.set(id, fx);
      parent._lazy = {};
      fx.prepareData();
      return fx;
    }
    static forApplication(changes) { return changes; }
  }
  class Collection extends Map {
    [Symbol.iterator]() { return this.values(); }
    find(callback) { return [...this].find(callback); }
  }
  const mergeObject = (dest, data) => {
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) mergeObject(dest[key] ??= {}, value);
      else dest[key] = value;
    }
    return dest;
  };
  const foundry = {
    abstract: { Document },
    utils: {
      mergeObject, getType: value => typeof value, parseUuid: uuid => ({ uuid }),
      isEmpty: obj => !obj || !Object.keys(obj).length,
      getProperty: (obj, path) => path.split('.').reduce((value, key) => value?.[key], obj)
    },
    documents: { async modifyBatch(batch) {
      for (const {action, parent, ids} of batch) {
        assert.equal(action, 'delete');
        for (const id of ids) await parent.effects.get(id).delete();
      }
    } }
  };
  const warnings = [];
  const sandbox = { Document, Collection, game, foundry, CONFIG, Hooks, _loc: k => k,
    ui: { notifications: { warn: k => warnings.push(k) } }, fromUuidSync: uuid => world.get(uuid) };
  const classes = vm.runInNewContext(`
    Number.isNumeric = Number.isFinite;
    Map.prototype.getOrInsert ??= function(key, value) {
      if (!this.has(key)) this.set(key, value);
      return this.get(key);
    };
    ${registry}
    ${mixin}
    const dnd5e = { registry: { dependents: DependentsRegistry } };
    class ActiveEffect extends Document {}
    class ActiveEffect5e extends DependentDocumentMixin(ActiveEffect) {
      static ID = { ENCUMBERED: 'none' };
      ${fields.join('\n')}
      ${methods(ae, ['get specialDuration', 'static expirySupportsDuration', 'expirySupportsDuration',
        'isExpiryEvent', 'async _preCreate', '_onUpdate', 'async _preDelete', 'static async _onDeleteOperation',
        'getDependents', 'static createConcentrationEffectData'])}
    }
    ActiveEffect.implementation = ActiveEffect5e;
    class Actor {
      nextEffectId = 1;
      effects = new Collection();
      items = new Collection();
      system = { attributes: { concentration: {limit: 1} } };
      _lazy = {};
      constructor(id) { this.id = id; this.uuid = 'Actor.' + id; }
      ${methods(source('documents/actor/actor'), ['get concentration', 'async beginConcentrating', 'async endConcentration'])}
    }
    class ChatMessage {
      ${methods(source('documents/chat-message'), ['getAssociatedActor', 'getAssociatedToken'])}
    }
    class Activity {
      ${methods(source('documents/activity/mixin'), ['getAppliedEffectChanges'], 4)}
    }
    class Tray {
      ${methods(source('applications/components/effect-application'), ['async _prepareEffectData', 'async _applyEffectToActor'])}
    }
    class Duration {
      ${methods(source('data/shared/duration-field'), ['static getEffectDuration'])}
    }
    class Combat extends class { _onExit() {} } {
      ${methods(source('documents/combat'), ['async _onExit'])}
    }
    class Item {}
    ({ Actor, Activity, ChatMessage, Tray, Duration, Combat, Effect: ActiveEffect5e })
  `, sandbox);
  return { ...classes, game, gm, hooks, warnings, world };
}

probe('6.1.2 maps activity duration and delegates ordinary round and time events to Foundry', async () => {
  const { Duration, Actor, Effect } = fixture();
  for (const units of ['second', 'minute', 'hour', 'round', 'turn']) {
    const data = Duration.getEffectDuration.call({ value: 2, units, expiry: null });
    assert.deepEqual({ ...data }, { value: 2, units: units + 's', expiry: units === 'turn' ? null : 'turnStart' });
  }
  const fixed = Duration.getEffectDuration.call({ value: 2, units: 'round', expiry: 'roundEnd' });
  assert.deepEqual({ ...fixed }, { value: 2, units: 'rounds', expiry: 'roundEnd' });
  const effect = new Effect();
  effect.duration = fixed;
  assert.equal(effect.isExpiryEvent('roundEnd'), 'forward:roundEnd');
  effect.duration = { value: 1, units: 'minutes', expiry: null };
  effect.parent = new Actor('target');
  await effect._preCreate({}, {}, {});
  assert.equal(effect.duration.expiry, null);
  effect.start = { combat: { started: true } };
  await effect._preCreate({}, {}, {});
  assert.equal(effect.duration.expiry, 'turnStart');
  assert.equal(effect.isExpiryEvent('updateWorldTime'), 'forward:updateWorldTime');
});

probe('6.1.2 source and target boundaries respect combat, turn, removal and world time', async () => {
  const { Effect, Actor } = fixture();
  const source = { actor: new Actor('source'), id: 's' };
  const target = { actor: new Actor('target'), id: 't' };
  for (const who of [source, target]) for (const edge of ['Start', 'End']) {
    const expiry = (who === source ? 'source' : 'target') + edge;
    const combat = { started: true, combatant: who, previous: { combatantId: who.id },
      getCombatantsByActor: actor => [source, target].filter(c => c.actor === actor) };
    const effect = Object.assign(new Effect(), { parent: target.actor, actor: target.actor, sourceActor: source.actor,
      duration: { value: 3, units: 'rounds', expiry }, start: { combat, round: 1, turn: 1 } });
    target.actor.inCombat = true;
    await effect._preCreate({}, {}, {});
    assert.equal(effect.duration.value, null);
    const context = { combat, round: 2, turn: 1 };
    const event = 'turn' + edge;
    assert.equal(effect.isExpiryEvent(event, effect.start), false);
    assert.equal(effect.isExpiryEvent('roundEnd', context), false);
    assert.equal(effect.isExpiryEvent('updateWorldTime', context), false);
    assert.equal(effect.isExpiryEvent(event, { ...context, combat: {} }), false);
    assert.equal(effect.isExpiryEvent(event, context), true);
    combat.combatant = who === source ? target : source;
    combat.previous.combatantId = combat.combatant.id;
    assert.equal(effect.isExpiryEvent(event, context), false);
    combat.getCombatantsByActor = () => [];
    assert.equal(effect.isExpiryEvent(event, { ...context, round: 1 }), false);
    assert.equal(effect.isExpiryEvent(event, context), true);
    target.actor.inCombat = false;
    assert.equal(effect.isExpiryEvent('updateWorldTime'), true);
  }
});

async function concentrate({ Activity, Duration }, caster) {
  const item = { type: 'spell', id: 'fog', uuid: caster.uuid + '.Item.fog', name: 'Fog',
    isEmbedded: true, actor: caster, system: { level: 1 }, effects: [] };
  caster.items.set(item.id, item);
  const duration = { value: 1, units: 'minute', concentration: true, getEffectData: Duration.getEffectDuration };
  const activity = Object.assign(new Activity(), { item, duration, type: 'save', id: 'save', uuid: item.uuid + '.Activity.save' });
  const focus = await caster.beginConcentrating(activity);
  return { item, activity, focus };
}

async function cast() {
  const state = fixture();
  const { Actor, Tray, Effect } = state;
  const caster = new Actor('caster');
  const first = new Actor('first');
  const second = new Actor('second');
  const { item, activity, focus } = await concentrate(state, caster);
  const chatMessage = { uuid: 'ChatMessage.fog', system: { concentration: focus.id, level: 1 },
    getAssociatedActor: () => caster, getAssociatedActivity: () => activity, getAssociatedItem: () => item };
  const tray = Object.assign(new Tray(), { chatMessage });
  const template = { uuid: item.uuid + '.ActiveEffect.mist', duration: { value: Infinity },
    toObject: () => ({ system: { changes: [] } }) };
  const castOn = target => tray._applyEffectToActor(template, target);
  const unrelated = await Effect.create({ duration: {value: 2, units: 'hours'}, _stats: {} }, {parent: second});
  return { ...state, caster, first, second, focus, castOn, unrelated, chatMessage };
}

probe('6.1.2 same-name casters keep separate concentration on an unlinked NPC and a PC', async () => {
  for (const npcFirst of [true, false]) {
    const state = fixture();
    const { Actor, ChatMessage, game, gm } = state;
    const player = { id: 'player' };
    const observer = { id: 'observer', character: { uuid: 'Actor.other', name: 'Ari' } };
    const pc = Object.assign(new Actor('hero'), { name: 'Ari', type: 'character', isOwner: true,
      testUserPermission: (user, level) => user === player && level === 'OWNER' });
    player.character = pc;
    const base = Object.assign(new Actor('mage'), { name: pc.name, type: 'npc' });
    const target = { id: 'ally', uuid: 'Scene.demo.Token.ally', actorLink: true, actor: pc };
    const token = { id: 'enemy', uuid: 'Scene.demo.Token.enemy', actorLink: false };
    token.actor = Object.assign(new Actor(base.id), { name: base.name, type: base.type,
      uuid: token.uuid + '.' + base.uuid, isToken: true, baseActor: base });
    game.actors = new Map([[pc.id, pc], [base.id, base]]);
    game.scenes = new Map([['demo', { tokens: new Map([[target.id, target], [token.id, token]]) }]]);

    async function castFrom(source, id, seconds) {
      const actor = source.actor;
      const { item, focus } = await concentrate(state, actor);
      Object.assign(focus.duration, { remaining: 1, secondsRemaining: seconds });
      const card = Object.assign(new ChatMessage(), { uuid: 'ChatMessage.' + id, type: 'usage',
        visible: true, isContentVisible: true,
        speaker: { scene: 'demo', token: source.id, actor: actor.id, alias: actor.name },
        system: { item: { name: item.name }, concentration: focus.id,
          targets: [{ token: target.uuid, actor: pc.uuid }] } });
      assert.equal(card.getAssociatedActor(), actor);
      return { actor, focus, view: user => snapshot(card, user, uuid => uuid === target.uuid ? target : null) };
    }

    const hero = await castFrom(target, 'first', 42);
    const mage = await castFrom(token, 'second', 17);
    assert.equal(hero.actor.name, mage.actor.name);
    assert.equal(hero.focus.id, mage.focus.id);
    assert.notEqual(hero.focus.uuid, mage.focus.uuid);
    assert.equal(hero.view(gm).title, mage.view(gm).title);
    assert.equal(hero.view(player).concentration.note, '42 s · start of turn');
    assert.deepEqual(hero.view(gm).concentration, hero.view(player).concentration);
    assert.equal(mage.view(gm).concentration.note, '17 s · start of turn');
    // Both spells target the player, so the NPC's card is still readable.
    const targetView = mage.view(player);
    assert.equal(targetView.rows[0].uuid, target.uuid);
    assert.equal(targetView.concentration, undefined);
    assert.equal(mage.view(observer), undefined);

    const [first, other] = npcFirst ? [mage, hero] : [hero, mage];
    const before = other.view(gm);
    await first.actor.endConcentration(first.focus);
    assert.deepEqual(first.view(gm).concentration, { live: false, note: 'Ended' });
    assert.deepEqual(other.view(gm), before);
    assert.equal(other.actor.effects.get(other.focus.id), other.focus);
    assert.deepEqual(hero.view(player).concentration, hero.view(gm).concentration);
    assert.deepEqual(mage.view(player), targetView);
    assert.equal(first.view(observer), undefined);
    assert.equal(base.effects.size, 0);
  }
});

probe('6.1.2 chat tray links two targets, early endConcentration deletes only dependents', async () => {
  const { caster, first, second, focus, castOn, unrelated, chatMessage, hooks, game, gm } = await cast();
  game.user = { isGM: false, id: 'player' };
  await assert.rejects(castOn(first), /Ownership/);
  assert.equal(first.effects.size, 0);
  game.user = gm;
  for (const target of [first, second]) {
    const applied = await castOn(target);
    assert.equal(applied.getFlag('dnd5e', 'dependentOn'), focus.uuid);
    assert.equal(applied.system.origin.message, chatMessage.uuid);
    assert.equal(applied.duration.units, 'minutes');
    assert.equal(applied.duration.value, 1);
    assert.equal(applied.duration.expiry, 'turnStart');
  }
  assert.equal(focus.getDependents().length, 2);
  assert.equal((await caster.endConcentration(focus))[0], focus);
  assert.equal(caster.effects.size, 0);
  assert.equal(first.effects.size, 0);
  assert.deepEqual([...second.effects], [unrelated]);
  assert.equal(focus.getDependents().length, 0);
  assert.equal((await caster.endConcentration(focus)).length, 0);
  assert.equal(hooks.filter(h => h === 'dnd5e.endConcentration').length, 1);
});

probe('6.1.2 dependent cleanup requires an active GM', async () => {
  const { focus, first, castOn, game, warnings } = await cast();
  await castOn(first);
  game.users.activeGM = null;
  game.user = { id: 'player', isGM: false };
  assert.equal(await focus._preDelete({}, game.user), false);
  assert.equal(warnings[0], 'DND5E.CONCENTRATION.Warning.BreakWithoutGM');
  assert.equal(first.effects.size, 1);
});

probe('6.1.2 out of combat, an active GM handles expiry reported by Foundry', async () => {
  const { focus, caster, first, castOn, game, gm } = await cast();
  const applied = await castOn(first);
  const reportExpired = async effect => {
    effect.duration.expired = true;
    await effect._onUpdate({ duration: { expired: true } }, {}, 'gm');
  };
  await reportExpired(applied);
  assert.equal(first.effects.has(applied.id), true); // registry, not per-target expiry, handles deletion
  game.user = { isActiveGM: false };
  await reportExpired(focus);
  assert.equal(caster.effects.size, 1);
  game.user = gm;
  await reportExpired(focus);
  assert.equal(caster.effects.size, 0);
  assert.equal(first.effects.size, 0);
});

probe('6.1.2 in combat cleanup occurs on exit, preserving an unrelated timed effect', async () => {
  const { Combat, focus, caster, first, second, unrelated, castOn, game } = await cast();
  const combat = new Combat();
  game.combat = combat;
  combat.getCombatantsByActor = actor => [{actor}];
  await castOn(first);
  await castOn(second);
  focus.duration.expired = true;
  await focus._onUpdate({ duration: { expired: true } }, {}, 'gm');
  assert.equal(caster.effects.size, 1);
  assert.equal(first.effects.size, 1);
  await combat._onExit({actor: caster, parent: combat});
  assert.equal(caster.effects.size, 0);
  assert.equal(first.effects.size, 0);
  assert.deepEqual([...second.effects], [unrelated]);
});

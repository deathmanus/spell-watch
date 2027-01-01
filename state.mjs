// Foundry loads the manifest's English dictionary as the default for other locales.
export function t(key, values) {
  const path = "SpellWatch." + key;
  return values ? game.i18n.format(path, values) : game.i18n.localize(path);
}

const boundaries = new Set(["sourceStart", "sourceEnd", "targetStart", "targetEnd",
  "turnStart", "turnEnd", "roundStart", "roundEnd", "combatEnd", "combatStart",
  "shortRest", "longRest", "updateWorldTime"]);
const units = new Set(["turns", "rounds", "seconds", "minutes", "hours", "days", "months", "years"]);
const numbers = new Intl.NumberFormat("en", {maximumFractionDigits: 2});

// Use prepared quantities, never a wall clock or a localized label in the world's language.
function timeLeft(d) {
  if (!Number.isFinite(d.value)) return "";
  let value = d.remaining, unit = d.units;
  // Foundry may keep the configured unit at 1 during the last minute.
  if (Number.isFinite(d.secondsRemaining) && unit !== "turns" && unit !== "rounds"
      && (!Number.isFinite(value) || (unit !== "seconds" && (value < 1 || d.secondsRemaining < 60)))) {
    value = d.secondsRemaining;
    unit = "seconds";
  }
  if (!Number.isFinite(value) || !units.has(unit)) return t("Unknown");
  if (value === 1 && unit === "turns") return t("Units.turn");
  if (value === 1 && unit === "rounds") return t("Units.round");
  return t("Units." + unit, {value: numbers.format(Math.max(0, value))});
}

function inspectEffect(e) {
  const d = e.duration ?? {};
  if (d.expired) return {live: false, note: t("Expired")};
  if (e.disabled) return {live: false, note: t("Disabled")};
  if (e.isSuppressed) return {live: false, note: t("Suppressed")};
  if (e.active !== true) return {live: false, note: t("Inactive")};
  // Zero remaining still waits for the configured event.
  const boundary = d.expiry && (boundaries.has(d.expiry) ? t("Expiry." + d.expiry) : t("Special"));
  const time = timeLeft(d);
  const note = boundary && (!time || d.remaining === 0)
    ? t("Until", {event: boundary}) : [time, boundary].filter(Boolean).join(" · ") || t("Indefinite");
  return {live: true, note};
}

function isMine(user, actor) {
  return actor?.type === "character" && user.character?.uuid && actor.isOwner
    && (actor.uuid === user.character.uuid || actor.baseActor?.uuid === user.character.uuid)
    && actor.testUserPermission(user, "OWNER");
}

function readable(m, user) {
  return m?.visible === true && m.isContentVisible === true && (user.isGM || !m.blind);
}

function sourceOf(effect) {
  return effect.system?.origin?.message ?? effect.flags?.dae?.applicationData?.itemCardUuid;
}

function savedRolls(message, user) {
  const rolls = new Map();
  for (const roll of message.getAssociatedRolls?.("save") ?? []) {
    if (roll.type !== "save" || !readable(roll, user) || !roll.rolls?.length) continue;
    if (!user.isGM && roll.author?.id !== user.id) continue;
    const uuid = roll.flags?.["midi-qol"]?.targetUuid ?? roll.getAssociatedToken?.()?.uuid;
    if (!uuid) continue;
    if (!rolls.has(uuid)) rolls.set(uuid, []);
    rolls.get(uuid).push(roll);
  }
  return rolls;
}

function saveState({user, record, rolls, done, actor, midi}) {
  const repeat = rolls.length > 1;
  if (user.isGM) {
    // failedSave can be set for all targets before any roll. Require an actual result.
    if (record?.saveCoverAuto) return {label: t("Cover"), tone: "ok", repeat};
    if (Number.isFinite(record?.saveTotal) && (!!record.saved !== !!record.failedSave)) {
      return {
        label: (record.saved ? t("Success") : t("Failure")) + " · " + record.saveTotal,
        tone: record.saved ? "ok" : "fail", repeat
      };
    }
    if (!midi && rolls.length === 1) {
      const first = rolls[0].rolls[0];
      const ok = first.isSuccess || rolls[0].system?.forceSuccess;
      if (ok || first.isFailure) return {label: ok ? t("Success") : t("Failure"), tone: ok ? "ok" : "fail"};
    }
  }
  if (rolls.length) return {label: repeat ? t("Multiple") : t("Rolled"), tone: "neutral", repeat};
  if (done) return {label: t("Closed"), tone: "neutral"};
  const who = user.isGM ? (actor.hasPlayerOwner ? "PendingPlayer" : "PendingGM") : "PendingYou";
  return {label: t(who), pending: true, tone: "wait"};
}

export function relevant(m) {
  const s = m?.system;
  return m?.type === "usage" && !m.flags?.["midi-qol"]?.undone && !!s && (s.activity?.type === "save" || !!s.concentration
    || !!s.effects?.length || !!s.midi?.hasEffects || s.buttons?.some(b => b.action === "rollSave"));
}

export function snapshot(m, user, resolve) {
  if (!relevant(m) || !readable(m, user)) return;
  const s = m.system;
  if (!user.isGM && (s.concealed || s.identified === false || s.midi?.hideItemDetails)) return;

  const buttons = (s.buttons ?? []).filter(b => b.action === "rollSave");
  const isSave = s.activity?.type === "save" || buttons.length > 0;
  const abilities = buttons.map(b => b.dataset?.ability).filter(Boolean);
  const rolls = isSave ? savedRolls(m, user) : new Map();
  const progress = s.midi?.progress;
  const done = !!(progress?.savesResolved || progress?.finished || progress?.allRemoved);
  const records = new Map();
  if (user.isGM) {
    for (const scene of Object.values(s.midi?.records ?? {})) {
      for (const r of Object.values(scene ?? {})) if (r?.targets === true) records.set(r.uuid, r);
    }
  }

  const targets = new Map();
  for (const t of s.targets ?? []) if (t.token) targets.set(t.token, t.actor);
  // A GM can also see workflow-only targets, e.g. a template resolved after the card was made.
  for (const uuid of records.keys()) if (!targets.has(uuid)) targets.set(uuid, null);

  let concentration;
  if (s.concentration) {
    const caster = m.getAssociatedActor?.();
    if (caster && (user.isGM || isMine(user, caster))) {
      const focus = caster.effects?.get(s.concentration);
      if (!focus) concentration = {live: false, note: t("Ended")};
      else if (!focus.isConcealed && focus.visible !== false) concentration = inspectEffect(focus);
    }
  }

  const rows = [];
  for (const [uuid, actorUuid] of targets) {
    const token = /^Scene\.[^.]+\.Token\.[^.]+$/.test(uuid) ? resolve(uuid) : null;
    const actor = token?.actor;
    if (token?.uuid !== uuid || !actor || (actorUuid && actor.uuid !== actorUuid)) {
      if (user.isGM) rows.push({name: t("Missing"), effects: [], missing: true});
      continue;
    }
    if (!user.isGM && (token.hidden || !isMine(user, actor))) continue;
    const effects = [];
    for (const fx of actor.effects ?? []) {
      if (sourceOf(fx) !== m.uuid || fx.isConcealed || fx.visible === false) continue;
      effects.push({name: fx.name || t("Effect"), ...inspectEffect(fx)});
    }
    const record = records.get(uuid);
    const save = isSave ? saveState({user, record, rolls: rolls.get(uuid) ?? [], done, actor, midi: !!s.midi}) : null;
    if (save?.pending && user.isGM && records.size && !record) {
      save.pending = false;
      save.label = t("Excluded");
      save.tone = "neutral";
    }
    rows.push({uuid, name: token.name || actor.name, effects, save, playerTarget: user.isGM ? !!actor.hasPlayerOwner : undefined, shared: !!token.actorLink});
  }

  if (!rows.length && !concentration && !user.isGM) return;
  const mixed = user.isGM && isSave && rows.some(r => r.playerTarget) && rows.some(r => r.playerTarget === false);
  const pending = rows.filter(r => r.save?.pending).length;
  const active = rows.reduce((n, r) => n + r.effects.filter(e => e.live).length, 0);
  const title = s.item?.name || s.activity?.name || t("Spell");
  return {title, rows, pending, active, concentration, abilities, isSave, mixed};
}

// Midi matches concurrent chat requests by token id and ability. Warn, never adjudicate.
export function markOverlaps(cards) {
  const waiting = new Map();
  for (const card of cards) {
    for (const row of card.rows) {
      if (!row.save?.pending) continue;
      const key = row.uuid.split(".").at(-1);
      const others = waiting.get(key) ?? [];
      for (const old of others) {
        if (!card.abilities.length || !old.abilities.length || card.abilities.some(a => old.abilities.includes(a))) {
          old.row.overlap = row.overlap = true;
        }
      }
      others.push({row, abilities: card.abilities});
      waiting.set(key, others);
    }
  }
}
